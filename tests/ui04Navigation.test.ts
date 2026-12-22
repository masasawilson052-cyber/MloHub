import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  buildFloatingTabItems,
  computeTabBarInset,
  FLOATING_TAB_BAR_ACCESSORY_GAP,
  FLOATING_TAB_BAR_CLEARANCE,
  FLOATING_TAB_BAR_HEIGHT,
} from '../components/navigation/tabBarMath';
import { getCustomerTabVisibility } from '../lib/featureFlags';
import { BASE_CUSTOMER_EN } from '../i18n/base.en';
import { BASE_CUSTOMER_SW } from '../i18n/base.sw';

export async function runUi04NavigationTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const assert = (cond: boolean, label: string) => {
    if (cond) {
      passed++;
    } else {
      console.error(`  FAIL [ui04Navigation]: ${label}`);
      failed++;
    }
  };

  const root = path.resolve(__dirname, '..');
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

  // 1. useTabBarInset / computeTabBarInset
  const noAcc = computeTabBarInset({
    isDesktop: false,
    keyboardOpen: false,
    bottomInset: 16,
    accessoryHeight: 0,
  });
  assert(
    noAcc === FLOATING_TAB_BAR_HEIGHT + 28 + FLOATING_TAB_BAR_CLEARANCE,
    `computeTabBarInset phone no-accessory returns ${noAcc}`
  );

  const withCart = computeTabBarInset({
    isDesktop: false,
    keyboardOpen: false,
    bottomInset: 16,
    accessoryHeight: 64,
  });
  assert(
    withCart === noAcc + 64 + FLOATING_TAB_BAR_ACCESSORY_GAP,
    'computeTabBarInset phone with cart accessory adds accessoryHeight + gap'
  );

  assert(
    computeTabBarInset({ isDesktop: true, keyboardOpen: false, bottomInset: 16, accessoryHeight: 64 }) === 0,
    'computeTabBarInset returns 0 on laptop'
  );
  assert(
    computeTabBarInset({ isDesktop: false, keyboardOpen: true, bottomInset: 16, accessoryHeight: 64 }) === 0,
    'computeTabBarInset returns 0 when keyboard is open'
  );

  // 2. FloatingTabBar 4-tab filtering, Orders dot, focus & navigation wiring
  const routes = [
    { key: 'k-index', name: 'index' },
    { key: 'k-explore', name: 'explore' },
    { key: 'k-orders', name: 'orders' },
    { key: 'k-profile', name: 'profile' },
    { key: 'k-custom', name: 'custom' },
    { key: 'k-bookings', name: 'bookings' },
  ];
  const descriptors = {
    'k-index': { options: { title: BASE_CUSTOMER_EN.tabHomeLabel } },
    'k-explore': { options: { title: BASE_CUSTOMER_EN.tabSearchLabel } },
    'k-orders': { options: { title: BASE_CUSTOMER_EN.tabOrders } },
    'k-profile': { options: { title: BASE_CUSTOMER_EN.tabProfile } },
  };

  const itemsNoActive = buildFloatingTabItems(routes, 'k-index', descriptors, 0);
  assert(itemsNoActive.length === 4, 'FloatingTabBar renders exactly 4 primary tabs');
  assert(
    itemsNoActive[0].focused && !itemsNoActive[1].focused,
    'Focused tab matches focusedRouteKey'
  );
  assert(
    !itemsNoActive[2].showOrdersDot,
    'Orders dot is hidden when activeOrderCount === 0'
  );

  const itemsWithActive = buildFloatingTabItems(routes, 'k-orders', descriptors, 2);
  assert(
    itemsWithActive[2].showOrdersDot && itemsWithActive[2].activeOrderCount === 2,
    'Orders dot shows when activeOrderCount > 0'
  );

  const floatingBarSrc = read('components/navigation/FloatingTabBar.tsx');
  assert(
    floatingBarSrc.includes("type: 'tabPress'") &&
      floatingBarSrc.includes('if (!item.focused && !event.defaultPrevented)') &&
      floatingBarSrc.includes('navigation.navigate(item.name)'),
    'FloatingTabBar emits tabPress on every tap and navigates only when unfocused'
  );

  const tabBarItemSrc = read('components/navigation/TabBarItem.tsx');
  assert(
    tabBarItemSrc.includes('accessibilityRole="tab"') &&
      tabBarItemSrc.includes('accessibilityState={{ selected: focused }}'),
    'TabBarItem sets accessibilityRole="tab" and selected state'
  );

  // 3. Feature-flag entry rows
  const flagsOff = getCustomerTabVisibility({ customMeals: false, reservations: false });
  const flagsOn = getCustomerTabVisibility({ customMeals: true, reservations: true });
  assert(
    !flagsOff.showCustomEntry && !flagsOff.showBookingsEntry && flagsOn.showCustomEntry && flagsOn.showBookingsEntry,
    'getCustomerTabVisibility toggles entry rows with flags'
  );

  // 4. AppPreferencesSection behavior
  let selectedMode = '';
  let selectedLang = '';
  const { createAppPreferencesHandlers } = await import('../components/profile/appPreferencesHandlers');
  assert(
    typeof createAppPreferencesHandlers === 'function',
    'createAppPreferencesHandlers exported'
  );
  const handlers = createAppPreferencesHandlers({
    setLanguage: (l) => {
      selectedLang = l;
    },
    setMode: (m) => {
      selectedMode = m;
    },
  });
  handlers.onSelectAppearance('DARK');
  handlers.onSelectLanguage('sw');
  assert(selectedMode === 'DARK' && selectedLang === 'sw', 'AppPreferencesSection switches mode and language');

  // 5. All new EN & SW keys exist
  const newKeys = [
    'tabOrdersActiveA11y',
    'profileAppearanceLabel',
    'profileLanguageLabel',
    'profileLangEnglish',
    'profileLangSwahili',
    'profileThemeLight',
    'profileThemeDark',
    'profileThemeAuto',
    'profileCustomMeals',
    'profileCustomMealsSub',
    'ordersTableBookings',
    'ordersTableBookingsSub',
  ];
  for (const key of newKeys) {
    assert(
      typeof BASE_CUSTOMER_EN[key] === 'string' && BASE_CUSTOMER_EN[key].length > 0,
      `BASE_CUSTOMER_EN has ${key}`
    );
    assert(
      typeof BASE_CUSTOMER_SW[key] === 'string' && BASE_CUSTOMER_SW[key].length > 0,
      `BASE_CUSTOMER_SW has ${key}`
    );
  }

  // 6. All UI-04 files <= 400 lines
  const navFiles = [
    'components/navigation/FloatingTabBar.tsx',
    'components/navigation/TabBarItem.tsx',
    'components/navigation/useTabBarInset.ts',
    'components/navigation/TabBarAccessoryContext.tsx',
    'components/navigation/CustomerDesktopNav.tsx',
    'components/navigation/DesktopNavLinks.tsx',
    'components/navigation/DesktopNavActions.tsx',
    'components/profile/AppPreferencesSection.tsx',
    'app/(tabs)/_layout.tsx',
  ];
  for (const rel of navFiles) {
    const lines = read(rel).split(/\r?\n/).length;
    assert(lines <= 400, `${rel} is <= 400 lines (${lines} lines)`);
  }

  return { passed, failed };
}
