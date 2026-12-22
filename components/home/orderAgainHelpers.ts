import { HomeOrderAgainItem } from '../../types/discoveryFeed';

export interface FlattenedOrderAgainDish {
  menuItemId: string;
  itemName: string;
  quantity: number;
  priceTzs: number;
  photoCardUrl: string | null;
  isAvailable: boolean;
  isSoldOutToday: boolean;
  hasModifiers: boolean;
  restaurantId: string;
  restaurantName: string;
  branchId: string;
}

/**
 * Flattens order-again history into unique dishes (newest first, capped at maxCount).
 * Drops items with missing IDs or invalid prices.
 */
export function flattenOrderAgainDishes(
  orderAgain: HomeOrderAgainItem[],
  maxCount = 10
): FlattenedOrderAgainDish[] {
  if (!Array.isArray(orderAgain) || orderAgain.length === 0) return [];
  const seen = new Set<string>();
  const out: FlattenedOrderAgainDish[] = [];

  for (const order of orderAgain) {
    if (!order || !Array.isArray(order.items)) continue;
    for (const item of order.items) {
      if (!item || !item.menuItemId || !item.itemName) continue;
      if (seen.has(item.menuItemId)) continue;
      if (item.priceTzs == null || item.priceTzs <= 0) continue;

      seen.add(item.menuItemId);
      out.push({
        menuItemId: item.menuItemId,
        itemName: item.itemName,
        quantity: item.quantity || 1,
        priceTzs: item.priceTzs,
        photoCardUrl: item.photoCardUrl ?? null,
        isAvailable: item.isAvailable !== false && !item.isSoldOutToday,
        isSoldOutToday: Boolean(item.isSoldOutToday),
        hasModifiers: Boolean(item.hasModifiers),
        restaurantId: order.restaurantId,
        restaurantName: order.restaurantName,
        branchId: order.branchId,
      });

      if (out.length >= maxCount) return out;
    }
  }

  return out;
}
