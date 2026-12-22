import * as fs from 'fs';
import * as path from 'path';
import {
  ALLOWED_SEARCH_SORTS,
  clearAllSearchFilters,
  countActiveFilters,
  getActiveFilterChips,
  getDefaultViewMode,
  parseSearchStateFromParams,
  serializeSearchStateToParams,
} from '../components/search/searchState';
import {
  getRestaurantWhyMatchedTerm,
  groupMixedResults,
  pickLocalized,
} from '../components/search/groupMixedResults';
import {
  hasShownSuggestionTipInSession,
  markSuggestionTipShownInSession,
  resetSuggestionTipForTests,
  splitMatchHighlight,
} from '../components/search/useSuggestions';
import { SEARCH_UI16_EN } from '../i18n/searchUi16.en';
import { SEARCH_UI16_SW } from '../i18n/searchUi16.sw';
import { DiscoveryFeedItem } from '../types/discoveryFeed';
import { ExploreDishItem } from '../types/exploreSearch';

function makeDish(overrides: Partial<ExploreDishItem>): ExploreDishItem {
  return {
    menuItemId: 'd1',
    nameEn: 'Pilau Nyama',
    nameSw: 'Pilau ya Nyama',
    descriptionEn: null,
    descriptionSw: null,
    imageUrl: null,
    photoCardUrl: null,
    priceTzs: 8000,
    restaurantId: 'r1',
    restaurantName: 'Mama Lishe',
    restaurantLogo: null,
    cuisine: 'Swahili',
    branchId: 'b1',
    areaLabel: 'Kinondoni',
    distanceM: 1200,
    etaMin: 20,
    etaMax: 30,
    canDeliver: true,
    deliveryFeeFromTzs: 2000,
    resultGroup: 'PRIMARY',
    isOpenNow: true,
    nextOpenAt: null,
    rating: 4.5,
    reviewsCount: 12,
    kitchenVerified: true,
    isNew: false,
    freshnessTier: 'FRESH',
    freshnessLabel: 'Fresh',
    matchedTerm: null,
    matchedVia: 'EXACT',
    ...overrides,
  };
}

function makeRest(overrides: Partial<DiscoveryFeedItem>): DiscoveryFeedItem {
  return {
    branchId: 'b1',
    restaurantId: 'r1',
    restaurantName: 'Mama Lishe',
    slug: 'r1',
    cuisine: 'Swahili',
    coverImageUrl: null,
    coverCardUrl: null,
    logoUrl: null,
    areaLabel: 'Kinondoni',
    branchName: 'Main',
    branchLat: -6.79,
    branchLng: 39.27,
    distanceM: 1200,
    canDeliver: true,
    deliveryFeeFromTzs: 2000,
    etaMin: 20,
    etaMax: 30,
    openNow: true,
    nextOpenAt: null,
    operationalMode: 'OPEN',
    isPaused: false,
    isBusy: false,
    minPriceTzs: 5000,
    rating: 4.5,
    reviewsCount: 12,
    isNew: false,
    kitchenVerified: true,
    healthLevel: 'GOOD',
    pickupEnabled: true,
    deliveryEnabled: true,
    dineInEnabled: false,
    resultGroup: 'PRIMARY',
    rankPosition: 1,
    nextCursor: null,
    ...overrides,
  };
}

