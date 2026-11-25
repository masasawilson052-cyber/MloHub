/**
 * ============================================================================
 * MLOHUB: DIRECT WRITES LOCKDOWN & SECURITY VERIFICATION SUITE (STAGING ONLY)
 * ============================================================================
 * Exercises and verifies the security lockdown on orders, reservations, custom meals,
 * and merchant fee policy privacy:
 *
 * Attack Vectors (All 8 MUST Fail for untrusted callers):
 *   1. Direct INSERT into public.orders (bypass fee calculation & validation)
 *   2. Direct UPDATE of total_tzs on own pending order (price tampering)
 *   3. Direct UPDATE of payment_status = 'SUCCESS' on pending order (payment forgery)
 *   4. Direct INSERT into public.reservations with CONFIRMED status
 *   5. Direct UPDATE of is_deposit_paid = true or deposit_amount_tzs on reservation
 *   6. Attack (f): Customer attempts direct UPDATE of locked_quote_snapshot on request
 *   7. Attack (g): Customer attempts direct INSERT into custom_meal_requests
 *   8. Attack (i): Restaurant attempts direct UPDATE of quoted_price_tzs on locked quote
 *
 * Legitimate Workflows (All 6 MUST Succeed via Authoritative RPCs):
 *   1. Order placement via create_order_secure RPC
 *   2. Sandbox payment capture via confirm_payment_webhook_rpc
 *   3. Customer order cancellation via cancel_customer_order_secure RPC
 *   4. Restaurant order progression via transition_restaurant_order RPC
 *   5. Table booking and cancellation via cancel_reservation_secure RPC
 *   6. Flow (h): Full custom meal lifecycle (create -> quote -> lock -> capture)
 *
 * Authorization & Read Access Verifications:
 *   1. Booking read permissions:
 *      - Customer can read own bookings
 *      - Restaurant A owner can read Restaurant A's bookings
 *      - Restaurant B owner CANNOT read Restaurant A's bookings (tenant isolation)
 *   2. Merchant fee policy privacy (User Requirement 1):
 *      - Customer CANNOT read merchant_fee_policies (returns 0 rows)
 *      - Restaurant A owner CAN read Restaurant A's fee policy
 *      - Restaurant A owner CANNOT read Restaurant B's fee policy (0 rows)
 *      - Restaurant B owner CAN read Restaurant B's fee policy
 *      - Restaurant B owner CANNOT read Restaurant A's fee policy (0 rows)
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
  console.log('🛡️  MLOHUB DIRECT WRITE LOCKDOWN & FINANCIAL INTEGRITY SUITE');
  console.log('================================================================\n');

  const supabaseUrl = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54321';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY || '';
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

  // 1. Production Safeguard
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

  // Test admin connection
  const { error: pingError } = await adminClient.from('platform_financial_settings').select('*').limit(1);
  if (pingError) {
    console.error('❌ Failed to connect to test database:', pingError.message);
    process.exit(1);
  }

  console.log(`Connected to test database: ${supabaseUrl}\n`);

  const timestamp = Date.now();
  const testRestId = `test_rest_a_${timestamp}`;
  const testRestBId = `test_rest_b_${timestamp}`;
  const testBranchId = `00000000-0000-4000-b000-${String(timestamp).slice(-12)}`;
  const testMenuId = `00000000-0000-4000-c000-${String(timestamp).slice(-12)}`;
  
  const customerEmail = `lockdown_cust_${timestamp}@mlohub.test`;
  const customerPassword = `SecureLockdown123!@#_${timestamp}`;
  
  const ownerAEmail = `lockdown_owner_a_${timestamp}@mlohub.test`;
  const ownerAPassword = `OwnerAPassword123!@#_${timestamp}`;
  
  const ownerBEmail = `lockdown_owner_b_${timestamp}@mlohub.test`;
  const ownerBPassword = `OwnerBPassword123!@#_${timestamp}`;

  let customerUserId = '';
  let ownerAUserId = '';
  let ownerBUserId = '';

  try {
    // ------------------------------------------------------------------------
    // Setup test restaurants, branches, menu items, and fee policies
    // ------------------------------------------------------------------------
    console.log('--- Setup: Staging Test Fixtures ---');

    // 1. Provision Auth Users
    const { data: custAuth, error: custAuthErr } = await adminClient.auth.admin.createUser({
      email: customerEmail,
      password: customerPassword,
      email_confirm: true,
      user_metadata: { role: 'customer' },
    });
    if (custAuthErr || !custAuth.user) throw new Error(`Customer creation failed: ${custAuthErr?.message}`);
    customerUserId = custAuth.user.id;

    const { data: ownerAAuth, error: ownerAAuthErr } = await adminClient.auth.admin.createUser({
      email: ownerAEmail,
      password: ownerAPassword,
      email_confirm: true,
      user_metadata: { role: 'restaurant_owner' },
    });
    if (ownerAAuthErr || !ownerAAuth.user) throw new Error(`Owner A creation failed: ${ownerAAuthErr?.message}`);
    ownerAUserId = ownerAAuth.user.id;

    const { data: ownerBAuth, error: ownerBAuthErr } = await adminClient.auth.admin.createUser({
      email: ownerBEmail,
      password: ownerBPassword,
      email_confirm: true,
      user_metadata: { role: 'restaurant_owner' },
    });
    if (ownerBAuthErr || !ownerBAuth.user) throw new Error(`Owner B creation failed: ${ownerBAuthErr?.message}`);
    ownerBUserId = ownerBAuth.user.id;

    // 2. Provision Restaurants
    const { error: restErr } = await adminClient.from('restaurants').insert([
      {
        id: testRestId,
        name: 'Lockdown Bistro A',
        slug: `lockdown-bistro-a-${timestamp}`,
        cuisine: 'Swahili',
        address: '123 Main St, Mikocheni',
        owner_id: ownerAUserId,
        is_active: true,
        verification_status: 'VERIFIED',
      },
      {
        id: testRestBId,
        name: 'Lockdown Bistro B',
        slug: `lockdown-bistro-b-${timestamp}`,
        cuisine: 'Swahili',
        address: '456 Main St, Mikocheni',
        owner_id: ownerBUserId,
        is_active: true,
        verification_status: 'VERIFIED',
      },
    ]);
    if (restErr) throw new Error(`Restaurant provisioning failed: ${restErr.message}`);

    // 3. Provision Restaurant Memberships
    await adminClient.from('restaurant_members').insert([
      {
        restaurant_id: testRestId,
        user_id: ownerAUserId,
        role: 'OWNER',
        is_active: true,
        status: 'ACTIVE',
      },
      {
        restaurant_id: testRestBId,
        user_id: ownerBUserId,
        role: 'OWNER',
        is_active: true,
        status: 'ACTIVE',
      },
    ]);

    // 4. Provision Branches and Menu Items
    const { error: branchErr } = await adminClient.from('restaurant_branches').insert({
      id: testBranchId,
      restaurant_id: testRestId,
      name: 'Main Branch',
      address: '123 Main St, Mikocheni',
      phone: '+255712345678',
      is_active: true,
      base_delivery_fee_tzs: 2000,
    });
    if (branchErr) throw new Error(`Branch provisioning failed: ${branchErr.message}`);

    const { error: menuErr } = await adminClient.from('menu_items').insert({
      id: testMenuId,
      restaurant_id: testRestId,
      name_en: 'Security Test Biryani',
      name_sw: 'Biryani ya Usalama',
      price_tzs: 10000,
      is_available: true,
      is_archived: false,
    });
    if (menuErr) throw new Error(`Menu item provisioning failed: ${menuErr.message}`);

    const { error: bmiErr } = await adminClient.from('branch_menu_items').insert({
      branch_id: testBranchId,
      menu_item_id: testMenuId,
      price_tzs: 10000,
      is_available: true,
      operational_status: 'IN_STOCK',
    });
    if (bmiErr) throw new Error(`Branch menu item provisioning failed: ${bmiErr.message}`);

    // 5. Provision Merchant Fee Policies (Rest A: 800 bps / 8%, Rest B: 1200 bps / 12%)
    await adminClient.from('merchant_fee_policies').insert([
      {
        restaurant_id: testRestId,
        commission_basis_points: 800,
        commission_fixed_tzs: 0,
      },
      {
        restaurant_id: testRestBId,
        commission_basis_points: 1200,
        commission_fixed_tzs: 0,
      },
    ]);

    // 6. Sign in authenticated clients
    const customerClient = createClient(supabaseUrl, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { error: custSignInErr } = await customerClient.auth.signInWithPassword({ email: customerEmail, password: customerPassword });
    if (custSignInErr) throw new Error(`Customer sign-in failed: ${custSignInErr.message}`);

    const ownerAClient = createClient(supabaseUrl, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { error: ownerASignInErr } = await ownerAClient.auth.signInWithPassword({ email: ownerAEmail, password: ownerAPassword });
    if (ownerASignInErr) throw new Error(`Owner A sign-in failed: ${ownerASignInErr.message}`);

    const ownerBClient = createClient(supabaseUrl, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { error: ownerBSignInErr } = await ownerBClient.auth.signInWithPassword({ email: ownerBEmail, password: ownerBPassword });
    if (ownerBSignInErr) throw new Error(`Owner B sign-in failed: ${ownerBSignInErr.message}`);

    console.log(`  ✓ Test fixtures provisioned: Customer, Owner A, Owner B signed in`);

    // ------------------------------------------------------------------------
    // Group 1: Attack Vectors Verification (All 8 Must Fail)
    // ------------------------------------------------------------------------
    console.log('\n--- Group 1: Attack Vectors Verification (All 8 Must Fail) ---');

    // Attack 1: Direct INSERT into orders
    const fakeOrderId = `ord_fake_${timestamp}`;
    const { error: insertOrderErr } = await customerClient.from('orders').insert({
      id: fakeOrderId,
      order_number: `FAKE-${timestamp}`,
      user_id: customerUserId,
      restaurant_id: testRestId,
      branch_id: testBranchId,
      status: 'PENDING',
      payment_status: 'PENDING',
      subtotal_tzs: 100,
      service_fee_tzs: 0,
      delivery_fee_tzs: 0,
      total_tzs: 100,
      dining_option: 'Takeaway',
    });
    assert(insertOrderErr !== null, `Attack 1 BLOCKED: Direct INSERT into orders rejected (${insertOrderErr?.message})`);

    // Create legitimate order via create_order_secure for update testing
    const { data: realOrderData, error: createErr } = await customerClient.rpc('create_order_secure', {
      p_branch_id: testBranchId,
      p_items: [{ menu_item_id: testMenuId, quantity: 1 }],
      p_fulfillment_type: 'Takeaway',
      p_delivery_zone_id: null,
      p_delivery_quote_id: null,
      p_delivery_address: null,
      p_special_instructions: 'Legitimate order',
    });
    if (createErr || !realOrderData?.order_id) throw new Error(`Failed to setup legitimate order: ${createErr?.message}`);
    const realOrderId = realOrderData.order_id;
    console.log(`  ✓ Seeded legitimate pending order ${realOrderId}`);

    // Attack 2: Direct UPDATE of total_tzs on own pending order
    const { data: hackedTotalData, error: hackTotalErr } = await customerClient
      .from('orders')
      .update({ total_tzs: 50 })
      .eq('id', realOrderId)
      .select();
    assert(
      hackTotalErr !== null || !hackedTotalData || hackedTotalData.length === 0,
      `Attack 2 BLOCKED: Direct UPDATE of total_tzs rejected (${hackTotalErr?.message || '0 rows updated'})`
    );

    // Attack 3: Direct UPDATE of payment_status = 'SUCCESS'
    const { data: hackedPayData, error: hackPayErr } = await customerClient
      .from('orders')
      .update({ payment_status: 'SUCCESS' })
      .eq('id', realOrderId)
      .select();
    assert(
      hackPayErr !== null || !hackedPayData || hackedPayData.length === 0,
      `Attack 3 BLOCKED: Direct UPDATE of payment_status rejected (${hackPayErr?.message || '0 rows updated'})`
    );

    // Attack 4: Direct INSERT into reservations
    const fakeResId = `res_fake_${timestamp}`;
    const { error: insertResErr } = await customerClient.from('reservations').insert({
      id: fakeResId,
      user_id: customerUserId,
      restaurant_id: testRestId,
      branch_id: testBranchId,
      party_size: 4,
      reservation_date: '2026-12-01',
      reservation_time: '08:00 PM',
      status: 'CONFIRMED',
      deposit_amount_tzs: 0,
      is_deposit_paid: true,
    });
    assert(insertResErr !== null, `Attack 4 BLOCKED: Direct INSERT into reservations rejected (${insertResErr?.message})`);

    // Setup an authorized reservation row via adminClient to test update attack
    const realResId = `res_real_${timestamp}`;
    await adminClient.from('reservations').insert({
      id: realResId,
      user_id: customerUserId,
      restaurant_id: testRestId,
      branch_id: testBranchId,
      party_size: 2,
      reservation_date: '2026-12-01',
      reservation_time: '07:30 PM',
      status: 'PENDING_RESTAURANT_APPROVAL',
      deposit_amount_tzs: 20000,
      is_deposit_paid: false,
    });

    // Attack 5: Direct UPDATE of is_deposit_paid = true or deposit_amount_tzs
    const { data: hackedResData, error: hackResErr } = await customerClient
      .from('reservations')
      .update({ is_deposit_paid: true, deposit_amount_tzs: 0 })
      .eq('id', realResId)
      .select();
    assert(
      hackResErr !== null || !hackedResData || hackedResData.length === 0,
      `Attack 5 BLOCKED: Direct UPDATE of is_deposit_paid rejected (${hackResErr?.message || '0 rows updated'})`
    );

    // Attack 6 / (f): Customer attempts direct UPDATE of locked_quote_snapshot on request
    const testCustomReqId = `cm_req_att_${timestamp}`;
    await adminClient.from('custom_meal_requests').insert({
      id: testCustomReqId,
      order_number: `CMR_ATT_${timestamp}`,
      user_id: customerUserId,
      dish_name: 'Attack Test Custom Meal',
      budget_tzs: 30000,
      servings_count: 2,
      dining_option: 'Delivery',
      status: 'PENDING',
    });

    const { data: hackedSnapshotData, error: hackSnapshotErr } = await customerClient
      .from('custom_meal_requests')
      .update({ locked_quote_snapshot: { quoted_price_tzs: 100 } })
      .eq('id', testCustomReqId)
      .select();
    assert(
      hackSnapshotErr !== null || !hackedSnapshotData || hackedSnapshotData.length === 0,
      `Attack (f) BLOCKED: Customer direct UPDATE of locked_quote_snapshot rejected (${hackSnapshotErr?.message || '0 rows updated'})`
    );

    // Attack 7 / (g): Customer attempts direct INSERT into custom_meal_requests
    const fakeCustomReqId = `cm_fake_${timestamp}`;
    const { error: insertCustomErr } = await customerClient.from('custom_meal_requests').insert({
      id: fakeCustomReqId,
      order_number: `CMR_FAKE_${timestamp}`,
      user_id: customerUserId,
      dish_name: 'Forged Custom Meal',
      budget_tzs: 30000,
      servings_count: 3,
      dining_option: 'Delivery',
    });
    assert(insertCustomErr !== null, `Attack (g) BLOCKED: Direct INSERT into custom_meal_requests rejected (${insertCustomErr?.message})`);

    // ------------------------------------------------------------------------
    // Group 2: Legitimate Workflows (All Must Succeed via Authoritative RPCs)
    // ------------------------------------------------------------------------
    console.log('\n--- Group 2: Legitimate RPC Workflows Verification ---');

    // Flow 1: Place an order via create_order_secure
    const { data: flow1Order, error: flow1Err } = await customerClient.rpc('create_order_secure', {
      p_branch_id: testBranchId,
      p_items: [{ menu_item_id: testMenuId, quantity: 2 }],
      p_fulfillment_type: 'Takeaway',
      p_delivery_zone_id: null,
      p_delivery_quote_id: null,
      p_delivery_address: null,
      p_special_instructions: 'Legitimate workflow 1',
    });
    assert(flow1Err === null && flow1Order?.order_id, 'Flow 1: Order created via create_order_secure successfully');
    const flow1OrderId = flow1Order.order_id;

    // Flow 2: Pay in sandbox / confirm payment via confirm_payment_webhook_rpc
    const payRef = `TEST_PAY_${timestamp}`;
    await adminClient.from('payments').insert({
      id: `00000000-0000-4000-d000-${String(timestamp).slice(-12)}`,
      order_id: flow1OrderId,
      restaurant_id: testRestId,
      user_id: customerUserId,
      provider: 'sandbox',
      payment_method: 'AIRTEL_MONEY',
      phone_number: '255712345678',
      merchant_reference: payRef,
      provider_reference: `SANDBOX_${timestamp}`,
      amount_tzs: 20000,
      net_restaurant_payout_tzs: 18400,
      status: 'PENDING',
    });

    const { data: payConfirmRes, error: payConfirmErr } = await adminClient.rpc('confirm_payment_webhook_rpc', {
      p_merchant_reference: payRef,
      p_gateway_reference: `SANDBOX_${timestamp}`,
      p_provider: 'sandbox',
      p_collected_amount: 20000,
      p_event_id: `evt_sb_${timestamp}`,
      p_raw_payload: { data: { collectedCurrency: 'TZS' } },
    });
    assert(payConfirmErr === null && payConfirmRes.success === true, 'Flow 2: Sandbox payment confirmed cleanly via confirm_payment_webhook_rpc');

    // Flow 3: Customer cancellation of a pending order via cancel_customer_order_secure
    const { data: cancelOrderRes, error: cancelOrderErr } = await customerClient.rpc('cancel_customer_order_secure', {
      p_order_id: realOrderId,
      p_cancellation_reason: 'Testing legitimate customer cancellation',
    });
    assert(cancelOrderErr === null && cancelOrderRes?.success === true, 'Flow 3: Pending order cancelled via cancel_customer_order_secure');

    // Flow 4: Restaurant status transitions via transition_restaurant_order
    const { data: transRes, error: transErr } = await ownerAClient.rpc('transition_restaurant_order', {
      p_order_id: flow1OrderId,
      p_next_status: 'ACCEPTED',
      p_estimated_prep_minutes: 25,
    });
    assert(transErr === null && transRes?.success === true, 'Flow 4: Restaurant accepted order via transition_restaurant_order');

    // Flow 5: Cancel reservation via cancel_reservation_secure
    const { data: cancelResResult, error: cancelResErr } = await customerClient.rpc('cancel_reservation_secure', {
      p_reservation_id: realResId,
      p_cancellation_reason: 'Testing legitimate reservation cancellation',
    });
    assert(cancelResErr === null && cancelResResult?.success === true, 'Flow 5: Table reservation cancelled via cancel_reservation_secure');

    // Flow 6 / (h): Full custom meal lifecycle (Create -> Quote -> Lock -> Confirm Payment)
    const { data: customReqRes, error: customReqErr } = await customerClient.rpc('create_structured_custom_meal_request', {
      p_title: 'Special Swahili Feast',
      p_description: 'Authentic pilau with spiced meat',
      p_occasion: 'FAMILY',
      p_servings: 4,
      p_cuisine_type: 'Swahili',
      p_budget_type: 'FIXED',
      p_budget_min_tzs: 30000,
      p_budget_max_tzs: 40000,
      p_spice_level: 'MEDIUM',
      p_ingredients_requested: ['Rice', 'Beef', 'Cardamom'],
      p_ingredients_to_avoid: [],
      p_dietary_tags: ['HALAL'],
      p_allergens: [],
      p_desired_at: new Date(Date.now() + 86400000).toISOString(),
      p_quote_deadline: new Date(Date.now() + 3600000).toISOString(),
      p_fulfillment_mode: 'RESTAURANT_DELIVERY',
      p_customer_area: 'Mikocheni',
      p_landmark: 'Near Palm Village',
      p_exact_delivery_address: '123 Beach Road',
      p_exact_delivery_phone: '255712345678',
      p_reference_images: [],
    });
    assert(customReqErr === null && customReqRes?.request_id, 'Flow (h) Step 1: Custom meal request created via RPC');
    const flowCustomReqId = customReqRes.request_id;

    // Restaurant A submits structured quote
    const { data: quoteRes, error: quoteErr } = await ownerAClient.rpc('submit_structured_restaurant_quote', {
      p_request_id: flowCustomReqId,
      p_restaurant_id: testRestId,
      p_branch_id: testBranchId,
      p_items: [{ name: 'Spiced Pilau Platter', quantity: 1, unit_price_tzs: 35000 }],
      p_delivery_fee_tzs: 3000,
      p_estimated_prep_minutes: 45,
      p_promised_ready_at: new Date(Date.now() + 7200000).toISOString(),
      p_fulfillment_mode: 'RESTAURANT_DELIVERY',
      p_restaurant_note: 'Freshly prepared with authentic Zanzibar spices',
      p_substitution_notes: null,
      p_dietary_acknowledged: true,
      p_allergy_acknowledged: true,
      p_valid_until: new Date(Date.now() + 86400000).toISOString(),
    });
    assert(quoteErr === null && (quoteRes?.quote_id || quoteRes?.id), 'Flow (h) Step 2: Restaurant quote submitted via submit_structured_restaurant_quote RPC');
    const flowQuoteId = quoteRes?.quote_id || quoteRes?.id;

    // Customer locks winning quote
    const { data: lockRes, error: lockErr } = await customerClient.rpc('lock_custom_meal_quote_selection', {
      p_request_id: flowCustomReqId,
      p_quote_id: flowQuoteId,
    });
    assert(
      lockErr === null && (lockRes?.success === true || lockRes?.status === 'QUOTE_ACCEPTED'),
      'Flow (h) Step 3: Customer locked winning quote via lock_custom_meal_quote_selection'
    );

    // Confirm payment for custom meal
    const customPayRef = `CUSTOM_PAY_${timestamp}`;
    await adminClient.from('payments').insert({
      id: `00000000-0000-4000-e000-${String(timestamp).slice(-12)}`,
      order_id: null,
      restaurant_id: testRestId,
      user_id: customerUserId,
      provider: 'sandbox',
      payment_method: 'AIRTEL_MONEY',
      phone_number: '255712345678',
      merchant_reference: customPayRef,
      provider_reference: `SANDBOX_CUSTOM_${timestamp}`,
      amount_tzs: 38500,
      net_restaurant_payout_tzs: 34960,
      status: 'PENDING',
    });
    const { data: customPayConfirm, error: customPayConfirmErr } = await adminClient.rpc('confirm_payment_webhook_rpc', {
      p_merchant_reference: customPayRef,
      p_gateway_reference: `SANDBOX_CUSTOM_${timestamp}`,
      p_provider: 'sandbox',
      p_collected_amount: 38500,
      p_event_id: `evt_sb_custom_${timestamp}`,
      p_raw_payload: { data: { collectedCurrency: 'TZS' } },
    });
    assert(customPayConfirmErr === null && customPayConfirm.success === true, 'Flow (h) Step 4: Sandbox payment for custom meal confirmed cleanly');

    // Attack 8 / (i): Restaurant attempts direct UPDATE of quoted_price_tzs on locked quote
    const { data: hackedQuoteData, error: hackQuoteErr } = await ownerAClient
      .from('restaurant_quotes')
      .update({ quoted_price_tzs: 50000 })
      .eq('id', flowQuoteId)
      .select();
    assert(
      hackQuoteErr !== null || !hackedQuoteData || hackedQuoteData.length === 0,
      `Attack (i) BLOCKED: Restaurant direct UPDATE of quoted_price_tzs on locked quote rejected (${hackQuoteErr?.message || '0 rows updated'})`
    );

    // ------------------------------------------------------------------------
    // Group 3: Authorization & Read Access Verifications
    // ------------------------------------------------------------------------
    console.log('\n--- Group 3: Authorization & Read Permissions Verification ---');

    // 1. Booking Read Permissions
    // Customer can read own reservation
    const { data: custResData, error: custResErr } = await customerClient
      .from('reservations')
      .select('id, user_id, restaurant_id')
      .eq('id', realResId);
    assert(custResErr === null && custResData?.length === 1, 'Read Check 1: Customer can read own table booking');

    // Restaurant A owner can read Restaurant A's reservation
    const { data: ownerAResData, error: ownerAResErr } = await ownerAClient
      .from('reservations')
      .select('id, user_id, restaurant_id')
      .eq('id', realResId);
    assert(ownerAResErr === null && ownerAResData?.length === 1, "Read Check 2: Restaurant A owner can read Restaurant A's bookings");

    // Restaurant B owner CANNOT read Restaurant A's reservation
    const { data: ownerBResData, error: ownerBResErr } = await ownerBClient
      .from('reservations')
      .select('id, user_id, restaurant_id')
      .eq('id', realResId);
    assert(ownerBResErr === null && (!ownerBResData || ownerBResData.length === 0), "Read Check 3: Restaurant B owner CANNOT read Restaurant A's bookings (tenant isolation)");

    // 2. Merchant Fee Policy Privacy (User Requirement 1)
    // Customer CANNOT read merchant_fee_policies (returns 0 rows)
    const { data: custFeeData, error: custFeeErr } = await customerClient
      .from('merchant_fee_policies')
      .select('*');
    assert(
      custFeeErr === null && (!custFeeData || custFeeData.length === 0),
      'Fee Privacy 1: Customer CANNOT read merchant_fee_policies (0 rows returned)'
    );

    // Restaurant A owner CAN read Restaurant A's fee policy (800 bps)
    const { data: ownerAFeeData, error: ownerAFeeErr } = await ownerAClient
      .from('merchant_fee_policies')
      .select('*')
      .eq('restaurant_id', testRestId);
    assert(
      ownerAFeeErr === null && ownerAFeeData?.length === 1 && ownerAFeeData[0].commission_basis_points === 800,
      "Fee Privacy 2: Restaurant A owner CAN read own fee policy (800 bps)"
    );

    // Restaurant A owner CANNOT read Restaurant B's fee policy (returns 0 rows)
    const { data: ownerASeeBData, error: ownerASeeBErr } = await ownerAClient
      .from('merchant_fee_policies')
      .select('*')
      .eq('restaurant_id', testRestBId);
    assert(
      ownerASeeBErr === null && (!ownerASeeBData || ownerASeeBData.length === 0),
      "Fee Privacy 3: Restaurant A owner CANNOT read Restaurant B's fee policy (0 rows returned)"
    );

    // Restaurant B owner CAN read Restaurant B's fee policy (1200 bps)
    const { data: ownerBFeeData, error: ownerBFeeErr } = await ownerBClient
      .from('merchant_fee_policies')
      .select('*')
      .eq('restaurant_id', testRestBId);
    assert(
      ownerBFeeErr === null && ownerBFeeData?.length === 1 && ownerBFeeData[0].commission_basis_points === 1200,
      "Fee Privacy 4: Restaurant B owner CAN read own fee policy (1200 bps)"
    );

    // Restaurant B owner CANNOT read Restaurant A's fee policy (returns 0 rows)
    const { data: ownerBSeeAData, error: ownerBSeeAErr } = await ownerBClient
      .from('merchant_fee_policies')
      .select('*')
      .eq('restaurant_id', testRestId);
    assert(
      ownerBSeeAErr === null && (!ownerBSeeAData || ownerBSeeAData.length === 0),
      "Fee Privacy 5: Restaurant B owner CANNOT read Restaurant A's fee policy (0 rows returned)"
    );

  } finally {
    // Teardown test artifacts
    console.log('\n--- Teardown: Cleaning Test Records ---');
    try { if (customerUserId) await adminClient.auth.admin.deleteUser(customerUserId); } catch {}
    try { if (ownerAUserId) await adminClient.auth.admin.deleteUser(ownerAUserId); } catch {}
    try { if (ownerBUserId) await adminClient.auth.admin.deleteUser(ownerBUserId); } catch {}
    try { await adminClient.from('restaurants').delete().in('id', [testRestId, testRestBId]); } catch {}
    console.log('  ✓ Test teardown complete');
  }

  console.log('\n================================================================');
  console.log(`✓ ALL DIRECT WRITE LOCKDOWN & PRIVACY CHECKS PASSED: ${passed} checks passed`);
  console.log('================================================================\n');
}

main().catch((err) => {
  console.error('\nFatal test runner error:', err);
  process.exit(1);
});
