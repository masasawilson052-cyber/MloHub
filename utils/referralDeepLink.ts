import { formatNumber } from './format';

export const REFERRAL_CODE_REGEX = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6,8}$/;

export function normalizeReferralCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase();
  return REFERRAL_CODE_REGEX.test(cleaned) ? cleaned : null;
}

export function extractReferralCodeFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = url.match(/[?&]ref=([^&#]+)/i);
  if (!match?.[1]) return null;
  try {
    return normalizeReferralCode(decodeURIComponent(match[1]));
  } catch {
    return normalizeReferralCode(match[1]);
  }
}

export function buildReferralShareLink(code: string): string {
  const normalized = normalizeReferralCode(code) ?? code.trim().toUpperCase();
  return `https://mlohub.app/?ref=${encodeURIComponent(normalized)}`;
}

export function buildReferralShareMessage(
  code: string,
  lang: 'en' | 'sw',
  friendTzs: number,
  minOrderTzs: number
): string {
  const link = buildReferralShareLink(code);
  const friendFmt = formatNumber(friendTzs);
  const minFmt = formatNumber(minOrderTzs);
  if (lang === 'sw') {
    return `Agiza chakula kwenye MloHub na upate punguzo la TZS ${friendFmt} kwa oda yako ya kwanza kuanzia TZS ${minFmt}! Tumia kodi yangu ${code} au bonyeza hapa: ${link}`;
  }
  return `Order food on MloHub and get TZS ${friendFmt} off your first order over TZS ${minFmt}! Use my code ${code} or tap here: ${link}`;
}

export function buildWhatsAppInviteUrl(
  code: string,
  lang: 'en' | 'sw',
  friendTzs: number,
  minOrderTzs: number
): string {
  const msg = buildReferralShareMessage(code, lang, friendTzs, minOrderTzs);
  return `https://wa.me/?text=${encodeURIComponent(msg)}`;
}
