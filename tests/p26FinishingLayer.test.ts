import * as fs from 'fs';
import * as path from 'path';
import { IMAGE_PRESET_CONFIG, buildTransformedImageUri } from '../utils/imagePresets';

export function runP26FinishingLayerSuite(): { passed: number; failed: number } {
  console.log('\n================================================================');
  console.log('✨ PROMPT P2-6: FINISHING LAYER (BRAND, IMAGES, ART, VISUAL CHECK)');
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

  // 1. Single-source SVG brand logos + generated Customer & Partner PNGs
  const brandFiles = [
    'assets/brand/mlohub-customer-logo.svg',
    'assets/brand/mlohub-partner-logo.svg',
    'assets/images/icon.png',
    'assets/images/adaptive-icon.png',
    'assets/images/splash-icon.png',
    'assets/images/favicon.png',
    'public/icons/icon-192.png',
    'public/icons/icon-512.png',
    'assets/brand/partner-icon-1024.png',
    'assets/brand/partner-adaptive-icon.png',
    'assets/brand/partner-splash.png',
    'assets/brand/partner-icon-192.png',
    'assets/brand/partner-icon-512.png',
  ];
  for (const rel of brandFiles) {
    const full = path.join(root, rel);
    const ok = fs.existsSync(full) && fs.statSync(full).size > 200;
    assert(ok, `Brand asset exists and is non-empty: ${rel}`);
  }

  // 2. AppImage aspect ratios & transform widths (400px cards, 800px headers)
  assert(
    Math.abs(IMAGE_PRESET_CONFIG.cover.aspectRatio - 16 / 9) < 0.001 &&
      IMAGE_PRESET_CONFIG.cover.widthPx === 800,
    'AppImage cover preset is 16:9 at 800 px'
  );
  assert(
    IMAGE_PRESET_CONFIG.dishSquare.aspectRatio === 1 &&
      IMAGE_PRESET_CONFIG.dishSquare.widthPx === 400 &&
      Math.abs(IMAGE_PRESET_CONFIG.dishCard.aspectRatio - 4 / 3) < 0.001 &&
      IMAGE_PRESET_CONFIG.dishCard.widthPx === 400,
    'AppImage dish presets are 1:1 and 4:3 at 400 px'
  );
  assert(
    IMAGE_PRESET_CONFIG.logo.aspectRatio === 1 && IMAGE_PRESET_CONFIG.logo.widthPx === 160,
    'AppImage logo preset is 1:1 at 160 px'
  );
  const rawImgUrl = 'https://kjyclojgzeepxksjyzuq.supabase.co/storage/v1/object/public/dish-photos/pilau.jpg';
  const plainByDefault = buildTransformedImageUri(rawImgUrl, 400);
  assert(
    plainByDefault === rawImgUrl,
    'buildTransformedImageUri returns plain URL when EXPO_PUBLIC_IMAGE_TRANSFORMS is off'
  );
  const transformed = buildTransformedImageUri(rawImgUrl, 400, 75, true);
  assert(
    transformed.includes('/storage/v1/render/image/public/') && transformed.includes('width=400'),
    'buildTransformedImageUri applies Supabase image transform width when enabled'
  );

  // 3. Original empty-state & error illustrations wired into EmptyState & ErrorState
  const illPath = path.join(root, 'components', 'ui', 'EmptyIllustrations.tsx');
  assert(fs.existsSync(illPath), 'components/ui/EmptyIllustrations.tsx exists');
  const illSrc = fs.readFileSync(illPath, 'utf8');
  assert(
    illSrc.includes("'no-results'") &&
      illSrc.includes("'no-orders'") &&
      illSrc.includes("'offline'") &&
      illSrc.includes("'error'"),
    'EmptyIllustrations supports no-results, no-orders, offline, and error'
  );
  const emptySrc = fs.readFileSync(path.join(root, 'components', 'ui', 'EmptyState.tsx'), 'utf8');
  const errSrc = fs.readFileSync(path.join(root, 'components', 'ui', 'ErrorState.tsx'), 'utf8');
  assert(
    emptySrc.includes('EmptyIllustration') && errSrc.includes('EmptyIllustration'),
    'EmptyState and ErrorState render original EmptyIllustration'
  );

  // 4. Copy guidelines doc
  const copyDocPath = path.join(root, 'docs', 'copy-guidelines.md');
  assert(fs.existsSync(copyDocPath), 'docs/copy-guidelines.md exists');

  // 5. 20-screen visual regression script exists
  const vrSrc = fs.readFileSync(path.join(root, 'scripts', 'visual-regression.mjs'), 'utf8');
  const screenCount = (vrSrc.match(/id:\s*'\d+_/g) || []).length;
  assert(screenCount >= 20, `scripts/visual-regression.mjs covers >=20 screens (found: ${screenCount})`);

  // 6. Lint baseline is empty (0 violations across 0 files)
  const baseline = JSON.parse(
    fs.readFileSync(path.join(root, 'scripts', 'design-lint-baseline.json'), 'utf8')
  );
  assert(
    baseline.totalViolations === 0 && Object.keys(baseline.counts || {}).length === 0,
    'scripts/design-lint-baseline.json has 0 violations and empty counts'
  );

  return { passed, failed };
}

if (require.main === module) {
  const res = runP26FinishingLayerSuite();
  console.log(`\nP2-6 Results: ${res.passed} Passed | ${res.failed} Failed`);
  process.exit(res.failed > 0 ? 1 : 0);
}
