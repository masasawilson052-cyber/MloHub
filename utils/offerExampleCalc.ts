export type OfferExampleKind =
  | 'SPEND_X_SAVE_Y'
  | 'FREE_DELIVERY'
  | 'DISH_DEAL'
  | 'FIRST_ORDER_AT_RESTAURANT';

export interface OfferExampleInput {
  sampleSubtotalTzs: number;
  sampleDeliveryFeeTzs?: number;
  kind: OfferExampleKind;
  minSubtotalTzs?: number;
  discountPercent?: number | null;
  discountFixedTzs?: number | null;
  maxDiscountTzs?: number | null;
  commissionBps?: number;
}

export interface OfferExampleResult {
  customerSavesTzs: number;
  restaurantReceivesBeforeCommissionTzs: number;
  commissionTzs: number;
  netReceiveTzs: number;
}

/**
 * Computes the TZS example shown before saving an offer using the exact same
 * integer-division rules as `_price_order_internal` & `finalize_payment_capture_rpc`.
 */
export function computeOfferExample(input: OfferExampleInput): OfferExampleResult {
  const subtotal = Math.max(0, Math.floor(input.sampleSubtotalTzs));
  const delivery = Math.max(0, Math.floor(input.sampleDeliveryFeeTzs ?? 0));
  const minSub = Math.max(0, Math.floor(input.minSubtotalTzs ?? 0));
  const commBps = Math.max(0, Math.floor(input.commissionBps ?? 800));

  let saves = 0;
  if (subtotal >= minSub) {
    if (input.kind === 'FREE_DELIVERY') {
      if (input.discountPercent != null) {
        saves = Math.floor((delivery * input.discountPercent) / 100);
      } else if (input.discountFixedTzs != null) {
        saves = input.discountFixedTzs;
      } else {
        saves = delivery;
      }
      if (input.maxDiscountTzs != null) saves = Math.min(saves, input.maxDiscountTzs);
      saves = Math.min(saves, delivery);
    } else {
      if (input.discountPercent != null) {
        saves = Math.floor((subtotal * input.discountPercent) / 100);
      } else if (input.discountFixedTzs != null) {
        saves = input.discountFixedTzs;
      }
      if (input.maxDiscountTzs != null) saves = Math.min(saves, input.maxDiscountTzs);
      saves = Math.min(saves, subtotal);
    }
  }

  const restaurantDisc = input.kind === 'FREE_DELIVERY' ? 0 : saves;
  const commBase = Math.max(0, subtotal - restaurantDisc);
  const commissionTzs = Math.floor((commBase * commBps + 5000) / 10000);
  const beforeComm = Math.max(0, subtotal - restaurantDisc);
  const netReceiveTzs = Math.max(0, beforeComm - commissionTzs);

  return {
    customerSavesTzs: saves,
    restaurantReceivesBeforeCommissionTzs: beforeComm,
    commissionTzs,
    netReceiveTzs,
  };
}
