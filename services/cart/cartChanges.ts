import type { CartItem } from './cartCore';
import { formatMoney } from '../../utils/format';

export type CartChangeKind = 'price_up' | 'price_down' | 'sold_out';

export interface CartChangeEntry {
  kind: CartChangeKind;
  dishId: string;
  dishName: string;
  dishNameSwahili?: string;
  oldPriceTzs?: number;
  newPriceTzs?: number;
}

export function formatCartLineOptionsSummary(item: Pick<CartItem, 'selectedModifiers' | 'notes'>): string {
  const parts: string[] = [];
  if (Array.isArray(item.selectedModifiers)) {
    for (const mod of item.selectedModifiers) {
      if (mod?.option_name) parts.push(mod.option_name);
    }
  }
  if (item.notes && item.notes.trim().length > 0) {
    parts.push(item.notes.trim());
  }
  return parts.join(' · ');
}

export function summarizeCartChanges(
  changes: CartChangeEntry[],
  language: string,
  t: (_key: any) => string
): string[] {
  if (!changes || changes.length === 0) return [];
  const isSw = language === 'sw';
  return changes.map((c) => {
    const name = (isSw && c.dishNameSwahili) ? c.dishNameSwahili : c.dishName;
    if (c.kind === 'sold_out') {
      return t('cartChangedSoldOut').replace('{name}', name);
    }
    const oldStr = formatMoney(c.oldPriceTzs ?? 0);
    const newStr = formatMoney(c.newPriceTzs ?? 0);
    const tpl = c.kind === 'price_up' ? t('cartChangedPriceUp') : t('cartChangedPriceDown');
    return tpl.replace('{name}', name).replace('{newPrice}', newStr).replace('{oldPrice}', oldStr);
  });
}
