import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { DiscoveryServiceMode } from '../types/discoveryFeed';
import {
  RestaurantPageCategory,
  RestaurantPageData,
  RestaurantPageDayHours,
  RestaurantPageDish,
  RestaurantPageMostOrderedDish,
  RestaurantPageReview,
} from '../types/restaurantPage';

function mapHours(raw: any): RestaurantPageDayHours | null {
  if (!raw || typeof raw !== 'object') return null;
  return {
    dayOfWeek: Number(raw.day_of_week ?? 0),
    opensAt: raw.opens_at ?? null,
    closesAt: raw.closes_at ?? null,
    isClosed: Boolean(raw.is_closed),
  };
}

function mapDish(raw: any): RestaurantPageDish {
  return {
    id: String(raw.id),
    nameEn: String(raw.name_en || ''),
    nameSw: String(raw.name_sw || raw.name_en || ''),
    descriptionEn: raw.description_en ?? null,
    descriptionSw: raw.description_sw ?? null,
    priceTzs: Number(raw.price_tzs ?? 0),
    photoUrl: raw.photo_url ?? null,
    photoCardUrl: raw.photo_card_url ?? null,
    isAvailable: Boolean(raw.is_available),
    isSoldOutToday: Boolean(raw.is_sold_out_today),
    remainingToday: raw.remaining_today != null ? Number(raw.remaining_today) : null,
    hasModifiers: Boolean(raw.has_modifiers),
  };
}

function mapCategory(raw: any): RestaurantPageCategory {
  return {
    id: String(raw.id),
    nameEn: String(raw.name_en || 'Dishes'),
    nameSw: String(raw.name_sw || raw.name_en || 'Vyakula'),
    displayOrder: Number(raw.display_order ?? 999),
    dishes: Array.isArray(raw.dishes) ? raw.dishes.map(mapDish) : [],
  };
}

function mapReview(raw: any): RestaurantPageReview {
  return {
    id: String(raw.id),
    rating: Number(raw.rating ?? 0),
    comment: raw.comment ?? null,
    authorName: String(raw.author_name || 'MloHub Customer'),
    createdAt: String(raw.created_at || ''),
  };
}

