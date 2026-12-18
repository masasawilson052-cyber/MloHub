import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createTestHarness, SuiteResult } from './harness';
import {
  getLoadedDictionary,
  loadAreaDictionary,
} from '../i18n/loader';
import { ALL_TRANSLATIONS } from '../i18n/allAreas';
import { FontFamilies } from '../theme/fonts';

export async function runP84PerfAndI18nTests(): Promise<SuiteResult> {
  const h = createTestHarness('P8-4 Perf, Shell Diet & Area Dictionary Loader');

  await h.testAsync('1. Area dictionary loader matches full EN/SW keys with 0 missing keys', async () => {
    await Promise.all([
      loadAreaDictionary('customer', 'en'),
      loadAreaDictionary('customer', 'sw'),
      loadAreaDictionary('portal', 'en'),
      loadAreaDictionary('portal', 'sw'),
      loadAreaDictionary('admin', 'en'),
      loadAreaDictionary('admin', 'sw'),
      loadAreaDictionary('signup', 'en'),
      loadAreaDictionary('signup', 'sw'),
    ]);

    const enLoaded = getLoadedDictionary('en');
    const swLoaded = getLoadedDictionary('sw');
    for (const k of Object.keys(ALL_TRANSLATIONS.en)) {
      assert.equal(k in enLoaded, true, `EN loader missing key ${k}`);
    }
    for (const k of Object.keys(ALL_TRANSLATIONS.sw)) {
      assert.equal(k in swLoaded, true, `SW loader missing key ${k}`);
    }
  });

  h.test('2. Fonts: 3 weights (400, 600, 700) and medium maps to 600SemiBold', () => {
    const loadFontsSrc = fs.readFileSync(path.join(process.cwd(), 'lib/loadFonts.ts'), 'utf8');
    assert.equal(loadFontsSrc.includes('500Medium'), false, '500Medium must not be loaded');
    assert.equal(FontFamilies.medium.includes('600SemiBold'), true, 'medium must map to 600SemiBold');
  });

  h.test('3. Root _layout.tsx excludes DbProvider, AdminPreviewProvider, and CartProvider', () => {
    const layoutSrc = fs.readFileSync(path.join(process.cwd(), 'app/_layout.tsx'), 'utf8');
    assert.equal(layoutSrc.includes('AdminPreviewProvider'), false, 'AdminPreviewProvider must not be in root _layout');
    assert.equal(layoutSrc.includes('DbProvider'), false, 'DbProvider must not be in root _layout');
    assert.equal(layoutSrc.includes('CartProvider'), false, 'CartProvider must not be in root _layout');
  });

  h.test('4. Service worker cache name uses build id and deletes old caches on activate', () => {
    const swSrc = fs.readFileSync(path.join(process.cwd(), 'public/sw.js'), 'utf8');
    assert.equal(swSrc.includes('__MLOHUB_BUILD_ID__'), true);
    assert.equal(swSrc.includes('caches.delete'), true);
  });

  await h.testAsync('5. Lazy client: storage getPublicUrl stays synchronous and returns a real URL', async () => {
    const { supabase } = await import('../lib/supabase');
    const { data } = supabase.storage.from('restaurant-media').getPublicUrl('/rest_1/logo.png');
    assert.equal(typeof data.publicUrl, 'string');
    assert.match(data.publicUrl, /\/storage\/v1\/object\/public\/restaurant-media\/rest_1\/logo\.png$/);
  });

  return h.summary();
}
