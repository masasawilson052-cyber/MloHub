/**
 * Integration test for Prompt 30:
 *   20261211000002_new_restaurant_growth_notification_enums.sql
 *   20261211000003_new_on_mlohub_30_day_growth_plan.sql
 *
 * Verifies:
 *  1. Production guard blocks running against rrebkpeumvqffuwtqvje.
 *  2. Day 1 restaurant has 'New' badge, appears in 'New near you' when open & unpaused,
 *     disappears when paused, and pays 0% commission.
 *  3. Day 31 restaurant has NO 'New' badge, does NOT appear in 'New near you',
 *     and PAYS commission (e.g. 5% Takeaway).
 *  4. Client cannot extend 30 days: owner UPDATE restaurants SET launched_at = NOW()
 *     is reverted by trg_protect_restaurant_launched_at.
 *  5. Capped boost (never above position 3) + early removal when rating < 3.8 after
 *     5 published reviews OR >= 2 system-cancelled missed orders in a day.
 *  6. get_restaurant_growth_tasks computes all 7 server tasks + share_shop_link RPC.
 *  7. First paid order enqueues exactly 1 'Oda yako ya kwanza imefika!' push in outbox.
 *  8. Day 7, 14, 25 milestone pushes deduplicated per (restaurant, day) in outbox,
 *     with Day 25 stating commission starts on day 31 (8% delivery, 5% takeaway, 0% dine-in).
 *  9. Admin cohort RPC refuses non-admin (403) and returns accurate cohort metrics for admin.
 *
 * Usage (LOCAL or STAGING ONLY - NEVER production):
 *   SUPABASE_URL=http://127.0.0.1:54321 \
 *   SUPABASE_SERVICE_ROLE_KEY=... \
 *   SUPABASE_ANON_KEY=... \
 *   npx tsx scripts/test-new-restaurant-growth.ts
 */

import crypto from 'crypto';
import { execSync } from 'child_process';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

const PROD_PROJECT_REF = 'rrebkpeumvqffuwtqvje';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

if (!SUPABASE_URL || !SERVICE_KEY || !ANON_KEY) {
  console.error('❌ Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and SUPABASE_ANON_KEY.');
  process.exit(1);
}
if (SUPABASE_URL.includes(PROD_PROJECT_REF)) {
  console.error(`❌ REFUSING TO RUN against production project (${PROD_PROJECT_REF})!`);
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let passed = 0;
let failed = 0;
function check(cond: boolean, label: string, detail?: string) {
  if (cond) {
    console.log(`  ✓ ${label}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${label}${detail ? ` — ${detail}` : ''}`);
    failed++;
  }
}

async function createAuthedUser(
  prefix: string,
  role: 'CUSTOMER' | 'RESTAURANT_OWNER' | 'ADMIN'
): Promise<{ id: string; email: string; phone: string; client: SupabaseClient }> {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;
  const email = `${prefix}_${suffix}@mlohub.local`;
  const phone = `+25571${Math.floor(1000000 + Math.random() * 9000000)}`;
  const password = `TestPass!${suffix}`;
  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: `${prefix} User`, phone },
  });
  if (error || !created.user) throw new Error(`createUser failed: ${error?.message}`);
  const id = created.user.id;
  const roles = role === 'ADMIN' ? ['ADMIN'] : role === 'RESTAURANT_OWNER' ? ['CUSTOMER', 'RESTAURANT_OWNER'] : ['CUSTOMER'];
  const { error: pErr } = await admin
    .from('profiles')
    .update({ role, roles, phone, is_phone_verified: true, language: 'sw' })
    .eq('id', id);
  if (pErr) throw new Error(`Profile update failed: ${pErr.message}`);

  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: sErr } = await client.auth.signInWithPassword({ email, password });
  if (sErr) throw new Error(`signIn failed: ${sErr.message}`);
  return { id, email, phone, client };
}

