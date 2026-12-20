import { supabase } from '../lib/supabase';

export type PayoutSchedule = 'DAILY' | 'WEEKLY';
export type SettlementEngine = 'V1' | 'V2';
export type AdminBalanceSort = 'OWED_TO_MLOHUB' | 'OWED_TO_RESTAURANT' | 'ON_HOLD' | 'NAME';

export interface RestaurantBalance {
  restaurant_id: string;
  currency: string;
  available_tzs: number;
  pending_tzs: number;
  on_hold_tzs: number;
  owed_to_mlohub_tzs: number;
  net_balance_tzs: number;
  payout_schedule: PayoutSchedule;
  payout_weekday: number;
  next_payout_date: string;
  min_payout_amount_tzs: number;
  settlement_engine: SettlementEngine;
  as_of: string;
  definitions: {
    available_en: string;
    available_sw: string;
    pending_en: string;
    pending_sw: string;
    on_hold_en: string;
    on_hold_sw: string;
    owed_en: string;
    owed_sw: string;
  };
}

export interface RestaurantStatementRow {
  id: string;
  occurred_at: string;
  entry_type: string;
  account_type: string;
  direction: 'DEBIT' | 'CREDIT';
  amount_tzs: number;
  signed_amount_tzs: number;
  running_balance_tzs: number;
  entity_type: string;
  entity_id: string;
  order_id: string | null;
  reference_id: string | null;
  description: string | null;
}

export interface RestaurantStatementPage {
  restaurant_id: string;
  currency: string;
  from_at: string;
  to_at: string;
  opening_balance_tzs: number;
  closing_balance_tzs: number;
  has_more: boolean;
  next_cursor_at: string | null;
  next_cursor_id: string | null;
  rows: RestaurantStatementRow[];
}

export interface AdminRestaurantBalanceRow {
  restaurant_id: string;
  restaurant_name: string;
  available_tzs: number;
  pending_tzs: number;
  on_hold_tzs: number;
  owed_to_mlohub_tzs: number;
  net_balance_tzs: number;
  payout_schedule: PayoutSchedule;
  payout_weekday: number;
  next_payout_date: string | null;
}

export interface PendingLedgerAdjustment {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  direction: 'CREDIT_RESTAURANT' | 'DEBIT_RESTAURANT';
  amount_tzs: number;
  reason: string;
  status: string;
  requested_by: string;
  requested_at: string;
}

export interface PendingEngineSwitch {
  id: string;
  from_engine: SettlementEngine;
  to_engine: SettlementEngine;
  reason: string;
  status: string;
  requested_by: string;
  requested_at: string;
}

export interface AdminBalancesPayload {
  active_engine: SettlementEngine;
  min_payout_amount_tzs: number;
  sort: AdminBalanceSort;
  rows: AdminRestaurantBalanceRow[];
  pending_adjustments: PendingLedgerAdjustment[];
  pending_engine_switches: PendingEngineSwitch[];
}

export const RestaurantBalanceRepository = {
  async getBalance(restaurantId: string): Promise<RestaurantBalance> {
    const { data, error } = await supabase.rpc('get_restaurant_balance', {
      p_restaurant_id: restaurantId,
    });
    if (error) throw error;
    return data as RestaurantBalance;
  },

  async getStatement(params: {
    restaurantId: string;
    fromIso?: string;
    toIso?: string;
    cursorAt?: string | null;
    cursorId?: string | null;
    limit?: number;
  }): Promise<RestaurantStatementPage> {
    const { data, error } = await supabase.rpc('get_restaurant_statement', {
      p_restaurant_id: params.restaurantId,
      p_from: params.fromIso ?? null,
      p_to: params.toIso ?? null,
      p_cursor_at: params.cursorAt ?? null,
      p_cursor_id: params.cursorId ?? null,
      p_limit: params.limit ?? 50,
    });
    if (error) throw error;
    return data as RestaurantStatementPage;
  },

  async updatePayoutSchedule(
    restaurantId: string,
    schedule: PayoutSchedule,
    weekday = 2
  ): Promise<{ success: boolean; next_payout_date: string }> {
    const { data, error } = await supabase.rpc('update_restaurant_payout_schedule_secure', {
      p_restaurant_id: restaurantId,
      p_schedule: schedule,
      p_weekday: weekday,
    });
    if (error) throw error;
    return data as { success: boolean; next_payout_date: string };
  },

  async getAdminBalances(
    sort: AdminBalanceSort = 'OWED_TO_MLOHUB',
    limit = 100,
    offset = 0
  ): Promise<AdminBalancesPayload> {
    const { data, error } = await supabase.rpc('get_admin_restaurant_balances', {
      p_sort: sort,
      p_limit: limit,
      p_offset: offset,
    });
    if (error) throw error;
    return data as AdminBalancesPayload;
  },

  async requestAdjustment(params: {
    restaurantId: string;
    direction: 'CREDIT_RESTAURANT' | 'DEBIT_RESTAURANT';
    amountTzs: number;
    reason: string;
  }): Promise<{ success: boolean; adjustment_id: string }> {
    const { data, error } = await supabase.rpc('request_restaurant_adjustment_secure', {
      p_restaurant_id: params.restaurantId,
      p_direction: params.direction,
      p_amount_tzs: params.amountTzs,
      p_reason: params.reason,
    });
    if (error) throw error;
    return data as { success: boolean; adjustment_id: string };
  },

  async approveAdjustment(
    adjustmentId: string,
    approve = true,
    rejectionReason?: string
  ): Promise<{ success: boolean; status: string }> {
    const { data, error } = await supabase.rpc('approve_restaurant_adjustment_secure', {
      p_adjustment_id: adjustmentId,
      p_approve: approve,
      p_rejection_reason: rejectionReason ?? null,
    });
    if (error) throw error;
    return data as { success: boolean; status: string };
  },

  async requestEngineSwitch(
    toEngine: SettlementEngine,
    reason: string
  ): Promise<{ success: boolean; request_id: string }> {
    const { data, error } = await supabase.rpc('request_settlement_engine_switch_secure', {
      p_to_engine: toEngine,
      p_reason: reason,
    });
    if (error) throw error;
    return data as { success: boolean; request_id: string };
  },

  async approveEngineSwitch(
    requestId: string,
    approve = true
  ): Promise<{ success: boolean; status: string }> {
    const { data, error } = await supabase.rpc('approve_settlement_engine_switch_secure', {
      p_request_id: requestId,
      p_approve: approve,
    });
    if (error) throw error;
    return data as { success: boolean; status: string };
  },

  async getFiscalReceipts(
    restaurantId: string,
    fromIso?: string | null,
    toIso?: string | null,
    limit = 30
  ): Promise<
    {
      id: string;
      source_type: string;
      source_id: string;
      receipt_number: string | null;
      verification_code: string | null;
      qr_payload: string | null;
      status: string;
      taxable_amount_tzs: number;
      vat_amount_tzs: number;
      confirmed_at: string | null;
      created_at: string;
    }[]
  > {
    const { data, error } = await supabase.rpc('get_restaurant_fiscal_receipts', {
      p_restaurant_id: restaurantId,
      p_from: fromIso ?? null,
      p_to: toIso ?? null,
      p_limit: limit,
    });
    if (error) throw error;
    return Array.isArray(data?.receipts) ? data.receipts : [];
  },
};
