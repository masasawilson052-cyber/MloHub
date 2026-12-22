/**
 * Scans an exported web bundle directory (e.g. dist-staging / dist-production)
 * to assert zero demo identifiers and enforce --expect-text / --forbid-text checks.
 *
 * Usage:
 *   node scripts/scan-bundle-for-demo.cjs [dir] [--expect-text <str>]... [--forbid-text <str>]...
 */
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_FORBIDDEN_DEMO_TERMS = [
  'password123',
  'frank.mlaki',
  'seed_salt_2026',
  'MloHubDB',
  'DEMO_RESTAURANTS',
  'Ocean View Restaurant',
  'Your Custom Meal Was Accepted',
];

const args = process.argv.slice(2);
let targetDir = 'dist-staging';
const expectTexts = [];
const forbidTexts = [];

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--expect-text' && args[i + 1]) {
    expectTexts.push(args[++i]);
  } else if (arg === '--forbid-text' && args[i + 1]) {
    forbidTexts.push(args[++i]);
  } else if (!arg.startsWith('--')) {
    targetDir = arg;
  }
}

const resolvedDir = path.resolve(process.cwd(), targetDir);
if (!fs.existsSync(resolvedDir)) {
  console.error(`[scan-bundle] Directory not found: ${resolvedDir}`);
  process.exit(1);
}

function collectFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFiles(full));
    } else if (entry.isFile() && /\.(js|html)$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const files = collectFiles(resolvedDir);
const forbidden = [...DEFAULT_FORBIDDEN_DEMO_TERMS, ...forbidTexts];
const counts = Object.fromEntries(forbidden.map((term) => [term, 0]));
const expectCounts = Object.fromEntries(expectTexts.map((term) => [term, 0]));

for (const file of files) {
  const content = fs.readFileSync(file, 'utf8');
  for (const term of forbidden) {
    if (content.includes(term)) {
      counts[term] += 1;
    }
  }
  for (const term of expectTexts) {
    if (content.includes(term)) {
      expectCounts[term] += 1;
    }
  }
}

console.log(`=== Bundle Scan (${targetDir}, ${files.length} JS/HTML files) ===`);
let failed = false;
for (const term of forbidden) {
  console.log(`  forbid "${term}": ${counts[term]} file hits`);
  if (counts[term] > 0) failed = true;
}
for (const term of expectTexts) {
  console.log(`  expect "${term}": ${expectCounts[term]} file hits`);
  if (expectCounts[term] === 0) failed = true;
}

if (failed) {
  console.error('❌ Bundle scan FAILED.');
  process.exit(1);
}

console.log('✅ Bundle scan PASSED (0 demo/forbidden hits; all expected texts present).');
