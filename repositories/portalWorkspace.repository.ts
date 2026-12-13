import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  Order,
  OrderItem,
  OrderStatus,
  RestaurantBranch,
  RestaurantDailyPerformance,
} from '../types/domain';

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

export function mapPortalOrderJson(row: any): Order {
  const items: OrderItem[] = Array.isArray(row?.items)
    ? row.items.map((it: any) => ({
        id: String(it.id ?? ''),
        orderId: String(row.id ?? ''),
        menuItemId: String(it.menu_item_id ?? ''),
        itemNameSnapshot: String(it.item_name_snapshot ?? it.dish_name ?? ''),
        priceSnapshot: Number(it.unit_price_tzs ?? 0),
        quantity: Number(it.quantity ?? 1),
        subtotal: Number(it.total_price_tzs ?? it.line_total_tzs ?? Number(it.unit_price_tzs ?? 0) * Number(it.quantity ?? 1)),
        selectedModifiers: Array.isArray(it.selected_modifiers) ? it.selected_modifiers : [],
        specialNotes: it.special_notes ?? undefined,
        createdAt: row.created_at || new Date().toISOString(),
      }))
    : [];

  return {
    id: String(row.id),
    orderNumber: row.order_number || String(row.id).slice(0, 8).toUpperCase(),
    restaurantId: String(row.restaurant_id),
    branchId: row.branch_id ?? undefined,
    customerId: row.user_id ?? undefined,
    customerName: row.customer_name || 'Customer',
    status: (row.status || 'PENDING') as OrderStatus,
    fulfillmentType: row.dining_option || 'Delivery',
    paymentStatus: (row.payment_status || 'PENDING') as any,
    subtotalTzs: Number(row.subtotal_tzs ?? 0),
    deliveryFeeTzs: Number(row.delivery_fee_tzs ?? 0),
    serviceFeeTzs: Number(row.service_fee_tzs ?? 0),
    totalTzs: Number(row.total_tzs ?? 0),
    currency: 'TZS',
    specialInstructions: row.special_instructions ?? undefined,
    deliveryAddress: row.delivery_address ?? undefined,
    estimatedPrepMinutes: row.estimated_prep_minutes ?? undefined,
    estimatedReadyAt: row.estimated_ready_at ?? undefined,
    promisedAt: row.promised_at ?? undefined,
    acceptByAt: row.accept_by_at ?? undefined,
    acceptedAt: row.accepted_at ?? undefined,
    preparingAt: row.preparing_at ?? undefined,
    readyAt: row.ready_at ?? undefined,
    outForDeliveryAt: row.out_for_delivery_at ?? undefined,
    completedAt: row.completed_at ?? undefined,
    cancelledAt: row.cancelled_at ?? undefined,
    cancellationReason: row.cancellation_reason ?? undefined,
    cancellationReasonCode: row.cancellation_reason_code ?? undefined,
    cancellationSource: row.cancellation_source ?? undefined,
    autoAccepted: Boolean(row.auto_accepted),
    isTestOrder: Boolean(row.is_test_order),
    delayedAt: row.delayed_at ?? undefined,
    delayMinutes: row.delay_minutes != null ? Number(row.delay_minutes) : undefined,
    reminderCount: Number(row.reminder_count ?? 0),
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || row.created_at || new Date().toISOString(),
    items,
  };
}

/**
 * Merges incoming order delta(s) into the existing list, ignoring stale updates
 * whose updatedAt timestamp is strictly older than what is already displayed.
 */
