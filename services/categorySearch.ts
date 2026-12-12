/**
 * ============================================================================
 * MLOHUB CATEGORY SEARCH SERVICE
 * ============================================================================
 * Server-authoritative category discovery:
 * Sends the category's cuisineTypes and keywords in a SINGLE search_food_discovery
 * RPC call and preserves the exact server-computed sort order (no client re-sort).
 */

import { DiscoveryService } from './DiscoveryService';
import { FoodCategory } from '../config/foodCategories';
import { DiscoveryQuery, DishDiscoveryResult, DiscoverySort } from '../types/discovery';

export async function searchByCategory(
  category: FoodCategory,
  baseFilters: Omit<DiscoveryQuery, 'query' | 'cuisineTypes' | 'categoryKeywords'>,
  sortBy: DiscoverySort = 'RECOMMENDED'
): Promise<{
  results: DishDiscoveryResult[];
  totalCount: number;
}> {
  const response = await DiscoveryService.searchDishes({
    ...baseFilters,
    query: '',
    cuisineTypes: category.cuisineTypes.length > 0 ? category.cuisineTypes : undefined,
    categoryKeywords: category.searchKeywords.filter((k) => Boolean(k && k.trim())),
    sortBy,
    limit: baseFilters.limit ?? 30,
  });

  // Preserve exact server ordering — single source of truth, no client re-sort
  return {
    results: response.results,
    totalCount: response.results.length,
  };
}
