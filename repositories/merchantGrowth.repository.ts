import { isSupabaseConfigured, supabase } from '../lib/supabase';

export interface KitchenTrustSummary {
  found: boolean;
  restaurant_id?: string;
  tumetembelea_verified: boolean;
  badge_label: string | null;
  last_visited_at: string | null;
  hygiene_checked_at: string | null;
  photos: {
    id: string;
    photo_url: string;
    caption_en: string | null;
    caption_sw: string | null;
  }[];
}

export interface PrepEtaSummary {
  restaurant_id: string;
  median_prep_minutes: number;
  travel_minutes: number;
  eta_minutes: number;
  sample_count: number;
  on_time_score: number;
}

export interface SponsoredSlotPublic {
  slot_id: string;
  restaurant_id: string;
  restaurant_name: string;
  zone_name: string;
  week_start: string;
  label: string;
}

export interface RestaurantGrowthDashboard {
  restaurant_id: string;
  days: number;
  views: number;
  menu_views: number;
  orders_count: number;
  conversion_pct: number;
  repeat_customers: number;
  prep_score: PrepEtaSummary;
  tips_sw: string[];
}

export const MerchantGrowthRepository = {
  async getPublicKitchenTrust(restaurantId: string): Promise<KitchenTrustSummary> {
    if (!isSupabaseConfigured() || !supabase) {
      return { found: false, tumetembelea_verified: false, badge_label: null, last_visited_at: null, hygiene_checked_at: null, photos: [] };
    }
    const { data, error } = await supabase.rpc('get_public_kitchen_trust', { p_restaurant_id: restaurantId });
    if (error || !data) {
      return { found: false, tumetembelea_verified: false, badge_label: null, last_visited_at: null, hygiene_checked_at: null, photos: [] };
    }
    return data as KitchenTrustSummary;
  },

  async submitKitchenPhoto(restaurantId: string, photoUrl: string, captionEn?: string, captionSw?: string) {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.rpc('submit_kitchen_photo_secure', {
      p_restaurant_id: restaurantId,
      p_photo_url: photoUrl,
      p_caption_en: captionEn ?? null,
      p_caption_sw: captionSw ?? null,
    });
    if (error) throw new Error(error.message);
    return data;
  },

  async getPublicPrepEta(restaurantId: string, travelMinutes = 15): Promise<PrepEtaSummary> {
    if (!isSupabaseConfigured() || !supabase) {
      return { restaurant_id: restaurantId, median_prep_minutes: 20, travel_minutes: travelMinutes, eta_minutes: 20 + travelMinutes, sample_count: 0, on_time_score: 90 };
    }
    const { data, error } = await supabase.rpc('get_public_restaurant_prep_eta', {
      p_restaurant_id: restaurantId,
      p_travel_minutes: travelMinutes,
    });
    if (error || !data) {
      return { restaurant_id: restaurantId, median_prep_minutes: 20, travel_minutes: travelMinutes, eta_minutes: 20 + travelMinutes, sample_count: 0, on_time_score: 90 };
    }
    return data as PrepEtaSummary;
  },

  async getPublicSponsoredSlots(zoneName?: string, limit = 2): Promise<SponsoredSlotPublic[]> {
    if (!isSupabaseConfigured() || !supabase) return [];
    const { data, error } = await supabase.rpc('get_public_sponsored_slots', {
      p_zone_name: zoneName ?? null,
      p_limit: Math.min(2, Math.max(1, limit)),
    });
    if (error || !Array.isArray(data)) return [];
    return data as SponsoredSlotPublic[];
  },

  async purchaseSponsoredSlot(restaurantId: string, zoneName: string, weekStart: string, priceTzs = 25000) {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.rpc('purchase_sponsored_slot_secure', {
      p_restaurant_id: restaurantId,
      p_zone_name: zoneName,
      p_week_start: weekStart,
      p_price_tzs: priceTzs,
    });
    if (error) throw new Error(error.message);
    return data;
  },

  async getGrowthDashboard(restaurantId: string, days = 30): Promise<RestaurantGrowthDashboard> {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.rpc('get_restaurant_growth_dashboard_secure', {
      p_restaurant_id: restaurantId,
      p_days: days,
    });
    if (error) throw new Error(error.message);
    return data as RestaurantGrowthDashboard;
  },
};
