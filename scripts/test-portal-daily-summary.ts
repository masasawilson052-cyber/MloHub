import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getAllowedPortalTabs, resolveSafePortalTab } from '../constants/restaurantPortal';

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

function getDarEsSalaamDate(d: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Dar_es_Salaam',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  return `${parts.find((p) => p.type === 'year')!.value}-${parts.find((p) => p.type === 'month')!.value}-${parts.find((p) => p.type === 'day')!.value}`;
}

async function main() {
  console.log('\n===========================================================================');
  console.log('📊 MLOHUB DAILY PERFORMANCE, EARNINGS ROWS, 21:00 SUMMARY & ROLE GUARDS');
  console.log('===========================================================================\n');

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

  const suffix = crypto.randomBytes(4).toString('hex');
  const pass = 'TestPassword123!@#';
  const todayEat = getDarEsSalaamDate();
  // Midday EAT timestamp (12:00:00+03:00) so all test orders & timestamps stay cleanly inside todayEat [v_from, v_to)
  const baseMs = Date.parse(`${todayEat}T09:00:00.000Z`); // 12:00 EAT
  const ts = (offsetSec: number) => new Date(baseMs + offsetSec * 1000).toISOString();

  const createdUserIds: string[] = [];
  const restId = `rest_dp_${suffix}`;
  const branchId = crypto.randomUUID();
  const itemId = `item_dp_${suffix}`;
  const ord1 = `ord_dp1_${suffix}`;
  const ord2 = `ord_dp2_${suffix}`;
  const ord3 = `ord_dp3_${suffix}`;
  const ordUnpaid = `ord_dp4_${suffix}`;

  const createUser = async (prefix: string, role: string, lang: 'en' | 'sw') => {
    const email = `${prefix}_${suffix}@mlohub.test`;
    const phone = `+2557${Math.floor(10000000 + Math.random() * 89999999)}`;
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: pass,
      email_confirm: true,
      user_metadata: { full_name: `${prefix} ${suffix}`, phone, role },
    });
    if (error || !data.user) throw new Error(`Create ${prefix} failed: ${error?.message}`);
    createdUserIds.push(data.user.id);
    const { error: pErr } = await admin.from('profiles').upsert({
      id: data.user.id,
      email,
      full_name: `${prefix} ${suffix}`,
      phone,
      role,
      roles: [role],
      is_phone_verified: true,
      language: lang,
    });
    if (pErr) throw new Error(`Profile ${prefix} failed: ${pErr.message}`);
    const client = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: sErr } = await client.auth.signInWithPassword({ email, password: pass });
    if (sErr) throw new Error(`Login ${prefix} failed: ${sErr.message}`);
    return { id: data.user.id, email, phone, client };
  };

  try {
    const owner = await createUser('dp_owner', 'RESTAURANT_OWNER', 'sw');
    const mgrFin = await createUser('dp_mgr_fin', 'RESTAURANT_OWNER', 'en');
    const mgrNoFin = await createUser('dp_mgr_nofin', 'RESTAURANT_OWNER', 'en');
    const chef = await createUser('dp_chef', 'RESTAURANT_OWNER', 'sw');
    const cust = await createUser('dp_cust', 'CUSTOMER', 'en');

    const sixtyDaysAgo = new Date(Date.now() - 60 * 24 * 3600 * 1000).toISOString();
    const { error: rErr } = await admin.from('restaurants').insert({
      id: restId,
      name: `Zanzibar Grill ${suffix}`,
      slug: `zanzibar-grill-${suffix}`,
      cuisine: 'Swahili',
      address: 'Masaki, Dar es Salaam',
      owner_id: owner.id,
      is_active: true,
      is_verified: true,
      verification_status: 'VERIFIED',
      is_open: true,
      created_at: sixtyDaysAgo,
      launched_at: sixtyDaysAgo,
    });
    if (rErr) throw new Error(`Restaurant insert failed: ${rErr.message}`);

    const { error: bErr } = await admin.from('restaurant_branches').insert({
      id: branchId,
      restaurant_id: restId,
      name: 'Masaki Main',
      address: 'Masaki',
      region: 'Dar es Salaam',
      phone: owner.phone,
      is_active: true,
      operational_mode: 'OPEN',
    });
    if (bErr) throw new Error(`Branch insert failed: ${bErr.message}`);

    const { error: mErr } = await admin.from('restaurant_members').insert([
      { user_id: owner.id, restaurant_id: restId, role: 'OWNER', permissions: ['ALL'], is_primary_owner: true, is_active: true, status: 'ACTIVE' },
      { user_id: mgrFin.id, restaurant_id: restId, role: 'MANAGER', permissions: ['VIEW_FINANCE', 'MANAGE_MENU'], is_primary_owner: false, is_active: true, status: 'ACTIVE' },
      // Manager WITHOUT VIEW_FINANCE (even with VIEW_EARNINGS -> must NOT get finance fields!)
      { user_id: mgrNoFin.id, restaurant_id: restId, role: 'MANAGER', permissions: ['VIEW_EARNINGS', 'MANAGE_MENU'], is_primary_owner: false, is_active: true, status: 'ACTIVE' },
      { user_id: chef.id, restaurant_id: restId, role: 'CHEF', permissions: ['VIEW_ORDERS', 'MANAGE_ORDERS'], is_primary_owner: false, is_active: true, status: 'ACTIVE' },
    ]);
    if (mErr) throw new Error(`Members insert failed: ${mErr.message}`);

    const { error: iErr } = await admin.from('menu_items').insert({
      id: itemId,
      restaurant_id: restId,
      name_en: 'Mishkaki',
      name_sw: 'Mishkaki',
      price_tzs: 10000,
      is_available: true,
      is_archived: false,
    });
    if (iErr) throw new Error(`Menu item insert failed: ${iErr.message}`);

    // Insert 4 orders:
    // Order 1: COMPLETED, 10,000 food, paid at T, accepted at T+60s, est_ready T+1260s, ready T+1080s (ON TIME), 5* review
    // Order 2: CANCELLED (SYSTEM paid timeout), NEVER ACCEPTED (accepted_at NULL, accept_by_at set), 15,000 food (counts 0 in money, 1 in missed)
    // Order 3: COMPLETED, 20,000 food, paid at T, accepted at T+180s, delayed +10m (counts LATE + delayed_count=1), 3* review + 4,000 RESTAURANT refund
    // Order 4 (unpaid timeout): CANCELLED (SYSTEM), payment_status PENDING, accept_by_at NULL -> NOT a miss!
    const { error: oErr } = await admin.from('orders').insert([
      {
        id: ord1, order_number: `MLO-1-${suffix}`, user_id: cust.id, restaurant_id: restId, branch_id: branchId,
        status: 'COMPLETED', payment_status: 'SUCCESS', subtotal_tzs: 10000, service_fee_tzs: 500, delivery_fee_tzs: 0, total_tzs: 10500,
        dining_option: 'Takeaway', created_at: ts(-300), accepted_at: ts(60), estimated_ready_at: ts(1260), ready_at: ts(1080),
        completed_at: ts(1400), accept_by_at: ts(600),
      },
      {
        id: ord2, order_number: `MLO-2-${suffix}`, user_id: cust.id, restaurant_id: restId, branch_id: branchId,
        status: 'CANCELLED', payment_status: 'SUCCESS', subtotal_tzs: 15000, service_fee_tzs: 500, delivery_fee_tzs: 0, total_tzs: 15500,
        dining_option: 'Takeaway', created_at: ts(10), accepted_at: null, accept_by_at: ts(610),
        cancelled_at: ts(620), cancellation_source: 'SYSTEM',
      },
      {
        id: ord3, order_number: `MLO-3-${suffix}`, user_id: cust.id, restaurant_id: restId, branch_id: branchId,
        status: 'COMPLETED', payment_status: 'SUCCESS', subtotal_tzs: 20000, service_fee_tzs: 500, delivery_fee_tzs: 0, total_tzs: 20500,
        dining_option: 'Takeaway', created_at: ts(20), accepted_at: ts(180),
        // Delayed by 10m -> new estimated_ready_at = T+1980s, ready_at = T+1800s (still counts LATE because delayed!)
        estimated_ready_at: ts(1980), ready_at: ts(1800), delayed_at: ts(900), delay_minutes: 10,
        completed_at: ts(2000), accept_by_at: ts(620),
      },
      {
        id: ordUnpaid, order_number: `MLO-4-${suffix}`, user_id: cust.id, restaurant_id: restId, branch_id: branchId,
        status: 'CANCELLED', payment_status: 'PENDING', subtotal_tzs: 8000, service_fee_tzs: 400, delivery_fee_tzs: 0, total_tzs: 8400,
        dining_option: 'Takeaway', created_at: ts(30), accepted_at: null, accept_by_at: null,
        cancelled_at: ts(900), cancellation_source: 'SYSTEM',
      },
    ]);
    if (oErr) throw new Error(`Orders insert failed: ${oErr.message}`);

    const pay1 = `pay_dp1_${suffix}`;
    const pay2 = `pay_dp2_${suffix}`;
    const pay3 = `pay_dp3_${suffix}`;
    const { error: payErr } = await admin.from('payments').insert([
      { id: pay1, order_id: ord1, user_id: cust.id, restaurant_id: restId, amount_tzs: 10500, platform_commission_tzs: 1000, net_restaurant_payout_tzs: 9000, payment_method: 'M_PESA', phone_number: cust.phone, provider: 'SANDBOX', status: 'SUCCESS', merchant_reference: `MR1-${suffix}`, confirmed_at: ts(0), paid_at: ts(0), created_at: ts(-200) },
      { id: pay2, order_id: ord2, user_id: cust.id, restaurant_id: restId, amount_tzs: 15500, platform_commission_tzs: 1500, net_restaurant_payout_tzs: 13500, payment_method: 'M_PESA', phone_number: cust.phone, provider: 'SANDBOX', status: 'SUCCESS', merchant_reference: `MR2-${suffix}`, confirmed_at: ts(15), paid_at: ts(15), created_at: ts(10) },
      { id: pay3, order_id: ord3, user_id: cust.id, restaurant_id: restId, amount_tzs: 20500, platform_commission_tzs: 2000, net_restaurant_payout_tzs: 18000, payment_method: 'M_PESA', phone_number: cust.phone, provider: 'SANDBOX', status: 'SUCCESS', merchant_reference: `MR3-${suffix}`, confirmed_at: ts(0), paid_at: ts(0), created_at: ts(20) },
    ]);
    if (payErr) throw new Error(`Payments insert failed: ${payErr.message}`);

    const { error: snapErr } = await admin.from('order_financial_snapshots').insert([
      { order_id: ord1, restaurant_id: restId, payment_id: pay1, gross_food_sales_tzs: 10000, customer_service_fee_tzs: 500, restaurant_delivery_fee_tzs: 0, platform_commission_tzs: 1000, restaurant_net_payable_tzs: 9000, commission_basis_points_snapshot: 1000, created_at: ts(1) },
      { order_id: ord2, restaurant_id: restId, payment_id: pay2, gross_food_sales_tzs: 15000, customer_service_fee_tzs: 500, restaurant_delivery_fee_tzs: 0, platform_commission_tzs: 1500, restaurant_net_payable_tzs: 13500, commission_basis_points_snapshot: 1000, created_at: ts(16) },
      { order_id: ord3, restaurant_id: restId, payment_id: pay3, gross_food_sales_tzs: 20000, customer_service_fee_tzs: 500, restaurant_delivery_fee_tzs: 0, platform_commission_tzs: 2000, restaurant_net_payable_tzs: 18000, commission_basis_points_snapshot: 1000, created_at: ts(25) },
    ]);
    if (snapErr) throw new Error(`Snapshots insert failed: ${snapErr.message}`);

    // Refunds:
    // - Order 3: 4,000 TZS RESTAURANT refund (deducted!)
    // - Order 1: 1,500 TZS PLATFORM refund (NOT deducted!)
    // - Order 2: 15,500 TZS PLATFORM cancellation refund (cancelled order -> 0!)
    const { error: refErr } = await admin.from('refund_requests').insert([
      { payment_id: pay3, order_id: ord3, customer_user_id: cust.id, restaurant_id: restId, requested_amount_tzs: 4000, approved_amount_tzs: 4000, reason_code: 'MISSING_ITEM', responsibility: 'RESTAURANT', status: 'REFUNDED', requested_by: cust.id, requested_at: ts(2100), idempotency_key: `ref3_${suffix}` },
      { payment_id: pay1, order_id: ord1, customer_user_id: cust.id, restaurant_id: restId, requested_amount_tzs: 1500, approved_amount_tzs: 1500, reason_code: 'GOODWILL', responsibility: 'PLATFORM', status: 'REFUNDED', requested_by: cust.id, requested_at: ts(2200), idempotency_key: `ref1_${suffix}` },
      { payment_id: pay2, order_id: ord2, customer_user_id: cust.id, restaurant_id: restId, requested_amount_tzs: 15500, approved_amount_tzs: 15500, reason_code: 'SYSTEM_AUTO_CANCEL', responsibility: 'PLATFORM', status: 'REFUNDED', requested_by: cust.id, requested_at: ts(630), idempotency_key: `ref2_${suffix}` },
    ]);
    if (refErr) throw new Error(`Refunds insert failed: ${refErr.message}`);

    // Reviews: Order 1 -> 5* PUBLISHED, Order 3 -> 3* PUBLISHED (avg = 4.0)
    const { error: revErr } = await admin.from('reviews').insert([
      { user_id: cust.id, restaurant_id: restId, order_id: ord1, branch_id: branchId, rating: 5, comment: 'Great', visibility_status: 'PUBLISHED', source_type: 'ORDER', created_at: ts(2300) },
      { user_id: cust.id, restaurant_id: restId, order_id: ord3, branch_id: branchId, rating: 3, comment: 'Late', visibility_status: 'PUBLISHED', source_type: 'ORDER', created_at: ts(2400) },
    ]);
    if (revErr) throw new Error(`Reviews insert failed: ${revErr.message}`);

    // Register push token for OWNER (profiles.language = 'sw')
    await admin.from('push_tokens').insert({
      id: `pt_${suffix}`,
      user_id: owner.id,
      expo_token: `ExponentPushToken[test-${suffix}]`,
      platform: 'android',
      device_name: 'Owner Phone',
    });

    // -------------------------------------------------------------------------
    // TEST 1: Hand calculation match for 3 orders (OWNER)
    // -------------------------------------------------------------------------
    console.log('TEST 1: Daily performance matches hand calculation for 3 orders');
    const ownerPerfRes = await owner.client.rpc('get_restaurant_daily_performance', {
      p_restaurant_id: restId,
      p_date: todayEat,
    });
    assert(!ownerPerfRes.error && Boolean(ownerPerfRes.data), `OWNER calls get_restaurant_daily_performance (${ownerPerfRes.error?.message || 'ok'})`);
    const p = ownerPerfRes.data;
    assert(p.orders_count === 3, `orders_count = ${p.orders_count} (expected 3 paid orders)`);
    assert(p.missed_orders_count === 1, `missed_orders_count = ${p.missed_orders_count} (expected 1 paid timeout; unpaid timeout excluded)`);
    assert(p.delayed_count === 1, `delayed_count = ${p.delayed_count} (expected 1)`);
    assert(p.median_accept_seconds === 120, `median_accept_seconds = ${p.median_accept_seconds} (expected 120s from payments.confirmed_at -> accepted_at; Order 2 never accepted)`);
    assert(Number(p.on_time_ready_rate_pct) === 50, `on_time_ready_rate_pct = ${p.on_time_ready_rate_pct}% (expected 50%: delayed Order 3 counts late)`);
    assert(Number(p.average_rating_today) === 4, `average_rating_today = ${p.average_rating_today} (expected 4.0 from PUBLISHED reviews)`);
    assert(p.can_view_finance === true, 'OWNER has can_view_finance = true');
    assert(Number(p.food_sales_tzs) === 30000, `food_sales_tzs = ${p.food_sales_tzs} (expected 30,000; cancelled Order 2 = 0)`);
    assert(Number(p.mlohub_commission_tzs) === 3000, `mlohub_commission_tzs = ${p.mlohub_commission_tzs} (expected 3,000)`);
    assert(Number(p.refund_deductions_tzs) === 4000, `refund_deductions_tzs = ${p.refund_deductions_tzs} (expected 4,000; PLATFORM refund excluded)`);
    assert(Number(p.net_earnings_tzs) === 23000, `net_earnings_tzs = ${p.net_earnings_tzs} (expected 23,000 = 9,000 + 18,000 - 4,000)`);

    // -------------------------------------------------------------------------
    // TEST 2: Server earnings rows SUM === get_restaurant_financial_summary
    // -------------------------------------------------------------------------
    console.log('\nTEST 2: get_restaurant_earnings_rows reconciles to the shilling with summary');
    const dayFrom = `${todayEat}T00:00:00+03:00`;
    const nextDate = new Date(Date.parse(`${todayEat}T00:00:00Z`) + 24 * 3600 * 1000).toISOString().slice(0, 10);
    const dayTo = `${nextDate}T00:00:00+03:00`;

    const [sumRes, rowsRes] = await Promise.all([
      owner.client.rpc('get_restaurant_financial_summary', { p_restaurant_id: restId, p_from: dayFrom, p_to: dayTo }),
      owner.client.rpc('get_restaurant_earnings_rows', { p_restaurant_id: restId, p_from: dayFrom, p_to: dayTo }),
    ]);
    assert(!sumRes.error && !rowsRes.error, 'Summary and earnings rows RPCs both succeed for OWNER');
    const rows = (rowsRes.data || []) as any[];
    const sumFood = rows.reduce((acc, r) => acc + Number(r.food_sales_tzs), 0);
    const sumComm = rows.reduce((acc, r) => acc + Number(r.platform_commission_tzs), 0);
    const sumRef = rows.reduce((acc, r) => acc + Number(r.refund_deduction_tzs), 0);
    const sumNet = rows.reduce((acc, r) => acc + Number(r.net_payout_tzs), 0);

    assert(sumFood === Number(sumRes.data.gross_food_sales), `SUM(rows.food_sales) ${sumFood} === summary.gross_food_sales ${sumRes.data.gross_food_sales}`);
    assert(sumComm === Number(sumRes.data.platform_commission), `SUM(rows.commission) ${sumComm} === summary.platform_commission ${sumRes.data.platform_commission}`);
    assert(sumRef === Number(sumRes.data.refund_deductions), `SUM(rows.refunds) ${sumRef} === summary.refund_deductions ${sumRes.data.refund_deductions}`);
    assert(sumNet === Number(sumRes.data.restaurant_payable), `SUM(rows.net_payout) ${sumNet} === summary.restaurant_payable ${sumRes.data.restaurant_payable}`);

    const row2 = rows.find((r) => r.order_id === ord2);
    assert(row2?.is_cancelled === true && Number(row2?.net_payout_tzs) === 0, 'Cancelled order row reports net_payout_tzs = 0');

    // -------------------------------------------------------------------------
    // TEST 3: Who sees money (Manager WITH vs WITHOUT VIEW_FINANCE, Chef, Customer)
    // -------------------------------------------------------------------------
    console.log('\nTEST 3: Role & finance permission boundaries');
    const mgrFinPerf = await mgrFin.client.rpc('get_restaurant_daily_performance', { p_restaurant_id: restId, p_date: todayEat });
    assert(
      !mgrFinPerf.error && mgrFinPerf.data?.can_view_finance === true && Number(mgrFinPerf.data?.net_earnings_tzs) === 23000,
      'MANAGER with VIEW_FINANCE sees operational metrics AND money fields (23,000)'
    );

    const mgrNoFinPerf = await mgrNoFin.client.rpc('get_restaurant_daily_performance', { p_restaurant_id: restId, p_date: todayEat });
    assert(!mgrNoFinPerf.error && mgrNoFinPerf.data?.orders_count === 3, 'MANAGER without VIEW_FINANCE sees operational metrics (orders=3)');
    assert(
      mgrNoFinPerf.data?.can_view_finance === false &&
        mgrNoFinPerf.data?.food_sales_tzs === null &&
        mgrNoFinPerf.data?.mlohub_commission_tzs === null &&
        mgrNoFinPerf.data?.net_earnings_tzs === null,
      'MANAGER without VIEW_FINANCE (even with VIEW_EARNINGS) gets NULL for all money fields'
    );

    const mgrNoFinRows = await mgrNoFin.client.rpc('get_restaurant_earnings_rows', { p_restaurant_id: restId });
    assert(Boolean(mgrNoFinRows.error) && String(mgrNoFinRows.error?.message).includes('403'), 'MANAGER without VIEW_FINANCE rejected (403) from get_restaurant_earnings_rows');

    const chefPerf = await chef.client.rpc('get_restaurant_daily_performance', { p_restaurant_id: restId, p_date: todayEat });
    assert(Boolean(chefPerf.error) && String(chefPerf.error?.message).includes('403'), 'CHEF rejected (403) from get_restaurant_daily_performance');

    const chefFin = await chef.client.rpc('get_restaurant_financial_summary', { p_restaurant_id: restId });
    assert(Boolean(chefFin.error) && String(chefFin.error?.message).includes('403'), 'CHEF rejected (403) from get_restaurant_financial_summary');

    const chefRows = await chef.client.rpc('get_restaurant_earnings_rows', { p_restaurant_id: restId });
    assert(Boolean(chefRows.error) && String(chefRows.error?.message).includes('403'), 'CHEF rejected (403) from get_restaurant_earnings_rows');

    const custPerf = await cust.client.rpc('get_restaurant_daily_performance', { p_restaurant_id: restId, p_date: todayEat });
    assert(Boolean(custPerf.error) && String(custPerf.error?.message).includes('403'), 'CUSTOMER rejected (403) from get_restaurant_daily_performance');

    const helperAsOwner = await owner.client.rpc('_restaurant_daily_operations', { p_restaurant_id: restId, p_date: todayEat });
    assert(Boolean(helperAsOwner.error), '_restaurant_daily_operations is revoked from authenticated callers');

    // UI Role tabs & deep-link guard checks
    const chefTabs = getAllowedPortalTabs('CHEF');
    assert(chefTabs.length === 2 && chefTabs.includes('kitchen') && chefTabs.includes('orders'), `CHEF allowed tabs strictly kitchen + orders (${chefTabs.join(', ')})`);
    assert(resolveSafePortalTab('earnings', chefTabs) === 'kitchen', 'CHEF deep-link ?tab=earnings redirected to kitchen');
    const mgrTabs = getAllowedPortalTabs('MANAGER');
    assert(!mgrTabs.includes('earnings') && !mgrTabs.includes('staff'), 'MANAGER cannot open earnings or staff');
    assert(resolveSafePortalTab('earnings', mgrTabs) === 'overview', 'MANAGER deep-link ?tab=earnings redirected to overview');
    const ownerTabs = getAllowedPortalTabs('OWNER');
    assert(ownerTabs.includes('earnings') && ownerTabs.includes('staff'), 'OWNER can open earnings and staff');

    // CHEF sold-out-today permission check
    const tomorrowIso = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    const chefSoldOutOk = await chef.client.rpc('set_item_operational_availability_secure', {
      p_branch_id: branchId, p_menu_item_id: itemId, p_status: 'SOLD_OUT_TEMPORARILY', p_unavailable_until: tomorrowIso, p_reason: 'Sold out today',
    });
    assert(!chefSoldOutOk.error && chefSoldOutOk.data?.success === true, 'CHEF can mark dish SOLD_OUT_TEMPORARILY until next opening');

    const chefRestoreOk = await chef.client.rpc('set_item_operational_availability_secure', {
      p_branch_id: branchId, p_menu_item_id: itemId, p_status: 'IN_STOCK', p_unavailable_until: null, p_reason: null,
    });
    assert(!chefRestoreOk.error && chefRestoreOk.data?.success === true, 'CHEF can restore dish to IN_STOCK');

    const chefArchiveFail = await chef.client.rpc('set_item_operational_availability_secure', {
      p_branch_id: branchId, p_menu_item_id: itemId, p_status: 'ARCHIVED', p_unavailable_until: null, p_reason: null,
    });
    assert(Boolean(chefArchiveFail.error) && String(chefArchiveFail.error?.message).includes('403'), 'CHEF blocked (403) from ARCHIVED status');

    const chefPriceFail = await chef.client.rpc('update_branch_item_price_secure', {
      p_branch_id: branchId, p_menu_item_id: itemId, p_price_tzs: 12000,
    });
    assert(Boolean(chefPriceFail.error) && String(chefPriceFail.error?.message).includes('403'), 'CHEF blocked (403) from changing prices');

    const chefLimitFail = await chef.client.rpc('set_branch_items_daily_limits_secure', {
      p_branch_id: branchId, p_limits: [{ menu_item_id: itemId, daily_limit: 5 }],
    });
    assert(Boolean(chefLimitFail.error) && String(chefLimitFail.error?.message).includes('403'), 'CHEF blocked (403) from changing daily limits');

    // -------------------------------------------------------------------------
    // TEST 4: 21:00 Owner Summary Dispatcher (Push + In-App only, NO money, NO SMS)
    // -------------------------------------------------------------------------
    console.log('\nTEST 4: 21:00 owner summary dispatcher (no money, no SMS, deduped)');
    const dispatch1 = await admin.rpc('dispatch_daily_owner_summaries', { p_date: todayEat });
    assert(!dispatch1.error && dispatch1.data?.success === true, `dispatch_daily_owner_summaries succeeded (${JSON.stringify(dispatch1.data)})`);

    const dedupeKey = `daily_summary:${restId}:${todayEat}`;
    const { data: notifs } = await admin
      .from('notifications')
      .select('id, user_id, locale, message_sw, message_en, dedupe_key')
      .eq('dedupe_key', dedupeKey);
    assert((notifs || []).length === 1 && notifs![0].user_id === owner.id, 'Exactly 1 in-app notification sent ONLY to OWNER (not manager/chef)');
    assert(notifs![0].locale === 'sw', 'Owner notification uses profiles.language (sw)');
    assert(
      notifs![0].message_sw.includes('Leo: oda 3, umekosa 1, tathmini 4.0. Fungua MloHub uone mapato.') &&
        !notifs![0].message_sw.includes('23000') &&
        !notifs![0].message_sw.includes('30000') &&
        !notifs![0].message_sw.includes('TZS'),
      `Swahili summary carries counts only & NO money: "${notifs![0].message_sw}"`
    );

    const { data: dels } = await admin
      .from('notification_deliveries')
      .select('channel, rendered_body')
      .eq('notification_id', notifs![0].id);
    assert((dels || []).length === 1 && dels![0].channel === 'PUSH', 'Push delivery queued on PUSH channel');
    assert(!(dels || []).some((d: any) => d.channel === 'SMS'), 'ZERO SMS deliveries queued for daily summary');
    assert(
      !dels![0].rendered_body.includes('23000') && !dels![0].rendered_body.includes('TZS'),
      `Lock-screen push body contains NO money: "${dels![0].rendered_body}"`
    );

    // Re-run dispatcher -> idempotent via dedupe_key
    const dispatch2 = await admin.rpc('dispatch_daily_owner_summaries', { p_date: todayEat });
    assert(
      !dispatch2.error && dispatch2.data?.notifications_created === 0 && dispatch2.data?.pushes_queued === 0,
      'Re-running 21:00 dispatcher is idempotent (0 duplicate notifications or pushes)'
    );

    console.log(`\n✅ ALL ${passed} ASSERTIONS PASSED!\n`);
  } finally {
    await admin.from('notification_deliveries').delete().eq('user_id', createdUserIds[0] || '00000000-0000-0000-0000-000000000000');
    await admin.from('notifications').delete().eq('restaurant_id', restId);
    await admin.from('push_tokens').delete().eq('id', `pt_${suffix}`);
    await admin.from('reviews').delete().eq('restaurant_id', restId);
    await admin.from('refund_requests').delete().eq('restaurant_id', restId);
    await admin.from('order_financial_snapshots').delete().eq('restaurant_id', restId);
    await admin.from('payments').delete().eq('restaurant_id', restId);
    await admin.from('orders').delete().eq('restaurant_id', restId);
    await admin.from('branch_menu_items').delete().eq('branch_id', branchId);
    await admin.from('menu_items').delete().eq('restaurant_id', restId);
    await admin.from('restaurant_members').delete().eq('restaurant_id', restId);
    await admin.from('restaurant_branches').delete().eq('id', branchId);
    await admin.from('restaurants').delete().eq('id', restId);
    for (const uid of createdUserIds) {
      await admin.auth.admin.deleteUser(uid).catch(() => {});
    }
  }
}

main().catch((err) => {
  console.error('\n❌ TEST SUITE FAILED:', err);
  process.exit(1);
});
