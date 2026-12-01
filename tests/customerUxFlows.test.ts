import assert from 'assert';
import { resolveScreenState, isLikelyOfflineError } from '../utils/screenState';
import {
  mapQuickTagsToReviewPayload,
  isOrderWithinRatingPromptWindow,
  findOrderEligibleForRatingPrompt,
  RATING_PROMPT_WINDOW_MS,
} from '../services/reviews/ratingTags';
import { executeOrderAgain } from '../services/cart/reorderOrder';
import { formatShareableReceiptText } from '../services/orders/receiptFormatter';
import { ORDER_HISTORY_PAGE_SIZE } from '../repositories/orders.repository';
import { Order } from '../types/domain';

export async function runCustomerUxFlowsTestSuite(): Promise<{ passed: number; failed: number }> {
  console.log('\n================================================================');
  console.log('✨ MLOHUB CUSTOMER UX FLOWS: SCREEN STATE, RATING, REORDER, RECEIPTS');
  console.log('================================================================\n');

  let passed = 0;
  let failed = 0;

  const check = (cond: boolean, name: string) => {
    if (cond) {
      console.log(`  ✓ ${name}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${name}`);
      failed++;
      throw new Error(`Assertion failed: ${name}`);
    }
  };

  // 1. ScreenState invariants
  console.log('--- Scenario 1: ScreenState Error Never Shows Empty ---');
  check(
    resolveScreenState({ isLoading: true, error: null, isEmpty: true, hasData: false }) === 'loading',
    'Loading with no data resolves to loading'
  );
  check(
    resolveScreenState({ isLoading: false, error: 'Network request failed', isEmpty: true, hasData: false }) === 'error',
    'Failed request with empty list resolves to error (NEVER empty)'
  );
  check(
    resolveScreenState({ isLoading: false, error: null, isEmpty: true, hasData: false }) === 'empty',
    'No error and empty list resolves to empty'
  );
  check(
    resolveScreenState({ isLoading: false, error: 'Background refresh failed', isEmpty: false, hasData: true }) === 'ready',
    'Existing data stays visible during non-fatal error'
  );
  check(isLikelyOfflineError('TypeError: Network request failed'), 'Detects offline network error');

  // 2. Rating tags & 48h once-per-order window
  console.log('\n--- Scenario 2: Post-Completion Rating Tags & 48h Window ---');
  const hotMapping = mapQuickTagsToReviewPayload(['TASTY', 'HOT', 'WELL_PACKED', 'ON_TIME', 'GOOD_PORTION'], 'Delivery');
  check(
    hotMapping.aspectRatings.some((a) => a.aspect_type === 'TEMPERATURE' && a.rating_value === 5),
    'Hot maps to TEMPERATURE: 5'
  );
  check(hotMapping.tags.includes('FOOD_HOT'), 'Hot includes FOOD_HOT tag');
  check(
    hotMapping.aspectRatings.some((a) => a.aspect_type === 'FOOD_QUALITY' && a.rating_value === 5),
    'Tasty maps to FOOD_QUALITY: 5'
  );
  check(
    hotMapping.aspectRatings.some((a) => a.aspect_type === 'PACKAGING' && a.rating_value === 5),
    'Well packed maps to PACKAGING: 5'
  );
  check(
    hotMapping.aspectRatings.some((a) => a.aspect_type === 'RESTAURANT_DELIVERY' && a.rating_value === 5),
    'On time (Delivery) maps to RESTAURANT_DELIVERY: 5'
  );
  check(
    hotMapping.aspectRatings.some((a) => a.aspect_type === 'PORTION_SIZE' && a.rating_value === 5),
    'Good portion maps to PORTION_SIZE: 5'
  );
  check(hotMapping.shouldOfferHelp === false, 'Positive tags do not trigger Help flow');

  const negMapping = mapQuickTagsToReviewPayload(['COLD', 'LATE', 'MISSING_ITEM', 'WRONG_ITEM', 'SMALL_PORTION'], 'Delivery');
  check(
    negMapping.aspectRatings.some((a) => a.aspect_type === 'TEMPERATURE' && a.rating_value === 1),
    'Cold maps to TEMPERATURE: 1'
  );
  check(negMapping.tags.includes('FOOD_COLD'), 'Cold includes FOOD_COLD tag');
  check(
    negMapping.aspectRatings.some((a) => a.aspect_type === 'ORDER_ACCURACY' && a.rating_value === 1),
    'Missing/Wrong item maps to ORDER_ACCURACY: 1'
  );
  check(negMapping.shouldOfferHelp === true, 'Missing item / Wrong item offers Help flow');

  const nowMs = Date.now();
  const baseOrder: Order = {
    id: 'ord_1',
    orderNumber: 'MLO-1001',
    customerId: 'user_1',
    customerPhone: '+255712345678',
    restaurantId: 'rest_1',
    restaurantName: 'Mama Ntilie Grill',
    status: 'COMPLETED',
    paymentStatus: 'SUCCESS',
    subtotalTzs: 18000,
    serviceFeeTzs: 500,
    deliveryFeeTzs: 3000,
    totalTzs: 21500,
    currency: 'TZS',
    fulfillmentType: 'Delivery',
    deliveryAddress: 'Secret House 42, Masaki',
    paymentMethod: 'M_PESA',
    paymentReference: 'MPESA-REF-9988',
    paidAt: new Date(nowMs - 3 * 3600 * 1000).toISOString(),
    completedAt: new Date(nowMs - 2 * 3600 * 1000).toISOString(),
    items: [
      { id: 'oi_1', orderId: 'ord_1', menuItemId: 'dish_a', itemNameSnapshot: 'Pilau Nyama', priceSnapshot: 8000, quantity: 1, subtotal: 8000, createdAt: '' },
      { id: 'oi_2', orderId: 'ord_1', menuItemId: 'dish_b', itemNameSnapshot: 'Mishkaki', priceSnapshot: 10000, quantity: 1, subtotal: 10000, createdAt: '' },
    ],
    createdAt: new Date(nowMs - 3 * 3600 * 1000).toISOString(),
    updatedAt: new Date(nowMs - 2 * 3600 * 1000).toISOString(),
  };

  check(isOrderWithinRatingPromptWindow(baseOrder, nowMs), 'Completed 2h ago is inside 48h prompt window');
  check(
    !isOrderWithinRatingPromptWindow(
      { ...baseOrder, completedAt: new Date(nowMs - RATING_PROMPT_WINDOW_MS - 60000).toISOString() },
      nowMs
    ),
    'Completed >48h ago is outside prompt window'
  );
  check(
    !isOrderWithinRatingPromptWindow({ ...baseOrder, status: 'PREPARING' }, nowMs),
    'Non-COMPLETED order is not eligible for rating prompt'
  );
  check(
    findOrderEligibleForRatingPrompt([baseOrder], new Set(['ord_1']), nowMs) === null,
    'Dismissed ("Not now") or already handled order is not prompted again'
  );

  // 3. Reorder: partial unavailable & lookup failure
  console.log('\n--- Scenario 3: Order Again (Current Prices, Partial Unavailable, Safe Lookup Failure) ---');
  const addedPartial: any[] = [];
  const partialRes = await executeOrderAgain({
    order: baseOrder,
    addToCart: async (item) => {
      addedPartial.push(item);
    },
    prepareItem: async ({ menuItemId }) => {
      if (menuItemId === 'dish_a') {
        return {
          status: 'READY',
          currentItem: {
            id: 'dish_a',
            restaurantId: 'rest_1',
            name: 'Pilau Nyama',
            nameEn: 'Pilau Nyama',
            basePrice: 9500, // Today's updated price (was 8000)
            isAvailable: true,
          } as any,
          modifierGroups: [],
          route: 'ADD_DIRECTLY',
          initialSelectedOptionIds: {},
          requiresUserCustomization: false,
        };
      }
      return { status: 'UNAVAILABLE', reason: 'Sold out' };
    },
  });

  check(partialRes.status === 'SUCCESS', 'Partial unavailable reorder succeeds');
  check(addedPartial.length === 1, 'Adds only available dish (1 item)');
  check(addedPartial[0].priceTzs === 9500, "Uses TODAY's live price (9,500), not historical snapshot (8,000)");
  check(
    partialRes.status === 'SUCCESS' &&
      partialRes.unavailableItemNames.length === 1 &&
      partialRes.unavailableItemNames[0] === 'Mishkaki',
    'Lists unavailable dish in one consolidated array'
  );

  const addedOnFailure: any[] = [];
  const failRes = await executeOrderAgain({
    order: baseOrder,
    addToCart: async (item) => {
      addedOnFailure.push(item);
    },
    prepareItem: async ({ menuItemId }) => {
      if (menuItemId === 'dish_a') {
        return {
          status: 'READY',
          currentItem: { id: 'dish_a', name: 'Pilau Nyama', basePrice: 9500 } as any,
          modifierGroups: [],
          route: 'ADD_DIRECTLY',
          initialSelectedOptionIds: {},
          requiresUserCustomization: false,
        };
      }
      return { status: 'LOOKUP_FAILED', reason: 'Network down' };
    },
  });

  check(failRes.status === 'LOOKUP_FAILED', 'LOOKUP_FAILED returns error result for Retry');
  check(addedOnFailure.length === 0, 'LOOKUP_FAILED adds NOTHING to cart (zero fallback to old price or TZS 10,000)');

  // 4. Receipt Share Text Privacy
  console.log('\n--- Scenario 4: Shareable Receipt Privacy & EAT Formatting ---');
  const receiptEn = formatShareableReceiptText(baseOrder, 'en');
  check(receiptEn.includes('#MLO-1001'), 'Receipt includes order number');
  check(receiptEn.includes('Mama Ntilie Grill'), 'Receipt includes restaurant name');
  check(receiptEn.includes('1x Pilau Nyama'), 'Receipt includes items');
  check(receiptEn.includes('M-Pesa'), 'Receipt includes payment method');
  check(receiptEn.includes('MPESA-REF-9988'), 'Receipt includes payment reference');
  check(receiptEn.includes('EAT'), 'Receipt includes paid time in EAT');
  check(!receiptEn.includes('+255712345678'), 'Receipt omits customer phone');
  check(!receiptEn.includes('Secret House 42'), 'Receipt omits delivery address');

  // 5. Pagination constant
  console.log('\n--- Scenario 5: Order History Pagination Page Size ---');
  check(ORDER_HISTORY_PAGE_SIZE === 20, 'Order history page size is 20 per page');

  console.log('\n================================================================');
  console.log(`✓ ALL CUSTOMER UX FLOW TESTS PASSED (${passed} assertions)`);
  console.log('================================================================\n');
  return { passed, failed };
}
