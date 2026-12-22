import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  ActiveBranchOffer,
  DiscoveryFeedFilters,
  DiscoveryFeedItem,
  DiscoveryFeedPage,
  DiscoveryFeedSort,
  DiscoveryServiceMode,
  HomeFeedData,
  HomeOrderAgainItem,
  HomePopularDish,
} from '../types/discoveryFeed';

function mapFeedRow(row: any): DiscoveryFeedItem {
  return {
    branchId: String(row.branch_id),
    restaurantId: String(row.restaurant_id),
    restaurantName: String(row.restaurant_name || ''),
    slug: String(row.slug || row.restaurant_id || ''),
    cuisine: String(row.cuisine || ''),
    coverImageUrl: row.cover_image_url ?? null,
    coverCardUrl: row.cover_card_url ?? null,
    logoUrl: row.logo_url ?? null,
    areaLabel: row.area_label ?? null,
    branchName: String(row.branch_name || row.restaurant_name || ''),
    branchLat: row.branch_lat != null ? Number(row.branch_lat) : null,
    branchLng: row.branch_lng != null ? Number(row.branch_lng) : null,
    distanceM: row.distance_m != null ? Number(row.distance_m) : null,
    canDeliver: Boolean(row.can_deliver),
    deliveryFeeFromTzs: row.delivery_fee_from_tzs != null ? Number(row.delivery_fee_from_tzs) : null,
    etaMin: Number(row.eta_min ?? 20),
    etaMax: Number(row.eta_max ?? 30),
    openNow: Boolean(row.open_now),
    nextOpenAt: row.next_open_at ?? null,
    operationalMode: String(row.operational_mode || 'OPEN'),
    isPaused: Boolean(row.is_paused),
    isBusy: Boolean(row.is_busy),
    minPriceTzs: row.min_price_tzs != null ? Number(row.min_price_tzs) : null,
    rating: row.rating != null ? Number(row.rating) : null,
    reviewsCount: Number(row.reviews_count ?? 0),
    isNew: Boolean(row.is_new),
    kitchenVerified: Boolean(row.kitchen_verified),
    healthLevel: String(row.health_level || 'INSUFFICIENT_DATA'),
    pickupEnabled: Boolean(row.pickup_enabled),
    deliveryEnabled: Boolean(row.delivery_enabled),
    dineInEnabled: Boolean(row.dine_in_enabled),
    resultGroup: row.result_group === 'FARTHER_AWAY' ? 'FARTHER_AWAY' : 'PRIMARY',
    rankPosition: Number(row.rank_position ?? 0),
    nextCursor: row.next_cursor ?? null,
  };
}

function mapPopularDishRow(row: any): HomePopularDish {
  return {
    menuItemId: String(row.menu_item_id),
    nameEn: String(row.name_en || ''),
    nameSw: String(row.name_sw || row.name_en || ''),
    descriptionEn: row.description_en ?? null,
    descriptionSw: row.description_sw ?? null,
    photoUrl: row.photo_url ?? null,
    photoCardUrl: row.photo_card_url ?? null,
    priceTzs: Number(row.price_tzs ?? 0),
    restaurantId: String(row.restaurant_id),
    restaurantName: String(row.restaurant_name || ''),
    branchId: String(row.branch_id),
    areaLabel: row.area_label ?? null,
    cuisine: String(row.cuisine || ''),
    distanceM: row.distance_m != null ? Number(row.distance_m) : null,
    etaMin: Number(row.eta_min ?? 20),
    etaMax: Number(row.eta_max ?? 30),
    deliveryFeeFromTzs: row.delivery_fee_from_tzs != null ? Number(row.delivery_fee_from_tzs) : null,
    rating: row.rating != null ? Number(row.rating) : null,
    restaurantRating: row.restaurant_rating != null ? Number(row.restaurant_rating) : null,
    restaurantReviewsCount: Number(row.restaurant_reviews_count ?? 0),
    kitchenVerified: Boolean(row.kitchen_verified),
    orders14d: Number(row.orders_14d ?? 0),
    remainingToday: row.remaining_today != null ? Number(row.remaining_today) : null,
    isSoldOutToday: Boolean(row.is_sold_out_today),
    priceVerifiedAt: row.price_verified_at ?? null,
    isPriceVerified: Boolean(row.is_price_verified),
  };
}

