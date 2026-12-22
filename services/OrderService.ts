import { log } from '../lib/log';
import { OrderRepository } from '../repositories/orders.repository';
import { CustomMealRepository } from '../repositories/customMeals.repository';
import { NotificationRepository } from '../repositories/notifications.repository';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { runtimeConfig } from '../lib/runtimeConfig';
import { Order, OrderItem, OrderStatus, CustomMealRequest } from '../types/domain';
import { RealtimeEventEngine } from '../db/realtime/eventEngine';
import { MloHubDB } from '../db';
import { computeServiceFeeTzs, DEFAULT_FEE_RULES, PublicFeeRules } from '../config/platformFees';

export interface SubmitMenuOrderDTO {
  userId: string;
  customerName?: string;
  customerPhone?: string;
  restaurantId: string;
  branchId: string;
  items: {
    menuItemId: string;
    name: string;
    unitPriceTzs: number;
    quantity: number;
    totalPriceTzs: number;
    selected_modifiers?: { group_id: string; option_ids: string[] }[] | any;
    selectedModifiers?: any;
    special_instructions?: string;
  }[];
  diningOption: 'Delivery' | 'Dine-In' | 'Takeaway';
  deliveryAddress?: string;
  deliveryZoneId?: string;
  deliveryQuoteId?: string;
  specialInstructions?: string;
  idempotencyKey?: string;
  expectedTotalTzs?: number;
  promotionCode?: string | null;
  dropoffPreference?: 'HAND_TO_ME' | 'MEET_AT_GATE' | 'LEAVE_AT_DOOR' | null;
  wantsUtensils?: boolean;
}

export interface SubmitCustomOrderDTO {
  userId: string;
  customerName?: string;
  customerPhone?: string;
  dishName: string;
  restaurantName?: string;
  targetRestaurantId?: string;
  specialInstructions: string;
  budgetTzs: number;
  servingsCount: string;
  diningOption: 'Delivery' | 'Dine-In' | 'Takeaway';
  neighborhood?: string;
}

export interface OrderQuote {
  subtotalTzs: number;
  deliveryFeeTzs: number;
  serviceFeeTzs: number;
  totalTzs: number;
  currency: 'TZS';
  fulfillmentType: 'Delivery' | 'Dine-In' | 'Takeaway';
  itemCount: number;
}

