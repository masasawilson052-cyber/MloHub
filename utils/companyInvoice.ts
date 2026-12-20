import type { CompanyStatement } from '../repositories/valueOffice.repository';
import { formatTzs } from './format';

function escapeHtml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildCompanyInvoiceHtml(
  statement: CompanyStatement,
  labels: {
    title: string;
    tinLabel: string;
    monthlyLimitLabel: string;
    spentLabel: string;
    remainingLabel: string;
  }
): string {
  const rowsHtml = (statement.orders || [])
    .map(
      (o) => `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;">${escapeHtml(o.order_number)}</td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;">${escapeHtml(o.status)}</td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;">${escapeHtml(o.created_at.slice(0, 10))}</td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;">${escapeHtml(formatTzs(o.total_tzs))}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(labels.title)} — ${escapeHtml(statement.invoice_number)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #161816; margin: 24px; }
    h1 { color: #FF541F; margin-bottom: 4px; }
    .meta { color: #4A4F4A; font-size: 14px; margin-bottom: 20px; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; }
    th { text-align: left; padding: 8px; background: #F7F7F5; border-bottom: 2px solid #D6D9D5; }
  </style>
</head>
<body>
  <h1>${escapeHtml(labels.title)}</h1>
  <div class="meta">
    <div><strong>${escapeHtml(statement.name)}</strong> (${escapeHtml(labels.tinLabel)}: ${escapeHtml(statement.tin)})</div>
    <div>${escapeHtml(statement.invoice_number)} &bull; ${escapeHtml(statement.period_month)} &bull; ${escapeHtml(statement.billing_email)}</div>
    <div>${escapeHtml(labels.monthlyLimitLabel)}: ${escapeHtml(formatTzs(statement.monthly_limit_tzs))} | ${escapeHtml(labels.spentLabel)}: ${escapeHtml(formatTzs(statement.total_spent_tzs))} | ${escapeHtml(labels.remainingLabel)}: ${escapeHtml(formatTzs(statement.remaining_limit_tzs))}</div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Order</th>
        <th>Status</th>
        <th>Date</th>
        <th style="text-align:right;">Total</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body>
</html>`;
}
