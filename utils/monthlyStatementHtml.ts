import { translate } from '../i18n/translate';
import { formatDateOnly, formatMoney } from './format';
import { RestaurantStatementPage, RestaurantStatementRow } from '../repositories/restaurantBalance.repository';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function getStatementEntryLabel(entryType: string, lang: 'en' | 'sw'): string {
  switch (entryType) {
    case 'RESTAURANT_PAYABLE_CREDIT':
      return translate('restaurant.statement.entry.onlineSale', lang);
    case 'SETTLEMENT_PAYOUT':
      return translate('restaurant.statement.entry.payout', lang);
    case 'REFUND_REVERSAL':
    case 'MERCHANT_REFUND_DEBIT':
      return translate('restaurant.statement.entry.refund', lang);
    case 'CASH_COMMISSION_DUE':
      return translate('restaurant.statement.entry.cashCommission', lang);
    case 'FINANCIAL_ADJUSTMENT':
      return translate('restaurant.statement.entry.adjustment', lang);
    case 'OPENING_BALANCE':
      return translate('restaurant.statement.entry.openingBalance', lang);
    case 'CARRY_FORWARD':
      return translate('restaurant.statement.entry.carryForward', lang);
    default:
      return entryType;
  }
}

export function buildMonthlyStatementHtml(params: {
  restaurantName: string;
  statement: RestaurantStatementPage;
  rows: RestaurantStatementRow[];
  language: 'en' | 'sw';
}): string {
  const { restaurantName, statement, rows, language } = params;
  const title = translate('restaurant.statement.title', language);
  const periodLabel = `${formatDateOnly(statement.from_at, language)} - ${formatDateOnly(statement.to_at, language)}`;

  const tableRows = rows
    .map((row) => {
      const sign = row.signed_amount_tzs >= 0 ? '+' : '-';
      const amt = `${sign}${formatMoney(Math.abs(row.signed_amount_tzs))}`;
      const label = row.description || getStatementEntryLabel(row.entry_type, language);
      const ref = row.order_id || row.reference_id || '';
      const detail = ref ? `${label} (${ref})` : label;
      return `<tr>
        <td>${escapeHtml(formatDateOnly(row.occurred_at, language))}</td>
        <td>${escapeHtml(detail)}</td>
        <td style="text-align:right;font-weight:600;">${escapeHtml(amt)}</td>
        <td style="text-align:right;font-weight:700;">${escapeHtml(formatMoney(row.running_balance_tzs))}</td>
      </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="${language}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)} - ${escapeHtml(restaurantName)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; padding: 24px; max-width: 840px; margin: 0 auto; }
    h1 { font-size: 20px; margin: 0 0 4px 0; }
    .meta { color: #4B5563; font-size: 13px; margin-bottom: 18px; }
    .summary { display: flex; gap: 16px; margin-bottom: 18px; }
    .box { flex: 1; border: 1px solid #E5E7EB; border-radius: 8px; padding: 12px; }
    .box-label { font-size: 12px; color: #6B7280; }
    .box-val { font-size: 18px; font-weight: 700; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { padding: 8px 10px; border-bottom: 1px solid #E5E7EB; text-align: left; }
    th { background: #F9FAFB; font-weight: 700; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <h1>MloHub — ${escapeHtml(title)}</h1>
  <div class="meta">${escapeHtml(restaurantName)} &middot; ${escapeHtml(periodLabel)}</div>
  <div class="summary">
    <div class="box">
      <div class="box-label">${escapeHtml(translate('restaurant.statement.openingBalance', language))}</div>
      <div class="box-val">${escapeHtml(formatMoney(statement.opening_balance_tzs))}</div>
    </div>
    <div class="box">
      <div class="box-label">${escapeHtml(translate('restaurant.statement.closingBalance', language))}</div>
      <div class="box-val">${escapeHtml(formatMoney(statement.closing_balance_tzs))}</div>
    </div>
  </div>
  <table>
    <thead>
      <tr>
        <th>${escapeHtml(translate('restaurant.statement.dateCol', language))}</th>
        <th>${escapeHtml(translate('restaurant.statement.detailsCol', language))}</th>
        <th style="text-align:right;">${escapeHtml(translate('restaurant.statement.amountCol', language))}</th>
        <th style="text-align:right;">${escapeHtml(translate('restaurant.statement.balanceCol', language))}</th>
      </tr>
    </thead>
    <tbody>
      ${tableRows || `<tr><td colspan="4">${escapeHtml(translate('restaurant.statement.empty', language))}</td></tr>`}
    </tbody>
  </table>
</body>
</html>`;
}