export class OrderService {
  /**
   * Authoritative order quote calculation.
   * Ensures client UI previews use the exact same pricing and fee logic as create_order_secure.
   */
  public static quoteOrder(params: {
    items: { unitPriceTzs: number; quantity: number }[];
    diningOption: 'Delivery' | 'Dine-In' | 'Takeaway';
    deliveryFeeTzs?: number;
    serviceFeeTzs?: number;
    feeRules?: PublicFeeRules;
  }): OrderQuote {
    const subtotalTzs = params.items.reduce((sum, item) => sum + item.unitPriceTzs * item.quantity, 0);
    const serviceFeeTzs = params.serviceFeeTzs !== undefined
      ? params.serviceFeeTzs
      : computeServiceFeeTzs(subtotalTzs, params.diningOption, params.feeRules ?? DEFAULT_FEE_RULES);
    const deliveryFeeTzs = params.diningOption === 'Delivery' ? (params.deliveryFeeTzs ?? 0) : 0;
    const totalTzs = subtotalTzs + serviceFeeTzs + deliveryFeeTzs;
    const itemCount = params.items.reduce((sum, item) => sum + item.quantity, 0);

    return {
      subtotalTzs,
      deliveryFeeTzs,
      serviceFeeTzs,
      totalTzs,
      currency: 'TZS',
      fulfillmentType: params.diningOption,
      itemCount,
    };
  }
  /**
   * Submit a standard menu order with line-item snapshots
   */
  public static async submitStandardMenuOrder(dto: SubmitMenuOrderDTO): Promise<Order> {
    // 1. Strict Validation
    if (!dto.branchId || !dto.branchId.trim()) {
      throw new Error('A valid restaurant branch is required to place this order.');
    }
    if (!dto.restaurantId || !dto.restaurantId.trim()) {
      throw new Error('A valid restaurant ID is required.');
    }
    if (!dto.items || dto.items.length === 0) {
      throw new Error('Order must contain at least one item.');
    }
    for (const item of dto.items) {
      if (!item.menuItemId || !item.menuItemId.trim()) {
        throw new Error(`Item "${item.name}" is missing a canonical menuItemId.`);
      }
      if (item.quantity <= 0) {
        throw new Error(`Item "${item.name}" has an invalid quantity.`);
      }
    }
    if (dto.diningOption === 'Delivery') {
      if (!dto.deliveryAddress || !dto.deliveryAddress.trim()) {
        throw new Error('A valid delivery address is required for delivery orders.');
      }
      if ((!dto.deliveryQuoteId || !dto.deliveryQuoteId.trim()) && (!dto.deliveryZoneId || !dto.deliveryZoneId.trim())) {
        throw new Error('A valid delivery quote or delivery zone is required for delivery orders.');
      }
    }

    const orderNumber = `MLO-${Date.now().toString().slice(-4)}`;

    if (isSupabaseConfigured()) {
      const orderData: Partial<Order> & { idempotencyKey?: string } = {
        customerId: dto.userId,
        restaurantId: dto.restaurantId,
        branchId: dto.branchId,
        deliveryZoneId: dto.diningOption === 'Delivery' ? dto.deliveryZoneId : undefined,
        deliveryQuoteId: dto.diningOption === 'Delivery' ? dto.deliveryQuoteId : undefined,
        orderNumber,
        status: 'PENDING',
        paymentStatus: 'PENDING',
        fulfillmentType: dto.diningOption,
        deliveryAddress: dto.diningOption === 'Delivery' ? dto.deliveryAddress?.trim() : undefined,
        specialInstructions: dto.specialInstructions?.trim() || undefined,
        idempotencyKey: dto.idempotencyKey?.trim() || undefined,
        expectedTotalTzs: dto.expectedTotalTzs,
        promotionCode: dto.promotionCode?.trim() || null,
        dropoffPreference: dto.diningOption === 'Delivery' ? (dto.dropoffPreference || null) : null,
        wantsUtensils: Boolean(dto.wantsUtensils),
      } as any;

      const itemsData: (Partial<OrderItem> & { selectedModifiers?: any; selected_modifiers?: any })[] = dto.items.map((it) => ({
        menuItemId: it.menuItemId,
        itemNameSnapshot: it.name,
        priceSnapshot: it.unitPriceTzs,
        quantity: it.quantity,
        subtotal: it.totalPriceTzs,
        specialNotes: it.special_instructions,
        selected_modifiers: it.selected_modifiers || it.selectedModifiers || null,
        selectedModifiers: it.selectedModifiers || it.selected_modifiers || null,
      }));

      // Persisted order MUST be priced authoritatively by create_order_secure RPC via OrderRepository
      const createdOrder = await OrderRepository.createOrder(orderData, itemsData);

      // In-app notifications
      try {
        await NotificationRepository.createNotification({
          userId: dto.userId,
          type: 'order',
          category: 'ORDER',
          titleEn: `Order #${createdOrder.orderNumber || orderNumber} Placed!`,
          titleSw: `Agizo #${createdOrder.orderNumber || orderNumber} Limewekwa!`,
          messageEn: `Your order has been submitted and is awaiting payment.`,
          messageSw: `Agizo lako limewekwa na linasubiri malipo.`,
          orderId: createdOrder.id,
          restaurantId: dto.restaurantId,
        });

        // Also notify restaurant owner
        try {
          const { data: restaurant } = await supabase
            .from('restaurants')
            .select('id, name, owner_id')
            .eq('id', dto.restaurantId)
            .maybeSingle();

          const restOwnerId = restaurant?.owner_id || (restaurant as any)?.owner_user_id;
          if (restOwnerId && restOwnerId !== dto.userId) {
            await NotificationRepository.createNotification({
              userId: restOwnerId,
              restaurantId: dto.restaurantId,
              orderId: createdOrder.id,
              type: 'NEW_ORDER',
              category: 'ORDER',
              titleEn: `New Order #${createdOrder.orderNumber || orderNumber}!`,
              titleSw: `Agizo Jipya #${createdOrder.orderNumber || orderNumber}!`,
              messageEn: `New order received for ${dto.diningOption} (${itemsData.length} items). Tap to manage.`,
              messageSw: `Agizo jipya limepokelewa la ${dto.diningOption} (vyakula ${itemsData.length}). Gusa ili kuhudumia.`,
            });
          }
        } catch (rNotifErr) {
          log.warn('Failed to notify restaurant owner in OrderService:', rNotifErr);
        }
      } catch (err) {
        log.warn('Failed to send notification in OrderService:', err);
      }

      RealtimeEventEngine.publish(`orders:customer:${dto.userId}`, {
        eventType: 'NEW_ORDER_PLACED',
        orderId: createdOrder.id,
        customerId: dto.userId,
        restaurantId: dto.restaurantId,
        data: { order: createdOrder },
      });
      RealtimeEventEngine.publish(`orders:restaurant:${dto.restaurantId}`, {
        eventType: 'NEW_ORDER_PLACED',
        orderId: createdOrder.id,
        customerId: dto.userId,
        restaurantId: dto.restaurantId,
        data: { order: createdOrder },
      });

      // Return server-priced canonical order directly
      return createdOrder;
    }

    // Fail closed if local data fallbacks are not permitted
    if (!runtimeConfig.allowLocalDataFallbacks) {
      throw new Error('Supabase client is not configured and local data fallbacks are disabled.');
    }

    // Mock / Offline Fallback for automated tests
    const TEST_ONLY_PROVISIONAL_DELIVERY_FEE = 2500;
    const subtotal = dto.items.reduce((sum, item) => sum + item.totalPriceTzs, 0);
    const serviceFee = computeServiceFeeTzs(subtotal, dto.diningOption, DEFAULT_FEE_RULES);
    const deliveryFee = dto.diningOption === 'Delivery' ? TEST_ONLY_PROVISIONAL_DELIVERY_FEE : 0;
    const totalTzs = subtotal + serviceFee + deliveryFee;

    const itemsSummary = dto.items.map((i) => `${i.quantity}x ${i.name}`).join(', ');
    await MloHubDB.init();
    const mockOrder = await MloHubDB.customOrders.create({
      userId: dto.userId,
      dishName: itemsSummary,
      restaurantName: 'Restaurant',
      targetRestaurantId: dto.restaurantId,
      specialInstructions: dto.specialInstructions || '',
      budgetTzs: totalTzs,
      servingsCount: `${dto.items.reduce((s, i) => s + i.quantity, 0)} Items`,
      diningOption: dto.diningOption,
      status: 'Pending Confirmation',
      statusMessageEn: `Order #${orderNumber} submitted.`,
      statusMessageSw: `Agizo #${orderNumber} limetumwa.`,
      paymentStatus: 'UNPAID',
    });

    return {
      id: mockOrder.id,
      orderNumber,
      customerId: dto.userId,
      restaurantId: dto.restaurantId,
      branchId: dto.branchId,
      deliveryZoneId: dto.diningOption === 'Delivery' ? dto.deliveryZoneId : undefined,
      status: 'PENDING',
      paymentStatus: 'PENDING',
      subtotalTzs: subtotal,
      serviceFeeTzs: serviceFee,
      deliveryFeeTzs: deliveryFee,
      totalTzs,
      currency: 'TZS',
      fulfillmentType: dto.diningOption,
      deliveryAddress: dto.deliveryAddress,
      specialInstructions: dto.specialInstructions,
      estimatedPrepMinutes: 25,
      createdAt: mockOrder.createdAt,
      updatedAt: mockOrder.updatedAt,
      items: dto.items.map((it, idx) => ({
        id: `mock-item-${idx}`,
        orderId: mockOrder.id,
        menuItemId: it.menuItemId,
        itemNameSnapshot: it.name,
        priceSnapshot: it.unitPriceTzs,
        quantity: it.quantity,
        subtotal: it.totalPriceTzs,
        specialNotes: it.special_instructions,
        selectedModifiers: it.selectedModifiers || it.selected_modifiers || [],
        createdAt: mockOrder.createdAt,
      })),
    };
  }

