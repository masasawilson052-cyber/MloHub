import type { MenuModifierGroup } from '../../types/domain';
import type {
  ModifierOptionSelection,
  RpcModifierGroupSelection,
} from '../../services/cart/cartCore';

export type DishSelectionMap = Record<string, string[]>;

export interface DishValidationResult {
  valid: boolean;
  firstMissingGroupId: string | null;
  firstMissingGroupName: string | null;
}

export interface DishPricingResult {
  unitPriceTzs: number;
  optionsDeltaTzs: number;
  totalPriceTzs: number;
}

export function getGroupMin(group: MenuModifierGroup): number {
  return group.minSelect ?? group.minSelections ?? 0;
}

export function getGroupMax(group: MenuModifierGroup): number {
  return group.maxSelect ?? group.maxSelections ?? 1;
}

export function isSingleSelectGroup(group: MenuModifierGroup): boolean {
  return getGroupMax(group) <= 1;
}

export function isSizeGroup(group: MenuModifierGroup): boolean {
  const name = (group.name || '').toLowerCase();
  return isSingleSelectGroup(group) && (name.includes('size') || name.includes('ukubwa') || name.includes('portion'));
}

export function buildInitialDishSelections(
  groups: MenuModifierGroup[],
  initialSelectedOptionIds?: DishSelectionMap
): DishSelectionMap {
  const next: DishSelectionMap = {};
  for (const g of groups) {
    const pre = initialSelectedOptionIds?.[g.id];
    if (Array.isArray(pre) && pre.length > 0) {
      const validIds = new Set((g.options || []).filter((o) => o.isAvailable !== false).map((o) => o.id));
      next[g.id] = pre.filter((id) => validIds.has(id));
      continue;
    }
    next[g.id] = [];
  }
  return next;
}

export function toggleDishOption(
  group: MenuModifierGroup,
  currentSelected: string[],
  optionId: string
): { nextSelected: string[]; maxExceeded: boolean } {
  const minSel = getGroupMin(group);
  const maxSel = getGroupMax(group);
  if (isSingleSelectGroup(group)) {
    if (currentSelected.includes(optionId) && !group.isRequired && minSel === 0) {
      return { nextSelected: [], maxExceeded: false };
    }
    return { nextSelected: [optionId], maxExceeded: false };
  }

  if (currentSelected.includes(optionId)) {
    return {
      nextSelected: currentSelected.filter((id) => id !== optionId),
      maxExceeded: false,
    };
  }

  const maxAllowed = Math.max(1, maxSel);
  if (currentSelected.length >= maxAllowed) {
    return { nextSelected: currentSelected, maxExceeded: true };
  }

  return { nextSelected: [...currentSelected, optionId], maxExceeded: false };
}

export function validateDishSelection(
  groups: MenuModifierGroup[],
  selectedByGroup: DishSelectionMap
): DishValidationResult {
  for (const g of groups) {
    const minSel = getGroupMin(g);
    const minNeeded = g.isRequired ? Math.max(1, minSel || 1) : minSel;
    const picked = selectedByGroup[g.id] || [];
    if (picked.length < minNeeded) {
      return {
        valid: false,
        firstMissingGroupId: g.id,
        firstMissingGroupName: g.name,
      };
    }
  }
  return { valid: true, firstMissingGroupId: null, firstMissingGroupName: null };
}

export function computeDishUnitAndTotal(
  basePriceTzs: number,
  groups: MenuModifierGroup[],
  selectedByGroup: DishSelectionMap,
  quantity: number
): DishPricingResult {
  const safeBase = Math.round(Number(basePriceTzs) || 0);
  const safeQty = Math.max(1, Math.min(20, Math.round(Number(quantity) || 1)));
  let delta = 0;

  for (const g of groups) {
    const picked = new Set(selectedByGroup[g.id] || []);
    for (const opt of g.options || []) {
      if (picked.has(opt.id)) {
        delta += Math.round(Number(opt.priceDeltaTzs) || 0);
      }
    }
  }

  const unitPriceTzs = Math.max(0, safeBase + delta);
  const totalPriceTzs = unitPriceTzs * safeQty;
  return {
    unitPriceTzs,
    optionsDeltaTzs: delta,
    totalPriceTzs,
  };
}

export function buildDishModifierPayload(
  groups: MenuModifierGroup[],
  selectedByGroup: DishSelectionMap
): {
  selectedModifiers: ModifierOptionSelection[];
  rpcModifiersPayload: RpcModifierGroupSelection[];
} {
  const selectedModifiers: ModifierOptionSelection[] = [];
  const rpcModifiersPayload: RpcModifierGroupSelection[] = [];

  for (const g of groups) {
    const pickedIds = selectedByGroup[g.id] || [];
    if (pickedIds.length === 0) continue;

    const validIds: string[] = [];
    for (const opt of g.options || []) {
      if (pickedIds.includes(opt.id)) {
        validIds.push(opt.id);
        selectedModifiers.push({
          group_id: g.id,
          group_name: g.name,
          option_id: opt.id,
          option_name: opt.name,
          price_delta_tzs: Math.round(Number(opt.priceDeltaTzs) || 0),
        });
      }
    }

    if (validIds.length > 0) {
      rpcModifiersPayload.push({ group_id: g.id, option_ids: validIds });
    }
  }

  return { selectedModifiers, rpcModifiersPayload };
}

export type DishAvailabilityBlock = 'SOLD_OUT' | 'CLOSED' | 'UNAVAILABLE' | null;

export function resolveDishSheetFooterAction(args: {
  availabilityBlock: DishAvailabilityBlock;
  validation: DishValidationResult;
  isEditing: boolean;
  totalPriceTzs: number;
  formatMoneyFn: (_amount: number) => string;
  t: (_key: any, _params?: Record<string, string | number | null | undefined>) => string;
}): {
  disabled: boolean;
  isMissingRequired: boolean;
  label: string;
} {
  if (args.availabilityBlock === 'SOLD_OUT') {
    return { disabled: true, isMissingRequired: false, label: args.t('dishSoldOutToday') };
  }
  if (args.availabilityBlock === 'CLOSED') {
    return { disabled: true, isMissingRequired: false, label: args.t('dishClosedNow') };
  }
  if (args.availabilityBlock === 'UNAVAILABLE') {
    return { disabled: true, isMissingRequired: false, label: args.t('dishUnavailableNow') };
  }
  if (!args.validation.valid && args.validation.firstMissingGroupName) {
    return {
      disabled: false,
      isMissingRequired: true,
      label: args.t('dishChooseRequired', { group: args.validation.firstMissingGroupName }),
    };
  }
  const tpl = args.isEditing ? args.t('dishUpdateButton') : args.t('dishAddButton');
  return {
    disabled: false,
    isMissingRequired: false,
    label: tpl.replace('{total}', args.formatMoneyFn(args.totalPriceTzs)),
  };
}
