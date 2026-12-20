import assert from 'node:assert/strict';
import {
  buildGoogleMapsDirectionsUrl,
  canSubmitUnverifiedFallback,
  resolveDeliveryCardPhase,
} from '../lib/deliveryScreenLogic';
import { COMMON_EN } from '../i18n/areas/common.en';
import { COMMON_SW } from '../i18n/areas/common.sw';

export async function runP94SelfDeliveryTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const check = async (name: string, fn: () => void | Promise<void>) => {
    try {
      await fn();
      console.log(`  [PASS] P9-4: ${name}`);
      passed++;
    } catch (err) {
      console.error(`  [FAIL] P9-4: ${name}:`, err);
      failed++;
    }
  };

  await check('Deliveries screen phase transitions cover en-route, arrived, code entry, locked, and unverified fallback', () => {
    assert.equal(
      resolveDeliveryCardPhase({
        order: { deliveryArrivedAt: null, handoffLocked: false },
        isEnteringCode: false,
        isUnverifiedFallback: false,
      }),
      'EN_ROUTE'
    );
    assert.equal(
      resolveDeliveryCardPhase({
        order: { deliveryArrivedAt: '2026-12-20T12:00:00Z', handoffLocked: false },
        isEnteringCode: false,
        isUnverifiedFallback: false,
      }),
      'ARRIVED'
    );
    assert.equal(
      resolveDeliveryCardPhase({
        order: { deliveryArrivedAt: '2026-12-20T12:00:00Z', handoffLocked: false },
        isEnteringCode: true,
        isUnverifiedFallback: false,
      }),
      'ENTER_CODE'
    );
    assert.equal(
      resolveDeliveryCardPhase({
        order: { deliveryArrivedAt: '2026-12-20T12:00:00Z', handoffLocked: true },
        isEnteringCode: true,
        isUnverifiedFallback: false,
      }),
      'LOCKED'
    );
    assert.equal(
      resolveDeliveryCardPhase({
        order: { deliveryArrivedAt: '2026-12-20T12:00:00Z', handoffLocked: true },
        isEnteringCode: true,
        isUnverifiedFallback: true,
      }),
      'UNVERIFIED_FALLBACK'
    );
  });

  await check('Google Maps directions URL uses exact pin coordinates when available and falls back to address', () => {
    assert.equal(
      buildGoogleMapsDirectionsUrl({ lat: -6.754, lng: 39.283, address: 'Masaki' }),
      'https://www.google.com/maps/dir/?api=1&destination=-6.754,39.283'
    );
    assert.equal(
      buildGoogleMapsDirectionsUrl({ lat: null, lng: null, address: 'Masaki, Dar es Salaam' }),
      'https://www.google.com/maps/search/?api=1&query=Masaki%2C%20Dar%20es%20Salaam'
    );
  });

  await check('unverified fallback requires both a photo URL and a 3+ character note', () => {
    assert.equal(canSubmitUnverifiedFallback({ photoUrl: '', note: 'Customer phone off' }), false);
    assert.equal(canSubmitUnverifiedFallback({ photoUrl: 'https://example.com/p.jpg', note: 'ok' }), false);
    assert.equal(canSubmitUnverifiedFallback({ photoUrl: 'https://example.com/p.jpg', note: 'Left at gate' }), true);
  });

  await check('all P9-4 delivery & customer handoff i18n keys exist in both EN and SW', () => {
    const enKeys = Object.keys(COMMON_EN).filter(
      (k) => k.startsWith('portal.delivery.') || k.startsWith('customer.delivery.')
    );
    assert(enKeys.length >= 25, 'Expected at least 25 P9-4 delivery i18n keys');
    for (const k of enKeys) {
      assert(COMMON_SW[k], `Missing SW translation for ${k}`);
    }
  });

  return { passed, failed };
}
