/**
 * Prompt P3-6: Unified Kitchen Ticket Builder
 * Pure TypeScript (zero React Native imports) so it is shared verbatim by the
 * web portal today and the native MloHub Partner app in Phase 9.
 *
 * Privacy rules enforced here:
 *  - NEVER include customer phone numbers.
 *  - Delivery tickets show area & landmark ONLY (never private street/phone).
 */

export type TicketPaperWidthMm = 58 | 80;
export type TicketLanguage = 'en' | 'sw';

export interface KitchenTicketItem {
  name: string;
  quantity: number;
  modifiers?: string[];
  notes?: string;
}

export interface KitchenTicketInput {
  orderNumber: string;
  restaurantName: string;
  branchName?: string;
  fulfillmentType: 'Delivery' | 'Takeaway' | 'Dine-In' | string;
  createdAtLabel: string; // pre-formatted in EAT, e.g. "13 Des 2026 14:05"
  readyByLabel?: string; // e.g. "14:25"
  deliveryArea?: string; // area & landmark ONLY
  specialInstructions?: string;
  printCount?: number;
  items: KitchenTicketItem[];
}

export interface KitchenTicketOptions {
  paperWidthMm: TicketPaperWidthMm;
  language: TicketLanguage;
}

const LABELS = {
  en: {
    delivery: 'DELIVERY',
    takeaway: 'TAKEAWAY',
    dineIn: 'DINE-IN',
    readyBy: 'READY BY',
    area: 'AREA / LANDMARK',
    notes: 'NOTES',
    reprint: 'REPRINT',
    footer: 'MloHub Kitchen Ticket',
  },
  sw: {
    delivery: 'USAFIRISHAJI',
    takeaway: 'KUCHUKUA MWENYEWE',
    dineIn: 'KULA NDANI',
    readyBy: 'TAYARI KABLA YA',
    area: 'ENEO / ALAMA',
    notes: 'MAELEKEZO',
    reprint: 'NAKALA',
    footer: 'Tiketi ya Jiko - MloHub',
  },
} as const;

