export const FLOATING_TAB_BAR_HEIGHT = 68;
export const FLOATING_TAB_BAR_CLEARANCE = 16;
export const FLOATING_TAB_BAR_ACCESSORY_GAP = 8;

export const PRIMARY_CUSTOMER_TABS = ['index', 'explore', 'orders', 'profile'] as const;
export type PrimaryCustomerTab = (typeof PRIMARY_CUSTOMER_TABS)[number];

export interface TabBarInsetInput {
  isDesktop: boolean;
  keyboardOpen: boolean;
  bottomInset: number;
  accessoryHeight?: number;
  tabBarHidden?: boolean;
}

export function computeTabBarInset({
  isDesktop,
  keyboardOpen,
  bottomInset,
  accessoryHeight = 0,
  tabBarHidden = false,
}: TabBarInsetInput): number {
  if (isDesktop || keyboardOpen || tabBarHidden) {
    return 0;
  }
  const bottomOffset = Math.max(bottomInset, 12) + 12;
  const accessoryBlock = accessoryHeight > 0 ? accessoryHeight + FLOATING_TAB_BAR_ACCESSORY_GAP : 0;
  return FLOATING_TAB_BAR_HEIGHT + bottomOffset + FLOATING_TAB_BAR_CLEARANCE + accessoryBlock;
}

export interface TabRouteLike {
  key: string;
  name: string;
  params?: object;
}

export interface TabDescriptorLike {
  options?: {
    title?: string;
    tabBarLabel?: string | ((_props: any) => any);
    tabBarAccessibilityLabel?: string;
  };
}

export interface FloatingTabItemModel {
  key: string;
  name: PrimaryCustomerTab;
  title: string;
  focused: boolean;
  showOrdersDot: boolean;
  activeOrderCount: number;
}

export function buildFloatingTabItems(
  routes: readonly TabRouteLike[],
  focusedRouteKey: string,
  descriptors: Record<string, TabDescriptorLike | undefined>,
  activeOrderCount: number
): FloatingTabItemModel[] {
  const byName = new Map<string, TabRouteLike>();
  for (const r of routes) {
    if ((PRIMARY_CUSTOMER_TABS as readonly string[]).includes(r.name)) {
      byName.set(r.name, r);
    }
  }

  const items: FloatingTabItemModel[] = [];
  for (const name of PRIMARY_CUSTOMER_TABS) {
    const route = byName.get(name);
    if (!route) continue;
    const opts = descriptors[route.key]?.options;
    const title =
      typeof opts?.tabBarLabel === 'string'
        ? opts.tabBarLabel
        : opts?.title ?? name;
    items.push({
      key: route.key,
      name,
      title,
      focused: route.key === focusedRouteKey,
      showOrdersDot: name === 'orders' && activeOrderCount > 0,
      activeOrderCount: name === 'orders' ? activeOrderCount : 0,
    });
  }
  return items;
}
