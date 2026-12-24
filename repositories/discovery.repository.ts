import { log } from '../lib/log';
/**
 * ============================================================================
 * MLOHUB DISCOVERY REPOSITORY
 * ============================================================================
 * Dispatches food discovery queries to PostgreSQL RPC search_food_discovery.
 * Real Supabase backend authoritative; zero local fixtures bundled.
 */

import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { DiscoveryQuery, DiscoverySort, DishDiscoveryResult, FreshnessTier } from '../types/discovery';
import { DiscoveryFeedItem, DiscoveryServiceMode } from '../types/discoveryFeed';
import {
  ExploreDishItem,
  ExploreSearchParams,
  ExploreSearchResult,
  PopularSearchTerm,
  SearchSuggestionItem,
} from '../types/exploreSearch';
import { calculateFreshnessScore } from '../utils/formatters';
import { runtimeConfig } from '../lib/runtimeConfig';

function normalizeLegacySort(sortBy?: DiscoverySort): string {
  if (!sortBy) return 'RECOMMENDED';
  if (sortBy === 'HIGHEST_RATED') return 'TOP_RATED';
  if (sortBy === 'MOST_POPULAR') return 'RECOMMENDED';
  return sortBy;
}

function mapExploreDishRow(row: any): ExploreDishItem {
  const matchedViaRaw = String(row.matched_via || '').toUpperCase();
  const matchedVia =
    matchedViaRaw === 'EXACT' || matchedViaRaw === 'SYNONYM' || matchedViaRaw === 'FUZZY'
      ? (matchedViaRaw as 'EXACT' | 'SYNONYM' | 'FUZZY')
      : null;

  return {
    menuItemId: String(row.menu_item_id || ''),
    nameEn: String(row.dish_name || ''),
    nameSw: String(row.dish_name_sw || row.dish_name || ''),
    descriptionEn: row.description ?? null,
    descriptionSw: row.description_sw ?? null,
    imageUrl: row.image_url || null,
    photoCardUrl: row.photo_card_url || null,
    priceTzs: Number(row.price_tzs ?? 0),
    restaurantId: String(row.restaurant_id || ''),
    restaurantName: String(row.restaurant_name || ''),
    restaurantLogo: row.restaurant_logo || null,
    cuisine: String(row.cuisine_type || ''),
    branchId: String(row.branch_id || ''),
    areaLabel: row.neighborhood || null,
    distanceM: row.distance_m != null ? Number(row.distance_m) : row.distance_km != null ? Math.round(Number(row.distance_km) * 1000) : null,
    etaMin: Number(row.eta_min ?? 20),
    etaMax: Number(row.eta_max ?? 30),
    canDeliver: Boolean(row.can_deliver),
    deliveryFeeFromTzs: row.delivery_fee_from_tzs != null ? Number(row.delivery_fee_from_tzs) : null,
    resultGroup: row.result_group === 'FARTHER_AWAY' ? 'FARTHER_AWAY' : 'PRIMARY',
    isOpenNow: Boolean(row.is_open_now),
    nextOpenAt: row.next_open_at ?? null,
    rating: row.restaurant_rating != null && Number(row.review_count ?? 0) >= 3 ? Number(row.restaurant_rating) : null,
    reviewsCount: Number(row.review_count ?? 0),
    kitchenVerified: Boolean(row.kitchen_verified),
    isNew: Boolean(row.is_new),
    freshnessTier: String(row.freshness_tier || 'FRESH'),
    freshnessLabel: String(row.freshness_label || ''),
    matchedTerm: row.matched_term ?? null,
    matchedVia,
    totalCount: row.total_count != null ? Number(row.total_count) : undefined,
    isBusy: Boolean(row.is_busy),
    hasOffers: Boolean(row.has_offers),
  };
}

