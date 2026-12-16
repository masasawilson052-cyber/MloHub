/**
 * Unified MloHub formatting helpers (Prompt P2-2).
 * Pure TypeScript (Node/tsx-safe). All dates/times use Africa/Dar_es_Salaam (EAT, UTC+3).
 */

import { formatSwahiliClock, isSwahiliTimeEnabled, serverNow } from './eatTime';

export type FormatLang = 'en' | 'sw';

const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;

const DAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_SW = ['Jumapili', 'Jumatatu', 'Jumanne', 'Jumatano', 'Alhamisi', 'Ijumaa', 'Jumamosi'];

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_SW = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ago', 'Sep', 'Okt', 'Nov', 'Des'];

function toEatDate(input: string | Date | number): Date | null {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() + EAT_OFFSET_MS);
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * Formats an integer with thousands separators (no currency prefix), e.g. "4,500".
 */
export function formatNumber(value: number | null | undefined): string {
  const rounded = Math.round(Number(value || 0));
  const safe = Number.isFinite(rounded) ? rounded : 0;
  const sign = safe < 0 ? '-' : '';
  const absStr = Math.abs(safe).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${absStr}`;
}

/**
 * Formats integer TZS with thousands separators and zero decimals, e.g. "TZS 4,500".
 */
export function formatMoney(amountTzs: number | null | undefined): string {
  return `TZS ${formatNumber(amountTzs)}`.replace('TZS -', '-TZS ');
}

export const formatTzs = formatMoney;

/**
 * Formats a distance in meters as "850 m" or "4.2 km".
 */
export function formatDistance(meters: number | null | undefined): string {
  const m = Number(meters);
  if (!Number.isFinite(m) || m < 0) return '';
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(1)} km`;
}

/**
 * Formats a time window in EN ("25–35 min") or SW ("dakika 25–35").
 */
export function formatTimeWindow(
  minMinutes: number,
  maxMinutes: number,
  lang: FormatLang = 'en'
): string {
  const lo = Math.max(1, Math.round(minMinutes));
  const hi = Math.max(lo, Math.round(maxMinutes));
  return lang === 'sw' ? `dakika ${lo}–${hi}` : `${lo}–${hi} min`;
}

/**
 * Formats HH:MM in Africa/Dar_es_Salaam (EAT).
 */
export function formatTimeOnly(
  input: string | Date | number | null | undefined,
  lang?: FormatLang
): string {
  if (input == null) return '';
  const eat = toEatDate(input);
  if (!eat) return '';
  const h = eat.getUTCHours();
  const m = eat.getUTCMinutes();
  const base = `${pad2(h)}:${pad2(m)}`;
  if (lang === 'sw' && isSwahiliTimeEnabled()) {
    return `${base} (${formatSwahiliClock(h, m)})`;
  }
  return base;
}

/**
 * Formats date + time in Africa/Dar_es_Salaam:
 * - Today: "Leo 14:05" / "Today 14:05"
 * - Yesterday: "Jana 19:08" / "Yesterday 19:08"
 * - Earlier: "Ijumaa 12 Des" / "Fri 12 Dec"
 */
export function formatDateTime(
  input: string | Date | number | null | undefined,
  lang: FormatLang = 'en',
  nowInput: Date = new Date(serverNow())
): string {
  if (input == null) return '';
  const eat = toEatDate(input);
  const eatNow = toEatDate(nowInput);
  if (!eat || !eatNow) return '';

  const timeStr = formatTimeOnly(input, lang);
  const dayKey = Date.UTC(eat.getUTCFullYear(), eat.getUTCMonth(), eat.getUTCDate());
  const todayKey = Date.UTC(eatNow.getUTCFullYear(), eatNow.getUTCMonth(), eatNow.getUTCDate());
  const diffDays = Math.round((todayKey - dayKey) / 86400000);

  if (diffDays === 0) {
    return lang === 'sw' ? `Leo ${timeStr}` : `Today ${timeStr}`;
  }
  if (diffDays === 1) {
    return lang === 'sw' ? `Jana ${timeStr}` : `Yesterday ${timeStr}`;
  }

  const dow = lang === 'sw' ? DAYS_SW[eat.getUTCDay()] : DAYS_EN[eat.getUTCDay()];
  const mon = lang === 'sw' ? MONTHS_SW[eat.getUTCMonth()] : MONTHS_EN[eat.getUTCMonth()];
  return `${dow} ${eat.getUTCDate()} ${mon}`;
}

