import { RestaurantRole } from '../types/auth';
import type { ComponentProps } from 'react';
import type { Ionicons } from '@expo/vector-icons';

export type RestaurantTab =
  | 'overview'
  | 'orders'
  | 'deliveries'
  | 'kitchen'
  | 'custom-meals'
  | 'menu'
  | 'reservations'
  | 'reviews'
  | 'offers'
  | 'earnings'
  | 'analytics'
  | 'staff'
  | 'settings'
  | 'more'
  | 'help';

export type PortalPrimaryNavId = 'overview' | 'orders' | 'menu' | 'earnings' | 'more';

export interface NavItemConfig {
  id: RestaurantTab;
  label: string;
  labelSw: string;
  icon: ComponentProps<typeof Ionicons>['name'];
  badgeCount?: number;
  allowedRoles: RestaurantRole[];
}

export interface PrimaryNavItemConfig {
  id: PortalPrimaryNavId;
  labelKey: string;
  label: string;
  labelSw: string;
  icon: ComponentProps<typeof Ionicons>['name'];
  allowedRoles: RestaurantRole[];
  matchesTabs: RestaurantTab[];
}

/**
 * Prompt P3-3: Five-place primary navigation for full mode (Home, Orders, Menu, Money, More).
 * - Chef sees Orders (with Kitchen board view inside) and Menu (availability-only).
 * - Manager sees all 5 places (without payout setup or staff ownership changes).
 * - Owner sees all 5 places.
 */
export const PORTAL_PRIMARY_NAV: PrimaryNavItemConfig[] = [
  {
    id: 'overview',
    labelKey: 'portal.nav.home',
    label: 'Home',
    labelSw: 'Nyumbani',
    icon: 'home-outline',
    allowedRoles: ['OWNER', 'MANAGER'],
    matchesTabs: ['overview'],
  },
  {
    id: 'orders',
    labelKey: 'portal.nav.orders',
    label: 'Orders',
    labelSw: 'Oda',
    icon: 'receipt-outline',
    allowedRoles: ['OWNER', 'MANAGER', 'CHEF', 'STAFF'],
    matchesTabs: ['orders', 'kitchen'],
  },
  {
    id: 'menu',
    labelKey: 'portal.nav.menu',
    label: 'Menu',
    labelSw: 'Menyu',
    icon: 'restaurant-outline',
    allowedRoles: ['OWNER', 'MANAGER', 'CHEF'],
    matchesTabs: ['menu'],
  },
  {
    id: 'earnings',
    labelKey: 'portal.nav.money',
    label: 'Money',
    labelSw: 'Fedha',
    icon: 'cash-outline',
    allowedRoles: ['OWNER', 'MANAGER'],
    matchesTabs: ['earnings'],
  },
  {
    id: 'more',
    labelKey: 'portal.nav.more',
    label: 'More',
    labelSw: 'Zaidi',
    icon: 'grid-outline',
    allowedRoles: ['OWNER', 'MANAGER', 'STAFF'],
    matchesTabs: ['more', 'reviews', 'reservations', 'custom-meals', 'analytics', 'staff', 'settings', 'help'],
  },
];

export const MORE_HUB_TABS: RestaurantTab[] = [
  'reviews',
  'reservations',
  'custom-meals',
  'analytics',
  'staff',
  'settings',
  'help',
];

export const RESTAURANT_NAV_ITEMS: NavItemConfig[] = [
  {
    id: 'overview',
    label: 'Home',
    labelSw: 'Nyumbani',
    icon: 'home-outline',
    allowedRoles: ['OWNER', 'MANAGER'],
  },
  {
    id: 'orders',
    label: 'Orders',
    labelSw: 'Oda',
    icon: 'receipt-outline',
    allowedRoles: ['OWNER', 'MANAGER', 'CHEF', 'STAFF'],
  },
  {
    id: 'deliveries',
    label: 'Deliveries',
    labelSw: 'Usafirishaji',
    icon: 'bicycle-outline',
    allowedRoles: ['OWNER', 'MANAGER', 'DELIVERY'],
  },
  {
    id: 'kitchen',
    label: 'Kitchen',
    labelSw: 'Jikoni',
    icon: 'flame-outline',
    allowedRoles: ['OWNER', 'MANAGER', 'CHEF'],
  },
  {
    id: 'menu',
    label: 'Menu',
    labelSw: 'Menyu',
    icon: 'restaurant-outline',
    allowedRoles: ['OWNER', 'MANAGER', 'CHEF'],
  },
  {
    id: 'earnings',
    label: 'Money',
    labelSw: 'Fedha',
    icon: 'cash-outline',
    allowedRoles: ['OWNER', 'MANAGER'],
  },
  {
    id: 'more',
    label: 'More',
    labelSw: 'Zaidi',
    icon: 'grid-outline',
    allowedRoles: ['OWNER', 'MANAGER', 'STAFF'],
  },
  {
    id: 'offers',
    label: 'Offers',
    labelSw: 'Ofa',
    icon: 'pricetag-outline',
    allowedRoles: ['OWNER', 'MANAGER'],
  },
  {
    id: 'reviews',
    label: 'Reviews',
    labelSw: 'Maoni',
    icon: 'star-outline',
    allowedRoles: ['OWNER', 'MANAGER'],
  },
  {
    id: 'reservations',
    label: 'Reservations',
    labelSw: 'Nafasi za Meza',
    icon: 'calendar-outline',
    allowedRoles: ['OWNER', 'MANAGER', 'STAFF'],
  },
  {
    id: 'custom-meals',
    label: 'Food requests',
    labelSw: 'Vyakula Maalum',
    icon: 'sparkles-outline',
    allowedRoles: ['OWNER', 'MANAGER'],
  },
  {
    id: 'analytics',
    label: 'Analytics',
    labelSw: 'Takwimu',
    icon: 'trending-up-outline',
    allowedRoles: ['OWNER', 'MANAGER'],
  },
  {
    id: 'staff',
    label: 'Staff',
    labelSw: 'Wafanyakazi',
    icon: 'people-outline',
    allowedRoles: ['OWNER', 'MANAGER'],
  },
  {
    id: 'settings',
    label: 'Settings',
    labelSw: 'Mipangilio',
    icon: 'settings-outline',
    allowedRoles: ['OWNER', 'MANAGER'],
  },
  {
    id: 'help',
    label: 'Help',
    labelSw: 'Msaada',
    icon: 'help-circle-outline',
    allowedRoles: ['OWNER', 'MANAGER', 'STAFF'],
  },
];

export const RESTAURANT_MOBILE_PRIMARY = ['overview', 'orders', 'menu', 'earnings', 'more'] as const;

export function getPrimaryNavForRole(role: RestaurantRole): PrimaryNavItemConfig[] {
  return PORTAL_PRIMARY_NAV.filter((item) => item.allowedRoles.includes(role));
}

export function getAllowedPortalTabs(role: RestaurantRole): RestaurantTab[] {
  return RESTAURANT_NAV_ITEMS.filter((item) => item.allowedRoles.includes(role)).map((item) => item.id);
}

export function resolveSafePortalTab(
  requestedTab: string | null | undefined,
  allowedTabs: RestaurantTab[]
): RestaurantTab {
  if (requestedTab && allowedTabs.includes(requestedTab as RestaurantTab)) {
    return requestedTab as RestaurantTab;
  }
  if (allowedTabs.includes('overview')) return 'overview';
  if (allowedTabs.includes('orders')) return 'orders';
  return allowedTabs[0] || 'orders';
}
