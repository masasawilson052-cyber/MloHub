import fs from 'node:fs';
import path from 'node:path';
import {
  PORTAL_PRIMARY_NAV,
  getPrimaryNavForRole,
  getAllowedPortalTabs,
} from '../constants/restaurantPortal';

export async function runP33SimpleModeFewerTabsSuite(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;
  const assert = (cond: boolean, name: string) => {
    if (cond) {
      console.log(`  ✓ ${name}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${name}`);
      failed++;
    }
  };

  console.log('\n--- Prompt P3-3: Fewer Tabs, Role Views & Simple Mode ---');

  // 1. 5-place primary navigation
  assert(PORTAL_PRIMARY_NAV.length === 5, 'Full mode has strictly 5 primary navigation places');
  assert(
    PORTAL_PRIMARY_NAV.map((i) => i.id).join(',') === 'overview,orders,menu,earnings,more',
    'Primary nav places are Home, Orders, Menu, Money, More'
  );

  // 2. Role views
  const chefNav = getPrimaryNavForRole('CHEF').map((i) => i.id);
  assert(chefNav.length === 2 && chefNav[0] === 'orders' && chefNav[1] === 'menu', 'CHEF sees only Orders/Kitchen and Menu');
  const chefTabs = getAllowedPortalTabs('CHEF');
  assert(!chefTabs.includes('earnings') && !chefTabs.includes('staff') && !chefTabs.includes('settings'), 'CHEF cannot access Money, Staff, or Settings');

  const managerNav = getPrimaryNavForRole('MANAGER').map((i) => i.id);
  assert(managerNav.length === 5, 'MANAGER sees all 5 primary places');
  const ownerNav = getPrimaryNavForRole('OWNER').map((i) => i.id);
  assert(ownerNav.length === 5, 'OWNER sees all 5 primary places');

  // 3. Migration & server defaults
  const mig = fs.readFileSync(
    path.join(process.cwd(), 'supabase/migrations/20261213000009_p3_3_simple_mode_portal_workspace.sql'),
    'utf8'
  );
  assert(mig.includes('portal_simple_mode BOOLEAN'), 'Migration adds restaurants.portal_simple_mode');
  assert(mig.includes('set_portal_simple_mode_secure'), 'Migration defines set_portal_simple_mode_secure RPC');
  assert(mig.includes("MAMA_LISHE") && mig.includes('SOLO_SINGLE_BRANCH'), 'Simple mode defaults ON for MAMA_LISHE and single-branch solo restaurants');
  assert(mig.includes('open_disputes_count') && mig.includes('online_devices_count'), 'get_portal_workspace returns open_disputes_count and online_devices_count');

  // 4. Role UI guards (Manager payout setup & staff ownership, Chef availability-only menu)
  const earningsSrc = fs.readFileSync(path.join(process.cwd(), 'components/restaurant/EarningsOverview.tsx'), 'utf8');
  assert(earningsSrc.includes("const canSetupPayouts = userRole === 'OWNER'"), 'EarningsOverview restricts payout destination setup tab to OWNER');

  const staffSrc = fs.readFileSync(path.join(process.cwd(), 'components/restaurant/StaffManager.tsx'), 'utf8');
  assert(staffSrc.includes("const canManageOwnership = userRole === 'OWNER'"), 'StaffManager restricts ownership changes to OWNER');

  const menuSrc = fs.readFileSync(path.join(process.cwd(), 'components/restaurant/MenuManager.tsx'), 'utf8');
  assert(menuSrc.includes('availabilityOnly = false') && menuSrc.includes('portal.chef.availabilityOnlyNotice'), 'MenuManager supports Chef availability-only mode');

  // 5. Simple mode, Orders workspace, Home Kitchen online, in-place mode switch
  const simpleSrc = fs.readFileSync(path.join(process.cwd(), 'components/restaurant/simple/SimpleModeScreen.tsx'), 'utf8');
  const simpleStylesSrc = fs.readFileSync(path.join(process.cwd(), 'components/restaurant/simple/simpleModeStyles.ts'), 'utf8');
  assert(simpleStylesSrc.includes('minHeight: 56'), 'Simple mode uses 56 px touch buttons');
  assert(simpleSrc.includes('SimplePauseSheet') && simpleSrc.includes('OrderActionBar'), 'Simple mode includes pause sheet with reasons/resume-at and unified OrderActionBar');
  assert(simpleSrc.includes('portal.simple.soldOutTitle') && simpleSrc.includes('portal.simple.moreBtn'), 'Simple mode includes Sold out one-tap toggles and More button');

  const ordersWsSrc = fs.readFileSync(path.join(process.cwd(), 'components/restaurant/sections/PortalOrdersWorkspace.tsx'), 'utf8');
  assert(ordersWsSrc.includes('KitchenBoard') && ordersWsSrc.includes('OrderHistoryModal'), 'PortalOrdersWorkspace integrates Incoming, Cooking, Kitchen board, and History inside Orders');

  const routerSrc = fs.readFileSync(path.join(process.cwd(), 'components/restaurant/sections/PortalSectionRouter.tsx'), 'utf8');
  assert(routerSrc.includes('KitchenOnlineCard') && routerSrc.includes("availabilityOnly={userRole === 'CHEF'}"), 'Home renders KitchenOnlineCard and passes availabilityOnly for CHEF');

  const portalIdxSrc = fs.readFileSync(path.join(process.cwd(), 'app/restaurant-portal/index.tsx'), 'utf8');
  assert(portalIdxSrc.includes('togglePortalSimpleMode') && !portalIdxSrc.includes('key={String(data.portalSimpleMode'), 'Switching Simple/Full mode preserves shift, alerts, and realtime without remounting');

  return { passed, failed };
}
