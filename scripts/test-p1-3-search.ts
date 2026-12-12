/**
 * Staging integration test for Prompt P1-3:
 * Search & Explore: synonyms, pg_trgm fuzzy matching, strict p_sort validation,
 * real NEAREST / CHEAPEST / FASTEST / TOP_RATED / FRESHEST ordering, closed restaurant last,
 * and matching restaurants returned alongside dishes.
 *
 * Refuses production (rrebkpeumvqffuwtqvje).
 */
import * as fs from 'fs';
import * as path from 'path';
import { createClient } from '@supabase/supabase-js';

const PROD_PROJECT_REF = 'rrebkpeumvqffuwtqvje';

function loadEnvStaging(): Record<string, string> {
  const envPath = path.resolve(process.cwd(), '.env.staging');
  const out: Record<string, string> = {};
  if (!fs.existsSync(envPath)) return out;
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    out[line.slice(0, eq).trim()] = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
  }
  return out;
}

const envFile = loadEnvStaging();
const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || envFile.EXPO_PUBLIC_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || envFile.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || envFile.SUPABASE_SERVICE_ROLE_KEY || '';

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.error('Missing staging Supabase URL or anon key.');
  process.exit(1);
}
if (SUPABASE_URL.includes(PROD_PROJECT_REF)) {
  console.error(`REFUSED: Production project ref (${PROD_PROJECT_REF}) detected.`);
  process.exit(1);
}

const anonClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const adminClient = SERVICE_ROLE_KEY
  ? createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

let passed = 0;
let failed = 0;

function assert(cond: boolean, message: string) {
  if (cond) {
    passed++;
    console.log(`  PASS: ${message}`);
  } else {
    failed++;
    console.error(`  FAIL: ${message}`);
  }
}

const SINZA_LAT = -6.7824;
const SINZA_LNG = 39.2248;