  /**
   * Submit an advance custom meal request
   */
  public static async submitCustomMealRequest(dto: SubmitCustomOrderDTO): Promise<CustomMealRequest> {
    const orderNumber = `MLO-${Date.now().toString().slice(-4)}`;

    if (isSupabaseConfigured()) {
      const requestData: Partial<CustomMealRequest> = {
        orderNumber,
        customerId: dto.userId,
        title: dto.dishName,
        dishName: dto.dishName,
        specialInstructions: dto.specialInstructions,
        description: dto.specialInstructions,
        budgetTzs: dto.budgetTzs,
        servings: dto.servingsCount,
        servingsCount: dto.servingsCount,
        diningOption: dto.diningOption,
        deliveryLocation: dto.neighborhood || undefined,
        status: 'PENDING',
      };

      const created = await CustomMealRepository.createRequest(requestData);

      try {
        await NotificationRepository.createNotification({
          userId: dto.userId,
          type: 'order',
          category: 'ORDER',
          titleEn: `Custom Meal #${orderNumber} Submitted!`,
          titleSw: `Ombi la Chakula #${orderNumber} Limetumwa!`,
          messageEn: `Your request for ${dto.dishName} has been broadcast to qualified local kitchens.`,
          messageSw: `Ombi lako la ${dto.dishName} limetumwa kwa jikoni zilizoidhinishwa.`,
        });
      } catch (err) {
        log.warn('Failed to send notification:', err);
      }

      RealtimeEventEngine.publish(`orders:customer:${dto.userId}`, {
        eventType: 'NEW_ORDER_PLACED',
        orderId: created.id,
        customerId: dto.userId,
        data: { request: created },
      });

      return created;
    }

    if (!runtimeConfig.allowLocalDataFallbacks) {
      throw new Error('Supabase client is not configured and local data fallbacks are disabled.');
    }

    // Mock fallback
    await MloHubDB.init();
    const mockReq = await MloHubDB.customOrders.create({
      userId: dto.userId,
      dishName: dto.dishName,
      restaurantName: dto.restaurantName || 'Restaurant',
      targetRestaurantId: dto.targetRestaurantId || '',
      specialInstructions: dto.specialInstructions,
      budgetTzs: dto.budgetTzs,
      servingsCount: dto.servingsCount,
      diningOption: dto.diningOption,
      status: 'Pending Confirmation',
      statusMessageEn: 'Submitted to kitchen.',
      statusMessageSw: 'Imetumwa jikoni.',
      paymentStatus: 'UNPAID',
    });

    return {
      id: mockReq.id,
      orderNumber,
      customerId: dto.userId,
      title: dto.dishName,
      dishName: dto.dishName,
      specialInstructions: dto.specialInstructions,
      description: dto.specialInstructions,
      budgetTzs: dto.budgetTzs,
      servings: dto.servingsCount,
      servingsCount: dto.servingsCount,
      diningOption: dto.diningOption,
      status: 'PENDING',
      createdAt: mockReq.createdAt,
      updatedAt: mockReq.updatedAt,
    };
  }

