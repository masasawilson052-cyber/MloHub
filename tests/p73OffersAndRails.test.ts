import assert from 'node:assert';
import { formatCartOfferProgress, ServerOrderPricingPreview } from '../utils/cartOfferProgress';
import { buildFeedFiltersJson } from '../repositories/discoveryFeed.repository';

function basePreview(overrides: Partial<ServerOrderPricingPreview> = {}): ServerOrderPricingPreview {
  return {
    subtotalTzs: 12000,
    serviceFeeTzs: 360,
    deliveryFeeTzs: 2000,
    discountTzs: 0,
    vatTzs: 0,
    totalTzs: 14360,
    promotionId: null,
    promotionCode: null,
    promotionKind: null,
    promotionTitleEn: null,
    promotionTitleSw: null,
    promotionWarning: null,
    ...overrides,
  };
}

export function runP73OffersAndRailsTests() {
  console.log('\n--- Prompt P7-3: Cart Offer Progress & Filter Contract ---');

  const minEn = formatCartOfferProgress(
    basePreview({
      promotionWarning: { code: '400 PROMO_MIN_SUBTOTAL_NOT_MET', amountMissingTzs: 3000 },
    }),
    'en',
  );
  assert.strictEqual(minEn?.tone, 'info');
  assert.ok(minEn?.text.includes('3,000'), `Expected 3,000 in EN progress: ${minEn?.text}`);

  const minSw = formatCartOfferProgress(
    basePreview({
      promotionWarning: { code: '400 PROMO_MIN_SUBTOTAL_NOT_MET', amountMissingTzs: 3000 },
    }),
    'sw',
  );
  assert.strictEqual(minSw?.tone, 'info');
  assert.ok(minSw?.text.includes('Ongeza TZS 3,000'), `Expected Swahili progress: ${minSw?.text}`);

  const appliedEn = formatCartOfferProgress(
    basePreview({ discountTzs: 2000, promotionTitleEn: 'Lunch Deal', totalTzs: 12360 }),
    'en',
  );
  assert.strictEqual(appliedEn?.tone, 'success');
  assert.ok(appliedEn?.text.includes('2,000'), `Expected 2,000 saving: ${appliedEn?.text}`);

  const usedSw = formatCartOfferProgress(
    basePreview({ promotionWarning: { code: '409 PROMO_ALREADY_USED' } }),
    'sw',
  );
  assert.strictEqual(usedSw?.tone, 'warning');

  const filters = buildFeedFiltersJson({ hasOffer: true, openNow: true });
  assert.strictEqual(filters.has_offer, true);
  assert.strictEqual(filters.open_now, true);

  console.log('Prompt P7-3 Suite: 5 passed, 0 failed.');
}

if (require.main === module) {
  runP73OffersAndRailsTests();
}
