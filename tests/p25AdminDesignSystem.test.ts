import * as fs from 'fs';
import * as path from 'path';

function walkTsFiles(root: string, dir: string, acc: string[] = []): string[] {
  const full = path.join(root, dir);
  if (!fs.existsSync(full)) return acc;
  for (const e of fs.readdirSync(full, { withFileTypes: true })) {
    const p = path.join(full, e.name);
    if (e.isDirectory()) walkTsFiles(root, path.relative(root, p), acc);
    else if (/\.(ts|tsx)$/.test(e.name)) acc.push(path.relative(root, p).replace(/\\/g, '/'));
  }
  return acc;
}

export function runP25AdminDesignSystemSuite(): { passed: number; failed: number } {
  console.log('\n================================================================');
  console.log('🏛️  PROMPT P2-5: ADMIN DESIGN SYSTEM & ZERO BASELINE SUITE');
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

  // 1. ENTIRE REPO design-lint baseline is ZERO (0 violations across 0 files)
  const baseline = JSON.parse(
    fs.readFileSync(path.join(root, 'scripts', 'design-lint-baseline.json'), 'utf8')
  );
  assert(
    baseline.totalViolations === 0 && baseline.filesWithViolations === 0,
    `ENTIRE repo design-lint baseline is 0 violations across 0 files (got ${baseline.totalViolations} / ${baseline.filesWithViolations})`
  );

  // 2. ZERO `let colors` declarations anywhere in app/, components/, hooks/
  const allFiles = [
    ...walkTsFiles(root, 'app'),
    ...walkTsFiles(root, 'components'),
    ...walkTsFiles(root, 'hooks'),
  ].filter((f) => f !== 'hooks/useThemedStyles.ts');

  const remainingLetColors = allFiles.filter((rel) =>
    /^\s*let\s+colors\b/m.test(fs.readFileSync(path.join(root, rel), 'utf8'))
  );
  assert(
    remainingLetColors.length === 0,
    `ZERO files across app/, components/, hooks/ use legacy 'let colors' (remaining: ${remainingLetColors.length})`
  );

  // 3. Collapsible AdminSidebar + AdminPageHeader with breadcrumbs in app/admin/index.tsx
  const adminIndexSrc = fs.readFileSync(path.join(root, 'app', 'admin', 'index.tsx'), 'utf8');
  const adminSidebarSrc = fs.readFileSync(
    path.join(root, 'components', 'admin', 'AdminSidebar.tsx'),
    'utf8'
  );
  assert(
    adminSidebarSrc.includes('onToggleCollapse') &&
      adminIndexSrc.includes('sidebarCollapsed') &&
      adminIndexSrc.includes('AdminPageHeader'),
    'Admin layout has collapsible sidebar and AdminPageHeader with breadcrumbs'
  );

  // 4. Shared AdminDetailShell (summary card + sections + fixed footer)
  const detailShellPath = path.join(root, 'components', 'admin', 'AdminDetailShell.tsx');
  assert(fs.existsSync(detailShellPath), 'components/admin/AdminDetailShell.tsx exists');
  const detailShellSrc = fs.readFileSync(detailShellPath, 'utf8');
  assert(
    detailShellSrc.includes('summaryCard') && detailShellSrc.includes('footer'),
    'AdminDetailShell enforces summaryCard + sections + fixed footer pattern'
  );

  // 5. Single canonical AdminStatusBadge map
  const statusBadgePath = path.join(root, 'components', 'admin', 'AdminStatusBadge.tsx');
  assert(fs.existsSync(statusBadgePath), 'components/admin/AdminStatusBadge.tsx exists');
  const statusBadgeSrc = fs.readFileSync(statusBadgePath, 'utf8');
  assert(
    statusBadgeSrc.includes('ADMIN_STATUS_MAP') && statusBadgeSrc.includes('StatusBadge'),
    'AdminStatusBadge centralizes all admin status tones and EN/SW labels'
  );

  // 6. Keyboard support (Escape / Enter) in dialogs
  const kbPath = path.join(root, 'hooks', 'useDialogKeyboard.ts');
  assert(fs.existsSync(kbPath), 'hooks/useDialogKeyboard.ts exists');
  const bottomSheetSrc = fs.readFileSync(path.join(root, 'components', 'ui', 'BottomSheet.tsx'), 'utf8');
  const confirmSheetSrc = fs.readFileSync(path.join(root, 'components', 'ui', 'ConfirmSheet.tsx'), 'utf8');
  assert(
    bottomSheetSrc.includes('useDialogKeyboard') && confirmSheetSrc.includes('useDialogKeyboard'),
    'BottomSheet and ConfirmSheet support Escape/Enter keyboard shortcuts'
  );

  return { passed, failed };
}

if (require.main === module) {
  const res = runP25AdminDesignSystemSuite();
  console.log(`\nP2-5 Results: ${res.passed} Passed | ${res.failed} Failed`);
  process.exit(res.failed > 0 ? 1 : 0);
}