async function main() {
  console.log(`\n=== Prompt 30: 'New on MloHub' 30-Day Growth Plan Suite (${SUPABASE_URL}) ===\n`);

  const suffix = crypto.randomBytes(4).toString('hex');
  const createdUsers: string[] = [];
  const createdRestaurants: string[] = [];

  try {
    const ownerNew = await createAuthedUser('p30_owner_new', 'RESTAURANT_OWNER');
    const ownerOld = await createAuthedUser('p30_owner_old', 'RESTAURANT_OWNER');
    const customer = await createAuthedUser('p30_cust', 'CUSTOMER');
    const adminUser = await createAuthedUser('p30_admin', 'ADMIN');
    createdUsers.push(ownerNew.id, ownerOld.id, customer.id, adminUser.id);

    const day1Launch = new Date(Date.now() - 1 * 24 * 3600 * 1000).toISOString();
    const day31Launch = new Date(Date.now() - 31 * 24 * 3600 * 1000).toISOString();
    const establishedLaunch = new Date(Date.now() - 90 * 24 * 3600 * 1000).toISOString();

    const restNewId = `rest_p30_new_${suffix}`;
    const restDay31Id = `rest_p30_d31_${suffix}`;
    const restMissedId = `rest_p30_miss_${suffix}`;
    const restTop1Id = `rest_p30_top1_${suffix}`;
    const restTop2Id = `rest_p30_top2_${suffix}`;
    createdRestaurants.push(restNewId, restDay31Id, restMissedId, restTop1Id, restTop2Id);

    const brNewId = crypto.randomUUID();
    const brDay31Id = crypto.randomUUID();
    const brMissedId = crypto.randomUUID();
    const brTop1Id = crypto.randomUUID();
    const brTop2Id = crypto.randomUUID();

    // Seed restaurants
    const { error: rInsErr } = await admin.from('restaurants').insert([
      {
        id: restNewId,
        owner_id: ownerNew.id,
        name: `New Kitchen ${suffix}`,
        slug: `new-kitchen-${suffix}`,
        cuisine: 'Swahili',
        neighborhood: 'Mikocheni',
        address: 'Mikocheni, Dar es Salaam',
        is_active: true,
        is_published: true,
        is_verified: true,
        verification_status: 'VERIFIED',
        launch_status: 'PUBLISHED',
        is_open: true,
        rating: 4.2,
        reviews_count: 1,
        launched_at: day1Launch,
      },
      {
        id: restDay31Id,
        owner_id: ownerOld.id,
        name: `Day31 Kitchen ${suffix}`,
        slug: `day31-kitchen-${suffix}`,
        cuisine: 'Swahili',
        neighborhood: 'Mikocheni',
        address: 'Mikocheni, Dar es Salaam',
        is_active: true,
        is_published: true,
        is_verified: true,
        verification_status: 'VERIFIED',
        launch_status: 'PUBLISHED',
        is_open: true,
        rating: 4.3,
        reviews_count: 10,
        launched_at: day31Launch,
      },
      {
        id: restMissedId,
        owner_id: ownerNew.id,
        name: `Missed Kitchen ${suffix}`,
        slug: `missed-kitchen-${suffix}`,
        cuisine: 'Swahili',
        neighborhood: 'Kinondoni',
        address: 'Kinondoni, Dar es Salaam',
        is_active: true,
        is_published: true,
        is_verified: true,
        verification_status: 'VERIFIED',
        launch_status: 'PUBLISHED',
        is_open: true,
        rating: 4.5,
        reviews_count: 2,
        launched_at: day1Launch,
      },
      {
        id: restTop1Id,
        owner_id: ownerOld.id,
        name: `Established Top 1 ${suffix}`,
        slug: `top1-${suffix}`,
        cuisine: 'Swahili',
        neighborhood: 'Mikocheni',
        address: 'Mikocheni',
        is_active: true,
        is_published: true,
        is_verified: true,
        verification_status: 'VERIFIED',
        launch_status: 'PUBLISHED',
        is_open: true,
        rating: 5.0,
        reviews_count: 60,
        launched_at: establishedLaunch,
      },
      {
        id: restTop2Id,
        owner_id: ownerOld.id,
        name: `Established Top 2 ${suffix}`,
        slug: `top2-${suffix}`,
        cuisine: 'Swahili',
        neighborhood: 'Mikocheni',
        address: 'Mikocheni',
        is_active: true,
        is_published: true,
        is_verified: true,
        verification_status: 'VERIFIED',
        launch_status: 'PUBLISHED',
        is_open: true,
        rating: 4.9,
        reviews_count: 55,
        launched_at: establishedLaunch,
      },
    ]);
    if (rInsErr) throw new Error(`Seed restaurants failed: ${rInsErr.message}`);

    // Seed memberships
    await admin.from('restaurant_members').insert([
      { user_id: ownerNew.id, restaurant_id: restNewId, role: 'OWNER', permissions: ['ALL'], is_primary_owner: true, is_active: true },
      { user_id: ownerOld.id, restaurant_id: restDay31Id, role: 'OWNER', permissions: ['ALL'], is_primary_owner: true, is_active: true },
      { user_id: ownerNew.id, restaurant_id: restMissedId, role: 'OWNER', permissions: ['ALL'], is_primary_owner: true, is_active: true },
    ]);

    // Seed branches (unconfigured hours = open per Prompt 22 rule, coordinates near Mikocheni)
    await admin.from('restaurant_branches').insert([
      { id: brNewId, restaurant_id: restNewId, name: 'Main', address: 'Mikocheni', region: 'Dar es Salaam', latitude: -6.772, longitude: 39.241, phone: ownerNew.phone, is_active: true, operational_mode: 'OPEN' },
      { id: brDay31Id, restaurant_id: restDay31Id, name: 'Main', address: 'Mikocheni', region: 'Dar es Salaam', latitude: -6.772, longitude: 39.241, phone: ownerOld.phone, is_active: true, operational_mode: 'OPEN' },
      { id: brMissedId, restaurant_id: restMissedId, name: 'Main', address: 'Kinondoni', region: 'Dar es Salaam', latitude: -6.785, longitude: 39.266, phone: ownerNew.phone, is_active: true, operational_mode: 'OPEN' },
      { id: brTop1Id, restaurant_id: restTop1Id, name: 'Main', address: 'Mikocheni', region: 'Dar es Salaam', latitude: -6.772, longitude: 39.241, phone: ownerOld.phone, is_active: true, operational_mode: 'OPEN' },
      { id: brTop2Id, restaurant_id: restTop2Id, name: 'Main', address: 'Mikocheni', region: 'Dar es Salaam', latitude: -6.772, longitude: 39.241, phone: ownerOld.phone, is_active: true, operational_mode: 'OPEN' },
    ]);

    // Seed menu items (10,000 TZS each)
    const itemNewId = `item_p30_new_${suffix}`;
    const itemDay31Id = `item_p30_d31_${suffix}`;
    await admin.from('menu_items').insert([
      { id: itemNewId, restaurant_id: restNewId, name_en: 'Pilau', name_sw: 'Pilau', price_tzs: 10000, photo_url: 'https://example.com/pilau.jpg', is_available: true, is_archived: false, stock_status: 'IN_STOCK' },
      { id: itemDay31Id, restaurant_id: restDay31Id, name_en: 'Pilau', name_sw: 'Pilau', price_tzs: 10000, photo_url: 'https://example.com/pilau.jpg', is_available: true, is_archived: false, stock_status: 'IN_STOCK' },
    ]);

    // ------------------------------------------------------------------------
    // [1] Badge & 'New near you' row (Day 1 vs Day 31, paused exclusion)
    // ------------------------------------------------------------------------
    console.log('[1] Server-computed badge, New near you row & client immutability');
    const { data: badges } = await customer.client.rpc('get_public_new_restaurant_badges', {
      p_restaurant_ids: [restNewId, restDay31Id],
    });
    const badgeNew = (badges || []).find((b: any) => b.restaurant_id === restNewId);
    const badgeDay31 = (badges || []).find((b: any) => b.restaurant_id === restDay31Id);
    check(badgeNew?.is_new === true, 'Day 1 restaurant has is_new = true');
    check(badgeDay31?.is_new === false, 'Day 31 restaurant has is_new = false (NO badge)');

    const { data: nearRows } = await customer.client.rpc('get_new_restaurants_near_you', {
      p_lat: -6.772,
      p_lng: 39.241,
      p_limit: 20,
    });
    const nearIds = (nearRows || []).map((r: any) => r.restaurant_id);
    check(nearIds.includes(restNewId), 'Day 1 open restaurant appears in New near you');
    check(!nearIds.includes(restDay31Id), 'Day 31 restaurant excluded from New near you');

    // Pause Day 1 branch -> must disappear from New near you
    await admin.from('restaurant_branches').update({ operational_mode: 'PAUSED' }).eq('id', brNewId);
    const { data: nearPaused } = await customer.client.rpc('get_new_restaurants_near_you', {
      p_lat: -6.772,
      p_lng: 39.241,
      p_limit: 20,
    });
    check(
      !(nearPaused || []).some((r: any) => r.restaurant_id === restNewId),
      'Paused new restaurant is hidden from New near you'
    );
    await admin.from('restaurant_branches').update({ operational_mode: 'OPEN' }).eq('id', brNewId);

    // Owner tries to extend Day 31 launched_at -> MUST get 403 Forbidden!
    const { error: ownerExtendErr } = await ownerOld.client
      .from('restaurants')
      .update({ launched_at: new Date().toISOString() })
      .eq('id', restDay31Id);
    check(
      Boolean(ownerExtendErr && ownerExtendErr.message.includes('403 Forbidden: launched_at can only be changed by MloHub.')),
      `Owner update of launched_at raises 403 Forbidden (${ownerExtendErr?.message})`
    );
    const { data: afterAttempt } = await admin
      .from('restaurants')
      .select('launched_at')
      .eq('id', restDay31Id)
      .single();
    check(
      new Date(afterAttempt?.launched_at).getTime() < Date.now() - 30 * 24 * 3600 * 1000,
      'Day 31 launched_at remains unchanged after owner 403'
    );

    // service_role CAN change launched_at
    const svcTouchedLaunch = new Date(Date.now() - 32 * 24 * 3600 * 1000).toISOString();
    const { error: svcLaunchErr } = await admin
      .from('restaurants')
      .update({ launched_at: svcTouchedLaunch })
      .eq('id', restDay31Id);
    check(!svcLaunchErr, 'service_role can update launched_at', svcLaunchErr?.message);
    await admin.from('restaurants').update({ launched_at: day31Launch }).eq('id', restDay31Id);

    // SQL editor (postgres role) CAN change launched_at (verified on local Docker DB)
    if (SUPABASE_URL.includes('127.0.0.1') || SUPABASE_URL.includes('localhost')) {
      const pgTouchedLaunch = new Date(Date.now() - 33 * 24 * 3600 * 1000).toISOString();
      let pgUpdated = false;
      try {
        execSync(
          `wsl -d Ubuntu-24.04 -u root -- docker exec supabase_db_MloHub_Expo psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c "UPDATE public.restaurants SET launched_at = '${pgTouchedLaunch}'::timestamptz WHERE id = '${restDay31Id}';"`,
          { stdio: 'pipe' }
        );
        const { data: afterPg } = await admin
          .from('restaurants')
          .select('launched_at')
          .eq('id', restDay31Id)
          .single();
        pgUpdated = Math.abs(Date.parse(afterPg?.launched_at) - Date.parse(pgTouchedLaunch)) < 1000;
      } catch (e: any) {
        console.error('  postgres update check error:', e?.message);
      }
      check(pgUpdated, 'SQL editor (postgres role) can update launched_at');
      await admin.from('restaurants').update({ launched_at: day31Launch }).eq('id', restDay31Id);
    }

    // First publish still sets launched_at once (via trg_restaurant_launched_at firing after trg_protect_restaurant_launched_at)
    const restFirstPubId = `rest_p30_firstpub_${suffix}`;
    createdRestaurants.push(restFirstPubId);
    const { error: fpInsErr } = await admin.from('restaurants').insert({
      id: restFirstPubId,
      owner_id: ownerNew.id,
      name: `First Publish ${suffix}`,
      slug: `first-publish-${suffix}`,
      cuisine: 'Swahili',
      neighborhood: 'Mikocheni',
      address: 'Mikocheni',
      is_active: true,
      is_published: false,
      is_verified: false,
      verification_status: 'PENDING_VERIFICATION',
      launch_status: 'SETUP_REQUIRED',
      is_open: false,
      launched_at: null,
    });
    if (fpInsErr) throw new Error(`Seed first-publish restaurant failed: ${fpInsErr.message}`);

    const { error: fpPubErr } = await admin
      .from('restaurants')
      .update({ launch_status: 'PUBLISHED', is_published: true, is_verified: true, verification_status: 'VERIFIED' })
      .eq('id', restFirstPubId);
    if (fpPubErr) throw new Error(`First publish update failed: ${fpPubErr.message}`);
    const { data: fpAfter1 } = await admin
      .from('restaurants')
      .select('launched_at')
      .eq('id', restFirstPubId)
      .single();
    check(Boolean(fpAfter1?.launched_at), `First publish stamps launched_at automatically (${fpAfter1?.launched_at})`);

    // Subsequent update (e.g. toggling is_open) must NOT overwrite the first-publish launched_at
    await admin.from('restaurants').update({ is_open: true }).eq('id', restFirstPubId);
    const { data: fpAfter2 } = await admin
      .from('restaurants')
      .select('launched_at')
      .eq('id', restFirstPubId)
      .single();
    check(
      fpAfter1?.launched_at === fpAfter2?.launched_at,
      'Subsequent publish/status updates preserve original launched_at (set once)'
    );

    // ------------------------------------------------------------------------
    // [2] Commission: Day 1 pays 0%, Day 31 pays commission + First Order Push
    // ------------------------------------------------------------------------
    console.log('\n[2] Commission (Day 1 = 0% vs Day 31 > 0%) & First Paid Order Push');
    const createAndPayTakeaway = async (branchId: string, restId: string, itemId: string, tag: string) => {
      const { data: ord, error: oErr } = await customer.client.rpc('create_order_secure', {
        p_branch_id: branchId,
        p_items: [{ menu_item_id: itemId, quantity: 1 }],
        p_fulfillment_type: 'Takeaway',
        p_delivery_address: null,
        p_special_instructions: null,
        p_delivery_zone_id: null,
        p_delivery_quote_id: null,
      });
      if (oErr || !ord?.order_id) throw new Error(`create_order_secure(${tag}) failed: ${oErr?.message}`);
      const merchRef = `MLO_P30_${tag}_${suffix}`;
      await admin.from('payments').insert({
        id: `pay_p30_${tag}_${suffix}`,
        order_id: ord.order_id,
        user_id: customer.id,
        restaurant_id: restId,
        amount_tzs: ord.total_tzs,
        net_restaurant_payout_tzs: ord.subtotal_tzs,
        phone_number: customer.phone,
        payment_method: 'M_PESA',
        provider: 'sandbox',
        merchant_reference: merchRef,
        status: 'PENDING',
      });
      const { data: cap, error: cErr } = await admin.rpc('confirm_payment_webhook_rpc', {
        p_merchant_reference: merchRef,
        p_gateway_reference: `GW_P30_${tag}_${suffix}`,
        p_provider: 'sandbox',
        p_collected_amount: ord.total_tzs,
        p_event_id: `evt_p30_${tag}_${suffix}`,
        p_raw_payload: { currency: 'TZS' },
      });
      if (cErr || !cap?.success) throw new Error(`confirm_payment(${tag}) failed: ${cErr?.message}`);
      return ord.order_id as string;
    };

    const ordNew1 = await createAndPayTakeaway(brNewId, restNewId, itemNewId, 'new1');
    const ordNew2 = await createAndPayTakeaway(brNewId, restNewId, itemNewId, 'new2');
    const ordDay31 = await createAndPayTakeaway(brDay31Id, restDay31Id, itemDay31Id, 'd31');

    const { data: snapNew } = await admin
      .from('order_financial_snapshots')
      .select('platform_commission_tzs, commission_basis_points_snapshot')
      .eq('order_id', ordNew1)
      .single();
    const { data: snapDay31 } = await admin
      .from('order_financial_snapshots')
      .select('platform_commission_tzs, commission_basis_points_snapshot')
      .eq('order_id', ordDay31)
      .single();
    check(
      Number(snapNew?.platform_commission_tzs ?? -1) === 0,
      `Day 1 restaurant pays 0% commission (commission=${snapNew?.platform_commission_tzs} TZS)`
    );
    check(
      Number(snapDay31?.platform_commission_tzs ?? 0) > 0,
      `Day 31 restaurant pays commission (commission=${snapDay31?.platform_commission_tzs} TZS, bps=${snapDay31?.commission_basis_points_snapshot})`
    );

    // First paid order push: sent ONCE for ordNew1, NOT duplicated on ordNew2
    const { data: firstOutbox } = await admin
      .from('notification_event_outbox')
      .select('id, event_type, idempotency_key, payload')
      .eq('idempotency_key', `first_order:${restNewId}`);
    check(
      (firstOutbox || []).length === 1 && firstOutbox![0].event_type === 'FIRST_PAID_ORDER_RECEIVED',
      `Exactly 1 FIRST_PAID_ORDER_RECEIVED outbox event enqueued for first paid order (not duplicated on 2nd order ${ordNew2})`
    );
    check(
      String(firstOutbox?.[0]?.payload?.title_sw || '').includes('Oda yako ya kwanza imefika!'),
      'First paid order push carries Swahili message "Oda yako ya kwanza imefika!"'
    );

    // ------------------------------------------------------------------------
    // [3] Capped Boost (never above #3) & Early Removal on Rating < 3.8 / Missed >= 2
    // ------------------------------------------------------------------------
    console.log('\n[3] Capped boost (<= position 3) and early boost removal');
    const { data: rankedBefore } = await customer.client.rpc('get_ranked_restaurants_with_new_boost', {
      p_lat: -6.772,
      p_lng: 39.241,
      p_limit: 50,
    });
    const newRanked = (rankedBefore || []).find((r: any) => r.restaurant_id === restNewId);
    check(
      newRanked?.boost_eligible === true && newRanked?.final_rank >= 3,
      `Boosted new restaurant has boost_eligible=true and final_rank=${newRanked?.final_rank} (capped never above 3)`
    );

    // Insert 5 published reviews averaging 2.8 (< 3.8) linked to 5 completed orders -> boost MUST be removed early!
    const lowRatings = [2, 3, 3, 3, 3];
    for (let i = 0; i < lowRatings.length; i++) {
      const revOrderId = `ord_p30_rev_${i}_${suffix}`;
      const { error: roErr } = await admin.from('orders').insert({
        id: revOrderId,
        order_number: `MLO-REV-${i}-${suffix.slice(0, 4)}`,
        user_id: customer.id,
        restaurant_id: restNewId,
        branch_id: brNewId,
        status: 'COMPLETED',
        payment_status: 'SUCCESS',
        subtotal_tzs: 10000,
        service_fee_tzs: 0,
        delivery_fee_tzs: 0,
        total_tzs: 10000,
        dining_option: 'Takeaway',
      });
      if (roErr) throw new Error(`Seed review order ${i + 1} failed: ${roErr.message}`);
      const { error: revErr } = await admin.from('reviews').insert({
        restaurant_id: restNewId,
        user_id: customer.id,
        order_id: revOrderId,
        rating: lowRatings[i],
        comment: `Low test review ${i + 1}`,
        visibility_status: 'PUBLISHED',
      });
      if (revErr) throw new Error(`Seed review ${i + 1} failed: ${revErr.message}`);
    }

    const { data: boostAfterLowRating } = await admin.rpc('is_restaurant_eligible_for_new_boost', {
      p_restaurant_id: restNewId,
    });
    check(
      boostAfterLowRating === false,
      'Boost is removed early when rating falls below 3.8 after 5 published reviews'
    );

    // Insert 2 system-cancelled missed orders today on restMissedId -> boost removed early!
    for (let i = 1; i <= 2; i++) {
      await admin.from('orders').insert({
        id: `ord_p30_miss_${i}_${suffix}`,
        order_number: `MLO-MISS-${i}-${suffix.slice(0, 4)}`,
        user_id: customer.id,
        restaurant_id: restMissedId,
        branch_id: brMissedId,
        status: 'CANCELLED',
        payment_status: 'SUCCESS',
        cancellation_source: 'SYSTEM',
        accept_by_at: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
        accepted_at: null,
        subtotal_tzs: 10000,
        service_fee_tzs: 0,
        delivery_fee_tzs: 0,
        total_tzs: 10000,
        dining_option: 'Takeaway',
      });
    }
    const { data: boostAfterMissed } = await admin.rpc('is_restaurant_eligible_for_new_boost', {
      p_restaurant_id: restMissedId,
    });
    check(
      boostAfterMissed === false,
      'Boost is removed early when restaurant has >= 2 missed orders in a day'
    );

    // ------------------------------------------------------------------------
    // [4] Growth Tasks RPC + Share Shop Link + Day 7/14/25 Milestone Pushes
    // ------------------------------------------------------------------------
    console.log('\n[4] Growth tasks RPC, WhatsApp share task & Day 7/14/25 milestone pushes');
    const { data: tasksBefore, error: tErr } = await ownerNew.client.rpc('get_restaurant_growth_tasks', {
      p_restaurant_id: restNewId,
    });
    check(!tErr && Array.isArray(tasksBefore?.tasks) && tasksBefore.tasks.length === 7, 'get_restaurant_growth_tasks returns 7 server tasks');
    check(tasksBefore?.boost_removal_reason === 'LOW_RATING', `boost_removal_reason reports LOW_RATING (got ${tasksBefore?.boost_removal_reason})`);

    const { error: shareOutErr } = await customer.client.rpc('mark_restaurant_shop_link_shared_secure', {
      p_restaurant_id: restNewId,
    });
    check(Boolean(shareOutErr), 'Non-member cannot mark shop link shared (403)');

    const { error: shareOkErr } = await ownerNew.client.rpc('mark_restaurant_shop_link_shared_secure', {
      p_restaurant_id: restNewId,
    });
    check(!shareOkErr, 'Owner marks WhatsApp shop link shared');

    const { data: tasksAfter } = await ownerNew.client.rpc('get_restaurant_growth_tasks', {
      p_restaurant_id: restNewId,
    });
    const shareTask = (tasksAfter?.tasks || []).find((t: any) => t.key === 'share_shop_link');
    check(shareTask?.completed === true, 'share_shop_link task ticked complete on server');

    // Run milestone job on Day 7, Day 14, Day 25 (and replay Day 25 to check dedupe!)
    const launchMs = Date.parse(day1Launch);
    for (const day of [7, 14, 25, 25]) {
      const asOf = new Date(launchMs + day * 24 * 3600 * 1000).toISOString();
      const { error: mErr } = await admin.rpc('send_new_restaurant_milestone_pushes', { p_as_of: asOf });
      if (mErr) throw new Error(`send_new_restaurant_milestone_pushes(day ${day}) failed: ${mErr.message}`);
    }
    const { data: milestoneOutbox } = await admin
      .from('notification_event_outbox')
      .select('idempotency_key, payload')
      .in('idempotency_key', [
        `growth_milestone:${restNewId}:day:7`,
        `growth_milestone:${restNewId}:day:14`,
        `growth_milestone:${restNewId}:day:25`,
      ]);
    check((milestoneOutbox || []).length === 3, `Exactly 3 deduplicated milestone outbox events (days 7, 14, 25; got ${(milestoneOutbox || []).length})`);
    const day25Row = (milestoneOutbox || []).find((r: any) => r.idempotency_key.endsWith(':day:25'));
    const day25Body = String(day25Row?.payload?.body_en || '');
    check(
      day25Body.includes('day 31') && day25Body.includes('8%') && day25Body.includes('5%') && day25Body.includes('0%'),
      `Day 25 push explains commission starts day 31 with 8%/5%/0% ("${day25Body}")`
    );

    // ------------------------------------------------------------------------
    // [5] Admin Cohort RPC
    // ------------------------------------------------------------------------
    console.log('\n[5] Admin New Restaurants Cohort RPC');
    const { error: cohortCustErr } = await customer.client.rpc('get_admin_new_restaurants_cohort', { p_max_days: 35 });
    check(Boolean(cohortCustErr), 'Non-admin refused from get_admin_new_restaurants_cohort (403)');

    const { data: cohortRows, error: cohortAdminErr } = await adminUser.client.rpc('get_admin_new_restaurants_cohort', {
      p_max_days: 35,
    });
    const cohortNew = (cohortRows || []).find((r: any) => r.restaurant_id === restNewId);
    check(
      !cohortAdminErr && Boolean(cohortNew) && cohortNew.orders_count === 7 && cohortNew.tasks_total === 7,
      `Admin cohort returns new restaurant row with orders=${cohortNew?.orders_count}, tasks=${cohortNew?.tasks_done}/${cohortNew?.tasks_total}`,
      cohortAdminErr?.message
    );
  } finally {
    for (const rid of createdRestaurants) {
      await admin.from('reviews').delete().eq('restaurant_id', rid);
      await admin.from('orders').delete().eq('restaurant_id', rid);
      await admin.from('restaurants').delete().eq('id', rid);
    }
    for (const uid of createdUsers) {
      await admin.auth.admin.deleteUser(uid).catch(() => {});
    }
  }

  console.log(`\n=== Result: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('❌ Test crashed:', err);
  process.exit(1);
});
