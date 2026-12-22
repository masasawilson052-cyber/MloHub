export const ICON_MAP = {
  pin: 'MapPin',
  pinFilled: 'MapPin',
  star: 'Star',
  starOutline: 'Star',
  scooter: 'Bike',
  takeaway: 'ShoppingBag',
  dineIn: 'Utensils',
  shield: 'ShieldCheck',
  money: 'Banknote',
  wallet: 'Wallet',
  clock: 'Clock',
  phone: 'Phone',
  mail: 'Mail',
  search: 'Search',
  heart: 'Heart',
  heartFilled: 'Heart',
  cart: 'ShoppingCart',
  check: 'Check',
  checkFilled: 'CheckCircle2',
  warning: 'AlertTriangle',
  error: 'AlertCircle',
  info: 'Info',
  close: 'X',
  trash: 'Trash2',
  back: 'ArrowLeft',
  chevronRight: 'ChevronRight',
  chevronDown: 'ChevronDown',
  chevronUp: 'ChevronUp',
  store: 'Store',
  food: 'UtensilsCrossed',
  fastFood: 'Sandwich',
  cafe: 'Coffee',
  flame: 'Flame',
  fish: 'Fish',
  pizza: 'Pizza',
  bell: 'Bell',
  user: 'User',
  globe: 'Globe',
  sun: 'Sun',
  moon: 'Moon',
  filter: 'SlidersHorizontal',
  sort: 'ArrowUpDown',
  refresh: 'RefreshCw',
  share: 'Share2',
  help: 'HelpCircle',
  home: 'Home',
  orders: 'Receipt',
  calendar: 'Calendar',
  sparkles: 'Sparkles',
  add: 'Plus',
  remove: 'Minus',
} as const;

export type IconName = keyof typeof ICON_MAP;
export type LucideIconKey = (typeof ICON_MAP)[IconName];

export const FILLED_ICON_NAMES: ReadonlySet<IconName> = new Set<IconName>([
  'pinFilled',
  'star',
  'heartFilled',
  'checkFilled',
]);

export function getIconStrokeWidth(size: number): number {
  return size >= 24 ? 1.75 : 2;
}

export function getCuisineIconName(cuisine: string): IconName {
  const c = (cuisine || '').toLowerCase();
  if (c.includes('pizza')) return 'pizza';
  if (c.includes('bbq') || c.includes('grill') || c.includes('nyama') || c.includes('choma')) return 'flame';
  if (c.includes('seafood') || c.includes('fish') || c.includes('samaki')) return 'fish';
  if (c.includes('coffee') || c.includes('cafe') || c.includes('tea') || c.includes('chai')) return 'cafe';
  if (c.includes('burger') || c.includes('fast') || c.includes('chips') || c.includes('fries')) return 'fastFood';
  return 'food';
}
