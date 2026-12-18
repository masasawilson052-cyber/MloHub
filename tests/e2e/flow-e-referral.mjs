import assert from 'node:assert/strict';
import { BASE_URL, IDS, restPatch, restSelect, rpcCall, runWithTraceRetry, signInToken } from './helpers.mjs';

export async function runFlowE(browser) {
  await runWithTraceRetry(browser, 'Flow E: Referral code applies at checkout + reward granted once after completion', async (context) => {
    const cust1Auth = await signInToken('cust1@e2e.test');
    const cust2Auth = await signInToken('cust2@e2e.test');
    const ownerAuth = await signInToken('owner@e2e.test');
    const page = await context.newPage();

    // 1. Customer 1 gets referral code
    const codeRes = await rpcCall('get_my_referral_code_secure', {}, cust1Auth.access_token);
    assert.equal(codeRes.ok, true, `get_my_referral_code_secure failed: ${codeRes.raw}`);
    const refCode = codeRes.data.code;
    assert.ok(refCode && refCode.length >= 6);

    // 2. Customer 2 applies referral code (gets voucher)
    const appRes = await rpcCall('apply_referral_code_secure', { p_code: refCode }, cust2Auth.access_token);
    assert.equal(appRes.ok, true, `apply_referral_code_secure failed: ${appRes.raw}`);

    // 3. Customer 2 completes a paid order
    const items = [{ menu_item_id: IDS.item1, quantity: 1 }];
    const preview = await rpcCall('preview_order_pricing_secure', {
      p_branch_id: IDS.branch,
      p_items: items,
      p_dining_option: 'Takeaway',
      p_payment_method: 'M_PESA',
    }, cust2Auth.access_token);
    assert.equal(preview.ok, true);

    const created = await rpcCall('create_order_secure', {
      p_branch_id: IDS.branch,
      p_items: items,
      p_dining_option: 'Takeaway',
      p_delivery_address: null,
      p_special_instructions: null,
      p_delivery_quote_id: null,
      p_delivery_zone_id: null,
      p_idempotency_key: `e2e_flow_e_${Date.now()}`,
      p_payment_method: 'M_PESA',
      p_expected_total_tzs: preview.data.total_tzs,
    }, cust2Auth.access_token);
    assert.equal(created.ok, true);

    const payRef = `GW-E2E-E-${Date.now()}`;
    await rpcCall('confirm_payment_webhook_rpc', {
      p_order_id: created.data.order_id,
      p_provider_reference: payRef,
      p_provider_transaction_id: `TX-${payRef}`,
      p_amount_tzs: preview.data.total_tzs,
      p_status: 'SUCCESS',
      p_raw_payload: { sandbox: true },
    });

    for (const s of ['ACCEPTED', 'PREPARING', 'READY', 'COMPLETED']) {
      await rpcCall('transition_restaurant_order', { p_order_id: created.data.order_id, p_new_status: s }, ownerAuth.access_token);
    }

    // Backdate completed_at > 48h so referral reward becomes eligible
    const past49h = new Date(Date.now() - 49 * 3600 * 1000).toISOString();
    await restPatch(`orders?id=eq.${created.data.order_id}`, { completed_at: past49h });

    // 4. Run referral rewards job directly (first run rewards once; second run is idempotent 0)
    const jobRes = await rpcCall('process_referral_rewards_job', {});
    assert.equal(jobRes.ok, true, `process_referral_rewards_job failed: ${jobRes.raw}`);

    const refs = await restSelect(`referrals?referred_user_id=eq.${IDS.cust2}&select=status`);
    assert.equal(refs.length, 1);
    assert.equal(refs[0].status, 'REWARDED');

    const jobRes2 = await rpcCall('process_referral_rewards_job', {});
    assert.equal(jobRes2.ok, true);
    assert.equal(Number(jobRes2.data?.rewarded ?? 0), 0, 'Referral reward must be granted only once');

    const res = await page.goto(`${BASE_URL}/profile`, { waitUntil: 'domcontentloaded' });
    assert.equal(res?.status(), 200);
  });
}
