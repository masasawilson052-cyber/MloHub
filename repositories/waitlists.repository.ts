import { supabase, isSupabaseConfigured } from '../lib/supabase';

export interface LaunchZoneItem {
  id: string;
  zoneName: string;
  city: string;
  isOpen: boolean;
}

export interface ZoneWaitlistEntry {
  id: string;
  zoneId: string | null;
  areaName: string;
  createdAt: string;
}

export interface RestaurantOpenAlertEntry {
  id: string;
  branchId: string;
  restaurantName: string;
  expiresAt: string;
}

export const WaitlistsRepository = {
  async listLaunchZones(): Promise<LaunchZoneItem[]> {
    if (!isSupabaseConfigured()) return [];
    const { data, error } = await supabase
      .from('launch_zones')
      .select('id, zone_name, city, is_open')
      .order('zone_name', { ascending: true });
    if (error || !Array.isArray(data)) return [];
    return data.map((z: any) => ({
      id: String(z.id),
      zoneName: String(z.zone_name || ''),
      city: String(z.city || 'Dar es Salaam'),
      isOpen: Boolean(z.is_open),
    }));
  },

  async listMyZoneWaitlists(): Promise<ZoneWaitlistEntry[]> {
    if (!isSupabaseConfigured()) return [];
    const { data, error } = await supabase
      .from('zone_interest_requests')
      .select('id, zone_id, area_name, created_at')
      .is('notified_at', null)
      .order('created_at', { ascending: false });
    if (error || !Array.isArray(data)) return [];
    return data.map((r: any) => ({
      id: String(r.id),
      zoneId: r.zone_id ? String(r.zone_id) : null,
      areaName: String(r.area_name || ''),
      createdAt: String(r.created_at || ''),
    }));
  },

  async joinZoneWaitlist(params: {
    areaName: string;
    latitude?: number | null;
    longitude?: number | null;
  }): Promise<{ needsSignIn: boolean; zoneId: string | null; areaName: string }> {
    const { data, error } = await supabase.rpc('record_zone_interest_secure', {
      p_area_name: params.areaName,
      p_contact_phone: null,
      p_contact_email: null,
      p_lat: params.latitude ?? null,
      p_lng: params.longitude ?? null,
    });
    if (error) throw new Error(error.message);
    return {
      needsSignIn: Boolean((data as any)?.needs_sign_in),
      zoneId: (data as any)?.zone_id ? String((data as any).zone_id) : null,
      areaName: String((data as any)?.area_name || params.areaName),
    };
  },

  async cancelZoneWaitlist(zoneId: string): Promise<boolean> {
    const { data, error } = await supabase.rpc('cancel_my_zone_interest', {
      p_zone_id: zoneId,
    });
    if (error) throw new Error(error.message);
    return Boolean(data);
  },

  async listMyRestaurantOpenAlerts(): Promise<RestaurantOpenAlertEntry[]> {
    if (!isSupabaseConfigured()) return [];
    const { data, error } = await supabase
      .from('restaurant_open_alerts')
      .select('id, branch_id, expires_at, restaurant_branches(restaurants(name))')
      .is('notified_at', null)
      .order('created_at', { ascending: false });
    if (error || !Array.isArray(data)) return [];
    return data.map((a: any) => ({
      id: String(a.id),
      branchId: String(a.branch_id),
      restaurantName: String(a.restaurant_branches?.restaurants?.name || 'Restaurant'),
      expiresAt: String(a.expires_at || ''),
    }));
  },

  async createRestaurantOpenAlert(branchId: string): Promise<string> {
    const { data, error } = await supabase.rpc('create_restaurant_open_alert', {
      p_branch_id: branchId,
    });
    if (error) throw new Error(error.message);
    return String((data as any)?.id || '');
  },

  async cancelRestaurantOpenAlert(branchId: string): Promise<boolean> {
    const { data, error } = await supabase.rpc('cancel_restaurant_open_alert', {
      p_branch_id: branchId,
    });
    if (error) throw new Error(error.message);
    return Boolean(data);
  },
};
