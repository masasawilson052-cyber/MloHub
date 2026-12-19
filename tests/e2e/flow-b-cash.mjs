import assert from 'node:assert/strict';
import { BASE_URL, IDS, restPatch, restSelect, rpcCall, runWithTraceRetry, signInToken } from './helpers.mjs';

export async function runFlowB(browser) {
  await runWithTraceRetry(browser, 'Flow B: Cash order + confirm cash + ledger row', async (context) => {
    const custAuth = await signInToken('cust1@e2e.test');
    const ownerAuth = await signInToken('owner@e2e.test');
    const page = await context.newPage();

    const items = [{ menu_item_id: IDS.item1, quantity: 1 }];
    const preview = await rpcCall('preview_order_pricing_secure', {
      p_branch_id: IDS.branch,
      p_items: items,
      p_fulfillment_type: 'Takeaway',
      p_payment_method: 'CASH',
    }, custAuth.access_token);
    assert.equal(preview.ok, true, `Cash preview failed: ${preview.raw}`);

    const created = await rpcCall('create_order_secure', {
      p_branch_id: IDS.branch,
      p_items: items,
      p_fulfillment_type: 'Takeaway',
      p_delivery_address: null,
      p_special_instructions: null,
      p_delivery_quote_id: null,
      p_delivery_zone_id: null,
      p_idempotency_key: `e2e_flow_b_${Date.now()}`,
      p_payment_method: 'CASH',
      p_expected_total_tzs: preview.data.total_tzs,
    }, custAuth.access_token);
    assert.equal(created.ok, true, `Cash create_order_secure failed: ${created.raw}`);
    const orderId = created.data.order_id;

    for (const s of ['ACCEPTED', 'PREPARING', 'READY']) {
      if (s === 'READY') {
        await restPatch(`orders?id=eq.${orderId}`, { accepted_at: new Date(Date.now() - 5 * 60 * 1000).toISOString() });
      }
      const tr = await rpcCall('transition_restaurant_order', { p_order_id: orderId, p_next_status: s }, ownerAuth.access_token);
      assert.equal(tr.ok, true, `Transition ${s} failed: ${tr.raw}`);
    }

    const cash = await rpcCall('confirm_cash_received_secure', {
      p_order_id: orderId,
      p_amount_tzs: preview.data.total_tzs,
    }, ownerAuth.access_token);
    assert.equal(cash.ok, true, `confirm_cash_received_secure failed: ${cash.raw}`);

    const ledger = await restSelect(`financial_ledger_entries?entity_id=eq.${orderId}&entry_type=eq.CASH_COMMISSION_DUE`);
    assert.ok(ledger.length >= 1, 'Expected CASH_COMMISSION_DUE ledger entry');

    const res = await page.goto(`${BASE_URL}/orders`, { waitUntil: 'domcontentloaded' });
    assert.equal(res?.status(), 200);
  });
}
