import { Order } from '../../types/domain';
import { formatTzs } from '../../utils/formatters';

export function formatReceiptTimeEAT(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Dar_es_Salaam',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

export function formatPaymentMethodLabel(method?: string | null, language: 'en' | 'sw' = 'en'): string {
  if (!method) return language === 'sw' ? 'Haijathibitishwa' : 'Pending';
  const normalized = String(method).toUpperCase();
  const labels: Record<string, string> = {
    M_PESA: 'M-Pesa',
    MPESA: 'M-Pesa',
    VODACOM_MPESA: 'M-Pesa',
    AIRTEL_MONEY: 'Airtel Money',
    AIRTEL: 'Airtel Money',
    MIXX_BY_YAS: 'Mixx by Yas',
    TIGOPESA: 'Mixx by Yas',
    TIGO_PESA: 'Mixx by Yas',
    HALOPESA: 'HaloPesa',
    CARD: language === 'sw' ? 'Kadi ya Benki' : 'Bank Card',
    CASH: language === 'sw' ? 'Taslimu' : 'Cash',
  };
  return labels[normalized] || method;
}

/**
 * Formats a clean, privacy-safe shareable receipt summary.
 * Strictly omits customer phone, email, delivery address, and coordinates.
 */
export function formatShareableReceiptText(order: Order, language: 'en' | 'sw' = 'en'): string {
  const isSw = language === 'sw';
  const lines: string[] = [];

  lines.push(isSw ? `Stakabadhi ya MloHub — #${order.orderNumber}` : `MloHub Receipt — #${order.orderNumber}`);
  lines.push(`${isSw ? 'Mkahawa' : 'Restaurant'}: ${order.restaurantName || 'MloHub Kitchen'}`);
  lines.push('');

  lines.push(isSw ? 'Vyakula:' : 'Items:');
  for (const item of order.items || []) {
    const qty = Math.max(1, item.quantity || 1);
    const unitPrice = item.priceSnapshot || item.priceTzsSnapshot || 0;
    const lineTotal = unitPrice * qty;
    lines.push(`• ${qty}x ${item.itemNameSnapshot || 'Item'} — ${formatTzs(lineTotal)}`);
  }

  lines.push('');
  lines.push(`${isSw ? 'Jumla ya Chakula' : 'Food Subtotal'}: ${formatTzs(order.subtotalTzs)}`);
  if ((order.fulfillmentType || 'Delivery') === 'Delivery') {
    lines.push(`${isSw ? 'Usafirishaji' : 'Delivery Fee'}: ${formatTzs(order.deliveryFeeTzs)}`);
  }
  lines.push(`${isSw ? 'Ada ya Huduma' : 'Service Fee'}: ${formatTzs(order.serviceFeeTzs)}`);
  lines.push(`${isSw ? 'JUMLA KUU' : 'TOTAL'}: ${formatTzs(order.totalTzs)}`);
  lines.push('');

  lines.push(
    `${isSw ? 'Njia ya Malipo' : 'Payment Method'}: ${formatPaymentMethodLabel(order.paymentMethod, language)}`
  );
  if (order.paymentReference) {
    lines.push(`${isSw ? 'Kumbukumbu' : 'Reference'}: ${order.paymentReference}`);
  }
  if (order.paidAt) {
    lines.push(`${isSw ? 'Muda wa Malipo' : 'Paid At'}: ${formatReceiptTimeEAT(order.paidAt)} EAT`);
  }

  return lines.join('\n');
}
