import assert from 'node:assert/strict';
import { BASE_URL, IDS, restSelect, rpcCall, runWithTraceRetry, signInToken } from './helpers.mjs';

export async function runFlowC(browser) {
  await runWithTraceRetry(browser, 'Flow C: Restaurant declines paid order -> cancellation + refund request', async (context) => {
    const custAuth = await signInToken('cust1@e2e.test');
    const ownerAuth = await signInToken('owner@e2e.test');
    const page = await context.newPage();

    const items = [{ menu_item_id: IDS.item2, quantity: 2 }];
    const preview = await rpcCall('preview_order_pricing_secure', {
      p_branch_id: IDS.branch,
      p_items: items,
      p_dining_option: 'Takeaway',
      p_payment_method: 'M_PESA',
    }, custAuth.access_token);
    assert.equal(preview.ok, true);

    const created = await rpcCall('create_order_secure', {
      p_branch_id: IDS.branch,
      p_items: items,
      p_dining_option: 'Takeaway',
      p_delivery_address: null,
      p_special_instructions: null,
      p_delivery_quote_id: null,
      p_delivery_zone_id: null,
      p_idempotency_key: `e2e_flow_c_${Date.now()}`,
      p_payment_method: 'M_PESA',
      p_expected_total_tzs: preview.data.total_tzs,
    }, custAuth.access_token);
    assert.equal(created.ok, true);
    const orderId = created.data.order_id;
    const orderNum = created.data.order_number;

    const payRef = `GW-E2E-C-${Date.now()}`;
    await rpcCall('confirm_payment_webhook_rpc', {
      p_order_id: orderId,
      p_provider_reference: payRef,
      p_provider_transaction_id: `TX-${payRef}`,
      p_amount_tzs: preview.data.total_tzs,
      p_status: 'SUCCESS',
      p_raw_payload: { sandbox: true },
    });

    const declined = await rpcCall('transition_restaurant_order', {
      p_order_id: orderId,
      p_new_status: 'CANCELLED',
      p_reason: 'Out of stock',
    }, ownerAuth.access_token);
    assert.equal(declined.ok, true, `Restaurant decline failed: ${declined.raw}`);

    const [ord] = await restSelect(`orders?id=eq.${orderId}&select=status`);
    assert.equal(ord.status, 'CANCELLED');

    const refunds = await restSelect(`refund_requests?order_id=eq.${orderId}&select=id,status`);
    assert.equal(refunds.length, 1, 'Expected 1 refund_requests row after restaurant declined paid order');

    const res = await page.goto(`${BASE_URL}/o/${orderNum}`, { waitUntil: 'domcontentloaded' });
    assert.equal(res?.status(), 200);
  });
}