/**
 * Formats a calendar date in Africa/Dar_es_Salaam, e.g. "12 Des 2026" / "12 Dec 2026".
 */
export function formatDateOnly(
  input: string | Date | number | null | undefined,
  lang: FormatLang = 'en'
): string {
  if (input == null) return '';
  const eat = toEatDate(input);
  if (!eat) return '';
  const mon = lang === 'sw' ? MONTHS_SW[eat.getUTCMonth()] : MONTHS_EN[eat.getUTCMonth()];
  return `${eat.getUTCDate()} ${mon} ${eat.getUTCFullYear()}`;
}

/**
 * Formats month & year in Africa/Dar_es_Salaam, e.g. "Dec 2026" / "Des 2026".
 */
export function formatMonthYear(
  input: string | Date | number | null | undefined,
  lang: FormatLang = 'en'
): string {
  if (input == null) return '';
  const eat = toEatDate(input);
  if (!eat) return '';
  const mon = lang === 'sw' ? MONTHS_SW[eat.getUTCMonth()] : MONTHS_EN[eat.getUTCMonth()];
  return `${mon} ${eat.getUTCFullYear()}`;
}

/**
 * Formats short weekday & short month in Africa/Dar_es_Salaam, e.g. { weekday: "Fri", month: "Dec" }.
 */
export function formatWeekdayMonth(
  input: string | Date | number | null | undefined,
  lang: FormatLang = 'en'
): { weekday: string; month: string } {
  const eat = input != null ? toEatDate(input) : null;
  if (!eat) return { weekday: '', month: '' };
  return {
    weekday: lang === 'sw' ? DAYS_SW[eat.getUTCDay()] : DAYS_EN[eat.getUTCDay()],
    month: lang === 'sw' ? MONTHS_SW[eat.getUTCMonth()] : MONTHS_EN[eat.getUTCMonth()],
  };
}

/**
 * Formats relative time, e.g. "dakika 5 zilizopita" / "5 min ago".
 */
export function formatRelativeTime(
  input: string | Date | number | null | undefined,
  lang: FormatLang = 'en',
  nowInput: Date = new Date(serverNow())
): string {
  if (input == null) return '';
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '';

  const diffSec = Math.max(0, Math.floor((nowInput.getTime() - d.getTime()) / 1000));
  if (diffSec < 60) {
    return lang === 'sw' ? 'sasa hivi' : 'just now';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return lang === 'sw' ? `dakika ${diffMin} zilizopita` : `${diffMin} min ago`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return lang === 'sw' ? `saa ${diffHr} zilizopita` : `${diffHr}h ago`;
  }
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) {
    return lang === 'sw' ? `siku ${diffDays} zilizopita` : `${diffDays}d ago`;
  }
  return formatDateTime(d, lang, nowInput);
}

export type CountableUnit = 'order' | 'item' | 'dish' | 'review' | 'minute';

/**
 * Formats counts and plurals naturally in EN and SW:
 * e.g. formatCount(1, 'order', 'sw') -> "oda 1", formatCount(3, 'order', 'sw') -> "oda 3"
 *      formatCount(1, 'order', 'en') -> "1 order", formatCount(3, 'order', 'en') -> "3 orders"
 */
export function pickLocalized(lang: FormatLang, en: string, sw: string): string {
  return lang === 'sw' ? sw : en;
}

export function formatCount(
  count: number,
  unit: CountableUnit,
  lang: FormatLang = 'en'
): string {
  const n = Math.max(0, Math.round(count));
  if (lang === 'sw') {
    switch (unit) {
      case 'order':
        return `oda ${n}`;
      case 'item':
        return n === 1 ? 'kitu 1' : `vitu ${n}`;
      case 'dish':
        return n === 1 ? 'chakula 1' : `vyakula ${n}`;
      case 'review':
        return `tathmini ${n}`;
      case 'minute':
        return `dakika ${n}`;
    }
  }
  const singular = unit;
  const plural = unit === 'dish' ? 'dishes' : `${unit}s`;
  return `${n} ${n === 1 ? singular : plural}`;
}
