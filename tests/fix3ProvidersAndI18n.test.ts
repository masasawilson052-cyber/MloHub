import fs from 'node:fs';
import path from 'node:path';
import { BASE_CUSTOMER_EN } from '../i18n/base.en';
import { BASE_CUSTOMER_SW } from '../i18n/base.sw';
import { CUSTOMER_AREA_EN } from '../i18n/customerArea.en';
import { CUSTOMER_AREA_SW } from '../i18n/customerArea.sw';
import { PORTAL_AREA_EN } from '../i18n/portalArea.en';
import { PORTAL_AREA_SW } from '../i18n/portalArea.sw';
import { ADMIN_AREA_EN } from '../i18n/adminArea.en';
import { ADMIN_AREA_SW } from '../i18n/adminArea.sw';
import { SIGNUP_AREA_EN } from '../i18n/signupArea.en';
import { SIGNUP_AREA_SW } from '../i18n/signupArea.sw';
import { lookupLoadedTranslation, ensureLanguageLoaded } from '../i18n/loader';
import { isOpen24Hours } from '../utils/openingStatus';
import { mergeCartItemList } from '../services/cart/cartCore';
import {
  buildGuestCartEstimatePreview,
  checkoutBlockReason,
  extractOrderPricingErrorCode,
  isOrderPricingError,
  mapOrderPricingErrorToMessage,
} from '../utils/checkoutPriceGuard';

function extractPlaceholders(text: string): string[] {
  const names = new Set<string>();
  for (const m of text.matchAll(/\{\{?([A-Za-z0-9_.]+)\}?\}/g)) {
    names.add(m[1]);
  }
  return [...names].sort();
}

