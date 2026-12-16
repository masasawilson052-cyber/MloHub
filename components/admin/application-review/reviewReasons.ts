import { serverNow } from '../../../utils/eatTime';

export interface ReviewReasonPreset {
  code: string;
  labelEn: string;
  labelSw: string;
}

export const REVIEW_REJECT_REASONS: ReviewReasonPreset[] = [
  { code: 'BLURRY', labelEn: 'Blurry / unreadable', labelSw: 'Haisomeki / ina ukungu' },
  { code: 'EXPIRED', labelEn: 'Expired', labelSw: 'Muda wake umeisha' },
  { code: 'NAME_MISMATCH', labelEn: 'Name does not match', labelSw: 'Jina halilingani' },
  { code: 'WRONG_DOCUMENT', labelEn: 'Wrong document', labelSw: 'Nyaraka isiyo sahihi' },
  { code: 'NOT_AT_PIN', labelEn: 'Photo not taken at the pin', labelSw: 'Picha haikupigwa kwenye eneo la ramani' },
  { code: 'LOOKS_COPIED', labelEn: 'Looks copied', labelSw: 'Inaonekana imenakiliwa' },
];

export const ITEM_LABELS: Record<string, { en: string; sw: string }> = {
  BUSINESS_LICENSE: { en: 'Business licence', sw: 'leseni ya biashara' },
  TIN_DOCUMENT: { en: 'TIN certificate', sw: 'cheti cha TIN' },
  FOOD_OPERATION_DOCUMENT: { en: 'Food premises permit', sw: 'kibali cha chakula/afya' },
  STOREFRONT: { en: 'Storefront photo', sw: 'picha ya mbele ya duka' },
  KITCHEN: { en: 'Kitchen photo', sw: 'picha ya jiko' },
  VIDEO: { en: 'Walk-through video', sw: 'video ya matembezi' },
};

export function getItemLabel(key: string, lang: 'en' | 'sw'): string {
  const entry = ITEM_LABELS[key];
  if (!entry) return key;
  return lang === 'sw' ? entry.sw : entry.en;
}

export function formatBilingualReason(code: string, note?: string): {
  en: string;
  sw: string;
  combined: string;
} {
  const preset = REVIEW_REJECT_REASONS.find((r) => r.code === code);
  const baseEn = preset ? preset.labelEn : code;
  const baseSw = preset ? preset.labelSw : code;
  const cleanNote = note?.trim();
  const en = cleanNote ? `${baseEn} — ${cleanNote}` : baseEn;
  const sw = cleanNote ? `${baseSw} — ${cleanNote}` : baseSw;
  return { en, sw, combined: `${en} | ${sw}` };
}

export function parseStoredReason(raw?: string | null, lang: 'en' | 'sw' = 'en'): string {
  if (!raw) return '';
  if (raw.includes(' | ')) {
    const [enPart, swPart] = raw.split(' | ');
    return lang === 'sw' ? (swPart || enPart).trim() : (enPart || swPart).trim();
  }
  return raw;
}

/**
 * Computes waiting time in EAT (UTC+3) working hours (Mon-Sat, 08:00-18:00).
 * Turns 'warning' (orange) after 8 working hours and 'danger' (red) after 24 working hours.
 */
export function computeApplicationWaitSla(isoTimestamp?: string | null, nowMs = serverNow()): {
  workingHours: number;
  elapsedHours: number;
  severity: 'normal' | 'warning' | 'danger';
  labelEn: string;
  labelSw: string;
} {
  if (!isoTimestamp) {
    return {
      workingHours: 0,
      elapsedHours: 0,
      severity: 'normal',
      labelEn: 'waiting 0 h',
      labelSw: 'inasubiri saa 0',
    };
  }
  const startMs = new Date(isoTimestamp).getTime();
  if (!Number.isFinite(startMs) || startMs >= nowMs) {
    return {
      workingHours: 0,
      elapsedHours: 0,
      severity: 'normal',
      labelEn: 'waiting 0 h',
      labelSw: 'inasubiri saa 0',
    };
  }

  const elapsedHours = Math.max(0, Math.floor((nowMs - startMs) / 3600000));
  const eatOffsetMs = 3 * 3600000;
  let workingMinutes = 0;
  // Step by 15 minutes up to 30 days max for fast deterministic calculation
  const cappedEnd = Math.min(nowMs, startMs + 30 * 86400000);
  const stepMs = 15 * 60000;
  for (let t = startMs; t < cappedEnd; t += stepMs) {
    const eatDate = new Date(t + eatOffsetMs);
    const day = eatDate.getUTCDay(); // 0 = Sun, 1..6 = Mon..Sat
    const hour = eatDate.getUTCHours();
    if (day >= 1 && day <= 6 && hour >= 8 && hour < 18) {
      workingMinutes += 15;
    }
  }
  const workingHours = Math.floor(workingMinutes / 60);
  const displayHours = workingHours > 0 ? workingHours : elapsedHours;
  const severity: 'normal' | 'warning' | 'danger' =
    workingHours >= 24 ? 'danger' : workingHours >= 8 ? 'warning' : 'normal';

  return {
    workingHours,
    elapsedHours,
    severity,
    labelEn: `waiting ${displayHours} h`,
    labelSw: `inasubiri saa ${displayHours}`,
  };
}
