import { supabase, isSupabaseConfigured } from '../../lib/supabase';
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
  modifiers?: any[];
}

export interface ReorderPreviewAvailableItem {
  menu_item_id: string;
  name: string;
  price_tzs: number;
  quantity: number;
  selected_modifiers?: any;
  special_notes?: string;
}

export interface ReorderPreviewPriceChangedItem {
  menu_item_id: string;
  name: string;
  historical_price_tzs: number;
  current_price_tzs: number;
  quantity: number;
  selected_modifiers?: any;
  special_notes?: string;
}

export interface ReorderPreviewUnavailableItem {
  menu_item_id?: string;
  name: string;
  reason?: string;
  category_id?: string;
}

export interface ReorderServerPreview {
  restaurant_available: boolean;
  restaurant_id?: string;
  branch_id?: string;
  opens_at?: string;
  available_items: ReorderPreviewAvailableItem[];
  price_changed_items: ReorderPreviewPriceChangedItem[];
  unavailable_items: ReorderPreviewUnavailableItem[];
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

const previewCache = new Map<string, ReorderServerPreview>();

export function clearReorderPreviewCache(): void {
  previewCache.clear();
}

export function computeReorderPreviewTotal(preview: ReorderServerPreview | null): {
  availableCount: number;
  totalCount: number;
  totalTzs: number;
} {
  if (!preview) {
    return { availableCount: 0, totalCount: 0, totalTzs: 0 };
  }
  const avail = preview.available_items || [];
  const changed = preview.price_changed_items || [];
  const unavail = preview.unavailable_items || [];

  let totalTzs = 0;
  for (const it of avail) {
    totalTzs += Math.max(0, Number(it.price_tzs) || 0) * Math.max(1, Number(it.quantity) || 1);
  }
  for (const it of changed) {
    // Strictly use TODAY's current_price_tzs, never historical_price_tzs
    totalTzs +=
      Math.max(0, Number(it.current_price_tzs) || 0) * Math.max(1, Number(it.quantity) || 1);
  }

  const availableCount = avail.length + changed.length;
  const totalCount = availableCount + unavail.length;
  return { availableCount, totalCount, totalTzs };
}

export async function previewOrderAgain(
  orderId: string,
  options: { useCache?: boolean } = {}
): Promise<ReorderServerPreview> {
  if (options.useCache !== false && previewCache.has(orderId)) {
    return previewCache.get(orderId)!;
  }
  if (!isSupabaseConfigured()) {
    throw new Error('Menu price verification requires a live connection.');
  }
  const { data, error } = await supabase.rpc('prepare_reorder_secure', {
    p_order_id: orderId,
  });
  if (error || !data) {
    throw new Error(error?.message || 'Unable to verify current menu prices.');
  }
  const normalized: ReorderServerPreview = {
    restaurant_available: Boolean((data as any).restaurant_available),
    restaurant_id: (data as any).restaurant_id,
    branch_id: (data as any).branch_id,
    opens_at: (data as any).opens_at,
    available_items: Array.isArray((data as any).available_items) ? (data as any).available_items : [],
    price_changed_items: Array.isArray((data as any).price_changed_items)
      ? (data as any).price_changed_items
      : [],
    unavailable_items: Array.isArray((data as any).unavailable_items)
      ? (data as any).unavailable_items
      : [],
  };
  previewCache.set(orderId, normalized);
  return normalized;
}

/**
 * Reorders a completed order strictly against TODAY's live menu prices.
 * Never adds anything at an old/historical price, and adds nothing if the lookup fails.
 */
export async function executeOrderAgain(params: {
  order: Order;
  addToCart: (item: ReorderCartAddPayload) => Promise<any>;
  preview?: ReorderServerPreview;
  prepareItem?: (args: {
    menuItemId?: string;
    historicalModifiers?: any;
  }) => Promise<ReorderItemPreparationResult>;
}): Promise<ReorderExecutionResult> {
  const { order, addToCart } = params;

  // Path A: Server-verified preview (prepare_reorder_secure)
  if (params.preview) {
    const pv = params.preview;
    if (!pv.restaurant_available) {
      return {
        status: 'ALL_UNAVAILABLE',
        unavailableItemNames: (pv.unavailable_items || []).map((u) => u.name),
      };
    }

    const unavailableItemNames = (pv.unavailable_items || []).map((u) => u.name);
    const toAdd: Array<{
      dishId: string;
      name: string;
      livePrice: number;
      qty: number;
      notes?: string;
      modifiers?: any[];
    }> = [];

    for (const it of pv.available_items || []) {
      const livePrice = Number(it.price_tzs);
      if (!Number.isFinite(livePrice) || livePrice < 0) {
        return { status: 'LOOKUP_FAILED', reason: 'Invalid current price from server.' };
      }
      toAdd.push({
        dishId: it.menu_item_id,
        name: it.name,
        livePrice,
        qty: Math.max(1, it.quantity || 1),
        notes: it.special_notes,
        modifiers: Array.isArray(it.selected_modifiers) ? it.selected_modifiers : undefined,
      });
    }

    for (const it of pv.price_changed_items || []) {
      const livePrice = Number(it.current_price_tzs);
      if (!Number.isFinite(livePrice) || livePrice < 0) {
        return { status: 'LOOKUP_FAILED', reason: 'Invalid updated price from server.' };
      }
      toAdd.push({
        dishId: it.menu_item_id,
        name: it.name,
        livePrice,
        qty: Math.max(1, it.quantity || 1),
        notes: it.special_notes,
        modifiers: Array.isArray(it.selected_modifiers) ? it.selected_modifiers : undefined,
      });
    }

    if (toAdd.length === 0) {
      return { status: 'ALL_UNAVAILABLE', unavailableItemNames };
    }

    for (const entry of toAdd) {
      await addToCart({
        dishId: entry.dishId,
        dishName: entry.name,
        priceTzs: entry.livePrice,
        basePriceTzs: entry.livePrice,
        restaurantId: pv.restaurant_id || order.restaurantId,
        restaurantName: order.restaurantName || 'Restaurant',
        branchId: pv.branch_id || order.branchId,
        quantity: entry.qty,
        notes: entry.notes,
        modifiers: entry.modifiers,
      });
    }

    return {
      status: 'SUCCESS',
      addedCount: toAdd.length,
      unavailableItemNames,
    };
  }

  // Path B: Item-by-item live verification (used when no pre-fetched preview is passed)
  const items = order.items || [];
  if (items.length === 0) {
    return { status: 'ALL_UNAVAILABLE', unavailableItemNames: [] };
  }

  const prepare = params.prepareItem || prepareReorderItemWithCurrentMenu;
  const readyToAdd: Array<{ currentItem: MenuItem; qty: number; notes?: string; fallbackName: string }> = [];
  const unavailableItemNames: string[] = [];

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
    return { status: 'ALL_UNAVAILABLE', unavailableItemNames };
  }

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
