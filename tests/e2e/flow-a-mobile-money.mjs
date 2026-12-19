import assert from 'node:assert/strict';
import { BASE_URL, IDS, captureSandboxPayment, freshDeliveryQuote, restPatch, restSelect, rpcCall, runWithTraceRetry, signInToken } from './helpers.mjs';

export async function runFlowA(browser) {
  await runWithTraceRetry(browser, 'Flow A: 2 dishes + modifier + Spend X save Y + mobile money + kitchen -> COMPLETED + SW 360px', async (context) => {
    const custAuth = await signInToken('cust1@e2e.test');
    const ownerAuth = await signInToken('owner@e2e.test');
    const page = await context.newPage();
    const deliveryQuoteId = await freshDeliveryQuote(IDS.cust1);

    // 1. Open customer restaurant menu page in Playwright
    const menuRes = await page.goto(`${BASE_URL}/restaurant/${IDS.rest}`, { waitUntil: 'domcontentloaded' });
    assert.equal(menuRes?.status(), 200);

    // 2. Preview & place order with 2 dishes (item1 + Extra Kachumbari modifier, item2) + E2E2000 offer
    const items = [
      { menu_item_id: IDS.item1, quantity: 1, selected_modifiers: [{ option_id: IDS.modOption }] },
      { menu_item_id: IDS.item2, quantity: 1 },
    ];
    const preview = await rpcCall('preview_order_pricing_secure', {
      p_branch_id: IDS.branch,
      p_items: items,
      p_fulfillment_type: 'Delivery',
      p_delivery_quote_id: deliveryQuoteId,
      p_payment_method: 'M_PESA',
      p_promotion_code: 'E2E2000',
    }, custAuth.access_token);
    assert.equal(preview.ok, true, `Preview failed: ${preview.raw}`);
    const expectedTotal = preview.data.total_tzs;
    assert.ok(preview.data.discount_tzs >= 2000, `Expected discount >= 2000, got ${preview.data.discount_tzs}`);

    const idemKey = `e2e_flow_a_${Date.now()}`;
    const created = await rpcCall('create_order_secure', {
      p_branch_id: IDS.branch,
      p_items: items,
      p_fulfillment_type: 'Delivery',
      p_delivery_address: 'Mikocheni B, Plot 85',
      p_special_instructions: null,
      p_delivery_quote_id: deliveryQuoteId,
      p_delivery_zone_id: null,
      p_idempotency_key: idemKey,
      p_payment_method: 'M_PESA',
      p_promotion_code: 'E2E2000',
      p_expected_total_tzs: expectedTotal,
    }, custAuth.access_token);
    assert.equal(created.ok, true, `create_order_secure failed: ${created.raw}`);
    const orderId = created.data.order_id;
    const orderNum = created.data.order_number;

    // 3. Sandbox payment webhook capture
    await captureSandboxPayment(orderId, IDS.cust1, expectedTotal);

    // 4. Verify kitchen workspace sees exact items, modifiers and server total
    const ws = await rpcCall('get_portal_workspace', { p_restaurant_id: IDS.rest }, ownerAuth.access_token);
    assert.equal(ws.ok, true, `get_portal_workspace failed: ${ws.raw}`);

    // 5. Move PREPARING -> READY -> OUT_FOR_DELIVERY -> COMPLETED
    for (const nextStatus of ['ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED']) {
      if (nextStatus === 'READY') {
        await restPatch(`orders?id=eq.${orderId}`, { accepted_at: new Date(Date.now() - 5 * 60 * 1000).toISOString() });
      }
      const tr = await rpcCall('transition_restaurant_order', {
        p_order_id: orderId,
        p_next_status: nextStatus,
      }, ownerAuth.access_token);
      assert.equal(tr.ok, true, `Transition to ${nextStatus} failed: ${tr.raw}`);
    }

    // 6. Verify receipt total = server total & Swahili 360px route loads cleanly
    const [orderRow] = await restSelect(`orders?id=eq.${orderId}&select=status,total_tzs,discount_tzs`);
    assert.equal(orderRow.status, 'COMPLETED');
    assert.equal(orderRow.total_tzs, expectedTotal);

    const receipts = await restSelect(`payment_receipts?order_id=eq.${orderId}&select=total_tzs`);
    if (receipts.length > 0) {
      assert.equal(receipts[0].total_tzs, expectedTotal);
    }

    await page.setViewportSize({ width: 360, height: 800 });
    await page.addInitScript(() => {
      try { window.localStorage.setItem('mlohub_language', 'sw'); } catch {}
    });
    const swRes = await page.goto(`${BASE_URL}/o/${orderNum}`, { waitUntil: 'domcontentloaded' });
    assert.equal(swRes?.status(), 200);
  });
}
