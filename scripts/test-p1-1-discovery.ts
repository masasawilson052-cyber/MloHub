/**
 * Prompt P1-1 End-to-End Verification Script (Local & Staging ONLY)
 * Strictly refuses production URL (rrebkpeumvqffuwtqvje).
 *
 * Verifies:
 *  1. Fake defaults removed on restaurants & profiles (no 4.8 / 3000 / 25000 / 'Mikocheni' / 1.0 / 25 / true).
 *  2. Customer at Mbezi Beach gets nearest open deliverable restaurants first.
 *  3. Closed restaurant appears last in its group with real next_open_at.
 *  4. Restaurant 15 km away appears ONLY in FARTHER_AWAY for DELIVERY and normally in PRIMARY for PICKUP.
 *  5. NEAREST, FASTEST, CHEAPEST, and TOP_RATED order correctly (server-side).
 *  6. New restaurant (< 3 reviews) returns rating=NULL and is_new=true.
 *  7. No restaurant shows Mikocheni unless its branch is actually in Mikocheni.
 *  8. get_home_feed popular_dishes has <= 2 dishes per restaurant, zero duplicates, only open/serviceable/in-stock.
 *  9. anon client can call get_discovery_feed & get_home_feed with zero PII exposed.
 */
import { createClient } from '@supabase/supabase-js';

const PROD_REF = 'rrebkpeumvqffuwtqvje';
const SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';

