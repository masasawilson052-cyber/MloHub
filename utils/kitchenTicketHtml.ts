import { Order } from '../types/domain';
import { formatTimeOnly } from './format';

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatTicketTimeEat(iso?: string): string {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return '--:--';
  try {
    return formatTimeOnly(date);
  } catch {
    return date.toISOString().slice(11, 16);
  }
}

export function getTicketShortCode(order: Pick<Order, 'orderNumber' | 'id'>): string {
  const clean = String(order.orderNumber || order.id || '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase();
  return clean.slice(-4) || '0000';
}

/**
 * Builds an 80mm thermal ticket HTML document with large, legible kitchen typography.
 * PRIVACY: Never includes customer phone. Delivery address appears ONLY on Delivery tickets.
 */
export function buildKitchenTicketHtml(
  order: Order,
  restaurantName: string,
  language: 'en' | 'sw' = 'en',
  paperWidthMm: 58 | 80 = 80
): string {
  const is58 = paperWidthMm === 58;
  const isSw = language === 'sw';
  const shortCode = getTicketShortCode(order);
  const placedTime = formatTicketTimeEat(order.createdAt);
  const readyTime = order.estimatedReadyAt ? formatTicketTimeEat(order.estimatedReadyAt) : null;
  const isDelivery = order.fulfillmentType === 'Delivery';

  const typeLabel =
    order.fulfillmentType === 'Delivery'
      ? isSw ? 'USAFIRISHAJI (DELIVERY)' : 'DELIVERY'
      : order.fulfillmentType === 'Takeaway'
      ? isSw ? 'BEBA (TAKEAWAY)' : 'TAKEAWAY'
      : isSw ? 'KULA HAPAHAPA (DINE-IN)' : 'DINE-IN';

  const itemsHtml = (order.items || [])
    .map((item) => {
      const mods = Array.isArray((item as any).selectedModifiers)
        ? (item as any).selectedModifiers
        : Array.isArray((item as any).selected_modifiers)
        ? (item as any).selected_modifiers
        : [];
      const modsHtml = mods
        .map((m: any) => {
          const label = m.option_name || m.optionName || m.name || '';
          const grp = m.group_name || m.groupName || '';
          if (!label) return '';
          return `<div class="mod">+ ${escapeHtml(grp ? `${grp}: ${label}` : label)}</div>`;
        })
        .join('');
      const noteHtml = item.specialNotes
        ? `<div class="note">! ${escapeHtml(item.specialNotes)}</div>`
        : '';
      return `
        <div class="item">
          <div class="item-main"><span class="qty">${item.quantity}x</span> ${escapeHtml(item.itemNameSnapshot)}</div>
          ${modsHtml}
          ${noteHtml}
        </div>
      `;
    })
    .join('');

  const orderNoteHtml = order.specialInstructions
    ? `<div class="box-note"><strong>${isSw ? 'MAELEKEZO:' : 'NOTES:'}</strong> ${escapeHtml(order.specialInstructions)}</div>`
    : '';

  // Address printed ONLY on Delivery tickets; customer phone is NEVER printed
  const deliveryAddressHtml =
    isDelivery && order.deliveryAddress
      ? `<div class="delivery-box"><strong>${isSw ? 'ANUANI YA USAFIRI:' : 'DELIVERY ADDRESS:'}</strong><br/>${escapeHtml(order.deliveryAddress)}</div>`
      : '';

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>Ticket #${escapeHtml(order.orderNumber)}</title>
<style>
  @page { size: ${is58 ? '58mm' : '80mm'} auto; margin: 2mm; }
  * { box-sizing: border-box; }
  body {
    width: ${is58 ? '54mm' : '76mm'};
    margin: 0 auto;
    padding: 4mm 2mm;
    font-family: 'Courier New', Courier, monospace;
    color: #000;
    background: #fff;
    font-size: ${is58 ? '13px' : '15px'};
    line-height: 1.3;
  }
  .center { text-align: center; }
  .store { font-size: 16px; font-weight: 700; margin-bottom: 4px; }
  .code { font-size: 32px; font-weight: 900; letter-spacing: 3px; border: 2px solid #000; padding: 4px 8px; display: inline-block; margin: 6px 0; }
  .ordnum { font-size: 18px; font-weight: 800; }
  .type { font-size: 17px; font-weight: 900; background: #000; color: #fff; padding: 4px 6px; margin: 6px 0; text-align: center; }
  .meta { font-size: 14px; margin: 6px 0; border-bottom: 1px dashed #000; padding-bottom: 6px; }
  .item { padding: 6px 0; border-bottom: 1px dotted #000; }
  .item-main { font-size: 18px; font-weight: 800; }
  .qty { font-size: 20px; font-weight: 900; margin-right: 6px; }
  .mod { font-size: 15px; padding-left: 14px; font-weight: 700; }
  .note { font-size: 15px; padding-left: 14px; font-style: italic; font-weight: 700; }
  .box-note { margin-top: 8px; padding: 6px; border: 1.5px solid #000; font-size: 15px; font-weight: 700; }
  .delivery-box { margin-top: 8px; padding: 6px; border: 1.5px dashed #000; font-size: 14px; }
  .footer { text-align: center; margin-top: 10px; font-size: 12px; }
</style>
</head>
<body>
  <div class="center">
    <div class="store">${escapeHtml(restaurantName || 'MloHub Kitchen')}</div>
    <div class="code">${escapeHtml(shortCode)}</div>
    <div class="ordnum">#${escapeHtml(order.orderNumber)}</div>
  </div>
  <div class="type">${escapeHtml(typeLabel)}</div>
  <div class="meta">
    <div>${isSw ? 'Muda:' : 'Time:'} ${escapeHtml(placedTime)} EAT</div>
    ${readyTime ? `<div><strong>${isSw ? 'Tayari saa:' : 'Ready by:'} ${escapeHtml(readyTime)} EAT</strong></div>` : ''}
  </div>
  ${itemsHtml}
  ${orderNoteHtml}
  ${deliveryAddressHtml}
  <div class="footer">MloHub Kitchen Ticket</div>
</body>
</html>`;
}
