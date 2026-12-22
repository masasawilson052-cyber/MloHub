/**
 * Design-system ESLint baseline checker (Prompt P2-1).
 *
 * Runs eslint.design.config.mjs across app/, components/, hooks/ and compares
 * per-file violation counts against scripts/design-lint-baseline.json.
 * - Any NEW file with violations -> FAIL.
 * - Any EXISTING file whose violations INCREASE -> FAIL.
 * - Equal or fewer violations -> PASS (prints remaining total for Phase 2 burn-down).
 *
 * Usage:
 *   node scripts/check-design-lint.mjs            # verify against baseline
 *   node scripts/check-design-lint.mjs --update   # regenerate baseline (P2-1 init / burn-down)
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const REPO_ROOT = process.cwd();
const BASELINE_PATH = path.join(REPO_ROOT, 'scripts', 'design-lint-baseline.json');
const UPDATE_MODE = process.argv.includes('--update');

function runEslintJson() {
  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const args = [
    'eslint',
    '--no-config-lookup',
    '-c',
    'eslint.design.config.mjs',
    '-f',
    'json',
    'app',
    'components',
    'hooks',
    'services',
    'repositories',
    'lib',
    'utils',
  ];
  try {
    const out = execFileSync(npxCmd, args, {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 50 * 1024 * 1024,
      shell: process.platform === 'win32',
    });
    return JSON.parse(out);
  } catch (err) {
    if (err.stdout) {
      return JSON.parse(String(err.stdout));
    }
    throw err;
  }
}

const results = runEslintJson();
const counts = {};
let totalViolations = 0;

for (const fileRes of results) {
  if (!fileRes.errorCount) continue;
  const rel = path.relative(REPO_ROOT, fileRes.filePath).replace(/\\/g, '/');
  counts[rel] = fileRes.errorCount;
  totalViolations += fileRes.errorCount;
}

if (UPDATE_MODE) {
  const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
  fs.writeFileSync(
    BASELINE_PATH,
    JSON.stringify({ totalViolations, filesWithViolations: Object.keys(sorted).length, counts: sorted }, null, 2) + '\n'
  );
  console.log(`Updated ${path.relative(REPO_ROOT, BASELINE_PATH)}: ${totalViolations} baseline violations across ${Object.keys(sorted).length} files.`);
  process.exit(0);
}

if (!fs.existsSync(BASELINE_PATH)) {
  console.error('Missing scripts/design-lint-baseline.json. Run with --update first.');
  process.exit(1);
}

const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
const baseCounts = baseline.counts || {};
const regressions = [];

for (const [rel, current] of Object.entries(counts)) {
  const allowed = baseCounts[rel] ?? 0;
  if (current > allowed) {
    regressions.push({ file: rel, allowed, current });
  }
}

if (regressions.length > 0) {
  console.error('\n❌ Design ESLint REGRESSIONS detected (new violations added):');
  for (const r of regressions) {
    console.error(`  - ${r.file}: ${r.current} violations (baseline allowed: ${r.allowed})`);
  }
  process.exit(1);
}

const delta = totalViolations - (baseline.totalViolations ?? totalViolations);

// Guard against new ActivityIndicator usages in customer screens/components (use Skeleton / BrandedLoader).
const ALLOWED_ACTIVITY_INDICATOR_FILES = new Set([
  'app/(tabs)/bookings.tsx',
  'app/(tabs)/custom.tsx',
  'app/(tabs)/orders.tsx',
  'app/account/delete.tsx',
  'app/onboarding.tsx',
  'components/LocationModal.tsx',
  'components/ReservationModal.tsx',
  'components/checkout/CheckoutAddressSection.tsx',
  'components/checkout/PaymentRetryModal.tsx',
  'components/common/SupportTicketForm.tsx',
  'components/common/TellUsFeedbackModal.tsx',
  'components/common/WebPushAlertButton.tsx',
  'components/dish-sheet/DishSheet.tsx',
  'components/guards/AuthGuard.tsx',
  'components/orders/OrderDeclinedCard.tsx',
  'components/orders/OrderRemindAndCallBar.tsx',
  'components/orders/help/OrderHelpModal.tsx',
  'components/orders/help/PhotoEvidencePicker.tsx',
  'components/orders/list/ReorderSheet.tsx',
  'components/payment/OfflinePayCard.tsx',
  'components/restaurant-signup/PartnerChangesFixCard.tsx',
  'components/restaurant-signup/Step1OtpBox.tsx',
  'components/restaurant-signup/Step1PhoneAndOwner.tsx',
  'components/restaurant-signup/Step2BusinessDetails.tsx',
  'components/restaurant-signup/Step3LocationPin.tsx',
  'components/restaurant-signup/Step4DocumentsUpload.tsx',
  'components/restaurant-signup/Step5ReviewSubmit.tsx',
  'components/restaurant-signup/Step5StoreEvidence.tsx',
  'components/restaurant-signup/StoreEvidenceSlotCard.tsx',
  'components/search/SuggestionList.tsx',
  'components/trust/ReportDiscrepancyModal.tsx',
  'components/ui/Button.tsx',
  'components/ui/IconButton.tsx',
  'components/ui/OtpInput.tsx',
]);

function checkCustomerActivityIndicators(dir) {
  const bad = [];
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) {
        if (['admin', 'partner', 'restaurant', 'restaurant-portal', 'dev', 'auth'].includes(entry.name)) continue;
        walk(full);
      } else if (/\.(ts|tsx)$/.test(entry.name)) {
        const rel = path.relative(REPO_ROOT, full).replace(/\\/g, '/');
        if (ALLOWED_ACTIVITY_INDICATOR_FILES.has(rel)) continue;
        const src = fs.readFileSync(full, 'utf8');
        if (src.includes('ActivityIndicator')) bad.push(rel);
      }
    }
  };
  walk(path.join(REPO_ROOT, dir));
  return bad;
}

const badSpinners = [
  ...checkCustomerActivityIndicators('app'),
  ...checkCustomerActivityIndicators('components'),
];
if (badSpinners.length > 0) {
  console.error('\n❌ New ActivityIndicator usage in customer UI (use Skeleton / BrandedLoader):');
  for (const f of badSpinners) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(
  `✅ Design lint PASSED: ${totalViolations} baseline violations across ${Object.keys(counts).length} files (delta: ${delta <= 0 ? delta : '+' + delta}). Zero new violations.`
);
