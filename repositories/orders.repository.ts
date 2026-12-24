import { log } from '../lib/log';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { runtimeConfig } from '../lib/runtimeConfig';
import { Order, OrderItem, OrderStatus, PaymentStatus, OrderOperationalEvent } from '../types/domain';
import { NotificationService } from '../services/NotificationService';
import { computeServiceFeeTzs, DEFAULT_FEE_RULES } from '../config/platformFees';
import type { ServerOrderPricingPreview } from '../utils/cartOfferProgress';
import {
  extractOrderPricingErrorCode,
  OrderPricingErrorResult,
} from '../utils/checkoutPriceGuard';

export const ORDER_HISTORY_PAGE_SIZE = 20;

export interface PaginatedOrdersResult {
  orders: Order[];
  hasMore: boolean;
}

const CUSTOMER_ORDER_SELECT =
  '*, order_items(*), restaurants(name, short_name, logo_url, cuisine), restaurant_branches(contact_phone, phone, address, latitude, longitude, base_prep_minutes), payments(payment_method, method_code, merchant_reference, provider_reference, paid_at, status, created_at)';

export class OrderRepository {
  private static extractPaymentSummary(row: any): {
    paymentMethod?: string;
    paymentReference?: string;
    paidAt?: string;
  } {
    const rawPayments = Array.isArray(row.payments)
      ? row.payments
      : row.payments
      ? [row.payments]
      : [];
    if (rawPayments.length === 0) return {};

    const sorted = [...rawPayments].sort((a, b) => {
      const aSuccess = String(a?.status || '').toUpperCase() === 'SUCCESS' ? 1 : 0;
      const bSuccess = String(b?.status || '').toUpperCase() === 'SUCCESS' ? 1 : 0;
      if (aSuccess !== bSuccess) return bSuccess - aSuccess;
      const aTime = new Date(a?.paid_at || a?.created_at || 0).getTime();
      const bTime = new Date(b?.paid_at || b?.created_at || 0).getTime();
      return bTime - aTime;
    });

    const primary = sorted[0];
    return {
      paymentMethod: primary?.method_code || primary?.payment_method || undefined,
      paymentReference: primary?.provider_reference || primary?.merchant_reference || undefined,
      paidAt: primary?.paid_at || undefined,
    };
  }

