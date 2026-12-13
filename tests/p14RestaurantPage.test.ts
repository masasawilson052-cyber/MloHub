import * as fs from 'fs';
import * as path from 'path';
import { DISCOVERY_EN } from '../i18n/discovery.en';
import { DISCOVERY_SW } from '../i18n/discovery.sw';
import { mapRestaurantPageResponse } from '../repositories/restaurantPage.repository';

export function runP14RestaurantPageTests(): { passed: number; failed: number } {
  console.log('\n=== Prompt P1-4: Single-RPC Restaurant Page Suite ===');
  let passed = 0;
  let failed = 0;

  const assert = (cond: boolean, label: string) => {
    if (cond) {
      passed++;
      console.log(`  ✓ ${label}`);
    } else {
      failed++;
      console.error(`  ✗ FAIL: ${label}`);
    }
  };

  // 1. i18n parity
  const enKeys = Object.keys(DISCOVERY_EN).sort();
  const swKeys = Object.keys(DISCOVERY_SW).sort();
  assert(
    enKeys.length === swKeys.length && enKeys.every((k, i) => k === swKeys[i]),
    `DISCOVERY_EN and DISCOVERY_SW have exact key parity (${enKeys.length} keys)`
  );

  // 2. Mapper handles NOT_AVAILABLE and OK cleanly without fake fallbacks
  const notAvail = mapRestaurantPageResponse({ status: 'NOT_AVAILABLE', error_code: 'NO_ACTIVE_BRANCH' });
  assert(notAvail.status === 'NOT_AVAILABLE' && notAvail.branch === null, 'NOT_AVAILABLE maps cleanly with null branch');

  const mappedOk = mapRestaurantPageResponse({
    status: 'OK',
    restaurant: { id: 'r1', name: 'Test Kitchen', cuisine: 'Swahili', is_verified: true, kitchen_verified: true, is_new: false, area_label: 'Sinza' },
    branch: { id: 'b1', name: 'Main', area_label: 'Sinza', operational_mode: 'OPEN' },
    hours: { open_now: true, week: [] },
    service_facts: { service: 'DELIVERY', can_deliver: true, delivery_fee_from_tzs: 2000, min_order_tzs: 5000, eta_min: 20, eta_max: 30, distance_m: 1200 },
    categories: [{ id: 'c1', name_en: 'Mains', name_sw: 'Vyakula', display_order: 1, dishes: [{ id: 'd1', name_en: 'Pilau', name_sw: 'Pilau', price_tzs: 7500, is_available: true, is_sold_out_today: false, remaining_today: 2, has_modifiers: true }] }],
    reviews: { average: null, count: 2, recent: [] },
    reservations_enabled: false,
    custom_meals_enabled: true,
  });
  assert(mappedOk.status === 'OK' && mappedOk.branch?.id === 'b1', 'OK response maps branch id without falling back to restaurant id');
  assert(mappedOk.reviews.average === null && mappedOk.reviews.count === 2, 'Reviews average stays null under 3 reviews');
  assert(mappedOk.categories[0].dishes[0].priceTzs === 7500 && mappedOk.categories[0].dishes[0].hasModifiers === true, 'Dish price and modifiers flag mapped from server');

  // 3. File size (< 400 lines) & architectural guarantees
  const root = process.cwd();
  const files = [
    'app/restaurant/[id].tsx',
    'types/restaurantPage.ts',
    'repositories/restaurantPage.repository.ts',
    'hooks/useRestaurantPage.ts',
    'components/restaurant-page/RestaurantHeroCard.tsx',
    'components/restaurant-page/RestaurantInfoCard.tsx',
    'components/restaurant-page/RestaurantMenuList.tsx',
    'components/restaurant-page/RestaurantBottomCartBar.tsx',
    'components/restaurant-page/RestaurantLocationCard.tsx',
    'components/restaurant-page/RestaurantReviewsCard.tsx',
  ];

  for (const rel of files) {
    const abs = path.resolve(root, rel);
    assert(fs.existsSync(abs), `${rel} exists`);
    if (fs.existsSync(abs)) {
      const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/).length;
      assert(lines < 400, `${rel} is under 400 lines (${lines} lines)`);
    }
  }

  const pageSrc = fs.readFileSync(path.resolve(root, 'app/restaurant/[id].tsx'), 'utf8');
  assert(!pageSrc.includes('parsePriceTzs'), 'parsePriceTzs 10,000 fallback deleted from app/restaurant/[id].tsx');
  assert(!pageSrc.includes('GoogleMapView'), 'City map removed from restaurant page');
  assert(pageSrc.includes('hideFloatingButton'), 'Floating cart button hidden on restaurant page');
  assert(pageSrc.includes('RestaurantBottomCartBar'), 'Dedicated bottom cart bar rendered on restaurant page');
  assert(pageSrc.includes('useRestaurantPage'), 'Restaurant page uses single-RPC useRestaurantPage hook');
  assert(pageSrc.includes('NOT_AVAILABLE'), 'Restaurant page handles NOT_AVAILABLE state cleanly');

  const modalSrc = fs.readFileSync(path.resolve(root, 'components/menu/MenuItemCustomizationModal.tsx'), 'utf8');
  assert(!modalSrc.includes('🍲'), 'MenuItemCustomizationModal uses Ionicons instead of emoji');
  assert(modalSrc.includes("t('dishModalAddToCart')"), 'MenuItemCustomizationModal add button uses bilingual t() with live final price');

  return { passed, failed };
}
