const DAR_ES_SALAAM_OFFSET_MS = 3 * 60 * 60 * 1000;

function formatEatClock(isoOrDate: string | Date | null | undefined): string | null {
  if (!isoOrDate) return null;
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return null;
  const eat = new Date(d.getTime() + DAR_ES_SALAAM_OFFSET_MS);
  const hh = String(eat.getUTCHours()).padStart(2, '0');
  const mm = String(eat.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Formats an arrival window in Africa/Dar_es_Salaam (UTC+3), 24-hour clock,
 * independent of the device's local timezone (UI-06).
 */
export function formatArrivalWindow(
  from: string | Date | null | undefined,
  to: string | Date | null | undefined,
  _lang?: 'en' | 'sw'
): string | null {
  const fromStr = formatEatClock(from);
  const toStr = formatEatClock(to);
  if (!fromStr || !toStr) return null;
  return `${fromStr} \u2013 ${toStr}`;
}

/**
 * Formats an ETA minute range in English ("25\u201335 min") or Swahili ("dk 25\u201335").
 */
export function formatEtaRange(
  min: number | null | undefined,
  max: number | null | undefined,
  lang: 'en' | 'sw' = 'en'
): string {
  const safeMin = Math.max(10, Math.round(Number(min ?? 15)));
  const safeMax = Math.max(safeMin, Math.round(Number(max ?? safeMin + 10)));
  if (lang === 'sw') {
    return `dk ${safeMin}\u2013${safeMax}`;
  }
  return `${safeMin}\u2013${safeMax} min`;
}

export type OrderDropoffPreference = 'HAND_TO_ME' | 'MEET_AT_GATE' | 'LEAVE_AT_DOOR';

export function formatDropoffPreferenceLabel(
  pref: OrderDropoffPreference | string | null | undefined,
  lang: 'en' | 'sw' = 'en'
): string | null {
  if (!pref) return null;
  switch (pref) {
    case 'HAND_TO_ME':
      return lang === 'sw' ? 'Mpe mteja mkononi' : 'Hand it to customer';
    case 'MEET_AT_GATE':
      return lang === 'sw' ? 'Kutana getini' : 'Meet at gate';
    case 'LEAVE_AT_DOOR':
      return lang === 'sw' ? 'Acha mlangoni' : 'Leave at door';
    default:
      return null;
  }
}

export function formatUtensilsLabel(
  wantsUtensils: boolean | null | undefined,
  lang: 'en' | 'sw' = 'en'
): string | null {
  if (wantsUtensils == null) return null;
  if (wantsUtensils) {
    return lang === 'sw' ? 'Weka vijiko na leso' : 'Include utensils & napkins';
  }
  return lang === 'sw' ? 'Hakuna vijiko' : 'No utensils';
}