  private static mapRowToOrder(row: any, items?: OrderItem[]): Order {
    const paymentSummary = this.extractPaymentSummary(row);
    return {
      id: row.id,
      orderNumber: row.order_number,
      customerId: row.user_id,
      restaurantId: row.restaurant_id,
      restaurantName: row.restaurants?.name || row.restaurant_name || row.restaurantName || undefined,
      restaurantShortName: row.restaurants?.short_name || undefined,
      restaurantLogoUrl: row.restaurants?.logo_url || undefined,
      restaurantCuisine: row.restaurants?.cuisine || undefined,
      restaurantAddress: row.restaurant_branches?.address || undefined,
      branchId: row.branch_id,
      branchLatitude: row.restaurant_branches?.latitude != null ? Number(row.restaurant_branches.latitude) : undefined,
      branchLongitude: row.restaurant_branches?.longitude != null ? Number(row.restaurant_branches.longitude) : undefined,
      branchBasePrepMinutes: row.restaurant_branches?.base_prep_minutes != null ? Number(row.restaurant_branches.base_prep_minutes) : undefined,
      status: row.status,
      paymentStatus: row.payment_status || 'PENDING',
      subtotalTzs: row.subtotal_tzs || 0,
      serviceFeeTzs: row.service_fee_tzs || 0,
      deliveryFeeTzs: row.delivery_fee_tzs || 0,
      totalTzs: row.total_tzs || 0,
      currency: 'TZS',
      fulfillmentType: row.dining_option || 'Delivery',
      deliveryAddress: row.delivery_address,
      specialInstructions: row.special_instructions,
      dropoffPreference: row.dropoff_preference ?? null,
      wantsUtensils: Boolean(row.wants_utensils),
      etaWindowFrom: row.eta_window_from || undefined,
      etaWindowTo: row.eta_window_to || undefined,
      deliveryQuoteId: row.delivery_quote_id || undefined,
      deliveryDistanceMeters: row.delivery_distance_meters || undefined,
      deliveryDurationSeconds: row.delivery_duration_seconds || undefined,
      deliveryDestinationLatitude: row.delivery_destination_latitude || undefined,
      deliveryDestinationLongitude: row.delivery_destination_longitude || undefined,
      estimatedPrepMinutes: row.estimated_prep_minutes || 30,
      estimatedReadyAt: row.estimated_ready_at || undefined,
      acceptByAt: row.accept_by_at || undefined,
      promisedAt: row.promised_at || undefined,
      delayedAt: row.delayed_at || undefined,
      delayMinutes: row.delay_minutes ?? undefined,
      lateNotifiedCount: Number(row.late_notified_count || 0),
      delayReason: row.delay_reason || undefined,
      preparingAt: row.preparing_at || undefined,
      acceptedAt: row.accepted_at,
      readyAt: row.ready_at,
      outForDeliveryAt: row.out_for_delivery_at || undefined,
      completedAt: row.completed_at,
      cancelledAt: row.cancelled_at,
      cancellationReason: row.cancellation_reason,
      cancellationReasonCode: row.cancellation_reason_code || undefined,
      cancellationSource: row.cancellation_source || undefined,
      reminderCount: Number(row.reminder_count || 0),
      lastRemindedAt: row.last_reminded_at || undefined,
      paymentMethod: paymentSummary.paymentMethod,
      paymentReference: paymentSummary.paymentReference,
      paidAt: paymentSummary.paidAt,
      restaurantContactPhone: row.restaurant_branches?.contact_phone || row.restaurant_branches?.phone || undefined,
      customMealRequestId: row.custom_meal_request_id || undefined,
      customMealSnapshot: row.custom_meal_snapshot || undefined,
      items: items || (row.order_items || []).map(this.mapRowToOrderItem),
      createdAt: row.created_at || new Date().toISOString(),
      updatedAt: row.updated_at || new Date().toISOString(),
    };
  }

  private static mapRowToOrderItem(row: any): OrderItem {
    return {
      id: row.id,
      orderId: row.order_id,
      menuItemId: row.menu_item_id,
      itemNameSnapshot: row.item_name_snapshot || row.item_name || '',
      priceSnapshot: row.price_snapshot || row.unit_price_tzs || 0,
      quantity: row.quantity || 1,
      subtotal: row.total_price_tzs || ((row.unit_price_tzs || 0) * (row.quantity || 1)),
      specialNotes: row.special_notes,
      selectedModifiers: Array.isArray(row.selected_modifiers)
        ? row.selected_modifiers
        : Array.isArray(row.selectedModifiers)
        ? row.selectedModifiers
        : [],
      createdAt: row.created_at || new Date().toISOString(),
    };
  }

