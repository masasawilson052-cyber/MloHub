import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { translateCheckoutError } from '../utils/branchOrderErrors';
import { isLargePriceChange, isPriceConfirmationStale } from '../utils/openShopHelpers';

const PRODUCTION_REF = 'rrebkpeumvqffuwtqvje';

function enforceNonProductionGuard(url: string) {
  if (!url) {
    console.error('❌ SUPABASE_URL is empty. Aborting.');
    process.exit(1);
  }
  const lower = url.toLowerCase();
  if (lower.includes(PRODUCTION_REF)) {
    console.error(`🛑 SAFETY GUARD: Refusing to run against production (${PRODUCTION_REF}).`);
    process.exit(1);
  }
  try {
    const prodPath = path.resolve(__dirname, '../config/production-public.json');
    if (fs.existsSync(prodPath)) {
      const prodCfg = JSON.parse(fs.readFileSync(prodPath, 'utf-8'));
      const prodUrl = (prodCfg?.supabaseUrl || '').toLowerCase();
      if (prodUrl && lower.includes(prodUrl.replace(/^https?:\/\//, ''))) {
        console.error('🛑 SAFETY GUARD: Target URL matches config/production-public.json.');
        process.exit(1);
      }
    }
  } catch {
    // ignore
  }
}

let passed = 0;
function assert(cond: boolean, label: string) {
  if (!cond) {
    console.error(`  ✗ FAIL: ${label}`);
    throw new Error(`Assertion failed: ${label}`);
  }
  passed++;
  console.log(`  ✓ ${label}`);
}

async function main() {
  console.log('\n=====================================================================');
  console.log('🍽️  MLOHUB OPEN-SHOP, PRICES, SOLD-OUT-TODAY & DAILY PORTION LIMITS');
  console.log('=====================================================================\n');

  const supabaseUrl = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const anonKey = process.env.SUPABASE_ANON_KEY || '';

  enforceNonProductionGuard(supabaseUrl);
  if (!serviceRoleKey || !anonKey) {
    console.error('❌ Missing SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY');
    process.exit(1);
  }
  console.log(`Target URL: ${supabaseUrl}\n`);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const anonClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const suffix = crypto.randomBytes(4).toString('hex');
  const pass = 'TestPassword123!@#';
  const custEmail = `dl_cust_${suffix}@mlohub.test`;
  const ownerEmail = `dl_owner_${suffix}@mlohub.test`;
  const custPhone = `+25571${Math.floor(1000000 + Math.random() * 9000000)}`;
  const ownerPhone = `+25578${Math.floor(1000000 + Math.random() * 9000000)}`;

  let custId = '';
  let ownerId = '';
  const restId = `rest_dl_${suffix}`;
  const branchId = crypto.randomUUID();
  const itemA = `item_dl_a_${suffix}`; // Test (a): daily limit 2 + cancel
  const itemB = `item_dl_b_${suffix}`; // Test (b): concurrency race on last portion
  const itemC = `item_dl_c_${suffix}`; // Test (c): sold out today -> auto-return
  const itemD = `item_dl_d_${suffix}`; // Test (d): unpaid > 15m ignored vs paid counted
  const itemE = `item_dl_e_${suffix}`; // Test (e): > 3 remaining hidden in public RPC

  try {
    // -------------------------------------------------------------------------
    // Setup users, restaurant, branch, 5 dishes
    // -------------------------------------------------------------------------
    const { data: uC, error: eC } = await admin.auth.admin.createUser({
      email: custEmail,
      password: pass,
      email_confirm: true,
      user_metadata: { full_name: 'Limit Customer', phone: custPhone, role: 'CUSTOMER' },
    });
    if (eC || !uC.user) throw new Error(`Create customer failed: ${eC?.message}`);
    custId = uC.user.id;

    const { data: uO, error: eO } = await admin.auth.admin.createUser({
      email: ownerEmail,
      password: pass,
      email_confirm: true,
      user_metadata: { full_name: 'Limit Owner', phone: ownerPhone, role: 'RESTAURANT_OWNER' },
    });
    if (eO || !uO.user) throw new Error(`Create owner failed: ${eO?.message}`);
    ownerId = uO.user.id;

    const { error: profErr } = await admin.from('profiles').upsert([
      { id: custId, email: custEmail, full_name: 'Limit Customer', phone: custPhone, role: 'CUSTOMER', roles: ['CUSTOMER'], is_phone_verified: true, language: 'en' },
      { id: ownerId, email: ownerEmail, full_name: 'Limit Owner', phone: ownerPhone, role: 'RESTAURANT_OWNER', roles: ['RESTAURANT_OWNER'], is_phone_verified: true, language: 'sw' },
    ]);
    if (profErr) throw new Error(`Profiles upsert failed: ${profErr.message}`);

    const sixtyDaysAgo = new Date(Date.now() - 60 * 24 * 3600 * 1000).toISOString();
    const { error: restErr } = await admin.from('restaurants').insert({
      id: restId,
      name: `Pilau Palace ${suffix}`,
      slug: `pilau-palace-${suffix}`,
      cuisine: 'Swahili',
      address: 'Sinza, Dar es Salaam',
      owner_id: ownerId,
      is_active: true,
      is_verified: true,
      verification_status: 'VERIFIED',
      is_open: true,
      created_at: sixtyDaysAgo,
      launched_at: sixtyDaysAgo,
    });
    if (restErr) throw new Error(`Restaurant insert failed: ${restErr.message}`);

    const { error: brErr } = await admin.from('restaurant_branches').insert({
      id: branchId,
      restaurant_id: restId,
      name: 'Sinza Main',
      address: 'Sinza',
      region: 'Dar es Salaam',
      phone: ownerPhone,
      is_active: true,
      operational_mode: 'OPEN',
      opening_hours: null,
    });
    if (brErr) throw new Error(`Branch insert failed: ${brErr.message}`);

    // Configure structured operating hours (08:00-22:00 every day except open now)
    const hoursRows = [0, 1, 2, 3, 4, 5, 6].map((dow) => ({
      branch_id: branchId,
      service_type: 'PICKUP',
      day_of_week: dow,
      opens_at: '00:00:00',
      closes_at: '23:59:00',
      is_closed: false,
    }));
    await admin.from('branch_operating_hours').insert(hoursRows);

    const { error: memErr } = await admin.from('restaurant_members').insert({
      user_id: ownerId,
      restaurant_id: restId,
      role: 'OWNER',
      permissions: ['ALL'],
      is_primary_owner: true,
      is_active: true,
      status: 'ACTIVE',
    });
    if (memErr) throw new Error(`Member insert failed: ${memErr.message}`);

    const { error: itemsErr } = await admin.from('menu_items').insert([
      { id: itemA, restaurant_id: restId, name_en: 'Pilau Nyama', name_sw: 'Pilau Nyama', price_tzs: 6000, is_available: true, is_archived: false },
      { id: itemB, restaurant_id: restId, name_en: 'Biryani Kuku', name_sw: 'Biryani Kuku', price_tzs: 8000, is_available: true, is_archived: false },
      { id: itemC, restaurant_id: restId, name_en: 'Samaki Wa Kupaka', name_sw: 'Samaki Wa Kupaka', price_tzs: 12000, is_available: true, is_archived: false },
      { id: itemD, restaurant_id: restId, name_en: 'Ndizi Nyama', name_sw: 'Ndizi Nyama', price_tzs: 7000, is_available: true, is_archived: false },
      { id: itemE, restaurant_id: restId, name_en: 'Wali Maharage', name_sw: 'Wali Maharage', price_tzs: 5000, is_available: true, is_archived: false },
    ]);
    if (itemsErr) throw new Error(`Menu items insert failed: ${itemsErr.message}`);

    // Sign in customer & owner
    const custClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: custSignErr } = await custClient.auth.signInWithPassword({ email: custEmail, password: pass });
    if (custSignErr) throw new Error(`Customer login failed: ${custSignErr.message}`);

    const ownerClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: ownerSignErr } = await ownerClient.auth.signInWithPassword({ email: ownerEmail, password: pass });
    if (ownerSignErr) throw new Error(`Owner login failed: ${ownerSignErr.message}`);

    // Helper: create a Takeaway order as customer
    const placeOrder = (menuItemId: string, qty: number = 1) =>
      custClient.rpc('create_order_secure', {
        p_branch_id: branchId,
        p_items: [{ menu_item_id: menuItemId, quantity: qty }],
        p_fulfillment_type: 'Takeaway',
        p_delivery_address: null,
        p_special_instructions: null,
        p_delivery_zone_id: null,
        p_delivery_quote_id: null,
      });

    // -------------------------------------------------------------------------
    // TEST (a): Daily limit 2 — two orders of 1 succeed, third fails;
    //           cancelling one restores 1 portion
    // -------------------------------------------------------------------------
    console.log('TEST (a): Daily limit 2 + cancellation restores 1 portion');
    const setLimA = await ownerClient.rpc('set_branch_items_daily_limits_secure', {
      p_branch_id: branchId,
      p_limits: [{ menu_item_id: itemA, daily_limit: 2 }],
    });
    assert(!setLimA.error && setLimA.data?.success === true, 'Owner sets daily_limit = 2 on itemA');

    const ord1 = await placeOrder(itemA, 1);
    assert(!ord1.error && Boolean(ord1.data?.order_id), `Order 1 (qty 1) succeeds: ${ord1.data?.order_id || ord1.error?.message}`);
    const ord1Id = ord1.data.order_id as string;

    // Mark order 1 paid so it counts regardless of 15-min window
    await admin.from('orders').update({ payment_status: 'SUCCESS' }).eq('id', ord1Id);

    const ord2 = await placeOrder(itemA, 1);
    assert(!ord2.error && Boolean(ord2.data?.order_id), `Order 2 (qty 1) succeeds: ${ord2.data?.order_id}`);
    const ord2Id = ord2.data.order_id as string;
    await admin.from('orders').update({ payment_status: 'SUCCESS' }).eq('id', ord2Id);

    // Check public & staff availability now (0 left)
    const pubAfter2 = await custClient.rpc('get_today_item_availability_public', { p_branch_id: branchId });
    const pubItemA = (pubAfter2.data || []).find((r: any) => r.menu_item_id === itemA);
    assert(pubItemA?.is_sold_out_today === true && pubItemA?.remaining_today === 0, 'Public RPC reports itemA sold out today (remaining = 0)');

    // Third order MUST fail with DAILY_LIMIT_REACHED
    const ord3 = await placeOrder(itemA, 1);
    assert(
      Boolean(ord3.error) && String(ord3.error?.message || '').includes('DAILY_LIMIT_REACHED'),
      `Order 3 fails with DAILY_LIMIT_REACHED (${ord3.error?.message})`
    );
    assert(
      translateCheckoutError(ord3.error?.message, 'Pilau Palace', 'en').toLowerCase().includes('daily portion limit'),
      'Checkout error helper translates DAILY_LIMIT_REACHED in EN'
    );
    assert(
      translateCheckoutError(ord3.error?.message, 'Pilau Palace', 'sw').toLowerCase().includes('sehemu za leo'),
      'Checkout error helper translates DAILY_LIMIT_REACHED in SW'
    );

    // Cancel order 1 -> 1 portion becomes available again automatically
    await admin.from('orders').update({ status: 'CANCELLED', cancelled_at: new Date().toISOString() }).eq('id', ord1Id);

    const staffAfterCancel = await ownerClient.rpc('get_today_item_availability', { p_branch_id: branchId });
    const staffItemA = (staffAfterCancel.data || []).find((r: any) => r.menu_item_id === itemA);
    assert(
      staffItemA?.sold_today === 1 && staffItemA?.remaining_today === 1 && staffItemA?.is_sold_out_today === false,
      `After cancelling order 1, staff RPC shows sold_today=1, remaining_today=1, is_sold_out_today=false`
    );

    const ord4 = await placeOrder(itemA, 1);
    assert(!ord4.error && Boolean(ord4.data?.order_id), `Order 4 (qty 1) succeeds after cancellation restored 1 portion: ${ord4.data?.order_id}`);

    // -------------------------------------------------------------------------
    // TEST (b): Concurrency race — two simultaneous orders for the last portion
    // -------------------------------------------------------------------------
    console.log('\nTEST (b): Concurrency race on the last portion (pg_advisory_xact_lock)');
    const setLimB = await ownerClient.rpc('set_branch_items_daily_limits_secure', {
      p_branch_id: branchId,
      p_limits: [{ menu_item_id: itemB, daily_limit: 1 }],
    });
    assert(!setLimB.error && setLimB.data?.success === true, 'Owner sets daily_limit = 1 on itemB');

    const [race1, race2] = await Promise.all([placeOrder(itemB, 1), placeOrder(itemB, 1)]);
    const successes = [race1, race2].filter((r) => !r.error && Boolean(r.data?.order_id));
    const failures = [race1, race2].filter((r) => Boolean(r.error));
    assert(
      successes.length === 1 && failures.length === 1,
      `Concurrent race on last portion: ${successes.length} succeeded, ${failures.length} failed`
    );
    assert(
      String(failures[0]?.error?.message || '').includes('DAILY_LIMIT_REACHED'),
      `Losing concurrent order failed with DAILY_LIMIT_REACHED (${failures[0]?.error?.message})`
    );

    // -------------------------------------------------------------------------
    // TEST (c): "Sold out today" dishes come back at the next opening time
    // -------------------------------------------------------------------------
    console.log('\nTEST (c): "Sold out today" blocked until unavailable_until, returns automatically after');
    const nextOpenRes = await ownerClient.rpc('get_branch_next_opening_time', { p_branch_id: branchId });
    assert(!nextOpenRes.error && Boolean(nextOpenRes.data), `get_branch_next_opening_time returned ${nextOpenRes.data}`);
    const nextOpenIso = String(nextOpenRes.data);
    assert(Date.parse(nextOpenIso) > Date.now(), 'Next opening time is strictly in the future');

    const soldOutRes = await ownerClient.rpc('set_item_operational_availability_secure', {
      p_branch_id: branchId,
      p_menu_item_id: itemC,
      p_status: 'SOLD_OUT_TEMPORARILY',
      p_unavailable_until: nextOpenIso,
      p_reason: 'Sold out today',
    });
    assert(!soldOutRes.error && soldOutRes.data?.success === true, 'Owner marks itemC SOLD_OUT_TEMPORARILY until next opening time');

    const pubSoldC = await custClient.rpc('get_today_item_availability_public', { p_branch_id: branchId });
    const rowCBefore = (pubSoldC.data || []).find((r: any) => r.menu_item_id === itemC);
    assert(rowCBefore?.is_sold_out_today === true, 'Public RPC reports itemC is_sold_out_today=true before next opening');

    const ordCBlocked = await placeOrder(itemC, 1);
    assert(Boolean(ordCBlocked.error), `Order for itemC blocked while unavailable_until is in the future (${ordCBlocked.error?.message})`);

    // Simulate next opening time passing (set unavailable_until 1 minute in the past)
    const pastIso = new Date(Date.now() - 60 * 1000).toISOString();
    await admin
      .from('branch_menu_items')
      .update({ unavailable_until: pastIso })
      .eq('branch_id', branchId)
      .eq('menu_item_id', itemC);

    const pubAfterOpenC = await custClient.rpc('get_today_item_availability_public', { p_branch_id: branchId });
    const rowCAfter = (pubAfterOpenC.data || []).find((r: any) => r.menu_item_id === itemC);
    assert(rowCAfter?.is_sold_out_today === false, 'Public RPC automatically shows itemC available once unavailable_until passes');

    const ordCAllowed = await placeOrder(itemC, 1);
    assert(!ordCAllowed.error && Boolean(ordCAllowed.data?.order_id), `Order for itemC succeeds automatically once next opening passes: ${ordCAllowed.data?.order_id}`);

    // -------------------------------------------------------------------------
    // TEST (d): Unpaid order older than 15 minutes does NOT count;
    //           paid order older than 15 minutes DOES still count
    // -------------------------------------------------------------------------
    console.log('\nTEST (d): Abandoned unpaid order > 15 min does NOT hold portions');
    await ownerClient.rpc('set_branch_items_daily_limits_secure', {
      p_branch_id: branchId,
      p_limits: [{ menu_item_id: itemD, daily_limit: 1 }],
    });

    const unpaidOrd = await placeOrder(itemD, 1);
    assert(!unpaidOrd.error && Boolean(unpaidOrd.data?.order_id), `Unpaid order created: ${unpaidOrd.data?.order_id}`);
    const unpaidOrdId = unpaidOrd.data.order_id as string;

    // While fresh (< 15 min), portion is reserved
    const ordDWhileFresh = await placeOrder(itemD, 1);
    assert(
      Boolean(ordDWhileFresh.error) && String(ordDWhileFresh.error?.message || '').includes('DAILY_LIMIT_REACHED'),
      'Fresh unpaid order (< 15 min) holds the portion during checkout'
    );

    // Age unpaid order to 20 minutes ago (still today in EAT)
    const twentyMinsAgo = new Date(Date.now() - 20 * 60 * 1000).toISOString();
    await admin.from('orders').update({ created_at: twentyMinsAgo, payment_status: 'PENDING' }).eq('id', unpaidOrdId);

    const staffUnpaidAged = await ownerClient.rpc('get_today_item_availability', { p_branch_id: branchId });
    const rowDAged = (staffUnpaidAged.data || []).find((r: any) => r.menu_item_id === itemD);
    assert(
      rowDAged?.sold_today === 0 && rowDAged?.remaining_today === 1 && rowDAged?.is_sold_out_today === false,
      'Unpaid order older than 15 minutes is NOT counted (sold_today=0, remaining_today=1)'
    );

    const ordDAfterExpiry = await placeOrder(itemD, 1);
    assert(!ordDAfterExpiry.error && Boolean(ordDAfterExpiry.data?.order_id), `New order succeeds once unpaid order exceeds 15 minutes: ${ordDAfterExpiry.data?.order_id}`);

    // Mark that new order PAID and age it 20 minutes -> MUST STILL count!
    await admin
      .from('orders')
      .update({ created_at: twentyMinsAgo, payment_status: 'SUCCESS' })
      .eq('id', ordDAfterExpiry.data.order_id);
    const ordDAfterPaidAged = await placeOrder(itemD, 1);
    assert(
      Boolean(ordDAfterPaidAged.error) && String(ordDAfterPaidAged.error?.message || '').includes('DAILY_LIMIT_REACHED'),
      'Paid order older than 15 minutes STILL counts against daily limit'
    );

    // -------------------------------------------------------------------------
    // TEST (e): Public vs Staff availability split (privacy + RBAC)
    // -------------------------------------------------------------------------
    console.log('\nTEST (e): Public availability hides sales data (> 3 -> NULL); Staff RPC RBAC');
    await ownerClient.rpc('set_branch_items_daily_limits_secure', {
      p_branch_id: branchId,
      p_limits: [{ menu_item_id: itemE, daily_limit: 10 }],
    });

    const pubAnon = await anonClient.rpc('get_today_item_availability_public', { p_branch_id: branchId });
    assert(!pubAnon.error, 'Anon can call get_today_item_availability_public');
    const pubItemE = (pubAnon.data || []).find((r: any) => r.menu_item_id === itemE);
    const pubKeys = Object.keys(pubItemE || {}).sort().join(',');
    assert(
      pubKeys === 'is_sold_out_today,menu_item_id,remaining_today',
      `Public RPC returns ONLY safe columns (${pubKeys})`
    );
    assert(
      pubItemE?.remaining_today === null && pubItemE?.is_sold_out_today === false,
      'Public RPC masks remaining_today to NULL when > 3 remaining (10 left)'
    );

    const staffAsCustomer = await custClient.rpc('get_today_item_availability', { p_branch_id: branchId });
    assert(
      Boolean(staffAsCustomer.error) && String(staffAsCustomer.error?.message || '').includes('403'),
      `Customer blocked from staff get_today_item_availability (${staffAsCustomer.error?.message})`
    );

    const staffAsOwner = await ownerClient.rpc('get_today_item_availability', { p_branch_id: branchId });
    const staffItemE = (staffAsOwner.data || []).find((r: any) => r.menu_item_id === itemE);
    assert(
      staffItemE?.daily_limit === 10 && staffItemE?.sold_today === 0 && staffItemE?.remaining_today === 10,
      'Owner sees exact daily_limit=10, sold_today=0, remaining_today=10 in staff RPC'
    );

    // -------------------------------------------------------------------------
    // TEST (f): Price update RPC (audit + single-branch sync) & confirm prices
    // -------------------------------------------------------------------------
    console.log('\nTEST (f): Price update audit + single-branch sync + confirm_branch_prices_secure');
    const custPriceFail = await custClient.rpc('update_branch_item_price_secure', {
      p_branch_id: branchId,
      p_menu_item_id: itemE,
      p_price_tzs: 9999,
    });
    assert(Boolean(custPriceFail.error), 'Customer rejected from update_branch_item_price_secure');

    const custConfirmFail = await custClient.rpc('confirm_branch_prices_secure', { p_branch_id: branchId });
    assert(Boolean(custConfirmFail.error), 'Customer rejected from confirm_branch_prices_secure');

    const priceUpd = await ownerClient.rpc('update_branch_item_price_secure', {
      p_branch_id: branchId,
      p_menu_item_id: itemE,
      p_price_tzs: 5500,
    });
    assert(
      !priceUpd.error && priceUpd.data?.previous_price_tzs === 5000 && priceUpd.data?.price_tzs === 5500 && priceUpd.data?.synced_base_menu_item === true,
      'Owner updates price 5000 -> 5500 and single-branch restaurant syncs base menu_items.price_tzs'
    );

    const { data: baseItemE } = await admin.from('menu_items').select('price_tzs').eq('id', itemE).single();
    assert(baseItemE?.price_tzs === 5500, 'menu_items.price_tzs synced to 5500 for single-branch restaurant');

    const { data: verifRows } = await admin
      .from('menu_verifications')
      .select('verification_type, verified_by, previous_value, verified_value, created_at')
      .eq('branch_id', branchId)
      .eq('menu_item_id', itemE)
      .order('created_at', { ascending: false })
      .limit(1);
    const vRow = verifRows?.[0];
    assert(
      vRow?.verification_type === 'PRICE' &&
        vRow?.verified_by === ownerId &&
        vRow?.previous_value?.price_tzs === 5000 &&
        vRow?.verified_value?.price_tzs === 5500,
      'Audit row recorded in menu_verifications with old price, new price, who, and when'
    );

    const confirmRes = await ownerClient.rpc('confirm_branch_prices_secure', { p_branch_id: branchId });
    assert(!confirmRes.error && Boolean(confirmRes.data?.prices_confirmed_at), `Owner confirms branch prices: ${confirmRes.data?.prices_confirmed_at}`);

    const { data: brAfter } = await admin
      .from('restaurant_branches')
      .select('prices_confirmed_at')
      .eq('id', branchId)
      .single();
    assert(Boolean(brAfter?.prices_confirmed_at), 'restaurant_branches.prices_confirmed_at persisted');
    assert(!isPriceConfirmationStale(brAfter?.prices_confirmed_at), 'Fresh prices_confirmed_at is not stale');
    assert(isPriceConfirmationStale(null), 'NULL prices_confirmed_at triggers yellow reminder');
    assert(
      isPriceConfirmationStale(new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString()),
      '8-day-old prices_confirmed_at triggers yellow reminder'
    );
    assert(isLargePriceChange(5000, 50000), '5,000 -> 50,000 triggers >50% confirmation guard');
    assert(isLargePriceChange(10000, 4000), '10,000 -> 4,000 triggers >50% drop confirmation guard');
    assert(!isLargePriceChange(5000, 6000), '5,000 -> 6,000 (+20%) does not trigger large-change guard');

    console.log(`\n✅ ALL ${passed} ASSERTIONS PASSED!\n`);
  } finally {
    // Cleanup synthetic test records
    await admin.from('order_items').delete().in('menu_item_id', [itemA, itemB, itemC, itemD, itemE]);
    await admin.from('orders').delete().eq('branch_id', branchId);
    await admin.from('menu_verifications').delete().eq('restaurant_id', restId);
    await admin.from('branch_menu_items').delete().eq('branch_id', branchId);
    await admin.from('branch_operating_hours').delete().eq('branch_id', branchId);
    await admin.from('menu_items').delete().eq('restaurant_id', restId);
    await admin.from('restaurant_members').delete().eq('restaurant_id', restId);
    await admin.from('restaurant_branches').delete().eq('id', branchId);
    await admin.from('restaurants').delete().eq('id', restId);
    if (custId) await admin.auth.admin.deleteUser(custId).catch(() => {});
    if (ownerId) await admin.auth.admin.deleteUser(ownerId).catch(() => {});
  }
}

main().catch((err) => {
  console.error('\n❌ TEST SUITE FAILED:', err);
  process.exit(1);
});
