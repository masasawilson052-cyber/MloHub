/**
 * Enforces the 400-line ceiling across restaurant portal code.
 * Untouched legacy files are explicitly tracked in docs/tech-debt.md.
 */
import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const MAX_LINES = 400;

const TARGET_DIRS = [
  'app/restaurant-portal',
  'components/restaurant',
  'hooks/restaurant',
];

const SIGNUP_LIMITS: { path: string; maxLines: number; isDir?: boolean }[] = [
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
];

// Explicitly documented untouched legacy files (see docs/tech-debt.md)
const LEGACY_ALLOWLIST = new Set<string>([
  'components/restaurant/IncomingOrdersPanel.tsx',
  'components/restaurant/AnalyticsPanel.tsx',
  'components/restaurant/MenuItemEditor.tsx',
  'components/restaurant/BranchManager.tsx',
  'components/restaurant/MenuModifierEditor.tsx',
  'components/restaurant/ReservationManager.tsx',
  'components/restaurant/RestaurantMobileNav.tsx',
]);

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

let signupFileCount = 0;
for (const rule of SIGNUP_LIMITS) {
  const targets = rule.isDir ? walkTsFiles(rule.path) : [rule.path];
  for (const file of targets) {
    signupFileCount++;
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
  `File-size check PASSED: ${files.length - legacyOver.length} portal files <= ${MAX_LINES} lines, ${signupFileCount} signup files within 200/300 limits (${legacyOver.length} legacy files tracked in docs/tech-debt.md).`
);
