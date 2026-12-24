import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  buildGoogleMapsDirectionsUrl,
  computeRouteDistanceKm,
  getMapTilerStaticImageUrl,
  getMapTilerStyleUrl,
} from '../config/maps';
import { resolveDynamicNotFoundTarget } from '../utils/dynamicNotFoundRoute';
import {
  THEME_STORAGE_KEY,
  migrateAndLoadThemePreference,
  resolveThemeColors,
  resolveThemeMode,
} from '../theme/palettes';
import { DarkTokens } from '../theme/tokens';
import { DISCOVERY_EN } from '../i18n/discovery.en';
import { DISCOVERY_SW } from '../i18n/discovery.sw';
import {
  formatTanzaniaLocalPhoneInput,
  isSmsProviderConfigError,
} from '../services/phoneAuth.service';

export async function runFix5Tests(): Promise<{ passed: number; failed: number }> {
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

  console.log('\n=== FIX-5: Tracking Map, MapTiler Config & +not-found Routing ===');

  // 1. +not-found dynamic order/payment preservation
  assert(
    resolveDynamicNotFoundTarget('/o/MLO-TEST-000', false) ===
      '/auth/phone?returnTo=%2Fo%2FMLO-TEST-000',
    '+not-found sends signed-out /o/<number> visitor to /auth/phone with returnTo'
  );
  assert(
    resolveDynamicNotFoundTarget('/o/MLO-TEST-000', true) === '/o/MLO-TEST-000',
    '+not-found preserves /o/<number> for signed-in visitor'
  );
  assert(
    resolveDynamicNotFoundTarget('/pay/ord_123', false) ===
      '/auth/phone?returnTo=%2Fpay%2Ford_123',
    '+not-found sends signed-out /pay/<orderId> visitor to /auth/phone with returnTo'
  );
  assert(
    resolveDynamicNotFoundTarget('/pay/ord_123', true) === '/pay/ord_123',
    '+not-found preserves /pay/<orderId> for signed-in visitor'
  );
  assert(
    resolveDynamicNotFoundTarget('/unknown-page', false) === null,
    '+not-found returns null for non-dynamic unknown routes'
  );

  // 2. MapTiler key fallback when unset
  const prevKey = process.env.EXPO_PUBLIC_MAPTILER_KEY;
  process.env.EXPO_PUBLIC_MAPTILER_KEY = '';
  assert(
    getMapTilerStyleUrl(false) === null && getMapTilerStaticImageUrl(-6.8, 39.2) === null,
    'MapTiler style and static image return null when EXPO_PUBLIC_MAPTILER_KEY is missing'
  );
  process.env.EXPO_PUBLIC_MAPTILER_KEY = 'test_key_placeholder';
  assert(
    Boolean(getMapTilerStyleUrl(false)?.includes('streets-v2/style.json')) &&
      Boolean(getMapTilerStyleUrl(true)?.includes('streets-v2-dark/style.json')) &&
      Boolean(getMapTilerStaticImageUrl(-6.8, 39.2)?.includes('/static/39.2,-6.8,')),
    'MapTiler config builds light/dark style URLs and static thumbnail URL'
  );
  if (prevKey === undefined) delete process.env.EXPO_PUBLIC_MAPTILER_KEY;
  else process.env.EXPO_PUBLIC_MAPTILER_KEY = prevKey;

  // 3. Distance & Google Maps fallback helpers
  const km = computeRouteDistanceKm(-6.77, 39.22, -6.8, 39.25);
  assert(km !== null && km > 3 && km < 7, `computeRouteDistanceKm returns realistic Dar distance (${km} km)`);
  assert(
    buildGoogleMapsDirectionsUrl(-6.8, 39.25).includes('query=-6.8,39.25'),
    'buildGoogleMapsDirectionsUrl encodes coordinates'
  );

  // 4. Key read only in config/maps.ts & no fake grid in TrackingMap.web.tsx
  const root = process.cwd();
  const scanDirs = ['app', 'components', 'context', 'hooks', 'repositories', 'services', 'utils', 'config'];
  const keyReaders: string[] = [];
  const walk = (dir: string) => {
    const abs = path.join(root, dir);
    if (!fs.existsSync(abs)) return;
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const p = path.join(abs, entry.name);
      if (entry.isDirectory()) walk(path.join(dir, entry.name));
      else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
        const txt = fs.readFileSync(p, 'utf8');
        if (txt.includes('EXPO_PUBLIC_MAPTILER_KEY')) {
          keyReaders.push(path.join(dir, entry.name).replace(/\\/g, '/'));
        }
      }
    }
  };
  for (const d of scanDirs) walk(d);
  assert(
    keyReaders.length === 1 && keyReaders[0] === 'config/maps.ts',
    `EXPO_PUBLIC_MAPTILER_KEY is read only in config/maps.ts (found: ${keyReaders.join(', ')})`
  );

  const webMapSrc = fs.readFileSync(path.join(root, 'components/tracking/TrackingMap.web.tsx'), 'utf8');
  assert(
    !webMapSrc.includes('react-native-svg') &&
      webMapSrc.includes("import('maplibre-gl')") &&
      webMapSrc.includes("import('maplibre-gl/dist/maplibre-gl.css')") &&
      webMapSrc.includes('MH-MAP-LOAD') &&
      webMapSrc.includes('TrackingRouteCard'),
    'TrackingMap.web.tsx lazy-loads maplibre-gl + CSS, logs MH-MAP-LOAD, uses TrackingRouteCard fallback, and has no fake SVG grid'
  );

  // Dark mode preference (Profile -> Appearance -> Dark) wins over OS light scheme
  const store = new Map<string, string>();
  const mockStorage = {
    async getItem(k: string) { return store.get(k) ?? null; },
    async setItem(k: string, v: string) { store.set(k, v); },
    async removeItem(k: string) { store.delete(k); },
  };
  await mockStorage.setItem(THEME_STORAGE_KEY, 'DARK');
  const loadedTheme = await migrateAndLoadThemePreference(mockStorage);
  assert(
    loadedTheme === 'DARK' &&
      resolveThemeMode(loadedTheme, 'light') === 'DARK' &&
      resolveThemeColors(loadedTheme, 'light').appBackground === DarkTokens.bg,
    'Profile Appearance Dark mode (THEME_STORAGE_KEY) wins over OS light scheme'
  );
  assert(
    resolveThemeMode('SYSTEM', 'light') === 'LIGHT' &&
      resolveThemeMode('SYSTEM', 'dark') === 'DARK',
    'SYSTEM theme mode follows OS light/dark scheme'
  );

  // Round 3: SMS provider error mapping (MH-AUTH-SMS-PROVIDER) and phone formatting
  assert(
    isSmsProviderConfigError('Unsupported phone provider') &&
      isSmsProviderConfigError('phone_provider_disabled') &&
      !isSmsProviderConfigError('Invalid phone number format'),
    'isSmsProviderConfigError detects GoTrue provider/config errors without matching user input errors'
  );
  assert(
    Boolean(DISCOVERY_EN.authSmsProviderUnavailable) &&
      Boolean(DISCOVERY_SW.authSmsProviderUnavailable) &&
      !DISCOVERY_EN.authSmsProviderUnavailable.includes('Unsupported') &&
      !DISCOVERY_SW.authSmsProviderUnavailable.includes('Unsupported'),
    'authSmsProviderUnavailable is friendly and bilingual in EN/SW'
  );
  assert(
    formatTanzaniaLocalPhoneInput('700000001') === '700 000 001' &&
      formatTanzaniaLocalPhoneInput('0712345678') === '712 345 678' &&
      formatTanzaniaLocalPhoneInput('+255700000001') === '700 000 001',
    'formatTanzaniaLocalPhoneInput formats local Tanzanian numbers as XXX XXX XXX'
  );

  return { passed, failed };
}