export async function runFix3ProvidersAndI18nTests(): Promise<{ passed: number; failed: number }> {
  console.log('\n=== FIX-3: Root Providers, Route Boundaries & i18n Dictionary Suite ===');
  let passed = 0;
  let failed = 0;

  const assert = (cond: boolean, label: string) => {
    if (cond) {
      console.log(`  ✓ ${label}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${label}`);
      failed++;
    }
  };

  // 1. Dictionary parity & placeholder interpolation across all EN/SW areas
  await ensureLanguageLoaded('en', ['customer', 'portal', 'admin', 'signup']);
  await ensureLanguageLoaded('sw', ['customer', 'portal', 'admin', 'signup']);

  const pairs: Array<[string, Record<string, string>, Record<string, string>]> = [
    ['base', BASE_CUSTOMER_EN, BASE_CUSTOMER_SW],
    ['customerArea', CUSTOMER_AREA_EN, CUSTOMER_AREA_SW],
    ['portalArea', PORTAL_AREA_EN, PORTAL_AREA_SW],
    ['adminArea', ADMIN_AREA_EN, ADMIN_AREA_SW],
    ['signupArea', SIGNUP_AREA_EN, SIGNUP_AREA_SW],
  ];

  let missingSwCount = 0;
  let missingEnCount = 0;
  let placeholderMismatchCount = 0;
  let leftoverBraceCount = 0;

  for (const [_name, enDict, swDict] of pairs) {
    const allKeys = new Set([...Object.keys(enDict), ...Object.keys(swDict)]);
    for (const k of allKeys) {
      if (!(k in swDict)) missingSwCount++;
      if (!(k in enDict)) missingEnCount++;
      if (k in enDict && k in swDict) {
        const enPh = extractPlaceholders(enDict[k]);
        const swPh = extractPlaceholders(swDict[k]);
        if (enPh.join(',') !== swPh.join(',')) {
          placeholderMismatchCount++;
        }
        const sampleParams: Record<string, string> = {};
        for (const p of enPh) sampleParams[p] = 'SAMPLE';
        const renderedEn = lookupLoadedTranslation(k, 'en', sampleParams);
        const renderedSw = lookupLoadedTranslation(k, 'sw', sampleParams);
        if (/\{[A-Za-z0-9_.]+\}|\{[A-Za-z0-9_.]+|\}[A-Za-z0-9_.]+/.test(renderedEn) || /\{[A-Za-z0-9_.]+\}|\{[A-Za-z0-9_.]+|\}[A-Za-z0-9_.]+/.test(renderedSw)) {
          leftoverBraceCount++;
        }
      }
    }
  }

  assert(missingSwCount === 0 && missingEnCount === 0, `All EN/SW dictionary pairs have key parity (missing SW=${missingSwCount}, EN=${missingEnCount})`);
  assert(placeholderMismatchCount === 0, `All EN/SW keys share matching placeholders (mismatches=${placeholderMismatchCount})`);
  assert(leftoverBraceCount === 0, `Interpolating all EN/SW keys leaves zero raw braces (leftovers=${leftoverBraceCount})`);

  // 2. Specific FIX-3 copy fixes
  assert(
    lookupLoadedTranslation('pageErrorTitle', 'en') === 'Something went wrong on this page' &&
      lookupLoadedTranslation('pageErrorTitle', 'sw') === 'Kuna tatizo kwenye ukurasa huu',
    'pageErrorTitle exists in EN and SW'
  );
  assert(
    lookupLoadedTranslation('restPageOpen24Hours', 'en') === 'Open 24 hours' &&
      lookupLoadedTranslation('restPageOpen24Hours', 'sw') === 'Wazi saa 24',
    'restPageOpen24Hours exists in EN and SW'
  );
  assert(
    isOpen24Hours('00:00', '23:59') && isOpen24Hours('00:00:00', '23:59:59') && !isOpen24Hours('08:00', '22:00'),
    'isOpen24Hours detects 00:00-23:59 shifts'
  );
  assert(
    lookupLoadedTranslation('restPageMinOrder', 'en', { amount: 'TZS 5,000' }) === 'Min order TZS 5,000',
    'restPageMinOrder never duplicates TZS'
  );
  assert(
    lookupLoadedTranslation('updatingSaved', 'en', { time: '17:41' }) === 'Updating · last saved 17:41' &&
      lookupLoadedTranslation('searchSectionRestaurants', 'en', { count: 2 }) === 'Restaurants (2)',
    'lookupLoadedTranslation interpolates {{name}} double-braces cleanly'
  );

  // 3. Single root CustomerProviders + per-group ErrorBoundaries + single cart state
  const root = process.cwd();
  const rootLayoutSrc = fs.readFileSync(path.join(root, 'app/_layout.tsx'), 'utf8');
  assert(rootLayoutSrc.includes('<RootProviders>'), 'app/_layout.tsx mounts RootProviders above Stack');
  for (const nestedFile of ['app/(tabs)/_layout.tsx', 'app/restaurant/[id].tsx', 'app/compare.tsx']) {
    const src = fs.readFileSync(path.join(root, nestedFile), 'utf8');
    assert(!src.includes('<CustomerProviders>'), `${nestedFile} has no nested CustomerProviders`);
  }
  for (const boundaryFile of [
    'app/(tabs)/_layout.tsx',
    'app/restaurant/[id].tsx',
    'app/auth/_layout.tsx',
    'app/notifications/_layout.tsx',
    'app/profile/edit.tsx',
    'app/profile/addresses.tsx',
    'app/profile/help.tsx',
    'app/profile/about.tsx',
    'app/profile/privacy.tsx',
    'app/profile/payment-numbers.tsx',
    'app/cart.tsx',
    'app/checkout.tsx',
    'app/pay/[orderId].tsx',
  ]) {
    const src = fs.readFileSync(path.join(root, boundaryFile), 'utf8');
    assert(src.includes('export const ErrorBoundary'), `${boundaryFile} exports ErrorBoundary`);
  }

  // Single cart instance behavior (restaurant add -> shared cart state)
  const cartAfterAdd = mergeCartItemList([], {
    dishId: 'd1',
    dishName: 'Pilau',
    restaurantId: 'r1',
    restaurantName: 'Mama Amina',
    branchId: 'b1',
    priceTzs: 12000,
    quantity: 2,
  });
  assert(cartAfterAdd.reduce((s, i) => s + i.quantity, 0) === 2, 'Single cart state accumulates item count across routes');

  // 4. FIX-4 Task 0.2: Scan app/, components/, hooks/, context/, services/ for every t('key') call
  const scanDirs = ['app', 'components', 'hooks', 'context', 'services'];
  const usedKeys = new Set<string>();
  const walkTs = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walkTs(full);
      else if (/\.(ts|tsx)$/.test(ent.name)) {
        const src = fs.readFileSync(full, 'utf8');
        for (const m of src.matchAll(/\bt\(\s*['"]([A-Za-z0-9_.]+)['"]/g)) {
          usedKeys.add(m[1]);
        }
      }
    }
  };
  for (const d of scanDirs) walkTs(path.join(root, d));

  const missingUsedEn: string[] = [];
  const missingUsedSw: string[] = [];
  for (const k of usedKeys) {
    if (lookupLoadedTranslation(k, 'en') === k) missingUsedEn.push(k);
    if (lookupLoadedTranslation(k, 'sw') === k) missingUsedSw.push(k);
  }
  assert(
    missingUsedEn.length === 0 && missingUsedSw.length === 0,
    `All ${usedKeys.size} t('key') calls exist in EN and SW (missing EN: ${missingUsedEn.join(',') || 'none'}; missing SW: ${missingUsedSw.join(',') || 'none'})`
  );

  // 5. FIX-4 Task 0.1: Guest cart estimate + specific server pricing error codes
  const guestEst = buildGuestCartEstimatePreview({ subtotalTzs: 12000, serviceFeeTzs: 500, deliveryFeeTzs: 2000 });
  assert(
    guestEst.totalTzs === 14500 &&
      checkoutBlockReason({
        isEmpty: false,
        isClosed: false,
        isDeliveryUnderMinimum: false,
        isPreviewLoading: false,
        previewError: null,
        serverPreview: guestEst,
      }) === null,
    'Guest cart estimate computes total and does not block sign-in CTA'
  );
  assert(
    isOrderPricingError({ errorCode: 'PAUSED', message: 'Branch paused' }) &&
      extractOrderPricingErrorCode('RESTAURANT_PAUSED') === 'PAUSED' &&
      extractOrderPricingErrorCode('401 authentication required') === 'UNAUTHENTICATED' &&
      mapOrderPricingErrorToMessage('PAUSED', (k) => lookupLoadedTranslation(k, 'en')) ===
        'This restaurant has paused orders right now.',
    'Order pricing error codes map to specific bilingual messages'
  );

  return { passed, failed };
}
