import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { formatBranchUnavailableMessage, translateCheckoutError } from '../utils/branchOrderErrors';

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
  console.log('\n================================================================');
  console.log('⏱️  MLOHUB ACCEPT DEADLINE, AUTO-CANCEL, AUTO-PAUSE & HOURS SUITE');
  console.log('================================================================\n');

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

  // Report branches with no hours configured anywhere
  const { data: allBranches } = await admin
    .from('restaurant_branches')
    .select('id, name, opening_hours')
    .eq('is_active', true);
  const { data: allBoh } = await admin.from('branch_operating_hours').select('branch_id');
  const bohBranchSet = new Set((allBoh || []).map((r: any) => r.branch_id));
  const noHoursBranches = (allBranches || []).filter((b: any) => {
    const hasBoh = bohBranchSet.has(b.id);
    const oh = b.opening_hours;
    const hasLegacy =
      oh &&
      typeof oh === 'object' &&
      (Boolean(String(oh.mon_fri || '').trim()) || Boolean(String(oh.sat_sun || '').trim()));
    return !hasBoh && !hasLegacy;
  });
  console.log(
    `📊 Active branches with NO hours configured anywhere: ${noHoursBranches.length} / ${(allBranches || []).length}\n`
  );

  // Save original operational settings and set 3-minute timeout for test
  const { data: origSettings } = await admin
    .from('platform_operational_settings')
    .select('accept_timeout_minutes, auto_pause_after_missed')
    .eq('id', true)
    .single();

  await admin
    .from('platform_operational_settings')
    .update({ accept_timeout_minutes: 3, auto_pause_after_missed: 2 })
    .eq('id', true);

  const suffix = crypto.randomBytes(4).toString('hex');
  const pass = 'TestPassword123!@#';
  const custEmail = `ad_cust_${suffix}@mlohub.test`;
  const ownerEmail = `ad_owner_${suffix}@mlohub.test`;
  const custPhone = `+25571${Math.floor(1000000 + Math.random() * 9000000)}`;
  const ownerPhone = `+25578${Math.floor(1000000 + Math.random() * 9000000)}`;

  try {
    // 1. Provision test users
    const { data: uC, error: eC } = await admin.auth.admin.createUser({
      email: custEmail,
      password: pass,
      email_confirm: true,
      user_metadata: { full_name: 'Deadline Customer', phone: custPhone, role: 'CUSTOMER' },
    });
    if (eC || !uC.user) throw new Error(`Create customer failed: ${eC?.message}`);
    const custId = uC.user.id;

    const { data: uO, error: eO } = await admin.auth.admin.createUser({
      email: ownerEmail,
      password: pass,
      email_confirm: true,
      user_metadata: { full_name: 'Deadline Owner', phone: ownerPhone, role: 'RESTAURANT_OWNER' },
    });
    if (eO || !uO.user) throw new Error(`Create owner failed: ${eO?.message}`);
    const ownerId = uO.user.id;

    const { error: profErr } = await admin.from('profiles').upsert([
      { id: custId, email: custEmail, full_name: 'Deadline Customer', phone: custPhone, role: 'CUSTOMER', roles: ['CUSTOMER'], is_phone_verified: true, language: 'en' },
      { id: ownerId, email: ownerEmail, full_name: 'Deadline Owner', phone: ownerPhone, role: 'RESTAURANT_OWNER', roles: ['RESTAURANT_OWNER'], is_phone_verified: true, language: 'sw' },
    ]);
    if (profErr) throw new Error(`Profiles upsert failed: ${profErr.message}`);

    const restId = `rest_ad_${suffix}`;
    const branchId = crypto.randomUUID();
    const itemId = `item_ad_${suffix}`;
    const sixtyDaysAgo = new Date(Date.now() - 60 * 24 * 3600 * 1000).toISOString();

    await admin.from('restaurants').insert({
      id: restId,
      name: `Mama Amina Kitchen ${suffix}`,
      slug: `mama-amina-kitchen-${suffix}`,
      cuisine: 'Swahili',
      address: 'Mikocheni, Dar es Salaam',
      owner_id: ownerId,
      is_active: true,
      is_verified: true,
      verification_status: 'VERIFIED',
      is_open: true,
      created_at: sixtyDaysAgo,
      launched_at: sixtyDaysAgo,
    });

    // Branch intentionally starts with NO operating hours anywhere (tests unconfigured = open!)
    const { error: brErr } = await admin.from('restaurant_branches').insert({
      id: branchId,
      restaurant_id: restId,
      name: 'Mikocheni Main',
      address: 'Mikocheni',
      region: 'Dar es Salaam',
      phone: ownerPhone,
      is_active: true,
      operational_mode: 'OPEN',
      opening_hours: null,
    });
    if (brErr) throw new Error(`Branch insert failed: ${brErr.message}`);

    await admin.from('restaurant_members').insert({
      user_id: ownerId,
      restaurant_id: restId,
      role: 'OWNER',
      permissions: ['ALL'],
      is_primary_owner: true,
      is_active: true,
      status: 'ACTIVE',
    });

    await admin.from('menu_items').insert({
      id: itemId,
      restaurant_id: restId,
      name_en: 'Pilau Nyama',
      name_sw: 'Pilau Nyama',
      price_tzs: 12000,
      is_available: true,
      is_archived: false,
      stock_status: 'IN_STOCK',
    });

    // Sign in customer & owner clients
    const custClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
    const { error: scErr } = await custClient.auth.signInWithPassword({ email: custEmail, password: pass });
    if (scErr) throw new Error(`Customer login failed: ${scErr.message}`);

    const ownerClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
    const { error: soErr } = await ownerClient.auth.signInWithPassword({ email: ownerEmail, password: pass });
    if (soErr) throw new Error(`Owner login failed: ${soErr.message}`);

    // Helper: create & capture a Takeaway 12,000 order (no delivery quote needed)
    const createAndPayOrder = async (tag: string) => {
      const { data: ordRes, error: ordErr } = await custClient.rpc('create_order_secure', {
        p_branch_id: branchId,
        p_items: [{ menu_item_id: itemId, quantity: 1 }],
        p_fulfillment_type: 'Takeaway',
        p_delivery_address: null,
        p_special_instructions: null,
        p_delivery_zone_id: null,
        p_delivery_quote_id: null,
      });
      if (ordErr || !ordRes?.order_id) {
        throw new Error(`create_order_secure(${tag}) failed: ${ordErr?.message || JSON.stringify(ordRes)}`);
      }
      const orderId = ordRes.order_id as string;
      const totalTzs = Number(ordRes.total_tzs);
      const paymentId = `pay_ad_${tag}_${suffix}`;
      const merchRef = `MLO_AD_${tag}_${suffix}`;

      const { error: pErr } = await admin.from('payments').insert({
        id: paymentId,
        order_id: orderId,
        user_id: custId,
        restaurant_id: restId,
        amount_tzs: totalTzs,
        net_restaurant_payout_tzs: Math.round(totalTzs * 0.95),
        phone_number: custPhone,
        payment_method: 'M_PESA',
        provider: 'sandbox',
        merchant_reference: merchRef,
        status: 'PENDING',
      });
      if (pErr) throw new Error(`Payment insert(${tag}) failed: ${pErr.message}`);

      const { data: capRes, error: capErr } = await admin.rpc('confirm_payment_webhook_rpc', {
        p_merchant_reference: merchRef,
        p_gateway_reference: `GW_AD_${tag}_${suffix}`,
        p_provider: 'sandbox',
        p_collected_amount: totalTzs,
        p_event_id: `evt_ad_${tag}_${suffix}`,
        p_raw_payload: { currency: 'TZS', tag },
      });
      if (capErr || !capRes?.success) {
        throw new Error(`confirm_payment_webhook_rpc(${tag}) failed: ${capErr?.message || JSON.stringify(capRes)}`);
      }
      return { orderId, paymentId, merchRef, totalTzs };
    };

    // =========================================================================
    // TEST (a): Paid order unaccepted -> auto-cancel SYSTEM, refund, notify, 0 payout
    // =========================================================================
    console.log('--- TEST (a): Paid Order Unaccepted -> SYSTEM Auto-Cancel, Refund & 0 Payout ---');
    const orderA = await createAndPayOrder('a');

    const { data: ordABefore } = await admin
      .from('orders')
      .select('accept_by_at, payment_status, status')
      .eq('id', orderA.orderId)
      .single();
    assert(Boolean(ordABefore?.accept_by_at), `orders.accept_by_at set on payment capture (${ordABefore?.accept_by_at})`);

    // Replaying webhook idempotently must NOT reset accept_by_at
    await admin.rpc('confirm_payment_webhook_rpc', {
      p_merchant_reference: orderA.merchRef,
      p_gateway_reference: `GW_AD_a_${suffix}`,
      p_provider: 'sandbox',
      p_collected_amount: orderA.totalTzs,
      p_event_id: `evt_ad_a_dup_${suffix}`,
      p_raw_payload: { currency: 'TZS' },
    });
    const { data: ordAReplay } = await admin
      .from('orders')
      .select('accept_by_at')
      .eq('id', orderA.orderId)
      .single();
    assert(ordAReplay?.accept_by_at === ordABefore?.accept_by_at, 'accept_by_at is NEVER reset on webhook replay');

    // Simulate 3 minutes elapsed by moving accept_by_at into the past
    await admin
      .from('orders')
      .update({ accept_by_at: new Date(Date.now() - 15 * 1000).toISOString() })
      .eq('id', orderA.orderId);

    const { data: cronResA, error: cronErrA } = await admin.rpc('auto_cancel_unaccepted_orders');
    assert(cronErrA === null && cronResA?.success === true, `auto_cancel_unaccepted_orders ran cleanly`);
    assert(
      Array.isArray(cronResA?.cancelled_order_ids) && cronResA.cancelled_order_ids.includes(orderA.orderId),
      `Order A cancelled by cron`
    );

    const { data: ordAAfter } = await admin
      .from('orders')
      .select('status, cancellation_source, cancellation_reason')
      .eq('id', orderA.orderId)
      .single();
    assert(ordAAfter?.status === 'CANCELLED', 'Order A status is CANCELLED');
    assert(ordAAfter?.cancellation_source === 'SYSTEM', `Order A cancellation_source is SYSTEM (got ${ordAAfter?.cancellation_source})`);
    assert(ordAAfter?.cancellation_reason === 'NOT_ACCEPTED_IN_TIME', 'Order A cancellation_reason is NOT_ACCEPTED_IN_TIME');

    const { data: rrA } = await admin
      .from('refund_requests')
      .select('id, requested_amount_tzs, responsibility, reason_code, status')
      .eq('order_id', orderA.orderId)
      .single();
    assert(Boolean(rrA) && rrA.requested_amount_tzs === orderA.totalTzs, `Full refund requested (${rrA?.requested_amount_tzs} TZS)`);
    assert(rrA.responsibility === 'PLATFORM', `SYSTEM auto-cancel refund responsibility is PLATFORM (got ${rrA.responsibility})`);

    const { data: outboxA } = await admin
      .from('notification_event_outbox')
      .select('event_type, payload')
      .eq('aggregate_id', orderA.orderId)
      .eq('event_type', 'ORDER_CANCELLED')
      .limit(1);
    assert(
      Boolean(outboxA && outboxA.length > 0 && outboxA[0].payload?.cancellation_reason === 'NOT_ACCEPTED_IN_TIME'),
      'Customer ORDER_CANCELLED event emitted with NOT_ACCEPTED_IN_TIME'
    );

    const { data: summaryA } = await admin.rpc('get_restaurant_financial_summary', { p_restaurant_id: restId });
    assert(
      Number(summaryA?.restaurant_payable || 0) === 0 && Number(summaryA?.gross_food_sales || 0) === 0,
      `Restaurant payout summary unchanged (payable=${summaryA?.restaurant_payable}, gross=${summaryA?.gross_food_sales})`
    );

    const { data: brAfterA } = await admin
      .from('restaurant_branches')
      .select('operational_mode, consecutive_missed_orders')
      .eq('id', branchId)
      .single();
    assert(
      brAfterA?.consecutive_missed_orders === 1 && brAfterA?.operational_mode === 'OPEN',
      'After 1st missed order while OPEN: consecutive_missed_orders=1 and branch still OPEN'
    );

    // =========================================================================
    // TEST (b): Manual pause does NOT count miss; 2 misses in a row auto-pause; resume resets
    // =========================================================================
    console.log('\n--- TEST (b): Manual-Pause Non-Count, 2 Missed Auto-Pause & One-Tap Resume ---');
    // Create order B0 while OPEN, then manually pause branch BEFORE timeout
    const orderManualPause = await createAndPayOrder('mp');
    await ownerClient.rpc('set_branch_operational_mode_secure', {
      p_branch_id: branchId,
      p_mode: 'PAUSED',
      p_pause_reason: 'Manual break',
    });
    await admin
      .from('orders')
      .update({ accept_by_at: new Date(Date.now() - 15 * 1000).toISOString() })
      .eq('id', orderManualPause.orderId);
    await admin.rpc('auto_cancel_unaccepted_orders');

    const { data: mpOrderAfter } = await admin.from('orders').select('status, cancellation_source').eq('id', orderManualPause.orderId).single();
    const { data: mpBranchAfter } = await admin
      .from('restaurant_branches')
      .select('operational_mode, pause_reason, consecutive_missed_orders')
      .eq('id', branchId)
      .single();
    assert(mpOrderAfter?.status === 'CANCELLED' && mpOrderAfter?.cancellation_source === 'SYSTEM', 'Order timed out while manually paused still gets cancelled & refunded');
    assert(
      mpBranchAfter?.consecutive_missed_orders === 1 && mpBranchAfter?.pause_reason === 'Manual break',
      `Manual-paused branch timeout does NOT increment consecutive_missed_orders (stayed ${mpBranchAfter?.consecutive_missed_orders})`
    );

    // Resume branch -> resets consecutive_missed_orders to 0
    await ownerClient.rpc('set_branch_operational_mode_secure', {
      p_branch_id: branchId,
      p_mode: 'OPEN',
    });
    const { data: brResumed0 } = await admin.from('restaurant_branches').select('consecutive_missed_orders').eq('id', branchId).single();
    assert(brResumed0?.consecutive_missed_orders === 0, 'Resuming branch resets consecutive_missed_orders to 0');

    // Now miss 2 orders in a row while OPEN -> auto-pauses branch!
    const orderM1 = await createAndPayOrder('m1');
    const orderM2 = await createAndPayOrder('m2');
    await admin
      .from('orders')
      .update({ accept_by_at: new Date(Date.now() - 20 * 1000).toISOString() })
      .in('id', [orderM1.orderId, orderM2.orderId]);

    const { data: cronResB } = await admin.rpc('auto_cancel_unaccepted_orders');
    const { data: brAutoPaused } = await admin
      .from('restaurant_branches')
      .select('operational_mode, pause_reason, consecutive_missed_orders')
      .eq('id', branchId)
      .single();
    assert(
      brAutoPaused?.operational_mode === 'PAUSED' &&
        brAutoPaused?.pause_reason === 'MISSED_ORDERS' &&
        brAutoPaused?.consecutive_missed_orders === 2,
      `2 missed orders in a row auto-paused branch (mode=${brAutoPaused?.operational_mode}, reason=${brAutoPaused?.pause_reason}, count=${brAutoPaused?.consecutive_missed_orders})`
    );
    assert(
      Array.isArray(cronResB?.paused_branch_ids) && cronResB.paused_branch_ids.includes(branchId),
      'auto_cancel_unaccepted_orders returned paused branch ID'
    );

    const { data: pauseEvt } = await admin
      .from('notification_event_outbox')
      .select('event_type, payload')
      .eq('aggregate_id', branchId)
      .eq('event_type', 'BRANCH_AUTO_PAUSED')
      .limit(1);
    assert(Boolean(pauseEvt && pauseEvt.length > 0), 'BRANCH_AUTO_PAUSED notification event emitted for owner push/SMS');

    // =========================================================================
    // TEST (c): Paused, Closed, Unconfigured Hours, Outside Hours, Overnight & BUSY
    // =========================================================================
    console.log('\n--- TEST (c): Paused, Closed, Opening Hours (Overnight & Unconfigured) & BUSY ---');
    // Currently auto-paused -> create_order_secure must reject with BRANCH_NOT_ACCEPTING_ORDERS
    const { error: pausedOrderErr } = await custClient.rpc('create_order_secure', {
      p_branch_id: branchId,
      p_items: [{ menu_item_id: itemId, quantity: 1 }],
      p_fulfillment_type: 'Takeaway',
      p_delivery_address: null,
      p_special_instructions: null,
      p_delivery_zone_id: null,
      p_delivery_quote_id: null,
    });
    assert(
      Boolean(pausedOrderErr?.message?.includes('BRANCH_NOT_ACCEPTING_ORDERS')),
      `Paused branch rejects create_order_secure with BRANCH_NOT_ACCEPTING_ORDERS`
    );

    // Friendly bilingual customer copy helper check
    const friendlyEn = translateCheckoutError(pausedOrderErr, 'Mama Amina', 'en');
    const friendlySw = translateCheckoutError(pausedOrderErr, 'Mama Amina', 'sw');
    assert(friendlyEn === "Mama Amina isn't taking orders right now.", `Friendly EN copy: "${friendlyEn}"`);
    assert(friendlySw === 'Mama Amina hapokei maagizo kwa sasa.', `Friendly SW copy: "${friendlySw}"`);

    // Resume via one-tap RPC -> OPEN + count reset
    const { error: resumeErr } = await ownerClient.rpc('set_branch_operational_mode_secure', {
      p_branch_id: branchId,
      p_mode: 'OPEN',
    });
    assert(resumeErr === null, 'Owner resumed branch cleanly');

    // Unconfigured hours = open (already verified via createAndPayOrder, explicitly verify helper)
    const { data: uncfgOpen } = await admin.rpc('is_branch_within_opening_hours', {
      p_branch_id: branchId,
      p_fulfillment_type: 'Delivery',
    });
    assert(uncfgOpen === true, 'Branch with NO hours configured anywhere returns TRUE (open)');

    // BUSY branch still accepts orders
    await ownerClient.rpc('set_branch_operational_mode_secure', {
      p_branch_id: branchId,
      p_mode: 'BUSY',
      p_busy_delay_minutes: 15,
    });
    const { data: busyOrd, error: busyErr } = await custClient.rpc('create_order_secure', {
      p_branch_id: branchId,
      p_items: [{ menu_item_id: itemId, quantity: 1 }],
      p_fulfillment_type: 'Takeaway',
      p_delivery_address: null,
      p_special_instructions: null,
      p_delivery_zone_id: null,
      p_delivery_quote_id: null,
    });
    assert(busyErr === null && Boolean(busyOrd?.order_id), 'BUSY branch still accepts create_order_secure');

    // CLOSED branch rejects with BRANCH_NOT_ACCEPTING_ORDERS
    await ownerClient.rpc('set_branch_operational_mode_secure', {
      p_branch_id: branchId,
      p_mode: 'CLOSED',
    });
    const { error: closedModeErr } = await custClient.rpc('create_order_secure', {
      p_branch_id: branchId,
      p_items: [{ menu_item_id: itemId, quantity: 1 }],
      p_fulfillment_type: 'Takeaway',
      p_delivery_address: null,
      p_special_instructions: null,
      p_delivery_zone_id: null,
      p_delivery_quote_id: null,
    });
    assert(
      Boolean(closedModeErr?.message?.includes('BRANCH_NOT_ACCEPTING_ORDERS')),
      'CLOSED branch rejects create_order_secure with BRANCH_NOT_ACCEPTING_ORDERS'
    );

    // Set OPEN + configure PICKUP hours closed every day -> both Takeaway & Delivery (via PICKUP fallback) reject with BRANCH_CLOSED_NOW
    await ownerClient.rpc('set_branch_operational_mode_secure', {
      p_branch_id: branchId,
      p_mode: 'OPEN',
    });
    await admin.from('branch_operating_hours').insert(
      [0, 1, 2, 3, 4, 5, 6].map((dow) => ({
        branch_id: branchId,
        day_of_week: dow,
        service_type: 'PICKUP',
        opens_at: '09:00:00',
        closes_at: '10:00:00',
        is_closed: true,
      }))
    );
    const { error: outsideHoursErr } = await custClient.rpc('create_order_secure', {
      p_branch_id: branchId,
      p_items: [{ menu_item_id: itemId, quantity: 1 }],
      p_fulfillment_type: 'Takeaway',
      p_delivery_address: null,
      p_special_instructions: null,
      p_delivery_zone_id: null,
      p_delivery_quote_id: null,
    });
    assert(
      Boolean(outsideHoursErr?.message?.includes('BRANCH_CLOSED_NOW')),
      'Branch outside opening hours rejects create_order_secure with BRANCH_CLOSED_NOW'
    );

    // Overnight shift check (22:00 - 02:00 EAT): open at 01:00 EAT, closed at 03:00 EAT, Delivery falls back to PICKUP
    await admin.from('branch_operating_hours').delete().eq('branch_id', branchId);
    await admin.from('branch_operating_hours').insert(
      [0, 1, 2, 3, 4, 5, 6].map((dow) => ({
        branch_id: branchId,
        day_of_week: dow,
        service_type: 'PICKUP',
        opens_at: '22:00:00',
        closes_at: '02:00:00',
        is_closed: false,
      }))
    );
    // 2026-12-01T22:00:00Z = 2026-12-02 01:00 EAT (inside overnight 22:00-02:00)
    const { data: overnightIn } = await admin.rpc('is_branch_within_opening_hours', {
      p_branch_id: branchId,
      p_fulfillment_type: 'Delivery',
      p_at: '2026-12-01T22:00:00Z',
    });
    // 2026-12-02T00:00:00Z = 2026-12-02 03:00 EAT (outside overnight 22:00-02:00)
    const { data: overnightOut } = await admin.rpc('is_branch_within_opening_hours', {
      p_branch_id: branchId,
      p_fulfillment_type: 'Delivery',
      p_at: '2026-12-02T00:00:00Z',
    });
    assert(overnightIn === true, 'Overnight shift (22:00-02:00 EAT) is OPEN at 01:00 EAT (with Delivery->PICKUP fallback)');
    assert(overnightOut === false, 'Overnight shift (22:00-02:00 EAT) is CLOSED at 03:00 EAT');

    // Clear hours again so test (d) can place orders at any time of day
    await admin.from('branch_operating_hours').delete().eq('branch_id', branchId);

    // =========================================================================
    // TEST (d): Order accepted at 2:59 is NEVER cancelled + concurrent SKIP LOCKED race test
    // =========================================================================
    console.log('\n--- TEST (d): Accepted at 2:59 & Concurrent FOR UPDATE SKIP LOCKED Race Test ---');
    const order259 = await createAndPayOrder('259');
    // Move accept_by_at to 1 second in the future (2:59 elapsed), accept immediately
    await admin
      .from('orders')
      .update({ accept_by_at: new Date(Date.now() + 1000).toISOString() })
      .eq('id', order259.orderId);
    const { data: accRes, error: accErr } = await ownerClient.rpc('transition_restaurant_order', {
      p_order_id: order259.orderId,
      p_next_status: 'ACCEPTED',
      p_actor_user_id: ownerId,
      p_estimated_prep_minutes: 20,
    });
    assert(accErr === null && accRes?.success === true, 'Order accepted at 2:59 cleanly');

    // Even after deadline passes, cron never cancels an ACCEPTED order
    await admin
      .from('orders')
      .update({ accept_by_at: new Date(Date.now() - 5000).toISOString() })
      .eq('id', order259.orderId);
    await admin.rpc('auto_cancel_unaccepted_orders');
    const { data: ord259After } = await admin.from('orders').select('status').eq('id', order259.orderId).single();
    assert(ord259After?.status === 'ACCEPTED', 'Accepted order at 2:59 is NEVER cancelled by cron');

    // Concurrent race test: fire accept + auto_cancel_unaccepted_orders simultaneously
    const orderRace = await createAndPayOrder('race');
    await admin
      .from('orders')
      .update({ accept_by_at: new Date(Date.now() - 1000).toISOString() })
      .eq('id', orderRace.orderId);

    const [raceAccept, raceCron] = await Promise.all([
      ownerClient.rpc('transition_restaurant_order', {
        p_order_id: orderRace.orderId,
        p_next_status: 'ACCEPTED',
        p_actor_user_id: ownerId,
        p_estimated_prep_minutes: 20,
      }),
      admin.rpc('auto_cancel_unaccepted_orders'),
    ]);

    const { data: raceFinal } = await admin.from('orders').select('status, cancellation_source').eq('id', orderRace.orderId).single();
    const { data: raceRefunds } = await admin.from('refund_requests').select('id').eq('order_id', orderRace.orderId);
    const refundCount = (raceRefunds || []).length;

    const validAcceptedOutcome = raceFinal?.status === 'ACCEPTED' && refundCount === 0;
    const validCancelledOutcome =
      raceFinal?.status === 'CANCELLED' &&
      raceFinal?.cancellation_source === 'SYSTEM' &&
      refundCount === 1;
    assert(
      validAcceptedOutcome || validCancelledOutcome,
      `Concurrent race resolved atomically (final=${raceFinal?.status}, refunds=${refundCount}, acceptErr=${raceAccept.error?.message || 'none'}, cronOk=${raceCron.error === null})`
    );

    const friendlyClosed = formatBranchUnavailableMessage({ restaurantName: 'Mama Amina', language: 'en', errorCode: 'BRANCH_CLOSED_NOW' });
    assert(friendlyClosed.includes('Mama Amina'), `Friendly closed message verified: "${friendlyClosed}"`);

    console.log('\n================================================================');
    console.log(`🎉 ALL ACCEPT DEADLINE & AUTO-PAUSE TESTS PASSED! (${passed} assertions, 0 failures)`);
    console.log('================================================================\n');
  } finally {
    // Restore original platform settings cleanly
    if (origSettings) {
      await admin
        .from('platform_operational_settings')
        .update({
          accept_timeout_minutes: origSettings.accept_timeout_minutes,
          auto_pause_after_missed: origSettings.auto_pause_after_missed,
        })
        .eq('id', true);
    }
  }
}

main().catch((err) => {
  console.error('\n❌ Suite failed:', err);
  process.exit(1);
});
