import { translate } from '../i18n/translate';
import { formatDateTime, formatMoney } from './format';

export interface CustomerReceiptRecord {
  id: string;
  receipt_number: string;
  receipt_year: number;
  payment_id: string | null;
  order_id: string | null;
  restaurant_name: string;
  restaurant_tin: string | null;
  platform_name: string;
  platform_tin: string | null;
  items_snapshot: {
    name: string;
    quantity: number;
    unit_price_tzs: number;
    total_price_tzs: number;
  }[];
  subtotal_tzs: number;
  delivery_fee_tzs: number;
  service_fee_tzs: number;
  total_tzs: number;
  currency: string;
  payment_method: string;
  masked_payer_phone: string | null;
  provider_reference: string | null;
  is_tax_invoice: boolean;
  issued_at: string;
  fiscal_receipt?: {
    status: string;
    receipt_number?: string | null;
    verification_code?: string | null;
    qr_payload?: string | null;
    confirmed_at?: string | null;
  } | null;
}

function esc(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildReceiptHtml(receipt: CustomerReceiptRecord, lang: 'en' | 'sw'): string {
  const title = translate('payments.receipt.title', lang);
  const notTax = translate('payments.receipt.notTaxInvoice', lang);
  const itemsRows = (receipt.items_snapshot || [])
    .map(
      (item) => `<tr>
        <td>${esc(item.name)} &times; ${item.quantity}</td>
        <td style="text-align:right;">${esc(formatMoney(item.total_price_tzs))}</td>
      </tr>`
    )
    .join('');

  const restTin = receipt.restaurant_tin
    ? `<div class="muted">${esc(translate('payments.receipt.tin', lang, { tin: receipt.restaurant_tin }))}</div>`
    : '';
  const platTin = receipt.platform_tin
    ? `<div class="muted">${esc(translate('payments.receipt.tin', lang, { tin: receipt.platform_tin }))}</div>`
    : '';

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="utf-8" />
  <title>${esc(title)} — ${esc(receipt.receipt_number)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; padding: 24px; max-width: 560px; margin: 0 auto; }
    .badge { display: inline-block; background: #FEF3C7; color: #92400E; padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: 700; margin-top: 6px; }
    h1 { font-size: 20px; margin: 0; }
    .num { font-size: 14px; font-weight: 700; color: #4B5563; margin-top: 4px; }
    .section { border-top: 1px solid #E5E7EB; padding: 12px 0; }
    .muted { color: #6B7280; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    td { padding: 6px 0; }
    .total { font-size: 16px; font-weight: 800; border-top: 2px solid #111827; padding-top: 8px; }
  </style>
</head>
<body>
  <h1>${esc(title)}</h1>
  <div class="num">${esc(translate('payments.receipt.number', lang))}: ${esc(receipt.receipt_number)}</div>
  <div class="badge">${esc(notTax)}</div>

  <div class="section">
    <div class="muted">${esc(translate('payments.receipt.sellerLabel', lang))}</div>
    <div><strong>${esc(receipt.restaurant_name)}</strong></div>
    ${restTin}
  </div>

  <div class="section">
    <table>
      <tbody>
        ${itemsRows}
        <tr><td>${esc(translate('payments.receipt.subtotal', lang))}</td><td style="text-align:right;">${esc(formatMoney(receipt.subtotal_tzs))}</td></tr>
        <tr><td>${esc(translate('payments.receipt.deliveryFee', lang))}</td><td style="text-align:right;">${esc(formatMoney(receipt.delivery_fee_tzs))}</td></tr>
        <tr>
          <td>
            ${esc(translate('payments.receipt.serviceFee', lang))}
            <div class="muted">${esc(translate('payments.receipt.platformFeeSeller', lang, { name: receipt.platform_name }))}</div>
            ${platTin}
          </td>
          <td style="text-align:right;">${esc(formatMoney(receipt.service_fee_tzs))}</td>
        </tr>
        <tr class="total"><td>${esc(translate('payments.receipt.total', lang))}</td><td style="text-align:right;">${esc(formatMoney(receipt.total_tzs))}</td></tr>
      </tbody>
    </table>
  </div>

  <div class="section">
    <table>
      <tbody>
        <tr><td class="muted">${esc(translate('payments.receipt.method', lang))}</td><td style="text-align:right;">${esc(receipt.payment_method)}</td></tr>
        ${receipt.masked_payer_phone ? `<tr><td class="muted">${esc(translate('payments.receipt.payerPhone', lang))}</td><td style="text-align:right;">${esc(receipt.masked_payer_phone)}</td></tr>` : ''}
        ${receipt.provider_reference ? `<tr><td class="muted">${esc(translate('payments.receipt.providerRef', lang))}</td><td style="text-align:right;">${esc(receipt.provider_reference)}</td></tr>` : ''}
        <tr><td class="muted">${esc(translate('payments.receipt.dateTime', lang))}</td><td style="text-align:right;">${esc(formatDateTime(receipt.issued_at, lang))}</td></tr>
      </tbody>
    </table>
  </div>
</body>
</html>`;
}
