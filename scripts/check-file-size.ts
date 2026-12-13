/**
 * Enforces the 400-line ceiling across the entire codebase
 * (app/, components/, hooks/, repositories/, services/, utils/).
 * Untouched legacy exemptions are read directly from docs/tech-debt.md.
 */
import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const MAX_LINES = 400;

const TARGET_DIRS = [
  'app',
  'components',
  'hooks',
  'repositories',
  'services',
  'utils',
];

const STRICT_LIMITS: { path: string; maxLines: number; isDir?: boolean }[] = [
  { path: 'components/restaurant-signup', maxLines: 300, isDir: true },
  { path: 'app/auth/register-restaurant.tsx', maxLines: 200 },
  { path: 'app/partner/application.tsx', maxLines: 300 },
  { path: 'components/admin/ApplicationDetail.tsx', maxLines: 300 },
  { path: 'components/admin/ApplicationsQueue.tsx', maxLines: 300 },
  { path: 'components/admin/application-review', maxLines: 300, isDir: true },
  { path: 'components/admin/launch-review', maxLines: 300, isDir: true },
  { path: 'components/admin/NewRestaurantsCohortPanel.tsx', maxLines: 300 },
  { path: 'components/admin/live-ops', maxLines: 300, isDir: true },
  { path: 'components/admin/OrdersMonitor.tsx', maxLines: 300 },
  { path: 'repositories/adminLiveOps.repository.ts', maxLines: 300 },
  { path: 'types/liveOps.ts', maxLines: 300 },
  { path: 'components/admin/money-control', maxLines: 300, isDir: true },
  { path: 'components/orders/RefundTimelineCard.tsx', maxLines: 300 },
  { path: 'repositories/moneyControl.repository.ts', maxLines: 300 },
  { path: 'types/moneyControl.ts', maxLines: 300 },
  { path: 'components/admin/SettlementsPayoutsCenter.tsx', maxLines: 300 },
  { path: 'components/admin/settlements', maxLines: 300, isDir: true },
  { path: 'components/admin/AdminRestaurantHealthPanel.tsx', maxLines: 300 },
  { path: 'components/restaurant/health', maxLines: 300, isDir: true },
  { path: 'repositories/restaurantHealth.repository.ts', maxLines: 300 },
  { path: 'types/restaurantHealth.ts', maxLines: 300 },
  { path: 'components/restaurant/setup-wizard', maxLines: 300, isDir: true },
  { path: 'components/restaurant/growth', maxLines: 300, isDir: true },
  { path: 'app/admin/index.tsx', maxLines: 300 },
  { path: 'hooks/admin', maxLines: 300, isDir: true },
  { path: 'components/admin/AdminTabRouter.tsx', maxLines: 300 },
  { path: 'components/admin/AdminHeader.tsx', maxLines: 400 },
  { path: 'components/admin/AdminOverview.tsx', maxLines: 400 },
  { path: 'components/admin/overview', maxLines: 300, isDir: true },
  { path: 'components/admin/AdminSettings.tsx', maxLines: 400 },
  { path: 'components/admin/settings', maxLines: 400, isDir: true },
  { path: 'components/admin/SystemHealth.tsx', maxLines: 400 },
  { path: 'components/admin/health', maxLines: 300, isDir: true },
  { path: 'components/admin/PaymentsMonitor.tsx', maxLines: 400 },
  { path: 'components/admin/payments', maxLines: 300, isDir: true },
  { path: 'components/admin/RefundsDisputesCenter.tsx', maxLines: 400 },
  { path: 'components/admin/refunds', maxLines: 300, isDir: true },
  { path: 'components/admin/NotificationsCenter.tsx', maxLines: 400 },
  { path: 'components/admin/notifications', maxLines: 300, isDir: true },
  { path: 'components/admin/RestaurantDetailAdmin.tsx', maxLines: 400 },
  { path: 'components/admin/restaurant-detail', maxLines: 300, isDir: true },
  { path: 'components/admin/AdminUsersManager.tsx', maxLines: 400 },
  { path: 'components/admin/CustomerReportsAdmin.tsx', maxLines: 400 },
  { path: 'components/admin/RestaurantPayoutVerificationPanel.tsx', maxLines: 400 },
  { path: 'components/admin/UsersManager.tsx', maxLines: 400 },
  { path: 'components/admin/VerificationCenter.tsx', maxLines: 400 },
  { path: 'components/common/PlatformBanner.tsx', maxLines: 300 },
  { path: 'repositories/platformSwitches.repository.ts', maxLines: 300 },
  { path: 'types/platformSwitches.ts', maxLines: 300 },
  // Prompt P3-0 split Phase 3 targets (strictly <= 400 lines, never exempted)
  { path: 'components/restaurant/IncomingOrdersPanel.tsx', maxLines: 400 },
  { path: 'components/restaurant/orders', maxLines: 400, isDir: true },
  { path: 'components/restaurant/AnalyticsPanel.tsx', maxLines: 400 },
  { path: 'components/restaurant/analytics', maxLines: 400, isDir: true },
  { path: 'components/restaurant/BranchManager.tsx', maxLines: 400 },
  { path: 'components/restaurant/branches', maxLines: 400, isDir: true },
  { path: 'repositories/restaurants.repository.ts', maxLines: 400 },
  { path: 'repositories/restaurants', maxLines: 400, isDir: true },
  { path: 'repositories/menus.repository.ts', maxLines: 400 },
  { path: 'repositories/menus', maxLines: 400, isDir: true },
];

