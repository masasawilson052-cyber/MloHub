import { MenuItem, Order } from '../../types/domain';
import {
  prepareReorderItemWithCurrentMenu,
  ReorderItemPreparationResult,
} from './cartCore';

export interface ReorderCartAddPayload {
  dishId: string;
  dishName: string;
  dishNameSwahili?: string;
  description?: string;
  priceTzs: number;
  basePriceTzs: number;
  imageUrl?: string;
  restaurantId: string;
  restaurantName: string;
  branchId?: string;
  quantity: number;
  notes?: string;
}

export type ReorderExecutionResult =
  | {
      status: 'SUCCESS';
      addedCount: number;
      unavailableItemNames: string[];
    }
  | {
      status: 'ALL_UNAVAILABLE';
      unavailableItemNames: string[];
    }
  | {
      status: 'LOOKUP_FAILED';
      reason: string;
    };

/**
 * Reorders a completed order strictly against TODAY's live menu prices.
 * - If ANY menu lookup fails (LOOKUP_FAILED): adds NOTHING and returns LOOKUP_FAILED (never falls back to old prices or TZS 10,000).
 * - If some items are UNAVAILABLE: adds all READY items at currentItem.basePrice and returns unavailableItemNames for one consolidated note.
 * - If all items are UNAVAILABLE: adds NOTHING and returns ALL_UNAVAILABLE.
 */
export async function executeOrderAgain(params: {
  order: Order;
  addToCart: (item: ReorderCartAddPayload) => Promise<any>;
  prepareItem?: (args: {
    menuItemId?: string;
    historicalModifiers?: any;
  }) => Promise<ReorderItemPreparationResult>;
}): Promise<ReorderExecutionResult> {
  const { order, addToCart } = params;
  const items = order.items || [];
  if (items.length === 0) {
    return { status: 'ALL_UNAVAILABLE', unavailableItemNames: [] };
  }

  const prepare = params.prepareItem || prepareReorderItemWithCurrentMenu;
  const readyToAdd: Array<{ currentItem: MenuItem; qty: number; notes?: string; fallbackName: string }> = [];
  const unavailableItemNames: string[] = [];

  // Phase 1: Verify EVERY item against current menu BEFORE mutating the cart.
  // If any lookup fails, abort cleanly with 0 items added.
  for (const it of items) {
    let prep: ReorderItemPreparationResult;
    try {
      prep = await prepare({
        menuItemId: it.menuItemId,
        historicalModifiers: it.selectedModifiers,
      });
    } catch (err: any) {
      return {
        status: 'LOOKUP_FAILED',
        reason: err?.message || 'Unable to verify current menu prices. Please try again.',
      };
    }

    if (prep.status === 'LOOKUP_FAILED') {
      return {
        status: 'LOOKUP_FAILED',
        reason: prep.reason || 'Unable to verify current menu prices. Please try again.',
      };
    }

    if (prep.status === 'UNAVAILABLE') {
      unavailableItemNames.push(it.itemNameSnapshot || 'Menu Item');
      continue;
    }

    readyToAdd.push({
      currentItem: prep.currentItem,
      qty: Math.max(1, it.quantity || 1),
      notes: it.specialNotes,
      fallbackName: it.itemNameSnapshot || 'Menu Item',
    });
  }

  if (readyToAdd.length === 0) {
    return {
      status: 'ALL_UNAVAILABLE',
      unavailableItemNames,
    };
  }

  // Phase 2: Add all available dishes strictly at TODAY's live price (currentItem.basePrice)
  for (const entry of readyToAdd) {
    const { currentItem, qty, notes, fallbackName } = entry;
    const livePrice = Number(currentItem.basePrice);
    if (!Number.isFinite(livePrice) || livePrice < 0) {
      return {
        status: 'LOOKUP_FAILED',
        reason: 'Received invalid live price for menu item.',
      };
    }

    await addToCart({
      dishId: currentItem.id,
      dishName: currentItem.nameEn || currentItem.name || fallbackName,
      dishNameSwahili: currentItem.nameSw,
      description: currentItem.description,
      priceTzs: livePrice,
      basePriceTzs: livePrice,
      imageUrl: currentItem.imageUrl,
      restaurantId: order.restaurantId,
      restaurantName: order.restaurantName || 'Restaurant',
      branchId: order.branchId,
      quantity: qty,
      notes,
    });
  }

  return {
    status: 'SUCCESS',
    addedCount: readyToAdd.length,
    unavailableItemNames,
  };
}
