/**
 * Staging integration test for Prompt P1-2:
 * Rebuilt Customer Home on the new discovery feed across 3 Dar es Salaam areas:
 *   - Mbezi Beach (-6.7124, 39.2221)
 *   - Sinza       (-6.7824, 39.2248)
 *   - Kariakoo    (-6.8195, 39.2725)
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
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    out[key] = val;
  }
  return out;
}

const envFile = loadEnvStaging();
const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || envFile.EXPO_PUBLIC_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || envFile.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.error('Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_ANON_KEY (checked env + .env.staging).');
  process.exit(1);
}
if (SUPABASE_URL.includes(PROD_PROJECT_REF)) {
  console.error(`REFUSED: Production project ref (${PROD_PROJECT_REF}) detected. Never run P1-2 tests against production.`);
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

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

interface AreaSpec {
  name: string;
  lat: number;
  lng: number;
  expectedTopRestaurant: string;
}

const AREAS: AreaSpec[] = [
  { name: 'Mbezi Beach', lat: -6.7124, lng: 39.2221, expectedTopRestaurant: 'Mbezi Fast Bites' },
  { name: 'Sinza', lat: -6.7824, lng: 39.2248, expectedTopRestaurant: 'Mama Amina Lishe' },
  { name: 'Kariakoo', lat: -6.8195, lng: 39.2725, expectedTopRestaurant: 'Kariakoo Pilau House' },
];

async function run() {
  console.log(`\n=== Prompt P1-2 Customer Home Staging Verification (${SUPABASE_URL}) ===\n`);

  const topRestaurantsByArea: Record<string, string> = {};

  for (const area of AREAS) {
    console.log(`\n--- Area: ${area.name} (${area.lat}, ${area.lng}) ---`);
    const { data: deliv, error: delivErr } = await supabase.rpc('get_home_feed', {
      p_lat: area.lat,
      p_lng: area.lng,
      p_service: 'DELIVERY',
    });

    assert(!delivErr && Boolean(deliv), `${area.name} DELIVERY get_home_feed succeeds (${delivErr?.message || 'ok'})`);
    if (!deliv) continue;

    const primary: any[] = Array.isArray(deliv.restaurants) ? deliv.restaurants : [];
    const farther: any[] = Array.isArray(deliv.farther_away) ? deliv.farther_away : [];
    const newNear: any[] = Array.isArray(deliv.new_near_you) ? deliv.new_near_you : [];
    const dishes: any[] = Array.isArray(deliv.popular_dishes) ? deliv.popular_dishes : [];

    assert(primary.length > 0, `${area.name} has deliverable restaurants (${primary.length})`);
    const first = primary[0];
    topRestaurantsByArea[area.name] = first?.restaurant_name || '';
    console.log(`    #1 deliverable: ${first?.restaurant_name} (${first?.area_label}, ${Math.round(first?.distance_m ?? -1)} m, ETA ${first?.eta_min}-${first?.eta_max} min, fee TZS ${first?.delivery_fee_from_tzs})`);
    console.log(`    deliverable=${primary.length}, farther_away=${farther.length}, new_near_you=${newNear.length}, popular_dishes=${dishes.length}`);

    assert(
      first?.restaurant_name === area.expectedTopRestaurant,
      `${area.name} #1 nearest restaurant is "${area.expectedTopRestaurant}" (got "${first?.restaurant_name}")`
    );

    // Every deliverable card has real time window, fee, area, and distance
    for (const r of primary) {
      assert(
        typeof r.eta_min === 'number' && r.eta_min > 0 && typeof r.eta_max === 'number' && r.eta_max > r.eta_min,
        `${area.name} [${r.restaurant_name}] has real ETA window (${r.eta_min}-${r.eta_max})`
      );
      assert(
        r.can_deliver === true && typeof r.delivery_fee_from_tzs === 'number' && r.delivery_fee_from_tzs >= 0,
        `${area.name} [${r.restaurant_name}] has real delivery fee (TZS ${r.delivery_fee_from_tzs})`
      );
      assert(
        Boolean(r.area_label && String(r.area_label).trim().length > 0),
        `${area.name} [${r.restaurant_name}] has non-empty area_label (${r.area_label})`
      );
    }

    // Farther away group is strictly non-deliverable and disjoint from primary
    const primaryIds = new Set(primary.map((r) => r.branch_id));
    const fartherIds = new Set(farther.map((r) => r.branch_id));
    const overlap = [...primaryIds].filter((id) => fartherIds.has(id));
    assert(overlap.length === 0, `${area.name} primary & farther_away have 0 overlapping branches`);
    assert(primaryIds.size === primary.length, `${area.name} primary restaurants have 0 duplicate branches`);
    assert(fartherIds.size === farther.length, `${area.name} farther_away restaurants have 0 duplicate branches`);
    assert(
      farther.every((r) => r.can_deliver === false && r.result_group === 'FARTHER_AWAY'),
      `${area.name} all farther_away items are non-deliverable FARTHER_AWAY (${farther.length})`
    );

    // New near you has unique restaurant_ids and only is_new = true
    const newRestIds = new Set(newNear.map((r) => r.restaurant_id));
    assert(newRestIds.size === newNear.length, `${area.name} new_near_you has 0 duplicate restaurants`);
    assert(newNear.every((r) => r.is_new === true), `${area.name} new_near_you contains only is_new=true`);

    // Popular dishes: unique menu_item_id, max 2 per restaurant, privacy-safe scarcity & trust fields
    const dishIds = new Set(dishes.map((d) => d.menu_item_id));
    assert(dishIds.size === dishes.length, `${area.name} popular_dishes has 0 duplicate dishes (${dishes.length})`);
    const perRestCount = new Map<string, number>();
    for (const d of dishes) {
      perRestCount.set(d.restaurant_id, (perRestCount.get(d.restaurant_id) || 0) + 1);
    }
    const maxPerRest = Math.max(0, ...perRestCount.values());
    assert(maxPerRest <= 2, `${area.name} popular_dishes has at most 2 per restaurant (max=${maxPerRest})`);

    for (const d of dishes) {
      assert(!('daily_limit' in d) && !('sold_today' in d), `${area.name} dish [${d.name_en}] leaks no daily_limit/sold_today`);
      assert(
        d.remaining_today === null || (typeof d.remaining_today === 'number' && d.remaining_today <= 3),
        `${area.name} dish [${d.name_en}] remaining_today is null or <= 3 (${d.remaining_today})`
      );
      assert(typeof d.is_price_verified === 'boolean', `${area.name} dish [${d.name_en}] includes is_price_verified (${d.is_price_verified})`);
    }

    // PICKUP mode has no farther_away bucket
    const { data: pickup, error: pickupErr } = await supabase.rpc('get_home_feed', {
      p_lat: area.lat,
      p_lng: area.lng,
      p_service: 'PICKUP',
    });
    assert(!pickupErr && Boolean(pickup), `${area.name} PICKUP get_home_feed succeeds`);
    const pickupFarther: any[] = Array.isArray(pickup?.farther_away) ? pickup.farther_away : [];
    assert(pickupFarther.length === 0, `${area.name} PICKUP mode has 0 farther_away items`);
  }

  // Distinct #1 restaurants across all 3 areas
  const distinctTops = new Set(Object.values(topRestaurantsByArea));
  assert(
    distinctTops.size === AREAS.length,
    `All 3 areas rank a DIFFERENT nearest restaurant #1 (${JSON.stringify(topRestaurantsByArea)})`
  );

  // Mbezi Beach specifically has farther_away (e.g. Kariakoo > 8 km away)
  const { data: mbeziDeliv } = await supabase.rpc('get_home_feed', {
    p_lat: -6.7124,
    p_lng: 39.2221,
    p_service: 'DELIVERY',
  });
  assert(
    Array.isArray(mbeziDeliv?.farther_away) && mbeziDeliv.farther_away.length > 0,
    `Mbezi Beach DELIVERY has Farther away — takeaway only group (${mbeziDeliv?.farther_away?.length ?? 0} restaurants)`
  );

  // Sticky bar sorts & filters on Home
  console.log('\n--- Sticky Bar Sorts & Filters (Sinza) ---');
  for (const sort of ['RECOMMENDED', 'NEAREST', 'FASTEST', 'CHEAPEST', 'TOP_RATED']) {
    const { data, error } = await supabase.rpc('get_discovery_feed', {
      p_lat: -6.7824,
      p_lng: 39.2248,
      p_service: 'DELIVERY',
      p_sort: sort,
      p_filters: { open_now: true },
      p_cursor: null,
      p_limit: 20,
    });
    assert(!error && Array.isArray(data), `Sticky sort ${sort} + open_now returns cleanly (${data?.length ?? 0} rows)`);
  }

  const { data: under10k, error: under10kErr } = await supabase.rpc('get_discovery_feed', {
    p_lat: -6.7824,
    p_lng: 39.2248,
    p_service: 'DELIVERY',
    p_sort: 'CHEAPEST',
    p_filters: { max_price_tzs: 10000, max_distance_m: 3000 },
    p_cursor: null,
    p_limit: 20,
  });
  assert(!under10kErr && Array.isArray(under10k), `Filter under TZS 10,000 + under 3 km succeeds (${under10k?.length ?? 0} rows)`);
  if (Array.isArray(under10k)) {
    assert(
      under10k.every((r: any) => (r.min_price_tzs == null || r.min_price_tzs <= 10000) && (r.distance_m == null || r.distance_m <= 3000)),
      'All filtered results satisfy max_price_tzs <= 10000 and distance_m <= 3000'
    );
  }

  console.log(`\n=== Summary: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('Unhandled error in test-p1-2-home:', err);
  process.exit(1);
});
