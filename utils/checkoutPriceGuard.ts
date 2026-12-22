import type { ServerOrderPricingPreview } from './cartOfferProgress';
import type { SubmitMenuOrderDTO } from '../services/OrderService';

export interface PreviewOrderPricingParams {
  branchId: string;
  items: { menuItemId: string; quantity: number; selectedModifiers?: any }[];
  fulfillmentType: string;
  deliveryQuoteId?: string | null;
  deliveryZoneId?: string | null;
  paymentMethod?: string | null;
  promotionCode?: string | null;
}

export function parsePriceChangedError(err: unknown): number | null {
  const msg =
    err && typeof err === 'object' && 'message' in err
      ? String((err as { message?: unknown }).message ?? '')
      : String(err ?? '');
  const match = msg.match(/PRICE_CHANGED:(\d+)/);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? parsed : null;
}

export function resolvePreviewDiscountTitle(
  preview: Pick<ServerOrderPricingPreview, 'promotionTitleEn' | 'promotionTitleSw'> | null,
  language: string
): string | null {
  if (!preview) return null;
  if (language === 'sw') {
    return preview.promotionTitleSw || preview.promotionTitleEn || null;
  }
  return preview.promotionTitleEn || preview.promotionTitleSw || null;
}

export function normalizePreviewPaymentMethod(method?: string | null): string | null {
  if (!method) return null;
  const trimmed = method.trim().toUpperCase();
  if (!trimmed) return null;
  if (trimmed === 'MPESA') return 'M_PESA';
  return trimmed;
}

export function buildPreviewOrderPricingParams(args: {
  branchId: string;
  items: { dishId: string; quantity: number; selectedModifiers?: any; rpcModifiersPayload?: any }[];
  fulfillment: 'Delivery' | 'Dine-In' | 'Takeaway';
  deliveryQuoteId?: string | null;
  deliveryZoneId?: string | null;
  paymentMethod?: string | null;
  appliedPromoCode?: string | null;
}): PreviewOrderPricingParams {
  return {
    branchId: args.branchId,
    items: args.items.map((it) => ({
      menuItemId: it.dishId,
      quantity: it.quantity,
      selectedModifiers: it.rpcModifiersPayload || it.selectedModifiers || null,
    })),
    fulfillmentType: args.fulfillment,
    deliveryQuoteId: args.fulfillment === 'Delivery' ? (args.deliveryQuoteId ?? null) : null,
    deliveryZoneId: args.fulfillment === 'Delivery' ? (args.deliveryZoneId ?? null) : null,
    paymentMethod: normalizePreviewPaymentMethod(args.paymentMethod),
    promotionCode: args.appliedPromoCode?.trim() || null,
  };
}

export type CheckoutBlockCode =
  | 'EMPTY'
  | 'OFFLINE'
  | 'SUBMITTING'
  | 'BELOW_MINIMUM'
  | 'CLOSED'
  | 'ITEM_UNAVAILABLE'
  | 'PREVIEW_LOADING'
  | 'PREVIEW_ERROR';

export function checkoutBlockReason(args: {
  isEmpty?: boolean;
  isOnline?: boolean;
  isSubmitting?: boolean;
  isClosed?: boolean;
  hasUnavailableItems?: boolean;
  isDeliveryUnderMinimum: boolean;
  isPreviewLoading: boolean;
  previewError: string | null;
  serverPreview: ServerOrderPricingPreview | null;
}): CheckoutBlockCode | null {
  if (args.isEmpty) return 'EMPTY';
  if (args.isOnline === false) return 'OFFLINE';
  if (args.isSubmitting) return 'SUBMITTING';
  if (args.isClosed) return 'CLOSED';
  if (args.hasUnavailableItems) return 'ITEM_UNAVAILABLE';
  if (args.isDeliveryUnderMinimum) return 'BELOW_MINIMUM';
  if (args.isPreviewLoading) return 'PREVIEW_LOADING';
  if (args.previewError || !args.serverPreview) return 'PREVIEW_ERROR';
  return null;
}

export function canPlaceCheckoutOrder(args: {
  isOnline: boolean;
  isSubmitting: boolean;
  isDeliveryUnderMinimum: boolean;
  isPreviewLoading: boolean;
  previewError: string | null;
  serverPreview: ServerOrderPricingPreview | null;
}): boolean {
  return checkoutBlockReason(args) === null;
}

export interface CheckoutGuardResult<TOrder> {
  ok: boolean;
  order?: TOrder;
  priceChangedNewTotal?: number;
  refreshedPreview?: ServerOrderPricingPreview | null;
  error?: unknown;
}

export async function submitOrderWithPriceGuard<TOrder>(args: {
  dto: SubmitMenuOrderDTO;
  previewParams: PreviewOrderPricingParams;
  submitOrder: (_dto: SubmitMenuOrderDTO) => Promise<TOrder>;
  previewOrderPricing: (_params: PreviewOrderPricingParams) => Promise<ServerOrderPricingPreview | null>;
}): Promise<CheckoutGuardResult<TOrder>> {
  try {
    const order = await args.submitOrder(args.dto);
    return { ok: true, order };
  } catch (err) {
    const newTotal = parsePriceChangedError(err);
    if (newTotal !== null) {
      let refreshedPreview: ServerOrderPricingPreview | null = null;
      try {
        refreshedPreview = await args.previewOrderPricing(args.previewParams);
      } catch {
        refreshedPreview = null;
      }
      return {
        ok: false,
        priceChangedNewTotal: newTotal,
        refreshedPreview,
        error: err,
      };
    }
    return { ok: false, error: err };
  }
}