if (SUPABASE_URL.includes(PROD_REF)) {
  console.error('PRODUCTION GUARD: Refusing to run P1-1 discovery test against production!');
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const anon = createClient(SUPABASE_URL, ANON_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const MBEZI_LAT = -6.7124;
const MBEZI_LNG = 39.2221;
const RUN_TAG = `p11_${Date.now().toString(36)}`;

let passed = 0;
let failed = 0;

function assert(cond: boolean, label: string, detail?: string) {
  if (cond) {
    console.log(`  ✓ ${label}`);
    passed++;
  } else {
    console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`);
    failed++;
  }
}

async function seedTestFixture() {
  // Create a synthetic reviewer user for PUBLISHED reviews
  const reviewerEmail = `p11.reviewer.${RUN_TAG}@mlohub.test`;
  const { data: createdUser, error: uErr } = await admin.auth.admin.createUser({
    email: reviewerEmail,
    password: `P11Test!${RUN_TAG}99`,
    email_confirm: true,
    user_metadata: { full_name: 'P1-1 Test Reviewer' },
  });
  if (uErr || !createdUser.user) {
    throw new Error(`Failed to create test reviewer: ${uErr?.message}`);
  }
  const reviewerId = createdUser.user.id;

  // Ensure profile row exists and verify profiles has NO Mikocheni default
  const { data: profCheck } = await admin
    .from('profiles')
    .select('id, location, neighborhood')
    .eq('id', reviewerId)
    .maybeSingle();

  assert(
    !profCheck || (profCheck.neighborhood !== 'Mikocheni' && profCheck.location !== 'Mikocheni, Dar es Salaam'),
    'New profile does not receive fake Mikocheni default',
    JSON.stringify(profCheck)
  );

  // 0. Check fake defaults removed on restaurants by inserting a minimal draft row
  const draftRestId = `${RUN_TAG}_defaults_check`;
  const { data: draftRest, error: draftErr } = await admin
    .from('restaurants')
    .insert({
      id: draftRestId,
      name: `[TEST] Defaults Check ${RUN_TAG}`,
      slug: draftRestId,
      cuisine: 'Swahili',
      address: 'Mbezi Beach Road',
    })
    .select('rating, min_price_tzs, max_price_tzs, neighborhood, distance_km, estimated_prep_time_minutes, is_open, is_verified')
    .single();
  if (draftErr) throw new Error(`Draft restaurant insert failed: ${draftErr.message}`);

  assert(draftRest.rating === null, 'restaurants.rating defaults to NULL (not 4.8)', String(draftRest.rating));
  assert(draftRest.min_price_tzs === null, 'restaurants.min_price_tzs defaults to NULL (not 3000)', String(draftRest.min_price_tzs));
  assert(draftRest.max_price_tzs === null, 'restaurants.max_price_tzs defaults to NULL (not 25000)', String(draftRest.max_price_tzs));
  assert(draftRest.neighborhood === null, 'restaurants.neighborhood defaults to NULL (not Mikocheni)', String(draftRest.neighborhood));
  assert(draftRest.distance_km === null, 'restaurants.distance_km defaults to NULL (not 1.0)', String(draftRest.distance_km));
  assert(draftRest.estimated_prep_time_minutes === null, 'restaurants.estimated_prep_time_minutes defaults to NULL (not 25)', String(draftRest.estimated_prep_time_minutes));
  assert(draftRest.is_open === false, 'restaurants.is_open defaults to FALSE', String(draftRest.is_open));
  assert(draftRest.is_verified === false, 'restaurants.is_verified defaults to FALSE', String(draftRest.is_verified));

  // Helper to create a published verified restaurant + branch + confirmed delivery pricing + items
  const createdRestIds = [draftRestId];

  // Calculate a closed 1-hour window safely outside current Dar es Salaam hour
  const darHour = (new Date().getUTCHours() + 3) % 24;
  const closedStartHour = (darHour + 3) % 24;
  const closedEndHour = (darHour + 4) % 24;
  const closedWindow = `${String(closedStartHour).padStart(2, '0')}:00-${String(closedEndHour).padStart(2, '0')}:00`;

  const specs = [
    {
      key: 'near_mbezi',
      name: `[P11] Mbezi Nearest Grill ${RUN_TAG}`,
      ward: 'Mbezi Beach',
      district: 'Kinondoni',
      lat: -6.7130, // ~0.12 km from Mbezi Beach
      lng: 39.2225,
      prepMin: 18,
      basePrice: 8000,
      maxDeliveryM: 8000,
      hours: { mon_fri: '00:00-23:59', sat_sun: '00:00-23:59' },
      launchedDaysAgo: 90,
      reviews: [4, 4, 4, 5], // avg 4.3, 4 reviews
      kitchenVerified: true,
      dishes: [
        { suffix: 'd1', nameEn: 'Mbezi Chicken Pilau', nameSw: 'Pilau ya Kuku Mbezi', price: 8000 },
        { suffix: 'd2', nameEn: 'Mbezi Nyama Choma', nameSw: 'Nyama Choma Mbezi', price: 11000 },
        { suffix: 'd3', nameEn: 'Mbezi Chipsi Mayai', nameSw: 'Chipsi Mayai Mbezi', price: 9000 },
      ],
    },
    {
      key: 'fast_cheap_kawe',
      name: `[P11] Kawe Express Bites ${RUN_TAG}`,
      ward: 'Kawe',
      district: 'Kinondoni',
      lat: -6.7330, // ~2.6 km from Mbezi Beach
      lng: 39.2330,
      prepMin: 10, // fastest prep
      basePrice: 3500, // cheapest price
      maxDeliveryM: 8000,
      hours: { mon_fri: '00:00-23:59', sat_sun: '00:00-23:59' },
      launchedDaysAgo: 60,
      reviews: [5, 5, 5, 5], // top rated 5.0, 4 reviews
      kitchenVerified: true,
      dishes: [
        { suffix: 'd1', nameEn: 'Kawe Wali Maharage', nameSw: 'Wali Maharage Kawe', price: 3500 },
        { suffix: 'd2', nameEn: 'Kawe Chapati Beef', nameSw: 'Chapati na Nyama Kawe', price: 5000 },
        { suffix: 'd3', nameEn: 'Kawe Chai Maandazi', nameSw: 'Chai na Maandazi Kawe', price: 4000 },
      ],
    },
    {
      key: 'new_mbezi',
      name: `[P11] Mbezi New Mama Lishe ${RUN_TAG}`,
      ward: 'Mbezi Beach',
      district: 'Kinondoni',
      lat: -6.7160, // ~0.5 km from Mbezi Beach
      lng: 39.2240,
      prepMin: 20,
      basePrice: 6000,
      maxDeliveryM: 8000,
      hours: { mon_fri: '00:00-23:59', sat_sun: '00:00-23:59' },
      launchedDaysAgo: 4, // NEW on MloHub (< 30 days)
      reviews: [5, 5], // ONLY 2 reviews -> rating MUST be NULL!
      kitchenVerified: false,
      dishes: [
        { suffix: 'd1', nameEn: 'New Lishe Ugali Samaki', nameSw: 'Ugali Samaki Mpya', price: 6000 },
      ],
    },
    {
      key: 'closed_mbezi',
      name: `[P11] Mbezi Closed Kitchen ${RUN_TAG}`,
      ward: 'Mbezi Beach',
      district: 'Kinondoni',
      lat: -6.7125, // right next to customer, but CLOSED right now
      lng: 39.2222,
      prepMin: 15,
      basePrice: 4500,
      maxDeliveryM: 8000,
      hours: { mon_fri: closedWindow, sat_sun: closedWindow },
      launchedDaysAgo: 45,
      reviews: [5, 5, 5],
      kitchenVerified: true,
      dishes: [
        { suffix: 'd1', nameEn: 'Closed Special Dish', nameSw: 'Chakula Kilichofungwa', price: 4500 },
      ],
    },
    {
      key: 'far_15km_temeke',
      name: `[P11] Temeke Far Kitchen ${RUN_TAG}`,
      ward: 'Temeke',
      district: 'Temeke',
      lat: -6.8470, // ~15.7 km from Mbezi Beach
      lng: 39.2650,
      prepMin: 15,
      basePrice: 5000,
      maxDeliveryM: 6000, // cannot deliver 15 km!
      hours: { mon_fri: '00:00-23:59', sat_sun: '00:00-23:59' },
      launchedDaysAgo: 100,
      reviews: [5, 5, 5],
      kitchenVerified: true,
      dishes: [
        { suffix: 'd1', nameEn: 'Temeke Biriani', nameSw: 'Biriani ya Temeke', price: 5000 },
      ],
    },
  ];

  const idsByKey: Record<string, { restId: string; branchId: string }> = {};

  for (const s of specs) {
    const restId = `${RUN_TAG}_${s.key}`;
    createdRestIds.push(restId);
    const launchedAt = new Date(Date.now() - s.launchedDaysAgo * 86400 * 1000).toISOString();

    const { error: rErr } = await admin.from('restaurants').insert({
      id: restId,
      name: s.name,
      slug: restId,
      cuisine: 'Swahili',
      address: `${s.ward}, ${s.district}`,
      neighborhood: s.ward,
      is_active: true,
      is_published: true,
      is_verified: true,
      verification_status: 'VERIFIED',
      launch_status: 'PUBLISHED',
      is_open: true,
      launched_at: launchedAt,
      kitchen_verified: s.kitchenVerified,
      health_level: 'GOOD',
    });
    if (rErr) throw new Error(`Restaurant insert (${s.key}) failed: ${rErr.message}`);

    const { data: br, error: bErr } = await admin
      .from('restaurant_branches')
      .insert({
        restaurant_id: restId,
        name: `${s.ward} Branch`,
        address: `${s.ward}, Dar es Salaam`,
        district: s.district,
        ward: s.ward,
        latitude: s.lat,
        longitude: s.lng,
        phone: '+255712000111',
        opening_hours: s.hours,
        is_active: true,
        operational_mode: 'OPEN',
        base_prep_minutes: s.prepMin,
        pickup_enabled: true,
        delivery_enabled: true,
        dine_in_enabled: true,
      })
      .select('id')
      .single();
    if (bErr || !br) throw new Error(`Branch insert (${s.key}) failed: ${bErr?.message}`);

    const { error: pErr } = await admin.from('branch_delivery_pricing').insert({
      branch_id: br.id,
      pricing_mode: 'ROUTE_DISTANCE',
      base_fee_tzs: 2000,
      included_distance_meters: 2000,
      billing_increment_meters: 1000,
      fee_per_increment_tzs: 500,
      minimum_fee_tzs: 2000,
      maximum_fee_tzs: 12000,
      max_delivery_distance_meters: s.maxDeliveryM,
      configuration_confirmed: true,
    });
    if (pErr) throw new Error(`Pricing insert (${s.key}) failed: ${pErr.message}`);

    for (const d of s.dishes) {
      const itemId = `${restId}_${d.suffix}`;
      const { error: mErr } = await admin.from('menu_items').insert({
        id: itemId,
        restaurant_id: restId,
        name_en: d.nameEn,
        name_sw: d.nameSw,
        price_tzs: d.price,
        is_available: true,
        is_archived: false,
      });
      if (mErr) throw new Error(`Menu item insert (${itemId}) failed: ${mErr.message}`);
    }

    for (let i = 0; i < s.reviews.length; i++) {
      const ordId = `${restId}_ord_${i}`;
      const dish = s.dishes[i % s.dishes.length];
      const itemId = `${restId}_${dish.suffix}`;
      const acceptedAt = new Date(Date.now() - (i + 2) * 3600 * 1000);
      const readyAt = new Date(acceptedAt.getTime() + s.prepMin * 60 * 1000);

      const { error: oErr } = await admin.from('orders').insert({
        id: ordId,
        order_number: `P11-${RUN_TAG.toUpperCase()}-${s.key.slice(0, 4).toUpperCase()}-${i}`,
        user_id: reviewerId,
        restaurant_id: restId,
        branch_id: br.id,
        status: 'COMPLETED',
        payment_status: 'SUCCESS',
        dining_option: 'Takeaway',
        subtotal_tzs: dish.price,
        delivery_fee_tzs: 0,
        service_fee_tzs: 0,
        total_tzs: dish.price,
        accepted_at: acceptedAt.toISOString(),
        ready_at: readyAt.toISOString(),
        completed_at: readyAt.toISOString(),
        created_at: acceptedAt.toISOString(),
      });
      if (oErr) throw new Error(`Order insert (${s.key} #${i}) failed: ${oErr.message}`);

      await admin.from('order_items').insert({
        order_id: ordId,
        menu_item_id: itemId,
        item_name: dish.nameEn,
        item_name_snapshot: dish.nameEn,
        unit_price_tzs: dish.price,
        price_snapshot: dish.price,
        quantity: 1,
        total_price_tzs: dish.price,
      });

      const { error: rvErr } = await admin.from('reviews').insert({
        user_id: reviewerId,
        restaurant_id: restId,
        branch_id: br.id,
        order_id: ordId,
        rating: s.reviews[i],
        comment: `P1-1 test review #${i + 1}`,
        visibility_status: 'PUBLISHED',
      });
      if (rvErr) throw new Error(`Review insert (${s.key} #${i}) failed: ${rvErr.message}`);
    }

    idsByKey[s.key] = { restId, branchId: br.id };
  }

  return { reviewerId, createdRestIds, idsByKey };
}

async function cleanupFixture(reviewerId: string, createdRestIds: string[]) {
  try {
    await admin.from('reviews').delete().in('restaurant_id', createdRestIds);
    await admin.from('order_items').delete().in('order_id', (
      (await admin.from('orders').select('id').in('restaurant_id', createdRestIds)).data || []
    ).map((o: any) => o.id));
    await admin.from('orders').delete().in('restaurant_id', createdRestIds);
    await admin.from('menu_items').delete().in('restaurant_id', createdRestIds);
    await admin.from('restaurant_branches').delete().in('restaurant_id', createdRestIds);
    await admin.from('restaurants').delete().in('id', createdRestIds);
    await admin.auth.admin.deleteUser(reviewerId);
  } catch (e: any) {
    console.warn(`[cleanup] notice: ${e?.message}`);
  }
}

async function main() {
  console.log(`\n=== PROMPT P1-1 DISCOVERY FEED VERIFICATION (${SUPABASE_URL}) ===`);
  const { reviewerId, createdRestIds, idsByKey } = await seedTestFixture();

  try {
    // 1. Test DELIVERY feed from Mbezi Beach as ANON
    console.log('\n[1] Delivery feed at Mbezi Beach (anon client)');
    const { data: delivFeed, error: delivErr } = await anon.rpc('get_discovery_feed', {
      p_lat: MBEZI_LAT,
      p_lng: MBEZI_LNG,
      p_service: 'DELIVERY',
      p_sort: 'RECOMMENDED',
      p_filters: { query: RUN_TAG },
      p_cursor: null,
      p_limit: 20,
    });
    if (delivErr) throw new Error(`get_discovery_feed(DELIVERY) failed: ${delivErr.message}`);
    const delivRows: any[] = delivFeed || [];

    // Check zero PII fields leaked
    const firstRow = delivRows[0] || {};
    assert(
      !('owner_id' in firstRow) && !('phone' in firstRow) && !('payout_phone_number' in firstRow) && !('daily_limit' in firstRow),
      'anon feed response contains zero PII or private fields'
    );

    const primaryDeliv = delivRows.filter((r) => r.result_group === 'PRIMARY');
    const fartherDeliv = delivRows.filter((r) => r.result_group === 'FARTHER_AWAY');

    assert(primaryDeliv.length === 4, `4 deliverable branches in PRIMARY group (got ${primaryDeliv.length})`);
    assert(fartherDeliv.length === 1, `1 far (15 km) branch in FARTHER_AWAY group (got ${fartherDeliv.length})`);

    // Nearest open deliverable restaurant is first
    assert(
      primaryDeliv[0]?.restaurant_id === idsByKey.near_mbezi.restId ||
      primaryDeliv[0]?.restaurant_id === idsByKey.new_mbezi.restId,
      'Nearest open deliverable Mbezi Beach restaurant ranks #1',
      `got ${primaryDeliv[0]?.restaurant_name} (${primaryDeliv[0]?.distance_m}m)`
    );
    assert(primaryDeliv[0]?.open_now === true && primaryDeliv[0]?.can_deliver === true, 'Rank #1 is open_now=true and can_deliver=true');
    assert(primaryDeliv[0]?.delivery_fee_from_tzs >= 2000, `delivery_fee_from_tzs computed (${primaryDeliv[0]?.delivery_fee_from_tzs})`);
    assert(
      primaryDeliv[0]?.eta_max - primaryDeliv[0]?.eta_min === 10,
      `ETA is a 10-minute window (${primaryDeliv[0]?.eta_min}-${primaryDeliv[0]?.eta_max} min)`
    );

    // Closed restaurant appears LAST in PRIMARY group with real next_open_at
    const lastPrimary = primaryDeliv[primaryDeliv.length - 1];
    assert(
      lastPrimary?.restaurant_id === idsByKey.closed_mbezi.restId,
      'Closed restaurant appears last among deliverable branches',
      `got ${lastPrimary?.restaurant_name}`
    );
    assert(lastPrimary?.open_now === false, 'Closed restaurant has open_now=false');
    assert(Boolean(lastPrimary?.next_open_at), `Closed restaurant includes next_open_at (${lastPrimary?.next_open_at})`);

    // 15 km restaurant is ONLY in FARTHER_AWAY for DELIVERY
    assert(
      fartherDeliv[0]?.restaurant_id === idsByKey.far_15km_temeke.restId &&
      fartherDeliv[0]?.can_deliver === false &&
      fartherDeliv[0]?.distance_m >= 14000,
      `15 km Temeke restaurant is in FARTHER_AWAY with can_deliver=false (${fartherDeliv[0]?.distance_m}m)`
    );
    assert(
      !primaryDeliv.some((r) => r.restaurant_id === idsByKey.far_15km_temeke.restId),
      '15 km restaurant is NEVER mixed into deliverable PRIMARY group'
    );

    // New restaurant (< 3 reviews) shows rating=NULL and is_new=true
    const newRow = delivRows.find((r) => r.restaurant_id === idsByKey.new_mbezi.restId);
    assert(newRow?.is_new === true && newRow?.rating === null && newRow?.reviews_count === 2,
      'New restaurant (< 3 published reviews) returns rating=NULL and is_new=true',
      JSON.stringify({ is_new: newRow?.is_new, rating: newRow?.rating, reviews_count: newRow?.reviews_count })
    );

    // No restaurant shows Mikocheni unless its branch is in Mikocheni
    assert(
      delivRows.every((r) => r.area_label !== 'Mikocheni'),
      'No non-Mikocheni test restaurant shows Mikocheni as area_label',
      delivRows.map((r) => `${r.restaurant_name}:${r.area_label}`).join(', ')
    );

    // 2. Test PICKUP feed: 15 km restaurant appears normally in PRIMARY
    console.log('\n[2] Pickup feed at Mbezi Beach');
    const { data: pickupFeed, error: pickupErr } = await anon.rpc('get_discovery_feed', {
      p_lat: MBEZI_LAT,
      p_lng: MBEZI_LNG,
      p_service: 'PICKUP',
      p_sort: 'NEAREST',
      p_filters: { query: RUN_TAG },
      p_cursor: null,
      p_limit: 20,
    });
    if (pickupErr) throw new Error(`get_discovery_feed(PICKUP) failed: ${pickupErr.message}`);
    const pickupRows: any[] = pickupFeed || [];
    const farPickup = pickupRows.find((r) => r.restaurant_id === idsByKey.far_15km_temeke.restId);
    assert(
      farPickup?.result_group === 'PRIMARY',
      '15 km restaurant appears normally in PRIMARY group for PICKUP'
    );

    // 3. Test all 4 sorts: NEAREST, FASTEST, CHEAPEST, TOP_RATED
    console.log('\n[3] Server-side sort orders (NEAREST, FASTEST, CHEAPEST, TOP_RATED)');
    for (const sortMode of ['NEAREST', 'FASTEST', 'CHEAPEST', 'TOP_RATED'] as const) {
      const { data: sRows, error: sErr } = await anon.rpc('get_discovery_feed', {
        p_lat: MBEZI_LAT,
        p_lng: MBEZI_LNG,
        p_service: 'DELIVERY',
        p_sort: sortMode,
        p_filters: { query: RUN_TAG, open_now: true },
        p_cursor: null,
        p_limit: 20,
      });
      if (sErr) throw new Error(`Sort ${sortMode} failed: ${sErr.message}`);
      const openDeliverable = (sRows || []).filter((r: any) => r.result_group === 'PRIMARY' && r.open_now);
      assert(openDeliverable.length === 3, `${sortMode}: 3 open deliverable branches returned`);

      if (sortMode === 'NEAREST') {
        assert(
          openDeliverable[0].distance_m <= openDeliverable[1].distance_m &&
          openDeliverable[1].distance_m <= openDeliverable[2].distance_m,
          `NEAREST ordered by ascending distance_m (${openDeliverable.map((r: any) => r.distance_m).join(' <= ')})`
        );
      } else if (sortMode === 'FASTEST') {
        assert(
          openDeliverable[0].eta_min <= openDeliverable[1].eta_min &&
          openDeliverable[1].eta_min <= openDeliverable[2].eta_min,
          `FASTEST ordered by ascending eta_min (${openDeliverable.map((r: any) => r.eta_min).join(' <= ')})`
        );
      } else if (sortMode === 'CHEAPEST') {
        assert(
          openDeliverable[0].restaurant_id === idsByKey.fast_cheap_kawe.restId &&
          openDeliverable[0].min_price_tzs <= openDeliverable[1].min_price_tzs &&
          openDeliverable[1].min_price_tzs <= openDeliverable[2].min_price_tzs,
          `CHEAPEST ordered by ascending min_price_tzs (${openDeliverable.map((r: any) => r.min_price_tzs).join(' <= ')})`
        );
      } else if (sortMode === 'TOP_RATED') {
        assert(
          openDeliverable[0].restaurant_id === idsByKey.fast_cheap_kawe.restId &&
          Number(openDeliverable[0].rating) === 5.0 &&
          openDeliverable[openDeliverable.length - 1].rating === null,
          `TOP_RATED puts 5.0 (>=3 reviews) first and <3-review NULL rating last (${openDeliverable.map((r: any) => r.rating ?? 'NEW').join(', ')})`
        );
      }
    }

    // 4. Test get_home_feed: new_near_you, popular_dishes (<= 2 per restaurant, zero duplicates, open/serviceable only)
    console.log('\n[4] Home feed (get_home_feed)');
    const { data: homeFeed, error: homeErr } = await anon.rpc('get_home_feed', {
      p_lat: MBEZI_LAT,
      p_lng: MBEZI_LNG,
      p_service: 'DELIVERY',
    });
    if (homeErr || !homeFeed) throw new Error(`get_home_feed failed: ${homeErr?.message}`);

    const newNear: any[] = homeFeed.new_near_you || [];
    const popDishes: any[] = homeFeed.popular_dishes || [];
    const homeRests: any[] = homeFeed.restaurants || [];

    assert(newNear.length <= 8, `new_near_you <= 8 rows (${newNear.length})`);
    assert(
      new Set(newNear.map((r) => r.restaurant_id)).size === newNear.length,
      'new_near_you has zero duplicate restaurants'
    );
    assert(
      newNear.every((r) => r.is_new === true && r.open_now === true && r.can_deliver === true),
      'new_near_you contains only open, deliverable new restaurants'
    );
    assert(
      newNear.some((r) => r.restaurant_id === idsByKey.new_mbezi.restId),
      'Mbezi New Mama Lishe appears in new_near_you'
    );

    assert(popDishes.length > 0 && popDishes.length <= 10, `popular_dishes has 1..10 rows (${popDishes.length})`);
    assert(
      new Set(popDishes.map((d) => d.menu_item_id)).size === popDishes.length,
      'popular_dishes has zero duplicate dishes'
    );
    const countsByRest = new Map<string, number>();
    for (const d of popDishes) {
      countsByRest.set(d.restaurant_id, (countsByRest.get(d.restaurant_id) || 0) + 1);
    }
    const maxPerRest = Math.max(0, ...Array.from(countsByRest.values()));
    assert(maxPerRest <= 2, `popular_dishes has at most 2 dishes per restaurant (max=${maxPerRest})`);
    assert(
      !popDishes.some((d) => d.restaurant_id === idsByKey.closed_mbezi.restId),
      'popular_dishes excludes closed restaurants'
    );
    assert(
      !popDishes.some((d) => d.restaurant_id === idsByKey.far_15km_temeke.restId),
      'popular_dishes excludes non-deliverable 15 km restaurants'
    );
    assert(homeRests.length > 0, `home feed includes first page of restaurants (${homeRests.length})`);
  } finally {
    await cleanupFixture(reviewerId, createdRestIds);
  }

  console.log(`\n=== P1-1 RESULTS: ${passed} Passed | ${failed} Failed ===`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('FATAL:', err?.message || err);
  process.exit(1);
});
