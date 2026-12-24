import assert from 'node:assert/strict';
import http from 'node:http';
import { VfdApiProvider, createFiscalReceiptProvider } from '../supabase/functions/_shared/fiscal/FiscalReceiptProvider';
import { compareSettlementReport } from '../supabase/functions/_shared/payments/dailyReconciliation';
import { namesMatchForPayout } from '../supabase/functions/_shared/payouts/PayoutGateway';
import { extractClientIp, isWebhookIpAllowed } from '../supabase/functions/_shared/payments/webhookAllowlist';
import { translate } from '../i18n/translate';

export async function runP102LiveMoneyTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  async function check(name: string, fn: () => Promise<void> | void) {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] P10-2: ${name}`);
    } catch (err) {
      failed++;
      console.error(`  [FAIL] P10-2: ${name}:`, err);
    }
  }

  await check('VfdApiProvider contract test against fake VFD server (success, timeout, 4xx, duplicate)', async () => {
    let mode: 'success' | 'timeout' | '4xx' | 'duplicate' = 'success';

    const server = http.createServer((req, res) => {
      if (req.method !== 'POST' || req.url !== '/v1/receipts') {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: 'NOT_FOUND' }));
        return;
      }
      if (req.headers.authorization !== 'Bearer vfd_test_secret') {
        res.statusCode = 401;
        res.end(JSON.stringify({ error: 'UNAUTHORIZED' }));
        return;
      }

      if (mode === 'timeout') {
        setTimeout(() => {
          if (!res.writableEnded) {
            res.statusCode = 200;
            res.end(JSON.stringify({ ok: true }));
          }
        }, 250);
        return;
      }

      if (mode === '4xx') {
        res.statusCode = 422;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'INVALID_TIN_OR_AMOUNT' }));
        return;
      }

      if (mode === 'duplicate') {
        res.statusCode = 409;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            duplicate: true,
            receipt_number: 'VFD-2026-0001',
            verification_code: 'TRA998877',
            qr_url: 'https://verify.tra.go.tz/TRA998877',
          })
        );
        return;
      }

      res.statusCode = 201;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          receipt_number: 'VFD-2026-0001',
          verification_code: 'TRA998877',
          qr_url: 'https://verify.tra.go.tz/TRA998877',
        })
      );
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const addr = server.address();
      assert(addr && typeof addr === 'object');
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      const provider = new VfdApiProvider({ baseUrl, apiKey: 'vfd_test_secret', timeoutMs: 2000 });
      const timeoutProvider = new VfdApiProvider({ baseUrl, apiKey: 'vfd_test_secret', timeoutMs: 80 });
      const sampleReq = {
        id: 'fr-001',
        sourceType: 'PAYMENT_RECEIPT' as const,
        sourceId: 'MLO-2026-000001',
        taxableAmountTzs: 1500,
        vatAmountTzs: 229,
      };

      mode = 'success';
      const ok = await provider.submit(sampleReq);
      assert.equal(ok.status, 'CONFIRMED');
      assert.equal(ok.receiptNumber, 'VFD-2026-0001');
      assert.equal(ok.verificationCode, 'TRA998877');
      assert.equal(ok.qrPayload, 'https://verify.tra.go.tz/TRA998877');

      mode = 'timeout';
      const timedOut = await timeoutProvider.submit(sampleReq);
      assert.equal(timedOut.status, 'FAILED');
      assert.equal(timedOut.retryable, true);
      assert.match(String(timedOut.errorMessage), /TIMEOUT/i);

      mode = '4xx';
      const badReq = await provider.submit(sampleReq);
      assert.equal(badReq.status, 'FAILED');
      assert.equal(badReq.retryable, false);
      assert.equal(badReq.errorMessage, 'INVALID_TIN_OR_AMOUNT');

      mode = 'duplicate';
      const dup = await provider.submit(sampleReq);
      assert.equal(dup.status, 'CONFIRMED');
      assert.equal(dup.duplicate, true);
      assert.equal(dup.verificationCode, 'TRA998877');

      assert.throws(() => createFiscalReceiptProvider('VFD_STUB', 'production'), /forbidden in production/i);
    } finally {
      server.close();
    }
  });

  await check('compareSettlementReport detects one missing and one wrong amount', () => {
    const res = compareSettlementReport(
      [
        { id: 'p1', provider_reference: 'REF-1', merchant_reference: 'M-1', amount_tzs: 10000, status: 'SUCCESS' },
        { id: 'p2', provider_reference: 'REF-2', merchant_reference: 'M-2', amount_tzs: 15000, status: 'SUCCESS' },
        { id: 'p3', provider_reference: 'REF-3', merchant_reference: 'M-3', amount_tzs: 8000, status: 'SUCCESS' },
      ],
      [
        { reference: 'REF-1', amountTzs: 10000 },
        { reference: 'REF-2', amountTzs: 14500 },
        { reference: 'REF-4', amountTzs: 5000 },
      ]
    );

    assert.equal(res.matched, 1);
    assert.equal(res.missingOurs, 1);
    assert.equal(res.missingTheirs, 1);
    assert.equal(res.amountDiffTzs, 500 + 5000 + 8000);
    assert.equal(res.hasMismatch, true);
  });

  await check('payout name lookup matching and webhook IP allowlist enforcement', () => {
    assert.equal(namesMatchForPayout('Mama Ntilie Kitchen', 'MAMA NTILIE KITCHEN LTD'), true);
    assert.equal(namesMatchForPayout('Mama Ntilie Kitchen', 'John Doe Trading'), false);

    const ip = extractClientIp({ 'x-forwarded-for': '41.59.10.22, 10.0.0.1' });
    assert.equal(ip, '41.59.10.22');

    assert.equal(isWebhookIpAllowed('41.59.10.22', '41.59.10.0/24', 'production').allowed, true);
    const blocked = isWebhookIpAllowed('198.51.100.7', '41.59.10.0/24', 'production');
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.errorCode, 'WEBHOOK_IP_NOT_ALLOWED');

    const noCfg = isWebhookIpAllowed('41.59.10.22', '', 'production');
    assert.equal(noCfg.allowed, false);
    assert.equal(noCfg.errorCode, 'WEBHOOK_IP_ALLOWLIST_NOT_CONFIGURED');
  });

  await check('TRA fiscal receipt i18n keys exist in EN and SW', () => {
    for (const key of [
      'payments.fiscal.title',
      'payments.fiscal.receiptNumber',
      'payments.fiscal.verificationCode',
      'payments.fiscal.verifyLink',
      'payments.fiscal.statementTitle',
      'payments.fiscal.statementEmpty',
    ]) {
      const en = translate(key, 'en');
      const sw = translate(key, 'sw');
      assert(en && en !== key, `Missing EN translation for ${key}`);
      assert(sw && sw !== key, `Missing SW translation for ${key}`);
    }
  });

  return { passed, failed };
}
