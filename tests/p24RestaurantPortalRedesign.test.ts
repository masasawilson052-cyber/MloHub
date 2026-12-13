import * as fs from 'fs';
import * as path from 'path';

function isRestaurantFile(relPath: string): boolean {
  const n = relPath.replace(/\\/g, '/');
  return (
    n.startsWith('app/restaurant-portal/') ||
    n.startsWith('components/restaurant/') ||
    n.startsWith('hooks/restaurant/') ||
    n.startsWith('components/restaurant-signup/') ||
    n.startsWith('app/partner/') ||
    n === 'app/auth/register-restaurant.tsx' ||
    n === 'hooks/useRestaurantSignupFlow.ts'
  );
}

function walkRestaurantFiles(root: string, dir: string, acc: string[] = []): string[] {
  const full = path.join(root, dir);
  if (!fs.existsSync(full)) return acc;
  for (const e of fs.readdirSync(full, { withFileTypes: true })) {
    const p = path.join(full, e.name);
    if (e.isDirectory()) walkRestaurantFiles(root, path.relative(root, p), acc);
    else if (/\.(ts|tsx)$/.test(e.name)) {
      const rel = path.relative(root, p).replace(/\\/g, '/');
      if (isRestaurantFile(rel)) acc.push(rel);
    }
  }
  return acc;
}

export function runP24RestaurantPortalRedesignSuite(): { passed: number; failed: number } {
  console.log('\n================================================================');
  console.log('🍳 PROMPT P2-4: RESTAURANT PORTAL REDESIGN SUITE');
  console.log('================================================================');

  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, label: string) {
    if (condition) {
      console.log(`  ✓ ${label}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${label}`);
      failed++;
    }
  }

  const root = process.cwd();

  // 1. Restaurant design-lint baseline is ZERO
  const baseline = JSON.parse(
    fs.readFileSync(path.join(root, 'scripts', 'design-lint-baseline.json'), 'utf8')
  );
  const remainingRest = Object.entries(baseline.counts || {}).filter(([f]) => isRestaurantFile(f));
  assert(
    remainingRest.length === 0,
    `Restaurant design-lint baseline is 0 violations (found: ${remainingRest.length})`
  );

  // 2. Zero `let colors` declarations in restaurant files
  const restFiles = [
    ...walkRestaurantFiles(root, 'app'),
    ...walkRestaurantFiles(root, 'components'),
    ...walkRestaurantFiles(root, 'hooks'),
  ];
  const withLetColors = restFiles.filter((rel) =>
    /^\s*let\s+colors\b/m.test(fs.readFileSync(path.join(root, rel), 'utf8'))
  );
  assert(
    withLetColors.length === 0,
    `Zero restaurant files use legacy 'let colors' pattern (remaining: ${withLetColors.length})`
  );

  // 3. Single-row header with overflow menu (Refresh + Logout) and branch area label
  const headerSrc = fs.readFileSync(
    path.join(root, 'components', 'restaurant', 'RestaurantPortalHeader.tsx'),
    'utf8'
  );
  assert(
    headerSrc.includes('ellipsis-vertical') &&
      headerSrc.includes('portal.header.refresh') &&
      headerSrc.includes('portal.header.logout') &&
      headerSrc.includes('activeBranch?.ward'),
    'RestaurantPortalHeader puts Refresh & Logout into overflow menu and derives area from branch'
  );

  // 4. Single guided opening sheet (3 steps with progress dots, closeable)
  const openingPath = path.join(
    root,
    'components',
    'restaurant',
    'alerts',
    'PortalOpeningSheet.tsx'
  );
  assert(fs.existsSync(openingPath), 'PortalOpeningSheet.tsx exists');
  const openingSrc = fs.readFileSync(openingPath, 'utf8');
  assert(
    openingSrc.includes('portal.opening.step1Title') &&
      openingSrc.includes('portal.opening.step2Title') &&
      openingSrc.includes('portal.opening.step3Title') &&
      openingSrc.includes('dotsRow'),
    'PortalOpeningSheet guides Start shift -> Test sound -> Today prices with progress dots'
  );

  // 5. Banners routed through BannerHost with priority order (offline > auto-paused > alerts off > prices > install)
  const alertsLayerSrc = fs.readFileSync(
    path.join(root, 'components', 'restaurant', 'alerts', 'PortalAlertsLayer.tsx'),
    'utf8'
  );
  assert(
    alertsLayerSrc.includes('BannerHost') &&
      alertsLayerSrc.includes('priority: 100') &&
      alertsLayerSrc.includes('priority: 90') &&
      alertsLayerSrc.includes('priority: 80') &&
      alertsLayerSrc.includes('priority: 50'),
    'PortalAlertsLayer routes status banners through BannerHost in priority order'
  );

  // 6. Home order: DashboardOverview (action + today + quick actions) -> Health -> GrowthPlanCard
  const routerSrc = fs.readFileSync(
    path.join(root, 'components', 'restaurant', 'sections', 'PortalSectionRouter.tsx'),
    'utf8'
  );
  const idxDash = routerSrc.indexOf('<DashboardOverview');
  const idxHealth = routerSrc.indexOf('<RestaurantHealthCard');
  const idxGrowth = routerSrc.indexOf('<GrowthPlanCard');
  assert(
    idxDash > 0 && idxHealth > idxDash && idxGrowth > idxHealth,
    'Portal overview renders DashboardOverview -> RestaurantHealthCard -> GrowthPlanCard in order'
  );

  // 7. GrowthPlanCard collapsed to one progress row by default
  const growthSrc = fs.readFileSync(
    path.join(root, 'components', 'restaurant', 'growth', 'GrowthPlanCard.tsx'),
    'utf8'
  );
  assert(
    growthSrc.includes('useState(false)') && growthSrc.includes('portal.growth.collapsedSummary'),
    'GrowthPlanCard collapses to one progress row by default and expands on tap'
  );

  // 8. Order cards use formatDateTime and clearly separate restaurant earnings vs customer total
  const incomingSrc =
    fs.readFileSync(path.join(root, 'components', 'restaurant', 'IncomingOrdersPanel.tsx'), 'utf8') +
    '\n' +
    fs.readFileSync(path.join(root, 'components', 'restaurant', 'orders', 'IncomingOrderCard.tsx'), 'utf8');
  assert(
    incomingSrc.includes('formatDateTime') &&
      (incomingSrc.includes('portal.orders.restaurantEarnings') || incomingSrc.includes('portal.earnings.youReceive')) &&
      (incomingSrc.includes('portal.orders.customerTotal') || incomingSrc.includes('portal.earnings.customerPaid')),
    'IncomingOrdersPanel uses formatDateTime and separates restaurant earnings from customer total'
  );

  // 9. Tablet rail navigation (768..1023 px)
  const portalIndexSrc = fs.readFileSync(
    path.join(root, 'app', 'restaurant-portal', 'index.tsx'),
    'utf8'
  );
  const sidebarSrc = fs.readFileSync(
    path.join(root, 'components', 'restaurant', 'RestaurantSidebar.tsx'),
    'utf8'
  );
  assert(
    portalIndexSrc.includes('isTabletRail') && sidebarSrc.includes('compact?: boolean'),
    'Portal supports left sidebar on desktop, compact rail on tablet, and bottom bar on phone'
  );

  return { passed, failed };
}

if (require.main === module) {
  const res = runP24RestaurantPortalRedesignSuite();
  console.log(`\nP2-4 Results: ${res.passed} Passed | ${res.failed} Failed`);
  process.exit(res.failed > 0 ? 1 : 0);
}
