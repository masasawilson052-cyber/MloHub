import { supabase } from '../lib/supabase';

export interface CashEligibilityResult {
  eligible: boolean;
  reason_code: string;
  customer_blocked: boolean;
  incidents_count?: number;
  blocked_reason_en?: string;
  blocked_reason_sw?: string;
  max_order_tzs?: number;
  cash_service_fee_enabled?: boolean;
}

export interface AdminCashReport {
  settings: {
    cash_enabled: boolean;
    cash_service_fee_enabled: boolean;
    cash_auto_eligible_min_orders: number;
    cash_max_order_tzs: number;
    cash_max_owed_tzs: number;
    cash_max_owed_days: number;
    settlement_engine: 'V1' | 'V2';
  };
  daily: {
    day: string;
    total_orders: number;
    completed_orders: number;
    refused_or_noshow: number;
    completed_cash_tzs: number;
  }[];
  by_restaurant: {
    restaurant_id: string;
    restaurant_name: string;
    cash_approved_by_admin: boolean;
    cash_suspended_for_debt: boolean;
    total_orders: number;
    completed_orders: number;
    completed_cash_tzs: number;
  }[];
  receivables_ageing: {
    bucket_0_7_tzs: number;
    bucket_8_14_tzs: number;
    bucket_15_30_tzs: number;
    bucket_30_plus_tzs: number;
  };
  incidents: {
    id: string;
    order_id: string;
    customer_user_id: string;
    restaurant_id: string;
    restaurant_name: string;
    reason_code: string;
    note: string;
    reported_at: string;
    admin_waived: boolean;
    admin_note: string | null;
  }[];
}

export const CashOnDeliveryRepository = {
  async checkEligibility(branchId: string, totalTzs?: number): Promise<CashEligibilityResult> {
    const { data, error } = await supabase.rpc('check_cash_eligibility', {
      p_branch_id: branchId,
      p_total_tzs: totalTzs ?? null,
    });
    if (error) throw error;
    return data as CashEligibilityResult;
  },

  async confirmCashReceived(orderId: string, amountTzs: number): Promise<{
    success: boolean;
    disputed?: boolean;
    dispute_id?: string;
    receivable_posted_tzs?: number;
  }> {
    const { data, error } = await supabase.rpc('confirm_cash_received_secure', {
      p_order_id: orderId,
      p_amount_tzs: amountTzs,
    });
    if (error) throw error;
    return data as { success: boolean; disputed?: boolean; dispute_id?: string; receivable_posted_tzs?: number };
  },

  async cancelCashOrderByCustomer(orderId: string, reason?: string): Promise<{ success: boolean }> {
    const { data, error } = await supabase.rpc('cancel_cash_order_by_customer_secure', {
      p_order_id: orderId,
      p_reason: reason ?? null,
    });
    if (error) throw error;
    return data as { success: boolean };
  },

  async setBranchOptIn(branchId: string, enabled: boolean, acceptAgreement = false): Promise<{ success: boolean }> {
    const { data, error } = await supabase.rpc('set_branch_cash_opt_in_secure', {
      p_branch_id: branchId,
      p_enabled: enabled,
      p_accept_agreement: acceptAgreement,
    });
    if (error) throw error;
    return data as { success: boolean };
  },

  async updatePlatformSettings(params: {
    cashEnabled?: boolean;
    cashServiceFeeEnabled?: boolean;
    maxOrderTzs?: number;
    maxOwedTzs?: number;
    maxOwedDays?: number;
    reason: string;
  }): Promise<{ success: boolean }> {
    const { data, error } = await supabase.rpc('update_platform_cash_settings_secure', {
      p_cash_enabled: params.cashEnabled ?? null,
      p_cash_service_fee_enabled: params.cashServiceFeeEnabled ?? null,
      p_max_order_tzs: params.maxOrderTzs ?? null,
      p_max_owed_tzs: params.maxOwedTzs ?? null,
      p_max_owed_days: params.maxOwedDays ?? null,
      p_reason: params.reason,
    });
    if (error) throw error;
    return data as { success: boolean };
  },

  async setRestaurantApproval(restaurantId: string, approved: boolean, reason: string): Promise<{ success: boolean }> {
    const { data, error } = await supabase.rpc('set_restaurant_cash_approval_secure', {
      p_restaurant_id: restaurantId,
      p_approved: approved,
      p_reason: reason,
    });
    if (error) throw error;
    return data as { success: boolean };
  },

  async waiveIncident(incidentId: string, note: string): Promise<{ success: boolean }> {
    const { data, error } = await supabase.rpc('admin_waive_cash_incident_secure', {
      p_incident_id: incidentId,
      p_note: note,
    });
    if (error) throw error;
    return data as { success: boolean };
  },

  async getAdminReport(days = 30): Promise<AdminCashReport> {
    const { data, error } = await supabase.rpc('get_admin_cash_report', { p_days: days });
    if (error) throw error;
    return data as AdminCashReport;
  },

  async initiateCommissionSettlementPayment(params: {
    restaurantId: string;
    amountTzs: number;
    phoneNumber: string;
    paymentMethod: 'M_PESA' | 'AIRTEL_MONEY' | 'MIXX_BY_YAS' | 'HALOPESA';
  }): Promise<Record<string, unknown>> {
    const { data, error } = await supabase.functions.invoke('create-payment', {
      body: {
        payment_type: 'COMMISSION_SETTLEMENT',
        restaurant_id: params.restaurantId,
        amount_tzs: params.amountTzs,
        phone_number: params.phoneNumber,
        payment_method: params.paymentMethod,
        idempotency_key: `comm_settle:${params.restaurantId}:${Date.now()}`,
      },
    });
    if (error) throw error;
    return (data || {}) as Record<string, unknown>;
  },
};
