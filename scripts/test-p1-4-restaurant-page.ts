/**
 * Staging integration test for Prompt P1-4:
 * Single-RPC get_restaurant_page across 3 restaurants from Mbezi Beach, Sinza, and Kariakoo,
 * plus NOT_FOUND and NOT_AVAILABLE (no active branch) guards.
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

const TARGETS = [
  { name: 'Mbezi Fast Bites', expectedArea: 'Mbezi Beach', lat: -6.7124, lng: 39.2221 },
  { name: 'Mama Amina Lishe', expectedArea: 'Sinza', lat: -6.7824, lng: 39.2248 },
  { name: 'Kariakoo Pilau House', expectedArea: 'Kariakoo', lat: -6.8195, lng: 39.2725 },
];

async function run() {
  console.log(`\n=== Prompt P1-4 Restaurant Page Staging Verification (${SUPABASE_URL}) ===\n`);

  const resolvedIds: Record<string, { restaurantId: string; branchId: string }> = {};

  for (const target of TARGETS) {
    const { data: restRow } = await anonClient
      .from('restaurants')
      .select('id, name')
      .ilike('name', `${target.name}%`)
      .limit(1)
      .maybeSingle();

    assert(Boolean(restRow?.id), `Located staging restaurant "${target.name}" (${restRow?.id})`);
    if (!restRow?.id) continue;

    const t0 = Date.now();
    const { data: page, error } = await anonClient.rpc('get_restaurant_page', {
      p_restaurant_id: restRow.id,
      p_lat: target.lat,
      p_lng: target.lng,
      p_service: 'DELIVERY',
      p_branch_id: null,
    });
    const elapsedMs = Date.now() - t0;

    assert(!error && page?.status === 'OK', `${target.name}: get_restaurant_page returned OK in ${elapsedMs} ms`);
    if (!page || page.status !== 'OK') continue;

    resolvedIds[target.name] = { restaurantId: restRow.id, branchId: page.branch.id };

    assert(
      page.restaurant?.area_label === target.expectedArea,
      `${target.name}: area_label is "${target.expectedArea}" (got "${page.restaurant?.area_label}")`
    );
    assert(
      Boolean(page.branch?.id) && page.branch.id !== restRow.id,
      `${target.name}: valid UUID branch.id (${page.branch.id}) distinct from restaurant.id`
    );
    assert(
      page.service_facts?.can_deliver === true &&
        typeof page.service_facts?.delivery_fee_from_tzs === 'number' &&
        page.service_facts.delivery_fee_from_tzs > 0,
      `${target.name}: local customer deliverable with real fee TZS ${page.service_facts?.delivery_fee_from_tzs}`
    );
    assert(
      typeof page.service_facts?.eta_min === 'number' &&
        typeof page.service_facts?.eta_max === 'number' &&
        page.service_facts.eta_max > page.service_facts.eta_min,
      `${target.name}: real ETA window ${page.service_facts?.eta_min}-${page.service_facts?.eta_max} min`
    );
    assert(
      typeof page.hours?.open_now === 'boolean' && Array.isArray(page.hours?.week),
      `${target.name}: hours include open_now=${page.hours?.open_now} and week (${page.hours?.week?.length} days)`
    );

    const cats: any[] = Array.isArray(page.categories) ? page.categories : [];
    const allDishes = cats.flatMap((c) => (Array.isArray(c.dishes) ? c.dishes : []));
    assert(cats.length > 0 && allDishes.length > 0, `${target.name}: ${cats.length} categories, ${allDishes.length} dishes`);
    assert(
      allDishes.every((d) => typeof d.price_tzs === 'number' && d.price_tzs > 0 && !('daily_limit' in d) && !('sold_today' in d)),
      `${target.name}: every dish has server price_tzs > 0 and leaks no daily_limit/sold_today`
    );
    assert(
      allDishes.every((d) => d.remaining_today === null || (typeof d.remaining_today === 'number' && d.remaining_today <= 3)),
      `${target.name}: remaining_today is null or <= 3`
    );
    assert(
      allDishes.every((d) => typeof d.has_modifiers === 'boolean'),
      `${target.name}: every dish includes has_modifiers boolean`
    );

    const revCount = Number(page.reviews?.count ?? 0);
    assert(
      revCount < 3 ? page.reviews?.average === null : typeof page.reviews?.average === 'number',
      `${target.name}: reviews summary honest (count=${revCount}, avg=${page.reviews?.average})`
    );
    assert(
      Array.isArray(page.reviews?.recent) && page.reviews.recent.length <= 3,
      `${target.name}: at most 3 recent published reviews (${page.reviews?.recent?.length})`
    );
    assert(
      typeof page.reservations_enabled === 'boolean' && typeof page.custom_meals_enabled === 'boolean',
      `${target.name}: reservations_enabled=${page.reservations_enabled}, custom_meals_enabled=${page.custom_meals_enabled}`
    );
  }

  // Cross-distance test: Kariakoo Pilau House viewed from Mbezi Beach (> 12 km) -> Takeaway only
  const kariakoo = resolvedIds['Kariakoo Pilau House'];
  if (kariakoo) {
    const { data: farPage } = await anonClient.rpc('get_restaurant_page', {
      p_restaurant_id: kariakoo.restaurantId,
      p_lat: -6.7124,
      p_lng: 39.2221,
      p_service: 'DELIVERY',
    });
    assert(
      farPage?.status === 'OK' && farPage?.service_facts?.can_deliver === false && farPage?.service_facts?.distance_m > 10000,
      `Kariakoo viewed from Mbezi Beach shows takeaway-only (can_deliver=false, distance=${farPage?.service_facts?.distance_m}m)`
    );
  }

  // NOT_FOUND guard
  const { data: missingPage } = await anonClient.rpc('get_restaurant_page', {
    p_restaurant_id: 'nonexistent-restaurant-id-p1-4',
    p_lat: -6.7824,
    p_lng: 39.2248,
    p_service: 'DELIVERY',
  });
  assert(missingPage?.status === 'NOT_FOUND', `Unknown restaurant returns NOT_FOUND (${missingPage?.error_code})`);

  // NOT_AVAILABLE guard (no active branch -> never falls back to restaurant_id)
  if (adminClient && resolvedIds['Mbezi Fast Bites']) {
    const { restaurantId, branchId } = resolvedIds['Mbezi Fast Bites'];
    try {
      await adminClient.from('restaurant_branches').update({ is_active: false }).eq('id', branchId);
      const { data: noBranchPage } = await anonClient.rpc('get_restaurant_page', {
        p_restaurant_id: restaurantId,
        p_lat: -6.7124,
        p_lng: 39.2221,
        p_service: 'DELIVERY',
      });
      assert(
        noBranchPage?.status === 'NOT_AVAILABLE' && noBranchPage?.error_code === 'NO_ACTIVE_BRANCH',
        `Restaurant with no active branch returns NOT_AVAILABLE / NO_ACTIVE_BRANCH (got ${noBranchPage?.status}/${noBranchPage?.error_code})`
      );
    } finally {
      await adminClient.from('restaurant_branches').update({ is_active: true }).eq('id', branchId);
    }
  }

  console.log(`\n=== Summary: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('Unhandled error in test-p1-4-restaurant-page:', err);
  process.exit(1);
});
