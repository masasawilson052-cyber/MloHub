import assert from 'node:assert/strict';
import { createTestHarness, SuiteResult } from './harness';
import type { ServerOrderPricingPreview } from '../utils/cartOfferProgress';
import {
  buildPreviewOrderPricingParams,
  canPlaceCheckoutOrder,
  parsePriceChangedError,
  resolvePreviewDiscountTitle,
  submitOrderWithPriceGuard,
} from '../utils/checkoutPriceGuard';

export async function runP76CheckoutPriceGuardTests(): Promise<SuiteResult> {
  const h = createTestHarness('P7-6 Checkout Price Guard & Server Preview');

  h.test('1. Review total equals server preview total incl. discount & localized title', () => {
    const preview: ServerOrderPricingPreview = {
      subtotalTzs: 20000,
      serviceFeeTzs: 1200,
      deliveryFeeTzs: 3000,
      discountTzs: 2500,
      vatTzs: 0,
      totalTzs: 21700,
      promotionId: 'promo-1',
      promotionCode: 'KARIBU25',
      promotionKind: 'PLATFORM_VOUCHER',
      promotionTitleEn: 'Save TZS 2,500',
      promotionTitleSw: 'Okoa TZS 2,500',
      promotionWarning: null,
    };

    assert.equal(preview.totalTzs, 21700);
    assert.equal(resolvePreviewDiscountTitle(preview, 'en'), 'Save TZS 2,500');
    assert.equal(resolvePreviewDiscountTitle(preview, 'sw'), 'Okoa TZS 2,500');
    assert.equal(
      canPlaceCheckoutOrder({
        isOnline: true,
        isSubmitting: false,
        isDeliveryUnderMinimum: false,
        isPreviewLoading: false,
        previewError: null,
        serverPreview: preview,
      }),
      true
    );
    assert.equal(
      canPlaceCheckoutOrder({
        isOnline: true,
        isSubmitting: false,
        isDeliveryUnderMinimum: false,
        isPreviewLoading: true,
        previewError: null,
        serverPreview: preview,
      }),
      false
    );
    assert.equal(
      canPlaceCheckoutOrder({
        isOnline: true,
        isSubmitting: false,
        isDeliveryUnderMinimum: false,
        isPreviewLoading: false,
        previewError: 'Preview failed',
        serverPreview: null,
      }),
      false
    );
  });

  await h.testAsync('2. Coded offer applies at checkout and sends promotionCode + expectedTotalTzs', async () => {
    const preview: ServerOrderPricingPreview = {
      subtotalTzs: 15000,
      serviceFeeTzs: 900,
      deliveryFeeTzs: 0,
      discountTzs: 2000,
      vatTzs: 0,
      totalTzs: 13900,
      promotionId: 'promo-code-1',
      promotionCode: 'SAVE2K',
      promotionKind: 'PLATFORM_VOUCHER',
      promotionTitleEn: 'TZS 2,000 off',
      promotionTitleSw: 'Punguzo la TZS 2,000',
      promotionWarning: null,
    };

    const previewParams = buildPreviewOrderPricingParams({
      branchId: 'branch-1',
      items: [{ dishId: 'dish-1', quantity: 1 }],
      fulfillment: 'Takeaway',
      paymentMethod: 'MPESA',
      appliedPromoCode: ' SAVE2K ',
    });
    assert.equal(previewParams.promotionCode, 'SAVE2K');
    assert.equal(previewParams.fulfillmentType, 'Takeaway');

    const submittedPayloads: Array<{ expectedTotalTzs?: number; promotionCode?: string | null; idempotencyKey?: string }> = [];
    const res = await submitOrderWithPriceGuard({
      dto: {
        userId: 'user-1',
        customerName: 'Test User',
        customerPhone: '+255712345678',
        restaurantId: 'rest-1',
        branchId: 'branch-1',
        items: [{ menuItemId: 'dish-1', name: 'Pilau', unitPriceTzs: 15000, quantity: 1, totalPriceTzs: 15000 }],
        diningOption: 'Takeaway',
        idempotencyKey: 'idem-coded-1',
        expectedTotalTzs: preview.totalTzs,
        promotionCode: 'SAVE2K',
      },
      previewParams,
      submitOrder: async (dto) => {
        submittedPayloads.push({
          expectedTotalTzs: dto.expectedTotalTzs,
          promotionCode: dto.promotionCode,
          idempotencyKey: dto.idempotencyKey,
        });
        return { id: 'ord-1', totalTzs: 13900 };
      },
      previewOrderPricing: async () => preview,
    });

    assert.equal(res.ok, true);
    assert.equal(submittedPayloads.length, 1);
    assert.equal(submittedPayloads[0].promotionCode, 'SAVE2K');
    assert.equal(submittedPayloads[0].expectedTotalTzs, 13900);
  });

  await h.testAsync('3. PRICE_CHANGED re-fetches preview without auto-retry; second tap sends new total & same idempotencyKey', async () => {
    assert.equal(parsePriceChangedError(new Error('409 PRICE_CHANGED:18000')), 18000);
    assert.equal(parsePriceChangedError(new Error('OTHER_ERROR')), null);

    const previewParams = buildPreviewOrderPricingParams({
      branchId: 'branch-1',
      items: [{ dishId: 'dish-1', quantity: 1 }],
      fulfillment: 'Delivery',
      deliveryQuoteId: 'quote-1',
      paymentMethod: 'MPESA',
      appliedPromoCode: 'PROMO60',
    });

    let submitCount = 0;
    let previewCount = 0;
    const seenKeys: string[] = [];
    const seenTotals: number[] = [];

    const submitOrder = async (dto: any) => {
      submitCount += 1;
      seenKeys.push(dto.idempotencyKey);
      seenTotals.push(dto.expectedTotalTzs);
      if (submitCount === 1) {
        throw new Error('409 PRICE_CHANGED:18000');
      }
      return { id: 'ord-2', totalTzs: dto.expectedTotalTzs };
    };

    const previewOrderPricing = async () => {
      previewCount += 1;
      return {
        subtotalTzs: 15000,
        serviceFeeTzs: 1000,
        deliveryFeeTzs: 2000,
        discountTzs: 0,
        vatTzs: 0,
        totalTzs: 18000,
        promotionId: null,
        promotionCode: null,
        promotionKind: null,
        promotionTitleEn: null,
        promotionTitleSw: null,
        promotionWarning: null,
      } satisfies ServerOrderPricingPreview;
    };

    const baseDto = {
      userId: 'user-1',
      customerName: 'Test User',
      customerPhone: '+255712345678',
      restaurantId: 'rest-1',
      branchId: 'branch-1',
      items: [{ menuItemId: 'dish-1', name: 'Pilau', unitPriceTzs: 15000, quantity: 1, totalPriceTzs: 15000 }],
      diningOption: 'Delivery' as const,
      deliveryAddress: 'Kinondoni',
      deliveryQuoteId: 'quote-1',
      idempotencyKey: 'idem-same-key-99',
      expectedTotalTzs: 16000,
      promotionCode: 'PROMO60',
    };

    const firstAttempt = await submitOrderWithPriceGuard({
      dto: baseDto,
      previewParams,
      submitOrder,
      previewOrderPricing,
    });

    assert.equal(firstAttempt.ok, false);
    assert.equal(firstAttempt.priceChangedNewTotal, 18000);
    assert.equal(firstAttempt.refreshedPreview?.totalTzs, 18000);
    assert.equal(submitCount, 1, 'must NOT auto-retry after PRICE_CHANGED');
    assert.equal(previewCount, 1, 'must re-fetch server preview after PRICE_CHANGED');

    // User taps Place Order a second time with the refreshed preview total & same idempotencyKey
    const secondAttempt = await submitOrderWithPriceGuard({
      dto: {
        ...baseDto,
        expectedTotalTzs: firstAttempt.refreshedPreview!.totalTzs,
      },
      previewParams,
      submitOrder,
      previewOrderPricing,
    });

    assert.equal(secondAttempt.ok, true);
    assert.equal(submitCount, 2);
    assert.deepEqual(seenKeys, ['idem-same-key-99', 'idem-same-key-99']);
    assert.deepEqual(seenTotals, [16000, 18000]);
  });

  h.test('4. Delivery preview uses Delivery fulfillment, delivery quote/zone, and delivery service fee', () => {
    const deliveryParams = buildPreviewOrderPricingParams({
      branchId: 'branch-1',
      items: [{ dishId: 'dish-1', quantity: 2 }],
      fulfillment: 'Delivery',
      deliveryQuoteId: 'dq-123',
      deliveryZoneId: 'dz-456',
      paymentMethod: 'CASH',
      appliedPromoCode: null,
    });

    assert.equal(deliveryParams.fulfillmentType, 'Delivery');
    assert.equal(deliveryParams.deliveryQuoteId, 'dq-123');
    assert.equal(deliveryParams.deliveryZoneId, 'dz-456');
    assert.equal(deliveryParams.paymentMethod, 'CASH');

    const takeawayParams = buildPreviewOrderPricingParams({
      branchId: 'branch-1',
      items: [{ dishId: 'dish-1', quantity: 2 }],
      fulfillment: 'Takeaway',
      deliveryQuoteId: 'dq-123',
      deliveryZoneId: 'dz-456',
      paymentMethod: 'MPESA',
      appliedPromoCode: null,
    });
    assert.equal(takeawayParams.fulfillmentType, 'Takeaway');
    assert.equal(takeawayParams.deliveryQuoteId, null);
    assert.equal(takeawayParams.deliveryZoneId, null);
    assert.equal(takeawayParams.paymentMethod, 'M_PESA');
  });

  return h.summary();
}
