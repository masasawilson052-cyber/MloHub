import assert from 'node:assert/strict';
import { resolveInitialDeviceLanguage } from '../lib/deviceLanguage';
import { buildPinnedAddressLabel, resolveQuoteCoordinates } from '../lib/pinPickerLogic';
import {
  clearBackSheetStackForTest,
  handleAndroidBackAction,
  registerBackSheet,
} from '../lib/androidBackHandler';
import {
  REVIEW_PROMPT_COOLDOWN_MS,
  shouldPromptForStoreReview,
} from '../lib/storeReviewPrompt';
import { canPlaceCheckoutOrder } from '../utils/checkoutPriceGuard';

export async function runP93CustomerNativeTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const check = async (name: string, fn: () => void | Promise<void>) => {
    try {
      await fn();
      console.log(`  [PASS] P9-3: ${name}`);
      passed++;
    } catch (err) {
      console.error(`  [FAIL] P9-3: ${name}:`, err);
      failed++;
    }
  };

  await check('device locale defaults to sw for Swahili tags and en otherwise', () => {
    assert.equal(resolveInitialDeviceLanguage('sw-TZ'), 'sw');
    assert.equal(resolveInitialDeviceLanguage('sw'), 'sw');
    assert.equal(resolveInitialDeviceLanguage('en-US'), 'en');
    assert.equal(resolveInitialDeviceLanguage(null), 'en');
  });

  await check('pinned delivery location formats landmark and overrides quote coordinates', () => {
    const label = buildPinnedAddressLabel('Msasani Peninsula', 'Near Puma Petrol');
    assert.equal(label, 'Msasani Peninsula (Near Puma Petrol)');
    assert.equal(buildPinnedAddressLabel('Msasani (Near Puma Petrol)', 'Near Puma Petrol'), 'Msasani (Near Puma Petrol)');

    const resolved = resolveQuoteCoordinates({
      pinnedCoords: { latitude: -6.755, longitude: 39.281 },
      fallbackCoords: { latitude: -6.7924, longitude: 39.2083 },
    });
    assert.deepEqual(resolved, { latitude: -6.755, longitude: 39.281 });
  });

  await check('Android back closes open sheets first and requires double-back on home tab', () => {
    clearBackSheetStackForTest();
    let sheetClosed = false;
    const unreg = registerBackSheet(() => {
      sheetClosed = true;
    });

    let exited = false;
    let prompted = false;
    const handledSheet = handleAndroidBackAction({
      isHomeTab: true,
      lastHomeBackMs: null,
      nowMs: 1000,
      onPromptExitAgain: () => {
        prompted = true;
      },
      onExit: () => {
        exited = true;
      },
    });
    assert.equal(handledSheet.handled, true);
    assert.equal(sheetClosed, true);
    assert.equal(prompted, false);
    assert.equal(exited, false);
    unreg();

    // First back on home tab prompts
    const firstBack = handleAndroidBackAction({
      isHomeTab: true,
      lastHomeBackMs: null,
      nowMs: 2000,
      onPromptExitAgain: () => {
        prompted = true;
      },
      onExit: () => {
        exited = true;
      },
    });
    assert.equal(firstBack.handled, true);
    assert.equal(prompted, true);
    assert.equal(exited, false);
    assert.equal(firstBack.nextLastHomeBackMs, 2000);

    // Second back within 2s exits
    const secondBack = handleAndroidBackAction({
      isHomeTab: true,
      lastHomeBackMs: 2000,
      nowMs: 3200,
      onPromptExitAgain: () => {},
      onExit: () => {
        exited = true;
      },
    });
    assert.equal(secondBack.handled, true);
    assert.equal(exited, true);
  });

  await check('store review prompt triggers only on >=3 completed orders, no open issue, and 90-day cooldown', () => {
    assert.equal(
      shouldPromptForStoreReview({
        completedOrderCount: 2,
        hasOpenIssue: false,
        lastPromptedAtMs: null,
        nowMs: 10_000,
      }),
      false
    );
    assert.equal(
      shouldPromptForStoreReview({
        completedOrderCount: 3,
        hasOpenIssue: true,
        lastPromptedAtMs: null,
        nowMs: 10_000,
      }),
      false
    );
    assert.equal(
      shouldPromptForStoreReview({
        completedOrderCount: 3,
        hasOpenIssue: false,
        lastPromptedAtMs: 10_000,
        nowMs: 10_000 + REVIEW_PROMPT_COOLDOWN_MS - 1000,
      }),
      false
    );
    assert.equal(
      shouldPromptForStoreReview({
        completedOrderCount: 3,
        hasOpenIssue: false,
        lastPromptedAtMs: 10_000,
        nowMs: 10_000 + REVIEW_PROMPT_COOLDOWN_MS + 1000,
      }),
      true
    );
  });

  await check('offline checkout guard blocks order placement when offline', () => {
    const allowedOffline = canPlaceCheckoutOrder({
      isOnline: false,
      isSubmitting: false,
      isDeliveryUnderMinimum: false,
      isPreviewLoading: false,
      previewError: null,
      serverPreview: {
        subtotalTzs: 10000,
        serviceFeeTzs: 500,
        deliveryFeeTzs: 2000,
        discountTzs: 0,
        totalTzs: 12500,
      },
    });
    assert.equal(allowedOffline, false);
  });

  return { passed, failed };
}