  public static async createOrder(order: Partial<Order>, items: Partial<OrderItem>[]): Promise<Order> {
    if (!order.branchId || !order.branchId.trim()) {
      throw new Error('A valid restaurant branch is required to place this order.');
    }

    if (order.fulfillmentType === 'Delivery' && (!order.deliveryAddress || !order.deliveryAddress.trim())) {
      throw new Error('A valid delivery address is required for delivery orders.');
    }

    if (!isSupabaseConfigured()) {
      if (!runtimeConfig.allowLocalDataFallbacks) {
        throw new Error('Supabase client is not configured and local data fallbacks are disabled.');
      }
    } else {
      // Production/development/staging standard orders MUST use create_order_secure
      const rpcPayload = {
        p_branch_id: order.branchId,
        p_items: items.map((i) => {
          if (!i.menuItemId) {
            throw new Error('A canonical menuItemId is required for each order item.');
          }
          return {
            menu_item_id: i.menuItemId,
            quantity: i.quantity || 1,
            special_notes: i.specialNotes || null,
            selected_modifiers: (i as any).selected_modifiers || (i as any).selectedModifiers || null,
          };
        }),
        p_fulfillment_type: order.fulfillmentType || 'Delivery',
        p_delivery_zone_id: order.fulfillmentType === 'Delivery' ? (order.deliveryZoneId || null) : null,
        p_delivery_quote_id: order.fulfillmentType === 'Delivery' ? (order.deliveryQuoteId || null) : null,
        p_delivery_address: order.fulfillmentType === 'Delivery' ? (order.deliveryAddress?.trim() || null) : null,
        p_special_instructions: order.specialInstructions?.trim() || null,
        p_idempotency_key: (order as any).idempotencyKey || null,
        p_promotion_code: (order as any).promotionCode?.trim() || null,
        p_expected_total_tzs: (order as any).expectedTotalTzs ?? null,
        p_dropoff_preference:
          order.fulfillmentType === 'Delivery' ? ((order as any).dropoffPreference || null) : null,
        p_wants_utensils: Boolean((order as any).wantsUtensils),
      };

      const { data: rpcResult, error: rpcError } = await supabase.rpc('create_order_secure', rpcPayload);
      if (rpcError) {
        throw new Error(`Order creation failed: ${rpcError.message}`);
      }
      if (!rpcResult || !rpcResult.order_id) {
        throw new Error('Order creation failed: server did not return an order.');
      }

      const loadedOrder = await this.getOrderById(rpcResult.order_id);
      if (!loadedOrder) {
        throw new Error(`Order creation succeeded but order ${rpcResult.order_id} could not be retrieved.`);
      }
      return loadedOrder;
    }

    // Direct table insertion is strictly prohibited. Orders must be created via create_order_secure RPC.
    throw new Error('Direct table insertion is prohibited. Orders must be created via create_order_secure RPC.');
  }

  public static async previewOrderPricing(params: {
    branchId: string;
    items: { menuItemId: string; quantity: number; selectedModifiers?: any }[];
    fulfillmentType?: string;
    deliveryQuoteId?: string | null;
    deliveryZoneId?: string | null;
    paymentMethod?: string | null;
    promotionCode?: string | null;
  }): Promise<ServerOrderPricingPreview | OrderPricingErrorResult | null> {
    if (!isSupabaseConfigured() || !params.branchId || params.items.length === 0) return null;
    const { data, error } = await supabase.rpc('preview_order_pricing_secure', {
      p_branch_id: params.branchId,
      p_items: params.items.map((i) => ({
        menu_item_id: i.menuItemId,
        quantity: i.quantity || 1,
        selected_modifiers: i.selectedModifiers || null,
      })),
      p_fulfillment_type: params.fulfillmentType || 'Delivery',
      p_delivery_quote_id: params.deliveryQuoteId ?? null,
      p_delivery_zone_id: params.deliveryZoneId ?? null,
      p_payment_method: params.paymentMethod ?? null,
      p_promotion_code: params.promotionCode?.trim() || null,
    });
    if (error) {
      return {
        errorCode: extractOrderPricingErrorCode(error.message),
        message: error.message,
      };
    }
    if (!data) {
      return { errorCode: 'PREVIEW_ERROR' };
    }
    return {
      subtotalTzs: Number(data.subtotal_tzs ?? 0),
      serviceFeeTzs: Number(data.service_fee_tzs ?? 0),
      deliveryFeeTzs: Number(data.delivery_fee_tzs ?? 0),
      discountTzs: Number(data.discount_tzs ?? 0),
      vatTzs: Number(data.vat_tzs ?? 0),
      totalTzs: Number(data.total_tzs ?? 0),
      etaMin: data.eta_min != null ? Number(data.eta_min) : undefined,
      etaMax: data.eta_max != null ? Number(data.eta_max) : undefined,
      arriveFrom: data.arrive_from ?? null,
      arriveTo: data.arrive_to ?? null,
      etaSource: data.eta_source === 'ROUTE' ? 'ROUTE' : 'DISTANCE',
      promotionId: data.promotion_id ? String(data.promotion_id) : null,
      promotionCode: data.promotion_code ? String(data.promotion_code) : null,
      promotionKind: data.promotion_kind ? String(data.promotion_kind) : null,
      promotionTitleEn: data.promotion_title_en ? String(data.promotion_title_en) : null,
      promotionTitleSw: data.promotion_title_sw ? String(data.promotion_title_sw) : null,
      promotionWarning: data.promotion_warning
        ? {
            code: String(data.promotion_warning.code || ''),
            message: data.promotion_warning.message ? String(data.promotion_warning.message) : undefined,
            amountMissingTzs:
              data.promotion_warning.amount_missing_tzs != null
                ? Number(data.promotion_warning.amount_missing_tzs)
                : null,
          }
        : null,
    };
  }

