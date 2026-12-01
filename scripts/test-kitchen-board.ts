import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  getHonestKitchenTimer,
  getReadyUnlockRemainingSeconds,
  computeDefaultPrepMinutes,
} from '../utils/kitchenTimers';
import { buildKitchenTicketHtml } from '../utils/kitchenTicketHtml';
import { Order } from '../types/domain';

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

function testPureTimersAndTickets() {
  console.log('--- PART 1: Honest Timers, Prep Default Clamp & 80mm Ticket Privacy ---');
  const now = Date.now();

  const onTime = getHonestKitchenTimer(
    { createdAt: new Date(now - 25 * 60000).toISOString(), estimatedReadyAt: new Date(now + 6 * 60000).toISOString() },
    now
  );
  assert(onTime.category === 'NORMAL' && !onTime.isOverdue, 'Green (NORMAL) when >3 min left to estimated_ready_at (even if created 25m ago)');

  const dueSoon = getHonestKitchenTimer(
    { createdAt: new Date(now - 5 * 60000).toISOString(), estimatedReadyAt: new Date(now + 120 * 1000).toISOString() },
    now
  );
  assert(dueSoon.category === 'ATTENTION' && !dueSoon.isOverdue, 'Amber (ATTENTION) in the last 3 minutes before estimated_ready_at');

  const late = getHonestKitchenTimer(
    { createdAt: new Date(now - 10 * 60000).toISOString(), estimatedReadyAt: new Date(now - 90 * 1000).toISOString() },
    now
  );
  assert(late.category === 'LATE' && late.isOverdue && late.formattedCountdown.startsWith('+'), `Red (LATE) past estimated_ready_at (${late.formattedCountdown})`);

  const lockNull = getReadyUnlockRemainingSeconds(null, now);
  const lock1m = getReadyUnlockRemainingSeconds(new Date(now - 60 * 1000).toISOString(), now);
  const lock4m = getReadyUnlockRemainingSeconds(new Date(now - 240 * 1000).toISOString(), now);
  assert(lockNull === 180 && lock1m === 120 && lock4m === 0, 'Honest Ready 3-minute unlock helper works (null=180s, 1m=120s, 4m=0s)');

  const defaultNormal = computeDefaultPrepMinutes({
    basePrepMinutes: 20,
    minPrepMinutes: 15,
    maxPrepMinutes: 45,
    operationalMode: 'OPEN',
    busyDelayMinutes: 0,
  }, now);
  const defaultBusy = computeDefaultPrepMinutes({
    basePrepMinutes: 20,
    minPrepMinutes: 15,
    maxPrepMinutes: 45,
    operationalMode: 'BUSY',
    busyDelayMinutes: 15,
    busyUntil: new Date(now + 30 * 60000).toISOString(),
  }, now);
  const defaultClamped = computeDefaultPrepMinutes({
    basePrepMinutes: 35,
    minPrepMinutes: 15,
    maxPrepMinutes: 45,
    operationalMode: 'BUSY',
    busyDelayMinutes: 20,
    busyUntil: new Date(now + 30 * 60000).toISOString(),
  }, now);
  assert(defaultNormal === 20 && defaultBusy === 35 && defaultClamped === 45, 'Default prep = clamp(base + busy_delay, min, max)');

  const sampleTakeaway: Order = {
    id: 'ord_tkt_1',
    orderNumber: 'MLO-261201-7B9K',
    customerId: 'u1',
    restaurantId: 'r1',
    status: 'ACCEPTED',
    paymentStatus: 'SUCCESS',
    subtotalTzs: 12000,
    serviceFeeTzs: 0,
    deliveryFeeTzs: 0,
    totalTzs: 12000,
    currency: 'TZS',
    fulfillmentType: 'Takeaway',
    deliveryAddress: 'Plot 42 Mikocheni Secret Street',
    specialInstructions: 'No onions please',
    items: [
      {
        id: 'i1',
        orderId: 'ord_tkt_1',
        menuItemId: 'm1',
        itemNameSnapshot: 'Pilau Nyama',
        priceSnapshot: 12000,
        quantity: 2,
        subtotal: 24000,
        specialNotes: 'Extra spicy',
        selectedModifiers: [{ option_name: 'Kachumbari' }] as any,
      },
    ],
    createdAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
  };
  const taHtml = buildKitchenTicketHtml(sampleTakeaway, 'Mama Amina', 'en');
  assert(taHtml.includes('size: 80mm auto'), 'Ticket HTML uses 80mm thermal paper CSS');
  assert(taHtml.includes('7B9K') && taHtml.includes('Pilau Nyama') && taHtml.includes('Kachumbari') && taHtml.includes('No onions please'), 'Ticket HTML contains short code, items, modifiers, and notes');
  assert(!taHtml.includes('Plot 42 Mikocheni Secret Street'), 'Takeaway kitchen ticket omits delivery address');

  const delHtml = buildKitchenTicketHtml({ ...sampleTakeaway, fulfillmentType: 'Delivery' }, 'Mama Amina', 'en');
  assert(delHtml.includes('Plot 42 Mikocheni Secret Street'), 'Delivery ticket includes delivery address');
  assert(!delHtml.includes('+255'), 'Delivery ticket NEVER prints customer phone');
}

