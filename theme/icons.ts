/**
 * Semantic icon name map (pure TypeScript — maps MloHub icon names to Ionicons).
 * Replaces all emoji usage across Customer, Restaurant, and Admin apps.
 */
export const ICON_MAP = {
  pin: 'location-outline',
  pinFilled: 'location',
  star: 'star',
  starOutline: 'star-outline',
  scooter: 'bicycle-outline',
  takeaway: 'bag-handle-outline',
  dineIn: 'restaurant-outline',
  shield: 'shield-checkmark-outline',
  money: 'cash-outline',
  wallet: 'wallet-outline',
  clock: 'time-outline',
  phone: 'call-outline',
  mail: 'mail-outline',
  search: 'search-outline',
  heart: 'heart-outline',
  heartFilled: 'heart',
  cart: 'cart-outline',
  check: 'checkmark-circle-outline',
  checkFilled: 'checkmark-circle',
  warning: 'warning-outline',
  error: 'alert-circle-outline',
  info: 'information-circle-outline',
  close: 'close',
  back: 'arrow-back',
  chevronRight: 'chevron-forward',
  chevronDown: 'chevron-down',
  chevronUp: 'chevron-up',
  store: 'storefront-outline',
  food: 'restaurant-outline',
  fastFood: 'fast-food-outline',
  cafe: 'cafe-outline',
  flame: 'flame-outline',
  fish: 'fish-outline',
  pizza: 'pizza-outline',
  bell: 'notifications-outline',
  user: 'person-outline',
  globe: 'globe-outline',
  sun: 'sunny-outline',
  moon: 'moon-outline',
  filter: 'options-outline',
  sort: 'swap-vertical-outline',
  refresh: 'refresh-outline',
  share: 'share-social-outline',
  help: 'help-buoy-outline',
  home: 'home-outline',
  orders: 'receipt-outline',
  calendar: 'calendar-outline',
  sparkles: 'sparkles-outline',
  add: 'add',
  remove: 'remove',
} as const;

export type IconName = keyof typeof ICON_MAP;

export function getCuisineIconName(cuisine?: string | null): IconName {
  const c = (cuisine || '').toLowerCase();
  if (c.includes('fast') || c.includes('burger') || c.includes('chips')) return 'fastFood';
  if (c.includes('cafe') || c.includes('coffee') || c.includes('chai') || c.includes('bakery')) return 'cafe';
  if (c.includes('grill') || c.includes('nyama') || c.includes('bbq') || c.includes('pilau') || c.includes('biryani')) return 'flame';
  if (c.includes('sea') || c.includes('fish') || c.includes('samaki')) return 'fish';
  if (c.includes('pizza')) return 'pizza';
  return 'food';
}