export function mapRestaurantPageResponse(data: any): RestaurantPageData {
  const status =
    data?.status === 'OK'
      ? 'OK'
      : data?.status === 'NOT_AVAILABLE'
        ? 'NOT_AVAILABLE'
        : 'NOT_FOUND';

  const rest = data?.restaurant;
  const br = data?.branch;
  const hrs = data?.hours || {};
  const sf = data?.service_facts || {};
  const rev = data?.reviews || {};

  return {
    status,
    errorCode: data?.error_code ?? null,
    restaurant: rest
      ? {
          id: String(rest.id),
          name: String(rest.name || ''),
          slug: String(rest.slug || rest.id || ''),
          cuisine: String(rest.cuisine || ''),
          description: rest.description ?? null,
          coverImageUrl: rest.cover_image_url ?? null,
          coverCardUrl: rest.cover_card_url ?? null,
          logoUrl: rest.logo_url ?? null,
          isVerified: Boolean(rest.is_verified),
          kitchenVerified: Boolean(rest.kitchen_verified),
          isNew: Boolean(rest.is_new),
          areaLabel: rest.area_label ?? null,
          address: rest.address ?? null,
          latitude: rest.latitude != null ? Number(rest.latitude) : null,
          longitude: rest.longitude != null ? Number(rest.longitude) : null,
        }
      : null,
    branch: br
      ? {
          id: String(br.id),
          name: String(br.name || ''),
          areaLabel: br.area_label ?? null,
          ward: br.ward ?? null,
          district: br.district ?? null,
          address: br.address ?? null,
          latitude: br.latitude != null ? Number(br.latitude) : null,
          longitude: br.longitude != null ? Number(br.longitude) : null,
          operationalMode: String(br.operational_mode || 'OPEN'),
          isPaused: Boolean(br.is_paused),
          pausedUntil: br.paused_until ?? null,
          isBusy: Boolean(br.is_busy),
          busyUntil: br.busy_until ?? null,
          pickupEnabled: Boolean(br.pickup_enabled),
          deliveryEnabled: Boolean(br.delivery_enabled),
          dineInEnabled: Boolean(br.dine_in_enabled),
        }
      : null,
    hours: {
      openNow: Boolean(hrs.open_now),
      nextOpenAt: hrs.next_open_at ?? null,
      isPaused: Boolean(hrs.is_paused),
      isBusy: Boolean(hrs.is_busy),
      today: mapHours(hrs.today),
      week: Array.isArray(hrs.week) ? hrs.week.map(mapHours).filter((h: any): h is RestaurantPageDayHours => Boolean(h)) : [],
    },
    serviceFacts: {
      service: sf.service === 'PICKUP' ? 'PICKUP' : 'DELIVERY',
      canDeliver: Boolean(sf.can_deliver),
      deliveryFeeFromTzs: sf.delivery_fee_from_tzs != null ? Number(sf.delivery_fee_from_tzs) : null,
      minOrderTzs: Number(sf.min_order_tzs ?? 0),
      etaMin: Number(sf.eta_min ?? 15),
      etaMax: Number(sf.eta_max ?? 25),
      distanceM: sf.distance_m != null ? Number(sf.distance_m) : null,
      busyExtraMinutes: Number(sf.busy_extra_minutes ?? 0),
      handoffMinutes: Number(sf.handoff_minutes ?? (sf.service === 'PICKUP' ? 0 : 5)),
      deliveryRadiusM: sf.delivery_radius_m != null ? Number(sf.delivery_radius_m) : null,
      pickupEtaMin: Number(sf.pickup_eta_min ?? sf.eta_min ?? 15),
      pickupEtaMax: Number(sf.pickup_eta_max ?? sf.eta_max ?? 25),
    },
    mostOrdered: Array.isArray(data?.most_ordered)
      ? data.most_ordered.map((raw: any, idx: number): RestaurantPageMostOrderedDish => ({
          ...mapDish(raw),
          rank: Number(raw.rank ?? idx + 1),
        }))
      : [],
    categories: Array.isArray(data?.categories) ? data.categories.map(mapCategory) : [],
    reviews: {
      average: rev.average != null ? Number(rev.average) : null,
      count: Number(rev.count ?? 0),
      recent: Array.isArray(rev.recent) ? rev.recent.map(mapReview) : [],
    },
    reservationsEnabled: Boolean(data?.reservations_enabled),
    customMealsEnabled: Boolean(data?.custom_meals_enabled),
    generatedAt: String(data?.generated_at || new Date().toISOString()),
  };
}

export class RestaurantPageRepository {
  public static async getRestaurantPage(params: {
    restaurantId: string;
    latitude?: number | null;
    longitude?: number | null;
    service?: DiscoveryServiceMode;
    branchId?: string | null;
  }): Promise<RestaurantPageData> {
    if (!isSupabaseConfigured()) {
      return mapRestaurantPageResponse({ status: 'NOT_FOUND', error_code: 'SUPABASE_NOT_CONFIGURED' });
    }

    const { data, error } = await supabase.rpc('get_restaurant_page', {
      p_restaurant_id: params.restaurantId,
      p_lat: params.latitude ?? null,
      p_lng: params.longitude ?? null,
      p_service: params.service || 'DELIVERY',
      p_branch_id: params.branchId ?? null,
    });

    if (error) {
      throw new Error(error.message || 'Could not load restaurant page.');
    }

    return mapRestaurantPageResponse(data);
  }

  public static async getCartSuggestions(
    branchId: string,
    itemIds: string[]
  ): Promise<RestaurantPageDish[]> {
    if (!isSupabaseConfigured() || !branchId) return [];
    const { data, error } = await supabase.rpc('get_cart_suggestions', {
      p_branch_id: branchId,
      p_item_ids: itemIds,
    });
    if (error || !Array.isArray(data)) return [];
    return data.map(mapDish);
  }
}
