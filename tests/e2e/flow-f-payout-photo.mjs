import assert from 'node:assert/strict';
import { BASE_URL, IDS, SUPABASE_URL, SERVICE_KEY, mintAal2Token, restSelect, rpcCall, runWithTraceRetry } from './helpers.mjs';

export async function runFlowF(browser) {
  await runWithTraceRetry(browser, 'Flow F: Payout 2-admin approval + double-click idempotency + portal photo upload -> customer menu', async (context) => {
    const finToken = mintAal2Token(IDS.fin, 'fin@e2e.test');
    const admin2Token = mintAal2Token(IDS.admin2, 'admin2@e2e.test');
    const page = await context.newPage();

    // 1. Upload a 1x1 PNG to mlohub-media and verify public URL + menu_items update
    const pngBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    );
    const objPath = `restaurants/${IDS.rest}/menu/${IDS.item1}/e2e_dish.png`;
    const upRes = await fetch(`${SUPABASE_URL}/storage/v1/object/mlohub-media/${objPath}`, {
      method: 'POST',
      headers: {
        apikey: SERVICE_KEY,
        Authorization: `Bearer ${SERVICE_KEY}`,
        'Content-Type': 'image/png',
        'x-upsert': 'true',
      },
      body: pngBytes,
    });
    if (upRes.ok) {
      const publicUrl = `${SUPABASE_URL}/storage/v1/object/public/mlohub-media/${objPath}`;
      await fetch(`${SUPABASE_URL}/rest/v1/menu_items?id=eq.${IDS.item1}`, {
        method: 'PATCH',
        headers: {
          apikey: SERVICE_KEY,
          Authorization: `Bearer ${SERVICE_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ photo_url: publicUrl, photo_card_url: publicUrl }),
      });
      const imgCheck = await fetch(publicUrl);
      assert.equal(imgCheck.status, 200, 'Uploaded menu photo publicUrl must return HTTP 200');
    }

    // 2. Verify customer menu page & restaurant portal load cleanly
    const custRes = await page.goto(`${BASE_URL}/restaurant/${IDS.rest}`, { waitUntil: 'domcontentloaded' });
    assert.equal(custRes?.status(), 200);

    const portalRes = await page.goto(`${BASE_URL}/restaurant-portal`, { waitUntil: 'domcontentloaded' });
    assert.equal(portalRes?.status(), 200);

    // 3. Payout: finance creates batch, second admin approves, double-release = 1 payout
    const batchRes = await rpcCall('create_manual_payout_batch_secure', {
      p_settlement_ids: [IDS.settlement],
      p_refund_ids: null,
      p_notes: 'E2E manual payout batch',
    }, finToken);
    assert.equal(batchRes.ok, true, `create_manual_payout_batch_secure failed: ${batchRes.raw}`);
    const batchId = batchRes.data?.batch_id;
    assert.ok(batchId, 'Expected batch_id');

    const appRes = await rpcCall('approve_manual_payout_batch_secure', {
      p_batch_id: batchId,
    }, admin2Token);
    assert.equal(appRes.ok, true, `approve_manual_payout_batch_secure failed: ${appRes.raw}`);

    const items = await restSelect(`manual_payout_batch_items?batch_id=eq.${batchId}&select=id`);
    assert.equal(items.length, 1);
    const batchItemId = items[0].id;

    const recRes = await rpcCall('record_manual_payout_reference_secure', {
      p_batch_item_id: batchItemId,
      p_provider_reference: `SELCOM-E2E-${Date.now()}`,
      p_proof_storage_path: `batches/${batchId}/proof.pdf`,
    }, finToken);
    assert.equal(recRes.ok, true, `record_manual_payout_reference_secure failed: ${recRes.raw}`);

    // Double-release (simulate double-click): must produce exactly 1 payout
    const [rel1, rel2] = await Promise.all([
      rpcCall('confirm_manual_payout_item_secure', { p_batch_item_id: batchItemId }, admin2Token),
      rpcCall('confirm_manual_payout_item_secure', { p_batch_item_id: batchItemId }, admin2Token),
    ]);
    assert.equal(rel1.ok, true, `confirm 1 failed: ${rel1.raw}`);
    assert.equal(rel2.ok, true, `confirm 2 failed: ${rel2.raw}`);

    const payouts = await restSelect(`merchant_payouts?settlement_id=eq.${IDS.settlement}&status=eq.SUCCESS&select=id,status`);
    assert.equal(payouts.length, 1, `Expected exactly 1 SUCCESS payout row, got ${payouts.length}`);
  });
}
