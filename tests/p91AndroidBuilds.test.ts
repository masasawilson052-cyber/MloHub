import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildExpoConfig } from '../app.config';
import { resolveVariantRouteRedirect } from '../lib/variantRouteGuard';
import { getCustomerTabVisibility } from '../lib/featureFlags';
import { filterPushTokensByVariant } from '../supabase/functions/process-notification-outbox/channels/pushLogic';

export function runP91AndroidBuildsTests(): { passed: number; failed: number } {
  let passed = 0;
  let failed = 0;
  console.log('\n--- P9-1 Android Variants, Route Guards, Pilot Flags, Push Routing & App Links ---');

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

  test('1. app.config.ts produces customer & partner configs with distinct name/package/scheme/runtimeVersion/channel', () => {
    const cust = buildExpoConfig({ APP_VARIANT: 'customer', EAS_BUILD_PROFILE: 'customer-preview' });
    assert.equal(cust.name, 'MloHub');
    assert.equal(cust.android?.package, 'com.mlohub.app');
    assert.equal(cust.scheme, 'mlohub');
    assert.deepEqual(cust.runtimeVersion, { policy: 'appVersion' });
    assert.equal((cust.updates?.requestHeaders as Record<string, string>)['expo-channel-name'], 'preview');

    const partner = buildExpoConfig({ APP_VARIANT: 'partner', EAS_BUILD_PROFILE: 'partner-production', EXPO_PUBLIC_APP_ENV: 'production' });
    assert.equal(partner.name, 'MloHub Partner');
    assert.equal(partner.android?.package, 'com.mlohub.partner');
    assert.equal(partner.scheme, 'mlohub-partner');
    assert.deepEqual(partner.runtimeVersion, { policy: 'appVersion' });
    assert.equal((partner.updates?.requestHeaders as Record<string, string>)['expo-channel-name'], 'production');
  });

  test('2. Variant route guard blocks customer from /admin|/restaurant-portal|/partner and partner from (tabs)|/admin', () => {
    assert.equal(resolveVariantRouteRedirect('customer', ['admin']), '/(tabs)');
    assert.equal(resolveVariantRouteRedirect('customer', ['restaurant-portal']), '/(tabs)');
    assert.equal(resolveVariantRouteRedirect('customer', ['partner']), '/(tabs)');
    assert.equal(resolveVariantRouteRedirect('customer', ['(tabs)']), null);

    assert.equal(resolveVariantRouteRedirect('partner', ['(tabs)']), '/partner');
    assert.equal(resolveVariantRouteRedirect('partner', ['admin']), '/partner');
    assert.equal(resolveVariantRouteRedirect('partner', ['partner']), null);

    assert.equal(resolveVariantRouteRedirect('unified', ['admin']), null);
    assert.equal(resolveVariantRouteRedirect('unified', ['(tabs)']), null);
  });

  test('3. Pilot scope flags hide custom and bookings entry rows when off and show when active', () => {
    const off = getCustomerTabVisibility({ customMeals: false, reservations: false });
    assert.equal(off.showCustomEntry, false);
    assert.equal(off.showBookingsEntry, false);

    const on = getCustomerTabVisibility({ customMeals: true, reservations: true });
    assert.equal(on.showCustomEntry, true);
    assert.equal(on.showBookingsEntry, true);
  });

  test('4. Outbox push routing sends kitchen events only to partner tokens and customer events only to customer tokens', () => {
    const tokens = [
      { id: 't_cust', expo_token: 'ExponentPushToken[cust]', platform: 'android', app_variant: 'customer' },
      { id: 't_part', expo_token: 'ExponentPushToken[part]', platform: 'android', app_variant: 'partner' },
      { id: 't_uni', expo_token: 'ExponentPushToken[uni]', platform: 'android', app_variant: 'unified' },
    ];

    const kitchenOut = filterPushTokensByVariant(tokens, 'kitchen', 'RESTAURANT_NEW_PAID_ORDER');
    assert.deepEqual(kitchenOut.map((t) => t.id), ['t_part', 't_uni']);

    const custOut = filterPushTokensByVariant(tokens, 'orders', 'ORDER_ACCEPTED');
    assert.deepEqual(custOut.map((t) => t.id), ['t_cust', 't_uni']);
  });

  test('5. public/.well-known/assetlinks.json has valid shape and lists both packages', () => {
    const raw = fs.readFileSync(
      path.resolve(process.cwd(), 'public/.well-known/assetlinks.json'),
      'utf8'
    );
    const json = JSON.parse(raw);
    assert.ok(Array.isArray(json) && json.length >= 2);
    const packages = json.map((entry: any) => entry?.target?.package_name);
    assert.ok(packages.includes('com.mlohub.app'));
    assert.ok(packages.includes('com.mlohub.partner'));
    for (const entry of json) {
      assert.deepEqual(entry.relation, ['delegate_permission/common.handle_all_urls']);
      assert.equal(entry.target?.namespace, 'android_app');
      assert.ok(Array.isArray(entry.target?.sha256_cert_fingerprints) && entry.target.sha256_cert_fingerprints.length >= 1);
    }
  });

  test('6. web export without APP_VARIANT stays unified (portal and admin reachable)', () => {
    const webEnv: Record<string, string | undefined> = {};
    buildExpoConfig(webEnv);
    assert.equal(webEnv.EXPO_PUBLIC_APP_VARIANT, undefined);
    assert.equal(resolveVariantRouteRedirect('unified', ['restaurant-portal']), null);
    const nativeEnv: Record<string, string | undefined> = { APP_VARIANT: 'partner' };
    buildExpoConfig(nativeEnv);
    assert.equal(nativeEnv.EXPO_PUBLIC_APP_VARIANT, 'partner');
  });

  console.log(`P9-1 Android Variants, Guards, Flags, Push & App Links: ${passed} passed, ${failed} failed.`);
  return { passed, failed };
}
