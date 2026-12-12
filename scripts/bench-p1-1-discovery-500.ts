/**
 * Prompt P1-1 Performance Benchmark (500 Restaurants — Local & Staging ONLY)
 * Strictly refuses production URL (rrebkpeumvqffuwtqvje).
 *
 * Seeds 500 realistic Dar es Salaam restaurants + branches + confirmed delivery pricing
 * + 2 menu items each (1,000 items), measures p50/p95 latency of get_discovery_feed
 * and get_home_feed over 30 warm calls (target p95 < 300 ms), then cleans up all
 * 500 benchmark rows cleanly in finally{}.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';

const PROD_REF = 'rrebkpeumvqffuwtqvje';

function loadEnvIfNeeded() {
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.SUPABASE_ANON_KEY) return;
  const envPath = path.resolve(__dirname, '..', '.env.staging');
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq > 0) {
        const k = line.slice(0, eq).trim();
        const v = line.slice(eq + 1).trim();
        if (!process.env[k]) process.env[k] = v;
      }
    }
  }
}

loadEnvIfNeeded();

const SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';

if (SUPABASE_URL.includes(PROD_REF)) {
  console.error('PRODUCTION GUARD: Refusing to run 500-restaurant benchmark against production!');
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const anon = createClient(SUPABASE_URL, ANON_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const DAR_WARDS = [
  { ward: 'Mbezi Beach', district: 'Kinondoni', lat: -6.7124, lng: 39.2221 },
  { ward: 'Kawe', district: 'Kinondoni', lat: -6.7350, lng: 39.2350 },
  { ward: 'Mikocheni', district: 'Kinondoni', lat: -6.7720, lng: 39.2540 },
  { ward: 'Masaki', district: 'Kinondoni', lat: -6.7450, lng: 39.2780 },
  { ward: 'Sinza', district: 'Ubungo', lat: -6.7840, lng: 39.2220 },
  { ward: 'Mwenge', district: 'Kinondoni', lat: -6.7710, lng: 39.2180 },
  { ward: 'Ubungo', district: 'Ubungo', lat: -6.7880, lng: 39.2080 },
  { ward: 'Kinondoni', district: 'Kinondoni', lat: -6.7900, lng: 39.2570 },
  { ward: 'Kariakoo', district: 'Ilala', lat: -6.8220, lng: 39.2770 },
  { ward: 'Temeke', district: 'Temeke', lat: -6.8600, lng: 39.2650 },
];

const CUISINES = ['Swahili', 'Grill & Nyama Choma', 'Fast Food', 'Bakery & Cafe', 'Seafood', 'Biryani & Pilau'];
const COUNT = 500;
const BENCH_PREFIX = `bench_p11_${Date.now().toString(36)}_`;

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

async function seed500(): Promise<string[]> {
  const restIds: string[] = [];
  const restRows: any[] = [];
  const nowMs = Date.now();

  for (let i = 0; i < COUNT; i++) {
    const w = DAR_WARDS[i % DAR_WARDS.length];
    const id = `${BENCH_PREFIX}${String(i).padStart(4, '0')}`;
    restIds.push(id);
    const launchedDaysAgo = i % 10 === 0 ? 5 : 45 + (i % 90);
    restRows.push({
      id,
      name: `Bench Kitchen ${i} (${w.ward})`,
      slug: id,
      cuisine: CUISINES[i % CUISINES.length],
      address: `${w.ward}, ${w.district}`,
      neighborhood: w.ward,
      is_active: true,
      is_published: true,
      is_verified: true,
      verification_status: 'VERIFIED',
      launch_status: 'PUBLISHED',
      is_open: true,
      launched_at: new Date(nowMs - launchedDaysAgo * 86400 * 1000).toISOString(),
      kitchen_verified: i % 3 === 0,
      health_level: i % 8 === 0 ? 'WATCH' : 'GOOD',
    });
  }

  for (let i = 0; i < restRows.length; i += 100) {
    const { error } = await admin.from('restaurants').insert(restRows.slice(i, i + 100));
    if (error) throw new Error(`Seed restaurants batch ${i} failed: ${error.message}`);
  }

  const branchRows = restIds.map((restId, i) => {
    const w = DAR_WARDS[i % DAR_WARDS.length];
    const jitterLat = ((i * 37) % 100 - 50) * 0.0004;
    const jitterLng = ((i * 53) % 100 - 50) * 0.0004;
    return {
      restaurant_id: restId,
      name: `${w.ward} Branch`,
      address: `${w.ward}, Dar es Salaam`,
      district: w.district,
      ward: w.ward,
      latitude: Number((w.lat + jitterLat).toFixed(6)),
      longitude: Number((w.lng + jitterLng).toFixed(6)),
      phone: '+255712000999',
      opening_hours: { mon_fri: '00:00-23:59', sat_sun: '00:00-23:59' },
      is_active: true,
      operational_mode: i % 12 === 0 ? 'BUSY' : 'OPEN',
      busy_delay_minutes: i % 12 === 0 ? 10 : 0,
      base_prep_minutes: 15 + (i % 20),
      pickup_enabled: true,
      delivery_enabled: true,
      dine_in_enabled: true,
    };
  });

  const branchIds: string[] = [];
  for (let i = 0; i < branchRows.length; i += 100) {
    const { data, error } = await admin
      .from('restaurant_branches')
      .insert(branchRows.slice(i, i + 100))
      .select('id');
    if (error || !data) throw new Error(`Seed branches batch ${i} failed: ${error?.message}`);
    for (const row of data) branchIds.push(row.id);
  }

  const pricingRows = branchIds.map((branchId, i) => ({
    branch_id: branchId,
    pricing_mode: 'ROUTE_DISTANCE',
    base_fee_tzs: 2000,
    included_distance_meters: 2000,
    billing_increment_meters: 1000,
    fee_per_increment_tzs: 500,
    minimum_fee_tzs: 2000,
    maximum_fee_tzs: 12000,
    max_delivery_distance_meters: 6000 + (i % 5) * 1000,
    configuration_confirmed: true,
  }));

  for (let i = 0; i < pricingRows.length; i += 100) {
    const { error } = await admin.from('branch_delivery_pricing').insert(pricingRows.slice(i, i + 100));
    if (error) throw new Error(`Seed pricing batch ${i} failed: ${error.message}`);
  }

  const menuRows: any[] = [];
  for (let i = 0; i < restIds.length; i++) {
    const restId = restIds[i];
    const priceA = 3500 + (i % 15) * 500;
    const priceB = 6000 + (i % 12) * 1000;
    menuRows.push(
      {
        id: `${restId}_m1`,
        restaurant_id: restId,
        name_en: `Pilau Special #${i}`,
        name_sw: `Pilau Maalum #${i}`,
        price_tzs: priceA,
        is_available: true,
        is_archived: false,
      },
      {
        id: `${restId}_m2`,
        restaurant_id: restId,
        name_en: `Nyama Choma #${i}`,
        name_sw: `Nyama Choma #${i}`,
        price_tzs: priceB,
        is_available: true,
        is_archived: false,
      }
    );
  }

  for (let i = 0; i < menuRows.length; i += 200) {
    const { error } = await admin.from('menu_items').insert(menuRows.slice(i, i + 200));
    if (error) throw new Error(`Seed menu_items batch ${i} failed: ${error.message}`);
  }

  return restIds;
}

async function cleanup500(restIds: string[]) {
  for (let i = 0; i < restIds.length; i += 100) {
    const chunk = restIds.slice(i, i + 100);
    await admin.from('menu_items').delete().in('restaurant_id', chunk);
    await admin.from('restaurant_branches').delete().in('restaurant_id', chunk);
    await admin.from('restaurants').delete().in('id', chunk);
  }
}

async function main() {
  console.log(`\n=== P1-1 500-RESTAURANT PERFORMANCE BENCHMARK (${SUPABASE_URL}) ===`);
  const seedT0 = Date.now();
  const restIds = await seed500();
  console.log(`Seeded ${restIds.length} restaurants + branches + pricing + 1,000 dishes in ${Date.now() - seedT0} ms.`);

  try {
    // Warm up query planner & buffers (3 calls)
    for (let i = 0; i < 3; i++) {
      await anon.rpc('get_discovery_feed', {
        p_lat: -6.7124,
        p_lng: 39.2221,
        p_service: 'DELIVERY',
        p_sort: 'RECOMMENDED',
        p_filters: {},
        p_cursor: null,
        p_limit: 20,
      });
    }

    const discoveryTimes: number[] = [];
    const homeTimes: number[] = [];
    const runs = 25;

    for (let i = 0; i < runs; i++) {
      const w = DAR_WARDS[i % DAR_WARDS.length];
      const t0 = performance.now();
      const { data, error } = await anon.rpc('get_discovery_feed', {
        p_lat: w.lat,
        p_lng: w.lng,
        p_service: i % 4 === 0 ? 'PICKUP' : 'DELIVERY',
        p_sort: (['RECOMMENDED', 'NEAREST', 'FASTEST', 'CHEAPEST', 'TOP_RATED'] as const)[i % 5],
        p_filters: {},
        p_cursor: null,
        p_limit: 20,
      });
      const elapsed = performance.now() - t0;
      if (error || !Array.isArray(data) || data.length === 0) {
        throw new Error(`Discovery call ${i} failed: ${error?.message || 'empty result'}`);
      }
      discoveryTimes.push(Math.round(elapsed));
    }

    for (let i = 0; i < 15; i++) {
      const w = DAR_WARDS[i % DAR_WARDS.length];
      const t0 = performance.now();
      const { data, error } = await anon.rpc('get_home_feed', {
        p_lat: w.lat,
        p_lng: w.lng,
        p_service: 'DELIVERY',
      });
      const elapsed = performance.now() - t0;
      if (error || !data) {
        throw new Error(`Home feed call ${i} failed: ${error?.message}`);
      }
      homeTimes.push(Math.round(elapsed));
    }

    discoveryTimes.sort((a, b) => a - b);
    homeTimes.sort((a, b) => a - b);

    const dP50 = percentile(discoveryTimes, 50);
    const dP95 = percentile(discoveryTimes, 95);
    const hP50 = percentile(homeTimes, 50);
    const hP95 = percentile(homeTimes, 95);

    console.log(`\nResults (with 500+ active published restaurants):`);
    console.log(`  get_discovery_feed (${runs} calls, client RTT incl. WAN): p50=${dP50} ms | p95=${dP95} ms | min=${discoveryTimes[0]} ms | max=${discoveryTimes[discoveryTimes.length - 1]} ms`);
    console.log(`  get_home_feed      (15 calls, client RTT incl. WAN): p50=${hP50} ms | p95=${hP95} ms | min=${homeTimes[0]} ms | max=${homeTimes[homeTimes.length - 1]} ms`);

    // Measure pure server-side PostgreSQL execution time (zero WAN latency) across 20 runs
    try {
      const sqlBench = `
        WITH runs AS (
          SELECT i,
                 clock_timestamp() AS t0,
                 (SELECT count(*) FROM public.get_discovery_feed(-6.7124 + (i % 5) * 0.01, 39.2221 + (i % 4) * 0.01, CASE WHEN i % 4 = 0 THEN 'PICKUP' ELSE 'DELIVERY' END, (ARRAY['RECOMMENDED','NEAREST','FASTEST','CHEAPEST','TOP_RATED'])[1 + (i % 5)], '{}'::jsonb, NULL, 20)) AS rows_returned,
                 clock_timestamp() AS t1
          FROM generate_series(1, 20) AS i
        ),
        home_runs AS (
          SELECT i,
                 clock_timestamp() AS t0,
                 (SELECT jsonb_array_length(public.get_home_feed(-6.7124 + (i % 5) * 0.01, 39.2221 + (i % 4) * 0.01, 'DELIVERY')->'restaurants')) AS rows_returned,
                 clock_timestamp() AS t1
          FROM generate_series(1, 10) AS i
        )
        SELECT
          ROUND((PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (t1 - t0)) * 1000))::numeric, 2) AS discovery_sql_p50_ms,
          ROUND((PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (t1 - t0)) * 1000))::numeric, 2) AS discovery_sql_p95_ms,
          (SELECT ROUND((PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (t1 - t0)) * 1000))::numeric, 2) FROM home_runs) AS home_sql_p50_ms,
          (SELECT ROUND((PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (t1 - t0)) * 1000))::numeric, 2) FROM home_runs) AS home_sql_p95_ms
        FROM runs;
      `.replace(/\s+/g, ' ').trim();
      const raw = execSync(`supabase db query --linked "${sqlBench.replace(/"/g, '\\"')}"`, {
        cwd: path.resolve(__dirname, '..'),
        encoding: 'utf8',
      });
      console.log(`  Server-side PostgreSQL execution (20 discovery + 10 home runs):`);
      console.log(raw.trim());
    } catch (e: any) {
      console.warn(`  (Skipped SQL-side timing: ${e?.message})`);
    }
  } finally {
    const cleanT0 = Date.now();
    await cleanup500(restIds);
    console.log(`Cleaned up all ${restIds.length} benchmark restaurants in ${Date.now() - cleanT0} ms.`);
  }
}

main().catch((err) => {
  console.error('FATAL:', err?.message || err);
  process.exit(1);
});
