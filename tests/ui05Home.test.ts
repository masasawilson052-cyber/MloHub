import fs from 'node:fs';
import path from 'node:path';
import { flattenOrderAgainDishes } from '../components/home/orderAgainHelpers';
import { BASE_CUSTOMER_EN } from '../i18n/base.en';
import { DISCOVERY_EN } from '../i18n/discovery.en';
import { DISCOVERY_SW } from '../i18n/discovery.sw';

const ADMIN_PORTAL_TAKEAWAY_ALLOWLIST = new Set([
  'feeRulesMinOrderTakeaway',
  'feeRulesMinOrderTakeawayHint',
  'feeRulesCommTakeaway',
  'feeRulesCommTakeawayHint',
]);

export async function runUi05HomeTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const check = (name: string, cond: boolean, detail?: string) => {
    if (cond) {
      passed++;
      console.log(`  [PASS] UI-05: ${name}`);
    } else {
      failed++;
      console.log(`  [FAIL] UI-05: ${name}${detail ? ` (${detail})` : ''}`);
    }
  };

  // 1. Order-again flattening: deduplicates, newest first, drops invalid/deleted, marks unavailable, caps at 10
  const orders = Array.from({ length: 12 }, (_, idx) => ({
    orderId: `ord_${idx}`,
    orderNumber: `MLO-${idx}`,
    restaurantId: `r_${idx}`,
    restaurantName: `Kitchen ${idx}`,
    branchId: `b_${idx}`,
    totalTzs: 10000,
    createdAt: new Date(Date.now() - idx * 3600000).toISOString(),
    items: [
      {
        menuItemId: idx === 2 ? 'dish_0' : `dish_${idx}`,
        itemName: idx === 2 ? 'Duplicate Dish 0' : `Dish ${idx}`,
        quantity: 1,
        priceTzs: 5000 + idx * 100,
        photoCardUrl: null,
        isAvailable: idx !== 1,
        isSoldOutToday: idx === 1,
        hasModifiers: idx === 0,
      },
      {
        menuItemId: '',
        itemName: 'Deleted Dish',
        quantity: 1,
        priceTzs: null,
        photoCardUrl: null,
        isAvailable: false,
        isSoldOutToday: false,
        hasModifiers: false,
      },
    ],
  }));

  const flat = flattenOrderAgainDishes(orders, 10);
  check('flattenOrderAgainDishes caps at 10', flat.length === 10, `got ${flat.length}`);
  check('flattenOrderAgainDishes keeps newest first', flat[0]?.menuItemId === 'dish_0' && flat[0]?.priceTzs === 5000);
  check('flattenOrderAgainDishes deduplicates', flat.filter((d) => d.menuItemId === 'dish_0').length === 1);
  check('flattenOrderAgainDishes marks unavailable', flat[1]?.isAvailable === false);
  check('flattenOrderAgainDishes drops deleted/null-price items', flat.every((d) => d.menuItemId.length > 0 && d.priceTzs > 0));

  // 2. Customer-facing EN dictionaries have zero "Takeaway"
  const badBaseKeys = Object.entries(BASE_CUSTOMER_EN)
    .filter(([k, v]) => !ADMIN_PORTAL_TAKEAWAY_ALLOWLIST.has(k) && typeof v === 'string' && /takeaway/i.test(v))
    .map(([k]) => k);
  const badDiscoveryKeys = Object.entries(DISCOVERY_EN)
    .filter(([, v]) => typeof v === 'string' && /takeaway/i.test(v))
    .map(([k]) => k);
  check('No customer-facing EN string contains Takeaway', badBaseKeys.length === 0 && badDiscoveryKeys.length === 0, [...badBaseKeys, ...badDiscoveryKeys].join(', '));

  // 3. UI-05 keys exist in both EN and SW
  const ui05Keys = [
    'homeDeliverTo',
    'homeSearchPlaceholder',
    'homeOrderAgainTitle',
    'homeSeeAll',
    'homeNotToday',
    'homeCravingTitle',
    'homeNearYouTitle',
    'homeFilterOffers',
    'homeFilterUnder30Min',
    'homeFilterRating45',
    'homeUpdating',
    'homeOfflineBanner',
    'homeTimesOffline',
    'homeBusyLabel',
    'homeReadyIn',
    'homeDeliveryFee',
    'homeFreeDelivery',
    'homeNewBadge',
    'homeEmptyTitle',
    'homeChangeAddress',
    'homeActiveTrack',
  ] as const;
  check(
    'UI-05 i18n keys populated in EN and SW',
    ui05Keys.every((k) => Boolean(DISCOVERY_EN[k]) && Boolean(DISCOVERY_SW[k]))
  );

  // 4. Home index.tsx is under 200 lines and uses new components/home/*
  const root = path.resolve(__dirname, '..');
  const homeSrc = fs.readFileSync(path.join(root, 'app/(tabs)/index.tsx'), 'utf8');
  const homeLines = homeSrc.split(/\r?\n/).length;
  check(`app/(tabs)/index.tsx under 200 lines (${homeLines})`, homeLines <= 200);
  check(
    'Home composes HomeTopBar, HomeModeAndFilters, OrderAgainRail, CravingRow, NearYouFeed',
    ['HomeTopBar', 'HomeModeAndFilters', 'OrderAgainRail', 'CravingRow', 'NearYouFeed'].every((sym) => homeSrc.includes(sym))
  );
  check(
    'Home removes old rails and unused legacy components are deleted',
    !homeSrc.includes('HomeSmartRails') &&
      !homeSrc.includes('ValueMealsLane') &&
      !homeSrc.includes('PopularNearYouRow') &&
      !homeSrc.includes('NewNearYouRow') &&
      !fs.existsSync(path.join(root, 'components/discovery/HomeSmartRails.tsx'))
  );

  return { passed, failed };
}
