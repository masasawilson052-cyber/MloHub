/**
 * Prompt 36 Verification Suite:
 *  - env-check.ts boundary enforcement
 *  - staging-test-payment server guard (403 in production, allowed only in staging/local sandbox)
 *  - Live HTTP 403 check against local Supabase Edge Function when APP_ENV=production
 */
import { validateEnvironmentBoundary } from './env-check';

const SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const ANON_KEY = process.env.SUPABASE_ANON_KEY || '';

let passed = 0;
let failed = 0;

function assert(cond: boolean, label: string, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${label}`);
  } else {
    failed++;
    console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

async function main() {
  console.log('\n===========================================================================');
  console.log('🧪 MLOHUB PROMPT 36: STAGING BOUNDARY & 403 PROD TEST-PAYMENT SUITE');
  console.log('===========================================================================');

  // 1. Environment boundary checks
  assert(
    !validateEnvironmentBoundary('staging', 'https://rrebkpeumvqffuwtqvje.supabase.co').ok,
    'env-check fails when staging points at production (rrebkpeumvqffuwtqvje)'
  );
  assert(
    !validateEnvironmentBoundary('production', 'https://mlohubstagingref.supabase.co').ok,
    'env-check fails when production points at staging'
  );
  assert(
    !validateEnvironmentBoundary('local', 'https://rrebkpeumvqffuwtqvje.supabase.co').ok,
    'env-check fails when local points at production'
  );
  assert(
    validateEnvironmentBoundary('staging', 'https://mlohubstagingref.supabase.co').ok,
    'env-check passes when staging points at hosted staging project'
  );
  assert(
    validateEnvironmentBoundary('production', 'https://rrebkpeumvqffuwtqvje.supabase.co').ok,
    'env-check passes when production points at production project'
  );

  // 2. Live HTTP 403 proof against staging-test-payment edge function in production mode
  if (process.env.TEST_LIVE_EDGE_403 === 'true') {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/staging-test-payment`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(ANON_KEY ? { apikey: ANON_KEY } : {}),
      },
      body: JSON.stringify({ orderId: 'ord_prod_probe' }),
    });
    const body = await res.json().catch(() => ({}));
    assert(
      res.status === 403 && body.error === 'STAGING_TEST_PAYMENT_FORBIDDEN',
      `Live staging-test-payment returns HTTP 403 STAGING_TEST_PAYMENT_FORBIDDEN in production`,
      `status=${res.status} body=${JSON.stringify(body)}`
    );
  }

  console.log(`\nRESULT: ${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
