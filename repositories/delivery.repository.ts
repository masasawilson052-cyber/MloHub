import { supabase } from '../lib/supabase';

export interface AssignedDeliveryOrder {
  orderId: string;
  orderNumber: string;
  customerFirstName: string;
  customerPhoneMasked: string | null;
  deliveryAddress: string | null;
  landmark: string | null;
  deliveryLat: number | null;
  deliveryLng: number | null;
  itemsCount: number;
  paymentMethod: string;
  amountToCollectTzs: number;
  requiresHandoffCode: boolean;
  handoffLocked: boolean;
  deliveryArrivedAt: string | null;
  status: string;
  outForDeliveryAt: string | null;
}

export interface CustomerDeliveryInfo {
  orderId: string;
  driverFirstName: string | null;
  driverPhoneMasked: string | null;
  deliveryArrivedAt: string | null;
  requiresHandoffCode: boolean;
  handoffLocked: boolean;
  handoffVerified: boolean | null;
  handoffCode: string | null;
  amountToCollectTzs: number;
}

export interface CompleteDeliveryResult {
  success: boolean;
  errorCode?: string;
  locked?: boolean;
  attempts?: number;
  attemptsRemaining?: number;
  handoffVerified?: boolean;
  supportCaseId?: string;
}

export const DeliveryRepository = {
  async listAssignedOrders(): Promise<AssignedDeliveryOrder[]> {
    const { data, error } = await supabase.rpc('get_delivery_member_orders_secure');
    if (error) throw new Error(error.message);
    const rows = Array.isArray(data) ? data : [];
    return rows.map((r: any) => ({
      orderId: String(r.order_id),
      orderNumber: String(r.order_number),
      customerFirstName: String(r.customer_first_name || 'Customer'),
      customerPhoneMasked: r.customer_phone_masked ?? null,
      deliveryAddress: r.delivery_address ?? null,
      landmark: r.landmark ?? null,
      deliveryLat: typeof r.delivery_lat === 'number' ? r.delivery_lat : null,
      deliveryLng: typeof r.delivery_lng === 'number' ? r.delivery_lng : null,
      itemsCount: Number(r.items_count || 0),
      paymentMethod: String(r.payment_method || ''),
      amountToCollectTzs: Number(r.amount_to_collect_tzs || 0),
      requiresHandoffCode: Boolean(r.requires_handoff_code),
      handoffLocked: Boolean(r.handoff_locked),
      deliveryArrivedAt: r.delivery_arrived_at ?? null,
      status: String(r.status),
      outForDeliveryAt: r.out_for_delivery_at ?? null,
    }));
  },

  async assignDeliveryMember(orderId: string, deliveryMemberId: string | null): Promise<void> {
    const { error } = await supabase.rpc('assign_delivery_member_secure', {
      p_order_id: orderId,
      p_delivery_member_id: deliveryMemberId,
    });
    if (error) throw new Error(error.message);
  },

  async markArrived(orderId: string): Promise<string | null> {
    const { data, error } = await supabase.rpc('mark_delivery_arrived_secure', {
      p_order_id: orderId,
    });
    if (error) throw new Error(error.message);
    return (data as { delivery_arrived_at?: string } | null)?.delivery_arrived_at ?? null;
  },

  async completeDelivery(params: {
    orderId: string;
    code?: string;
    unverifiedPhotoUrl?: string;
    unverifiedNote?: string;
    cashCollectedTzs?: number;
  }): Promise<CompleteDeliveryResult> {
    const { data, error } = await supabase.rpc('complete_delivery_secure', {
      p_order_id: params.orderId,
      p_code: params.code ?? null,
      p_unverified_photo_url: params.unverifiedPhotoUrl ?? null,
      p_unverified_note: params.unverifiedNote ?? null,
      p_cash_collected_tzs: params.cashCollectedTzs ?? null,
    });
    if (error) throw new Error(error.message);
    const res = (data || {}) as Record<string, unknown>;
    return {
      success: Boolean(res.success),
      errorCode: typeof res.error_code === 'string' ? res.error_code : undefined,
      locked: Boolean(res.locked),
      attempts: typeof res.attempts === 'number' ? res.attempts : undefined,
      attemptsRemaining: typeof res.attempts_remaining === 'number' ? res.attempts_remaining : undefined,
      handoffVerified: typeof res.handoff_verified === 'boolean' ? res.handoff_verified : undefined,
      supportCaseId: typeof res.support_case_id === 'string' ? res.support_case_id : undefined,
    };
  },

  async getCustomerDeliveryInfo(orderId: string): Promise<CustomerDeliveryInfo | null> {
    const { data, error } = await supabase.rpc('get_customer_delivery_info_secure', {
      p_order_id: orderId,
    });
    if (error || !data) return null;
    const d = data as Record<string, unknown>;
    return {
      orderId: String(d.order_id || orderId),
      driverFirstName: typeof d.driver_first_name === 'string' ? d.driver_first_name : null,
      driverPhoneMasked: typeof d.driver_phone_masked === 'string' ? d.driver_phone_masked : null,
      deliveryArrivedAt: typeof d.delivery_arrived_at === 'string' ? d.delivery_arrived_at : null,
      requiresHandoffCode: Boolean(d.requires_handoff_code),
      handoffLocked: Boolean(d.handoff_locked),
      handoffVerified: typeof d.handoff_verified === 'boolean' ? d.handoff_verified : null,
      handoffCode: typeof d.handoff_code === 'string' ? d.handoff_code : null,
      amountToCollectTzs: Number(d.amount_to_collect_tzs || 0),
    };
  },
};