function stripPhoneNumbers(input: string): string {
  // Defensive privacy guard: strip Tanzanian/international phone numbers if ever passed in notes/area
  return input
    .replace(/(\+?255|0)[67]\d{2}[\s-]?\d{3}[\s-]?\d{3}/g, '[REDACTED]')
    .trim();
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveTypeLabel(type: string, lang: TicketLanguage): string {
  const t = LABELS[lang];
  if (type === 'Takeaway') return t.takeaway;
  if (type === 'Dine-In') return t.dineIn;
  return t.delivery;
}

function wrapLine(text: string, width: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= width) {
      cur += ' ' + w;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * Produces deterministic, self-contained HTML for 58 mm or 80 mm browser/kiosk printing.
 */
export function buildKitchenTicketHtml(
  ticket: KitchenTicketInput,
  options: KitchenTicketOptions
): string {
  const { paperWidthMm, language } = options;
  const L = LABELS[language];
  const typeLabel = resolveTypeLabel(ticket.fulfillmentType, language);
  const safeArea = ticket.deliveryArea ? stripPhoneNumbers(ticket.deliveryArea) : '';
  const safeNotes = ticket.specialInstructions ? stripPhoneNumbers(ticket.specialInstructions) : '';
  const isReprint = Number(ticket.printCount ?? 0) > 1;
  const bodyFont = paperWidthMm === 58 ? '12px' : '14px';
  const orderFont = paperWidthMm === 58 ? '22px' : '28px';

  const itemsHtml = ticket.items
    .map((it) => {
      const modsHtml = (it.modifiers || [])
        .map((m) => `<div class="mod">+ ${escapeHtml(stripPhoneNumbers(m))}</div>`)
        .join('');
      const noteHtml = it.notes
        ? `<div class="item-note">${escapeHtml(L.notes)}: ${escapeHtml(stripPhoneNumbers(it.notes))}</div>`
        : '';
      return `<div class="item"><div class="item-main"><span class="qty">${it.quantity}x</span> <span class="name">${escapeHtml(it.name)}</span></div>${modsHtml}${noteHtml}</div>`;
    })
    .join('');

  return [
    '<!DOCTYPE html>',
    `<html lang="${language}">`,
    '<head>',
    '<meta charset="utf-8" />',
    `<title>#${escapeHtml(ticket.orderNumber)}</title>`,
    '<style>',
    `@page { size: ${paperWidthMm}mm auto; margin: 2mm; }`,
    `body { width: ${paperWidthMm - 4}mm; margin: 0 auto; font-family: monospace; font-size: ${bodyFont}; color: #000; }`,
    '.center { text-align: center; }',
    `.order-num { font-size: ${orderFont}; font-weight: 900; letter-spacing: 1px; margin: 4px 0; }`,
    '.badge { display: inline-block; border: 2px solid #000; padding: 2px 8px; font-weight: 900; margin: 4px 0; }',
    '.sep { border-top: 1px dashed #000; margin: 6px 0; }',
    '.item { margin: 5px 0; }',
    '.item-main { font-weight: 700; }',
    '.qty { font-size: 1.15em; font-weight: 900; }',
    '.mod { padding-left: 14px; font-size: 0.92em; }',
    '.item-note { padding-left: 14px; font-style: italic; font-weight: 700; }',
    '.notes-box { border: 2px solid #000; padding: 5px; font-weight: 900; margin: 6px 0; }',
    '.meta { font-size: 0.9em; }',
    '</style>',
    '</head>',
    '<body>',
    `<div class="center"><strong>${escapeHtml(ticket.restaurantName)}</strong>${ticket.branchName ? `<div>${escapeHtml(ticket.branchName)}</div>` : ''}</div>`,
    isReprint ? `<div class="center">*** ${escapeHtml(L.reprint)} #${ticket.printCount} ***</div>` : '',
    `<div class="center order-num">#${escapeHtml(ticket.orderNumber)}</div>`,
    `<div class="center"><span class="badge">${escapeHtml(typeLabel)}</span></div>`,
    `<div class="center meta">${escapeHtml(ticket.createdAtLabel)}</div>`,
    ticket.readyByLabel ? `<div class="center"><strong>${escapeHtml(L.readyBy)}: ${escapeHtml(ticket.readyByLabel)}</strong></div>` : '',
    ticket.fulfillmentType === 'Delivery' && safeArea
      ? `<div class="sep"></div><div class="meta"><strong>${escapeHtml(L.area)}:</strong> ${escapeHtml(safeArea)}</div>`
      : '',
    '<div class="sep"></div>',
    itemsHtml,
    safeNotes ? `<div class="notes-box">${escapeHtml(L.notes)}: ${escapeHtml(safeNotes)}</div>` : '',
    '<div class="sep"></div>',
    `<div class="center meta">${escapeHtml(L.footer)}</div>`,
    '</body>',
    '</html>',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Produces deterministic ESC/POS thermal printer bytes (Uint8Array) for 58 mm (32 cols)
 * or 80 mm (48 cols) printers. Compatible with Web Bluetooth BLE and native Partner app.
 */
export function buildKitchenTicketEscPos(
  ticket: KitchenTicketInput,
  options: KitchenTicketOptions
): Uint8Array {
  const { paperWidthMm, language } = options;
  const cols = paperWidthMm === 58 ? 32 : 48;
  const L = LABELS[language];
  const typeLabel = resolveTypeLabel(ticket.fulfillmentType, language);
  const safeArea = ticket.deliveryArea ? stripPhoneNumbers(ticket.deliveryArea) : '';
  const safeNotes = ticket.specialInstructions ? stripPhoneNumbers(ticket.specialInstructions) : '';
  const isReprint = Number(ticket.printCount ?? 0) > 1;
  const divider = '-'.repeat(cols);

  const chunks: number[] = [];
  const pushBytes = (...b: number[]) => chunks.push(...b);
  const pushAscii = (s: string) => {
    // Normalize non-ASCII to safe printable ASCII for universal ESC/POS thermal ROMs
    const clean = s.normalize('NFKD').replace(/[^\x20-\x7E]/g, '');
    for (let i = 0; i < clean.length; i++) {
      chunks.push(clean.charCodeAt(i));
    }
    chunks.push(0x0a); // LF
  };

  // ESC @ (Initialize printer)
  pushBytes(0x1b, 0x40);
  // Center align: ESC a 1
  pushBytes(0x1b, 0x61, 0x01);
  // Bold ON: ESC E 1
  pushBytes(0x1b, 0x45, 0x01);
  pushAscii(ticket.restaurantName.toUpperCase());
  pushBytes(0x1b, 0x45, 0x00);
  if (ticket.branchName) pushAscii(ticket.branchName);
  if (isReprint) pushAscii(`*** ${L.reprint} #${ticket.printCount} ***`);

  // Double width + double height: GS ! 0x11
  pushBytes(0x1d, 0x21, 0x11);
  pushAscii(`#${ticket.orderNumber}`);
  // Normal size: GS ! 0x00
  pushBytes(0x1d, 0x21, 0x00);

  pushBytes(0x1b, 0x45, 0x01);
  pushAscii(`[ ${typeLabel} ]`);
  pushBytes(0x1b, 0x45, 0x00);
  pushAscii(ticket.createdAtLabel);
  if (ticket.readyByLabel) {
    pushBytes(0x1b, 0x45, 0x01);
    pushAscii(`${L.readyBy}: ${ticket.readyByLabel}`);
    pushBytes(0x1b, 0x45, 0x00);
  }

  // Left align: ESC a 0
  pushBytes(0x1b, 0x61, 0x00);
  pushAscii(divider);

  if (ticket.fulfillmentType === 'Delivery' && safeArea) {
    pushBytes(0x1b, 0x45, 0x01);
    for (const line of wrapLine(`${L.area}: ${safeArea}`, cols)) pushAscii(line);
    pushBytes(0x1b, 0x45, 0x00);
    pushAscii(divider);
  }

  for (const it of ticket.items) {
    pushBytes(0x1b, 0x45, 0x01);
    for (const line of wrapLine(`${it.quantity}x ${it.name}`, cols)) pushAscii(line);
    pushBytes(0x1b, 0x45, 0x00);
    for (const m of it.modifiers || []) {
      for (const line of wrapLine(`  + ${stripPhoneNumbers(m)}`, cols)) pushAscii(line);
    }
    if (it.notes) {
      for (const line of wrapLine(`  ${L.notes}: ${stripPhoneNumbers(it.notes)}`, cols)) pushAscii(line);
    }
  }

  if (safeNotes) {
    pushAscii(divider);
    pushBytes(0x1b, 0x45, 0x01);
    for (const line of wrapLine(`*** ${L.notes}: ${safeNotes} ***`, cols)) pushAscii(line);
    pushBytes(0x1b, 0x45, 0x00);
  }

  pushAscii(divider);
  pushBytes(0x1b, 0x61, 0x01);
  pushAscii(L.footer);
  // Feed 3 lines + Partial cut (GS V 66 0)
  pushBytes(0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00);

  return new Uint8Array(chunks);
}