export function runUi16SearchTests(): { passed: number; failed: number } {
  console.log('\n=== UI-16: Search & Explore Redesign Suite ===');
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

  // 1. i18n key parity
  const enKeys = Object.keys(SEARCH_UI16_EN).sort();
  const swKeys = Object.keys(SEARCH_UI16_SW).sort();
  assert(
    enKeys.length === swKeys.length && enKeys.every((k, i) => k === swKeys[i]),
    `SEARCH_UI16_EN and SEARCH_UI16_SW have exact parity (${enKeys.length} keys)`
  );

  // 2. Search state URL round-trip, Pickup map default, and no FRESHEST sort
  assert(!(ALLOWED_SEARCH_SORTS as readonly string[]).includes('FRESHEST'), 'FRESHEST sort excluded from UI-16');
  assert(getDefaultViewMode('PICKUP') === 'map', 'Pickup defaults to map view');
  assert(getDefaultViewMode('DELIVERY') === 'list', 'Delivery defaults to list view');

  const parsed = parseSearchStateFromParams(
    {
      q: 'pilau',
      scope: 'DISHES',
      sort: 'FASTEST',
      maxPrice: '6000',
      maxEta: '30',
      minRating: '4.5',
      openNow: '1',
      offers: '1',
      veg: '1',
    },
    'DELIVERY'
  );
  assert(parsed.query === 'pilau' && parsed.scope === 'DISHES', 'parseSearchStateFromParams reads q and scope');
  assert(parsed.maxEtaMin === 30 && parsed.maxPriceTzs === 6000 && parsed.minRating === 4.5, 'parseSearchStateFromParams reads numeric filters');
  assert(countActiveFilters(parsed) === 7, 'countActiveFilters counts all 7 active filters');

  const serialized = serializeSearchStateToParams(parsed);
  const reparsed = parseSearchStateFromParams(serialized, 'DELIVERY');
  assert(reparsed.query === 'pilau' && reparsed.maxEtaMin === 30 && reparsed.vegetarian, 'Search state URL round-trip preserves filters');

  const chips = getActiveFilterChips(parsed, (k) => SEARCH_UI16_EN[k] || k);
  assert(chips.length === 7, 'getActiveFilterChips builds 7 removable chips');
  const cleared = clearAllSearchFilters(parsed);
  assert(countActiveFilters(cleared) === 0 && cleared.query === 'pilau', 'clearAllSearchFilters keeps query and clears filters');

  // 3. Suggestions highlight & once-per-session tip
  const hl = splitMatchHighlight('Pilau ya Nyama', 'nyama');
  assert(hl.prefix === 'Pilau ya ' && hl.match === 'Nyama' && hl.suffix === '', 'splitMatchHighlight splits case-insensitive match');

  resetSuggestionTipForTests();
  assert(!hasShownSuggestionTipInSession(), 'Tip starts unshown');
  markSuggestionTipShownInSession();
  assert(hasShownSuggestionTipInSession(), 'Tip marks as shown once per session');

  // 4. Mixed results grouping (no duplicate dishes between Most ordered & Cheapest)
  const d1 = makeDish({ menuItemId: 'd1', priceTzs: 9000 });
  const d2 = makeDish({ menuItemId: 'd2', priceTzs: 8000 });
  const d3 = makeDish({ menuItemId: 'd3', priceTzs: 7000 });
  const d4 = makeDish({ menuItemId: 'd4', priceTzs: 4000 });
  const d5 = makeDish({ menuItemId: 'd5', priceTzs: 5000 });
  const d6 = makeDish({ menuItemId: 'd6', priceTzs: 12000 });
  const dFar = makeDish({ menuItemId: 'dFar', priceTzs: 3000, resultGroup: 'FARTHER_AWAY' });
  const r1 = makeRest({ restaurantId: 'r1', restaurantName: 'Kitchen A' });
  const rFar = makeRest({ restaurantId: 'r2', branchId: 'b2', restaurantName: 'Kitchen Far', resultGroup: 'FARTHER_AWAY' });

  const grouped = groupMixedResults([d1, d2, d3, d4, d5, d6, dFar], [r1, rFar]);
  assert(grouped.mostOrderedDishes.length === 3, 'Most ordered takes top 3 primary dishes');
  assert(
    grouped.cheapestDishes.length === 2 &&
      grouped.cheapestDishes[0].menuItemId === 'd4' &&
      grouped.cheapestDishes[1].menuItemId === 'd5',
    'Cheapest picks next 2 cheapest without duplicating Most ordered'
  );
  assert(grouped.morePrimaryDishes.length === 1 && grouped.morePrimaryDishes[0].menuItemId === 'd6', 'Remaining primary dishes preserved');
  assert(grouped.fartherDishes.length === 1 && grouped.fartherRestaurants.length === 1 && grouped.hasFartherAway, 'Farther away items separated');

  const why = getRestaurantWhyMatchedTerm(r1, 'pilau', [d1]);
  assert(why === 'Pilau Nyama', 'getRestaurantWhyMatchedTerm explains why restaurant matched');
  assert(pickLocalized('sw', 'Pilau', 'Pilau ya Swahili') === 'Pilau ya Swahili', 'pickLocalized prefers Swahili when set');

  // 5. File line counts (< 400) & deleted legacy files
  const root = process.cwd();
  const deletedFiles = [
    'components/discovery/ExploreControlsBar.tsx',
    'components/discovery/HeroSearchBar.tsx',
    'components/discovery/ExploreZeroResults.tsx',
    'components/discovery/ExploreRecentAndPopular.tsx',
  ];
  for (const rel of deletedFiles) {
    assert(!fs.existsSync(path.resolve(root, rel)), `Legacy file deleted: ${rel}`);
  }

  const ui16Files = [
    'app/(tabs)/explore.tsx',
    'components/search/SearchBar.tsx',
    'components/search/QuickChips.tsx',
    'components/search/BeforeTyping.tsx',
    'components/search/SuggestionList.tsx',
    'components/search/RestaurantResultCard.tsx',
    'components/search/DishResultRow.tsx',
    'components/search/MixedResults.tsx',
    'components/search/SearchMapView.tsx',
    'components/search/FiltersSheet.tsx',
    'components/search/NoResults.tsx',
    'components/search/searchState.ts',
    'components/search/useSuggestions.ts',
    'components/search/groupMixedResults.ts',
  ];
  for (const rel of ui16Files) {
    const abs = path.resolve(root, rel);
    assert(fs.existsSync(abs), `${rel} exists`);
    if (fs.existsSync(abs)) {
      const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/).length;
      assert(lines < 400, `${rel} is under 400 lines (${lines} lines)`);
    }
  }

  const dishRowSrc = fs.readFileSync(path.resolve(root, 'components/search/DishResultRow.tsx'), 'utf8');
  assert(dishRowSrc.includes('!isClosed') && dishRowSrc.includes('searchOpensAt'), 'DishResultRow hides + when closed and shows Opens HH:mm');
  assert(dishRowSrc.includes('requestAddToCart') && dishRowSrc.includes('onToggleFavourite'), 'DishResultRow wires + to requestAddToCart and heart to favourite toggle');

  return { passed, failed };
}
