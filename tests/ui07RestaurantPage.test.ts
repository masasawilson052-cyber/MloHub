import fs from 'node:fs';
import path from 'node:path';
import {
  buildRestaurantStatusLine,
  buildRestaurantTabPills,
  canAddDishFromRestaurant,
} from '../components/restaurant-page/restaurantPageHelpers';
import { activeCategoryAt, jumpTargetY } from '../utils/menuScroll';
import { DISCOVERY_EN } from '../i18n/discovery.en';

const tEn = (k: string, params?: Record<string, string | number | null | undefined>) => {
  let text = (DISCOVERY_EN as Record<string, string>)[k] || k;
  if (params) {
    for (const [pk, pv] of Object.entries(params)) {
      const val = pv == null ? '' : String(pv);
      text = text.split(`{{${pk}}}`).join(val).split(`{${pk}}`).join(val);
    }
  }
  return text;
};

export async function runUi07RestaurantPageTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const check = (name: string, cond: boolean, detail?: string) => {
    if (cond) {
      passed++;
      console.log(`  [PASS] UI-07: ${name}`);
    } else {
      failed++;
      console.log(`  [FAIL] UI-07: ${name}${detail ? ` (${detail})` : ''}`);
    }
  };

  // 1. Pill list: Most ordered first when non-empty, absent when empty, never 'All'
  const cats = [
    { id: 'c1', nameEn: 'Mains', nameSw: 'Vyakula', displayOrder: 1, dishes: [] },
    { id: 'c2', nameEn: 'Drinks', nameSw: 'Vinywaji', displayOrder: 2, dishes: [] },
  ];
  const mostOrderedStub = [
    {
      id: 'd1',
      nameEn: 'Pilau',
      nameSw: 'Pilau',
      descriptionEn: null,
      descriptionSw: null,
      priceTzs: 12000,
      photoUrl: null,
      photoCardUrl: null,
      isAvailable: true,
      isSoldOutToday: false,
      remainingToday: null,
      hasModifiers: false,
      rank: 1,
    },
  ];
  const pillsWithMost = buildRestaurantTabPills(mostOrderedStub, cats, 'en', 'Most ordered');
  const pillsWithoutMost = buildRestaurantTabPills([], cats, 'en', 'Most ordered');
  check(
    'Pill list puts Most ordered first when non-empty and never includes All',
    pillsWithMost[0] === 'Most ordered' &&
      pillsWithMost.length === 3 &&
      !pillsWithMost.includes('All') &&
      pillsWithoutMost[0] === 'Mains' &&
      !pillsWithoutMost.includes('All')
  );

  // 2. Status-line helper (5 states)
  const openRes = buildRestaurantStatusLine(
    { openNow: true, nextOpenAt: null, isPaused: false, isBusy: false, today: { dayOfWeek: 1, opensAt: '08:00', closesAt: '22:00', isClosed: false }, week: [] },
    'OPEN',
    tEn
  );
  const busyRes = buildRestaurantStatusLine(
    { openNow: true, nextOpenAt: null, isPaused: false, isBusy: true, today: null, week: [] },
    'BUSY',
    tEn
  );
  const pausedRes = buildRestaurantStatusLine(
    { openNow: false, nextOpenAt: null, isPaused: true, isBusy: false, today: null, week: [] },
    'PAUSED',
    tEn
  );
  const in1h = new Date(Date.now() + 3600_000).toISOString();
  const in30h = new Date(Date.now() + 30 * 3600_000).toISOString();
  const closedTodayRes = buildRestaurantStatusLine(
    { openNow: false, nextOpenAt: in1h, isPaused: false, isBusy: false, today: null, week: [] },
    'OPEN',
    tEn
  );
  const closedTomorrowRes = buildRestaurantStatusLine(
    { openNow: false, nextOpenAt: in30h, isPaused: false, isBusy: false, today: null, week: [] },
    'OPEN',
    tEn
  );
  check(
    'Status line covers open/closes, busy, paused, closed today & closed tomorrow',
    openRes.text.includes('22:00') &&
      openRes.tone === 'success' &&
      busyRes.tone === 'warning' &&
      pausedRes.text.includes('Not taking orders') &&
      closedTodayRes.text.includes('Closed · opens') &&
      closedTomorrowRes.text.includes('tomorrow')
  );

  // 3. Add guard service helper
  check(
    'Add guard refuses closed, paused, sold-out, unavailable & delivery-too-far; allows pickup-too-far',
    canAddDishFromRestaurant({ openNow: false, isPaused: false, isAvailable: true, isSoldOutToday: false, service: 'DELIVERY', canDeliver: true }).reason === 'CLOSED' &&
      canAddDishFromRestaurant({ openNow: true, isPaused: true, isAvailable: true, isSoldOutToday: false, service: 'DELIVERY', canDeliver: true }).reason === 'PAUSED' &&
      canAddDishFromRestaurant({ openNow: true, isPaused: false, isAvailable: true, isSoldOutToday: true, service: 'DELIVERY', canDeliver: true }).reason === 'SOLD_OUT' &&
      canAddDishFromRestaurant({ openNow: true, isPaused: false, isAvailable: false, isSoldOutToday: false, service: 'DELIVERY', canDeliver: true }).reason === 'UNAVAILABLE' &&
      canAddDishFromRestaurant({ openNow: true, isPaused: false, isAvailable: true, isSoldOutToday: false, service: 'DELIVERY', canDeliver: false }).reason === 'TOO_FAR' &&
      canAddDishFromRestaurant({ openNow: true, isPaused: false, isAvailable: true, isSoldOutToday: false, service: 'PICKUP', canDeliver: false }).allowed === true
  );

  // 4. activeCategoryAt without 'All'
  const activeCat = activeCategoryAt({
    scrollY: 100,
    menuContainerY: 400,
    categoryRelativeOffsets: { 'Most ordered': 0, Mains: 300 },
    categories: ['Most ordered', 'Mains'],
    tabBarHeight: 52,
  });
  check('activeCategoryAt falls back to first pill when no All pill exists', activeCat === 'Most ordered');

  // 5. Scroll-sync math behavior (jumpTargetY)
  const targetY = jumpTargetY({
    category: 'Mains',
    menuContainerY: 400,
    categoryRelativeOffsets: { Mains: 300 },
    tabBarHeight: 52,
  });
  check(
    'jumpTargetY computes non-negative scroll offset for section',
    targetY === 648
  );
  const root = path.resolve(__dirname, '..');
  const screenSrc = fs.readFileSync(path.join(root, 'app/restaurant/[id].tsx'), 'utf8');
  check(
    'app/restaurant/[id].tsx under 400 lines',
    screenSrc.split(/\r?\n/).length <= 400
  );

  return { passed, failed };
}