function mapExploreRestaurantRow(row: any, idx: number): DiscoveryFeedItem {
  return {
    branchId: String(row.branch_id),
    restaurantId: String(row.restaurant_id),
    restaurantName: String(row.restaurant_name || ''),
    slug: String(row.restaurant_id || ''),
    cuisine: String(row.cuisine_type || ''),
    coverImageUrl: row.cover_image_url || row.image_url || null,
    coverCardUrl: row.cover_card_url || row.photo_card_url || null,
    logoUrl: row.restaurant_logo || null,
    areaLabel: row.neighborhood || null,
    branchName: String(row.branch_name || row.restaurant_name || ''),
    branchLat: row.branch_lat != null ? Number(row.branch_lat) : null,
    branchLng: row.branch_lng != null ? Number(row.branch_lng) : null,
    distanceM: row.distance_m != null ? Number(row.distance_m) : row.distance_km != null ? Math.round(Number(row.distance_km) * 1000) : null,
    canDeliver: Boolean(row.can_deliver),
    deliveryFeeFromTzs: row.delivery_fee_from_tzs != null ? Number(row.delivery_fee_from_tzs) : null,
    etaMin: Number(row.eta_min ?? 20),
    etaMax: Number(row.eta_max ?? 30),
    openNow: Boolean(row.is_open_now),
    nextOpenAt: row.next_open_at ?? null,
    operationalMode: row.is_open_now ? 'OPEN' : 'CLOSED',
    isPaused: false,
    isBusy: Boolean(row.is_busy),
    minPriceTzs: row.min_price_tzs != null ? Number(row.min_price_tzs) : row.price_tzs != null ? Number(row.price_tzs) : null,
    rating: row.restaurant_rating != null && Number(row.review_count ?? 0) >= 3 ? Number(row.restaurant_rating) : null,
    reviewsCount: Number(row.review_count ?? 0),
    isNew: Boolean(row.is_new),
    kitchenVerified: Boolean(row.kitchen_verified),
    healthLevel: 'GOOD',
    pickupEnabled: true,
    deliveryEnabled: Boolean(row.can_deliver),
    dineInEnabled: false,
    resultGroup: row.result_group === 'FARTHER_AWAY' ? 'FARTHER_AWAY' : 'PRIMARY',
    rankPosition: idx + 1,
    nextCursor: null,
  };
}

export class DiscoveryRepository {
  private static mapRpcRowToResult(row: any): DishDiscoveryResult {
    const freshness = calculateFreshnessScore(
      row.last_price_verified_at || row.last_availability_verified_at || row.last_menu_verified_at
    );

    return {
      menuItemId: row.menu_item_id,
      dishName: row.dish_name,
      dishNameSw: row.dish_name_sw,
      description: row.description,
      descriptionSw: row.description_sw,
      imageUrl: row.image_url,
      imageCardUrl: row.photo_card_url || row.image_card_url || undefined,
      restaurantId: row.restaurant_id,
      restaurantName: row.restaurant_name,
      restaurantLogo: row.restaurant_logo,
      cuisineType: row.cuisine_type,
      branchId: row.branch_id,
      branchName: row.branch_name || row.restaurant_name,
      neighborhood: row.neighborhood || '',
      address: row.address,
      priceTzs: Number(row.price_tzs) || 0,
      basePriceTzs: Number(row.base_price_tzs) || Number(row.price_tzs) || 0,
      currency: 'TZS',
      distanceKm: row.distance_km != null ? Number(row.distance_km) : undefined,
      restaurantRating: Number(row.restaurant_rating) || 0,
      reviewCount: Number(row.review_count) || 0,
      isAvailable: row.is_available === true,
      stockStatus: row.stock_status || 'IN_STOCK',
      isOpenNow: row.is_open_now ?? false,
      openingHoursSummary: row.opening_hours_summary || '',
      lastMenuVerifiedAt: row.last_menu_verified_at,
      lastPriceVerifiedAt: row.last_price_verified_at,
      lastAvailabilityVerifiedAt: row.last_availability_verified_at,
      freshnessScore: freshness.score,
      freshnessTier: (row.freshness_tier as FreshnessTier) || freshness.tier,
      freshnessLabel: row.freshness_label || freshness.label,
      scores: {
        relevanceScore: Number(row.relevance_rank) || 0,
        distanceScore: row.distance_km != null ? Math.max(10, Math.round(100 - (Number(row.distance_km) / 5.0) * 45)) : 50,
        priceScore: 80,
        ratingScore: Number(row.restaurant_rating) > 0 ? Math.round((Number(row.restaurant_rating) / 5) * 100) : 50,
        freshnessScore: freshness.score,
        availabilityScore: row.is_available === true ? 100 : 0,
        overallScore: Number(row.relevance_rank) || 0,
      },
    };
  }

