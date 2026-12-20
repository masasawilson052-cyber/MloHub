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
  restaurant_rating: number | null;
  is_value_meal: boolean;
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
    const { data, error } = await supabase.rpc('get_public_value_meals_lane', {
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
};
