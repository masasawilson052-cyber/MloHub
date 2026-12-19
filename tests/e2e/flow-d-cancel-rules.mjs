import assert from 'node:assert/strict';
import { BASE_URL, IDS, restSelect, rpcCall, runWithTraceRetry, signInToken } from './helpers.mjs';

export async function runFlowD(browser) {
  await runWithTraceRetry(browser, 'Flow D: Customer cancel before acceptance succeeds; after acceptance blocked', async (context) => {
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
    assert.equal(preview.ok, true);

    // 1. Order 1: cancel BEFORE acceptance -> succeeds
    const o1 = await rpcCall('create_order_secure', {
      p_branch_id: IDS.branch,
      p_items: items,
      p_fulfillment_type: 'Takeaway',
      p_delivery_address: null,
      p_special_instructions: null,
      p_delivery_quote_id: null,
      p_delivery_zone_id: null,
      p_idempotency_key: `e2e_flow_d1_${Date.now()}`,
      p_payment_method: 'CASH',
      p_expected_total_tzs: preview.data.total_tzs,
    }, custAuth.access_token);
    assert.equal(o1.ok, true);

    const c1 = await rpcCall('cancel_customer_order_secure', {
      p_order_id: o1.data.order_id,
      p_cancellation_reason: 'Changed mind',
    }, custAuth.access_token);
    assert.equal(c1.ok, true, `Cancel before acceptance failed: ${c1.raw}`);

    const [row1] = await restSelect(`orders?id=eq.${o1.data.order_id}&select=status`);
    assert.equal(row1.status, 'CANCELLED');

    // 2. Order 2: accepted by restaurant -> customer cancel MUST be blocked
    const o2 = await rpcCall('create_order_secure', {
      p_branch_id: IDS.branch,
      p_items: items,
      p_fulfillment_type: 'Takeaway',
      p_delivery_address: null,
      p_special_instructions: null,
      p_delivery_quote_id: null,
      p_delivery_zone_id: null,
      p_idempotency_key: `e2e_flow_d2_${Date.now()}`,
      p_payment_method: 'CASH',
      p_expected_total_tzs: preview.data.total_tzs,
    }, custAuth.access_token);
    assert.equal(o2.ok, true);

    const acc = await rpcCall('transition_restaurant_order', {
      p_order_id: o2.data.order_id,
      p_next_status: 'ACCEPTED',
    }, ownerAuth.access_token);
    assert.equal(acc.ok, true);

    const c2 = await rpcCall('cancel_customer_order_secure', {
      p_order_id: o2.data.order_id,
      p_cancellation_reason: 'Changed mind',
    }, custAuth.access_token);
    assert.equal(c2.ok, false, 'Expected customer cancel after acceptance to be refused');

    const res = await page.goto(`${BASE_URL}/orders`, { waitUntil: 'domcontentloaded' });
    assert.equal(res?.status(), 200);
  });
}
