import assert from 'node:assert/strict';
import {
  BASE_URL,
  IDS,
  freshDeliveryQuote,
  restPatch,
  restSelect,
  rpcCall,
  runWithTraceRetry,
  signInToken,
} from './helpers.mjs';

export async function runFlowG(browser) {
  await runWithTraceRetry(browser, 'Flow G: Self-delivery assign, wrong code refused, right code completes', async (context) => {
    // cust2: Flow D leaves cust1 with an open cash order, and only one open cash order is allowed.
    const custAuth = await signInToken('cust2@e2e.test');
    const ownerAuth = await signInToken('owner@e2e.test');
    const page = await context.newPage();

    const quoteId = await freshDeliveryQuote(IDS.cust2);
    const items = [{ menu_item_id: IDS.item1, quantity: 1 }];
    const preview = await rpcCall('preview_order_pricing_secure', {
      p_branch_id: IDS.branch,
      p_items: items,
      p_fulfillment_type: 'Delivery',
      p_delivery_quote_id: quoteId,
      p_payment_method: 'CASH',
    }, custAuth.access_token);
    assert.equal(preview.ok, true, `Delivery cash preview failed: ${preview.raw}`);

    const created = await rpcCall('create_order_secure', {
      p_branch_id: IDS.branch,
      p_items: items,
      p_fulfillment_type: 'Delivery',
      p_delivery_address: 'Masaki E2E Gate',
      p_special_instructions: 'Near Puma Petrol',
      p_delivery_quote_id: quoteId,
      p_delivery_zone_id: null,
      p_idempotency_key: `e2e_flow_g_${Date.now()}`,
      p_payment_method: 'CASH',
      p_expected_total_tzs: preview.data.total_tzs,
    }, custAuth.access_token);
    assert.equal(created.ok, true, `Flow G create_order_secure failed: ${created.raw}`);
    const orderId = created.data.order_id;

    for (const s of ['ACCEPTED', 'PREPARING', 'READY']) {
      if (s === 'READY') {
        await restPatch(`orders?id=eq.${orderId}`, { accepted_at: new Date(Date.now() - 5 * 60 * 1000).toISOString() });
      }
      const tr = await rpcCall('transition_restaurant_order', { p_order_id: orderId, p_next_status: s }, ownerAuth.access_token);
      assert.equal(tr.ok, true, `Transition ${s} failed: ${tr.raw}`);
    }

    const assign = await rpcCall('assign_delivery_member_secure', {
      p_order_id: orderId,
      p_delivery_member_id: null,
    }, ownerAuth.access_token);
    assert.equal(assign.ok, true, `assign_delivery_member_secure failed: ${assign.raw}`);

    const out = await rpcCall('transition_restaurant_order', {
      p_order_id: orderId,
      p_next_status: 'OUT_FOR_DELIVERY',
    }, ownerAuth.access_token);
    assert.equal(out.ok, true, `OUT_FOR_DELIVERY failed: ${out.raw}`);
    assert.equal(out.data.handoff_code_required, true, 'Expected handoff code required for cash delivery');

    const info = await rpcCall('get_customer_delivery_info_secure', {
      p_order_id: orderId,
    }, custAuth.access_token);
    assert.equal(info.ok, true, `get_customer_delivery_info_secure failed: ${info.raw}`);
    const code = info.data.handoff_code;
    assert.match(String(code), /^\d{4}$/, `Expected 4-digit code, got ${code}`);

    const bypass = await rpcCall('transition_restaurant_order', {
      p_order_id: orderId,
      p_next_status: 'COMPLETED',
    }, ownerAuth.access_token);
    assert.equal(bypass.ok, false, 'Completing without the handoff code must be refused');
    assert.match(bypass.raw, /HANDOFF_CODE_REQUIRED/);

    const wrongCode = code === '0000' ? '9999' : '0000';
    const badAttempt = await rpcCall('complete_delivery_secure', {
      p_order_id: orderId,
      p_code: wrongCode,
    }, ownerAuth.access_token);
    assert.equal(badAttempt.ok, true);
    assert.equal(badAttempt.data.success, false, 'Wrong handoff code must be refused');
    assert.equal(badAttempt.data.error_code, 'INVALID_HANDOFF_CODE');

    const goodAttempt = await rpcCall('complete_delivery_secure', {
      p_order_id: orderId,
      p_code: code,
      p_cash_collected_tzs: preview.data.total_tzs,
    }, ownerAuth.access_token);
    assert.equal(goodAttempt.ok, true);
    assert.equal(goodAttempt.data.success, true, `Right handoff code failed: ${goodAttempt.raw}`);
    assert.equal(goodAttempt.data.handoff_verified, true);

    const rows = await restSelect(`orders?id=eq.${orderId}&select=status,handoff_verified`);
    assert.equal(rows[0]?.status, 'COMPLETED');
    assert.equal(rows[0]?.handoff_verified, true);

    const res = await page.goto(`${BASE_URL}/orders`, { waitUntil: 'domcontentloaded' });
    assert.equal(res?.status(), 200);
  });
}
