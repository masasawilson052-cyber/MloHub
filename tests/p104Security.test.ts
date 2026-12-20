import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  enforcePaymentMethodsRateLimit,
  enforceRefundRateLimits,
} from '../supabase/functions/_shared/security/endpointRateLimits';
import { verifyTurnstileToken } from '../supabase/functions/_shared/security/turnstile';
// @ts-expect-error ESM script without .d.ts
import { auditSqlSecurityDefiner } from '../scripts/audit-security-definer.mjs';

function createMockRateLimitSupabase() {
  const counts = new Map<string, number>();
  return {
    async rpc(fnName: string, args: { p_rate_key: string; p_max_hits: number }) {
      assert.equal(fnName, 'consume_rate_limit');
      const next = (counts.get(args.p_rate_key) || 0) + 1;
      counts.set(args.p_rate_key, next);
      const allowed = next <= args.p_max_hits;
      return {
        data: {
          allowed,
          remaining: Math.max(0, args.p_max_hits - next),
          reset_at: new Date(Date.now() + 60_000).toISOString(),
          current_hits: next,
        },
        error: null,
      };
    },
  };
}

export async function runP104SecurityTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  async function check(name: string, fn: () => Promise<void> | void) {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] P10-4: ${name}`);
    } catch (err) {
      failed++;
      console.error(`  [FAIL] P10-4: ${name}:`, err);
    }
  }

  await check('request-refund rate limiter blocks the 6th user refund request and 4th order refund', async () => {
    const sb = createMockRateLimitSupabase();
    for (let i = 1; i <= 5; i++) {
      const res = await enforceRefundRateLimits(sb, 'user-1', `ord-${i}`, '1.2.3.4');
      assert.equal(res.allowed, true, `Request ${i} should be allowed`);
    }
    const sixth = await enforceRefundRateLimits(sb, 'user-1', 'ord-6', '1.2.3.4');
    assert.equal(sixth.allowed, false);
    assert.equal(sixth.errorCode, 'REFUND_USER_DAILY_LIMIT_EXCEEDED');

    const sb2 = createMockRateLimitSupabase();
    for (let i = 1; i <= 3; i++) {
      const res = await enforceRefundRateLimits(sb2, `user-${i}`, 'ord-same', '1.2.3.4');
      assert.equal(res.allowed, true);
    }
    const fourthOrder = await enforceRefundRateLimits(sb2, 'user-4', 'ord-same', '1.2.3.4');
    assert.equal(fourthOrder.allowed, false);
    assert.equal(fourthOrder.errorCode, 'REFUND_ORDER_LIMIT_EXCEEDED');
  });

  await check('payment-methods rate limiter blocks the 61st request per user per hour', async () => {
    const sb = createMockRateLimitSupabase();
    for (let i = 1; i <= 60; i++) {
      const res = await enforcePaymentMethodsRateLimit(sb, 'user-pm', '1.2.3.4');
      assert.equal(res.allowed, true);
    }
    const sixtyFirst = await enforcePaymentMethodsRateLimit(sb, 'user-pm', '1.2.3.4');
    assert.equal(sixtyFirst.allowed, false);
    assert.equal(sixtyFirst.errorCode, 'PAYMENT_METHODS_RATE_LIMITED');
  });

  await check('Turnstile rejects missing/failed web token and skips native platforms', async () => {
    const missing = await verifyTurnstileToken({
      token: '',
      platform: 'web',
      secretKey: 'turnstile-secret',
      appEnv: 'production',
    });
    assert.equal(missing.ok, false);
    assert.equal(missing.errorCode, 'TURNSTILE_REQUIRED');

    const rejected = await verifyTurnstileToken({
      token: 'bad-token',
      platform: 'web',
      secretKey: 'turnstile-secret',
      appEnv: 'production',
      fetchFn: async () => new Response(JSON.stringify({ success: false }), { status: 200 }),
    });
    assert.equal(rejected.ok, false);
    assert.equal(rejected.errorCode, 'TURNSTILE_FAILED');

    const ok = await verifyTurnstileToken({
      token: 'good-token',
      platform: 'web',
      secretKey: 'turnstile-secret',
      appEnv: 'production',
      fetchFn: async () => new Response(JSON.stringify({ success: true }), { status: 200 }),
    });
    assert.equal(ok.ok, true);

    const nativeSkip = await verifyTurnstileToken({
      token: '',
      platform: 'android',
      secretKey: 'turnstile-secret',
      appEnv: 'production',
    });
    assert.equal(nativeSkip.ok, true);
    assert.equal(nativeSkip.skipped, true);
  });

  await check('audit-security-definer fails on a planted bad SECURITY DEFINER function', () => {
    const badSql = `
      CREATE OR REPLACE FUNCTION public.bad_unprotected_rpc(p_id UUID)
      RETURNS JSONB
      LANGUAGE plpgsql
      SECURITY DEFINER
      AS $$
      BEGIN
        RETURN jsonb_build_object('ok', true);
      END;
      $$;
    `;
    const res = auditSqlSecurityDefiner(badSql, 'planted.sql');
    assert.equal(res.checked, 1);
    assert(res.violations.some((v: { reason: string }) => v.reason === 'MISSING_SET_SEARCH_PATH'));
    assert(
      res.violations.some((v: { reason: string }) => v.reason === 'MISSING_AUTH_CHECK_IN_FIRST_STATEMENTS')
    );
  });

  await check('docs/threat-model.md and docs/key-rotation.md exist with required sections', () => {
    const tm = fs.readFileSync(path.resolve(__dirname, '../docs/threat-model.md'), 'utf8');
    const kr = fs.readFileSync(path.resolve(__dirname, '../docs/key-rotation.md'), 'utf8');
    for (const term of ['OTP pumping', 'Refund abuse', 'Webhook forgery', 'SECURITY DEFINER']) {
      assert(tm.includes(term), `threat-model.md missing ${term}`);
    }
    for (const term of ['SUPABASE_SERVICE_ROLE_KEY', 'SELCOM_API_KEY', 'VFD_API_KEY', 'ANALYTICS_USER_PEPPER']) {
      assert(kr.includes(term), `key-rotation.md missing ${term}`);
    }
  });

  return { passed, failed };
}
