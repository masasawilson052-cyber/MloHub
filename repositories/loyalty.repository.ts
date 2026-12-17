import { supabase } from '../lib/supabase';

export interface StampProgramSummary {
  configured: boolean;
  target_stamps: number | null;
  discount_percent: number | null;
  is_active: boolean;
  active_card_holders: number;
  rewards_ready_count: number;
  rewards_redeemed_count: number;
}

export interface CustomerStampCardState {
  restaurant_id: string;
  target_stamps: number;
  discount_percent: number;
  stamps_count: number;
  reward_available: boolean;
}

export interface OfferPerformanceRow {
  promotion_id: string;
  title_en: string | null;
  kind: string;
  owner_type: string;
  week_start: string;
  orders_count: number;
  new_customers_count: number;
  returning_customers_count: number;
  restaurant_funded_tzs: number;
  platform_funded_tzs: number;
  sales_tzs: number;
  sales_per_discount_tzs: number;
  orders_without_offer_same_restaurants: number;
}

export interface OfferPerformanceReport {
  rows: OfferPerformanceRow[];
  platform_spend_today_tzs: number;
  promotion_daily_cap_tzs: number;
  platform_promotions_paused: boolean;
  platform_promotions_paused_reason: string | null;
}

export const LoyaltyRepository = {
  async upsertStampProgram(
    restaurantId: string,
    targetStamps: number,
    discountPercent: number,
    isActive: boolean
  ): Promise<void> {
    if (!supabase) throw new Error('Supabase not configured');
    const { error } = await supabase.rpc('upsert_restaurant_stamp_program_secure', {
      p_restaurant_id: restaurantId,
      p_target_stamps: targetStamps,
      p_discount_percent: discountPercent,
      p_is_active: isActive,
    });
    if (error) throw new Error(error.message);
  },

  async getRestaurantStampSummary(restaurantId: string): Promise<StampProgramSummary> {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.rpc('get_restaurant_stamp_program_summary_secure', {
      p_restaurant_id: restaurantId,
    });
    if (error) throw new Error(error.message);
    return data as StampProgramSummary;
  },

  async getMyStampCard(restaurantId: string): Promise<CustomerStampCardState | null> {
    if (!supabase) return null;
    const { data, error } = await supabase.rpc('get_my_stamp_card_for_restaurant_secure', {
      p_restaurant_id: restaurantId,
    });
    if (error) return null;
    return (data as CustomerStampCardState | null) ?? null;
  },

  async adminGetOfferPerformanceReport(weeks = 4): Promise<OfferPerformanceReport> {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.rpc('admin_get_offer_performance_report_secure', {
      p_weeks: weeks,
    });
    if (error) throw new Error(error.message);
    return data as OfferPerformanceReport;
  },
};
