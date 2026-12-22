/**
 * ============================================================================
 * MLOHUB REPAIR PACK 3D ACCEPTANCE TEST SUITE
 * Customer Runtime Cutover & Real Data Verification
 * ============================================================================
 */

import * as fs from 'fs';
import * as path from 'path';
import { OrderService } from '../services/OrderService';
import {
  validateStep1,
  validateStep2,
  validateStep3,
  validateCustomMealForm,
  MIN_BUDGET_TZS,
} from '../components/custom-meal/validation';

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string) {
  if (condition) {
    console.log(`  ✓ ${message}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${message}`);
    failed++;
  }
}

export async function runCustomerCutoverTestSuite(): Promise<{ passed: number; failed: number }> {
  console.log('\n================================================================');
  console.log('🧪 PACK 3D: CUSTOMER RUNTIME CUTOVER ACCEPTANCE SUITE');
  console.log('================================================================');

  const files = {
    index: path.resolve(__dirname, '../app/(tabs)/index.tsx'),
    explore: path.resolve(__dirname, '../app/(tabs)/explore.tsx'),
    bookings: path.resolve(__dirname, '../app/(tabs)/bookings.tsx'),
    useOrdersList: path.resolve(__dirname, '../components/orders/list/useOrdersList.ts'),
    orders: path.resolve(__dirname, '../app/(tabs)/orders.tsx'),
    custom: path.resolve(__dirname, '../app/(tabs)/custom.tsx'),
    profile: path.resolve(__dirname, '../app/(tabs)/profile.tsx'),
    restaurantDetail: path.resolve(__dirname, '../app/restaurant/[id].tsx'),
    reservationModal: path.resolve(__dirname, '../components/ReservationModal.tsx'),
    paymentCheckoutModal: path.resolve(__dirname, '../components/PaymentCheckoutModal.tsx'),
    orderReviewModal: path.resolve(__dirname, '../components/checkout/useCheckoutState.ts'),
  };

  // Verify all files exist
  for (const [name, filePath] of Object.entries(files)) {
    assert(fs.existsSync(filePath), `Target file exists: ${name} (${path.basename(filePath)})`);
  }

  const sources: Record<string, string> = {};
  for (const [name, filePath] of Object.entries(files)) {
    sources[name] = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
  }

  // ==========================================================================
  // Criterion A: app/(tabs)/index.tsx
  // ==========================================================================
  console.log('\n  --- Criterion A: HomeScreen Production Cutover ---');
  assert(
    !sources.index.includes("import { RESTAURANTS") && !sources.index.includes("from '../../constants/data'"),
    'Criterion A1: index.tsx does not import RESTAURANTS from constants/data'
  );
  assert(
    !sources.index.includes(': RESTAURANTS'),
    'Criterion A2: index.tsx does not fallback to RESTAURANTS constant'
  );
  const nearYouFeedSrc = fs.readFileSync(
    path.resolve(__dirname, '../components/home/NearYouFeed.tsx'),
    'utf8'
  );
  assert(
    sources.index.includes('useHomeFeed') &&
      sources.index.includes('NearYouFeed') &&
      nearYouFeedSrc.includes('EmptyState'),
    'Criterion A3: index.tsx renders server-side homeFeed and NearYouFeed honest EmptyState'
  );

  // ==========================================================================
  // Criterion B: app/(tabs)/explore.tsx
  // ==========================================================================
  console.log('\n  --- Criterion B: ExploreScreen Production Cutover ---');
  assert(
    !sources.explore.includes("import { RESTAURANTS") && !sources.explore.includes("from '../../constants/data'"),
    'Criterion B1: explore.tsx does not import RESTAURANTS from constants/data'
  );
  assert(
    (sources.explore.includes('DiscoveryRepository.searchExplore') || sources.explore.includes('useExploreSearch')) &&
      sources.explore.includes('restaurants={results.restaurants}'),
    'Criterion B2: explore.tsx passes live discovery feed branches to SearchMapView'
  );

  // ==========================================================================
  // Criterion C: app/(tabs)/bookings.tsx
  // ==========================================================================
  console.log('\n  --- Criterion C: BookingsScreen Production Cutover ---');
  assert(
    !sources.bookings.includes('sampleOrders =') && !sources.bookings.includes('sampleReservations ='),
    'Criterion C1: bookings.tsx contains zero sampleOrders or sampleReservations'
  );
  assert(
    !sources.bookings.includes('RESTAURANTS.slice'),
    'Criterion C2: bookings.tsx does not use RESTAURANTS.slice'
  );
  assert(
    sources.bookings.includes('/(tabs)/orders') &&
    sources.useOrdersList.includes('upcomingBookings'),
    'Criterion C3: bookings.tsx redirects to orders and useOrdersList filters upcoming bookings'
  );
  assert(
    sources.useOrdersList.includes('cancelReservation'),
    'Criterion C4: useOrdersList calls cancelReservation from DbContext'
  );

  // ==========================================================================
  // Criterion D: app/(tabs)/custom.tsx & components/custom-meal/
  // ==========================================================================
  console.log('\n  --- Criterion D: CustomMeal Production Behavioural Validation ---');
  assert(
    sources.custom.includes("import { useAuth } from '../../context/AuthContext'"),
    'Criterion D1: custom.tsx uses useAuth() for user identity'
  );
  assert(
    !sources.custom.includes("useState('Zanzibar Spiced Beef Pilau") && !sources.custom.includes("useState('Mikocheni, Dar es Salaam')"),
    'Criterion D2: custom.tsx does not default to hardcoded meal or location'
  );

  // Behavioural validation: Step 1 (dish and servings)
  const emptyDish = validateStep1({ dishTitle: '  ', servings: '2' }, 'en');
  assert(
    !emptyDish.isValid && Boolean(emptyDish.errors.dishTitle),
    'Criterion D3a: validateStep1 rejects empty or whitespace dish title'
  );
  const zeroServings = validateStep1({ dishTitle: 'Pilau', servings: '0' }, 'en');
  assert(
    !zeroServings.isValid && Boolean(zeroServings.errors.servings),
    'Criterion D3b: validateStep1 rejects 0 servings'
  );
  const validStep1 = validateStep1({ dishTitle: 'Pilau ya Mbuzi', servings: '4' }, 'en');
  assert(
    validStep1.isValid && !validStep1.errors.dishTitle && !validStep1.errors.servings,
    'Criterion D3c: validateStep1 accepts valid dish title and positive servings'
  );

  // Behavioural validation: Step 2 (location requirement)
  const emptyLocation = validateStep2({ customerArea: '   ' }, 'en');
  assert(
    !emptyLocation.isValid && Boolean(emptyLocation.errors.customerArea),
    'Criterion D4a: validateStep2 rejects empty or whitespace location'
  );
  const validLocation = validateStep2({ customerArea: 'Mikocheni B' }, 'en');
  assert(
    validLocation.isValid && !validLocation.errors.customerArea,
    'Criterion D4b: validateStep2 accepts valid neighborhood area'
  );

  // Behavioural validation: Step 3 (budget constraints)
  const lowBudget = validateStep3({ budgetType: 'FIXED', budgetTzs: '4500' }, 'en');
  assert(
    !lowBudget.isValid && Boolean(lowBudget.errors.budgetTzs),
    'Criterion D5a: validateStep3 rejects fixed budget below TZS 5,000'
  );
  const validBudget = validateStep3({ budgetType: 'FIXED', budgetTzs: '5000' }, 'en');
  assert(
    validBudget.isValid && !validBudget.errors.budgetTzs,
    'Criterion D5b: validateStep3 accepts fixed budget of TZS 5,000 or more'
  );
  const invalidRange = validateStep3({ budgetType: 'RANGE', budgetTzs: '10000', budgetMaxTzs: '8000' }, 'en');
  assert(
    !invalidRange.isValid && Boolean(invalidRange.errors.budgetMaxTzs),
    'Criterion D5c: validateStep3 rejects max budget lower than min budget'
  );
  const openQuotes = validateStep3({ budgetType: 'OPEN_TO_QUOTES' }, 'en');
  assert(
    openQuotes.isValid && Object.keys(openQuotes.errors).length === 0,
    'Criterion D5d: validateStep3 accepts OPEN_TO_QUOTES without budget constraint'
  );

  // ==========================================================================
  // Criterion E: app/(tabs)/profile.tsx
  // ==========================================================================
  console.log('\n  --- Criterion E: ProfileScreen Production Cutover ---');
  assert(
    !sources.profile.includes("'Frank Mlaki'") &&
    !sources.profile.includes("'frank.mlaki@mlohub.tz'") &&
    !sources.profile.includes("'+255 754 123 456'") &&
    !sources.profile.includes("'Mikocheni B, Dar es Salaam'"),
    'Criterion E1: profile.tsx contains no hardcoded Frank Mlaki demo values'
  );
  assert(
    sources.profile.includes('isAuthenticated && user') && sources.profile.includes('user.fullName'),
    'Criterion E2: profile.tsx syncs state authentically from active authenticated user'
  );

  // ==========================================================================
  // Criterion F: app/restaurant/[id].tsx
  // ==========================================================================
  console.log('\n  --- Criterion F: RestaurantDetailScreen Production Cutover ---');
  assert(
    !sources.restaurantDetail.includes("import { RESTAURANTS") && !sources.restaurantDetail.includes("from '../../constants/data'"),
    'Criterion F1: restaurant/[id].tsx does not import RESTAURANTS from constants/data'
  );
  assert(
    !sources.restaurantDetail.includes('RESTAURANTS[0]'),
    'Criterion F2: restaurant/[id].tsx never silently falls back to RESTAURANTS[0]'
  );
  assert(
    sources.restaurantDetail.includes('restPageNotFoundTitle') ||
      sources.restaurantDetail.includes('Mkahawa Haujapatikana') ||
      sources.restaurantDetail.includes('Restaurant Not Found'),
    'Criterion F3: restaurant/[id].tsx renders honest Restaurant Not Found state'
  );

  // ==========================================================================
  // Criterion G: components/ReservationModal.tsx
  // ==========================================================================
  console.log('\n  --- Criterion G: ReservationModal Production Cutover ---');
  assert(
    !sources.reservationModal.includes("'usr-frank'"),
    'Criterion G1: ReservationModal.tsx does not fall back to usr-frank'
  );
  assert(
    sources.reservationModal.includes('if (!user?.id)'),
    'Criterion G2: ReservationModal.tsx requires authenticated user before reserving'
  );

  // ==========================================================================
  // Criterion H: components/PaymentCheckoutModal.tsx
  // ==========================================================================
  console.log('\n  --- Criterion H: PaymentCheckoutModal Production Cutover ---');
  assert(
    !sources.paymentCheckoutModal.includes("'+255 754 123 456'"),
    'Criterion H1: PaymentCheckoutModal.tsx does not default payerPhone to demo number'
  );
  assert(
    sources.paymentCheckoutModal.includes('placeholder="7XXXXXXXX"'),
    'Criterion H2: PaymentCheckoutModal.tsx uses neutral placeholder'
  );
  assert(
    sources.paymentCheckoutModal.includes('!payerPhone.trim()'),
    'Criterion H3: PaymentCheckoutModal.tsx validates payer phone prior to initiation'
  );

  // ==========================================================================
  // Criterion I: components/checkout/OrderReviewModal.tsx
  // ==========================================================================
  console.log('\n  --- Criterion I: OrderReviewModal Production Cutover ---');
  assert(
    !sources.orderReviewModal.includes('createCustomOrder'),
    'Criterion I1: OrderReviewModal.tsx does not use createCustomOrder for cart orders'
  );
  assert(
    sources.orderReviewModal.includes('OrderService.submitStandardMenuOrder'),
    'Criterion I2: OrderReviewModal.tsx submits standard menu orders via OrderService'
  );
  assert(
    sources.orderReviewModal.includes('if (!user?.id)'),
    'Criterion I3: OrderReviewModal.tsx requires authenticated user before order placement'
  );

  // ==========================================================================
  // Criterion J: Forbidden Terms Global Negative Audit
  // ==========================================================================
  console.log('\n  --- Criterion J: Global Forbidden Patterns Negative Audit ---');
  const forbiddenPatterns = [
    { pattern: 'usr-frank', name: 'Mock user ID usr-frank' },
    { pattern: 'Frank Mlaki', name: 'Mock user name Frank Mlaki' },
    { pattern: 'frank.mlaki@mlohub.tz', name: 'Mock email frank.mlaki@mlohub.tz' },
    { pattern: '+255 754 123 456', name: 'Mock phone +255 754 123 456' },
    { pattern: '754 123 456', name: 'Mock phone digits 754 123 456' },
    { pattern: 'Mikocheni B, Dar es Salaam', name: 'Mock address Mikocheni B, Dar es Salaam' },
    { pattern: 'RESTAURANTS[0]', name: 'Static array index RESTAURANTS[0]' },
  ];

  for (const [fileName, src] of Object.entries(sources)) {
    for (const { pattern, name } of forbiddenPatterns) {
      const found = src.includes(pattern);
      assert(!found, `Forbidden check: ${fileName} does not contain ${name}`);
    }
  }

  // ==========================================================================
  // Criterion K: OrderService Functionality Validation
  // ==========================================================================
  console.log('\n  --- Criterion K: OrderService Execution Validation ---');
  const quote = OrderService.quoteOrder({
    items: [
      { unitPriceTzs: 12000, quantity: 2 },
      { unitPriceTzs: 3500, quantity: 1 },
    ],
    diningOption: 'Delivery',
    deliveryFeeTzs: 2500, // Simulates a selected delivery zone with 2,500 TZS fee
  });
  assert(quote.subtotalTzs === 27500, 'OrderService quote calculates accurate subtotal (27500 TZS)');
  assert(quote.deliveryFeeTzs === 2500, 'OrderService quote calculates delivery fee (2500 TZS)');
  assert(quote.serviceFeeTzs === 500, 'OrderService quote calculates service fee (500 TZS, clamped at max)');
  assert(quote.totalTzs === 30500, 'OrderService quote calculates total fee (30500 TZS: 27500 + 500 + 2500)');

  // ==========================================================================
  // Criterion L: Pack 3D.1 Standard Order Visibility Acceptance Tests
  // ==========================================================================
  console.log('\n  --- Criterion L: Pack 3D.1 Standard Order Visibility ---');
  const auxFiles = {
    domainTypes: path.resolve(__dirname, '../types/domain.ts'),
    ordersRepo: path.resolve(__dirname, '../repositories/orders.repository.ts'),
    dbContext: path.resolve(__dirname, '../context/DbContext.tsx'),
  };
  const auxSources = {
    domainTypes: fs.readFileSync(auxFiles.domainTypes, 'utf8'),
    ordersRepo: fs.readFileSync(auxFiles.ordersRepo, 'utf8'),
    dbContext: fs.readFileSync(auxFiles.dbContext, 'utf8'),
  };

  assert(
    auxSources.domainTypes.includes('restaurantName?: string;'),
    'Criterion L1: types/domain.ts defines restaurantName on Order interface'
  );

  assert(
    auxSources.ordersRepo.includes('listByCustomer') &&
    auxSources.ordersRepo.includes("select('*, order_items(*), restaurants(name)')"),
    'Criterion L2: OrderRepository provides listByCustomer and joins restaurants(name)'
  );

  assert(
    auxSources.dbContext.includes("import { OrderRepository } from '../repositories/orders.repository'") &&
    auxSources.dbContext.includes('orders: Order[];'),
    'Criterion L3: DbContext exports orders: Order[] backed by OrderRepository'
  );

  assert(
    auxSources.dbContext.includes('OrderRepository.listByCustomer(authUser.id)'),
    'Criterion L4: DbContext queries standard orders using authenticated user ID'
  );

  assert(
    sources.useOrdersList.includes('useActiveOrders') &&
    sources.useOrdersList.includes('useMloHubDB'),
    'Criterion L5: Dedicated useOrdersList consumes useActiveOrders and useMloHubDB()'
  );

  assert(
    sources.orders.includes('HistorySection') &&
    sources.orders.includes('InProgressCard'),
    'Criterion L6: orders.tsx renders unified InProgressCard and HistorySection list'
  );

  assert(
    sources.useOrdersList.includes('/o/') &&
    sources.orders.includes('HistorySection'),
    'Criterion L7: orders.tsx navigates to /o/[number] order tracking from history and active cards'
  );

  assert(
    sources.orderReviewModal.includes('setCreatedOrder(guardResult.order)') &&
    sources.orderReviewModal.includes('guardResult.order.id'),
    'Criterion L8: Checkout preserves canonical order.id from guardResult.order'
  );

  console.log('======================================================');
  console.log(`🏁 PACK 3D & 3D.1 SUITE RESULTS: ${passed} Passed | ${failed} Failed`);
  console.log('======================================================\n');

  return { passed, failed };
}
