export type CheckoutLayoutMode = 'A' | 'B';

export interface ChooseCheckoutLayoutArgs {
  completedOrdersCount: number;
  hasSavedAddress: boolean;
  hasSavedPaymentNumber: boolean;
}

/**
 * First-order customers (0 completed orders) or customers missing both a saved
 * address and a saved payment number get Layout A (collapsing guided sections).
 * Returning customers with at least one completed order and saved details get Layout B.
 */
export function chooseCheckoutLayout(args: ChooseCheckoutLayoutArgs): CheckoutLayoutMode {
  if (args.completedOrdersCount <= 0) return 'A';
  if (!args.hasSavedAddress && !args.hasSavedPaymentNumber) return 'A';
  return 'B';
}