function loadTechDebtExemptions(): Set<string> {
  const docPath = path.join(ROOT, 'docs', 'tech-debt.md');
  if (!fs.existsSync(docPath)) return new Set();
  const content = fs.readFileSync(docPath, 'utf8');
  const set = new Set<string>();
  for (const line of content.split(/\r?\n/)) {
    const match = line.match(/^\|\s*`([^`]+\.(?:ts|tsx))`\s*\|\s*\d+\s*\|/);
    if (match) {
      set.add(match[1].replace(/\\/g, '/'));
    }
  }
  return set;
}

function walkTsFiles(relDir: string): string[] {
  const absDir = path.join(ROOT, relDir);
  if (!fs.existsSync(absDir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const relPath = path.posix.join(relDir.replace(/\\/g, '/'), entry.name);
    if (entry.isDirectory()) {
      results.push(...walkTsFiles(relPath));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      results.push(relPath);
    }
  }
  return results;
}

function countLines(relPath: string): number {
  const content = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  return content.split(/\r?\n/).length;
}

const LEGACY_ALLOWLIST = loadTechDebtExemptions();
const files = TARGET_DIRS.flatMap(walkTsFiles).sort();
const violations: { file: string; lines: number; limit: number }[] = [];
const legacyOver: { file: string; lines: number }[] = [];

for (const file of files) {
  const lines = countLines(file);
  if (lines > MAX_LINES) {
    if (LEGACY_ALLOWLIST.has(file)) {
      legacyOver.push({ file, lines });
    } else {
      violations.push({ file, lines, limit: MAX_LINES });
    }
  }
}

let strictFileCount = 0;
for (const rule of STRICT_LIMITS) {
  const targets = rule.isDir ? walkTsFiles(rule.path) : [rule.path];
  for (const file of targets) {
    if (!fs.existsSync(path.join(ROOT, file))) continue;
    strictFileCount++;
    const lines = countLines(file);
    if (lines > rule.maxLines) {
      violations.push({ file, lines, limit: rule.maxLines });
    }
  }
}

if (violations.length > 0) {
  console.error('File-size check FAILED:');
  for (const v of violations) {
    console.error(`  - ${v.file}: ${v.lines} lines (limit: ${v.limit})`);
  }
  process.exit(1);
}

console.log(
  `File-size check PASSED: ${files.length - legacyOver.length}/${files.length} repo files <= ${MAX_LINES} lines, ${strictFileCount} strict-limit files within bounds (${legacyOver.length} legacy exemptions tracked in docs/tech-debt.md).`
);