export function formatDistanceLabel(distanceM: number | null): string | null {
  if (distanceM == null || !Number.isFinite(distanceM) || distanceM < 0) return null;
  if (distanceM < 1000) {
    const rounded = Math.max(50, Math.round(distanceM / 50) * 50);
    return `${rounded} m`;
  }
  return `${(distanceM / 1000).toFixed(1)} km`;
}

export function formatOpensAtEat(nextOpenAt: string | null): string | null {
  if (!nextOpenAt) return null;
  const d = new Date(nextOpenAt);
  if (Number.isNaN(d.getTime())) return null;
  // Convert to Africa/Dar_es_Salaam (UTC+3) deterministically across all JS runtimes
  const eatMs = d.getTime() + 3 * 60 * 60 * 1000;
  const eat = new Date(eatMs);
  const hh = String(eat.getUTCHours()).padStart(2, '0');
  const mm = String(eat.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function buildFeedFiltersJson(filters?: DiscoveryFeedFilters): Record<string, unknown> {
  if (!filters) return {};
  const payload: Record<string, unknown> = {};
  if (filters.maxPriceTzs != null && filters.maxPriceTzs > 0) {
    payload.max_price_tzs = filters.maxPriceTzs;
  }
  if (filters.maxDistanceM != null && filters.maxDistanceM > 0) {
    payload.max_distance_m = filters.maxDistanceM;
  }
  if (filters.maxEtaMin != null && filters.maxEtaMin > 0) {
    payload.max_eta_min = filters.maxEtaMin;
  }
  if (filters.minRating != null && filters.minRating > 0) {
    payload.min_rating = filters.minRating;
  }
  if (filters.openNow) payload.open_now = true;
  if (filters.verifiedKitchen) payload.verified_kitchen = true;
  if (filters.hasOffer) payload.has_offer = true;
  if (filters.cuisine && filters.cuisine.trim()) payload.cuisine = filters.cuisine.trim();
  if (filters.query && filters.query.trim()) payload.query = filters.query.trim();
  if (filters.ward && filters.ward.trim()) payload.ward = filters.ward.trim();
  return payload;
}

export class DiscoveryFeedRepository {
  public static async getDiscoveryFeed(params: {
    latitude?: number | null;
    longitude?: number | null;
    service?: DiscoveryServiceMode;
    sort?: DiscoveryFeedSort;
    filters?: DiscoveryFeedFilters;
    cursor?: string | null;
    limit?: number;
  }): Promise<DiscoveryFeedPage> {
    if (!isSupabaseConfigured()) {
      return { primary: [], fartherAway: [], all: [], nextCursor: null };
    }

    const { data, error } = await supabase.rpc('get_discovery_feed', {
      p_lat: params.latitude ?? null,
      p_lng: params.longitude ?? null,
      p_service: params.service || 'DELIVERY',
      p_sort: params.sort || 'RECOMMENDED',
      p_filters: buildFeedFiltersJson(params.filters),
      p_cursor: params.cursor ?? null,
      p_limit: params.limit ?? 20,
    });

    if (error) {
      throw new Error(error.message || 'Could not load discovery feed.');
    }

    const rows = Array.isArray(data) ? data.map(mapFeedRow) : [];
    const primary = rows.filter((r) => r.resultGroup === 'PRIMARY');
    const fartherAway = rows.filter((r) => r.resultGroup === 'FARTHER_AWAY');
    const nextCursor = rows.find((r) => r.nextCursor)?.nextCursor ?? null;

    return { primary, fartherAway, all: rows, nextCursor };
  }

  public static async getHomeFeed(params: {
    latitude?: number | null;
    longitude?: number | null;
    service?: DiscoveryServiceMode;
  }): Promise<HomeFeedData> {
    if (!isSupabaseConfigured()) {
      return {
        service: params.service || 'DELIVERY',
        newNearYou: [],
        popularDishes: [],
        orderAgain: [],
        rightNowDishes: [],
        under5000Dishes: [],
        offersNearYou: [],
        restaurants: [],
        fartherAway: [],
        nextCursor: null,
        generatedAt: new Date().toISOString(),
      };
    }

    const { data, error } = await supabase.rpc('get_home_feed', {
      p_lat: params.latitude ?? null,
      p_lng: params.longitude ?? null,
      p_service: params.service || 'DELIVERY',
    });

    if (error || !data) {
      throw new Error(error?.message || 'Could not load home feed.');
    }

    const mapOrderAgain = (row: any): HomeOrderAgainItem => ({
      orderId: String(row.order_id),
      orderNumber: String(row.order_number || ''),
      restaurantId: String(row.restaurant_id),
      restaurantName: String(row.restaurant_name || ''),
      branchId: String(row.branch_id),
      totalTzs: Number(row.total_tzs ?? 0),
      createdAt: String(row.created_at || ''),
      items: Array.isArray(row.items)
        ? row.items.map((it: any) => ({
            menuItemId: String(it.menu_item_id),
            itemName: String(it.item_name || ''),
            quantity: Number(it.quantity ?? 1),
            priceTzs: it.price_tzs != null ? Number(it.price_tzs) : null,
            photoCardUrl: it.photo_card_url ?? null,
            isAvailable: it.is_available != null ? Boolean(it.is_available) : true,
            isSoldOutToday: Boolean(it.is_sold_out_today),
            hasModifiers: Boolean(it.has_modifiers),
          }))
        : [],
    });

    return {
      service: data.service === 'PICKUP' ? 'PICKUP' : 'DELIVERY',
      newNearYou: Array.isArray(data.new_near_you) ? data.new_near_you.map(mapFeedRow) : [],
      popularDishes: Array.isArray(data.popular_dishes) ? data.popular_dishes.map(mapPopularDishRow) : [],
      orderAgain: Array.isArray(data.order_again) ? data.order_again.map(mapOrderAgain) : [],
      rightNowDishes: Array.isArray(data.right_now_dishes) ? data.right_now_dishes.map(mapPopularDishRow) : [],
      under5000Dishes: Array.isArray(data.under_5000_dishes) ? data.under_5000_dishes.map(mapPopularDishRow) : [],
      offersNearYou: Array.isArray(data.offers_near_you) ? data.offers_near_you.map(mapFeedRow) : [],
      restaurants: Array.isArray(data.restaurants) ? data.restaurants.map(mapFeedRow) : [],
      fartherAway: Array.isArray(data.farther_away) ? data.farther_away.map(mapFeedRow) : [],
      nextCursor: data.next_cursor ?? null,
      generatedAt: String(data.generated_at || new Date().toISOString()),
    };
  }

  public static async getActiveOffersForBranches(branchIds: string[]): Promise<ActiveBranchOffer[]> {
    if (!isSupabaseConfigured() || branchIds.length === 0) return [];
    const { data, error } = await supabase.rpc('get_active_offers_for_branches', {
      p_branch_ids: branchIds,
    });
    if (error || !Array.isArray(data)) return [];
    return data.map((row: any) => ({
      branchId: String(row.branch_id),
      promotionId: String(row.promotion_id),
      restaurantId: row.restaurant_id ? String(row.restaurant_id) : null,
      ownerType: row.owner_type === 'PLATFORM' ? 'PLATFORM' : 'RESTAURANT',
      kind: row.kind,
      audience: String(row.audience || 'ALL'),
      minSubtotalTzs: Number(row.min_subtotal_tzs ?? 0),
      discountPercent: row.discount_percent != null ? Number(row.discount_percent) : null,
      discountFixedTzs: row.discount_fixed_tzs != null ? Number(row.discount_fixed_tzs) : null,
      maxDiscountTzs: row.max_discount_tzs != null ? Number(row.max_discount_tzs) : null,
      menuItemId: row.menu_item_id ? String(row.menu_item_id) : null,
      originalPriceTzs: row.original_price_tzs != null ? Number(row.original_price_tzs) : null,
      dealPriceTzs: row.deal_price_tzs != null ? Number(row.deal_price_tzs) : null,
      code: row.code ? String(row.code) : null,
      titleEn: row.title_en ? String(row.title_en) : null,
      titleSw: row.title_sw ? String(row.title_sw) : null,
      labelEn: String(row.label_en || ''),
      labelSw: String(row.label_sw || row.label_en || ''),
    }));
  }

  public static async trackRailEvent(params: {
    stage: 'RAIL_IMPRESSION' | 'RAIL_TAP';
    railName: string;
    restaurantId?: string | null;
    branchId?: string | null;
    menuItemId?: string | null;
  }): Promise<void> {
    if (!isSupabaseConfigured()) return;
    try {
      await supabase.from('discovery_funnel_events').insert({
        stage: params.stage,
        restaurant_id: params.restaurantId ?? null,
        metadata: {
          rail_name: params.railName,
          branch_id: params.branchId ?? null,
          menu_item_id: params.menuItemId ?? null,
        },
      });
    } catch {
      // Non-blocking analytics
    }
  }
}
