/**
 * ============================================================================
 * MLOHUB CATEGORY GRID & SERVER-AUTHORITATIVE SEARCH TEST SUITE
 * ============================================================================
 * Tests:
 * 1. Category schema integrity (8 categories, bilingual labels, icons, keywords)
 * 2. Single-call server-authoritative searchByCategory (no client-side re-sort)
 * 3. Filter and sort forwarding verbatim to the server
 * 4. Empty cuisineTypes handling for Healthy & Light
 */

import { FOOD_CATEGORIES, getCategoryById } from '../config/foodCategories';
import { searchByCategory } from '../services/categorySearch';
import { DiscoveryService } from '../services/DiscoveryService';
import { DishDiscoveryResult, DiscoveryQuery } from '../types/discovery';

let passed = 0;
let failed = 0;

function assert(condition: boolean, msg: string) {
  if (condition) {
    console.log(`  ✓ ${msg}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${msg}`);
    failed++;
  }
}

function createMockDish(
  menuItemId: string,
  dishName: string,
  priceTzs: number,
  rating: number,
  score: number
): DishDiscoveryResult {
  return {
    menuItemId,
    dishName,
    restaurantId: 'rest_test_1',
    restaurantName: 'Test Kitchen',
    branchId: 'branch_test_1',
    branchName: 'Main Branch',
    neighborhood: 'Mikocheni',
    priceTzs,
    basePriceTzs: priceTzs,
    currency: 'TZS',
    distanceKm: 1.2,
    restaurantRating: rating,
    reviewCount: 42,
    isAvailable: true,
    isOpenNow: true,
    stockStatus: 'IN_STOCK',
    openingHoursSummary: '08:00 - 22:00',
    freshnessTier: 'FRESH',
    freshnessScore: 95,
    freshnessLabel: 'Verified today',
    scores: {
      overallScore: score,
      relevanceScore: score,
      distanceScore: 90,
      priceScore: 85,
      ratingScore: 92,
      freshnessScore: 95,
      availabilityScore: 100,
    },
  };
}

export async function runCategoryGridSearchTestSuite(): Promise<{ passed: number; failed: number }> {
  passed = 0;
  failed = 0;
  console.log('\n================================================================');
  console.log('🧪 CATEGORY GRID & SERVER-SORTED DISCOVERY SUITE');
  console.log('================================================================\n');

  assert(FOOD_CATEGORIES.length === 8, '8 craving categories configured');

  const requiredIds = [
    'breakfast-chai',
    'pilau-biryani',
    'chipsi-street-food',
    'nyama-choma-grill',
    'seafood-samaki',
    'mama-ntilie',
    'juice-snacks',
    'healthy-light',
  ];

  for (const id of requiredIds) {
    const cat = getCategoryById(id);
    assert(cat !== undefined, `Category "${id}" exists`);
    if (cat) {
      assert(cat.labelEn.length > 0 && cat.labelSw.length > 0, `Category "${id}" has both EN and SW labels`);
      assert(cat.icon.length > 0, `Category "${id}" has an icon identifier`);
      assert(Array.isArray(cat.searchKeywords) && cat.searchKeywords.length === 3, `Category "${id}" defines 3 keywords`);
    }
  }

  const healthyCat = getCategoryById('healthy-light');
  assert(
    healthyCat !== undefined && Array.isArray(healthyCat.cuisineTypes) && healthyCat.cuisineTypes.length === 0,
    'Healthy & Light has empty cuisineTypes array (keywords only per spec)'
  );

  const pilauCat = getCategoryById('pilau-biryani');
  assert(
    pilauCat !== undefined && pilauCat.cuisineTypes.includes('Coastal & Biryani'),
    'Pilau & Biryani maps to database cuisine "Coastal & Biryani"'
  );

  const recordedCalls: DiscoveryQuery[] = [];
  const originalSearchDishes = DiscoveryService.searchDishes;

  const serverOrderedResults = [
    createMockDish('dish_first_from_server', 'Zanzibar Goat Biryani', 14000, 4.8, 92),
    createMockDish('dish_second_from_server', 'Wali Maharage ya Nazi', 6000, 4.5, 70),
  ];

  DiscoveryService.searchDishes = async (query: DiscoveryQuery) => {
    recordedCalls.push({ ...query });
    return {
      results: serverOrderedResults,
      totalCount: serverOrderedResults.length,
      query,
    };
  };

  try {
    recordedCalls.length = 0;
    const baseFilters = {
      maxDistanceKm: 7,
      maxPriceTzs: 20000,
      openNow: true,
      neighborhood: 'Mikocheni',
      availableOnly: true,
    };

    const pilauResponse = await searchByCategory(pilauCat!, baseFilters, 'CHEAPEST');

    assert(recordedCalls.length === 1, 'Category search sends ONE authoritative server request (no client fan-out)');
    assert(
      recordedCalls[0].sortBy === 'CHEAPEST' &&
        recordedCalls[0].maxDistanceKm === 7 &&
        recordedCalls[0].maxPriceTzs === 20000 &&
        recordedCalls[0].openNow === true,
      'Forwards sortBy and all filters verbatim to the server'
    );
    assert(
      Boolean(recordedCalls[0].cuisineTypes?.includes('Coastal & Biryani')),
      'Forwards cuisineTypes to server'
    );
    assert(
      Boolean(
        recordedCalls[0].categoryKeywords?.includes('Biryani') &&
          recordedCalls[0].categoryKeywords?.includes('Pilau') &&
          recordedCalls[0].categoryKeywords?.includes('Wali')
      ),
      'Forwards categoryKeywords to server'
    );
    assert(
      pilauResponse.results[0].menuItemId === 'dish_first_from_server',
      'Preserves exact server ordering without client-side re-sorting'
    );

    recordedCalls.length = 0;
    await searchByCategory(healthyCat!, baseFilters, 'RECOMMENDED');
    assert(recordedCalls.length === 1, 'Healthy & Light executes one server call');
    assert(recordedCalls[0].cuisineTypes === undefined, 'Healthy & Light passes undefined cuisineTypes');
    assert(
      Boolean(
        recordedCalls[0].categoryKeywords?.includes('Salad') &&
          recordedCalls[0].categoryKeywords?.includes('Supu') &&
          recordedCalls[0].categoryKeywords?.includes('Matunda')
      ),
      'Healthy & Light passes its 3 keywords to server'
    );
  } finally {
    DiscoveryService.searchDishes = originalSearchDishes;
  }

  console.log(`\n🏁 CATEGORY GRID SEARCH TEST RESULTS: ${passed} Passed | ${failed} Failed\n`);
  return { passed, failed };
}
