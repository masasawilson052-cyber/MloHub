import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createReleaseKeySession } from '../components/admin/settlements/useSettlementsPayouts';

export function runP86SloAndPayoutRetryTests(): { passed: number; failed: number } {
  let passed = 0;
  let failed = 0;
  console.log('\n--- P8-6 SLOs, Health Endpoint & Payout Retry Key ---');

  const test = (name: string, fn: () => void) => {
    try {
      fn();
      console.log(`  ✓ ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ✗ ${name}:`, err);
      failed++;
    }
  };

  test('1. Payout release dialog reuses same idempotency key across retries and returns idempotent result', () => {
    const session = createReleaseKeySession();
    const k1 = session.open('settle_1');
    const seen = new Map<string, { success: boolean; payoutId: string; idempotent?: boolean }>();

    const executeMock = (key: string) => {
      if (seen.has(key)) {
        return { ...seen.get(key)!, idempotent: true };
      }
      const res = { success: true, payoutId: 'pay_001' };
      seen.set(key, res);
      return res;
    };

    const submit1Key = session.getOrCreate('settle_1');
    const r1 = executeMock(submit1Key);
    // Simulate timeout retry in the SAME open dialog
    const submit2Key = session.getOrCreate('settle_1');
    const r2 = executeMock(submit2Key);

    assert.equal(submit1Key, k1);
    assert.equal(submit2Key, k1);
    assert.equal(r1.payoutId, 'pay_001');
    assert.equal(r2.payoutId, 'pay_001');
    assert.equal(r2.idempotent, true);

    // Opening a new dialog generates a fresh key
    const k2 = session.open('settle_1');
    assert.notEqual(k2, k1);
  });

  test('2. payment-webhook has GET /health returning 200 without DB or secrets', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/payment-webhook/index.ts'),
      'utf8'
    );
    assert.ok(src.includes("req.method === 'GET' && url.pathname.endsWith('/health')"));
    assert.ok(src.includes('return response(200,'));
  });

  test('3. docs/slo.md, docs/monitoring.md, and docs/incident-response.md contain P8-6 sections', () => {
    const slo = fs.readFileSync(path.resolve(process.cwd(), 'docs/slo.md'), 'utf8');
    const mon = fs.readFileSync(path.resolve(process.cwd(), 'docs/monitoring.md'), 'utf8');
    const inc = fs.readFileSync(path.resolve(process.cwd(), 'docs/incident-response.md'), 'utf8');
    assert.ok(slo.includes('99.5%') && slo.includes('99.8%') && slo.includes('14x') && slo.includes('6x'));
    assert.ok(mon.includes('get_server_time') && mon.includes('payment-webhook/health'));
    assert.ok(inc.includes('Service Is Down or Slow') && inc.includes('Tunapata hitilafu'));
  });

  console.log(`P8-6 SLOs, Health Endpoint & Payout Retry Key: ${passed} passed, ${failed} failed.`);
  return { passed, failed };
}
