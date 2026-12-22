import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildDishModifierPayload,
  buildInitialDishSelections,
  computeDishUnitAndTotal,
  toggleDishOption,
  validateDishSelection,
} from '../components/dish-sheet/dishSelection';
import { summarizeCartChanges } from '../services/cart/cartChanges';
import {
  mergeCartItemList,
  normalizeCartItemInput,
  processCartAddRequest,
} from '../services/cart/cartCore';
import {
  clearCartStorage,
  loadCartFromStorage,
  saveCartToStorage,
} from '../utils/cartStorage';
import { checkoutBlockReason } from '../utils/checkoutPriceGuard';
import { DISCOVERY_EN } from '../i18n/discovery.en';
import { DISCOVERY_SW } from '../i18n/discovery.sw';
import type { MenuModifierGroup } from '../types/domain';

export async function runUi08DishSheetAndCartTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  async function check(name: string, fn: () => void | Promise<void>) {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] ${name}`);
    } catch (err) {
      failed++;
      console.error(`  [FAIL] ${name}:`, err);
    }
  }

  const sizeGroup: MenuModifierGroup = {
    id: 'grp-size',
    menuItemId: 'dish-1',
    name: 'Size',
    isRequired: true,
    minSelections: 1,
    maxSelections: 1,
    minSelect: 1,
    maxSelect: 1,
    sortOrder: 1,
    createdAt: '',
    options: [
      { id: 'opt-reg', groupId: 'grp-size', name: 'Regular', priceDeltaTzs: 0, isAvailable: true, sortOrder: 1, createdAt: '' },
      { id: 'opt-lg', groupId: 'grp-size', name: 'Large', priceDeltaTzs: 2500, isAvailable: true, sortOrder: 2, createdAt: '' },
    ],
  };

  const extrasGroup: MenuModifierGroup = {
    id: 'grp-extras',
    menuItemId: 'dish-1',
    name: 'Extras',
    isRequired: false,
    minSelections: 0,
    maxSelections: 2,
    minSelect: 0,
    maxSelect: 2,
    sortOrder: 2,
    createdAt: '',
    options: [
      { id: 'opt-egg', groupId: 'grp-extras', name: 'Egg', priceDeltaTzs: 1000, isAvailable: true, sortOrder: 1, createdAt: '' },
      { id: 'opt-cheese', groupId: 'grp-extras', name: 'Cheese', priceDeltaTzs: 1500, isAvailable: true, sortOrder: 2, createdAt: '' },
      { id: 'opt-avocado', groupId: 'grp-extras', name: 'Avocado', priceDeltaTzs: 1200, isAvailable: true, sortOrder: 3, createdAt: '' },
    ],
  };

  await check('UI-08: dishSelection flags missing required group with exact group id', () => {
    const initial = buildInitialDishSelections([sizeGroup, extrasGroup]);
    const res = validateDishSelection([sizeGroup, extrasGroup], initial);
    assert.equal(res.valid, false);
    assert.equal(res.firstMissingGroupId, 'grp-size');
    assert.equal(res.firstMissingGroupName, 'Size');
  });

  await check('UI-08: dishSelection enforces max limit on multi-select group', () => {
    let selected: string[] = [];
    selected = toggleDishOption(extrasGroup, selected, 'opt-egg').nextSelected;
    selected = toggleDishOption(extrasGroup, selected, 'opt-cheese').nextSelected;
    const third = toggleDishOption(extrasGroup, selected, 'opt-avocado');
    assert.equal(third.maxExceeded, true);
    assert.deepEqual(third.nextSelected, ['opt-egg', 'opt-cheese']);
  });

  await check('UI-08: dishSelection computes integer (base + options) * quantity and rpcModifiersPayload', () => {
    const sel = { 'grp-size': ['opt-lg'], 'grp-extras': ['opt-egg'] };
    const pricing = computeDishUnitAndTotal(7000, [sizeGroup, extrasGroup], sel, 3);
    assert.equal(pricing.unitPriceTzs, 10500);
    assert.equal(pricing.totalPriceTzs, 31500);

    const payload = buildDishModifierPayload([sizeGroup, extrasGroup], sel);
    assert.deepEqual(payload.rpcModifiersPayload, [
      { group_id: 'grp-size', option_ids: ['opt-lg'] },
      { group_id: 'grp-extras', option_ids: ['opt-egg'] },
    ]);
  });

  await check('UI-08: processCartAddRequest resolves new-cart prompt promise cleanly (cancel & confirm)', async () => {
    const snap = {
      items: [normalizeCartItemInput({ dishId: 'd1', dishName: 'Pilau', restaurantId: 'r1', restaurantName: 'Kona', priceTzs: 8000, quantity: 1 })],
      restaurantId: 'r1',
      restaurantName: 'Kona',
      branchId: 'b1',
      branchName: 'Main',
    };
    const nextItem = { dishId: 'd2', dishName: 'Wali', restaurantId: 'r2', restaurantName: 'Mama Amina', priceTzs: 6000, quantity: 1 };

    const kept = await processCartAddRequest(snap, nextItem, async () => false);
    assert.equal(kept.outcome, 'CANCELLED');
    assert.equal(kept.state.restaurantId, 'r1');

    const replaced = await processCartAddRequest(snap, nextItem, async () => true);
    assert.equal(replaced.outcome, 'REPLACED_CART');
    assert.equal(replaced.state.restaurantId, 'r2');
  });

  await check('UI-08: summarizeCartChanges formats price up, price down, and sold out in EN & SW', () => {
    const tEn = (k: keyof typeof DISCOVERY_EN) => DISCOVERY_EN[k];
    const tSw = (k: keyof typeof DISCOVERY_SW) => DISCOVERY_SW[k];
    const changes = [
      { kind: 'price_up' as const, dishId: 'd1', dishName: 'Pilau', oldPriceTzs: 7000, newPriceTzs: 7500 },
      { kind: 'price_down' as const, dishId: 'd2', dishName: 'Chips', oldPriceTzs: 5000, newPriceTzs: 4500 },
      { kind: 'sold_out' as const, dishId: 'd3', dishName: 'Mishkaki' },
    ];
    const enLines = summarizeCartChanges(changes, 'en', tEn);
    const swLines = summarizeCartChanges(changes, 'sw', tSw);
    assert.equal(enLines.length, 3);
    assert.match(enLines[0], /7,500/);
    assert.match(enLines[2], /sold out/i);
    assert.match(swLines[2], /imeisha/i);
  });

  await check('UI-08: Undo restoreCartLine preserves options and quantity', () => {
    const removed = normalizeCartItemInput({
      dishId: 'd1',
      dishName: 'Pilau',
      restaurantId: 'r1',
      restaurantName: 'Kona',
      priceTzs: 9500,
      quantity: 2,
      notes: 'No onions',
      selectedModifiers: [{ group_id: 'g1', group_name: 'Size', option_id: 'o1', option_name: 'Large', price_delta_tzs: 2500 }],
    });
    const restored = mergeCartItemList([], removed);
    assert.equal(restored.length, 1);
    assert.equal(restored[0].quantity, 2);
    assert.equal(restored[0].notes, 'No onions');
    assert.equal(restored[0].selectedModifiers?.[0].option_name, 'Large');
  });

  await check('UI-08: checkoutBlockReason returns every expected stable block code', () => {
    const base = {
      isEmpty: false,
      isOnline: true,
      isSubmitting: false,
      isClosed: false,
      hasUnavailableItems: false,
      isDeliveryUnderMinimum: false,
      isPreviewLoading: false,
      previewError: null,
      serverPreview: { subtotalTzs: 10000, deliveryFeeTzs: 2000, serviceFeeTzs: 500, discountTzs: 0, totalTzs: 12500 } as any,
    };
    assert.equal(checkoutBlockReason(base), null);
    assert.equal(checkoutBlockReason({ ...base, isEmpty: true }), 'EMPTY');
    assert.equal(checkoutBlockReason({ ...base, isOnline: false }), 'OFFLINE');
    assert.equal(checkoutBlockReason({ ...base, isSubmitting: true }), 'SUBMITTING');
    assert.equal(checkoutBlockReason({ ...base, isClosed: true }), 'CLOSED');
    assert.equal(checkoutBlockReason({ ...base, hasUnavailableItems: true }), 'ITEM_UNAVAILABLE');
    assert.equal(checkoutBlockReason({ ...base, isDeliveryUnderMinimum: true }), 'BELOW_MINIMUM');
    assert.equal(checkoutBlockReason({ ...base, isPreviewLoading: true }), 'PREVIEW_LOADING');
    assert.equal(checkoutBlockReason({ ...base, previewError: 'err' }), 'PREVIEW_ERROR');
  });

  await check('UI-08: wantsUtensils defaults to false, persists across storage, and clears with cart', async () => {
    await clearCartStorage();
    const item = normalizeCartItemInput({ dishId: 'd1', dishName: 'Pilau', restaurantId: 'r1', restaurantName: 'Kona', priceTzs: 7000, quantity: 1 });
    await saveCartToStorage('r1', 'Kona', 'b1', 'Main', [item], false);
    const loadedDefault = await loadCartFromStorage();
    assert.equal(loadedDefault?.wantsUtensils, false);

    await saveCartToStorage('r1', 'Kona', 'b1', 'Main', [item], true);
    const loadedTrue = await loadCartFromStorage();
    assert.equal(loadedTrue?.wantsUtensils, true);

    await clearCartStorage();
    const loadedAfterClear = await loadCartFromStorage();
    assert.equal(loadedAfterClear, null);
  });

  await check('UI-08: No Alert.alert in CartContext/CartInteractionContext and CartDrawer removed', () => {
    const root = path.resolve(__dirname, '..');
    const cartCtx = fs.readFileSync(path.join(root, 'context/CartContext.tsx'), 'utf8');
    const cartInt = fs.readFileSync(path.join(root, 'context/CartInteractionContext.tsx'), 'utf8');
    assert(!cartCtx.includes('Alert.alert'), 'CartContext must not use Alert.alert');
    assert(!cartInt.includes('Alert.alert'), 'CartInteractionContext must not use Alert.alert');
    assert(!fs.existsSync(path.join(root, 'components/cart/CartDrawer.tsx')), 'CartDrawer.tsx deleted');
    assert(fs.existsSync(path.join(root, 'app/cart.tsx')), 'app/cart.tsx exists');
  });

  return { passed, failed };
}
