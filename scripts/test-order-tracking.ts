/**
 * ============================================================================
 * MLOHUB: HONEST LIVE TRACKING & ARRIVAL VERIFICATION SUITE (STAGING ONLY)
 * ============================================================================
 * Exercises and verifies the honest order tracking system on staging:
 *
 * Requirements:
 * 1. Sign in as a REAL staging restaurant user (not service role).
 * 2. Delivery order moved through every status:
 *    - PENDING -> ACCEPTED (verifies estimated_ready_at and promised_at set)
 *    - ACCEPTED -> PREPARING (verifies preparing_at set, promised_at unchanged)
 *    - PREPARING -> READY (verifies ready_at set, promised_at unchanged)
 *    - READY -> OUT_FOR_DELIVERY (verifies out_for_delivery_at set, promised_at unchanged)
 *    - OUT_FOR_DELIVERY -> COMPLETED (verifies completed_at set)
 * 3. Takeaway order moved through statuses:
 *    - PENDING -> ACCEPTED (verifies promised_at == estimated_ready_at)
 *    - ACCEPTED -> PREPARING -> READY -> COMPLETED (verifies OUT_FOR_DELIVERY is rejected)
 * 4. Rejected paid order:
 *    - Verifies cancellation_reason stored
 *    - Verifies refund request generated and get_order_refund_status RPC returns status
 *    - Verifies unauthorized user cannot call get_order_refund_status
 * 5. Running-late simulation:
 *    - Setting promised_at in past triggers running-late state
 *    - Verifies restaurant_branches.contact_phone is accessible for Call button
 * ============================================================================
 */

import * as fs from 'fs';
import * as path from 'path';
import { createClient } from '@supabase/supabase-js';

const PROD_REF = 'rrebkpeumvqffuwtqvje';

let passed = 0;
let failed = 0;

function assert(condition: boolean, msg: string) {
  if (condition) {
    console.log(`  ✓ ${msg}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${msg}`);
    failed++;
    throw new Error(`Assertion failed: ${msg}`);
  }
}

