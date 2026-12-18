import fs from 'node:fs';
import path from 'node:path';
import { lightColors, darkColors } from '../theme/palettes';
import { Typography } from '../theme/typography';
import { getCuisineIconName, ICON_MAP } from '../theme/icons';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

export function runP21DesignFoundationSuite(): { passed: number; failed: number } {
  let passed = 0;
  let failed = 0;
  const assert = (cond: boolean, label: string) => {
    if (cond) {
      passed++;
      console.log(`  ✓ ${label}`);
    } else {
      failed++;
      console.error(`  ✗ ${label}`);
    }
  };

  console.log('\n=== Prompt P2-1: Design Foundation Suite ===');

  // 1. WCAG AA contrast >= 4.5:1 for text on surfaces (light & dark)
  assert(contrastRatio(lightColors.textPrimary, lightColors.surface) >= 4.5, 'Light textPrimary on surface >= 4.5:1');
  assert(contrastRatio(lightColors.textSecondary, lightColors.surface) >= 4.5, 'Light textSecondary on surface >= 4.5:1');
  assert(contrastRatio(lightColors.textMuted, lightColors.appBackground) >= 4.5, 'Light textMuted on appBackground >= 4.5:1');
  assert(contrastRatio(lightColors.onPrimary, lightColors.primaryCta) >= 4.5, 'Light onPrimary on primaryCta >= 4.5:1');
  assert(contrastRatio(lightColors.success, lightColors.surface) >= 4.5, 'Light success text on surface >= 4.5:1');
  assert(contrastRatio(darkColors.textPrimary, darkColors.surface) >= 4.5, 'Dark textPrimary on surface >= 4.5:1');
  assert(contrastRatio(darkColors.textSecondary, darkColors.surface) >= 4.5, 'Dark textSecondary on surface >= 4.5:1');
  assert(contrastRatio(darkColors.textMuted, darkColors.card) >= 4.5, 'Dark textMuted on card >= 4.5:1');

  // 2. Canonical type scale + no user-agent sniffing
  for (const key of ['display', 'title', 'heading', 'body', 'label', 'caption', 'price'] as const) {
    assert(Boolean((Typography as any)[key]?.lineHeight), `Typography.${key} defines lineHeight`);
  }
  const typoSrc = fs.readFileSync(path.join(process.cwd(), 'theme/typography.ts'), 'utf8');
  assert(!typoSrc.includes('navigator.userAgent'), 'theme/typography.ts removed user-agent sniffing');
  assert(typoSrc.includes('FontFamilies'), 'theme/typography.ts uses bundled Plus Jakarta Sans FontFamilies');

  // 3. No Georgia/serif anywhere in app/ or components/
  for (const rel of [
    'app/auth/forgot-password.tsx',
    'app/auth/reset-password.tsx',
    'components/discovery/DishDetailModal.tsx',
  ]) {
    const s = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    assert(!s.includes('Georgia'), `${rel} removed Georgia serif font`);
  }

  // 4. Icon wrapper & cuisine fallback
  assert(ICON_MAP.pin === 'location-outline' && ICON_MAP.scooter === 'bicycle-outline' && ICON_MAP.shield === 'shield-checkmark-outline', 'Icon maps semantic names to Ionicons');
  assert(getCuisineIconName('Nyama Choma') === 'flame' && getCuisineIconName('Fast Food') === 'fastFood', 'getCuisineIconName maps cuisines to vector icons');

  // 5. File size (< 400 lines) & production guard on /dev/ui
  const files = [
    'theme/fonts.ts',
    'hooks/useThemedStyles.ts',
    'components/ui/Icon.tsx',
    'components/ui/BannerHost.tsx',
    'components/ui/PhoneField.tsx',
    'components/ui/FilterChip.tsx',
    'components/ui/TabBar.tsx',
    'components/ui/DataTable.tsx',
    'components/ui/Button.tsx',
    'components/ui/IconButton.tsx',
    'components/ui/Skeleton.tsx',
    'tools/ui-gallery/UiGalleryScreen.tsx',
  ];
  for (const rel of files) {
    const abs = path.join(process.cwd(), rel);
    const exists = fs.existsSync(abs);
    assert(exists, `${rel} exists`);
    if (exists) {
      const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/).length;
      assert(lines <= 400, `${rel} is under 400 lines (${lines} lines)`);
    }
  }

  const gallerySrc = fs.readFileSync(path.join(process.cwd(), 'tools/ui-gallery/UiGalleryScreen.tsx'), 'utf8');
  assert(gallerySrc.includes('runtimeConfig.isProduction'), '/dev/ui is blocked in production builds');

  return { passed, failed };
}
