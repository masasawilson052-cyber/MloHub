import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  dismissSoftUpdateBanner,
  evaluateVersionGate,
  GATE_LAST_CHECK_KEY,
  SOFT_BANNER_INTERVAL_MS,
  VERSION_GATE_CHECK_INTERVAL_MS,
} from '../lib/appVersionGate';
import { shouldApplyOtaUpdate } from '../lib/otaUpdates';

export async function runP92UpdateGateAndOtaTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;
  console.log('\n--- P9-2 App Version Gate, Offline Safety, Soft Banner & Partner Kitchen-Idle OTA ---');

  const test = async (name: string, fn: () => Promise<void> | void) => {
    try {
      await fn();
      console.log(`  ✓ ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ✗ ${name}:`, err);
      failed++;
    }
  };

  const makeStorage = () => {
    const map = new Map<string, string>();
    return {
      getItem: async (k: string) => map.get(k) ?? null,
      setItem: async (k: string, v: string) => {
        map.set(k, v);
      },
      map,
    };
  };

  await test('1. Offline / network failure never blocks the user', async () => {
    const storage = makeStorage();
    const res = await evaluateVersionGate({
      variant: 'customer',
      platform: 'android',
      currentVersion: '1.0.0',
      nowMs: 1_000_000,
      storage,
      fetchPolicy: async () => {
        throw new Error('Network request failed');
      },
    });
    assert.equal(res.status, 'OK');
    assert.equal(res.offlineFallback, true);
    assert.equal(res.showBanner, false);
  });

  await test('2. SOFT banner appears once per day and is suppressed after dismissal until 24h elapse', async () => {
    const storage = makeStorage();
    const t0 = 10_000_000;
    const fetchSoft = async () => ({
      status: 'SOFT' as const,
      min_supported_version: '1.0.0',
      latest_version: '1.2.0',
      store_url: 'https://play.google.com/store/apps/details?id=com.mlohub.app',
      message_en: 'Update available',
      message_sw: 'Toleo jipya linapatikana',
    });

    const first = await evaluateVersionGate({
      variant: 'customer',
      platform: 'android',
      currentVersion: '1.0.0',
      nowMs: t0,
      storage,
      fetchPolicy: fetchSoft,
    });
    assert.equal(first.status, 'SOFT');
    assert.equal(first.showBanner, true);

    await dismissSoftUpdateBanner(storage, t0 + 1000);

    // 7 hours later (> 6h check interval, < 24h dismiss interval) -> still suppressed
    const sevenHoursLater = t0 + VERSION_GATE_CHECK_INTERVAL_MS + 3600_000;
    const second = await evaluateVersionGate({
      variant: 'customer',
      platform: 'android',
      currentVersion: '1.0.0',
      nowMs: sevenHoursLater,
      storage,
      fetchPolicy: fetchSoft,
    });
    assert.equal(second.status, 'SOFT');
    assert.equal(second.showBanner, false);

    // 25 hours later -> banner shows again
    const nextDay = t0 + SOFT_BANNER_INTERVAL_MS + 3600_000;
    const third = await evaluateVersionGate({
      variant: 'customer',
      platform: 'android',
      currentVersion: '1.0.0',
      nowMs: nextDay,
      storage,
      fetchPolicy: fetchSoft,
    });
    assert.equal(third.status, 'SOFT');
    assert.equal(third.showBanner, true);
    assert.ok(storage.map.has(GATE_LAST_CHECK_KEY));
  });

  await test('3. Partner app never applies OTA update while kitchen has open orders, and applies when idle', () => {
    assert.equal(
      shouldApplyOtaUpdate({ variant: 'partner', kitchenOpenOrderCount: 2, hasPendingUpdate: true }),
      false
    );
    assert.equal(
      shouldApplyOtaUpdate({ variant: 'partner', kitchenOpenOrderCount: 0, hasPendingUpdate: true }),
      true
    );
    assert.equal(
      shouldApplyOtaUpdate({ variant: 'customer', kitchenOpenOrderCount: 3, hasPendingUpdate: true }),
      true
    );
    assert.equal(
      shouldApplyOtaUpdate({ variant: 'partner', kitchenOpenOrderCount: 0, hasPendingUpdate: false }),
      false
    );
  });

  await test('4. docs/mobile-release.md documents preview, 10% -> 1h Sentry -> 100%, and eas update:rollback', () => {
    const doc = fs.readFileSync(path.resolve(process.cwd(), 'docs/mobile-release.md'), 'utf8');
    assert.ok(doc.includes('preview') && doc.includes('10%') && doc.includes('1 hour') && doc.includes('eas update:rollback'));
  });

  console.log(`P9-2 App Version Gate & OTA Updates: ${passed} passed, ${failed} failed.`);
  return { passed, failed };
}