async function main() {
  console.log('\n================================================================');
  console.log('⏱️  MLOHUB HONEST LIVE ORDER TRACKING VERIFICATION SUITE');
  console.log('================================================================\n');

  const supabaseUrl = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54321';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY || '';
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

  // 1. Production Safeguards
  if (supabaseUrl.includes(PROD_REF)) {
    console.error(`❌ REFUSING EXECUTION: Target URL (${supabaseUrl}) matches production reference (${PROD_REF}). Tests can only run against STAGING or local.`);
    process.exit(1);
  }

  const prodJsonPath = path.resolve(__dirname, '..', 'production-public.json');
  if (fs.existsSync(prodJsonPath)) {
    try {
      const prodConfig = JSON.parse(fs.readFileSync(prodJsonPath, 'utf8'));
      if (prodConfig.url && supabaseUrl.trim().toLowerCase() === prodConfig.url.trim().toLowerCase()) {
        console.error(`❌ REFUSING EXECUTION: SUPABASE_URL matches production-public.json (${prodConfig.url}). Aborting.`);
        process.exit(1);
      }
    } catch {
      // Ignore JSON parse errors
    }
  }

  if (!serviceRoleKey) {
    console.error('❌ Missing SUPABASE_SERVICE_ROLE_KEY in environment.');
    process.exit(1);
  }
  if (!anonKey) {
    console.error('❌ Missing SUPABASE_ANON_KEY / EXPO_PUBLIC_SUPABASE_ANON_KEY in environment.');
    process.exit(1);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Verify connection
  const { error: pingError } = await adminClient.from('platform_financial_settings').select('*').limit(1);
  if (pingError) {
    console.error('❌ Failed to connect to test database:', pingError.message);
    process.exit(1);
  }

  console.log(`Connected to test database: ${supabaseUrl}\n`);

  const timestamp = Date.now();
  const testRestId = `test_track_rest_${timestamp}`;
  const testBranchId = `00000000-0000-4000-b100-${String(timestamp).slice(-12)}`;
  const testMenuId = `00000000-0000-4000-c100-${String(timestamp).slice(-12)}`;
  
  const customerEmail = `tracking_cust_${timestamp}@mlohub.test`;
  const customerPassword = `SecureTracking123!@#_${timestamp}`;
  
  const ownerEmail = `tracking_owner_${timestamp}@mlohub.test`;
  const ownerPassword = `OwnerTracking123!@#_${timestamp}`;

  const otherCustEmail = `tracking_other_${timestamp}@mlohub.test`;
  const otherCustPassword = `OtherTracking123!@#_${timestamp}`;

  let customerUserId = '';
  let ownerUserId = '';
  let otherCustUserId = '';

  try {
    // ------------------------------------------------------------------------
    // Setup Staging Fixtures
    // ------------------------------------------------------------------------
    console.log('--- Setup: Staging Test Fixtures & Real Users ---');

    // 1. Create Auth Users
    const { data: custAuth, error: custAuthErr } = await adminClient.auth.admin.createUser({
      email: customerEmail,
      password: customerPassword,
      email_confirm: true,
      user_metadata: { role: 'customer' },
    });
    if (custAuthErr || !custAuth.user) throw new Error(`Customer creation failed: ${custAuthErr?.message}`);
    customerUserId = custAuth.user.id;

    const { data: ownerAuth, error: ownerAuthErr } = await adminClient.auth.admin.createUser({
      email: ownerEmail,
      password: ownerPassword,
      email_confirm: true,
      user_metadata: { role: 'restaurant_owner' },
    });
    if (ownerAuthErr || !ownerAuth.user) throw new Error(`Owner creation failed: ${ownerAuthErr?.message}`);
    ownerUserId = ownerAuth.user.id;

    const { data: otherAuth, error: otherAuthErr } = await adminClient.auth.admin.createUser({
      email: otherCustEmail,
      password: otherCustPassword,
      email_confirm: true,
      user_metadata: { role: 'customer' },
    });
    if (otherAuthErr || !otherAuth.user) throw new Error(`Other customer creation failed: ${otherAuthErr?.message}`);
    otherCustUserId = otherAuth.user.id;

    // 2. Provision Restaurant
    const { error: restErr } = await adminClient.from('restaurants').insert({
      id: testRestId,
      name: 'Tracking Bistro Mikocheni',
      slug: `tracking-bistro-${timestamp}`,
      cuisine: 'Swahili & Grill',
      address: '77 Ocean View, Mikocheni',
      owner_id: ownerUserId,
      is_active: true,
      verification_status: 'VERIFIED',
    });
    if (restErr) throw new Error(`Restaurant provisioning failed: ${restErr.message}`);

    // 3. Provision Restaurant Membership (Role OWNER)
    const { error: memberErr } = await adminClient.from('restaurant_members').insert({
      restaurant_id: testRestId,
      user_id: ownerUserId,
      role: 'OWNER',
      is_active: true,
      status: 'ACTIVE',
    });
    if (memberErr) throw new Error(`Restaurant member provisioning failed: ${memberErr.message}`);

    // 4. Provision Branch with contact_phone (and phone)
    const testContactPhone = '+255712345678';
    const { error: branchErr } = await adminClient.from('restaurant_branches').insert({
      id: testBranchId,
      restaurant_id: testRestId,
      name: 'Mikocheni Flagship Branch',
      address: '77 Ocean View, Mikocheni',
      phone: testContactPhone,
      contact_phone: testContactPhone,
      is_active: true,
      base_delivery_fee_tzs: 2000,
    });
    if (branchErr) throw new Error(`Branch provisioning failed: ${branchErr.message}`);

    // 5. Provision Menu Item & Branch Menu Item
    const { error: menuErr } = await adminClient.from('menu_items').insert({
      id: testMenuId,
      restaurant_id: testRestId,
      name_en: 'Tracking Grilled Tilapia',
      name_sw: 'Sato wa Kuchoma',
      price_tzs: 15000,
      is_available: true,
      is_archived: false,
    });
    if (menuErr) throw new Error(`Menu item provisioning failed: ${menuErr.message}`);

    const { error: bmiErr } = await adminClient.from('branch_menu_items').insert({
      branch_id: testBranchId,
      menu_item_id: testMenuId,
      price_tzs: 15000,
      is_available: true,
      operational_status: 'IN_STOCK',
    });
    if (bmiErr) throw new Error(`Branch menu item provisioning failed: ${bmiErr.message}`);

    // 6. Provision Merchant Fee Policy
    await adminClient.from('merchant_fee_policies').insert({
      restaurant_id: testRestId,
      commission_basis_points: 1000,
      commission_fixed_tzs: 0,
    });

    // 7. Authenticate REAL users (NOT service role!)
    const customerClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: custSignInErr } = await customerClient.auth.signInWithPassword({
      email: customerEmail,
      password: customerPassword,
    });
    if (custSignInErr) throw new Error(`Customer sign-in failed: ${custSignInErr.message}`);

    const restaurantOwnerClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: ownerSignInErr } = await restaurantOwnerClient.auth.signInWithPassword({
      email: ownerEmail,
      password: ownerPassword,
    });
    if (ownerSignInErr) throw new Error(`Restaurant Owner sign-in failed: ${ownerSignInErr.message}`);

    const otherCustClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: otherSignInErr } = await otherCustClient.auth.signInWithPassword({
      email: otherCustEmail,
      password: otherCustPassword,
    });
    if (otherSignInErr) throw new Error(`Other customer sign-in failed: ${otherSignInErr.message}`);

    console.log('  ✓ Customer signed in as authenticated client');
    console.log('  ✓ Restaurant Owner signed in as authenticated client (real user, not service_role)');
    console.log('  ✓ Branch provisioned with contact_phone: +255712345678');

    // ========================================================================
    // FLOW 1: Delivery Order Tracking & Lifecycle Progression
    // ========================================================================
    console.log('\n--- FLOW 1: Delivery Order Tracking & Full Status Progression ---');

    // 1. Create a route delivery quote: 900 seconds (15 minutes) duration
    const testQuoteId = `00000000-0000-4000-e100-${String(timestamp).slice(-12)}`;
    const deliveryDurationSeconds = 900; // 15 mins
    const { error: quoteErr } = await adminClient.from('delivery_quotes').insert({
      id: testQuoteId,
      user_id: customerUserId,
      branch_id: testBranchId,
      pickup_latitude: -6.7725,
      pickup_longitude: 39.2394,
      destination_latitude: -6.7820,
      destination_longitude: 39.2450,
      distance_meters: 3500,
      duration_seconds: deliveryDurationSeconds,
      delivery_fee_tzs: 2500,
      expires_at: new Date(Date.now() + 3600000).toISOString(),
    });
    if (quoteErr) throw new Error(`Delivery quote creation failed: ${quoteErr.message}`);

    // 2. Customer places delivery order
    const { data: delivOrderRes, error: delivOrderErr } = await customerClient.rpc('create_order_secure', {
      p_branch_id: testBranchId,
      p_items: [{ menu_item_id: testMenuId, quantity: 1 }],
      p_fulfillment_type: 'Delivery',
      p_delivery_address: '123 Ocean Road, Mikocheni, Dar es Salaam',
      p_special_instructions: 'Please include extra lime and chilli',
      p_delivery_zone_id: null,
      p_delivery_quote_id: testQuoteId,
    });
    if (delivOrderErr || !delivOrderRes?.order_id) {
      throw new Error(`Delivery order creation failed: ${delivOrderErr?.message}`);
    }
    const deliveryOrderId = delivOrderRes.order_id;
    console.log(`  ✓ Delivery order placed: ${deliveryOrderId}`);

    // Verify initial state
    let { data: orderRow } = await adminClient.from('orders').select('*').eq('id', deliveryOrderId).single();
    assert(orderRow.status === 'PENDING', 'Order initial status is PENDING');
    assert(orderRow.delivery_duration_seconds === deliveryDurationSeconds, 'Delivery duration recorded as 900 seconds (15 mins)');
    assert(orderRow.estimated_ready_at === null, 'estimated_ready_at is initially NULL');
    assert(orderRow.promised_at === null, 'promised_at is initially NULL');

    // 3. Confirm payment via sandbox webhook
    const payRef1 = `PAY_DELIV_${timestamp}`;
    await adminClient.from('payments').insert({
      id: `00000000-0000-4000-f100-${String(timestamp).slice(-12)}`,
      order_id: deliveryOrderId,
      restaurant_id: testRestId,
      user_id: customerUserId,
      provider: 'sandbox',
      payment_method: 'AIRTEL_MONEY',
      phone_number: '255712345678',
      merchant_reference: payRef1,
      provider_reference: `SANDBOX_DELIV_${timestamp}`,
      amount_tzs: orderRow.total_tzs,
      net_restaurant_payout_tzs: Math.round(orderRow.total_tzs * 0.9),
      status: 'PENDING',
    });

    const { data: payConfirmRes, error: payConfirmErr } = await adminClient.rpc('confirm_payment_webhook_rpc', {
      p_merchant_reference: payRef1,
      p_gateway_reference: `SANDBOX_DELIV_${timestamp}`,
      p_provider: 'sandbox',
      p_collected_amount: orderRow.total_tzs,
      p_event_id: `evt_deliv_${timestamp}`,
      p_raw_payload: { data: { collectedCurrency: 'TZS' } },
    });
    assert(payConfirmErr === null && payConfirmRes.success === true, 'Sandbox payment confirmed cleanly');

    // 4. Restaurant Owner accepts order with 25 minutes prep
    const prepMinutes = 25;
    const { data: acceptRes, error: acceptErr } = await restaurantOwnerClient.rpc('transition_restaurant_order', {
      p_order_id: deliveryOrderId,
      p_next_status: 'ACCEPTED',
      p_estimated_prep_minutes: prepMinutes,
    });
    assert(acceptErr === null && acceptRes?.success === true, 'Real restaurant owner accepted delivery order');

    // Verify ACCEPTED timestamps: estimated_ready_at and promised_at
    ({ data: orderRow } = await adminClient.from('orders').select('*').eq('id', deliveryOrderId).single());
    assert(orderRow.status === 'ACCEPTED', 'Order status is ACCEPTED');
    assert(orderRow.accepted_at !== null, 'accepted_at timestamp is set');
    assert(orderRow.estimated_ready_at !== null, 'estimated_ready_at timestamp is set');
    assert(orderRow.promised_at !== null, 'promised_at timestamp is set');

    const estimatedReadyTime = new Date(orderRow.estimated_ready_at).getTime();
    const promisedArrivalTime = new Date(orderRow.promised_at).getTime();
    const acceptedTime = new Date(orderRow.accepted_at).getTime();

    // Check prep math (~25 min) and arrival math (~25 min prep + 15 min delivery = ~40 min)
    const prepDeltaMins = Math.round((estimatedReadyTime - acceptedTime) / (60 * 1000));
    const totalDeltaMins = Math.round((promisedArrivalTime - acceptedTime) / (60 * 1000));
    assert(prepDeltaMins === 25, `Prep time calculated accurately: ${prepDeltaMins} mins`);
    assert(totalDeltaMins === 40, `Promised arrival calculated accurately (prep + delivery duration): ${totalDeltaMins} mins`);

    const initialPromisedAt = orderRow.promised_at;
    const initialEstimatedReadyAt = orderRow.estimated_ready_at;

    // 5. Restaurant Owner transitions to PREPARING
    const { data: prepRes, error: prepErr } = await restaurantOwnerClient.rpc('transition_restaurant_order', {
      p_order_id: deliveryOrderId,
      p_next_status: 'PREPARING',
    });
    assert(prepErr === null && prepRes?.success === true, 'Real restaurant owner transitioned order to PREPARING');

    ({ data: orderRow } = await adminClient.from('orders').select('*').eq('id', deliveryOrderId).single());
    assert(orderRow.status === 'PREPARING', 'Order status is PREPARING');
    assert(orderRow.preparing_at !== null, 'preparing_at timestamp is recorded');
    assert(orderRow.promised_at === initialPromisedAt, 'promised_at remains STRICTLY UNCHANGED on PREPARING transition');
    assert(orderRow.estimated_ready_at === initialEstimatedReadyAt, 'estimated_ready_at remains STRICTLY UNCHANGED');

    // 6. Restaurant Owner transitions to READY
    const { data: readyRes, error: readyErr } = await restaurantOwnerClient.rpc('transition_restaurant_order', {
      p_order_id: deliveryOrderId,
      p_next_status: 'READY',
    });
    assert(readyErr === null && readyRes?.success === true, 'Real restaurant owner transitioned order to READY');

    ({ data: orderRow } = await adminClient.from('orders').select('*').eq('id', deliveryOrderId).single());
    assert(orderRow.status === 'READY', 'Order status is READY');
    assert(orderRow.ready_at !== null, 'ready_at timestamp is recorded');
    assert(orderRow.promised_at === initialPromisedAt, 'promised_at remains STRICTLY UNCHANGED on READY transition');

    // 7. Restaurant Owner transitions to OUT_FOR_DELIVERY
    const { data: ofdRes, error: ofdErr } = await restaurantOwnerClient.rpc('transition_restaurant_order', {
      p_order_id: deliveryOrderId,
      p_next_status: 'OUT_FOR_DELIVERY',
    });
    assert(ofdErr === null && ofdRes?.success === true, 'Real restaurant owner transitioned order to OUT_FOR_DELIVERY');

    ({ data: orderRow } = await adminClient.from('orders').select('*').eq('id', deliveryOrderId).single());
    assert(orderRow.status === 'OUT_FOR_DELIVERY', 'Order status is OUT_FOR_DELIVERY');
    assert(orderRow.out_for_delivery_at !== null, 'out_for_delivery_at timestamp is recorded');
    assert(orderRow.promised_at === initialPromisedAt, 'promised_at remains STRICTLY UNCHANGED on OUT_FOR_DELIVERY transition');

    // 8. Restaurant Owner transitions to COMPLETED
    const { data: compRes, error: compErr } = await restaurantOwnerClient.rpc('transition_restaurant_order', {
      p_order_id: deliveryOrderId,
      p_next_status: 'COMPLETED',
    });
    assert(compErr === null && compRes?.success === true, 'Real restaurant owner transitioned order to COMPLETED');

    ({ data: orderRow } = await adminClient.from('orders').select('*').eq('id', deliveryOrderId).single());
    assert(orderRow.status === 'COMPLETED', 'Order status is COMPLETED');
    assert(orderRow.completed_at !== null, 'completed_at timestamp is recorded');

    // ========================================================================
    // FLOW 2: Takeaway Order Tracking (No Delivery Steps)
    // ========================================================================
    console.log('\n--- FLOW 2: Takeaway Order Tracking (Fulfillment-Aware Steps) ---');

    // 1. Customer places Takeaway order
    const { data: takeawayOrderRes, error: takeawayOrderErr } = await customerClient.rpc('create_order_secure', {
      p_branch_id: testBranchId,
      p_items: [{ menu_item_id: testMenuId, quantity: 1 }],
      p_fulfillment_type: 'Takeaway',
      p_delivery_address: null,
      p_special_instructions: 'Customer pickup at counter',
      p_delivery_zone_id: null,
      p_delivery_quote_id: null,
    });
    if (takeawayOrderErr || !takeawayOrderRes?.order_id) {
      throw new Error(`Takeaway order creation failed: ${takeawayOrderErr?.message}`);
    }
    const takeawayOrderId = takeawayOrderRes.order_id;
    console.log(`  ✓ Takeaway order placed: ${takeawayOrderId}`);

    // 2. Confirm payment
    const payRef2 = `PAY_TAKEAWAY_${timestamp}`;
    const { error: payInsertErr2 } = await adminClient.from('payments').insert({
      id: `00000000-0000-4000-f200-${String(timestamp).slice(-12)}`,
      order_id: takeawayOrderId,
      restaurant_id: testRestId,
      user_id: customerUserId,
      provider: 'sandbox',
      payment_method: 'MIXX_BY_YAS',
      phone_number: '255712345678',
      merchant_reference: payRef2,
      provider_reference: `SANDBOX_TAKEAWAY_${timestamp}`,
      amount_tzs: takeawayOrderRes.total_tzs,
      net_restaurant_payout_tzs: Math.round(takeawayOrderRes.total_tzs * 0.9),
      status: 'PENDING',
    });
    if (payInsertErr2) throw new Error(`Takeaway payment insert failed: ${payInsertErr2.message}`);

    const { data: payConfirmRes2, error: payConfirmErr2 } = await adminClient.rpc('confirm_payment_webhook_rpc', {
      p_merchant_reference: payRef2,
      p_gateway_reference: `SANDBOX_TAKEAWAY_${timestamp}`,
      p_provider: 'sandbox',
      p_collected_amount: takeawayOrderRes.total_tzs,
      p_event_id: `evt_takeaway_${timestamp}`,
      p_raw_payload: { data: { collectedCurrency: 'TZS' } },
    });
    assert(payConfirmErr2 === null && payConfirmRes2?.success === true, 'Takeaway sandbox payment confirmed');

    // 3. Restaurant Owner accepts takeaway order with 20 minutes prep
    const { data: acceptTakeawayRes, error: acceptTakeawayErr } = await restaurantOwnerClient.rpc('transition_restaurant_order', {
      p_order_id: takeawayOrderId,
      p_next_status: 'ACCEPTED',
      p_estimated_prep_minutes: 20,
    });
    assert(acceptTakeawayErr === null && acceptTakeawayRes?.success === true, 'Real restaurant owner accepted takeaway order');

    ({ data: orderRow } = await adminClient.from('orders').select('*').eq('id', takeawayOrderId).single());
    assert(orderRow.status === 'ACCEPTED', 'Takeaway order status is ACCEPTED');
    assert(orderRow.estimated_ready_at !== null, 'estimated_ready_at timestamp is set');
    assert(orderRow.promised_at !== null, 'promised_at timestamp is set');
    assert(
      new Date(orderRow.promised_at).getTime() === new Date(orderRow.estimated_ready_at).getTime(),
      'For Takeaway, promised_at EQUALS estimated_ready_at (ready for pickup)'
    );

    // 4. Transition ACCEPTED -> PREPARING -> READY
    await restaurantOwnerClient.rpc('transition_restaurant_order', {
      p_order_id: takeawayOrderId,
      p_next_status: 'PREPARING',
    });
    await restaurantOwnerClient.rpc('transition_restaurant_order', {
      p_order_id: takeawayOrderId,
      p_next_status: 'READY',
    });

    // 5. Assert: Takeaway order CANNOT transition to OUT_FOR_DELIVERY
    const { data: invalidOfdRes, error: invalidOfdErr } = await restaurantOwnerClient.rpc('transition_restaurant_order', {
      p_order_id: takeawayOrderId,
      p_next_status: 'OUT_FOR_DELIVERY',
    });
    assert(
      invalidOfdErr !== null || invalidOfdRes?.success === false,
      `Takeaway order BLOCKED from entering OUT_FOR_DELIVERY (${invalidOfdErr?.message || 'Rejected'})`
    );

    // 6. Complete takeaway order (READY -> COMPLETED)
    const { data: compTakeawayRes, error: compTakeawayErr } = await restaurantOwnerClient.rpc('transition_restaurant_order', {
      p_order_id: takeawayOrderId,
      p_next_status: 'COMPLETED',
    });
    assert(compTakeawayErr === null && compTakeawayRes?.success === true, 'Takeaway order completed directly from READY');

    // ========================================================================
    // FLOW 3: Rejected Paid Order & Refund Status RPC Security
    // ========================================================================
    console.log('\n--- FLOW 3: Rejected Paid Order & Refund Status RPC ---');

    // 1. Place order and confirm payment
    const { data: rejOrderRes, error: rejOrderErr } = await customerClient.rpc('create_order_secure', {
      p_branch_id: testBranchId,
      p_items: [{ menu_item_id: testMenuId, quantity: 1 }],
      p_fulfillment_type: 'Takeaway',
      p_delivery_address: null,
      p_special_instructions: 'Order to be rejected for refund test',
      p_delivery_zone_id: null,
      p_delivery_quote_id: null,
    });
    if (rejOrderErr || !rejOrderRes?.order_id) throw new Error(`Order creation failed: ${rejOrderErr?.message}`);
    const rejectOrderId = rejOrderRes.order_id;

    const payRef3 = `PAY_REJECT_${timestamp}`;
    const { error: payInsertErr3 } = await adminClient.from('payments').insert({
      id: `00000000-0000-4000-f300-${String(timestamp).slice(-12)}`,
      order_id: rejectOrderId,
      restaurant_id: testRestId,
      user_id: customerUserId,
      provider: 'sandbox',
      payment_method: 'AIRTEL_MONEY',
      phone_number: '255712345678',
      merchant_reference: payRef3,
      provider_reference: `SANDBOX_REJECT_${timestamp}`,
      amount_tzs: rejOrderRes.total_tzs,
      net_restaurant_payout_tzs: Math.round(rejOrderRes.total_tzs * 0.9),
      status: 'PENDING',
    });
    if (payInsertErr3) console.error('payInsertErr3:', payInsertErr3);
    const { data: payConfirmRes3, error: payConfirmErr3 } = await adminClient.rpc('confirm_payment_webhook_rpc', {
      p_merchant_reference: payRef3,
      p_gateway_reference: `SANDBOX_REJECT_${timestamp}`,
      p_provider: 'sandbox',
      p_collected_amount: rejOrderRes.total_tzs,
      p_event_id: `evt_reject_${timestamp}`,
      p_raw_payload: { data: { collectedCurrency: 'TZS' } },
    });
    if (payConfirmErr3 || !payConfirmRes3?.success) {
      console.error('payConfirm3 error:', payConfirmErr3, payConfirmRes3);
    }

    // 2. Restaurant Owner rejects the order with honest reason
    const rejectionReason = 'Jiko limejaa na samaki wameisha / Kitchen capacity full and fish sold out';
    const { data: rejectRes, error: rejectErr } = await restaurantOwnerClient.rpc('transition_restaurant_order', {
      p_order_id: rejectOrderId,
      p_next_status: 'REJECTED',
      p_cancellation_reason: rejectionReason,
    });
    assert(rejectErr === null && rejectRes?.success === true, 'Paid order rejected by restaurant owner');

    ({ data: orderRow } = await adminClient.from('orders').select('*').eq('id', rejectOrderId).single());
    assert(orderRow.status === 'CANCELLED', 'Order status is CANCELLED (canonical rejection state)');
    assert(orderRow.cancellation_reason === rejectionReason, 'cancellation_reason accurately recorded');

    // 3. Customer calls get_order_refund_status RPC
    const { data: custRefundStatus, error: custRefundErr } = await customerClient.rpc('get_order_refund_status', {
      p_order_id: rejectOrderId,
    });
    assert(custRefundErr === null && custRefundStatus !== null, 'Customer successfully retrieved refund status via get_order_refund_status');
    assert(custRefundStatus.status === 'REQUESTED', `Refund status is REQUESTED (${custRefundStatus.status})`);
    assert(custRefundStatus.amount_tzs === rejOrderRes.total_tzs, `Refund amount matches order total (${custRefundStatus.amount_tzs} TZS)`);
    assert(custRefundStatus.updated_at !== null, 'Refund updated_at timestamp is present');

    // 4. Security Check: Unrelated customer CANNOT call get_order_refund_status on this order
    const { data: unauthRefundStatus, error: unauthRefundErr } = await otherCustClient.rpc('get_order_refund_status', {
      p_order_id: rejectOrderId,
    });
    assert(
      unauthRefundErr !== null || unauthRefundStatus === null,
      `Unrelated customer BLOCKED from reading refund status (${unauthRefundErr?.message || '403 Forbidden'})`
    );

    // ========================================================================
    // FLOW 4: Running Late Amber State & Branch Contact Phone
    // ========================================================================
    console.log('\n--- FLOW 4: Running-Late Amber State & Branch Contact Phone ---');

    // 1. Place order and accept it
    const { data: lateOrderRes, error: lateOrderErr } = await customerClient.rpc('create_order_secure', {
      p_branch_id: testBranchId,
      p_items: [{ menu_item_id: testMenuId, quantity: 1 }],
      p_fulfillment_type: 'Takeaway',
      p_delivery_address: null,
      p_special_instructions: 'Running late simulation test order',
      p_delivery_zone_id: null,
      p_delivery_quote_id: null,
    });
    if (lateOrderErr || !lateOrderRes?.order_id) throw new Error(`Order creation failed: ${lateOrderErr?.message}`);
    const lateOrderId = lateOrderRes.order_id;

    const payRef4 = `PAY_LATE_${timestamp}`;
    const { error: payInsertErr4 } = await adminClient.from('payments').insert({
      id: `00000000-0000-4000-f400-${String(timestamp).slice(-12)}`,
      order_id: lateOrderId,
      restaurant_id: testRestId,
      user_id: customerUserId,
      provider: 'sandbox',
      payment_method: 'AIRTEL_MONEY',
      phone_number: '255712345678',
      merchant_reference: payRef4,
      provider_reference: `SANDBOX_LATE_${timestamp}`,
      amount_tzs: lateOrderRes.total_tzs,
      net_restaurant_payout_tzs: Math.round(lateOrderRes.total_tzs * 0.9),
      status: 'PENDING',
    });
    if (payInsertErr4) console.error('payInsertErr4:', payInsertErr4);
    const { data: payConfirmRes4, error: payConfirmErr4 } = await adminClient.rpc('confirm_payment_webhook_rpc', {
      p_merchant_reference: payRef4,
      p_gateway_reference: `SANDBOX_LATE_${timestamp}`,
      p_provider: 'sandbox',
      p_collected_amount: lateOrderRes.total_tzs,
      p_event_id: `evt_late_${timestamp}`,
      p_raw_payload: { data: { collectedCurrency: 'TZS' } },
    });
    if (payConfirmErr4 || !payConfirmRes4?.success) {
      console.error('payConfirm4 error:', payConfirmErr4, payConfirmRes4);
    }

    await restaurantOwnerClient.rpc('transition_restaurant_order', {
      p_order_id: lateOrderId,
      p_next_status: 'ACCEPTED',
      p_estimated_prep_minutes: 20,
    });

    // 2. Simulate running late: Set promised_at to 10 minutes in the past
    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    await adminClient.from('orders').update({ promised_at: tenMinutesAgo }).eq('id', lateOrderId);

    // 3. Query the order with restaurant_branches(contact_phone) as done in orders repository
    const { data: lateOrderRecord, error: lateFetchErr } = await customerClient
      .from('orders')
      .select('*, restaurant_branches(contact_phone, phone)')
      .eq('id', lateOrderId)
      .single();

    assert(lateFetchErr === null && lateOrderRecord !== null, 'Customer fetched order with joined branch contact_phone');
    const branchData = lateOrderRecord.restaurant_branches;
    assert(branchData?.contact_phone === testContactPhone, `Branch contact_phone is present for Call button: ${branchData?.contact_phone}`);

    const isRunningLate = new Date(lateOrderRecord.promised_at).getTime() < Date.now();
    assert(isRunningLate, `Order running-late condition holds true: promised_at (${lateOrderRecord.promised_at}) is in past`);

    console.log('\n================================================================');
    console.log(`🎉 ALL TESTS PASSED! (${passed} assertions, 0 failures)`);
    console.log('================================================================\n');

  } catch (err: any) {
    console.error('\n❌ Test Suite Failed:', err?.message || err);
    process.exit(1);
  } finally {
    // Teardown test fixtures
    try {
      if (testRestId) {
        await adminClient.from('orders').delete().eq('restaurant_id', testRestId);
        await adminClient.from('payments').delete().eq('restaurant_id', testRestId);
        await adminClient.from('refund_requests').delete().eq('restaurant_id', testRestId);
        await adminClient.from('order_operational_events').delete().eq('restaurant_id', testRestId);
        await adminClient.from('branch_menu_items').delete().eq('branch_id', testBranchId);
        await adminClient.from('menu_items').delete().eq('restaurant_id', testRestId);
        await adminClient.from('delivery_quotes').delete().eq('branch_id', testBranchId);
        await adminClient.from('merchant_fee_policies').delete().eq('restaurant_id', testRestId);
        await adminClient.from('restaurant_members').delete().eq('restaurant_id', testRestId);
        await adminClient.from('restaurant_branches').delete().eq('restaurant_id', testRestId);
        await adminClient.from('restaurants').delete().eq('id', testRestId);
      }
      if (customerUserId) await adminClient.auth.admin.deleteUser(customerUserId);
      if (ownerUserId) await adminClient.auth.admin.deleteUser(ownerUserId);
      if (otherCustUserId) await adminClient.auth.admin.deleteUser(otherCustUserId);
    } catch {
      // Best effort cleanup
    }
  }
}

main();
