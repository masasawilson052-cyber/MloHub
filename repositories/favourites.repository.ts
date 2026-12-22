import { supabase, isSupabaseConfigured } from '../lib/supabase';

export interface FavouriteDishItem {
  id: string;
  nameEn: string;
  nameSw: string;
  priceTzs: number;
  imageUrl?: string;
  isAvailable: boolean;
  isSoldOutToday: boolean;
  hasModifiers: boolean;
  restaurantId: string;
  restaurantName: string;
  branchId?: string;
  openNow: boolean;
  nextOpenAt?: string;
  isBusy: boolean;
  etaMin?: number;
  etaMax?: number;
}

export interface FavouriteRestaurantItem {
  id: string;
  name: string;
  area?: string;
  rating?: number;
  reviewCount: number;
  openNow: boolean;
  nextOpenAt?: string;
  etaMin?: number;
  etaMax?: number;
  coverPhoto?: string;
}

export interface MyFavouritesResult {
  dishes: FavouriteDishItem[];
  restaurants: FavouriteRestaurantItem[];
}

export function mapMyFavouritesResponse(raw: any): MyFavouritesResult {
  const dishesRaw = Array.isArray(raw?.dishes) ? raw.dishes : [];
  const restRaw = Array.isArray(raw?.restaurants) ? raw.restaurants : [];

  return {
    dishes: dishesRaw.map((d: any) => ({
      id: String(d.id),
      nameEn: String(d.name_en || ''),
      nameSw: String(d.name_sw || d.name_en || ''),
      priceTzs: Number(d.price_tzs || 0),
      imageUrl: d.image_url || undefined,
      isAvailable: Boolean(d.is_available),
      isSoldOutToday: Boolean(d.is_sold_out_today),
      hasModifiers: Boolean(d.has_modifiers),
      restaurantId: String(d.restaurant_id || ''),
      restaurantName: String(d.restaurant_name || ''),
      branchId: d.branch_id || undefined,
      openNow: Boolean(d.open_now),
      nextOpenAt: d.next_open_at || undefined,
      isBusy: Boolean(d.is_busy),
      etaMin: d.eta_min != null ? Number(d.eta_min) : undefined,
      etaMax: d.eta_max != null ? Number(d.eta_max) : undefined,
    })),
    restaurants: restRaw.map((r: any) => ({
      id: String(r.id),
      name: String(r.name || ''),
      area: r.area || undefined,
      rating: r.rating != null ? Number(r.rating) : undefined,
      reviewCount: Number(r.review_count || 0),
      openNow: Boolean(r.open_now),
      nextOpenAt: r.next_open_at || undefined,
      etaMin: r.eta_min != null ? Number(r.eta_min) : undefined,
      etaMax: r.eta_max != null ? Number(r.eta_max) : undefined,
      coverPhoto: r.cover_photo || undefined,
    })),
  };
}

export const FavouritesRepository = {
  async getMyFavourites(lat?: number | null, lng?: number | null): Promise<MyFavouritesResult> {
    if (!isSupabaseConfigured()) return { dishes: [], restaurants: [] };
    const { data, error } = await supabase.rpc('get_my_favourites', {
      p_lat: lat ?? null,
      p_lng: lng ?? null,
    });
    if (error || !data) return { dishes: [], restaurants: [] };
    return mapMyFavouritesResponse(data);
  },

  async toggleDish(menuItemId: string): Promise<boolean> {
    const { data, error } = await supabase.rpc('toggle_favourite_dish', {
      p_menu_item_id: menuItemId,
    });
    if (error) throw new Error(error.message);
    return Boolean((data as any)?.saved);
  },
};
