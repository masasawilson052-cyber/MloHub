import * as fs from 'fs';
import * as path from 'path';
import {
  classifyConnection,
  getRecentApiLatencies,
  mapFriendlyErrorCode,
  recordApiLatency,
  resetApiLatenciesForTests,
} from '../hooks/connectionLogic';
import { ERRORS_OFFLINE_UI20_EN } from '../i18n/errorsOfflineUi20.en';
import { ERRORS_OFFLINE_UI20_SW } from '../i18n/errorsOfflineUi20.sw';
import {
  CACHE_TTL_MS,
  containsForbiddenSensitiveData,
  isEntryExpired,
  selectLruKeysToEvict,
} from '../services/offlineCacheLogic';
import { buildTransformedImageUri, resolveImageFallbackOnError } from '../utils/imagePresets';

export function runUi20LoadingOfflineErrorsTests(): { passed: number; failed: number } {
  console.log('\n=== UI-20: Loading, Offline & Errors Suite ===');
  let passed = 0;
  let failed = 0;

  const assert = (cond: boolean, label: string) => {
    if (cond) {
      passed++;
      console.log(`  ✓ ${label}`);
    } else {
      failed++;
      console.error(`  ✗ FAIL: ${label}`);
    }
  };

  // 1. i18n parity
  const enKeys = Object.keys(ERRORS_OFFLINE_UI20_EN).sort();
  const swKeys = Object.keys(ERRORS_OFFLINE_UI20_SW).sort();
  assert(
    enKeys.length === swKeys.length && enKeys.every((k, i) => k === swKeys[i]),
    `ERRORS_OFFLINE_UI20_EN and ERRORS_OFFLINE_UI20_SW have exact parity (${enKeys.length} keys)`
  );

  // 2. classifyConnection
  assert(classifyConnection({ isConnected: false }) === 'offline', 'classifyConnection returns offline when disconnected');
  assert(classifyConnection({ isConnected: true, isInternetReachable: false }) === 'offline', 'classifyConnection returns offline when unreachable');
  assert(classifyConnection({ isConnected: true, cellularGeneration: '2g' }) === 'slow', 'classifyConnection returns slow on 2g');
  assert(classifyConnection({ isConnected: true, webEffectiveType: 'slow-2g' }) === 'slow', 'classifyConnection returns slow on slow-2g');
  assert(
    classifyConnection({ isConnected: true, recentLatenciesMs: [4500, 4200, 4800] }) === 'slow',
    'classifyConnection returns slow when last 3 API latencies average > 4s'
  );
  assert(
    classifyConnection({ isConnected: true, cellularGeneration: '4g', recentLatenciesMs: [200, 300, 250] }) === 'online',
    'classifyConnection returns online on healthy 4g'
  );

  resetApiLatenciesForTests();
  recordApiLatency(120);
  recordApiLatency(240);
  assert(getRecentApiLatencies().length === 2, 'recordApiLatency tracks recent API timings');

  // 3. Friendly error mapping
  const t = (k: string) => ERRORS_OFFLINE_UI20_EN[k] || k;
  assert(
    mapFriendlyErrorCode(new Error('429 RATE_LIMITED'), t) === ERRORS_OFFLINE_UI20_EN.rateLimitError,
    'mapFriendlyErrorCode maps rate limit to friendly copy'
  );
  assert(
    mapFriendlyErrorCode(new Error('ECONNRESET internal'), t) === ERRORS_OFFLINE_UI20_EN.oopsBody,
    'mapFriendlyErrorCode hides raw errors behind friendly copy'
  );

  // 4. Offline cache limits, TTL, LRU eviction & sensitive data guard
  assert(containsForbiddenSensitiveData('{"handoff_code":"1234"}') === true, 'Sensitive guard blocks handoff_code');
  assert(containsForbiddenSensitiveData('{"access_token":"jwt"}') === true, 'Sensitive guard blocks access_token');
  assert(containsForbiddenSensitiveData('{"restaurants":[{"name":"Samaki"}]}') === false, 'Sensitive guard allows public restaurant cache');

  const now = 1_000_000;
  assert(isEntryExpired(now - 1, now) === true, 'Expired cache entry detected');
  assert(isEntryExpired(now + CACHE_TTL_MS.FEED, now) === false, 'Fresh cache entry kept');

  const evict = selectLruKeysToEvict(
    [
      { key: 'expired', sizeBytes: 100, lastAccessAt: 900, expiresAt: now - 10 },
      { key: 'oldest', sizeBytes: 600, lastAccessAt: 100, expiresAt: now + 5000 },
      { key: 'newest', sizeBytes: 500, lastAccessAt: 800, expiresAt: now + 5000 },
    ],
    400,
    1000,
    now
  );
  assert(evict.includes('expired') && evict.includes('oldest') && !evict.includes('newest'), 'LRU eviction drops expired + oldest first');

  // 5. Image transform & fallback checks
  const rawImg = 'https://x.supabase.co/storage/v1/object/public/menu/a.jpg';
  assert(buildTransformedImageUri(rawImg, 24, 30) === rawImg, 'buildTransformedImageUri returns plain URL when flag is off');
  const tiny = buildTransformedImageUri(rawImg, 24, 30, true);
  assert(tiny.includes('width=24&quality=30'), 'buildTransformedImageUri generates tiny blurred placeholder URL when enabled');
  const err1 = resolveImageFallbackOnError({ rawUri: rawImg, currentUri: tiny });
  assert(err1.usedPlainFallback && err1.nextUri === rawImg && !err1.showPlaceholder, 'Transform error falls back to plain URL once');
  const err2 = resolveImageFallbackOnError({ rawUri: rawImg, currentUri: rawImg });
  assert(!err2.usedPlainFallback && err2.showPlaceholder, 'Plain URL error falls back to placeholder');

  const root = process.cwd();
  const swSrc = fs.readFileSync(path.resolve(root, 'public/sw.js'), 'utf8');
  assert(
    swSrc.includes('BUILD_ID') && swSrc.includes('/rest/') && swSrc.includes('/_expo/static/'),
    'Service worker versions cache by BUILD_ID, bypasses APIs, and caches static bundles'
  );

  // 6. Replaced spinners & file sizes (< 400 lines)
  const files = [
    'hooks/connectionLogic.ts',
    'hooks/useConnection.ts',
    'hooks/useSavedFirst.ts',
    'services/offlineCacheLogic.ts',
    'services/offlineCache.service.ts',
    'components/ConnectionNotice.tsx',
    'components/ui/BrandedLoader.tsx',
    'components/ui/AppImage.tsx',
    'components/ui/DishImage.tsx',
    'components/errors/AppErrorBoundary.tsx',
  ];
  for (const rel of files) {
    const abs = path.resolve(root, rel);
    assert(fs.existsSync(abs), `${rel} exists`);
    if (fs.existsSync(abs)) {
      const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/).length;
      assert(lines < 400, `${rel} is under 400 lines (${lines} lines)`);
    }
  }

  for (const screenRel of ['app/(tabs)/explore.tsx', 'app/favourites.tsx', 'app/profile/addresses.tsx', 'app/profile/payment-numbers.tsx']) {
    const src = fs.readFileSync(path.resolve(root, screenRel), 'utf8');
    assert(!src.includes('ActivityIndicator'), `${screenRel} uses Skeleton instead of ActivityIndicator`);
  }

  return { passed, failed };
}
