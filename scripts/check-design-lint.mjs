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
console.log(
  `✅ Design lint PASSED: ${totalViolations} baseline violations across ${Object.keys(counts).length} files (delta: ${delta <= 0 ? delta : '+' + delta}). Zero new violations.`
);
