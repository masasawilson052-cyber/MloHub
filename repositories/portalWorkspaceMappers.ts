import {
  Order,
  OrderEarningsBreakdown,
  OrderItem,
  OrderStatus,
  RestaurantDailyPerformance,
  ServerRestaurantAnalytics,
} from '../types/domain';
import type { PortalBranchSummary } from './portalWorkspace.repository';

export function mapPortalOrderJson(row: any): Order {
  const items: OrderItem[] = Array.isArray(row?.items)
    ? row.items.map((it: any) => ({
        id: String(it.id ?? ''),
        orderId: String(row.id ?? ''),
        menuItemId: String(it.menu_item_id ?? ''),
        itemNameSnapshot: String(it.item_name_snapshot ?? it.dish_name ?? ''),
        priceSnapshot: Number(it.unit_price_tzs ?? 0),
        quantity: Number(it.quantity ?? 1),
        subtotal: Number(
          it.total_price_tzs ?? it.line_total_tzs ?? Number(it.unit_price_tzs ?? 0) * Number(it.quantity ?? 1)
        ),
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
    earningsBreakdown: row.earnings_breakdown
      ? ({
          foodValueTzs: Number(row.earnings_breakdown.food_value_tzs ?? 0),
          deliveryFeeShareTzs: Number(row.earnings_breakdown.delivery_fee_share_tzs ?? 0),
          commissionBps: Number(row.earnings_breakdown.commission_bps ?? 0),
          commissionPct: Number(row.earnings_breakdown.commission_pct ?? 0),
          commissionTzs: Number(row.earnings_breakdown.commission_tzs ?? 0),
          commissionReason: String(row.earnings_breakdown.commission_reason || ''),
          refundsTzs: Number(row.earnings_breakdown.refunds_tzs ?? 0),
          youReceiveTzs: Number(row.earnings_breakdown.you_receive_tzs ?? 0),
          customerServiceFeeTzs: Number(row.earnings_breakdown.customer_service_fee_tzs ?? 0),
          customerTotalTzs: Number(row.earnings_breakdown.customer_total_tzs ?? row.total_tzs ?? 0),
          hasSnapshot: Boolean(row.earnings_breakdown.has_snapshot),
        } as OrderEarningsBreakdown)
      : undefined,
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
    printCount: Number(row.print_count ?? 0),
    delayedAt: row.delayed_at ?? undefined,
    delayMinutes: row.delay_minutes != null ? Number(row.delay_minutes) : undefined,
    reminderCount: Number(row.reminder_count ?? 0),
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || row.created_at || new Date().toISOString(),
    items,
  };
}

export function mapBranchRow(b: any): PortalBranchSummary {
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
    ticketPaperWidthMm: b.ticket_paper_width_mm === 58 ? 58 : 80,
    ticketLanguage: b.ticket_language === 'en' ? 'en' : 'sw',
    printerMode: b.printer_mode === 'BLE' ? 'BLE' : 'BROWSER',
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

export function mapDaySummaryJson(data: any, fallbackRestaurantId = ''): RestaurantDailyPerformance {
  return {
    restaurantId: String(data?.restaurant_id || fallbackRestaurantId),
    date: String(data?.date || ''),
    ordersCount: Number(data?.orders_count ?? 0),
    inProgressOrdersCount: Number(data?.in_progress_orders_count ?? 0),
    unpaidPendingCount: Number(data?.unpaid_pending_count ?? 0),
    completedOrdersCount: Number(data?.completed_orders_count ?? 0),
    cancelledOrdersCount: Number(data?.cancelled_orders_count ?? 0),
    missedOrdersCount: Number(data?.missed_orders_count ?? 0),
    delayedCount: Number(data?.delayed_count ?? 0),
    medianAcceptSeconds: data?.median_accept_seconds != null ? Number(data.median_accept_seconds) : null,
    readyEvaluatedCount: Number(data?.ready_evaluated_count ?? 0),
    readyOnTimeCount: Number(data?.on_time_ready_count ?? data?.ready_on_time_count ?? 0),
    onTimeReadyRatePct: data?.on_time_ready_rate_pct != null ? Number(data.on_time_ready_rate_pct) : null,
    averageRatingToday: data?.average_rating_today != null ? Number(data.average_rating_today) : null,
    reviewsCountToday: Number(data?.reviews_count_today ?? 0),
    canViewFinance: Boolean(data?.can_view_finance),
    foodSalesTzs: data?.food_sales_tzs != null ? Number(data.food_sales_tzs) : null,
    mlohubCommissionTzs: data?.mlohub_commission_tzs != null ? Number(data.mlohub_commission_tzs) : null,
    refundDeductionsTzs: data?.refunds_tzs != null ? Number(data.refunds_tzs) : null,
    deliveryShareTzs: null,
    adjustmentsTzs: null,
    netEarningsTzs: data?.net_earnings_tzs != null ? Number(data.net_earnings_tzs) : null,
    youReceiveTzs: data?.you_receive_tzs != null ? Number(data.you_receive_tzs) : null,
  };
}

export function mapServerAnalyticsJson(data: any, fallbackRestaurantId: string): ServerRestaurantAnalytics {
  const t = data?.totals || {};
  return {
    restaurantId: String(data?.restaurant_id || fallbackRestaurantId),
    branchId: data?.branch_id ?? null,
    fromDate: String(data?.from_date || ''),
    toDate: String(data?.to_date || ''),
    totals: {
      ordersCount: Number(t.orders_count ?? 0),
      paidAttemptsCount: Number(t.paid_attempts_count ?? 0),
      missedOrdersCount: Number(t.missed_orders_count ?? 0),
      acceptanceRatePct: t.acceptance_rate_pct != null ? Number(t.acceptance_rate_pct) : null,
      avgPrepMinutes: t.avg_prep_minutes != null ? Number(t.avg_prep_minutes) : null,
      avgPromisedMinutes: t.avg_promised_minutes != null ? Number(t.avg_promised_minutes) : null,
      onTimeReadyRatePct: t.on_time_ready_rate_pct != null ? Number(t.on_time_ready_rate_pct) : null,
      foodSalesTzs: t.food_sales_tzs != null ? Number(t.food_sales_tzs) : null,
      youReceiveTzs: t.you_receive_tzs != null ? Number(t.you_receive_tzs) : null,
      canViewFinance: Boolean(t.can_view_finance),
    },
    ordersByDay: Array.isArray(data?.orders_by_day)
      ? data.orders_by_day.map((r: any) => ({
          date: String(r.date || ''),
          orders: Number(r.orders ?? 0),
          foodSalesTzs: r.food_sales_tzs != null ? Number(r.food_sales_tzs) : null,
        }))
      : [],
    ordersByHour: Array.isArray(data?.orders_by_hour)
      ? data.orders_by_hour.map((r: any) => ({ hour: Number(r.hour ?? 0), orders: Number(r.orders ?? 0) }))
      : [],
    topDishes: Array.isArray(data?.top_dishes)
      ? data.top_dishes.map((r: any) => ({
          menuItemId: String(r.menu_item_id || ''),
          name: String(r.name || ''),
          qty: Number(r.qty ?? 0),
          revenueTzs: r.revenue_tzs != null ? Number(r.revenue_tzs) : null,
        }))
      : [],
    slowDishes: Array.isArray(data?.slow_dishes)
      ? data.slow_dishes.map((r: any) => ({
          menuItemId: String(r.menu_item_id || ''),
          name: String(r.name || ''),
          qty: Number(r.qty ?? 0),
        }))
      : [],
    cancellationsByReason: Array.isArray(data?.cancellations_by_reason)
      ? data.cancellations_by_reason.map((r: any) => ({
          reasonCode: String(r.reason_code || 'OTHER'),
          count: Number(r.count ?? 0),
        }))
      : [],
    customers: {
      newCustomers: Number(data?.customers?.new_customers ?? 0),
      repeatCustomers: Number(data?.customers?.repeat_customers ?? 0),
    },
  };
}
