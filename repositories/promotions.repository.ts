import { supabase, isSupabaseConfigured } from '../lib/supabase';

export interface RestaurantPromotionResult {
  orders_count: number;
  sales_tzs: number;
  discount_cost_tzs: number;
  new_customers_count: number;
  cost_per_new_customer_tzs: number | null;
  sales_per_discount_tzs: number | null;
}

export interface RestaurantPromotionRow {
  id: string;
  kind: string;
  audience: string;
  min_subtotal_tzs: number;
  discount_percent: number | null;
  discount_fixed_tzs: number | null;
  max_discount_tzs: number | null;
  menu_item_id: string | null;
  branch_ids: string[] | null;
  restaurant_share_pct: number;
  platform_share_pct: number;
  budget_tzs: number | null;
  spent_tzs: number;
  per_customer_limit: number;
  daypart_start: string | null;
  daypart_end: string | null;
  starts_at: string;
  ends_at: string;
  status: 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'ENDED';
  code: string | null;
  title_en: string | null;
  title_sw: string | null;
  results: RestaurantPromotionResult;
}

export interface AdminPromotionRow {
  id: string;
  owner_type: 'PLATFORM' | 'RESTAURANT';
  restaurant_id: string | null;
  restaurant_name: string | null;
  health_level: string | null;
  kind: string;
  audience: string;
  min_subtotal_tzs: number;
  discount_percent: number | null;
  discount_fixed_tzs: number | null;
  max_discount_tzs: number | null;
  restaurant_share_pct: number;
  platform_share_pct: number;
  budget_tzs: number | null;
  spent_tzs: number;
  per_customer_limit: number;
  starts_at: string;
  ends_at: string;
  status: 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'ENDED';
  code: string | null;
  orders_count: number;
  sales_tzs: number;
  discount_cost_tzs: number;
}

export interface AdminPromoBudgetDashboard {
  daily_cap_tzs: number;
  spent_today_tzs: number;
  spent_month_tzs: number;
  top_offers: Array<{
    promotion_id: string;
    kind: string;
    code: string | null;
    owner_type: string;
    restaurant_id: string | null;
    orders_count: number;
    sales_tzs: number;
    discount_cost_tzs: number;
  }>;
}

export class PromotionsRepository {
  public static async listRestaurantPromotions(restaurantId: string): Promise<RestaurantPromotionRow[]> {
    if (!isSupabaseConfigured()) return [];
    const { data, error } = await supabase.rpc('list_restaurant_promotions_secure', {
      p_restaurant_id: restaurantId,
    });
    if (error) throw new Error(error.message);
    return Array.isArray(data) ? data : [];
  }

  public static async createRestaurantPromotion(params: {
    restaurantId: string;
    kind: 'SPEND_X_SAVE_Y' | 'FREE_DELIVERY' | 'DISH_DEAL' | 'FIRST_ORDER_AT_RESTAURANT';
    startsAt: string;
    endsAt: string;
    branchIds?: string[] | null;
    minSubtotalTzs?: number;
    discountPercent?: number | null;
    discountFixedTzs?: number | null;
    maxDiscountTzs?: number | null;
    menuItemId?: string | null;
    budgetTzs?: number | null;
    perCustomerLimit?: number;
    daypartStart?: string | null;
    daypartEnd?: string | null;
    titleEn?: string | null;
    titleSw?: string | null;
  }): Promise<{ promotion_id: string }> {
    const { data, error } = await supabase.rpc('create_restaurant_promotion_secure', {
      p_restaurant_id: params.restaurantId,
      p_kind: params.kind,
      p_starts_at: params.startsAt,
      p_ends_at: params.endsAt,
      p_branch_ids: params.branchIds && params.branchIds.length > 0 ? params.branchIds : null,
      p_min_subtotal_tzs: params.minSubtotalTzs ?? 0,
      p_discount_percent: params.discountPercent ?? null,
      p_discount_fixed_tzs: params.discountFixedTzs ?? null,
      p_max_discount_tzs: params.maxDiscountTzs ?? null,
      p_menu_item_id: params.menuItemId ?? null,
      p_budget_tzs: params.budgetTzs ?? null,
      p_per_customer_limit: params.perCustomerLimit ?? 1,
      p_daypart_start: params.daypartStart ?? null,
      p_daypart_end: params.daypartEnd ?? null,
      p_status: 'ACTIVE',
      p_title_en: params.titleEn ?? null,
      p_title_sw: params.titleSw ?? null,
    });
    if (error) throw new Error(error.message);
    return data;
  }

  public static async updateRestaurantPromotionStatus(
    promotionId: string,
    status: 'ACTIVE' | 'PAUSED' | 'ENDED',
  ): Promise<void> {
    const { error } = await supabase.rpc('update_restaurant_promotion_status_secure', {
      p_promotion_id: promotionId,
      p_status: status,
    });
    if (error) throw new Error(error.message);
  }

  public static async adminListPromotions(): Promise<AdminPromotionRow[]> {
    if (!isSupabaseConfigured()) return [];
    const { data, error } = await supabase.rpc('admin_list_promotions_secure');
    if (error) throw new Error(error.message);
    return Array.isArray(data) ? data : [];
  }

  public static async adminGetBudgetDashboard(): Promise<AdminPromoBudgetDashboard> {
    const { data, error } = await supabase.rpc('admin_get_promo_budget_dashboard_secure');
    if (error) throw new Error(error.message);
    return data;
  }

  public static async adminPausePromotion(promotionId: string, reason: string): Promise<void> {
    const { error } = await supabase.rpc('admin_pause_promotion_secure', {
      p_promotion_id: promotionId,
      p_reason: reason,
    });
    if (error) throw new Error(error.message);
  }

  public static async adminBoostPromotion(promotionId: string, platformSharePct: number): Promise<void> {
    const { error } = await supabase.rpc('admin_boost_promotion_secure', {
      p_promotion_id: promotionId,
      p_platform_share_pct: platformSharePct,
    });
    if (error) throw new Error(error.message);
  }

  public static async adminCreatePlatformVoucher(params: {
    code: string;
    discountFixedTzs?: number | null;
    discountPercent?: number | null;
    maxDiscountTzs?: number | null;
    minSubtotalTzs?: number;
    budgetTzs?: number | null;
    perCustomerLimit?: number;
    startsAt: string;
    endsAt: string;
  }): Promise<{ promotion_id: string }> {
    const { data, error } = await supabase.rpc('create_promotion_secure', {
      p_owner_type: 'PLATFORM',
      p_kind: 'PLATFORM_VOUCHER',
      p_starts_at: params.startsAt,
      p_ends_at: params.endsAt,
      p_min_subtotal_tzs: params.minSubtotalTzs ?? 0,
      p_discount_percent: params.discountPercent ?? null,
      p_discount_fixed_tzs: params.discountFixedTzs ?? null,
      p_max_discount_tzs: params.maxDiscountTzs ?? null,
      p_restaurant_share_pct: 0,
      p_platform_share_pct: 100,
      p_budget_tzs: params.budgetTzs ?? null,
      p_per_customer_limit: params.perCustomerLimit ?? 1,
      p_status: 'ACTIVE',
      p_code: params.code.trim().toUpperCase(),
    });
    if (error) throw new Error(error.message);
    return data;
  }
}
