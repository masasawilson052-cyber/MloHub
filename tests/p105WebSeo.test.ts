import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildRestaurantHeadMeta, buildWhatsAppShareUrl } from '../utils/restaurantSeo';
import { getStaticHomeShellSeed } from '../config/staticHomeShell';
// @ts-expect-error ESM script without .d.ts
import { buildRobotsTxt, buildSitemapXml, filterActiveRestaurants } from '../scripts/build-sitemap.mjs';

export async function runP105WebSeoTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  async function check(name: string, fn: () => Promise<void> | void) {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] P10-5: ${name}`);
    } catch (err) {
      failed++;
      console.error(`  [FAIL] P10-5: ${name}:`, err);
    }
  }

  await check('sitemap includes only active published non-archived restaurants; staging robots.txt disallows all', () => {
    const rows = [
      { id: 'r1', is_active: true, is_published: true, archived_at: null },
      { id: 'r2', is_active: false, is_published: true, archived_at: null },
      { id: 'r3', is_active: true, is_published: false, archived_at: null },
      { id: 'r4', is_active: true, is_published: true, archived_at: '2026-12-01T00:00:00Z' },
    ];
    const active = filterActiveRestaurants(rows);
    assert.equal(active.length, 1);
    assert.equal(active[0].id, 'r1');

    const xml = buildSitemapXml(rows, 'https://mlohub.co.tz');
    assert(xml.includes('https://mlohub.co.tz/restaurant/r1'));
    assert(!xml.includes('/restaurant/r2'));
    assert(!xml.includes('/restaurant/r3'));
    assert(!xml.includes('/restaurant/r4'));

    const stagingRobots = buildRobotsTxt({ isStaging: true });
    assert.match(stagingRobots, /Disallow: \//);
    const prodRobots = buildRobotsTxt({ isStaging: false, baseUrl: 'https://mlohub.co.tz' });
    assert.match(prodRobots, /Sitemap: https:\/\/mlohub\.co\.tz\/sitemap\.xml/);
  });

  await check('restaurant SEO metadata includes title, og:image, hreflang, and schema.org Restaurant JSON-LD', () => {
    const enMeta = buildRestaurantHeadMeta({
      restaurant: {
        id: 'rest-1',
        name: 'Mama Lishe Masaki',
        cuisine: 'Swahili',
        area: 'Masaki',
        address: 'Haile Selassie Rd',
        coverImage: 'https://cdn.example.com/cover.webp',
      },
      lang: 'en',
      baseUrl: 'https://mlohub.co.tz',
    });
    assert.match(enMeta.title, /Mama Lishe Masaki/);
    assert.equal(enMeta.ogImage, 'https://cdn.example.com/cover.webp');
    assert.equal(enMeta.canonicalUrl, 'https://mlohub.co.tz/restaurant/rest-1');
    assert.match(enMeta.alternateEnUrl, /lang=en/);
    assert.match(enMeta.alternateSwUrl, /lang=sw/);
    assert.equal(enMeta.jsonLd['@type'], 'Restaurant');
    assert.equal(enMeta.jsonLd.address.addressLocality, 'Masaki');
    assert.equal(enMeta.jsonLd.servesCuisine, 'Swahili');

    const swMeta = buildRestaurantHeadMeta({
      restaurant: { id: 'rest-1', name: 'Mama Lishe Masaki' },
      lang: 'sw',
      baseUrl: 'https://mlohub.co.tz',
    });
    assert.match(swMeta.title, /Agiza Chakula/);
  });

  await check('WhatsApp share URL, static home shell seed, and lighthouserc budgets meet P10-5 targets', () => {
    const waUrl = buildWhatsAppShareUrl('Mama Lishe — https://mlohub.co.tz/restaurant/1');
    assert(waUrl.startsWith('https://wa.me/?text='));

    const seed = getStaticHomeShellSeed('DELIVERY');
    assert(seed.restaurants.length >= 1);
    assert.match(String(seed.restaurants[0].coverImageUrl), /webp/i);

    const lh = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../lighthouserc.json'), 'utf8'));
    const matrix = lh.ci.assert.assertMatrix;
    for (const pattern of ['4173/$', '4173/restaurant/1$']) {
      const entry = matrix.find((m: { matchingUrlPattern: string }) => m.matchingUrlPattern.includes(pattern));
      assert(entry, `Missing lighthouserc entry for ${pattern}`);
      assert.equal(entry.assertions['largest-contentful-paint'][1].maxNumericValue, 2500);
      assert.equal(entry.assertions['total-blocking-time'][1].maxNumericValue, 300);
      assert.equal(entry.assertions['cumulative-layout-shift'][1].maxNumericValue, 0.1);
    }
  });

  return { passed, failed };
}
