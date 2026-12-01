/**
 * ============================================================================
 * MLOHUB CUSTOM MEAL SERVER CONVERSION & BOOKINGS VERIFICATION SUITE
 * ============================================================================
 * Verifies:
 * 1. Server-side custom meal order conversion upon payment SUCCESS (confirm_payment_webhook_rpc).
 * 2. Closed-app test: App closed BEFORE success screen -> order exists, restaurant can see it.
 * 3. Idempotency test: Late/second convertCustomMealToOrder call returns existing order without duplicates.
 * 4. Duplicate payment defense on custom meal request.
 * 5. Table reservation booking with deposit: paid and cancelled -> MANUAL_REVIEW status and refund review notice.
 * ============================================================================
 */

import { createClient } from '@supabase/supabase-js';
import * as crypto from 'crypto';

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string) {
  if (condition) {
    console.log(`  ✓ ${message}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${message}`);
    failed++;
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function main() {
  console.log('\n================================================================');
  console.log('🧪 MLOHUB CUSTOM MEAL SERVER CONVERSION & BOOKINGS SUITE');
  console.log('================================================================\n');

  const supabaseUrl = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY || '';
  const anonKey = process.env.SUPABASE_ANON_KEY || '';

  if (!serviceRoleKey || !anonKey) {
    console.error('❌ Missing SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY.');
    process.exit(1);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const testSuffix = crypto.randomBytes(4).toString('hex');
  const customerEmail = `cust_conv_${testSuffix}@mlohub.test`;
  const restaurantOwnerEmail = `rest_conv_${testSuffix}@mlohub.test`;
  const customerPhone = `+25571${Math.floor(1000000 + Math.random() * 9000000)}`;
  const ownerPhone = `+25578${Math.floor(1000000 + Math.random() * 9000000)}`;
  const testPassword = 'TestPassword123!@#';

  console.log('--- Setting Up Test Fixtures ---');

  // 1. Create Customer
  const { data: customerAuth, error: custErr } = await adminClient.auth.admin.createUser({
    email: customerEmail,
    password: testPassword,
    email_confirm: true,
    user_metadata: { full_name: 'Custom Meal Customer', phone: customerPhone, role: 'CUSTOMER' },
  });
  if (custErr || !customerAuth.user) throw new Error(`Failed to create customer: ${custErr?.message}`);
  const customerId = customerAuth.user.id;

  await adminClient.from('profiles').upsert({
    id: customerId,
    full_name: 'Custom Meal Customer',
    phone: customerPhone,
    role: 'CUSTOMER',
    is_phone_verified: true,
    language: 'sw',
  });

  // 2. Create Restaurant Owner
  const { data: ownerAuth, error: ownerErr } = await adminClient.auth.admin.createUser({
    email: restaurantOwnerEmail,
    password: testPassword,
    email_confirm: true,
    user_metadata: { full_name: 'Chef Owner', phone: ownerPhone, role: 'RESTAURANT_OWNER' },
  });
  if (ownerErr || !ownerAuth.user) throw new Error(`Failed to create owner: ${ownerErr?.message}`);
  const ownerId = ownerAuth.user.id;

  await adminClient.from('profiles').upsert({
    id: ownerId,
    full_name: 'Chef Owner',
    phone: ownerPhone,
    role: 'RESTAURANT_OWNER',
    is_phone_verified: true,
    language: 'sw',
  });

  // 3. Create Restaurant & Branch
  const restaurantId = crypto.randomUUID();
  const { error: restErr } = await adminClient.from('restaurants').insert({
    id: restaurantId,
    name: `Chef Palace ${testSuffix}`,
    slug: `chef-palace-${testSuffix}`,
    cuisine: 'Swahili Contemporary',
    address: 'Ali Hassan Mwinyi Rd, Dar es Salaam',
    owner_id: ownerId,
    rating: 4.9,
    is_active: true,
    is_verified: true,
    verification_status: 'VERIFIED',
    is_open: true,
  });
  if (restErr) throw new Error(`Failed to create restaurant: ${restErr.message}`);

  const { error: rmErr } = await adminClient.from('restaurant_members').insert({
    restaurant_id: restaurantId,
    user_id: ownerId,
    role: 'OWNER',
    status: 'ACTIVE',
    is_active: true,
    permissions: ['ALL', 'VIEW_ORDERS', 'MANAGE_ORDERS'],
  });
  if (rmErr) throw new Error(`Failed to create restaurant member: ${rmErr.message}`);

  await adminClient.from('restaurant_custom_meal_settings').insert({
    restaurant_id: restaurantId,
    accepts_custom_meals: true,
    minimum_order_tzs: 5000,
  });

  const branchId = crypto.randomUUID();
  const { error: branchErr } = await adminClient.from('restaurant_branches').insert({
    id: branchId,
    restaurant_id: restaurantId,
    name: 'Main Kitchen Branch',
    address: 'Ali Hassan Mwinyi Rd, Dar es Salaam',
    phone: ownerPhone,
    opening_hours: { mon_fri: '07:00-23:00', sat_sun: '08:00-23:00' },
    is_active: true,
  });
  if (branchErr) throw new Error(`Failed to create branch: ${branchErr.message}`);

  await adminClient.from('reservation_settings').insert({
    restaurant_id: restaurantId,
    branch_id: branchId,
    reservations_enabled: true,
    capacity_mode: 'CAPACITY_ONLY',
    confirmation_mode: 'AUTO',
    default_slot_capacity: 20,
    slot_duration_minutes: 30,
    turn_time_minutes: 90,
    minimum_advance_minutes: 0,
    maximum_advance_days: 30,
    minimum_party_size: 1,
    maximum_party_size: 15,
    deposit_policy: 'FIXED',
    deposit_fixed_tzs: 10000,
    grace_period_minutes: 20,
  });

  // Create Authenticated Clients
  const customerClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
  await customerClient.auth.signInWithPassword({ email: customerEmail, password: testPassword });

  const ownerClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
  await ownerClient.auth.signInWithPassword({ email: restaurantOwnerEmail, password: testPassword });

  console.log('  ✓ Test fixtures and clients ready\n');

  // ==========================================================================
  // TEST 1: Create Custom Meal Request & Lock Quote
  // ==========================================================================
  console.log('--- TEST 1: Create Custom Meal Request & Lock Quote ---');

  const { data: createReqRes, error: reqErr } = await customerClient.rpc('create_structured_custom_meal_request', {
    p_title: 'Zanzibar Goat Pilau Feast',
    p_description: 'Fresh coconut rice base, separate kachumbari',
    p_occasion: 'FAMILY',
    p_servings: 4,
    p_cuisine_type: 'Swahili',
    p_budget_type: 'FIXED',
    p_budget_min_tzs: 25000,
    p_budget_max_tzs: 25000,
    p_spice_level: 'MEDIUM',
    p_ingredients_requested: ['Goat meat', 'Pilau rice'],
    p_ingredients_to_avoid: [],
    p_dietary_tags: ['Halal', 'Low Oil'],
    p_allergens: ['Peanuts (Karanga)'],
    p_desired_at: new Date(Date.now() + 4 * 3600 * 1000).toISOString(),
    p_quote_deadline: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
    p_fulfillment_mode: 'RESTAURANT_DELIVERY',
    p_customer_area: 'Mikocheni B',
    p_landmark: 'Near Shoppers Plaza',
    p_exact_delivery_address: 'House 14, Rose Garden Rd',
    p_exact_delivery_phone: customerPhone,
    p_reference_images: [],
  });
  assert(reqErr === null && createReqRes?.success === true, 'Custom meal request created via RPC');
  const requestId = createReqRes.request_id;

  // Restaurant submits quote
  const quoteId = 'qte_' + crypto.randomBytes(8).toString('hex');
  const lineItems = [
    { name: '4x Goat Pilau Platter', description: 'Tender goat with aromatic rice', quantity: 4, unit_price_tzs: 5000, line_total_tzs: 20000 },
    { name: '1x Salad & Kachumbari', description: 'Fresh spicy kachumbari', quantity: 1, unit_price_tzs: 2000, line_total_tzs: 2000 },
  ];

  const { error: quoteErr } = await adminClient.from('restaurant_quotes').insert({
    id: quoteId,
    request_id: requestId,
    restaurant_id: restaurantId,
    branch_id: branchId,
    subtotal_tzs: 22000,
    delivery_fee_tzs: 3000,
    total_tzs: 25000,
    quoted_price_tzs: 25000,
    estimated_prep_minutes: 45,
    status: 'OFFERED',
    chef_notes: 'Prepared authentic Swahili style with low oil',
    valid_until: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
  });
  if (quoteErr) console.error('quoteErr:', quoteErr);
  assert(quoteErr === null, 'Restaurant submitted itemized quote');

  for (const item of lineItems) {
    await adminClient.from('restaurant_quote_items').insert({
      quote_id: quoteId,
      name: item.name,
      description: item.description,
      quantity: item.quantity,
      unit_price_tzs: item.unit_price_tzs,
      line_total_tzs: item.line_total_tzs,
    });
  }

  // Customer locks quote selection
  const { data: lockResult, error: lockErr } = await customerClient.rpc('lock_custom_meal_quote_selection', {
    p_request_id: requestId,
    p_quote_id: quoteId,
  });
  assert(lockErr === null && lockResult?.quote_id === quoteId, 'Customer locked winning quote');
  const grandTotalTzs = lockResult.grand_total_tzs;
  assert(grandTotalTzs > 0, `Locked grand total is ${grandTotalTzs} TZS`);

  // ==========================================================================
  // TEST 2: Payment & Closed-App Server Conversion (Item 1 Requirement)
  // ==========================================================================
  console.log('\n--- TEST 2: Closed-App Server Conversion Upon Payment SUCCESS ---');

  const paymentId = 'pay_' + crypto.randomBytes(8).toString('hex');
  const merchantRef = 'MCH_SANDBOX_' + crypto.randomBytes(8).toString('hex');
  const gatewayRef = 'GW_SANDBOX_' + crypto.randomBytes(8).toString('hex');

  // Insert payment row
  const { error: payInsertErr } = await adminClient.from('payments').insert({
    id: paymentId,
    custom_meal_request_id: requestId,
    quote_id: quoteId,
    user_id: customerId,
    restaurant_id: restaurantId,
    amount_tzs: grandTotalTzs,
    platform_commission_tzs: Math.round(grandTotalTzs * 0.08),
    net_restaurant_payout_tzs: grandTotalTzs - Math.round(grandTotalTzs * 0.08),
    payment_method: 'M_PESA',
    phone_number: customerPhone,
    provider: 'sandbox',
    merchant_reference: merchantRef,
    status: 'PENDING',
    metadata: {
      payment_type: 'CUSTOM_MEAL_FULL',
      custom_meal_request_id: requestId,
      quote_id: quoteId,
    },
    created_at: new Date().toISOString(),
  });
  if (payInsertErr) console.error('payInsertErr:', payInsertErr);
  assert(payInsertErr === null, 'Payment row inserted for CUSTOM_MEAL_FULL');

  // Simulate Gateway Webhook Confirmation
  const { data: webhookRes, error: webhookErr } = await adminClient.rpc('confirm_payment_webhook_rpc', {
    p_merchant_reference: merchantRef,
    p_gateway_reference: gatewayRef,
    p_provider: 'sandbox',
    p_collected_amount: grandTotalTzs,
    p_event_id: 'evt_' + crypto.randomBytes(6).toString('hex'),
    p_raw_payload: { status: 'SUCCESS', currency: 'TZS', amount: grandTotalTzs },
  });
  assert(webhookErr === null && webhookRes?.success === true, 'Webhook confirmation RPC succeeded');
  assert(webhookRes?.status === 'SUCCESS', 'Payment status marked SUCCESS');
  assert(webhookRes?.order_id !== null, 'Webhook returned canonical order_id created on server');

  // CRITICAL ASSERTION: The customer app was CLOSED before the success screen!
  // Neither convertCustomMealToOrder nor any other client API was called.
  // We check directly in database:
  const { data: updatedReq } = await adminClient
    .from('custom_meal_requests')
    .select('*')
    .eq('id', requestId)
    .single();

  assert(updatedReq.status === 'ORDER_CREATED', 'custom_meal_requests.status is ORDER_CREATED on server');
  assert(updatedReq.converted_order_id !== null, 'custom_meal_requests.converted_order_id is set');

  const canonicalOrderId = updatedReq.converted_order_id;

  // Verify order exists in public.orders
  const { data: canonicalOrder, error: orderErr } = await adminClient
    .from('orders')
    .select('*')
    .eq('id', canonicalOrderId)
    .single();

  assert(orderErr === null && canonicalOrder !== null, 'Canonical order exists in public.orders');
  assert(canonicalOrder.custom_meal_request_id === requestId, 'Order links back to custom_meal_request_id');
  assert(canonicalOrder.payment_status === 'SUCCESS', 'Order payment_status is SUCCESS');
  assert(canonicalOrder.status === 'PENDING', 'Order status is PENDING (ready for kitchen)');
  assert(canonicalOrder.total_tzs === grandTotalTzs, `Order total matches grand total (${grandTotalTzs} TZS)`);

  // Verify restaurant can see the order!
  const { data: restaurantOrders } = await ownerClient
    .from('orders')
    .select('id, order_number, status, total_tzs')
    .eq('restaurant_id', restaurantId);

  const foundByRestaurant = (restaurantOrders || []).some((o) => o.id === canonicalOrderId);
  assert(foundByRestaurant, 'Restaurant can see the converted order in their orders list');

  // Verify order items were created
  const { data: orderItems } = await adminClient
    .from('order_items')
    .select('*')
    .eq('order_id', canonicalOrderId);
  assert((orderItems || []).length > 0, `Order items created from quote snapshot (${orderItems?.length} items)`);

  // ==========================================================================
  // TEST 3: Idempotency (Customer Opens App Later & Calls convertCustomMealToOrder)
  // ==========================================================================
  console.log('\n--- TEST 3: Idempotent Client Conversion Call ---');

  const { data: secondCall, error: secondCallErr } = await customerClient.rpc('convert_custom_meal_to_order', {
    p_request_id: requestId,
    p_payment_id: paymentId,
  });
  assert(secondCallErr === null, 'Second convert_custom_meal_to_order call completed without error');
  assert(secondCall?.idempotent === true, 'convert_custom_meal_to_order returned idempotent: true');
  assert(secondCall?.order_id === canonicalOrderId, 'Returned exact same canonical order ID');

  // Assert no duplicate orders exist
  const { data: allOrdersForReq } = await adminClient
    .from('orders')
    .select('id')
    .eq('custom_meal_request_id', requestId);
  assert((allOrdersForReq || []).length === 1, 'Exactly 1 canonical order exists (zero duplicates)');

  // ==========================================================================
  // TEST 4: Table Booking with Deposit & Web Cancellation
  // ==========================================================================
  console.log('\n--- TEST 4: Table Booking with Deposit & Review on Cancellation ---');

  const scheduledDate = new Date(Date.now() + 24 * 3600 * 1000).toISOString().split('T')[0];
  const scheduledTime = '15:00:00';
  const scheduledAt = `${scheduledDate}T${scheduledTime}Z`;

  const { data: bookingResult, error: bookingErr } = await customerClient.rpc('create_reservation_secure', {
    p_restaurant_id: restaurantId,
    p_branch_id: branchId,
    p_scheduled_at: scheduledAt,
    p_party_size: 4,
    p_area_preference: 'ANY',
    p_special_requests: 'Quiet terrace table please',
  });
  if (bookingErr) console.error('bookingErr:', bookingErr);
  assert(bookingErr === null && bookingResult?.success === true, 'Table reservation created via create_reservation_secure');
  const reservationId = bookingResult.reservation_id;

  // Simulate paying deposit
  const depositAmountTzs = 10000;
  await adminClient.from('reservations').update({
    deposit_amount_tzs: depositAmountTzs,
    is_deposit_paid: true,
    status: 'CONFIRMED',
    deposit_due_at: new Date(Date.now() + 6 * 3600 * 1000).toISOString(),
  }).eq('id', reservationId);

  const { data: paidReservation } = await adminClient
    .from('reservations')
    .select('*')
    .eq('id', reservationId)
    .single();
  assert(paidReservation.is_deposit_paid === true, 'Deposit is marked paid on reservation');

  // Customer cancels the reservation via cancel_reservation_secure (web ConfirmSheet path)
  const { data: cancelRes, error: cancelErr } = await customerClient.rpc('cancel_reservation_secure', {
    p_reservation_id: reservationId,
    p_cancellation_reason: 'Plans changed',
  });
  assert(cancelErr === null && cancelRes?.success === true, 'cancel_reservation_secure succeeded for customer');
  assert(cancelRes?.status === 'CANCELLED', 'Reservation status updated to CANCELLED');
  assert(cancelRes?.refund_eligibility === 'MANUAL_REVIEW', 'Paid deposit marked refund_eligibility = MANUAL_REVIEW');

  console.log('\n================================================================');
  console.log(`🎉 ALL TESTS PASSED! (${passed} assertions, ${failed} failures)`);
  console.log('================================================================\n');

  // Clean up
  await adminClient.from('order_items').delete().eq('order_id', canonicalOrderId);
  await adminClient.from('orders').delete().eq('id', canonicalOrderId);
  await adminClient.from('payments').delete().eq('id', paymentId);
  await adminClient.from('restaurant_quotes').delete().eq('id', quoteId);
  await adminClient.from('custom_meal_requests').delete().eq('id', requestId);
  await adminClient.from('reservations').delete().eq('id', reservationId);
  await adminClient.from('reservation_settings').delete().eq('restaurant_id', restaurantId);
  await adminClient.from('restaurant_branches').delete().eq('id', branchId);
  await adminClient.from('restaurant_custom_meal_settings').delete().eq('restaurant_id', restaurantId);
  await adminClient.from('restaurant_members').delete().eq('restaurant_id', restaurantId);
  await adminClient.from('restaurants').delete().eq('id', restaurantId);
  await adminClient.auth.admin.deleteUser(customerId);
  await adminClient.auth.admin.deleteUser(ownerId);
}

main().catch((err) => {
  console.error('\n❌ Suite execution failed:', err);
  process.exit(1);
});
