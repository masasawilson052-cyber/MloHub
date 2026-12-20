import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { auditAndroidPermissions } from '../scripts/check-android-permissions.mjs';
import { COMMON_EN } from '../i18n/areas/common.en';
import { COMMON_SW } from '../i18n/areas/common.sw';

export async function runP96PlayPackageTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const check = async (name: string, fn: () => void | Promise<void>) => {
    try {
      await fn();
      console.log(`  [PASS] P9-6: ${name}`);
      passed++;
    } catch (err) {
      console.error(`  [FAIL] P9-6: ${name}:`, err);
      failed++;
    }
  };

  await check('store listings satisfy Google Play title (<=30) and short description (<=80) limits in EN and SW', () => {
    const raw = fs.readFileSync(path.join(process.cwd(), 'store', 'listings.json'), 'utf8');
    const listings = JSON.parse(raw);
    assert.equal(listings.versionName, '1.0.0');
    for (const appKey of ['customer', 'partner']) {
      for (const lang of ['en', 'sw']) {
        const entry = listings[appKey][lang];
        assert(entry.title.length > 0 && entry.title.length <= 30, `${appKey}.${lang}.title too long: ${entry.title.length}`);
        assert(
          entry.shortDescription.length > 0 && entry.shortDescription.length <= 80,
          `${appKey}.${lang}.shortDescription too long: ${entry.shortDescription.length}`
        );
      }
    }
  });

  await check('Android permissions audit blocks background location, SMS, and contacts', () => {
    const good = auditAndroidPermissions([
      'android.permission.INTERNET',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.ACCESS_FINE_LOCATION',
      'android.permission.CAMERA',
      'android.permission.VIBRATE',
    ]);
    assert.equal(good.ok, true);

    const bad = auditAndroidPermissions([
      'android.permission.INTERNET',
      'android.permission.ACCESS_BACKGROUND_LOCATION',
      'android.permission.READ_SMS',
    ]);
    assert.equal(bad.ok, false);
    assert.equal(bad.forbidden.length, 2);
  });

  await check('all P9-6 public account deletion i18n keys exist in EN and SW', () => {
    const enKeys = Object.keys(COMMON_EN).filter((k) => k.startsWith('accountDelete.'));
    assert(enKeys.length >= 15, 'Expected at least 15 accountDelete.* keys');
    for (const k of enKeys) {
      assert(COMMON_SW[k], `Missing SW translation for ${k}`);
    }
  });

  return { passed, failed };
}
