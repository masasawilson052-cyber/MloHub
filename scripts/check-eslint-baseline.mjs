import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawnSync } from 'node:child_process';

const ROOT = process.cwd();
const BASELINE_PATH = path.join(ROOT, 'eslint-baseline.json');
const TARGETS = ['app/', 'components/', 'hooks/', 'context/', 'services/', 'repositories/', 'utils/', 'lib/'];
const updateMode = process.argv.includes('--update');

const res = spawnSync(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['eslint', '--format', 'json', ...TARGETS],
  { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32' }
);

if (res.error) {
  console.error('Failed to invoke eslint:', res.error);
  process.exit(1);
}

let results;
try {
  results = JSON.parse(res.stdout || '[]');
} catch (err) {
  console.error('Failed to parse eslint JSON output:', err);
  console.error(res.stderr);
  process.exit(1);
}

const filesMap = {};
let totalViolations = 0;

for (const fileResult of results) {
  const count = (fileResult.errorCount || 0) + (fileResult.fatalErrorCount || 0);
  if (count > 0) {
    const rel = path.relative(ROOT, fileResult.filePath).replace(/\\/g, '/');
    filesMap[rel] = count;
    totalViolations += count;
  }
}

const sortedFiles = Object.fromEntries(
  Object.entries(filesMap).sort(([a], [b]) => a.localeCompare(b))
);

if (updateMode) {
  const payload = {
    totalViolations,
    fileCount: Object.keys(sortedFiles).length,
    files: sortedFiles,
  };
  fs.writeFileSync(BASELINE_PATH, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log(`Updated eslint-baseline.json: ${totalViolations} violations across ${payload.fileCount} files.`);
  process.exit(0);
}

if (!fs.existsSync(BASELINE_PATH)) {
  console.error('❌ eslint-baseline.json is missing. Run: node scripts/check-eslint-baseline.mjs --update');
  process.exit(1);
}

const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));

// Fail if baseline file itself grew compared to origin/main (or HEAD)
for (const ref of ['origin/main:eslint-baseline.json', 'HEAD:eslint-baseline.json']) {
  try {
    const refRaw = execSync(`git show ${ref}`, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const refBaseline = JSON.parse(refRaw);
    if ((baseline.totalViolations ?? 0) > (refBaseline.totalViolations ?? 0)) {
      console.error(
        `❌ eslint-baseline.json grew from ${refBaseline.totalViolations} (${ref}) to ${baseline.totalViolations} violations!`
      );
      process.exit(1);
    }
    break;
  } catch {
    // Ignore if ref does not have eslint-baseline.json yet
  }
}

const regressions = [];
for (const [rel, count] of Object.entries(sortedFiles)) {
  const allowed = baseline.files?.[rel] ?? 0;
  if (count > allowed) {
    regressions.push({ rel, count, allowed });
  }
}

if (regressions.length > 0) {
  console.error('❌ Whole-app ESLint regressions detected (not in eslint-baseline.json):');
  for (const r of regressions) {
    console.error(`  - ${r.rel}: ${r.count} violations (baseline allowed: ${r.allowed})`);
  }
  process.exit(1);
}

console.log(
  `✅ Whole-app ESLint passed: ${totalViolations} violations across ${Object.keys(sortedFiles).length} files (baseline max: ${baseline.totalViolations}). Zero new violations.`
);