async function run() {
  console.log(`\n=== Prompt P1-3 Search & Explore Staging Verification (${SUPABASE_URL}) ===\n`);

  // 1. food_synonyms is readable by anon and read-only
  const { data: synRows, error: synErr } = await anonClient.from('food_synonyms').select('term, canonical, language').limit(20);
  assert(!synErr && Array.isArray(synRows) && synRows.length >= 10, `food_synonyms readable by anon (${synRows?.length ?? 0} sampled)`);

  const { error: synInsertErr } = await anonClient.from('food_synonyms').insert({ term: 'hack_test', canonical: 'hack', language: 'en' });
  assert(Boolean(synInsertErr), `anon cannot write to food_synonyms (${synInsertErr?.message || 'denied'})`);

  // 2. "kuku" returns chicken dishes AND matching restaurants + synonym metadata
  console.log('\n--- Synonym & Fuzzy Search ---');
  const { data: kukuRows, error: kukuErr } = await anonClient.rpc('search_food_discovery', {
    p_query: 'kuku',
    p_lat: SINZA_LAT,
    p_lng: SINZA_LNG,
    p_service: 'DELIVERY',
    p_sort: 'RECOMMENDED',
    p_entity: 'ALL',
    p_limit: 30,
  });
  assert(!kukuErr && Array.isArray(kukuRows), `search("kuku") succeeds (${kukuErr?.message || 'ok'})`);
  const kukuDishes = (kukuRows || []).filter((r: any) => r.result_type === 'DISH');
  const kukuRestaurants = (kukuRows || []).filter((r: any) => r.result_type === 'RESTAURANT');
  const hasChickenDish = kukuDishes.some((d: any) => /chicken/i.test(d.dish_name || ''));
  assert(kukuDishes.length > 0 && hasChickenDish, `"kuku" returns chicken dishes (${kukuDishes.map((d: any) => d.dish_name).slice(0, 4).join(', ')})`);
  assert(kukuRestaurants.length > 0, `"kuku" also returns matching restaurants (${kukuRestaurants.length})`);
  const kukuSynonymRow = kukuDishes.find((d: any) => d.matched_via === 'SYNONYM' && d.matched_term === 'chicken');
  assert(Boolean(kukuSynonymRow), `"kuku" sets matched_via='SYNONYM' and matched_term='chicken' for chicken dishes`);

  // 3. "biriani" returns Biryani
  const { data: birianiRows, error: birianiErr } = await anonClient.rpc('search_food_discovery', {
    p_query: 'biriani',
    p_lat: SINZA_LAT,
    p_lng: SINZA_LNG,
    p_service: 'DELIVERY',
    p_sort: 'RECOMMENDED',
    p_entity: 'ALL',
    p_limit: 20,
  });
  assert(!birianiErr && Array.isArray(birianiRows), `search("biriani") succeeds`);
  const birianiDishes = (birianiRows || []).filter((r: any) => r.result_type === 'DISH');
  assert(
    birianiDishes.some((d: any) => /biryani/i.test(d.dish_name || '')),
    `"biriani" finds Biryani dishes (${birianiDishes.map((d: any) => d.dish_name).join(', ')})`
  );

  // 4. "chips" returns Chipsi & "chips mayai" finds Chipsi Mayai
  const { data: chipsRows, error: chipsErr } = await anonClient.rpc('search_food_discovery', {
    p_query: 'chips',
    p_lat: SINZA_LAT,
    p_lng: SINZA_LNG,
    p_service: 'DELIVERY',
    p_sort: 'RECOMMENDED',
    p_entity: 'ALL',
    p_limit: 20,
  });
  assert(!chipsErr && Array.isArray(chipsRows), `search("chips") succeeds`);
  const chipsDishes = (chipsRows || []).filter((r: any) => r.result_type === 'DISH');
  assert(
    chipsDishes.some((d: any) => /chipsi/i.test(d.dish_name || '') || /chipsi/i.test(d.dish_name_sw || '')),
    `"chips" returns Chipsi dishes (${chipsDishes.map((d: any) => d.dish_name).slice(0, 4).join(', ')})`
  );

  const { data: chipsMayaiRows } = await anonClient.rpc('search_food_discovery', {
    p_query: 'chips mayai',
    p_lat: SINZA_LAT,
    p_lng: SINZA_LNG,
    p_service: 'DELIVERY',
    p_sort: 'RECOMMENDED',
    p_entity: 'DISHES',
    p_limit: 10,
  });
  assert(
    Array.isArray(chipsMayaiRows) && chipsMayaiRows.some((d: any) => /chipsi mayai/i.test(d.dish_name || '')),
    `"chips mayai" finds "Classic Chipsi Mayai" via synonym/trigram (${(chipsMayaiRows || []).map((d: any) => d.dish_name).slice(0, 3).join(', ')})`
  );

  // 5. Real sorts: NEAREST, CHEAPEST, FASTEST, TOP_RATED, FRESHEST
  console.log('\n--- Server Sort Verification ---');
  const { data: nearestRows } = await anonClient.rpc('search_food_discovery', {
    p_query: null,
    p_lat: SINZA_LAT,
    p_lng: SINZA_LNG,
    p_service: 'DELIVERY',
    p_sort: 'NEAREST',
    p_entity: 'DISHES',
    p_limit: 30,
  });
  const nearestPrimaryOpen = (nearestRows || []).filter((r: any) => r.result_group === 'PRIMARY' && r.is_open_now);
  let nearestOk = nearestPrimaryOpen.length >= 2;
  for (let i = 1; i < nearestPrimaryOpen.length; i++) {
    if (nearestPrimaryOpen[i].distance_m < nearestPrimaryOpen[i - 1].distance_m) {
      nearestOk = false;
      break;
    }
  }
  assert(nearestOk, `NEAREST orders primary open dishes by distance_m ASC (${nearestPrimaryOpen.slice(0, 4).map((r: any) => `${r.restaurant_name}:${r.distance_m}m`).join(', ')})`);

  const { data: cheapestRows } = await anonClient.rpc('search_food_discovery', {
    p_query: null,
    p_lat: SINZA_LAT,
    p_lng: SINZA_LNG,
    p_service: 'DELIVERY',
    p_sort: 'CHEAPEST',
    p_entity: 'DISHES',
    p_limit: 30,
  });
  const cheapestPrimaryOpen = (cheapestRows || []).filter((r: any) => r.result_group === 'PRIMARY' && r.is_open_now);
  let cheapestOk = cheapestPrimaryOpen.length >= 2;
  for (let i = 1; i < cheapestPrimaryOpen.length; i++) {
    if (cheapestPrimaryOpen[i].price_tzs < cheapestPrimaryOpen[i - 1].price_tzs) {
      cheapestOk = false;
      break;
    }
  }
  assert(cheapestOk, `CHEAPEST orders primary open dishes by price_tzs ASC (${cheapestPrimaryOpen.slice(0, 4).map((r: any) => `TZS ${r.price_tzs}`).join(', ')})`);

  const { data: fastestRows } = await anonClient.rpc('search_food_discovery', {
    p_query: null,
    p_lat: SINZA_LAT,
    p_lng: SINZA_LNG,
    p_service: 'DELIVERY',
    p_sort: 'FASTEST',
    p_entity: 'DISHES',
    p_limit: 30,
  });
  const fastestPrimaryOpen = (fastestRows || []).filter((r: any) => r.result_group === 'PRIMARY' && r.is_open_now);
  let fastestOk = fastestPrimaryOpen.length >= 2;
  for (let i = 1; i < fastestPrimaryOpen.length; i++) {
    if (fastestPrimaryOpen[i].eta_min < fastestPrimaryOpen[i - 1].eta_min) {
      fastestOk = false;
      break;
    }
  }
  assert(fastestOk, `FASTEST orders primary open dishes by eta_min ASC (${fastestPrimaryOpen.slice(0, 4).map((r: any) => `${r.eta_min}m`).join(', ')})`);

  const { data: topRatedRows, error: topErr } = await anonClient.rpc('search_food_discovery', {
    p_query: null,
    p_lat: SINZA_LAT,
    p_lng: SINZA_LNG,
    p_service: 'DELIVERY',
    p_sort: 'TOP_RATED',
    p_entity: 'DISHES',
    p_limit: 20,
  });
  assert(!topErr && Array.isArray(topRatedRows) && topRatedRows.length > 0, `TOP_RATED succeeds (${topRatedRows?.length ?? 0} rows)`);

  const { data: freshestRows, error: freshErr } = await anonClient.rpc('search_food_discovery', {
    p_query: null,
    p_lat: SINZA_LAT,
    p_lng: SINZA_LNG,
    p_service: 'DELIVERY',
    p_sort: 'FRESHEST',
    p_entity: 'DISHES',
    p_limit: 20,
  });
  assert(!freshErr && Array.isArray(freshestRows) && freshestRows.length > 0, `FRESHEST succeeds (${freshestRows?.length ?? 0} rows)`);

  // 6. Unknown p_sort raises an explicit error (not silently ignored!)
  console.log('\n--- Invalid Sort Guard ---');
  const { error: badSortErr } = await anonClient.rpc('search_food_discovery', {
    p_query: 'kuku',
    p_lat: SINZA_LAT,
    p_lng: SINZA_LNG,
    p_sort: 'NOT_A_REAL_SORT',
    p_entity: 'DISHES',
  });
  assert(
    Boolean(badSortErr) && /Invalid p_sort/i.test(badSortErr?.message || ''),
    `Unknown p_sort raises error instead of silently ignoring ("${badSortErr?.message}")`
  );

  // 7. Popular searches near you RPC
  const { data: popTerms, error: popErr } = await anonClient.rpc('get_popular_search_terms', {
    p_lat: SINZA_LAT,
    p_lng: SINZA_LNG,
    p_limit: 8,
  });
  assert(!popErr && Array.isArray(popTerms) && popTerms.length > 0, `get_popular_search_terms returns ${popTerms?.length ?? 0} terms`);

  // 8. Closed restaurant is ALWAYS last (temporarily close Mama Amina Lishe at Sinza, query from Sinza, then restore!)
  console.log('\n--- Closed Restaurant Last Verification ---');
  if (adminClient) {
    const { data: sinzaBranch } = await adminClient
      .from('restaurant_branches')
      .select('id, operational_mode, restaurants!inner(name)')
      .ilike('restaurants.name', 'Mama Amina Lishe%')
      .limit(1)
      .maybeSingle();

    if (sinzaBranch?.id) {
      const originalMode = sinzaBranch.operational_mode;
      try {
        await adminClient
          .from('restaurant_branches')
          .update({ operational_mode: 'CLOSED' })
          .eq('id', sinzaBranch.id);

        const { data: closedCheck } = await anonClient.rpc('search_food_discovery', {
          p_query: null,
          p_lat: SINZA_LAT,
          p_lng: SINZA_LNG,
          p_service: 'DELIVERY',
          p_sort: 'NEAREST',
          p_open_now: null,
          p_entity: 'RESTAURANTS',
          p_limit: 20,
        });

        const primaryRests = (closedCheck || []).filter((r: any) => r.result_group === 'PRIMARY');
        const closedIdx = primaryRests.findIndex((r: any) => r.branch_id === sinzaBranch.id);
        const lastOpenIdx = primaryRests.reduce((acc: number, r: any, idx: number) => (r.is_open_now ? idx : acc), -1);

        assert(
          closedIdx >= 0 && closedIdx > lastOpenIdx && primaryRests[closedIdx].is_open_now === false,
          `Closed branch (Mama Amina Lishe at 0 m from Sinza) is placed LAST after all open primary branches (idx=${closedIdx}, lastOpenIdx=${lastOpenIdx})`
        );
      } finally {
        await adminClient
          .from('restaurant_branches')
          .update({ operational_mode: originalMode || 'OPEN' })
          .eq('id', sinzaBranch.id);
      }
    } else {
      assert(false, 'Could not locate Mama Amina Lishe branch on staging');
    }
  } else {
    console.log('  SKIP: SUPABASE_SERVICE_ROLE_KEY not set in env/.env.staging for closed-branch toggle check');
  }

  console.log(`\n=== Summary: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('Unhandled error in test-p1-3-search:', err);
  process.exit(1);
});
