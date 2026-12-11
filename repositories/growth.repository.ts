import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  NewRestaurantNearYou,
  RestaurantGrowthPlan,
  AdminNewRestaurantCohortRow,
} from '../types/domain';

export interface PublicNewBadgeInfo {
  restaurantId: string;
  isNew: boolean;
  daysSinceLaunch: number | null;
  boostEligible: boolean;
}

export class GrowthRepository {
  /**
   * Server-authoritative 'New on MloHub' badge lookup computed from launched_at.
   */
  public static async getPublicNewBadges(
    restaurantIds?: string[]
  ): Promise<Record<string, PublicNewBadgeInfo>> {
    if (!isSupabaseConfigured()) return {};
    try {
      const { data, error } = await supabase.rpc('get_public_new_restaurant_badges', {
        p_restaurant_ids: restaurantIds && restaurantIds.length > 0 ? restaurantIds : null,
      });
      if (error || !Array.isArray(data)) return {};
      const map: Record<string, PublicNewBadgeInfo> = {};
      for (const row of data) {
        map[row.restaurant_id] = {
          restaurantId: row.restaurant_id,
          isNew: row.is_new === true,
          daysSinceLaunch: row.days_since_launch == null ? null : Number(row.days_since_launch),
          boostEligible: row.boost_eligible === true,
        };
      }
      return map;
    } catch {
      return {};
    }
  }

  /**
   * 'New near you' home row: published new restaurants (<= 30 days) that are
   * open now and NOT paused, ordered by distance from customer.
   */
  public static async getNewRestaurantsNearYou(params?: {
    latitude?: number;
    longitude?: number;
    limit?: number;
  }): Promise<NewRestaurantNearYou[]> {
    if (!isSupabaseConfigured()) return [];
    try {
      const { data, error } = await supabase.rpc('get_new_restaurants_near_you', {
        p_lat: params?.latitude ?? null,
        p_lng: params?.longitude ?? null,
        p_limit: params?.limit ?? 12,
      });
      if (error || !Array.isArray(data)) return [];
      return data.map((r: any) => ({
        restaurantId: r.restaurant_id,
        restaurantName: r.restaurant_name,
        slug: r.slug,
        cuisine: r.cuisine || '',
        neighborhood: r.neighborhood || '',
        logoUrl: r.logo_url || undefined,
        coverImageUrl: r.cover_image_url || undefined,
        coverCardUrl: r.cover_card_url || undefined,
        rating: Number(r.rating || 0),
        reviewsCount: Number(r.reviews_count || 0),
        minPriceTzs: Number(r.min_price_tzs || 0),
        estimatedPrepTimeMinutes: Number(r.estimated_prep_time_minutes || 25),
        branchId: r.branch_id,
        distanceKm: r.distance_km == null ? null : Number(r.distance_km),
        launchedAt: r.launched_at,
        daysSinceLaunch: Number(r.days_since_launch || 0),
        isNew: r.is_new === true,
      }));
    } catch {
      return [];
    }
  }

  /**
   * Restaurant portal '30 days to success' tasks & first-order status from server.
   */
  public static async getRestaurantGrowthTasks(
    restaurantId: string
  ): Promise<RestaurantGrowthPlan | null> {
    if (!isSupabaseConfigured() || !restaurantId) return null;
    try {
      const { data, error } = await supabase.rpc('get_restaurant_growth_tasks', {
        p_restaurant_id: restaurantId,
      });
      if (error || !data) return null;
      return {
        restaurantId: data.restaurant_id ?? restaurantId,
        slug: data.slug ?? restaurantId,
        launchedAt: data.launched_at ?? null,
        isNew: data.is_new === true,
        freeDays: Number(data.free_days ?? 30),
        daysSinceLaunch: Number(data.days_since_launch ?? 0),
        daysRemaining: Number(data.days_remaining ?? 0),
        boostEligible: data.boost_eligible === true,
        boostRemovalReason: data.boost_removal_reason ?? null,
        completedCount: Number(data.completed_count ?? 0),
        totalTasks: Number(data.total_tasks ?? 7),
        paidOrdersCount: Number(data.paid_orders_count ?? 0),
        reviewsCount: Number(data.reviews_count ?? 0),
        averageRating: Number(data.average_rating ?? 0),
        missedOrders7d: Number(data.missed_orders_7d ?? 0),
        firstPaidOrder: data.first_paid_order
          ? {
              id: data.first_paid_order.id,
              orderNumber: data.first_paid_order.order_number || data.first_paid_order.id,
              status: data.first_paid_order.status,
              acceptedAt: data.first_paid_order.accepted_at ?? null,
              readyAt: data.first_paid_order.ready_at ?? null,
              createdAt: data.first_paid_order.created_at,
            }
          : null,
        tasks: Array.isArray(data.tasks)
          ? data.tasks.map((t: any) => ({
              key: t.key,
              completed: t.completed === true,
              current: Number(t.current ?? 0),
              target: Number(t.target ?? 0),
              unit: t.unit || '',
              titleEn: t.title_en || '',
              titleSw: t.title_sw || '',
              whyEn: t.why_en || '',
              whySw: t.why_sw || '',
            }))
          : [],
      };
    } catch {
      return null;
    }
  }

  /**
   * Marks the 'Share your MloHub shop link on WhatsApp' growth task completed.
   */
  public static async markShopLinkShared(restaurantId: string): Promise<void> {
    if (!isSupabaseConfigured() || !restaurantId) return;
    const { error } = await supabase.rpc('mark_restaurant_shop_link_shared_secure', {
      p_restaurant_id: restaurantId,
    });
    if (error) {
      throw new Error(error.message || 'Failed to record shop link share.');
    }
  }

  /**
   * Admin cohort table: new restaurants launched within maxDays (default 35).
   */
  public static async getAdminNewRestaurantsCohort(
    maxDays: number = 35
  ): Promise<AdminNewRestaurantCohortRow[]> {
    if (!isSupabaseConfigured()) return [];
    const { data, error } = await supabase.rpc('get_admin_new_restaurants_cohort', {
      p_max_days: maxDays,
    });
    if (error) {
      throw new Error(error.message || 'Failed to load new restaurants cohort.');
    }
    return (data || []).map((row: any) => ({
      restaurantId: row.restaurant_id,
      restaurantName: row.restaurant_name,
      ownerName: row.owner_name || '',
      ownerPhone: row.owner_phone || '',
      neighborhood: row.neighborhood || '',
      launchedAt: row.launched_at,
      daysSinceLaunch: Number(row.days_since_launch ?? 0),
      isNew: row.is_new === true,
      boostEligible: row.boost_eligible === true,
      ordersCount: Number(row.orders_count ?? 0),
      rating: Number(row.rating ?? 0),
      reviewsCount: Number(row.reviews_count ?? 0),
      missedOrdersCount: Number(row.missed_orders_count ?? 0),
      tasksDone: Number(row.tasks_done ?? 0),
      tasksTotal: Number(row.tasks_total ?? 7),
      needsOutreach: row.needs_outreach === true,
    }));
  }
}
