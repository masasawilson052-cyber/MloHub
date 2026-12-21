import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  ICON_MAP,
  getCuisineIconName,
  getIconStrokeWidth,
} from '../theme/icons';
import { resolveSheetDragEnd } from '../components/ui/sheetGestureMath';
import { assertIntegerTzs, formatStrictTzs } from '../utils/formatters';
import { BASE_CUSTOMER_EN } from '../i18n/base.en';
import { BASE_CUSTOMER_SW } from '../i18n/base.sw';

export async function runUi02CoreComponentsTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  const assert = (cond: boolean, label: string) => {
    if (cond) {
      passed++;
    } else {
      console.error(`  FAIL [ui02CoreComponents]: ${label}`);
      failed++;
    }
  };

  const root = path.resolve(__dirname, '..');
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

  // 1. Lucide icon mapping & stroke widths
  const iconKeys = Object.keys(ICON_MAP);
  assert(iconKeys.length >= 48, `ICON_MAP defines at least 48 icons (got ${iconKeys.length})`);
  const iconCompSrc = read('components/ui/Icon.tsx');
  assert(
    iconCompSrc.includes("from 'lucide-react-native'") &&
      iconCompSrc.includes('Record<LucideIconKey, LucideIcon>'),
    'components/ui/Icon.tsx maps every LucideIconKey to a LucideIcon from lucide-react-native'
  );
  assert(getIconStrokeWidth(16) === 2, 'Icons < 24px use strokeWidth 2');
  assert(getIconStrokeWidth(24) === 1.75, 'Icons >= 24px use strokeWidth 1.75');
  assert(getCuisineIconName('Nyama Choma') === 'flame', 'getCuisineIconName maps grill to flame');
  assert(getCuisineIconName('Samaki') === 'fish', 'getCuisineIconName maps fish');

  // 2. BottomSheet gesture snap & dismiss logic
  const dragDismiss = resolveSheetDragEnd({
    translationY: 200,
    velocityY: 100,
    currentHeight: 500,
    snapOffsets: [0],
    currentSnapIndex: 0,
  });
  assert(dragDismiss.action === 'dismiss', 'BottomSheet dismisses when dragged > 35% height');

  const flickDismiss = resolveSheetDragEnd({
    translationY: 20,
    velocityY: 950,
    currentHeight: 500,
    snapOffsets: [0],
    currentSnapIndex: 0,
  });
  assert(flickDismiss.action === 'dismiss', 'BottomSheet dismisses on fast downward flick');

  const snapBack = resolveSheetDragEnd({
    translationY: 30,
    velocityY: 80,
    currentHeight: 500,
    snapOffsets: [0],
    currentSnapIndex: 0,
  });
  assert(
    snapBack.action === 'snap' && snapBack.targetOffset === 0,
    'BottomSheet snaps back when drag is below threshold'
  );

  const flickExpand = resolveSheetDragEnd({
    translationY: -40,
    velocityY: -750,
    currentHeight: 600,
    snapOffsets: [200, 0],
    currentSnapIndex: 0,
  });
  assert(
    flickExpand.action === 'snap' && flickExpand.targetSnapIndex === 1,
    'BottomSheet expands to top snap point on upward flick'
  );

  // 3. Price formatting & non-integer rejection
  assert(formatStrictTzs(12500) === 'TZS 12,500', 'formatStrictTzs formats 12500 as TZS 12,500');
  assert(formatStrictTzs(0) === 'TZS 0', 'formatStrictTzs formats 0 as TZS 0');
  let rejectedDecimal = false;
  try {
    assertIntegerTzs(12.5);
  } catch {
    rejectedDecimal = true;
  }
  assert(rejectedDecimal, 'assertIntegerTzs rejects non-integer TZS amounts');

  let rejectedNaN = false;
  try {
    assertIntegerTzs(Number.NaN);
  } catch {
    rejectedNaN = true;
  }
  assert(rejectedNaN, 'assertIntegerTzs rejects NaN');

  // 4. EN / SW state i18n keys
  const requiredKeys = [
    'commonRetry',
    'commonGoBack',
    'commonOfflineBanner',
    'commonEmptyDefault',
    'commonErrorDefault',
  ];
  for (const key of requiredKeys) {
    assert(
      typeof BASE_CUSTOMER_EN[key] === 'string' && BASE_CUSTOMER_EN[key].length > 0,
      `BASE_CUSTOMER_EN has non-empty ${key}`
    );
    assert(
      typeof BASE_CUSTOMER_SW[key] === 'string' && BASE_CUSTOMER_SW[key].length > 0,
      `BASE_CUSTOMER_SW has non-empty ${key}`
    );
  }

  // 5. Dev UI gallery production guard & core files
  const galleryRoute = read('app/dev/ui-gallery.tsx');
  assert(
    galleryRoute.includes('runtimeConfig.isProduction'),
    'app/dev/ui-gallery.tsx guards against production builds'
  );

  const pkg = JSON.parse(read('package.json'));
  const deps = pkg.dependencies || {};
  for (const dep of [
    'react-native-svg',
    'react-native-gesture-handler',
    '@shopify/flash-list',
    'expo-linear-gradient',
    'lucide-react-native',
  ]) {
    assert(Boolean(deps[dep]), `package.json installs ${dep}`);
  }

  const appJson = JSON.parse(read('app.json'));
  assert(Boolean(appJson.expo?.version && appJson.expo.version !== '1.0.0'), 'app.json version bumped from 1.0.0 for native modules');

  const rootLayout = read('app/_layout.tsx');
  assert(
    rootLayout.includes('GestureHandlerRootView'),
    'app/_layout.tsx wraps root with GestureHandlerRootView'
  );

  const buttonSrc = read('components/ui/Button.tsx');
  assert(
    buttonSrc.includes('Animated.spring') && buttonSrc.includes('ActivityIndicator'),
    'Button supports press animation and loading state'
  );

  const skeletonSrc = read('components/ui/Skeleton.tsx');
  assert(
    skeletonSrc.includes('LinearGradient') && skeletonSrc.includes('SkeletonHero'),
    'Skeleton uses LinearGradient shimmer and exports presets'
  );

  const priceSrc = read('components/ui/Price.tsx');
  assert(priceSrc.includes('tabular-nums'), 'Price uses tabular-nums fontVariant');

  const listSrc = read('components/ui/List.tsx');
  assert(listSrc.includes('FlashList'), 'List wraps @shopify/flash-list');

  const bottomSheetSrc = read('components/ui/BottomSheet.tsx');
  assert(
    bottomSheetSrc.includes('GestureDetector') && bottomSheetSrc.includes('SheetDialogWeb'),
    'BottomSheet uses GestureDetector on native and SheetDialogWeb on desktop web'
  );

  return { passed, failed };
}
