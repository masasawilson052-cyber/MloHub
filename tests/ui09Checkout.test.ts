import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chooseCheckoutLayout } from '../components/checkout/chooseCheckoutLayout';
import { submitOrderWithPriceGuard } from '../utils/checkoutPriceGuard';
import { formatArrivalWindow } from '../utils/arrivalWindow';
import { DISCOVERY_EN } from '../i18n/discovery.en';
import { DISCOVERY_SW } from '../i18n/discovery.sw';

export async function runUi09CheckoutTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  async function check(name: string, fn: () => void | Promise<void>) {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] ${name}`);
    } catch (err) {
      failed++;
      console.error(`  [FAIL] ${name}:`, err);
    }
  }

  await check('UI-09: chooseCheckoutLayout picks A for new customer, B for returning, A if missing address and phone', () => {
    assert.equal(chooseCheckoutLayout({ completedOrdersCount: 0, hasSavedAddress: true, hasSavedPaymentNumber: true }), 'A');
    assert.equal(chooseCheckoutLayout({ completedOrdersCount: 3, hasSavedAddress: true, hasSavedPaymentNumber: true }), 'B');
    assert.equal(chooseCheckoutLayout({ completedOrdersCount: 2, hasSavedAddress: false, hasSavedPaymentNumber: false }), 'A');
  });

  await check('UI-09: submitOrderWithPriceGuard detects PRICE_CHANGED and refreshes preview without placing order', async () => {
    let submitted = 0;
    const res = await submitOrderWithPriceGuard({
      dto: {
        userId: 'u1',
        restaurantId: 'r1',
        branchId: 'b1',
        items: [],
        diningOption: 'Delivery',
        expectedTotalTzs: 21000,
      },
      previewParams: {
        branchId: 'b1',
        items: [],
        fulfillmentType: 'Delivery',
      },
      submitOrder: async () => {
        submitted++;
        throw new Error('409 PRICE_CHANGED:23500');
      },
      previewOrderPricing: async () => ({
        subtotalTzs: 21000,
        serviceFeeTzs: 500,
        deliveryFeeTzs: 2000,
        discountTzs: 0,
        vatTzs: 0,
        totalTzs: 23500,
        promotionId: null,
        promotionCode: null,
        promotionKind: null,
        promotionTitleEn: null,
        promotionTitleSw: null,
        promotionWarning: null,
      }),
    });
    assert.equal(submitted, 1);
    assert.equal(res.ok, false);
    assert.equal(res.priceChangedNewTotal, 23500);
    assert.equal(res.refreshedPreview?.totalTzs, 23500);
  });

  await check('UI-09: formatArrivalWindow formats server arrival times for ArrivalCard', () => {
    const win = formatArrivalWindow('2026-12-22T10:20:00Z', '2026-12-22T10:35:00Z', 'en');
    assert.match(win, /13:20.*13:35/);
  });

  await check('UI-09: Checkout i18n keys populated in EN and SW, including dropoff & trust copy', () => {
    const keys: (keyof typeof DISCOVERY_EN)[] = [
      'checkoutTitle',
      'checkoutArrivesLabel',
      'checkoutReadyForPickup',
      'checkoutDropoffHandToMe',
      'checkoutDropoffMeetAtGate',
      'checkoutDropoffLeaveAtDoor',
      'checkoutPayWithMethod',
      'checkoutPlaceCashOrder',
      'checkoutTrustLine',
      'checkoutBlockChooseAddress',
      'checkoutBlockEnterPhone',
    ];
    for (const k of keys) {
      assert(DISCOVERY_EN[k].length > 0, `Missing EN key ${k}`);
      assert(DISCOVERY_SW[k].length > 0, `Missing SW key ${k}`);
    }
  });

  await check('UI-09: app/checkout.tsx exists, OrderReviewModal.tsx deleted, and OrderService forwards dropoffPreference & wantsUtensils', () => {
    const root = path.resolve(__dirname, '..');
    assert(fs.existsSync(path.join(root, 'app/checkout.tsx')), 'app/checkout.tsx exists');
    assert(!fs.existsSync(path.join(root, 'components/checkout/OrderReviewModal.tsx')), 'OrderReviewModal.tsx deleted');
    const orderSvc = fs.readFileSync(path.join(root, 'services/OrderService.ts'), 'utf8');
    assert(orderSvc.includes('dropoffPreference') && orderSvc.includes('wantsUtensils'), 'OrderService forwards dropoffPreference & wantsUtensils');
    const hookSrc = fs.readFileSync(path.join(root, 'components/checkout/useCheckoutState.ts'), 'utf8');
    assert(hookSrc.includes('idempotencyKeyRef') && hookSrc.includes('isSubmittingRef'), 'useCheckoutState preserves idempotency key & double-tap guard');
  });

  return { passed, failed };
}