  public static async getOrderById(id: string): Promise<Order | null> {
    if (!isSupabaseConfigured()) return null;

    // Compatible with select('*, order_items(*), restaurants(name)')
    const { data, error } = await supabase
      .from('orders')
      .select(CUSTOMER_ORDER_SELECT)
      .eq('id', id)
      .maybeSingle();

    if (error) {
      log.error(`OrderRepository.getOrderById(${id}) error:`, error.message);
      throw new Error(`Failed to find order: ${error.message}`);
    }

    return data ? this.mapRowToOrder(data) : null;
  }

  public static async getOrderByNumber(orderNumber: string): Promise<Order | null> {
    if (!isSupabaseConfigured() || !orderNumber) return null;

    const { data, error } = await supabase
      .from('orders')
      .select(CUSTOMER_ORDER_SELECT)
      .eq('order_number', orderNumber)
      .maybeSingle();

    if (error) {
      log.error(`OrderRepository.getOrderByNumber(${orderNumber}) error:`, error.message);
      throw new Error(`Failed to find order: ${error.message}`);
    }

    return data ? this.mapRowToOrder(data) : null;
  }

  public static async findOrderByIdempotencyKey(
    customerId: string,
    idempotencyKey: string
  ): Promise<Order | null> {
    if (!isSupabaseConfigured() || !customerId || !idempotencyKey) return null;
    try {
      const { data, error } = await supabase
        .from('orders')
        .select(CUSTOMER_ORDER_SELECT)
        .eq('user_id', customerId)
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();
      if (error || !data) return null;
      return this.mapRowToOrder(data);
    } catch {
      return null;
    }
  }

  public static async listOrdersForCustomer(customerId: string): Promise<Order[]> {
    if (!isSupabaseConfigured()) return [];

    const { data, error } = await supabase
      .from('orders')
      .select(CUSTOMER_ORDER_SELECT)
      .eq('user_id', customerId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false });

    if (error) {
      log.error(`OrderRepository.listOrdersForCustomer error:`, error.message);
      throw new Error(`Failed to list customer orders: ${error.message}`);
    }

