import { supabase } from '../lib/supabase';
import type { CommissionInvoiceRecord } from '../utils/commissionInvoiceHtml';
import type {
  DailyMoneySummaryRow,
  PayablesSummaryRow,
  ReceivablesAgeingRow,
} from '../utils/financeReportCsv';

export interface AdminFinanceReportsResponse {
  from_date: string;
  to_date: string;
  tax_settings: {
    vat_registered: boolean;
    vat_number: string | null;
    vat_rate_bps: number;
    vat_prices_inclusive: boolean;
    vat_effective_from: string | null;
    fiscal_receipts_enabled: boolean;
    fiscal_receipt_provider: 'NONE' | 'VFD_STUB';
    payouts_paused: boolean;
  };
  daily_money_summary: DailyMoneySummaryRow[];
  receivables_ageing: ReceivablesAgeingRow[];
  payables_summary: PayablesSummaryRow[];
  vat_summary: {
    vat_registered: boolean;
    vat_number: string | null;
    vat_rate_bps: number;
    vat_prices_inclusive: boolean;
    vat_effective_from: string | null;
    vat_collected_tzs: number;
    vat_reversed_tzs: number;
    vat_net_payable_tzs: number;
  };
  monthly_close_checklist: {
    ledger_balanced: boolean;
    unbalanced_batches_count: number;
    payouts_paused_for_reconciliation: boolean;
    open_reconciliation_mismatches: number;
    last_month_invoices_count: number;
  };
}

export const invoicingReportsRepository = {
  async getRestaurantInvoices(restaurantId: string, limit = 24): Promise<CommissionInvoiceRecord[]> {
    const { data, error } = await supabase.rpc('get_restaurant_commission_invoices', {
      p_restaurant_id: restaurantId,
      p_limit: limit,
    });
    if (error) throw error;
    return Array.isArray(data?.invoices) ? (data.invoices as CommissionInvoiceRecord[]) : [];
  },

  async getAdminFinanceReports(fromDate?: string, toDate?: string): Promise<AdminFinanceReportsResponse> {
    const { data, error } = await supabase.rpc('get_admin_finance_reports', {
      p_from_date: fromDate || null,
      p_to_date: toDate || null,
    });
    if (error) throw error;
    return data as AdminFinanceReportsResponse;
  },

  async issueCreditNote(originalInvoiceId: string, creditAmountTzs: number, reason: string) {
    const { data, error } = await supabase.rpc('issue_commission_credit_note_secure', {
      p_original_invoice_id: originalInvoiceId,
      p_credit_amount_tzs: creditAmountTzs,
      p_reason: reason,
    });
    if (error) throw error;
    return data;
  },
};
