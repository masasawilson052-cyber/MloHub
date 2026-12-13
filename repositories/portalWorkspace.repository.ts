import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  Order,
  PortalRatingSummary,
  PortalVerificationSummary,
  RestaurantBranch,
  RestaurantDailyPerformance,
  ServerRestaurantAnalytics,
} from '../types/domain';
import {
  mapPortalOrderJson,
  mapBranchRow,
  mapDaySummaryJson,
  mapServerAnalyticsJson,
} from './portalWorkspaceMappers';

export { mapPortalOrderJson };

export interface PortalWorkspaceCounts {
  pendingOrders: number;
  kitchenOrders: number;
  activeOrders: number;
  menuItems: number;
  pendingReservations: number;
  openCustomMeals: number;
  reviewsCount: number;
  staffCount: number;
  openDisputesCount: number;
  onlineDevicesCount: number;
}

export interface PortalBranchSummary extends RestaurantBranch {
  kitchenOnline?: boolean;
  portalHeartbeatAt?: string;
  isPrimary?: boolean;
  usualPrepMinutes?: number;
  autoAcceptEnabled?: boolean;
  autoAcceptMaxTzs?: number;
  autoAcceptMaxItems?: number;
  kitchenStaffCanAccept?: boolean;
}

export interface PortalWorkspacePayload {
  restaurant: {
    id: string;
    name: string;
    slug?: string;
    cuisineType?: string;
    businessType?: string | null;
    portalSimpleMode: boolean;
    portalSimpleModeOverride?: boolean | null;
    simpleModeDefaultReason?: string | null;
    isOpen: boolean;
    isPublished: boolean;
    isVerified: boolean;
    launchStatus?: string;
    verificationStatus?: string;
    rating?: number | null;
    reviewsCount: number;
    neighborhood?: string;
    coverImageUrl?: string;
    logoUrl?: string;
    launchedAt?: string;
  };
  branches: PortalBranchSummary[];
  counts: PortalWorkspaceCounts;
  activeOrders: Order[];
  todaySummary: RestaurantDailyPerformance | null;
  ratingSummary: PortalRatingSummary | null;
  verificationSummary: PortalVerificationSummary | null;
  lastUpdatedAt: string;
  serverNow: string;
}

