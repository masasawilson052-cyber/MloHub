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
const violations: { file: string; lines: number }[] = [];
const legacyOver: { file: string; lines: number }[] = [];

for (const file of files) {
  const lines = countLines(file);
  if (lines > MAX_LINES) {
    if (LEGACY_ALLOWLIST.has(file)) {
      legacyOver.push({ file, lines });
    } else {
      violations.push({ file, lines });
    }
  }
}

if (violations.length > 0) {
  console.error(`File-size check FAILED (limit: ${MAX_LINES} lines):`);
  for (const v of violations) {
    console.error(`  - ${v.file}: ${v.lines} lines`);
  }
  process.exit(1);
}

console.log(
  `File-size check PASSED: ${files.length - legacyOver.length} governed files <= ${MAX_LINES} lines (${legacyOver.length} legacy files tracked in docs/tech-debt.md).`
);
