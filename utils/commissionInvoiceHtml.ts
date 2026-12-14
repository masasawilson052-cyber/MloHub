import { formatTzs } from '../config/platformFees';

export interface CommissionInvoiceLineItem {
  dining_option?: string;
  is_cash?: boolean;
  rate_bps?: number;
  order_count?: number;
  commission_tzs?: number;
  cash_service_fee_tzs?: number;
  deducted_from_payouts?: boolean;
  reason?: string;
  credit_amount_tzs?: number;
  original_invoice_number?: string;
}

export interface CommissionInvoiceRecord {
  id: string;
  document_type: 'INVOICE' | 'CREDIT_NOTE';
  invoice_number: string;
  original_invoice_id: string | null;
  restaurant_id: string;
  period_start: string;
  period_end: string;
  platform_name: string;
  platform_address: string;
  platform_tin: string | null;
  vat_registered: boolean;
  vat_number: string | null;
  vat_rate_bps: number;
  vat_prices_inclusive: boolean;
  restaurant_name: string;
  restaurant_address: string | null;
  restaurant_tin: string | null;
  line_items: CommissionInvoiceLineItem[];
  online_order_count: number;
  cash_order_count: number;
  online_commission_tzs: number;
  cash_commission_tzs: number;
  cash_service_fee_tzs: number;
  commission_vat_tzs: number;
  amount_netted_tzs: number;
  gross_receivable_due_tzs: number;
  amount_paid_tzs: number;
  balance_due_tzs: number;
  status: 'SETTLED' | 'PARTIALLY_PAID' | 'DUE';
  notes: string | null;
  issued_at: string;
}

function escapeHtml(val: string | null | undefined): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function getCommissionInvoiceStatusKey(status: CommissionInvoiceRecord['status']): string {
  if (status === 'SETTLED') return 'invoicing.statusSettled';
  if (status === 'PARTIALLY_PAID') return 'invoicing.statusPartiallyPaid';
  return 'invoicing.statusDue';
}

/**
 * Shared round-half-up VAT calculation mirroring Postgres public._compute_vat_tzs.
 */
export function computeVatTzs(amountTzs: number, rateBps: number, inclusive = true): number {
  if (amountTzs <= 0 || rateBps <= 0) return 0;
  if (inclusive) {
    return Math.floor((amountTzs * rateBps) / (10000 + rateBps) + 0.5);
  }
  return Math.floor((amountTzs * rateBps) / 10000 + 0.5);
}

/**
 * Generates a clean printable HTML document (for browser print / Save as PDF)
 * in English or Swahili for a monthly commission invoice or credit note.
 */
