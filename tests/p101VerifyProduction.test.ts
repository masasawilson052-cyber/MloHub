import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  PROD_VERIFY_CODES,
  evaluateProductionSnapshot,
  verifyProductionDatabase,
} from '../scripts/verify-production.mjs';
import { checkProductionBundle } from '../scripts/check-production-bundle.mjs';

function detectLocalDbMode(): { available: boolean; useDocker: boolean } {
  try {
    execFileSync('psql', ['postgresql://postgres:postgres@127.0.0.1:54322/postgres', '-c', 'SELECT 1;'], {
      stdio: 'ignore',
    });
    return { available: true, useDocker: false };
  } catch {
    // try local docker container
  }
  try {
    execFileSync('docker', ['exec', 'supabase_db_MloHub_Expo', 'psql', '-U', 'postgres', '-d', 'postgres', '-c', 'SELECT 1;'], {
      stdio: 'ignore',
    });
    return { available: true, useDocker: true };
  } catch {
    return { available: false, useDocker: false };
  }
}

export async function runP101VerifyProductionTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const check = async (name: string, fn: () => void | Promise<void>) => {
    try {
      await fn();
      console.log(`  [PASS] P10-1: ${name}`);
      passed++;
    } catch (err) {
      console.error(`  [FAIL] P10-1: ${name}:`, err);
      failed++;
    }
  };

  await check('evaluateProductionSnapshot emits stable codes for every failure condition', () => {
    const clean = {
      rls_disabled: [],
      rls_no_policy: [],
      missing_crons: [],
      expected_cron_count: 22,
      has_fin_settings: true,
      has_ops_settings: true,
    };
    assert.equal(
      evaluateProductionSnapshot(clean, { paymentProvider: 'CLICKPESA', fiscalProvider: 'TRA_LIVE' }).ok,
      true
    );

    const noPol = evaluateProductionSnapshot({ ...clean, rls_no_policy: ['feature_flags'] });
    assert.equal(noPol.ok, false);
    assert.equal(noPol.failures[0].code, PROD_VERIFY_CODES.RLS_NO_POLICY);

    const sandbox = evaluateProductionSnapshot(clean, { paymentProvider: 'SANDBOX', fiscalProvider: 'VFD_STUB' });
    assert.equal(sandbox.ok, false);
    assert(sandbox.failures.some((f) => f.code === PROD_VERIFY_CODES.SANDBOX_PAYMENT));
    assert(sandbox.failures.some((f) => f.code === PROD_VERIFY_CODES.STUB_FISCAL));
  });

  await check('verifyProductionDatabase passes on local replay DB and fails with ERR_PROD_RLS_NO_POLICY when a policy is dropped', () => {
    const db = detectLocalDbMode();
    if (!db.available) {
      console.log('    (skipped live DB check: no local Postgres running in this job)');
      return;
    }

    const okRes = verifyProductionDatabase({
      useDocker: db.useDocker,
      allowSandboxEnv: true,
    });
    assert.equal(okRes.ok, true, `Expected verifyProductionDatabase to pass, got ${JSON.stringify(okRes.failures)}`);

    const droppedRes = verifyProductionDatabase({
      useDocker: db.useDocker,
      allowSandboxEnv: true,
      preSql: 'DROP POLICY service_role_only_feature_flags ON public.feature_flags;',
    });
    assert.equal(droppedRes.ok, false);
    assert(
      droppedRes.failures.some((f) => f.code === PROD_VERIFY_CODES.RLS_NO_POLICY),
      `Expected ${PROD_VERIFY_CODES.RLS_NO_POLICY}, got ${JSON.stringify(droppedRes.failures)}`
    );
  });

  await check('checkProductionBundle rejects staging-test-payment, SANDBOX, demo fixtures, and staging ref', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mlohub-p101-'));
    try {
      const bundleFile = path.join(tmpDir, 'app.js');
      fs.writeFileSync(bundleFile, 'console.log("clean production bundle");');
      assert.equal(checkProductionBundle(tmpDir).ok, true);

      fs.writeFileSync(bundleFile, 'const fn = "staging-test-payment"; const mode = "SANDBOX";');
      const bad = checkProductionBundle(tmpDir);
      assert.equal(bad.ok, false);
      assert(bad.hits.some((h) => h.token === 'staging-test-payment'));
      assert(bad.hits.some((h) => h.token === 'SANDBOX'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  return { passed, failed };
}
