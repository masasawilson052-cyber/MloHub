import fs from 'fs';
import path from 'path';
import { UI_SEMANTIC_PART1_EN } from '../i18n/areas/uiSemantic.part1.en';
import { UI_SEMANTIC_PART1_SW } from '../i18n/areas/uiSemantic.part1.sw';
import { UI_SEMANTIC_PART2_EN } from '../i18n/areas/uiSemantic.part2.en';
import { UI_SEMANTIC_PART2_SW } from '../i18n/areas/uiSemantic.part2.sw';

const ROOT = process.cwd();

function walkTsx(relDir: string): string[] {
  const abs = path.join(ROOT, relDir);
  if (!fs.existsSync(abs)) return [];
  const out: string[] = [];
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = path.posix.join(relDir, e.name);
    if (e.isDirectory()) out.push(...walkTsx(rel));
    else if (e.isFile() && /\.(ts|tsx)$/.test(e.name)) out.push(rel);
  }
  return out;
}

function lineCount(relPath: string): number {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8').split(/\r?\n/).length;
}

export function runP30Phase2GapClosureSuite(): { passed: number; failed: number } {
  console.log('\n--- Prompt P3-0: Phase 2 Gap Closure & Hygiene ---');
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

  // 1. Zero ★ / ✓ / ✕ / ○ / emoji / flag-emoji in app/ and components/
  const SYMBOL_RE = /[★✓✕○]|\p{Extended_Pictographic}|\p{Regional_Indicator}/u;
  const uiFiles = [...walkTsx('app'), ...walkTsx('components')];
  const symbolHits: string[] = [];
  const createStylesHits: string[] = [];
  const serifHits: string[] = [];

  for (const rel of uiFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    if (SYMBOL_RE.test(src)) symbolHits.push(rel);
    if (/const\s+styles\s*=\s*createStyles\s*\(\s*colors\s*\)/.test(src)) {
      createStylesHits.push(rel);
    }
    if (/fontFamily\s*:\s*['"](?:Georgia|serif)['"]/.test(src)) {
      serifHits.push(rel);
    }
  }

  assert(symbolHits.length === 0, `Zero ★/✓/✕/○/emoji in app/ & components/ (found: ${symbolHits.join(', ') || 'none'})`);
  assert(createStylesHits.length === 0, `Zero unmemoized createStyles(colors) in app/ & components/ (found: ${createStylesHits.join(', ') || 'none'})`);
  assert(serifHits.length === 0, `Zero Georgia/serif fontFamily uses in app/ & components/ (found: ${serifHits.join(', ') || 'none'})`);

  // 2. Design lint baseline remains at 0 violations across 0 files
  const baseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/design-lint-baseline.json'), 'utf8'));
  assert(
    baseline.totalViolations === 0 && baseline.filesWithViolations === 0,
    'scripts/design-lint-baseline.json stays at 0 violations across 0 files'
  );

  // 3. ESLint plugin enforces both string-wide symbols/emoji and no-literal-jsx-text
  const pluginSrc = fs.readFileSync(path.join(ROOT, 'eslint-plugin-mlohub-design.mjs'), 'utf8');
  assert(pluginSrc.includes("'no-literal-jsx-text'"), 'eslint-plugin-mlohub-design defines no-literal-jsx-text');
  assert(pluginSrc.includes('Regional_Indicator'), 'eslint-plugin-mlohub-design catches flag emoji & symbols');

  // 4. All 5 Phase 3 split targets and their extracted modules are <= 400 lines
  const splitFiles = [
    'components/restaurant/IncomingOrdersPanel.tsx',
    'components/restaurant/orders/IncomingOrderCard.tsx',
    'components/restaurant/orders/IncomingOrderModals.tsx',
    'components/restaurant/orders/incomingOrdersStyles.ts',
    'components/restaurant/AnalyticsPanel.tsx',
    'components/restaurant/analytics/AnalyticsLowerSections.tsx',
    'components/restaurant/analytics/analyticsStyles.ts',
    'components/restaurant/BranchManager.tsx',
    'components/restaurant/branches/BranchEditorModal.tsx',
    'components/restaurant/branches/branchManagerStyles.ts',
    'repositories/restaurants.repository.ts',
    'repositories/restaurants/queries.repository.ts',
    'repositories/restaurants/launch.repository.ts',
    'repositories/menus.repository.ts',
    'repositories/menus/branchMenus.repository.ts',
    'repositories/menus/menuModifiers.repository.ts',
  ];
  const over400 = splitFiles.filter((f) => lineCount(f) > 400);
  assert(over400.length === 0, `All 16 split Phase 3 files are <= 400 lines (over: ${over400.join(', ') || 'none'})`);

  // 5. EN/SW parity for semantic UI dictionaries (replaced uiLiterals in P4-0)
  const enKeys = Object.keys({ ...UI_SEMANTIC_PART1_EN, ...UI_SEMANTIC_PART2_EN }).sort();
  const swKeys = Object.keys({ ...UI_SEMANTIC_PART1_SW, ...UI_SEMANTIC_PART2_SW }).sort();
  assert(
    enKeys.length === swKeys.length && enKeys.every((k, i) => k === swKeys[i]),
    `UI_SEMANTIC EN and SW have exact 1:1 key parity (${enKeys.length} keys)`
  );

  // 6. Whole-repo file-size check covers all 6 directories and reads docs/tech-debt.md
  const fileSizeSrc = fs.readFileSync(path.join(ROOT, 'scripts/check-file-size.ts'), 'utf8');
  assert(
    fileSizeSrc.includes("'repositories'") && fileSizeSrc.includes("'services'") && fileSizeSrc.includes('tech-debt.md'),
    'scripts/check-file-size.ts enforces whole-repo 400-line ceiling backed by docs/tech-debt.md'
  );

  return { passed, failed };
}
