import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type {
  AdminLiveOpsSnapshot,
  AdminOrderPiiDetail,
  AdminOrdersPage,
} from '../types/liveOps';

export type {
  LiveOpsProblemType,
  LiveOpsCounts,
  LiveOpsProblem,
  UnresponsiveBranch,
  AdminLiveOpsSnapshot,
  AdminOrderPiiDetail,
  AdminOrderSummaryRow,
  AdminOrdersPage,
} from '../types/liveOps';

export class AdminLiveOpsRepository {
  public static async recordBranchHeartbeat(branchId: string): Promise<void> {
    if (!isSupabaseConfigured() || !branchId) return;
    await supabase.rpc('record_branch_portal_heartbeat_secure', { p_branch_id: branchId });
  }

  public static async getLiveOps(): Promise<AdminLiveOpsSnapshot> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }
    const { data, error } = await supabase.rpc('get_admin_live_ops');
    if (error || !data) {
      throw new Error(error?.message || 'Failed to load live operations board.');
    }
    const c = data.counts || {};
    return {
      generatedAt: data.generated_at || new Date().toISOString(),
      counts: {
        waitingForPayment: Number(c.waiting_for_payment ?? 0),
        waitingForRestaurant: Number(c.waiting_for_restaurant ?? 0),
        cooking: Number(c.cooking ?? 0),
        ready: Number(c.ready ?? 0),
        onTheWay: Number(c.on_the_way ?? 0),
        completedToday: Number(c.completed_today ?? 0),
        cancelledToday: Number(c.cancelled_today ?? 0),
      },
      problems: Array.isArray(data.problems)
        ? data.problems.map((p: any) => ({
            problemId: p.problem_id,
            problemType: p.problem_type,
            severity: p.severity === 'RED' ? 'RED' : 'ORANGE',
            minutes: Number(p.minutes ?? 0),
            orderId: p.order_id,
            orderNumber: p.order_number || p.order_id,
            orderStatus: p.order_status,
            paymentStatus: p.payment_status,
            diningOption: p.dining_option || 'Delivery',
            totalTzs: Number(p.total_tzs ?? 0),
            restaurantId: p.restaurant_id,
            restaurantName: p.restaurant_name || '',
            branchId: p.branch_id ?? null,
            branchName: p.branch_name || '',
            branchContactPhone: p.branch_contact_phone ?? null,
            issueId: p.issue_id ?? null,
            issueType: p.issue_type ?? null,
            refundId: p.refund_id ?? null,
            createdAt: p.created_at,
          }))
        : [],
      unresponsiveBranches: Array.isArray(data.unresponsive_branches)
        ? data.unresponsive_branches.map((b: any) => ({
            branchId: b.branch_id,
            branchName: b.branch_name || '',
            restaurantId: b.restaurant_id,
            restaurantName: b.restaurant_name || '',
            contactPhone: b.contact_phone ?? null,
            operationalMode: b.operational_mode || 'OPEN',
            portalHeartbeatAt: b.portal_heartbeat_at ?? null,
            minutesSilent: b.minutes_silent == null ? null : Number(b.minutes_silent),
          }))
        : [],
      openIncidents: Array.isArray(data.open_incidents)
        ? data.open_incidents.map((inc: any) => ({
            id: String(inc.id),
            switchKey: String(inc.switch_key || ''),
            scopeValue: inc.scope_value ? String(inc.scope_value) : null,
            status: 'OPEN' as const,
            openedByName: String(inc.opened_by_name || 'Admin'),
            openedAt: String(inc.opened_at || ''),
            openReason: String(inc.open_reason || ''),
            metadata: inc.metadata || {},
          }))
        : [],
      autoPausedBranches: Array.isArray(data.auto_paused_branches)
        ? data.auto_paused_branches.map((b: any) => ({
            branchId: String(b.branch_id),
            branchName: String(b.branch_name || ''),
            restaurantId: String(b.restaurant_id || ''),
            restaurantName: String(b.restaurant_name || ''),
            pausedUntil: b.paused_until ?? null,
            pauseReason: b.pause_reason ?? null,
          }))
        : [],
      p1Cases: Array.isArray(data.p1_cases)
        ? data.p1_cases.map((c: any) => ({
            id: String(c.id),
            caseNumber: String(c.case_number || ''),
            source: String(c.source || ''),
            subject: String(c.subject || ''),
            status: String(c.status || ''),
            orderId: c.order_id ?? null,
            createdAt: String(c.created_at || ''),
          }))
        : [],
      offlineAlerts: Array.isArray(data.offline_alerts)
        ? data.offline_alerts.map((a: any) => ({
            id: String(a.id),
            branchId: String(a.branch_id),
            restaurantId: String(a.restaurant_id || ''),
            branchName: String(a.branch_name || ''),
            restaurantName: String(a.restaurant_name || ''),
            waitingOrdersCount: Number(a.waiting_orders_count ?? 0),
            lastHeartbeatAt: a.last_heartbeat_at ?? null,
            openedAt: String(a.opened_at || ''),
          }))
        : [],
      kitchens: Array.isArray(data.kitchens)
        ? data.kitchens.map((k: any) => ({
            branchId: String(k.branch_id),
            branchName: String(k.branch_name || ''),
            restaurantId: String(k.restaurant_id || ''),
            restaurantName: String(k.restaurant_name || ''),
            ward: k.ward ?? null,
            operationalMode: String(k.operational_mode || 'OPEN'),
            pausedUntil: k.paused_until ?? null,
            busyUntil: k.busy_until ?? null,
            lastSeenAt: k.last_seen_at ?? null,
            isOnline: Boolean(k.is_online),
            openOrdersCount: Number(k.open_orders_count ?? 0),
          }))
        : [],
    };
  }

  public static async nudgeRestaurantAccept(orderId: string, reason: string): Promise<void> {
    const { error } = await supabase.rpc('admin_nudge_restaurant_accept_secure', {
      p_order_id: orderId,
      p_reason: reason,
    });
    if (error) throw new Error(error.message);
  }

  public static async pauseBranch(branchId: string, reason: string, durationMinutes = 30): Promise<void> {
    const { error } = await supabase.rpc('admin_pause_branch_secure', {
      p_branch_id: branchId,
      p_reason: reason,
      p_duration_minutes: durationMinutes,
    });
    if (error) throw new Error(error.message);
  }

  public static async cancelAndRefundOrder(orderId: string, reason: string): Promise<{ refundRequestId: string | null }> {
    const { data, error } = await supabase.rpc('admin_cancel_and_refund_order_secure', {
      p_order_id: orderId,
      p_reason: reason,
    });
    if (error) throw new Error(error.message);
    return { refundRequestId: data?.refund_request_id ?? null };
  }

  public static async markIssueHandled(issueId: string, reason: string): Promise<void> {
    const { error } = await supabase.rpc('admin_mark_issue_handled_secure', {
      p_issue_id: issueId,
      p_reason: reason,
    });
    if (error) throw new Error(error.message);
  }

  public static async inspectOrderPii(orderId: string): Promise<AdminOrderPiiDetail> {
    const { data, error } = await supabase.rpc('admin_inspect_order_pii_secure', {
      p_order_id: orderId,
    });
    if (error || !data) throw new Error(error?.message || 'Could not inspect order details.');
    return {
      orderId: data.order_id,
      orderNumber: data.order_number || data.order_id,
      status: data.status,
      paymentStatus: data.payment_status,
      diningOption: data.dining_option || 'Delivery',
      subtotalTzs: Number(data.subtotal_tzs ?? 0),
      deliveryFeeTzs: Number(data.delivery_fee_tzs ?? 0),
      serviceFeeTzs: Number(data.service_fee_tzs ?? 0),
      totalTzs: Number(data.total_tzs ?? 0),
      restaurantId: data.restaurant_id,
      restaurantName: data.restaurant_name || '',
      branchId: data.branch_id ?? null,
      branchName: data.branch_name || '',
      branchContactPhone: data.branch_contact_phone ?? null,
      customerName: data.customer_name ?? null,
      customerPhone: data.customer_phone ?? null,
      deliveryAddress: data.delivery_address ?? null,
      specialInstructions: data.special_instructions ?? null,
      cancellationSource: data.cancellation_source ?? null,
      cancellationReason: data.cancellation_reason ?? null,
      acceptByAt: data.accept_by_at ?? null,
      estimatedReadyAt: data.estimated_ready_at ?? null,
      createdAt: data.created_at,
      items: Array.isArray(data.items)
        ? data.items.map((i: any) => ({
            id: i.id,
            name: i.name || 'Item',
            quantity: Number(i.quantity ?? 1),
            unitPriceTzs: Number(i.unit_price_tzs ?? 0),
            totalPriceTzs: Number(i.total_price_tzs ?? 0),
          }))
        : [],
      issues: Array.isArray(data.issues)
        ? data.issues.map((iss: any) => ({
            id: iss.id,
            issueType: iss.issue_type,
            status: iss.status,
            description: iss.description || '',
            createdAt: iss.created_at,
          }))
        : [],
      refunds: Array.isArray(data.refunds)
        ? data.refunds.map((rr: any) => ({
            id: rr.id,
            status: rr.status,
            requestedAmountTzs: Number(rr.requested_amount_tzs ?? 0),
            reasonCode: rr.reason_code || '',
            requestedAt: rr.requested_at,
          }))
        : [],
    };
  }

  public static async searchOrders(
    filter: {
      search?: string;
      status?: string;
      paymentStatus?: string;
      zone?: string;
      diningOption?: string;
      paymentMethod?: string;
      limit?: number;
    } = {},
    cursor?: string | null
  ): Promise<AdminOrdersPage> {
    if (!isSupabaseConfigured()) {
      return { orders: [], hasMore: false, nextCursor: null };
    }
    const { data, error } = await supabase.rpc('get_admin_orders', {
      p_filter: {
        search: filter.search || '',
        status: filter.status || 'ALL',
        payment_status: filter.paymentStatus || 'ALL',
        zone: filter.zone || 'ALL',
        dining_option: filter.diningOption || 'ALL',
        payment_method: filter.paymentMethod || 'ALL',
        limit: filter.limit ?? 25,
      },
      p_cursor: cursor ?? null,
    });
    if (error || !data) {
      throw new Error(error?.message || 'Failed to load paginated admin orders.');
    }
    return {
      orders: Array.isArray(data.orders)
        ? data.orders.map((o: any) => ({
            id: o.id,
            orderNumber: o.order_number || o.id,
            restaurantId: o.restaurant_id,
            restaurantName: o.restaurant_name || '',
            branchId: o.branch_id ?? null,
            branchName: o.branch_name || '',
            status: o.status,
            paymentStatus: o.payment_status,
            diningOption: o.dining_option || 'Delivery',
            subtotalTzs: Number(o.subtotal_tzs ?? 0),
            deliveryFeeTzs: Number(o.delivery_fee_tzs ?? 0),
            serviceFeeTzs: Number(o.service_fee_tzs ?? 0),
            totalTzs: Number(o.total_tzs ?? 0),
            cancellationSource: o.cancellation_source ?? null,
            cancellationReason: o.cancellation_reason ?? null,
            acceptByAt: o.accept_by_at ?? null,
            estimatedReadyAt: o.estimated_ready_at ?? null,
            createdAt: o.created_at,
            updatedAt: o.updated_at,
          }))
        : [],
      hasMore: Boolean(data.has_more),
      nextCursor: data.next_cursor ?? null,
    };
  }
}
