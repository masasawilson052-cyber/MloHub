import { translate } from '../i18n/translate';

export interface CanonicalRatingInput {
  average: number | null;
  count: number;
  isNew?: boolean;
}

/**
 * Prompt P3-4: Single canonical rating display used identically on Home, Reviews,
 * Health card, and customer views.
 * - Below 3 published reviews (or null average): "New" / "Mpya"
 * - 3+ reviews: "4.5 · 8 reviews" / "4.5 · maoni 8"
 */
export function formatCanonicalRating(
  summary: CanonicalRatingInput | null | undefined,
  language: 'en' | 'sw' = 'en'
): string {
  const count = Number(summary?.count ?? 0);
  const avg = summary?.average;
  if (summary?.isNew || count < 3 || typeof avg !== 'number' || !Number.isFinite(avg) || avg <= 0) {
    return translate('portal.ratings.newBadge', language);
  }
  return translate('portal.ratings.summaryLine', language, {
    avg: avg.toFixed(1),
    count: String(count),
  });
}
