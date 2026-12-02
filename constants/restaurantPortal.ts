import { RestaurantRole } from '../types/auth';
import type { ComponentProps } from 'react';
import type { Ionicons } from '@expo/vector-icons';

export type RestaurantTab =
  | 'overview'
  | 'orders'
  | 'kitchen'
  | 'custom-meals'
  | 'menu'
  | 'reservations'
  | 'reviews'
  | 'earnings'
  | 'analytics'
  | 'staff'
  | 'settings';

export interface NavItemConfig {
  id: RestaurantTab;
  label: string;
  labelSw: string;
  icon: ComponentProps<typeof Ionicons>['name'];
  badgeCount?: number;
  allowedRoles: RestaurantRole[];
}


export const RESTAURANT_NAV_ITEMS: NavItemConfig[] = [
  {
    id: 'overview',
    label: 'Overview',
    labelSw: 'Muhtasari',
    icon: 'grid-outline',
    allowedRoles: ['OWNER', 'MANAGER'],
  },
  {
    id: 'orders',
    label: 'Orders',
    labelSw: 'Maagizo',
    icon: 'receipt-outline',
    allowedRoles: ['OWNER', 'MANAGER', 'CHEF', 'STAFF'],
  },
  {
    id: 'kitchen',
    label: 'Kitchen',
    labelSw: 'Jikoni',
    icon: 'flame-outline',
    allowedRoles: ['OWNER', 'MANAGER', 'CHEF'],
  },
  {
    id: 'custom-meals',
    label: 'Custom Meals',
    labelSw: 'Vyakula Maalum',
    icon: 'sparkles-outline',
    allowedRoles: ['OWNER', 'MANAGER'],
  },
  {
    id: 'menu',
    label: 'Menu',
    labelSw: 'Menyu',
    icon: 'restaurant-outline',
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
    id: 'reviews',
    label: 'Reviews',
    labelSw: 'Maoni',
    icon: 'star-outline',
    allowedRoles: ['OWNER', 'MANAGER'],
  },
  {
    id: 'earnings',
    label: 'Earnings',
    labelSw: 'Mapato',
    icon: 'cash-outline',
    allowedRoles: ['OWNER'],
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
    allowedRoles: ['OWNER'],
  },
  {
    id: 'settings',
    label: 'Settings',
    labelSw: 'Mipangilio',
    icon: 'settings-outline',
    allowedRoles: ['OWNER', 'MANAGER'],
  },
];

export const RESTAURANT_MOBILE_PRIMARY = ['overview', 'orders', 'kitchen', 'menu'] as const;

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
  if (allowedTabs.includes('kitchen')) return 'kitchen';
  return allowedTabs[0] || 'orders';
}

