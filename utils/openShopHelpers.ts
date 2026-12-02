const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export function isPriceConfirmationStale(
  pricesConfirmedAt?: string | null,
  nowMs: number = Date.now()
): boolean {
  if (!pricesConfirmedAt) return true;
  const parsed = Date.parse(pricesConfirmedAt);
  if (Number.isNaN(parsed)) return true;
  return nowMs - parsed > SEVEN_DAYS_MS;
}

/**
 * Returns true if the new price differs by more than 50% up or down from the old price.
 */
export function isLargePriceChange(oldPriceTzs: number, newPriceTzs: number): boolean {
  if (!Number.isFinite(oldPriceTzs) || oldPriceTzs <= 0) return false;
  if (!Number.isFinite(newPriceTzs) || newPriceTzs <= 0) return false;
  return newPriceTzs > oldPriceTzs * 1.5 || newPriceTzs < oldPriceTzs * 0.5;
}