export function buildCommissionInvoiceHtml(
  inv: CommissionInvoiceRecord,
  language: 'en' | 'sw' = 'en'
): string {
  const isSw = language === 'sw';
  const title =
    inv.document_type === 'CREDIT_NOTE'
      ? isSw
        ? 'Hati ya Mkopo (Credit Note)'
        : 'Commission Credit Note'
      : isSw
        ? 'Ankara ya Kamisheni ya Mwezi'
        : 'Monthly Commission Invoice';

  const vatNotice = inv.vat_registered
    ? isSw
      ? `VRN: ${escapeHtml(inv.vat_number || '')} · VAT ${(inv.vat_rate_bps / 100).toFixed(0)}% (${inv.vat_prices_inclusive ? 'imejumuishwa' : 'imeongezwa'})`
      : `VRN: ${escapeHtml(inv.vat_number || '')} · VAT ${(inv.vat_rate_bps / 100).toFixed(0)}% (${inv.vat_prices_inclusive ? 'inclusive' : 'exclusive'})`
    : isSw
      ? 'Haijasajiliwa kwa VAT'
      : 'Not VAT registered';

  const statusLabel =
    inv.status === 'SETTLED'
      ? isSw ? 'Imelipwa' : 'Settled'
      : inv.status === 'PARTIALLY_PAID'
        ? isSw ? 'Imelipwa Kiasi' : 'Partly paid'
        : isSw ? 'Inadaiwa' : 'Due';

  const rowsHtml = (inv.line_items || [])
    .map((line) => {
      if (inv.document_type === 'CREDIT_NOTE') {
        return `<tr>
          <td>${escapeHtml(line.reason || inv.notes || '')} (${escapeHtml(line.original_invoice_number || '')})</td>
          <td>1</td>
          <td>—</td>
          <td style="text-align:right">-${formatTzs(Math.abs(line.credit_amount_tzs || inv.cash_commission_tzs))}</td>
        </tr>`;
      }
      const note = line.deducted_from_payouts
        ? isSw ? 'Imekatwa kwenye malipo yako' : 'Deducted from your payouts'
        : isSw ? 'Oda za taslimu (inadaiwa)' : 'Cash orders (due)';
      const ratePct = `${((line.rate_bps || 0) / 100).toFixed(1)}%`;
      return `<tr>
        <td>${escapeHtml(line.dining_option || '')} — ${note}</td>
        <td>${line.order_count || 0}</td>
        <td>${ratePct}</td>
        <td style="text-align:right">${formatTzs(line.commission_tzs || 0)}</td>
      </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="${isSw ? 'sw' : 'en'}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(inv.invoice_number)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #111827; max-width: 760px; margin: 24px auto; padding: 0 16px; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    .meta { display: flex; justify-content: space-between; gap: 16px; border-bottom: 1px solid #e5e7eb; padding-bottom: 12px; margin-bottom: 16px; }
    table { width: 100%; border-collapse: collapse; margin: 16px 0; }
    th, td { border-bottom: 1px solid #e5e7eb; padding: 8px 6px; font-size: 13px; text-align: left; }
    .totals { max-width: 340px; margin-left: auto; font-size: 14px; }
    .totals div { display: flex; justify-content: space-between; padding: 4px 0; }
    .bold { font-weight: 700; border-top: 2px solid #111827; padding-top: 8px; margin-top: 4px; }
    .vat { font-size: 12px; color: #4b5563; margin-top: 6px; }
  </style>
</head>
<body>
  <div class="meta">
    <div>
      <h1>${title}</h1>
      <div><strong>${escapeHtml(inv.platform_name)}</strong></div>
      <div>${escapeHtml(inv.platform_address)}</div>
      <div>TIN: ${escapeHtml(inv.platform_tin || '—')}</div>
      <div class="vat">${vatNotice}</div>
    </div>
    <div style="text-align:right">
      <div><strong>${escapeHtml(inv.invoice_number)}</strong></div>
      <div>${isSw ? 'Hali' : 'Status'}: <strong>${statusLabel}</strong></div>
      <div>${isSw ? 'Kipindi' : 'Period'}: ${escapeHtml(inv.period_start.slice(0, 10))} – ${escapeHtml(inv.period_end.slice(0, 10))}</div>
    </div>
  </div>
  <div style="margin-bottom:12px">
    <div><strong>${escapeHtml(inv.restaurant_name)}</strong></div>
    <div>${escapeHtml(inv.restaurant_address || '')}</div>
    <div>TIN: ${escapeHtml(inv.restaurant_tin || '—')}</div>
  </div>
  <table>
    <thead>
      <tr>
        <th>${isSw ? 'Maelezo' : 'Description'}</th>
        <th>${isSw ? 'Oda' : 'Orders'}</th>
        <th>${isSw ? 'Kiwango' : 'Rate'}</th>
        <th style="text-align:right">${isSw ? 'Kiasi' : 'Amount'}</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <div class="totals">
    <div><span>${isSw ? 'Kamisheni mtandaoni (imekatwa)' : 'Online commission (deducted from payouts)'}</span><span>${formatTzs(inv.amount_netted_tzs)}</span></div>
    <div><span>${isSw ? 'Kamisheni ya taslimu' : 'Cash commission'}</span><span>${formatTzs(inv.cash_commission_tzs)}</span></div>
    <div><span>${isSw ? 'Ada za huduma za taslimu (bila VAT hapa)' : 'Cash service fees owed (VAT on receipt)'}</span><span>${formatTzs(inv.cash_service_fee_tzs)}</span></div>
    ${inv.vat_registered ? `<div><span>VAT (${(inv.vat_rate_bps / 100).toFixed(0)}%)</span><span>${formatTzs(inv.commission_vat_tzs)}</span></div>` : ''}
    <div><span>${isSw ? 'Kiasi kilicholipwa' : 'Amount paid / credited'}</span><span>${formatTzs(inv.amount_paid_tzs)}</span></div>
    <div class="bold"><span>${isSw ? 'Salio linalodaiwa' : 'Balance due'}</span><span>${formatTzs(inv.balance_due_tzs)}</span></div>
  </div>
</body>
</html>`;
}
