import { supabase } from '../lib/supabase';

export const ADMIN_MONEY_CONTROLS_KEYS = [
  'cash_enabled',
  'environment_name',
  'fiscal_receipt_provider',
  'fiscal_receipts_enabled',
  'pending_engine_requests',
  'pending_tax_requests',
  'platform_address',
  'platform_legal_name',
  'platform_tin',
  'settlement_engine',
  'vat_effective_from',
  'vat_number',
  'vat_prices_inclusive',
  'vat_rate_bps',
  'vat_registered',
] as const;

export const OPENING_BALANCE_ROW_KEYS = [
  'already_applied',
  'batch_id',
  'counted_orders',
  'expected_net_tzs',
  'gap_tzs',
  'ledger_net_tzs',
  'needs_review_order_ids',
  'needs_review_orders',
  'reason',
  'restaurant_id',
  'restaurant_name',
] as const;

export interface PendingTaxChangeRequest {
  id: string;
  vat_registered: boolean;
  vat_number: string;
  vat_rate_bps: number;
  vat_prices_inclusive: boolean;
  vat_effective_from: string | null;
  fiscal_receipts_enabled: boolean;
  fiscal_receipt_provider: 'NONE' | 'VFD_STUB';
  platform_legal_name: string;
  platform_address: string;
  platform_tin: string;
  reason: string;
  requested_by: string;
  requested_by_name: string;
  requested_by_email: string;
  requested_at: string;
}

export interface PendingEngineSwitchRequest {
  id: string;
  from_engine: 'V1' | 'V2';
  to_engine: 'V1' | 'V2';
  reason: string;
  requested_by: string;
  requested_by_name: string;
  requested_by_email: string;
  requested_at: string;
}

export interface AdminMoneyControlsState {
  settlement_engine: 'V1' | 'V2';
  environment_name: 'local' | 'staging' | 'production' | string;
  cash_enabled: boolean;
  platform_legal_name: string;
  platform_address: string;
  platform_tin: string;
  vat_registered: boolean;
  vat_number: string;
  vat_rate_bps: number;
  vat_prices_inclusive: boolean;
  vat_effective_from: string | null;
  fiscal_receipts_enabled: boolean;
  fiscal_receipt_provider: 'NONE' | 'VFD_STUB';
  pending_tax_requests: PendingTaxChangeRequest[];
  pending_engine_requests: PendingEngineSwitchRequest[];
}

export interface OpeningBalanceRow {
  restaurant_id: string;
  restaurant_name: string;
  counted_orders: number;
  needs_review_orders: number;
  needs_review_order_ids: string[];
  expected_net_tzs: number;
  ledger_net_tzs: number;
  gap_tzs: number;
  reason: string;
  already_applied: boolean;
  batch_id: string | null;
}

export interface OpeningBalancesReport {
  dry_run: boolean;
  environment_name: string;
  restaurant_count: number;
  gap_count: number;
  needs_review_restaurants: number;
  applied_count: number;
  rows: OpeningBalanceRow[];
}

const MONEY_CONTROL_ERROR_CODE_TO_I18N: Record<string, string> = {
  FINANCE_ADMIN_REQUIRED: 'admin.moneyControls.err.financeAdminRequired',
  SAME_ADMIN_FORBIDDEN: 'admin.moneyControls.err.sameAdminForbidden',
  VFD_STUB_FORBIDDEN_IN_PROD: 'admin.moneyControls.err.vfdStubProdForbidden',
  CASH_REQUIRES_V2: 'admin.moneyControls.err.cashRequiresV2',
  OPENING_BALANCE_IDS_REQUIRED: 'admin.moneyControls.err.openingIdsRequired',
  OPENING_BALANCE_NEEDS_REVIEW: 'admin.moneyControls.err.openingNeedsReview',
  VRN_REQUIRED: 'admin.moneyControls.err.vrnRequired',
  VAT_EFFECTIVE_DATE_REQUIRED: 'admin.moneyControls.err.effectiveDateRequired',
  REASON_REQUIRED: 'admin.moneyControls.err.reasonRequired',
};

export function mapMoneyControlErrorToI18nKey(rawMessage: string): string | null {
  for (const [code, key] of Object.entries(MONEY_CONTROL_ERROR_CODE_TO_I18N)) {
    if (rawMessage.includes(code)) return key;
  }
  return null;
}

export interface RequestTaxSettingsInput {
  vatRegistered: boolean;
  vatNumber: string;
  vatRateBps: number;
  vatPricesInclusive: boolean;
  vatEffectiveFrom: string | null;
  fiscalReceiptsEnabled: boolean;
  fiscalReceiptProvider: 'NONE' | 'VFD_STUB';
  platformLegalName: string;
  platformAddress: string;
  platformTin: string;
  reason: string;
}

export const moneyControlsRepository = {
  async getState(): Promise<AdminMoneyControlsState> {
    const { data, error } = await supabase.rpc('get_admin_money_controls_state');
    if (error) throw error;
    return data as AdminMoneyControlsState;
  },

  async requestTaxSettingsChange(input: RequestTaxSettingsInput) {
    const { data, error } = await supabase.rpc('request_tax_settings_change_secure', {
      p_vat_registered: input.vatRegistered,
      p_vat_number: input.vatNumber || null,
      p_vat_rate_bps: input.vatRateBps,
      p_vat_prices_inclusive: input.vatPricesInclusive,
      p_vat_effective_from: input.vatEffectiveFrom || null,
      p_fiscal_receipts_enabled: input.fiscalReceiptsEnabled,
      p_fiscal_receipt_provider: input.fiscalReceiptProvider,
      p_platform_legal_name: input.platformLegalName || null,
      p_platform_address: input.platformAddress || null,
      p_platform_tin: input.platformTin || null,
      p_reason: input.reason,
    });
    if (error) throw error;
    return data;
  },

  async approveTaxSettingsChange(requestId: string, approve = true) {
    const { data, error } = await supabase.rpc('approve_tax_settings_change_secure', {
      p_request_id: requestId,
      p_approve: approve,
    });
    if (error) throw error;
    return data;
  },

  async requestEngineSwitch(toEngine: 'V1' | 'V2', reason: string) {
    const { data, error } = await supabase.rpc('request_settlement_engine_switch_secure', {
      p_to_engine: toEngine,
      p_reason: reason,
    });
    if (error) throw error;
    return data;
  },

  async approveEngineSwitch(requestId: string, approve = true) {
    const { data, error } = await supabase.rpc('approve_settlement_engine_switch_secure', {
      p_request_id: requestId,
      p_approve: approve,
    });
    if (error) throw error;
    return data;
  },

  async runOpeningBalances(dryRun: boolean, restaurantIds?: string[]): Promise<OpeningBalancesReport> {
    const { data, error } = await supabase.rpc('compute_opening_balances_secure', {
      p_dry_run: dryRun,
      p_restaurant_ids: restaurantIds && restaurantIds.length > 0 ? restaurantIds : null,
    });
    if (error) throw error;
    return data as OpeningBalancesReport;
  },
};
