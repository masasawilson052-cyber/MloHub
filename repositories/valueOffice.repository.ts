import { isSupabaseConfigured, supabase } from '../lib/supabase';

export interface ValueMealLaneItem {
  menu_item_id: string;
  name_en: string;
  name_sw: string;
  set_description_en: string | null;
  set_description_sw: string | null;
  price_tzs: number;
  photo_url: string | null;
  restaurant_id: string;
  restaurant_name: string;
  branch_id: string;
  area_label: string | null;
  cuisine: string | null;
  distance_m: number | null;
  on_time_score: number;
  restaurant_rating: number;
  is_value_meal: boolean;
}

export interface OfficeSiteRow {
  id: string;
  name: string;
  area_label: string | null;
  address: string;
  latitude: number;
  longitude: number;
  delivery_window_label: string;
}

export interface OfficeGroupSummary {
  group_order_id: string;
  site_name: string;
  site_address: string;
  delivery_window_label: string;
  restaurant_id: string;
  restaurant_name: string;
  branch_id: string;
  title: string | null;
  cutoff_at: string;
  delivery_at: string;
  status: string;
  member_count: number;
  total_delivery_fee_tzs: number;
  per_member_delivery_fee_tzs: number;
  my_orders: {
    order_id: string;
    order_number: string;
    status: string;
    subtotal_tzs: number;
    delivery_fee_tzs: number;
    total_tzs: number;
    created_at: string;
  }[];
}

export interface CompanyStatement {
  company_id: string;
  name: string;
  tin: string;
  billing_email: string;
  status: string;
  monthly_limit_tzs: number;
  period_month: string;
  invoice_number: string;
  total_orders: number;
  total_spent_tzs: number;
  remaining_limit_tzs: number;
  orders: {
    order_id: string;
    order_number: string;
    user_id: string;
    total_tzs: number;
    status: string;
    created_at: string;
  }[];
}

export const ValueOfficeRepository = {
  async getValueMealsLane(
    lat?: number | null,
    lng?: number | null,
    service: 'DELIVERY' | 'PICKUP' = 'DELIVERY',
    limit = 12
  ): Promise<{ max_price_tzs: number; items: ValueMealLaneItem[] }> {
    if (!isSupabaseConfigured() || !supabase) {
      return { max_price_tzs: 6000, items: [] };
    }
    const { data, error } = await supabase.rpc('get_value_meals_lane', {
      p_lat: lat ?? null,
      p_lng: lng ?? null,
      p_service: service,
      p_limit: limit,
    });
    if (error || !data) return { max_price_tzs: 6000, items: [] };
    return {
      max_price_tzs: Number(data.max_price_tzs || 6000),
      items: Array.isArray(data.items) ? data.items : [],
    };
  },

  async setMenuItemValueMeal(
    menuItemId: string,
    isValueMeal: boolean,
    setDescriptionEn?: string | null,
    setDescriptionSw?: string | null
  ) {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.rpc('set_menu_item_value_meal_secure', {
      p_menu_item_id: menuItemId,
      p_is_value_meal: isValueMeal,
      p_set_description_en: setDescriptionEn ?? null,
      p_set_description_sw: setDescriptionSw ?? null,
    });
    if (error) throw new Error(error.message);
    return data;
  },

  async listOfficeSites(): Promise<OfficeSiteRow[]> {
    if (!isSupabaseConfigured() || !supabase) return [];
    const { data, error } = await supabase
      .from('office_sites')
      .select('id, name, area_label, address, latitude, longitude, delivery_window_label')
      .eq('is_active', true)
      .order('name', { ascending: true });
    if (error || !data) return [];
    return data as OfficeSiteRow[];
  },

  async createOfficeGroupOrder(params: {
    officeSiteId: string;
    branchId: string;
    cutoffAt: string;
    deliveryAt: string;
    totalDeliveryFeeTzs: number;
    title?: string;
  }) {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.rpc('create_office_group_order_secure', {
      p_office_site_id: params.officeSiteId,
      p_branch_id: params.branchId,
      p_cutoff_at: params.cutoffAt,
      p_delivery_at: params.deliveryAt,
      p_total_delivery_fee_tzs: params.totalDeliveryFeeTzs,
      p_title: params.title ?? null,
    });
    if (error) throw new Error(error.message);
    return data;
  },

  async getOfficeGroupSummary(groupOrderId: string): Promise<OfficeGroupSummary> {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.rpc('get_office_group_summary_secure', {
      p_group_order_id: groupOrderId,
    });
    if (error) throw new Error(error.message);
    return data as OfficeGroupSummary;
  },

  async getRestaurantOfficeGroupTickets(restaurantId: string) {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.rpc('get_restaurant_office_group_tickets_secure', {
      p_restaurant_id: restaurantId,
    });
    if (error) throw new Error(error.message);
    return Array.isArray(data) ? data : [];
  },

  async createCompanyAccount(params: {
    name: string;
    tin: string;
    billingEmail: string;
    monthlyLimitTzs: number;
  }) {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.rpc('create_company_account_secure', {
      p_name: params.name,
      p_tin: params.tin,
      p_billing_email: params.billingEmail,
      p_monthly_limit_tzs: params.monthlyLimitTzs,
    });
    if (error) throw new Error(error.message);
    return data;
  },

  async adminApproveCompany(companyId: string, approved = true, monthlyLimitTzs?: number) {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.rpc('admin_approve_company_secure', {
      p_company_id: companyId,
      p_approved: approved,
      p_monthly_limit_tzs: monthlyLimitTzs ?? null,
    });
    if (error) throw new Error(error.message);
    return data;
  },

  async getCompanyStatement(companyId: string, periodMonth?: string): Promise<CompanyStatement> {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.rpc('get_company_statement_secure', {
      p_company_id: companyId,
      p_period_month: periodMonth ?? null,
    });
    if (error) throw new Error(error.message);
    return data as CompanyStatement;
  },
};