export function mergeOrdersByUpdatedAt(existing: Order[], incoming: Order[]): Order[] {
  if (!incoming || incoming.length === 0) return existing;
  const byId = new Map<string, Order>();
  for (const o of existing) {
    byId.set(o.id, o);
  }
  let changed = false;
  for (const inc of incoming) {
    const prev = byId.get(inc.id);
    if (prev) {
      const prevMs = Date.parse(prev.updatedAt || prev.createdAt || '') || 0;
      const incMs = Date.parse(inc.updatedAt || inc.createdAt || '') || 0;
      if (incMs < prevMs) {
        // Ignore stale realtime/poll event older than what is already shown
        continue;
      }
    }
    byId.set(inc.id, inc);
    changed = true;
  }
  if (!changed) return existing;
  return Array.from(byId.values()).sort(
    (a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
  );
}

function mapBranchRow(b: any): PortalBranchSummary {
  return {
    id: String(b.id),
    restaurantId: String(b.restaurant_id),
    name: String(b.name || 'Main Branch'),
    address: b.address || '',
    ward: b.ward ?? undefined,
    district: b.district ?? undefined,
    region: b.region ?? undefined,
    phone: b.phone ?? undefined,
    operationalMode: (b.operational_mode || 'OPEN') as any,
    pausedUntil: b.paused_until ?? undefined,
    pauseReason: b.pause_reason ?? undefined,
    busyDelayMinutes: Number(b.busy_delay_minutes ?? 0),
    basePrepMinutes: Number(b.base_prep_minutes ?? 20),
    usualPrepMinutes: Number(b.usual_prep_minutes ?? b.base_prep_minutes ?? 20),
    minPrepMinutes: Number(b.min_prep_minutes ?? 10),
    maxPrepMinutes: Number(b.max_prep_minutes ?? 60),
    autoAcceptEnabled: Boolean(b.auto_accept_enabled),
    autoAcceptMaxTzs: Number(b.auto_accept_max_tzs ?? 150000),
    autoAcceptMaxItems: Number(b.auto_accept_max_items ?? 15),
    kitchenStaffCanAccept: b.kitchen_staff_can_accept !== false,
    pricesConfirmedAt: b.prices_confirmed_at ?? undefined,
    portalHeartbeatAt: b.portal_heartbeat_at ?? undefined,
    kitchenOnline: Boolean(b.kitchen_online),
    isActive: b.is_active !== false,
    isPrimary: Boolean(b.is_primary),
    latitude: b.latitude != null ? Number(b.latitude) : undefined,
    longitude: b.longitude != null ? Number(b.longitude) : undefined,
    openingHours: b.opening_hours ?? undefined,
    createdAt: b.created_at || new Date().toISOString(),
    updatedAt: b.updated_at || new Date().toISOString(),
  };
}

export class PortalWorkspaceRepository {
  public static async getWorkspace(
    restaurantId: string,
    branchId?: string | null
  ): Promise<PortalWorkspacePayload> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase is not configured.');
    }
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
      activeOrders: Array.isArray(data?.active_orders)
        ? data.active_orders.map(mapPortalOrderJson)
        : [],
      todaySummary: data?.today_summary ?? null,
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
    if (!isSupabaseConfigured()) {
      return { orders: [], lastUpdatedAt: sinceIso || new Date().toISOString() };
    }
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
    dateFrom?: string | null;
    dateTo?: string | null;
    search?: string | null;
    page?: number;
    pageSize?: number;
  }): Promise<PortalOrderHistoryPage> {
    if (!isSupabaseConfigured()) {
      return { items: [], total: 0, page: 1, pageSize: 30, hasMore: false };
    }
    const { data, error } = await supabase.rpc('get_portal_order_history', {
      p_restaurant_id: params.restaurantId,
      p_branch_id: params.branchId || null,
      p_date_from: params.dateFrom || null,
      p_date_to: params.dateTo || null,
      p_search: params.search || null,
      p_page: params.page ?? 1,
      p_page_size: params.pageSize ?? 30,
    });
    if (error) throw new Error(error.message || 'Failed to load order history');
    return {
      items: Array.isArray(data?.items) ? data.items.map(mapPortalOrderJson) : [],
      total: Number(data?.total ?? 0),
      page: Number(data?.page ?? 1),
      pageSize: Number(data?.page_size ?? 30),
      hasMore: Boolean(data?.has_more),
    };
  }

  public static async sendHeartbeat(
    branchId: string,
    deviceLabel = 'Portal Device',
    appVersion = '1.0.0'
  ): Promise<PortalHeartbeatResult | null> {
    if (!isSupabaseConfigured() || !branchId) return null;
    const { data, error } = await supabase.rpc('portal_heartbeat', {
      p_branch_id: branchId,
      p_device_label: deviceLabel,
      p_app_version: appVersion,
    });
    if (error) return null;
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

  public static async createBranchTestOrder(branchId: string): Promise<{ orderId: string; orderNumber: string }> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { data, error } = await supabase.rpc('create_branch_test_order_secure', {
      p_branch_id: branchId,
    });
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
    return {
      success: Boolean(data?.success),
      portalSimpleMode: Boolean(data?.portal_simple_mode),
    };
  }
}