  public static async searchDishes(query: DiscoveryQuery): Promise<DishDiscoveryResult[]> {
    if (isSupabaseConfigured()) {
      try {
        const payload = {
          p_query: query.query || null,
          p_lat: query.latitude ?? null,
          p_lng: query.longitude ?? null,
          p_neighborhood: query.neighborhood || null,
          p_max_distance_km: query.maxDistanceKm ?? null,
          p_min_price: query.minPriceTzs ?? null,
          p_max_price: query.maxPriceTzs ?? null,
          p_min_rating: query.minRating ?? null,
          p_open_now: query.openNow ?? null,
          p_available_only: query.availableOnly ?? true,
          p_cuisine_types: query.cuisineTypes && query.cuisineTypes.length > 0 ? query.cuisineTypes : null,
          p_dietary_tags: query.dietaryTags && query.dietaryTags.length > 0 ? query.dietaryTags : null,
          p_sort: normalizeLegacySort(query.sortBy),
          p_limit: query.limit || 20,
          p_offset: query.offset || 0,
          p_service: query.service || 'DELIVERY',
          p_verified_kitchen: query.verifiedKitchen ?? false,
          p_entity: 'DISHES',
          p_category_keywords: query.categoryKeywords && query.categoryKeywords.length > 0 ? query.categoryKeywords : null,
        };

        const { data, error } = await supabase.rpc('search_food_discovery', payload);
        if (!error && Array.isArray(data)) {
          return data
            .filter((row: any) => !row.result_type || row.result_type === 'DISH')
            .map(this.mapRpcRowToResult);
        }
        if (error) {
          log.warn('DiscoveryRepository: Supabase RPC returned error:', error.message);
          if (!runtimeConfig.allowLocalDataFallbacks) {
            throw error;
          }
        }
      } catch (err) {
        log.warn('DiscoveryRepository: Supabase RPC exception:', err);
        if (!runtimeConfig.allowLocalDataFallbacks) {
          throw err;
        }
      }
    }

    if (runtimeConfig.allowLocalDataFallbacks) {
      const { DemoDiscoveryAdapter } = require('../services/demo/DemoDiscoveryAdapter');
      return DemoDiscoveryAdapter.searchDishes(query);
    }

    if (runtimeConfig.requiresRealSupabase && !isSupabaseConfigured()) {
      throw new Error(`Supabase is required in ${runtimeConfig.environmentLabel}. Local fallback is forbidden.`);
    }

    return [];
  }

  public static async searchExplore(params: ExploreSearchParams): Promise<ExploreSearchResult> {
    if (!isSupabaseConfigured()) {
      return { dishes: [], restaurants: [], matchedTerm: null, matchedVia: null, dishesTotalCount: 0, restaurantsTotalCount: 0 };
    }

    const { data, error } = await supabase.rpc('search_food_discovery', {
      p_query: params.query?.trim() || null,
      p_lat: params.latitude ?? null,
      p_lng: params.longitude ?? null,
      p_neighborhood: params.ward || null,
      p_max_distance_km: params.maxDistanceKm ?? null,
      p_min_price: null,
      p_max_price: params.maxPriceTzs ?? null,
      p_min_rating: params.minRating ?? null,
      p_open_now: params.openNow ?? null,
      p_available_only: true,
      p_cuisine_types: params.cuisineTypes && params.cuisineTypes.length > 0 ? params.cuisineTypes : null,
      p_dietary_tags: params.dietaryTags && params.dietaryTags.length > 0 ? params.dietaryTags : null,
      p_sort: params.sort,
      p_limit: params.limit ?? 30,
      p_offset: params.offset ?? 0,
      p_dietary_strict: false,
      p_service: params.service,
      p_verified_kitchen: params.verifiedKitchen ?? false,
      p_entity: params.entity ?? 'ALL',
      p_category_keywords: params.categoryKeywords && params.categoryKeywords.length > 0 ? params.categoryKeywords : null,
      p_max_eta_min: params.maxEtaMin ?? null,
    });

    if (error) {
      throw new Error(error.message || 'Could not execute search.');
    }

    const rows = Array.isArray(data) ? data : [];
    const dishRows = rows.filter((r: any) => r.result_type === 'DISH' || (!r.result_type && r.menu_item_id));
    const restRows = rows.filter((r: any) => r.result_type === 'RESTAURANT');

    const dishes = dishRows.map(mapExploreDishRow);
    const restaurants = restRows.map(mapExploreRestaurantRow);
    const dishesTotalCount = dishRows[0]?.total_count != null ? Number(dishRows[0].total_count) : dishes.length;
    const restaurantsTotalCount = restRows[0]?.total_count != null ? Number(restRows[0].total_count) : restaurants.length;

    const synonymHit = dishes.find((d) => (d.matchedVia === 'SYNONYM' || d.matchedVia === 'FUZZY') && d.matchedTerm)
      ?? restRows.find((r: any) => (r.matched_via === 'SYNONYM' || r.matched_via === 'FUZZY') && r.matched_term);

    const matchedTerm = synonymHit
      ? ('matchedTerm' in synonymHit ? synonymHit.matchedTerm : synonymHit.matched_term ?? null)
      : null;
    const matchedVia = synonymHit
      ? ('matchedVia' in synonymHit ? synonymHit.matchedVia : (synonymHit.matched_via as 'SYNONYM' | 'FUZZY' | null))
      : dishes.length > 0 || restaurants.length > 0
        ? 'EXACT'
        : null;

    return { dishes, restaurants, matchedTerm, matchedVia, dishesTotalCount, restaurantsTotalCount };
  }

