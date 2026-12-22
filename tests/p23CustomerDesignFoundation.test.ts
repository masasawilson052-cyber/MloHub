import * as fs from 'fs';
import * as path from 'path';

function isCustomerFile(relPath: string): boolean {
  const n = relPath.replace(/\\/g, '/');
  if (n.startsWith('app/admin/') || n.startsWith('components/admin/') || n.startsWith('hooks/admin/')) return false;
  if (n.startsWith('app/restaurant-portal/') || n.startsWith('components/restaurant/') || n.startsWith('hooks/restaurant/')) return false;
  if (
    n.startsWith('components/restaurant-signup/') ||
    n.startsWith('app/partner/') ||
    n === 'app/auth/register-restaurant.tsx' ||
    n === 'hooks/useRestaurantSignupFlow.ts'
  ) {
    return false;
  }
  return true;
}

function walkCustomerFiles(root: string, dir: string, acc: string[] = []): string[] {
  const full = path.join(root, dir);
  if (!fs.existsSync(full)) return acc;
  for (const e of fs.readdirSync(full, { withFileTypes: true })) {
    const p = path.join(full, e.name);
    if (e.isDirectory()) walkCustomerFiles(root, path.relative(root, p), acc);
    else if (/\.(ts|tsx)$/.test(e.name)) {
      const rel = path.relative(root, p).replace(/\\/g, '/');
      if (isCustomerFile(rel)) acc.push(rel);
    }
  }
  return acc;
}

export function runP23CustomerDesignFoundationSuite(): { passed: number; failed: number } {
  console.log('\n================================================================');
  console.log('🎨 PROMPT P2-3: CUSTOMER DESIGN FOUNDATION SUITE');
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

  // 1. Customer design-lint baseline is ZERO
  const baseline = JSON.parse(
    fs.readFileSync(path.join(root, 'scripts', 'design-lint-baseline.json'), 'utf8')
  );
  const remainingCustomerBaseline = Object.entries(baseline.counts || {}).filter(([f]) =>
    isCustomerFile(f)
  );
  assert(
    remainingCustomerBaseline.length === 0,
    `Customer design-lint baseline is 0 violations (found: ${remainingCustomerBaseline.length})`
  );

  // 2. Zero `let colors` declarations in customer files
  const customerFiles = [
    ...walkCustomerFiles(root, 'app'),
    ...walkCustomerFiles(root, 'components'),
    ...walkCustomerFiles(root, 'hooks'),
  ].filter((f) => f !== 'hooks/useThemedStyles.ts');

  const filesWithLetColors = customerFiles.filter((rel) => {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    return /^\s*let\s+colors\b/m.test(src);
  });
  assert(
    filesWithLetColors.length === 0,
    `Zero customer files use legacy 'let colors' pattern (remaining: ${filesWithLetColors.length})`
  );

  // 3. Reduce-motion hook & integration
  const reduceMotionPath = path.join(root, 'hooks', 'useReducedMotion.ts');
  assert(fs.existsSync(reduceMotionPath), 'hooks/useReducedMotion.ts exists');
  const bottomSheetSrc = fs.readFileSync(path.join(root, 'components', 'ui', 'BottomSheet.tsx'), 'utf8');
  const buttonSrc = fs.readFileSync(path.join(root, 'components', 'ui', 'Button.tsx'), 'utf8');
  assert(
    bottomSheetSrc.includes('useReducedMotion') && buttonSrc.includes('useReducedMotion'),
    'BottomSheet and Button respect useReducedMotion()'
  );

  // 4. Notifications list & settings cleanup
  const notifCardSrc = fs.readFileSync(
    path.join(root, 'components', 'notifications', 'NotificationCard.tsx'),
    'utf8'
  );
  const notifIndexSrc = fs.readFileSync(path.join(root, 'app', 'notifications', 'index.tsx'), 'utf8');
  const notifSettingsSrc = fs.readFileSync(
    path.join(root, 'app', 'notifications', 'settings.tsx'),
    'utf8'
  );
  assert(
    notifCardSrc.includes('formatDateTime') && notifCardSrc.includes('ellipsis-horizontal'),
    'NotificationCard uses formatDateTime() and replaces inline trash icon with a menu'
  );
  assert(
    !notifIndexSrc.includes("id: 'offer'"),
    'Notifications list removes empty Offers tab until promotions exist'
  );
  assert(
    notifSettingsSrc.includes('offersPromotions') && notifSettingsSrc.includes('notifSettingsAlwaysOn'),
    'Notification settings exposes Offers toggle (live promotions) and Always-on Payments'
  );

  // 5. Upfront fee breakdown with plain-words info tooltips
  const feeBreakdownSrc = fs.readFileSync(
    path.join(root, 'components', 'checkout', 'FeeBreakdown.tsx'),
    'utf8'
  );
  assert(
    feeBreakdownSrc.includes("setActiveFeeInfo('subtotal')") &&
      feeBreakdownSrc.includes("setActiveFeeInfo('delivery')") &&
      feeBreakdownSrc.includes("setActiveFeeInfo('service')"),
    'FeeBreakdown provides interactive info explanations for subtotal, delivery fee, and service fee'
  );

  // 6. Desktop 2-column restaurant page with sticky cart side panel (>= 1,024 px)
  const desktopCartPath = path.join(
    root,
    'components',
    'restaurant-page',
    'RestaurantDesktopCartPanel.tsx'
  );
  assert(fs.existsSync(desktopCartPath), 'RestaurantDesktopCartPanel.tsx exists');
  const desktopCartLines = fs.readFileSync(desktopCartPath, 'utf8').split(/\r?\n/).length;
  assert(desktopCartLines < 400, `RestaurantDesktopCartPanel.tsx is under 400 lines (${desktopCartLines})`);
  const restPageSrc = fs.readFileSync(path.join(root, 'app', 'restaurant', '[id].tsx'), 'utf8');
  const restPageLines = restPageSrc.split(/\r?\n/).length;
  assert(
    restPageSrc.includes('RestaurantDesktopCartPanel') && restPageLines < 400,
    `app/restaurant/[id].tsx renders RestaurantDesktopCartPanel on desktop and is under 400 lines (${restPageLines})`
  );

  return { passed, failed };
}

if (require.main === module) {
  const res = runP23CustomerDesignFoundationSuite();
  console.log(`\nP2-3 Results: ${res.passed} Passed | ${res.failed} Failed`);
  process.exit(res.failed > 0 ? 1 : 0);
}
