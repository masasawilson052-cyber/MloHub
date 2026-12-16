import { supabase } from '../lib/supabase';

export type ZonePauseScope = 'DELIVERY_INTO_AREA' | 'RESTAURANTS_IN_AREA' | 'BOTH';

export interface ServiceCityRow {
  id: string;
  name: string;
  region: string;
  is_active: boolean;
}

export interface ZoneMetricsPeriod {
  orders_count: number;
  missed_orders_count: number;
  avg_delivery_minutes: number | null;
}

export interface ActiveZonePause {
  id: string;
  scope: ZonePauseScope;
  reason: string;
  customer_message_en: string;
  customer_message_sw: string;
  paused_until: string | null;
  created_at: string;
}

export interface ServiceAreaOverviewRow {
  id: string;
  city_id: string;
  city_name: string;
  name: string;
  center_latitude: number | null;
  center_longitude: number | null;
  radius_km: number;
  is_active: boolean;
  active_pause: ActiveZonePause | null;
  open_restaurants_count: number;
  today: ZoneMetricsPeriod;
  last_7d: ZoneMetricsPeriod;
}

export interface BranchDeliveryZoneOverview {
  id: string;
  branch_id: string;
  branch_name: string;
  restaurant_name: string;
  zone_name: string;
  fee_tzs: number;
  minimum_order_tzs: number;
  estimated_delivery_minutes: number;
  supported_wards: string[];
  is_active: boolean;
}

export interface ServiceZonesOverviewPayload {
  cities: ServiceCityRow[];
  areas: ServiceAreaOverviewRow[];
  branch_delivery_zones: BranchDeliveryZoneOverview[];
}

export const AdminZonesRepository = {
  async getOverview(): Promise<ServiceZonesOverviewPayload> {
    const { data, error } = await supabase.rpc('get_admin_service_zones_overview');
    if (error) throw new Error(error.message);
    return (data || { cities: [], areas: [], branch_delivery_zones: [] }) as ServiceZonesOverviewPayload;
  },

  async upsertCity(params: { id?: string | null; name: string; region?: string; isActive?: boolean }): Promise<string> {
    const { data, error } = await supabase.rpc('upsert_service_city_secure', {
      p_id: params.id || null,
      p_name: params.name.trim(),
      p_region: params.region?.trim() || 'Tanzania',
      p_is_active: params.isActive ?? true,
    });
    if (error) throw new Error(error.message);
    return String(data);
  },

  async upsertArea(params: {
    id?: string | null;
    cityId: string;
    name: string;
    centerLatitude: number | null;
    centerLongitude: number | null;
    radiusKm: number;
    isActive?: boolean;
  }): Promise<string> {
    const { data, error } = await supabase.rpc('upsert_service_area_secure', {
      p_id: params.id || null,
      p_city_id: params.cityId,
      p_name: params.name.trim(),
      p_center_latitude: params.centerLatitude,
      p_center_longitude: params.centerLongitude,
      p_radius_km: params.radiusKm,
      p_is_active: params.isActive ?? true,
    });
    if (error) throw new Error(error.message);
    return String(data);
  },

  async pauseZone(params: {
    serviceAreaId: string;
    scope: ZonePauseScope;
    reason: string;
    customerMessageEn: string;
    customerMessageSw: string;
    pausedUntil?: string | null;
  }): Promise<void> {
    const { error } = await supabase.rpc('pause_service_zone_secure', {
      p_service_area_id: params.serviceAreaId,
      p_scope: params.scope,
      p_reason: params.reason.trim(),
      p_customer_message_en: params.customerMessageEn.trim(),
      p_customer_message_sw: params.customerMessageSw.trim(),
      p_paused_until: params.pausedUntil || null,
    });
    if (error) throw new Error(error.message);
  },

  async resumeZone(serviceAreaId: string, note = 'Resumed from Service Zones'): Promise<void> {
    const { error } = await supabase.rpc('resume_service_zone_secure', {
      p_service_area_id: serviceAreaId,
      p_note: note,
    });
    if (error) throw new Error(error.message);
  },
};