  /**
   * Restaurant accepts order
   */
  public static async acceptOrder(orderId: string, prepMinutes: number = 25): Promise<Order | null> {
    if (isSupabaseConfigured()) {
      const updated = await OrderRepository.updateStatus(orderId, 'ACCEPTED');
      RealtimeEventEngine.publish(`orders:customer:${updated.customerId}`, {
        eventType: 'ORDER_CONFIRMED',
        orderId: updated.id,
        customerId: updated.customerId,
        data: { order: updated, prepMinutes },
      });
      return updated;
    }

    await MloHubDB.init();
    const existing = MloHubDB.customOrders.getById(orderId);
    if (!existing) return null;
    await MloHubDB.customOrders.update(orderId, { status: 'Confirmed' });
    return null;
  }

  /**
   * Update order fulfillment status (CONFIRMED -> PREPARING -> READY -> COMPLETED)
   */
  public static async updateFulfillmentStatus(
    orderId: string,
    status: OrderStatus,
    reason?: string
  ): Promise<Order | null> {
    if (isSupabaseConfigured()) {
      const updated = await OrderRepository.updateStatus(orderId, status, reason);
      RealtimeEventEngine.publish(`orders:customer:${updated.customerId}`, {
        eventType: 'STATUS_UPDATED',
        orderId: updated.id,
        customerId: updated.customerId,
        data: { order: updated, status },
      });
      return updated;
    }
    return null;
  }

  /**
   * List customer orders
   */
  public static async listCustomerOrders(customerId: string): Promise<Order[]> {
    if (isSupabaseConfigured()) {
      return OrderRepository.listOrdersForCustomer(customerId);
    }
    return [];
  }

  /**
   * List restaurant orders
   */
  public static async listRestaurantOrders(restaurantId: string, status?: OrderStatus): Promise<Order[]> {
    if (isSupabaseConfigured()) {
      return OrderRepository.listOrdersForRestaurant(restaurantId, status);
    }
    return [];
  }

  /**
   * Get single order by ID
   */
  public static async getOrderById(orderId: string): Promise<Order | null> {
    if (isSupabaseConfigured()) {
      return OrderRepository.getOrderById(orderId);
    }
    return null;
  }
}