export interface PortalOrderHistoryPage {
  items: Order[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface PortalHeartbeatResult {
  success: boolean;
  branchId: string;
  lastSeenAt: string;
  kitchenOnline: boolean;
  onlineDevicesCount: number;
}

export function mergeOrdersByUpdatedAt(existing: Order[], incoming: Order[]): Order[] {
  if (!incoming || incoming.length === 0) return existing;
  const byId = new Map<string, Order>();
  for (const o of existing) byId.set(o.id, o);
  let changed = false;
  for (const inc of incoming) {
    const prev = byId.get(inc.id);
    if (prev) {
      const prevMs = Date.parse(prev.updatedAt || prev.createdAt || '') || 0;
      const incMs = Date.parse(inc.updatedAt || inc.createdAt || '') || 0;
      if (incMs < prevMs) continue;
    }
    byId.set(inc.id, inc);
    changed = true;
  }
  if (!changed) return existing;
  return Array.from(byId.values()).sort(
    (a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
  );
}

export class PortalWorkspaceRepository {
  public static async getWorkspace(
    restaurantId: string,
    branchId?: string | null
  ): Promise<PortalWorkspacePayload> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { data, error } = await supabase.rpc('get_portal_workspace', {
      p_restaurant_id: restaurantId,
      p_branch_id: branchId || null,
    });
    if (error) throw new Error(error.message || 'Failed to load portal workspace');
    const r = data?.restaurant || {};
    const c = data?.counts || {};
    return {
      restaurant: {
        id: String(r.id || restaurantId),
        name: String(r.name || ''),
        slug: r.slug ?? undefined,
        cuisineType: r.cuisine_type ?? undefined,
        businessType: r.business_type ?? null,
        portalSimpleMode: Boolean(r.portal_simple_mode),
        portalSimpleModeOverride: r.portal_simple_mode_override ?? null,
        simpleModeDefaultReason: r.simple_mode_default_reason ?? null,
        isOpen: Boolean(r.is_open),
        isPublished: Boolean(r.is_published),
        isVerified: Boolean(r.is_verified),
        launchStatus: r.launch_status ?? undefined,
        verificationStatus: r.verification_status ?? undefined,
        rating: r.rating != null ? Number(r.rating) : null,
        reviewsCount: Number(r.reviews_count ?? 0),
        neighborhood: r.neighborhood ?? undefined,
        coverImageUrl: r.cover_image_url ?? undefined,
        logoUrl: r.logo_url ?? undefined,
        launchedAt: r.launched_at ?? undefined,
      },
      branches: Array.isArray(data?.branches) ? data.branches.map(mapBranchRow) : [],
      counts: {
        pendingOrders: Number(c.pending_orders ?? 0),
        kitchenOrders: Number(c.kitchen_orders ?? 0),
        activeOrders: Number(c.active_orders ?? 0),
        menuItems: Number(c.menu_items ?? 0),
        pendingReservations: Number(c.pending_reservations ?? 0),
        openCustomMeals: Number(c.open_custom_meals ?? 0),
        reviewsCount: Number(c.reviews_count ?? 0),
        staffCount: Number(c.staff_count ?? 0),
        openDisputesCount: Number(c.open_disputes_count ?? 0),
        onlineDevicesCount: Number(c.online_devices_count ?? 0),
      },
      activeOrders: Array.isArray(data?.active_orders) ? data.active_orders.map(mapPortalOrderJson) : [],
      todaySummary: data?.today_summary ? mapDaySummaryJson(data.today_summary, restaurantId) : null,
      ratingSummary: data?.rating_summary
        ? {
            average: data.rating_summary.average != null ? Number(data.rating_summary.average) : null,
            rawAverage: data.rating_summary.raw_average != null ? Number(data.rating_summary.raw_average) : null,
            count: Number(data.rating_summary.count ?? 0),
            isNew: Boolean(data.rating_summary.is_new ?? Number(data.rating_summary.count ?? 0) < 3),
            starCounts: {
              '1': Number(data.rating_summary.star_counts?.['1'] ?? 0),
              '2': Number(data.rating_summary.star_counts?.['2'] ?? 0),
              '3': Number(data.rating_summary.star_counts?.['3'] ?? 0),
              '4': Number(data.rating_summary.star_counts?.['4'] ?? 0),
              '5': Number(data.rating_summary.star_counts?.['5'] ?? 0),
            },
            aspects: Array.isArray(data.rating_summary.aspects)
              ? data.rating_summary.aspects.map((a: any) => ({
                  aspectType: String(a.aspect_type || ''),
                  average: Number(a.average ?? 0),
                  count: Number(a.count ?? 0),
                }))
              : [],
          }
        : null,
      verificationSummary: data?.verification_summary
        ? {
            documentsApproved: Boolean(data.verification_summary.documents_approved),
            photosApproved: Boolean(data.verification_summary.photos_approved),
            isVerified: Boolean(data.verification_summary.is_verified),
            kitchenVideoStatus: (data.verification_summary.kitchen_video_status || 'NONE') as any,
          }
        : null,
      lastUpdatedAt: String(data?.last_updated_at || new Date().toISOString()),
      serverNow: String(data?.server_now || new Date().toISOString()),
    };
  }

  public static async getOrder(orderId: string): Promise<Order | null> {
    if (!isSupabaseConfigured()) return null;
    const { data, error } = await supabase.rpc('get_portal_order', { p_order_id: orderId });
    if (error || !data) return null;
    return mapPortalOrderJson(data);
  }

  public static async getOrdersSince(
    restaurantId: string,
    sinceIso: string | null,
    branchId?: string | null
  ): Promise<{ orders: Order[]; lastUpdatedAt: string }> {
    if (!isSupabaseConfigured()) return { orders: [], lastUpdatedAt: new Date().toISOString() };
    const { data, error } = await supabase.rpc('get_portal_orders_since', {
      p_restaurant_id: restaurantId,
      p_since: sinceIso,
      p_branch_id: branchId || null,
    });
    if (error) throw new Error(error.message || 'Failed to sync active orders');
    return {
      orders: Array.isArray(data?.orders) ? data.orders.map(mapPortalOrderJson) : [],
      lastUpdatedAt: String(data?.last_updated_at || sinceIso || new Date().toISOString()),
    };
  }

  public static async getOrderHistory(params: {
    restaurantId: string;
    branchId?: string | null;
    page?: number;
    pageSize?: number;
    dateFrom?: string | null;
    dateTo?: string | null;
    search?: string | null;
  }): Promise<PortalOrderHistoryPage> {
    if (!isSupabaseConfigured()) return { items: [], total: 0, page: 1, pageSize: 30, hasMore: false };
    const { data, error } = await supabase.rpc('get_portal_order_history', {
      p_restaurant_id: params.restaurantId,
      p_branch_id: params.branchId || null,
      p_page: params.page ?? 1,
      p_page_size: params.pageSize ?? 30,
      p_date_from: params.dateFrom || null,
      p_date_to: params.dateTo || null,
      p_search: params.search?.trim() || null,
    });
    if (error) throw new Error(error.message || 'Failed to load order history');
    return {
      items: Array.isArray(data?.items) ? data.items.map(mapPortalOrderJson) : [],
      total: Number(data?.total ?? 0),
      page: Number(data?.page ?? params.page ?? 1),
      pageSize: Number(data?.page_size ?? params.pageSize ?? 30),
      hasMore: Boolean(data?.has_more),
    };
  }

  public static async sendHeartbeat(
    branchId: string,
    deviceLabel: string,
    appVersion?: string
  ): Promise<PortalHeartbeatResult> {
    if (!isSupabaseConfigured()) {
      return { success: true, branchId, lastSeenAt: new Date().toISOString(), kitchenOnline: true, onlineDevicesCount: 1 };
    }
    const { data, error } = await supabase.rpc('portal_heartbeat', {
      p_branch_id: branchId,
      p_device_label: deviceLabel,
      p_app_version: appVersion || null,
    });
    if (error) throw new Error(error.message || 'Heartbeat failed');
    return {
      success: Boolean(data?.success),
      branchId: String(data?.branch_id || branchId),
      lastSeenAt: String(data?.last_seen_at || new Date().toISOString()),
      kitchenOnline: Boolean(data?.kitchen_online),
      onlineDevicesCount: Number(data?.online_devices_count ?? 1),
    };
  }

  public static async updateOrderSettings(
    branchId: string,
    updates: {
      usualPrepMinutes?: number;
      autoAcceptEnabled?: boolean;
      autoAcceptMaxTzs?: number;
      autoAcceptMaxItems?: number;
      kitchenStaffCanAccept?: boolean;
    }
  ): Promise<any> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { data, error } = await supabase.rpc('update_branch_order_settings_secure', {
      p_branch_id: branchId,
      p_usual_prep_minutes: updates.usualPrepMinutes ?? null,
      p_auto_accept_enabled: updates.autoAcceptEnabled ?? null,
      p_auto_accept_max_tzs: updates.autoAcceptMaxTzs ?? null,
      p_auto_accept_max_items: updates.autoAcceptMaxItems ?? null,
      p_kitchen_staff_can_accept: updates.kitchenStaffCanAccept ?? null,
    });
    if (error) throw new Error(error.message || 'Failed to update order settings');
    return data;
  }

  public static async updatePrinterSettings(
    branchId: string,
    updates: {
      paperWidthMm?: 58 | 80;
      ticketLanguage?: 'en' | 'sw';
      printerMode?: 'BROWSER' | 'BLE';
    }
  ): Promise<{ success: boolean; ticketPaperWidthMm: 58 | 80; ticketLanguage: 'en' | 'sw'; printerMode: 'BROWSER' | 'BLE' }> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { data, error } = await supabase.rpc('update_branch_printer_settings_secure', {
      p_branch_id: branchId,
      p_paper_width_mm: updates.paperWidthMm ?? null,
      p_ticket_language: updates.ticketLanguage ?? null,
      p_printer_mode: updates.printerMode ?? null,
    });
    if (error) throw new Error(error.message || 'Failed to update printer settings');
    return {
      success: Boolean(data?.success),
      ticketPaperWidthMm: data?.ticket_paper_width_mm === 58 ? 58 : 80,
      ticketLanguage: data?.ticket_language === 'en' ? 'en' : 'sw',
      printerMode: data?.printer_mode === 'BLE' ? 'BLE' : 'BROWSER',
    };
  }