  public static async suggestSearch(
    query: string,
    latitude?: number | null,
    longitude?: number | null,
    service: DiscoveryServiceMode = 'DELIVERY',
    limit: number = 8
  ): Promise<SearchSuggestionItem[]> {
    const trimmed = query.trim();
    if (!isSupabaseConfigured() || trimmed.length < 2) return [];
    try {
      const { data, error } = await supabase.rpc('search_suggest', {
        p_query: trimmed,
        p_lat: latitude ?? null,
        p_lng: longitude ?? null,
        p_service: service,
        p_limit: limit,
      });
      const rows = Array.isArray(data) ? data : Array.isArray((data as any)?.items) ? (data as any).items : null;
      if (error || !rows) return [];
      return rows.map((r: any) => {
        const suggestionType = (r.suggestion_type || r.type || 'DISH') as SearchSuggestionItem['suggestionType'];
        const labelEn = String(r.label_en || r.name_en || r.name || r.term || '');
        return {
          suggestionType,
          id: r.id ? String(r.id) : null,
          labelEn,
          labelSw: String(r.label_sw || r.name_sw || labelEn),
          subtitleEn: r.subtitle_en ?? null,
          subtitleSw: r.subtitle_sw ?? r.subtitle_en ?? null,
          priceTzs: r.price_tzs != null ? Number(r.price_tzs) : null,
          restaurantId: r.restaurant_id ? String(r.restaurant_id) : (suggestionType === 'RESTAURANT' && r.id ? String(r.id) : null),
          branchId: r.branch_id ? String(r.branch_id) : null,
          matchedVia: (r.matched_via as 'EXACT' | 'SYNONYM' | 'FUZZY' | null) ?? null,
          score: Number(r.score ?? 0),
        };
      });
    } catch {
      return [];
    }
  }

  public static async getPopularSearchTerms(
    latitude?: number | null,
    longitude?: number | null,
    limit: number = 8
  ): Promise<PopularSearchTerm[]> {
    if (!isSupabaseConfigured()) return [];
    try {
      const { data, error } = await supabase.rpc('get_popular_search_terms', {
        p_lat: latitude ?? null,
        p_lng: longitude ?? null,
        p_limit: limit,
      });
      if (error || !Array.isArray(data)) return [];
      return data.map((r: any) => ({
        termEn: String(r.term_en || ''),
        termSw: String(r.term_sw || r.term_en || ''),
        orderCount: Number(r.order_count ?? 0),
      }));
    } catch {
      return [];
    }
  }

  public static async searchMarketplace(
    query?: string,
    lat?: number,
    lng?: number,
    limit: number = 20
  ): Promise<{ restaurants: any[]; dishes: any[]; cuisines: string[]; query?: string | null }> {
    if (isSupabaseConfigured()) {
      try {
        const { data, error } = await supabase.rpc('search_marketplace', {
          p_query: query || null,
          p_lat: lat || null,
          p_lng: lng || null,
          p_limit: limit,
        });
        if (!error && data) {
          const isRestaurantBlocked = (r: any) =>
            r.verification_status === 'SUSPENDED' ||
            r.verification_status === 'REJECTED' ||
            r.verification_status === 'PENDING_VERIFICATION' ||
            r.is_verified === false ||
            r.is_active === false ||
            (r.is_published !== undefined && r.is_published !== true) ||
            (r.launch_status && r.launch_status !== 'PUBLISHED') ||
            (r.name || '').toUpperCase().startsWith('[DELETED]');

          const rawRestaurants = Array.isArray(data.restaurants) ? data.restaurants : [];
          const visibleRestaurants = rawRestaurants.filter((r: any) => !isRestaurantBlocked(r));
          const blockedRestIds = new Set(
            rawRestaurants
              .filter(isRestaurantBlocked)
              .map((r: any) => r.id)
          );
          const rawDishes = Array.isArray(data.dishes) ? data.dishes : [];
          const visibleDishes = rawDishes.filter(
            (d: any) => !blockedRestIds.has(d.restaurant_id || d.restaurantId)
          );
          return {
            restaurants: visibleRestaurants,
            dishes: visibleDishes,
            cuisines: Array.isArray(data.cuisines) ? data.cuisines : [],
            query: data.query || query,
          };
        }
      } catch (err) {
        log.warn('DiscoveryRepository: search_marketplace exception:', err);
      }
    }
    return { restaurants: [], dishes: [], cuisines: [], query };
  }

  public static searchDishesLocalFallback(query: DiscoveryQuery): DishDiscoveryResult[] {
    if (!runtimeConfig.allowLocalDataFallbacks) {
      throw new Error(`Local fallback is strictly forbidden in ${runtimeConfig.environmentLabel}.`);
    }
    const { DemoDiscoveryAdapter } = require('../services/demo/DemoDiscoveryAdapter');
    return DemoDiscoveryAdapter.searchDishes(query);
  }
}
