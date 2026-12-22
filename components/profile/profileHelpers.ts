import { MobileMoneyDbMethod, SavedPaymentNumber } from '../../repositories/paymentNumbers.repository';
import { CustomerSavedAddress } from '../../types/domain';

export function getInitials(name?: string | null): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'MH';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function formatMaskedPhone(phone?: string | null): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 6) return phone || '';
  const tail = digits.slice(-3);
  const prefix = digits.startsWith('255') ? `+255 ${digits.slice(3, 6)}` : digits.slice(0, 4);
  return `${prefix} ••• ${tail}`;
}

export function normalizeTzMsisdn(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (/^255[67]\d{8}$/.test(digits)) return `+${digits}`;
  if (/^0[67]\d{8}$/.test(digits)) return `+255${digits.slice(1)}`;
  if (/^[67]\d{8}$/.test(digits)) return `+255${digits}`;
  return null;
}

export function formatPaymentMethodName(method: MobileMoneyDbMethod): string {
  if (method === 'M_PESA') return 'M-Pesa';
  if (method === 'AIRTEL_MONEY') return 'Airtel Money';
  if (method === 'MIXX_BY_YAS') return 'Mixx by Yas';
  return 'HaloPesa';
}

export function buildFavouritesSummary(
  restaurantCount: number,
  dishCount: number,
  t: (_key: string, _vars?: Record<string, string | number>) => string
): string {
  if (restaurantCount === 0 && dishCount === 0) {
    return t('profileRowFavouritesEmpty');
  }
  return t('profileRowFavouritesSummary', {
    restaurants: restaurantCount,
    dishes: dishCount,
  });
}

export function buildAddressesSummary(
  addresses: CustomerSavedAddress[],
  t: (_key: string, _vars?: Record<string, string | number>) => string
): string {
  if (!addresses || addresses.length === 0) {
    return t('profileRowAddressesEmpty');
  }
  return addresses
    .slice(0, 3)
    .map((a) => a.label)
    .join(', ');
}

export function buildPaymentNumbersSummary(
  numbers: SavedPaymentNumber[],
  t: (_key: string, _vars?: Record<string, string | number>) => string
): string {
  if (!numbers || numbers.length === 0) {
    return t('profileRowPaymentNumbersEmpty');
  }
  const def = numbers.find((n) => n.isDefault) || numbers[0];
  return t('profileRowPaymentNumbersDefault', {
    method: formatPaymentMethodName(def.method),
    masked: def.masked,
  });
}

export function buildNotificationSummary(
  ordersEnabled: boolean,
  offersEnabled: boolean,
  t: (_key: string, _vars?: Record<string, string | number>) => string
): string {
  return t('profileRowNotificationsSummary', {
    orders: ordersEnabled ? t('profileRowNotifOn') : t('profileRowNotifOff'),
    offers: offersEnabled ? t('profileRowNotifOn') : t('profileRowNotifOff'),
  });
}

export interface DeletionPreviewData {
  activeOrdersCount: number;
  pendingPaymentsCount: number;
  refundsInProgressCount: number;
  refundsTotalTzs: number;
  refundProviderLabel?: string | null;
  blocked: boolean;
}

export function mapDeletionPreview(raw: any): DeletionPreviewData {
  const activeOrdersCount = Number(raw?.active_orders_count ?? raw?.activeOrdersCount ?? 0);
  const pendingPaymentsCount = Number(raw?.pending_payments_count ?? raw?.pendingPaymentsCount ?? 0);
  const refundsInProgressCount = Number(raw?.refunds_in_progress_count ?? raw?.refundsInProgressCount ?? 0);
  const refundsTotalTzs = Number(raw?.refunds_total_tzs ?? raw?.refundsTotalTzs ?? 0);
  const blocked = Boolean(raw?.blocked ?? (activeOrdersCount > 0 || pendingPaymentsCount > 0));
  return {
    activeOrdersCount,
    pendingPaymentsCount,
    refundsInProgressCount,
    refundsTotalTzs,
    refundProviderLabel: raw?.refund_provider_label ?? raw?.refundProviderLabel ?? null,
    blocked,
  };
}