  public static async incrementOrderPrintCount(orderId: string): Promise<{ success: boolean; printCount: number }> {
    if (!isSupabaseConfigured()) return { success: true, printCount: 1 };
    const { data, error } = await supabase.rpc('increment_order_print_count_secure', {
      p_order_id: orderId,
    });
    if (error) throw new Error(error.message || 'Failed to record ticket print');
    return {
      success: Boolean(data?.success),
      printCount: Number(data?.print_count ?? 1),
    };
  }

  public static async createBranchTestOrder(branchId: string): Promise<{ orderId: string; orderNumber: string }> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { data, error } = await supabase.rpc('create_branch_test_order_secure', { p_branch_id: branchId });
    if (error) throw new Error(error.message || 'Failed to create test order');
    return { orderId: String(data?.order_id || ''), orderNumber: String(data?.order_number || '') };
  }

  public static async setPortalSimpleMode(
    restaurantId: string,
    enabled: boolean
  ): Promise<{ success: boolean; portalSimpleMode: boolean }> {
    if (!isSupabaseConfigured()) return { success: true, portalSimpleMode: enabled };
    const { data, error } = await supabase.rpc('set_portal_simple_mode_secure', {
      p_restaurant_id: restaurantId,
      p_enabled: enabled,
    });
    if (error) throw new Error(error.message || 'Failed to update portal mode');
    return { success: Boolean(data?.success), portalSimpleMode: Boolean(data?.portal_simple_mode) };
  }

  public static async getBranchDaySummary(branchId: string, date?: string): Promise<RestaurantDailyPerformance> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { data, error } = await supabase.rpc('get_branch_day_summary', {
      p_branch_id: branchId,
      p_date: date || null,
    });
    if (error) throw new Error(error.message || 'Failed to load branch day summary');
    return mapDaySummaryJson(data);
  }

  public static async getRestaurantAnalytics(
    restaurantId: string,
    branchId?: string | null,
    fromDate?: string | null,
    toDate?: string | null
  ): Promise<ServerRestaurantAnalytics> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { data, error } = await supabase.rpc('get_restaurant_analytics', {
      p_restaurant_id: restaurantId,
      p_branch_id: branchId || null,
      p_from: fromDate || null,
      p_to: toDate || null,
    });
    if (error) throw new Error(error.message || 'Failed to load analytics');
    return mapServerAnalyticsJson(data, restaurantId);
  }
}