async function testLocalDatabaseFlows() {
  console.log('\n--- PART 2: Local DB Prep Time, Busy Auto-Off, Delay-From-Now & Honest Ready ---');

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
  const custEmail = `kb_cust_${suffix}@mlohub.test`;
  const ownerEmail = `kb_owner_${suffix}@mlohub.test`;
  const chefEmail = `kb_chef_${suffix}@mlohub.test`;
  const custPhone = `+25571${Math.floor(1000000 + Math.random() * 9000000)}`;
  const ownerPhone = `+25578${Math.floor(1000000 + Math.random() * 9000000)}`;
  const chefPhone = `+25575${Math.floor(1000000 + Math.random() * 9000000)}`;

  const createTestUser = async (email: string, name: string, phone: string, role: string) => {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: pass,
      email_confirm: true,
      user_metadata: { full_name: name, phone, role },
    });
    if (error || !data.user) throw new Error(`Create user ${email} failed: ${error?.message}`);
    await admin.from('profiles').upsert({
      id: data.user.id,
      email,
      full_name: name,
      phone,
      role,
      roles: [role],
      is_phone_verified: true,
      language: 'en',
    });
    return data.user.id;
  };

  const custId = await createTestUser(custEmail, 'Kitchen Cust', custPhone, 'CUSTOMER');
  const ownerId = await createTestUser(ownerEmail, 'Kitchen Owner', ownerPhone, 'RESTAURANT_OWNER');
  const chefId = await createTestUser(chefEmail, 'Kitchen Chef', chefPhone, 'CUSTOMER');

  const restId = `rest_kb_${suffix}`;
  const branchId = crypto.randomUUID();
  const itemId = `item_kb_${suffix}`;

  await admin.from('restaurants').insert({
    id: restId,
    name: `Kitchen Board Grill ${suffix}`,
    slug: `kitchen-board-grill-${suffix}`,
    cuisine: 'Grill',
    address: 'Mikocheni',
    owner_id: ownerId,
    is_active: true,
    is_verified: true,
    verification_status: 'VERIFIED',
    is_open: true,
  });

  await admin.from('restaurant_branches').insert({
    id: branchId,
    restaurant_id: restId,
    name: 'Main Kitchen',
    address: 'Mikocheni',
    region: 'Dar es Salaam',
    phone: ownerPhone,
    is_active: true,
    operational_mode: 'OPEN',
    base_prep_minutes: 20,
    min_prep_minutes: 10,
    max_prep_minutes: 45,
    busy_delay_minutes: 0,
  });

  await admin.from('restaurant_members').insert([
    { user_id: ownerId, restaurant_id: restId, role: 'OWNER', permissions: ['ALL'], is_primary_owner: true, is_active: true, status: 'ACTIVE' },
    { user_id: chefId, restaurant_id: restId, role: 'CHEF', permissions: ['MANAGE_ORDERS', 'VIEW_ORDERS'], is_primary_owner: false, is_active: true, status: 'ACTIVE' },
  ]);

  await admin.from('menu_items').insert({
    id: itemId,
    restaurant_id: restId,
    name_en: 'Mishkaki Plate',
    name_sw: 'Mishkaki',
    price_tzs: 12000,
    is_available: true,
    is_archived: false,
    stock_status: 'IN_STOCK',
  });

  const signClient = async (email: string) => {
    const c = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
    const { error } = await c.auth.signInWithPassword({ email, password: pass });
    if (error) throw new Error(`Login ${email} failed: ${error.message}`);
    return c;
  };

  const custClient = await signClient(custEmail);
  const ownerClient = await signClient(ownerEmail);
  const chefClient = await signClient(chefEmail);

  // Create & pay Delivery order directly (with 20 min delivery duration)
  const orderId = `ord_kb_${suffix}`;
  await admin.from('orders').insert({
    id: orderId,
    order_number: `MLO-KB-${suffix.toUpperCase()}`,
    user_id: custId,
    restaurant_id: restId,
    branch_id: branchId,
    status: 'PENDING',
    payment_status: 'SUCCESS',
    subtotal_tzs: 12000,
    service_fee_tzs: 500,
    delivery_fee_tzs: 0,
    total_tzs: 12500,
    dining_option: 'Delivery',
    delivery_duration_seconds: 1200, // 20 min delivery
  });
  await admin.from('payments').insert({
    id: `pay_kb_${suffix}`,
    order_id: orderId,
    user_id: custId,
    restaurant_id: restId,
    amount_tzs: 12500,
    net_restaurant_payout_tzs: 11040,
    phone_number: custPhone,
    payment_method: 'M_PESA',
    provider: 'sandbox',
    status: 'SUCCESS',
    paid_at: new Date().toISOString(),
  });

  // 1. Accept with 20 min -> sets estimated_ready_at (~20m) and promised_at (~40m for Delivery)
  const beforeAcceptMs = Date.now();
  const { data: accRes, error: accErr } = await ownerClient.rpc('transition_restaurant_order', {
    p_order_id: orderId,
    p_next_status: 'ACCEPTED',
    p_actor_user_id: ownerId,
    p_estimated_prep_minutes: 20,
  });
  assert(accErr === null && accRes?.success === true, `Accepted order with 20 min prep`);
  const estReadyMs = new Date(accRes.estimated_ready_at).getTime();
  const promisedMs = new Date(accRes.promised_at).getTime();
  const readyDiffMin = Math.round((estReadyMs - beforeAcceptMs) / 60000);
  const delivGapMin = Math.round((promisedMs - estReadyMs) / 60000);
  assert(readyDiffMin >= 19 && readyDiffMin <= 21, `estimated_ready_at set ~20 min ahead (got ${readyDiffMin}m)`);
  assert(delivGapMin === 20, `Delivery promised_at = estimated_ready_at + 20m delivery (got +${delivGapMin}m)`);

  // 2. Honest Ready guard: PREPARING -> READY refused < 3 min after accepted_at
  const { error: prepErr } = await chefClient.rpc('transition_restaurant_order', {
    p_order_id: orderId,
    p_next_status: 'PREPARING',
    p_actor_user_id: chefId,
  });
  assert(prepErr === null, 'Chef transitioned ACCEPTED -> PREPARING');

  const { error: earlyReadyErr } = await chefClient.rpc('transition_restaurant_order', {
    p_order_id: orderId,
    p_next_status: 'READY',
    p_actor_user_id: chefId,
  });
  assert(Boolean(earlyReadyErr?.message?.includes('READY_TOO_EARLY')), `READY refused before 3 minutes (${earlyReadyErr?.message})`);

  // Also refused when accepted_at IS NULL
  await admin.from('orders').update({ accepted_at: null }).eq('id', orderId);
  const { error: nullAccReadyErr } = await chefClient.rpc('transition_restaurant_order', {
    p_order_id: orderId,
    p_next_status: 'READY',
    p_actor_user_id: chefId,
  });
  assert(Boolean(nullAccReadyErr?.message?.includes('READY_TOO_EARLY')), 'READY refused when accepted_at IS NULL');

  // 3. Delay one order: unauthorized customer blocked (403); chef with MANAGE_ORDERS succeeds!
  //    Test delaying an ALREADY-LATE order -> shifts from NOW + 10m, and shifts promised_at by same real delta!
  const fiveMinAgo = new Date(Date.now() - 5 * 60000);
  const origPromised = new Date(fiveMinAgo.getTime() + 20 * 60000);
  await admin
    .from('orders')
    .update({
      accepted_at: new Date(Date.now() - 4 * 60000).toISOString(),
      estimated_ready_at: fiveMinAgo.toISOString(),
      promised_at: origPromised.toISOString(),
    })
    .eq('id', orderId);

  const { error: custDelayErr } = await custClient.rpc('delay_restaurant_order_secure', {
    p_order_id: orderId,
    p_minutes: 10,
  });
  assert(Boolean(custDelayErr?.message?.includes('403')), 'Customer cannot delay order (403 Forbidden)');

  const delayStartMs = Date.now();
  const { data: delayRes, error: delayErr } = await chefClient.rpc('delay_restaurant_order_secure', {
    p_order_id: orderId,
    p_minutes: 10,
  });
  assert(delayErr === null && delayRes?.success === true, `Chef (MANAGE_ORDERS) delayed order by +10m`);
  const newReadyMs = new Date(delayRes.estimated_ready_at).getTime();
  const newPromisedMs = new Date(delayRes.promised_at).getTime();
  const fromNowMin = Math.round((newReadyMs - delayStartMs) / 60000);
  const promisedGapAfterDelay = Math.round((newPromisedMs - newReadyMs) / 60000);
  assert(fromNowMin >= 9 && fromNowMin <= 11, `Already-late order delayed from NOW + 10m (got +${fromNowMin}m from now)`);
  assert(promisedGapAfterDelay === 20, `promised_at shifted by the same real amount (kept 20m delivery gap, got ${promisedGapAfterDelay}m)`);

  const { data: delayOutbox } = await admin
    .from('notification_event_outbox')
    .select('event_type, payload')
    .eq('aggregate_id', orderId)
    .eq('event_type', 'ORDER_DELAYED')
    .limit(1);
  assert(Boolean(delayOutbox && delayOutbox.length > 0 && delayOutbox[0].payload?.delay_minutes === 10), 'ORDER_DELAYED customer notification emitted');

  // Second delay on same order must fail with ORDER_ALREADY_DELAYED
  const { error: secondDelayErr } = await chefClient.rpc('delay_restaurant_order_secure', {
    p_order_id: orderId,
    p_minutes: 5,
  });
  assert(Boolean(secondDelayErr?.message?.includes('ORDER_ALREADY_DELAYED')), 'Second delay on same order refused (ORDER_ALREADY_DELAYED)');

  // Now accepted_at is 4 minutes ago -> READY succeeds!
  const { data: readyRes, error: readyErr } = await chefClient.rpc('transition_restaurant_order', {
    p_order_id: orderId,
    p_next_status: 'READY',
    p_actor_user_id: chefId,
  });
  assert(readyErr === null && readyRes?.success === true, 'READY allowed after 3 minutes');

  // 4. Busy mode +15 (60 min auto-off) & expire_branch_busy_modes()
  const { data: busyRes, error: busyErr } = await ownerClient.rpc('set_branch_operational_mode_secure', {
    p_branch_id: branchId,
    p_mode: 'BUSY',
    p_pause_duration_minutes: null,
    p_pause_reason: null,
    p_busy_delay_minutes: 15,
    p_busy_duration_minutes: 60,
  });
  assert(busyErr === null && busyRes?.operational_mode === 'BUSY' && busyRes?.busy_delay_minutes === 15 && Boolean(busyRes?.busy_until), 'Busy mode set BUSY +15m with busy_until auto-off');

  const { data: brBusy } = await admin
    .from('restaurant_branches')
    .select('operational_mode, base_prep_minutes, min_prep_minutes, max_prep_minutes, busy_delay_minutes, busy_until')
    .eq('id', branchId)
    .single();
  const nextDefaultPrep = computeDefaultPrepMinutes({
    operationalMode: brBusy?.operational_mode,
    basePrepMinutes: brBusy?.base_prep_minutes,
    minPrepMinutes: brBusy?.min_prep_minutes,
    maxPrepMinutes: brBusy?.max_prep_minutes,
    busyDelayMinutes: brBusy?.busy_delay_minutes,
    busyUntil: brBusy?.busy_until,
  });
  assert(nextDefaultPrep === 35, `Busy mode adds +15m to next order default prep (20 + 15 = ${nextDefaultPrep}m)`);

  // Simulate busy_until elapsed -> expire_branch_busy_modes() turns Busy mode off
  await admin
    .from('restaurant_branches')
    .update({ busy_until: new Date(Date.now() - 60000).toISOString() })
    .eq('id', branchId);

  const { data: expRes, error: expErr } = await admin.rpc('expire_branch_busy_modes');
  assert(expErr === null && expRes?.success === true && expRes?.expired_branch_ids?.includes(branchId), 'expire_branch_busy_modes() expired the branch cleanly');

  const { data: brAfterExp } = await admin
    .from('restaurant_branches')
    .select('operational_mode, busy_delay_minutes, busy_until')
    .eq('id', branchId)
    .single();
  assert(
    brAfterExp?.operational_mode === 'OPEN' && brAfterExp?.busy_delay_minutes === 0 && brAfterExp?.busy_until === null,
    'Busy mode automatically turned off back to OPEN with busy_delay_minutes=0'
  );
}

async function main() {
  console.log('\n================================================================');
  console.log('🍳 MLOHUB TABLET KITCHEN BOARD VERIFICATION SUITE');
  console.log('================================================================\n');

  testPureTimersAndTickets();
  await testLocalDatabaseFlows();

  console.log('\n================================================================');
  console.log(`🎉 ALL KITCHEN BOARD TESTS PASSED! (${passed} assertions, 0 failures)`);
  console.log('================================================================\n');
}

main().catch((err) => {
  console.error('\n❌ Suite failed:', err);
  process.exit(1);
});
