import { isSupabaseConfigured, supabase } from '../lib/supabase';

export interface PublicStatusSummary {
  overall_status: 'OPERATIONAL' | 'DEGRADED' | 'MAINTENANCE';
  maintenance_mode: boolean;
  active_incidents: {
    id: string;
    component: string;
    scope: string | null;
    summary: string;
    started_at: string;
  }[];
  services: {
    service: string;
    status: string;
    last_seen_at: string;
  }[];
  generated_at: string;
}

export interface AdminLaunchMetrics {
  days: number;
  total_orders: number;
  orders_per_day_by_zone: { day_eat: string; zone_name: string; orders_count: number }[];
  new_customers: number;
  repeat_customers: number;
  acceptance_rate_pct: number;
  on_time_rate_pct: number;
  cancellations_by_reason: { reason_code: string; count: number }[];
  refund_rate_pct: number;
  contribution_per_order_tzs: number;
}

export const LaunchOpsRepository = {
  async getPublicStatus(): Promise<PublicStatusSummary> {
    if (!isSupabaseConfigured() || !supabase) {
      return {
        overall_status: 'OPERATIONAL',
        maintenance_mode: false,
        active_incidents: [],
        services: [],
        generated_at: new Date().toISOString(),
      };
    }
    const { data, error } = await supabase.rpc('get_public_status_summary');
    if (error || !data) {
      return {
        overall_status: 'OPERATIONAL',
        maintenance_mode: false,
        active_incidents: [],
        services: [],
        generated_at: new Date().toISOString(),
      };
    }
    return data as PublicStatusSummary;
  },

  async recordZoneInterest(params: {
    areaName: string;
    contactPhone?: string;
    contactEmail?: string;
    lat?: number;
    lng?: number;
  }) {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.rpc('record_zone_interest_secure', {
      p_area_name: params.areaName,
      p_contact_phone: params.contactPhone ?? null,
      p_contact_email: params.contactEmail ?? null,
      p_lat: params.lat ?? null,
      p_lng: params.lng ?? null,
    });
    if (error) throw new Error(error.message);
    return data;
  },

  async adminSetLaunchZone(zoneName: string, isOpen: boolean, city = 'Dar es Salaam') {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.rpc('admin_set_launch_zone_secure', {
      p_zone_name: zoneName,
      p_is_open: isOpen,
      p_city: city,
    });
    if (error) throw new Error(error.message);
    return data;
  },

  async getAdminLaunchMetrics(days = 7): Promise<AdminLaunchMetrics> {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.rpc('get_admin_launch_metrics_secure', {
      p_days: days,
    });
    if (error) throw new Error(error.message);
    return data as AdminLaunchMetrics;
  },
};