    return (data || []).map((row) => this.mapRowToOrder(row));
  }

  public static async listActiveOrdersForCustomer(customerId: string): Promise<Order[]> {
    if (!isSupabaseConfigured()) return [];

    const { data, error } = await supabase
      .from('orders')
      .select(CUSTOMER_ORDER_SELECT)
      .eq('user_id', customerId)
      .in('status', ['PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'])
      .order('created_at', { ascending: false })
      .order('id', { ascending: false });

    if (error) {
      log.error(`OrderRepository.listActiveOrdersForCustomer error:`, error.message);
      throw new Error(`Failed to list active orders: ${error.message}`);
    }

    return (data || []).map((row) => this.mapRowToOrder(row));
  }

  /**
   * Paginated past orders using limit + 1 lookahead (no count: 'exact'),
   * strictly ordered by created_at DESC, id DESC so pages never repeat or skip.
   */
  public static async listPastOrdersForCustomerPage(
    customerId: string,
    options?: { limit?: number; offset?: number }
  ): Promise<PaginatedOrdersResult> {
    if (!isSupabaseConfigured()) return { orders: [], hasMore: false };

    const limit = Math.max(1, options?.limit ?? ORDER_HISTORY_PAGE_SIZE);
    const offset = Math.max(0, options?.offset ?? 0);

    const { data, error } = await supabase
      .from('orders')
      .select(CUSTOMER_ORDER_SELECT)
      .eq('user_id', customerId)
      .in('status', ['COMPLETED', 'CANCELLED'])
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + limit); // requests limit + 1 rows for lookahead

    if (error) {
      log.error(`OrderRepository.listPastOrdersForCustomerPage error:`, error.message);
      throw new Error(`Failed to list past orders: ${error.message}`);
    }

    const rows = data || [];
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    return {
      orders: pageRows.map((row) => this.mapRowToOrder(row)),
      hasMore,
    };
  }

  public static async listByCustomer(customerId: string): Promise<Order[]> {
    return this.listOrdersForCustomer(customerId);
  }

  public static async listOrdersForRestaurant(
    restaurantId: string,
    status?: OrderStatus
  ): Promise<Order[]> {
    if (!isSupabaseConfigured()) return [];

    let query = supabase
      .from('orders')
      .select('*, order_items(*), restaurants(name), restaurant_branches(contact_phone)')
      .eq('restaurant_id', restaurantId);

    if (status) {
      query = query.eq('status', status);
    }

    const { data, error } = await query.order('created_at', { ascending: false });
    if (error) {
      log.error(`OrderRepository.listOrdersForRestaurant error:`, error.message);
      throw new Error(`Failed to list restaurant orders: ${error.message}`);
    }

    return (data || []).map((row) => this.mapRowToOrder(row));
  }

  public static async listAll(options?: { status?: OrderStatus; limit?: number }): Promise<Order[]> {
    if (!isSupabaseConfigured()) return [];

    let query = supabase.from('orders').select('*, order_items(*), restaurants(name), restaurant_branches(contact_phone)');
    if (options?.status) {
      query = query.eq('status', options.status);
    }
    const { data, error } = await query
      .order('created_at', { ascending: false })
      .limit(options?.limit || 100);

    if (error) {
      log.error('OrderRepository.listAll error:', error.message);
      return [];
    }

    return (data || []).map((row) => this.mapRowToOrder(row));
  }

  public static async transitionRestaurantOrder(
    orderId: string,
    nextStatus: OrderStatus,
    cancellationReason?: string,
    estimatedPrepMinutes?: number,
    cancellationReasonCode?: string
  ): Promise<Order> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    // Map REJECTED to canonical CANCELLED
    const canonicalStatus = (nextStatus === 'REJECTED' ? 'CANCELLED' : nextStatus) as OrderStatus;
    const isCancelOrReject = canonicalStatus === 'CANCELLED' || nextStatus === 'REJECTED';
    const resolvedCode = isCancelOrReject
      ? cancellationReasonCode ||
        (cancellationReason?.toLowerCase().includes('sold out')
          ? 'ITEM_SOLD_OUT'
          : cancellationReason?.toLowerCase().includes('busy')
          ? 'KITCHEN_TOO_BUSY'
          : cancellationReason?.toLowerCase().includes('closing')
          ? 'CLOSING_SOON'
          : cancellationReason?.toLowerCase().includes('outside')
          ? 'OUTSIDE_DELIVERY_AREA'
          : cancellationReason?.toLowerCase().includes('note')
          ? 'CANNOT_FULFIL_NOTE'
          : 'OTHER')
      : null;

    const { data: rpcResult, error: rpcError } = await supabase.rpc('transition_restaurant_order', {
      p_order_id: orderId,
      p_next_status: canonicalStatus,
      p_cancellation_reason: cancellationReason || null,
      p_estimated_prep_minutes: estimatedPrepMinutes || null,
      p_cancellation_reason_code: resolvedCode,
    });

    if (rpcError) {
      log.error(`OrderRepository.transitionRestaurantOrder(${orderId}) error:`, rpcError.message);
      throw new Error(`Failed to transition order status: ${rpcError.message}`);
    }

    // Refetch the full authoritative order including items and restaurant metadata
    const refreshed = await this.getOrderById(orderId);
    if (!refreshed) {
      throw new Error(`Order ${orderId} not found after transition.`);
    }

    if (refreshed.customerId) {
      void (async () => {
        try {
          const isCustomMeal = Boolean(refreshed.customMealRequestId);
          let titleEn = `Order ${canonicalStatus}`;
          let titleSw = `Agizo ${canonicalStatus}`;
          let msgEn = `${refreshed.restaurantName || 'The restaurant'} updated your order status to ${canonicalStatus}.`;
          let msgSw = `${refreshed.restaurantName || 'Mkahawa'} umesasisha hali ya agizo lako kuwa ${canonicalStatus}.`;

          if (canonicalStatus === 'ACCEPTED') {
            titleEn = isCustomMeal ? 'Custom Meal Accepted!' : 'Order Accepted!';
            titleSw = isCustomMeal ? 'Chakula Maalum Kimekubaliwa!' : 'Agizo Limekubaliwa!';
            msgEn = isCustomMeal
              ? `${refreshed.restaurantName || 'The kitchen'} has accepted your custom meal and will start preparation shortly.`
              : `${refreshed.restaurantName || 'The restaurant'} has accepted your order (${refreshed.orderNumber}).`;
            msgSw = isCustomMeal
              ? `${refreshed.restaurantName || 'Jiko'} limekubali ombi lako la chakula maalum na litaanza maandalizi punde.`
              : `${refreshed.restaurantName || 'Mkahawa'} umekubali agizo lako (${refreshed.orderNumber}).`;
          } else if (canonicalStatus === 'PREPARING') {
            titleEn = isCustomMeal ? 'Custom Meal in Preparation!' : 'Order in Preparation!';
            titleSw = isCustomMeal ? 'Chakula Maalum Kinatayarishwa!' : 'Agizo Linatayarishwa!';
            msgEn = isCustomMeal
              ? `Great news! ${refreshed.restaurantName || 'The kitchen'} is now preparing your custom meal!`
              : `Great news! ${refreshed.restaurantName || 'The kitchen'} is now preparing your order (${refreshed.orderNumber})!`;
            msgSw = isCustomMeal
              ? `Habari njema! ${refreshed.restaurantName || 'Jiko'} sasa linatayarisha chakula chako maalum!`
              : `Habari njema! ${refreshed.restaurantName || 'Jiko'} sasa linatayarisha agizo lako (${refreshed.orderNumber})!`;
          } else if (canonicalStatus === 'READY') {
            titleEn = isCustomMeal ? 'Custom Meal Ready!' : 'Order Ready!';
            titleSw = isCustomMeal ? 'Chakula Maalum Liko Tayari!' : 'Agizo Liko Tayari!';
            msgEn = `${refreshed.restaurantName || 'The restaurant'} marked your order as ready!`;
            msgSw = `${refreshed.restaurantName || 'Mkahawa'} umeweka agizo lako tayari!`;
          }

          await NotificationService.sendNotification({
            userId: refreshed.customerId,
            orderId: refreshed.id,
            restaurantId: refreshed.restaurantId,
            type: 'ORDER_STATUS_CHANGED',
            category: 'ORDER',
            titleEn,
            titleSw,
            messageEn: msgEn,
            messageSw: msgSw,
          });
        } catch (notifErr) {
          log.warn('[OrderRepository] Failed to send customer transition notification:', notifErr);
        }
      })();
    }

    return refreshed;
  }

  public static async updateStatus(
    orderId: string,
    status: OrderStatus,
    cancellationReason?: string,
    estimatedPrepMinutes?: number
  ): Promise<Order> {
    return this.transitionRestaurantOrder(orderId, status, cancellationReason, estimatedPrepMinutes);
  }

  /**
   * Authoritative customer-initiated order cancellation for pending orders.
   */
  public static async cancelCustomerOrder(
    orderId: string,
    reason: string = 'Cancelled by customer'
  ): Promise<{
    success: boolean;
    status: OrderStatus;
    orderId: string;
    refundRequestId?: string | null;
    refundStatus?: string | null;
  }> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    const { data, error } = await supabase.rpc('cancel_customer_order_secure', {
      p_order_id: orderId,
      p_cancellation_reason: reason,
    });

    if (error) {
      log.error(`OrderRepository.cancelCustomerOrder(${orderId}) error:`, error.message);
      throw new Error(error.message);
    }

    return {
      success: Boolean(data?.success),
      status: (data?.status || 'CANCELLED') as OrderStatus,
      orderId: data?.order_id || orderId,
      refundRequestId: data?.refund_request_id || null,
      refundStatus: data?.refund_status || null,
    };
  }

  /**
   * Records an append-only operational timeline event for an order (received, viewed, accepted, prep, ready, etc.).
   */
  public static async recordOperationalEvent(
    orderId: string,
    eventType: string,
    reasonCode?: string | null,
    details: Record<string, any> = {}
  ): Promise<{ success: boolean; orderId: string; eventType: string }> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }

    const { data, error } = await supabase.rpc('record_order_operational_event_secure', {
      p_order_id: orderId,
      p_event_type: eventType,
      p_reason_code: reasonCode || null,
      p_details: details,
    });

    if (error) {
      log.error(`OrderRepository.recordOperationalEvent error:`, error.message);
      throw new Error(`Failed to record operational event: ${error.message}`);
    }

    return {
      success: data?.success ?? true,
      orderId: data?.order_id ?? orderId,
      eventType: data?.event_type ?? eventType,
    };
  }

  /**
   * Retrieves full operational event timeline for an order.
   */
  public static async getOperationalEvents(orderId: string): Promise<OrderOperationalEvent[]> {
    if (!isSupabaseConfigured()) return [];

    const { data, error } = await supabase
      .from('order_operational_events')
      .select('*')
      .eq('order_id', orderId)
      .order('created_at', { ascending: true });

    if (error) {
      log.error(`OrderRepository.getOperationalEvents(${orderId}) error:`, error.message);
      throw new Error(`Failed to load order operational events: ${error.message}`);
    }

    return (data || []).map((row: any) => ({
      id: row.id,
      orderId: row.order_id,
      restaurantId: row.restaurant_id,
      branchId: row.branch_id,
      eventType: row.event_type,
      actorUserId: row.actor_user_id,
      actorRole: row.actor_role,
      reasonCode: row.reason_code,
      eventDetails: row.event_details || {},
      createdAt: row.created_at,
    }));
  }

  public static async getOrderRefundStatus(orderId: string): Promise<{
    id?: string;
    status: string;
    amountTzs: number;
    requestedAt?: string;
    approvedAt?: string;
    sentToProviderAt?: string;
    confirmedAt?: string;
    providerRefundReference?: string;
    failureReason?: string;
    expectedArrivalHours: number;
    updatedAt?: string;
  } | null> {
    if (!isSupabaseConfigured()) return null;
    const { data, error } = await supabase.rpc('get_order_refund_status', {
      p_order_id: orderId,
    });
    if (error || !data) return null;
    return {
      id: data.id ? String(data.id) : undefined,
      status: String(data.status),
      amountTzs: Number(data.amount_tzs || 0),
      requestedAt: data.requested_at ? String(data.requested_at) : undefined,
      approvedAt: data.approved_at ? String(data.approved_at) : undefined,
      sentToProviderAt: data.sent_to_provider_at ? String(data.sent_to_provider_at) : undefined,
      confirmedAt: data.confirmed_at ? String(data.confirmed_at) : undefined,
      providerRefundReference: data.provider_refund_reference ? String(data.provider_refund_reference) : undefined,
      failureReason: data.failure_reason ? String(data.failure_reason) : undefined,
      expectedArrivalHours: Number(data.expected_arrival_hours ?? 24),
      updatedAt: data.updated_at ? String(data.updated_at) : undefined,
    };
  }

  public static async remindRestaurant(orderId: string): Promise<{
    reminderId: string;
    reminderCount: number;
    remainingReminders: number;
    stage: string;
  }> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }
    const { data, error } = await supabase.rpc('remind_restaurant_secure', {
      p_order_id: orderId,
    });
    if (error) {
      throw new Error(error.message);
    }
    return {
      reminderId: String((data as any)?.reminder_id || ''),
      reminderCount: Number((data as any)?.reminder_count || 1),
      remainingReminders: Number((data as any)?.remaining_reminders ?? 0),
      stage: String((data as any)?.stage || 'WAITING_ACCEPT'),
    };
  }

  public static async replyToOrderReminder(
    orderId: string,
    replyCode: 'COOKING_5_MIN' | 'READY_COMING_NOW' | 'SORRY_SMALL_DELAY'
  ): Promise<{ success: boolean }> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase client is not configured.');
    }
    const { error } = await supabase.rpc('reply_to_order_reminder_secure', {
      p_order_id: orderId,
      p_reply_code: replyCode,
    });
    if (error) {
      throw new Error(error.message);
    }
    return { success: true };
  }
}

