import { formatNumber } from './format';

export interface ServerOrderPricingPreview {
  subtotalTzs: number;
  serviceFeeTzs: number;
  deliveryFeeTzs: number;
  discountTzs: number;
  vatTzs: number;
  totalTzs: number;
  etaMin?: number;
  etaMax?: number;
  arriveFrom?: string | null;
  arriveTo?: string | null;
  etaSource?: 'ROUTE' | 'DISTANCE';
  promotionId: string | null;
  promotionCode: string | null;
  promotionKind: string | null;
  promotionTitleEn: string | null;
  promotionTitleSw: string | null;
  promotionWarning: {
    code: string;
    message?: string;
    amountMissingTzs?: number | null;
  } | null;
}

export interface CartOfferProgressBanner {
  tone: 'success' | 'info' | 'warning';
  text: string;
}

/**
 * Formats a server-authoritative pricing preview into a bilingual cart progress/savings line.
 * Never computes discounts on the client (Rule L).
 */
export function formatCartOfferProgress(
  preview: ServerOrderPricingPreview | null | undefined,
  language: 'en' | 'sw',
): CartOfferProgressBanner | null {
  if (!preview) return null;

  if (preview.discountTzs > 0) {
    const saved = formatNumber(preview.discountTzs);
    const title = language === 'sw' ? preview.promotionTitleSw : preview.promotionTitleEn;
    if (language === 'sw') {
      return {
        tone: 'success',
        text: title ? `${title} · Unaokoa TZS ${saved}` : `Ofa imetumika · Unaokoa TZS ${saved}`,
      };
    }
    return {
      tone: 'success',
      text: title ? `${title} · Saving TZS ${saved}` : `Offer applied · Saving TZS ${saved}`,
    };
  }

  const warn = preview.promotionWarning;
  if (!warn) return null;

  if (warn.code === '400 PROMO_MIN_SUBTOTAL_NOT_MET' && warn.amountMissingTzs && warn.amountMissingTzs > 0) {
    const missing = formatNumber(warn.amountMissingTzs);
    return {
      tone: 'info',
      text:
        language === 'sw'
          ? `Ongeza TZS ${missing} zaidi kufungua ofa yako`
          : `Add TZS ${missing} more to unlock your offer`,
    };
  }

  if (warn.code === '403 PROMO_PHONE_VERIFICATION_REQUIRED') {
    return {
      tone: 'warning',
      text:
        language === 'sw'
          ? 'Thibitisha namba yako ya simu kutumia ofa hii'
          : 'Verify your phone number to use this offer',
    };
  }

  if (warn.code === '409 PROMO_ALREADY_USED') {
    return {
      tone: 'warning',
      text:
        language === 'sw'
          ? 'Umeshatumia ofa hii tayari'
          : 'You have already used this offer',
    };
  }

  if (warn.code === '409 PROMO_EXHAUSTED') {
    return {
      tone: 'warning',
      text:
        language === 'sw'
          ? 'Ofa hii imemalizika kwa sasa'
          : 'This offer has reached its limit',
    };
  }

  return {
    tone: 'warning',
    text:
      language === 'sw'
        ? 'Kodi ya ofa si sahihi au haifai kwa oda hii'
        : 'Promo code is invalid or not eligible for this order',
  };
}
