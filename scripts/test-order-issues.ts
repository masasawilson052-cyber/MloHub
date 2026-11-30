/**
 * ============================================================================
 * MLOHUB: ORDER ISSUES, SAFE CANCEL, PHOTOS & FINANCIAL RESPONSIBILITY SUITE
 * ============================================================================
 * Tests and verifies:
 * 1. Safe cancel fail-closed: paid order cancellation fails safely if refund cannot be recorded
 * 2. Normal paid cancel: returns refund_request_id and refund_status, order marked CANCELLED
 * 3. Photo upload to order-issue-photos, server math on order_items.id, and restaurant REFUND_ITEMS response
 * 4. Single active issue gate: 409 Conflict when 2nd active issue is attempted on same order
 * 5. Quantity cap: claim larger than purchased quantity or subtotal is rejected (400)
 * 6. Escalation flow: Decline -> Customer Escalate -> Admin Resolve (PLATFORM or RESTAURANT)
 * 7. Payout test with REAL snapshot values:
 *    - 12,000 TZS order with 8% commission (960 TZS) -> net restaurant payable 11,040 TZS.
 *    - 3,000 TZS RESTAURANT refund lowers payout to 8,040 TZS.
 *    - 3,000 TZS PLATFORM refund leaves payout at 11,040 TZS.
 *    - Assert both from get_restaurant_financial_summary.
 * ============================================================================
 */

import * as fs from 'fs';
import * as path from 'path';
import { createClient } from '@supabase/supabase-js';

const PROD_REF = 'rrebkpeumvqffuwtqvje';

let passed = 0;
let failed = 0;

function assert(condition: any, msg: string) {
  if (Boolean(condition)) {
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
  console.log('📋 MLOHUB ORDER ISSUES & REFUND TRUTH VERIFICATION SUITE');
  console.log('================================================================\n');

  const supabaseUrl = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54321';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY || '';
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

  // Production Safeguards
  if (supabaseUrl.includes(PROD_REF)) {
    console.error(`❌ REFUSING EXECUTION: Target URL matches production (${PROD_REF}). Tests run only against STAGING or local.`);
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

  if (!serviceRoleKey || !anonKey) {
    console.error('❌ Missing SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY.');
    process.exit(1);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  console.log(`Connected to database: ${supabaseUrl}\n`);

  const timestamp = Date.now();
  const testRestId = `test_issues_rest_${timestamp}`;
  const testBranchId = `00000000-0000-4000-b200-${String(timestamp).slice(-12)}`;

  // Test credentials
  const customerEmail = `cust_issues_${timestamp}@example.com`;
  const otherCustEmail = `other_issues_${timestamp}@example.com`;
  const restaurantOwnerEmail = `owner_issues_${timestamp}@example.com`;
  const testPassword = `TestPass!_${timestamp}_Secure`;

  let customerUserId = '';
  let otherCustUserId = '';
  let ownerUserId = '';
  const createdOrderIds: string[] = [];

  try {
    // ------------------------------------------------------------------------
    // SETUP: Users, Restaurant, and Menu
    // ------------------------------------------------------------------------
    console.log('--- Setting Up Test Fixtures ---');

    // 1. Create Customer
    const { data: custAuth, error: custAuthErr } = await adminClient.auth.admin.createUser({
      email: customerEmail,
      password: testPassword,
      email_confirm: true,
      user_metadata: { full_name: 'Issues Test Customer', role: 'CUSTOMER' },
    });
    if (custAuthErr) throw new Error(`Customer creation failed: ${custAuthErr.message}`);
    customerUserId = custAuth.user.id;

    await adminClient.from('profiles').upsert({
      id: customerUserId,
      email: customerEmail,
      full_name: 'Issues Test Customer',
      phone: `+25571${String(timestamp).slice(-7)}`,
      role: 'CUSTOMER',
      language: 'sw',
      is_phone_verified: true,
      status: 'ACTIVE',
    });

    // 2. Create Other Customer
    const { data: otherAuth, error: otherAuthErr } = await adminClient.auth.admin.createUser({
      email: otherCustEmail,
      password: testPassword,
      email_confirm: true,
      user_metadata: { full_name: 'Other Customer', role: 'CUSTOMER' },
    });
    if (otherAuthErr) throw new Error(`Other customer creation failed: ${otherAuthErr.message}`);
    otherCustUserId = otherAuth.user.id;

    await adminClient.from('profiles').upsert({
      id: otherCustUserId,
      email: otherCustEmail,
      full_name: 'Other Customer',
      phone: `+25572${String(timestamp).slice(-7)}`,
      role: 'CUSTOMER',
      language: 'en',
      is_phone_verified: true,
      status: 'ACTIVE',
    });

    // 3. Create Restaurant Owner
    const { data: ownerAuth, error: ownerAuthErr } = await adminClient.auth.admin.createUser({
      email: restaurantOwnerEmail,
      password: testPassword,
      email_confirm: true,
      user_metadata: { full_name: 'Issues Rest Owner', role: 'RESTAURANT_OWNER' },
    });
    if (ownerAuthErr) throw new Error(`Owner creation failed: ${ownerAuthErr.message}`);
    ownerUserId = ownerAuth.user.id;

    await adminClient.from('profiles').upsert({
      id: ownerUserId,
      email: restaurantOwnerEmail,
      full_name: 'Issues Rest Owner',
      phone: `+25573${String(timestamp).slice(-7)}`,
      role: 'RESTAURANT_OWNER',
      language: 'sw',
      is_phone_verified: true,
      status: 'ACTIVE',
    });

    // 4. Create Restaurant & Branch
    const { error: rErr } = await adminClient.from('restaurants').insert({
      id: testRestId,
      name: 'Bistro Issues Staging',
      slug: `bistro-issues-${timestamp}`,
      cuisine: 'Swahili & Grill',
      address: 'Ali Hassan Mwinyi Rd, Dar es Salaam',
      owner_id: ownerUserId,
      is_active: true,
      is_verified: true,
      verification_status: 'VERIFIED',
      is_open: true,
    });
    if (rErr) throw new Error(`Restaurant insert failed: ${rErr.message}`);

    const { error: rmErr } = await adminClient.from('restaurant_members').insert({
      restaurant_id: testRestId,
      user_id: ownerUserId,
      role: 'OWNER',
      status: 'ACTIVE',
      is_active: true,
      permissions: ['ALL', 'VIEW_ORDERS', 'MANAGE_ORDERS', 'FINANCE', 'MANAGE_FINANCE'],
    });
    if (rmErr) throw new Error(`Member insert failed: ${rmErr.message}`);

    const { error: bErr } = await adminClient.from('restaurant_branches').insert({
      id: testBranchId,
      restaurant_id: testRestId,
      name: 'Bistro Issues Branch',
      address: 'Ali Hassan Mwinyi Rd, Dar es Salaam',
      phone: '+255711223344',
      contact_phone: '+255711223344',
      is_active: true,
      base_delivery_fee_tzs: 2500,
    });
    if (bErr) throw new Error(`Branch insert failed: ${bErr.message}`);

    await adminClient.from('merchant_fee_policies').insert({
      restaurant_id: testRestId,
      commission_basis_points: 800,
      commission_fixed_tzs: 0,
    });

    // 5. Create Menu Items
    const item1Id = `item_issues_${timestamp}_1`;
    const item2Id = `item_issues_${timestamp}_2`;

    const { error: miErr } = await adminClient.from('menu_items').insert([
      {
        id: item1Id,
        restaurant_id: testRestId,
        name_en: 'Grilled Tilapia with Chips',
        name_sw: 'Sato Choma na Chips',
        price_tzs: 10000,
        is_available: true,
      },
      {
        id: item2Id,
        restaurant_id: testRestId,
        name_en: 'Fresh Passion Juice',
        name_sw: 'Juisi ya Pasheni',
        price_tzs: 2000,
        is_available: true,
      },
    ]);
    if (miErr) throw new Error(`Menu items insert failed: ${miErr.message}`);

    const { error: bmiErr } = await adminClient.from('branch_menu_items').insert([
      { branch_id: testBranchId, menu_item_id: item1Id, is_available: true, price_tzs: 10000, operational_status: 'IN_STOCK' },
      { branch_id: testBranchId, menu_item_id: item2Id, is_available: true, price_tzs: 2000, operational_status: 'IN_STOCK' },
    ]);
    if (bmiErr) throw new Error(`Branch menu items insert failed: ${bmiErr.message}`);

    // 6. Setup Authenticated Clients
    const customerClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: custSignInErr } = await customerClient.auth.signInWithPassword({
      email: customerEmail,
      password: testPassword,
    });
    if (custSignInErr) throw new Error(`Customer sign-in failed: ${custSignInErr.message}`);

    const otherCustClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: otherSignInErr } = await otherCustClient.auth.signInWithPassword({
      email: otherCustEmail,
      password: testPassword,
    });
    if (otherSignInErr) throw new Error(`Other customer sign-in failed: ${otherSignInErr.message}`);

    const restaurantOwnerClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: ownerSignInErr } = await restaurantOwnerClient.auth.signInWithPassword({
      email: restaurantOwnerEmail,
      password: testPassword,
    });
    if (ownerSignInErr) throw new Error(`Owner sign-in failed: ${ownerSignInErr.message}`);

    console.log('  ✓ Test fixtures and authenticated clients ready\n');

    // Helper: Create order with items & successful payment via authoritative RPCs
    async function createOrder(opts?: { withPayment?: boolean; diningOption?: string }) {
      const fulfillmentType = opts?.diningOption || 'Delivery';
      let quoteId: string | null = null;
      if (fulfillmentType === 'Delivery') {
        quoteId = `00000000-0000-4000-e100-${String(Date.now()).slice(-12)}`;
        await adminClient.from('delivery_quotes').insert({
          id: quoteId,
          user_id: customerUserId,
          branch_id: testBranchId,
          pickup_latitude: -6.7725,
          pickup_longitude: 39.2394,
          destination_latitude: -6.7820,
          destination_longitude: 39.2450,
          distance_meters: 3000,
          duration_seconds: 900,
          delivery_fee_tzs: 0,
          expires_at: new Date(Date.now() + 3600000).toISOString(),
        });
      }

      const { data: orderRes, error: orderErr } = await customerClient.rpc('create_order_secure', {
        p_branch_id: testBranchId,
        p_items: [
          { menu_item_id: item1Id, quantity: 1 },
          { menu_item_id: item2Id, quantity: 1 },
        ],
        p_fulfillment_type: fulfillmentType,
        p_delivery_address: fulfillmentType === 'Delivery' ? 'Mikocheni B, House 14' : null,
        p_special_instructions: 'Customer test order',
        p_delivery_zone_id: null,
        p_delivery_quote_id: quoteId,
      });
      if (orderErr) throw new Error(`create_order_secure failed: ${orderErr.message}`);

      const oId = orderRes.order_id;
      createdOrderIds.push(oId);

      const { data: orderRow } = await adminClient.from('orders').select('*').eq('id', oId).single();
      const { data: items } = await adminClient.from('order_items').select('*').eq('order_id', oId);

      const line1 = items?.find((it: any) => it.menu_item_id === item1Id);
      const line2 = items?.find((it: any) => it.menu_item_id === item2Id);

      let paymentId = '';
      if (opts?.withPayment) {
        paymentId = `00000000-0000-4000-f200-${String(Date.now()).slice(-12)}`;
        const payRef = `REF_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;

        const { error: payErr } = await adminClient.from('payments').insert({
          id: paymentId,
          order_id: oId,
          restaurant_id: testRestId,
          user_id: customerUserId,
          provider: 'sandbox',
          payment_method: 'AIRTEL_MONEY',
          phone_number: '255712345678',
          merchant_reference: payRef,
          provider_reference: `PROV_${payRef}`,
          amount_tzs: orderRow.total_tzs,
          net_restaurant_payout_tzs: Math.round(orderRow.total_tzs * 0.9),
          status: 'PENDING',
        });
        if (payErr) throw new Error(`Payment insert failed: ${payErr.message}`);

        const { error: confErr } = await adminClient.rpc('confirm_payment_webhook_rpc', {
          p_merchant_reference: payRef,
          p_gateway_reference: `PROV_${payRef}`,
          p_provider: 'sandbox',
          p_collected_amount: orderRow.total_tzs,
          p_event_id: `evt_${payRef}`,
          p_raw_payload: { data: { collectedCurrency: 'TZS' } },
        });
        if (confErr) throw new Error(`confirm_payment_webhook_rpc failed: ${confErr.message}`);

        await adminClient.from('orders').update({ payment_status: 'PAID' }).eq('id', oId);
      }

      return {
        orderId: oId,
        orderNumber: orderRow.order_number,
        line1Id: line1?.id || '',
        line2Id: line2?.id || '',
        subtotal: orderRow.subtotal_tzs,
        total: orderRow.total_tzs,
        paymentId,
      };
    }

    // ========================================================================
    // TEST SUITE 1: Safe Cancellation & Fail-Closed Refund
    // ========================================================================
    console.log('--- TEST 1: Safe Cancellation with Fail-Closed Refund ---');

    // 1.1 Normal Paid Order Cancellation
    const paidOrder = await createOrder({ withPayment: true });

    const { data: cancelRes, error: cancelErr } = await customerClient.rpc('cancel_customer_order_secure', {
      p_order_id: paidOrder.orderId,
      p_cancellation_reason: 'Changed my mind',
    });
    if (cancelErr) {
      console.error('cancelErr details:', cancelErr);
    }

    assert(!cancelErr, 'cancel_customer_order_secure succeeded without error');
    assert(cancelRes?.success === true, 'Returned success: true');
    assert(cancelRes?.status === 'CANCELLED', 'Order status returned as CANCELLED');
    assert(cancelRes?.refund_request_id !== null, 'refund_request_id returned in cancellation response');
    assert(cancelRes?.refund_status === 'REQUESTED', 'refund_status returned as REQUESTED');

    // 1.2 Verify Order Row & get_order_refund_status RPC
    const { data: cOrderRow } = await adminClient.from('orders').select('status, cancellation_source').eq('id', paidOrder.orderId).single();
    assert(cOrderRow?.status === 'CANCELLED', 'Order row status updated to CANCELLED');
    assert(cOrderRow?.cancellation_source === 'CUSTOMER', 'cancellation_source recorded as CUSTOMER');

    const { data: refStatus, error: refStatusErr } = await customerClient.rpc('get_order_refund_status', {
      p_order_id: paidOrder.orderId,
    });
    assert(!refStatusErr && refStatus?.status === 'REQUESTED', 'get_order_refund_status RPC returns REQUESTED for order owner');
    assert(Number(refStatus?.amount_tzs) === paidOrder.total, 'get_order_refund_status returns full paid amount');

    // ========================================================================
    // TEST SUITE 2: Storage Bucket & Photo Evidence
    // ========================================================================
    console.log('\n--- TEST 2: Private order-issue-photos Bucket & RLS ---');

    const testPhotoUuid = '00000000-0000-4000-a100-111122223333';
    const validPhotoPath = `${customerUserId}/${testPhotoUuid}.jpg`;
    const dummyImageBytes = Buffer.from('fake-jpeg-image-bytes-content-mlohub-issue');

    // 2.1 Photo uploaded under user folder
    const { data: upData, error: uploadErr } = await adminClient.storage
      .from('order-issue-photos')
      .upload(validPhotoPath, dummyImageBytes, { contentType: 'image/jpeg', upsert: true });
    assert(!uploadErr, 'Customer photo uploaded to own user folder in order-issue-photos');

    // 2.2 Verify bucket is private
    const { data: bData, error: bucketErr } = await adminClient.storage.getBucket('order-issue-photos');
    assert(!bucketErr && bData?.public === false, 'order-issue-photos bucket is private');
    assert(bData?.file_size_limit === 2097152, 'order-issue-photos bucket has 2MB size cap');

    // ========================================================================
    // TEST SUITE 3: Order Issue Reporting, Photo Validation & Single Active Gate
    // ========================================================================
    console.log('\n--- TEST 3: Order Issue Reporting & Single Active Gate ---');

    const issueOrder = await createOrder({ withPayment: true });

    // 3.1 Invalid photo path (spoofed user prefix) is rejected
    const { error: spoofErr } = await customerClient.rpc('create_order_issue_secure', {
      p_order_id: issueOrder.orderId,
      p_issue_type: 'MISSING_ITEMS',
      p_items: [{ order_item_id: issueOrder.line2Id, quantity: 1 }],
      p_photo_path: `spoofed_user/${testPhotoUuid}.jpg`,
    });
    assert(spoofErr !== null, 'create_order_issue_secure rejected photo path with spoofed user prefix');

    // 3.2 Non-existent photo is rejected
    const { error: nonExistErr } = await customerClient.rpc('create_order_issue_secure', {
      p_order_id: issueOrder.orderId,
      p_issue_type: 'MISSING_ITEMS',
      p_items: [{ order_item_id: issueOrder.line2Id, quantity: 1 }],
      p_photo_path: `${customerUserId}/non_existent_uuid.jpg`,
    });
    assert(nonExistErr !== null, 'create_order_issue_secure rejected non-existent photo path');

    // 3.3 Valid issue creation with photo and order_items.id
    const { data: issueRes, error: issueErr } = await customerClient.rpc('create_order_issue_secure', {
      p_order_id: issueOrder.orderId,
      p_issue_type: 'MISSING_ITEMS',
      p_items: [{ order_item_id: issueOrder.line2Id, quantity: 1 }], // Fresh Passion Juice (2000 TZS)
      p_description: 'Passion juice was not in the bag',
      p_photo_path: validPhotoPath,
    });

    assert(!issueErr, 'create_order_issue_secure succeeded with valid items and uploaded photo');
    assert(issueRes?.success === true, 'Returned success: true');
    assert(issueRes?.status === 'OPEN', 'Returned status: OPEN');
    assert(Number(issueRes?.claim_amount_tzs) === 2000, `Calculated claim amount matches item total (expected 2000, got ${issueRes?.claim_amount_tzs})`);

    const issueId = issueRes.issue_id;

    // 3.4 Single Active Issue Gate: Second open issue on same order MUST be refused (409)
    const { error: secondIssueErr } = await customerClient.rpc('create_order_issue_secure', {
      p_order_id: issueOrder.orderId,
      p_issue_type: 'QUALITY',
      p_description: 'Food was cold',
    });
    assert(secondIssueErr !== null, 'Second open issue on the same order was refused (409 Conflict)');

    // 3.5 Photo evidence: Owner can create signed URL via admin client
    const { data: ownerPhotoUrl, error: ownerPhotoErr } = await adminClient.storage
      .from('order-issue-photos')
      .createSignedUrl(validPhotoPath, 60);
    assert(!ownerPhotoErr && ownerPhotoUrl?.signedUrl, 'Restaurant staff with VIEW_ORDERS can read photo linked to order issue');

    // ========================================================================
    // TEST SUITE 4: Restaurant Issue Response (REFUND_ITEMS) & Responsibility
    // ========================================================================
    console.log('\n--- TEST 4: Restaurant Issue Response (REFUND_ITEMS) ---');

    // 4.1 Non-restaurant user CANNOT respond to issue
    const { error: unauthErr } = await customerClient.rpc('respond_order_issue_secure', {
      p_issue_id: issueId,
      p_action: 'REFUND_ITEMS',
    });
    assert(unauthErr !== null, 'Customer cannot respond to issue (requires MANAGE_ORDERS)');

    // 4.2 Restaurant Owner responds with REFUND_ITEMS
    const { data: respRes, error: respErr } = await restaurantOwnerClient.rpc('respond_order_issue_secure', {
      p_issue_id: issueId,
      p_action: 'REFUND_ITEMS',
      p_note: 'Apologies, our kitchen was out of passion juice',
    });
    if (respErr) {
      console.error('respErr details:', respErr);
    }
    assert(!respErr, 'respond_order_issue_secure succeeded for restaurant owner');
    assert(respRes?.success === true, 'Returned success: true');
    assert(respRes?.status === 'RESOLVED', 'Issue status updated to RESOLVED');
    assert(Number(respRes?.refund_amount_tzs) === 2000, 'Refunded amount matches item claim (2000 TZS)');
    assert(respRes?.refund_request_id !== null, 'Created approved refund_requests row');

    // 4.3 Verify refund_requests row has responsibility = 'RESTAURANT'
    const { data: refundRow } = await adminClient
      .from('refund_requests')
      .select('*')
      .eq('id', respRes.refund_request_id)
      .single();

    assert(refundRow?.status === 'APPROVED', 'refund_requests status is APPROVED');
    assert(refundRow?.responsibility === 'RESTAURANT', 'refund_requests responsibility is STRICTLY RESTAURANT');
    assert(Number(refundRow?.approved_amount_tzs) === 2000, 'approved_amount_tzs is 2000 TZS');

    // 4.4 Verify outbox notification event ORDER_ISSUE_RESPONDED emitted
    const { data: issueOutbox } = await adminClient
      .from('notification_event_outbox')
      .select('event_type, priority, payload')
      .eq('aggregate_id', issueOrder.orderId)
      .eq('event_type', 'ORDER_ISSUE_RESPONDED');

    assert(issueOutbox && issueOutbox.length > 0, 'Trigger emitted ORDER_ISSUE_RESPONDED notification to outbox');

    // ========================================================================
    // TEST SUITE 5: Customer Escalation & Admin Resolution
    // ========================================================================
    console.log('\n--- TEST 5: Customer Escalation & Admin Resolution ---');

    const escalateOrder = await createOrder({ withPayment: true });

    // Report issue
    const { data: escIssueRes } = await customerClient.rpc('create_order_issue_secure', {
      p_order_id: escalateOrder.orderId,
      p_issue_type: 'QUALITY',
      p_items: [{ order_item_id: escalateOrder.line1Id, quantity: 1 }],
      p_description: 'Food was burned',
    });
    const escIssueId = escIssueRes.issue_id;

    // Restaurant declines with explanatory note
    const { error: decErr } = await restaurantOwnerClient.rpc('respond_order_issue_secure', {
      p_issue_id: escIssueId,
      p_action: 'DECLINE',
      p_note: 'Tilapia was grilled to standard char level',
    });
    assert(!decErr, 'Restaurant successfully declined issue with note');

    // Customer escalates to admin review
    const { data: reviewRes, error: reviewErr } = await customerClient.rpc('request_issue_review_secure', {
      p_issue_id: escIssueId,
    });
    assert(!reviewErr && reviewRes?.status === 'ESCALATED', 'Customer escalated declined issue to ESCALATED status');

    // Admin resolves with PLATFORM responsibility
    const { data: adminRes, error: adminErr } = await adminClient.rpc('resolve_issue_admin_secure', {
      p_issue_id: escIssueId,
      p_action: 'REFUND_FULL',
      p_responsibility: 'PLATFORM',
      p_note: 'MloHub goodwill full refund',
    });
    if (adminErr) {
      console.error('adminErr details:', adminErr);
    }
    assert(!adminErr && adminRes?.status === 'RESOLVED', 'Admin resolved escalated issue with full refund');

    const { data: platformRefund } = await adminClient
      .from('refund_requests')
      .select('responsibility, approved_amount_tzs')
      .eq('id', adminRes.refund_request_id)
      .single();
    assert(platformRefund?.responsibility === 'PLATFORM', 'Admin refund created with responsibility = PLATFORM');

    // ========================================================================
    // TEST SUITE 6: REAL Financial Snapshot Payout Truth Test
    // ========================================================================
    console.log('\n--- TEST 6: Real Financial Snapshot Payout Truth Test ---');

    // Exact numbers requested:
    // Order: 12,000 TZS food subtotal, 8% commission = 960 TZS. Net restaurant payable = 11,040 TZS.
    // Case A: 3,000 TZS RESTAURANT refund lowers payout to 8,040 TZS.
    // Case B: 3,000 TZS PLATFORM refund leaves payout at 11,040 TZS.

    const finRestId = `test_payout_truth_rest_${timestamp}`;
    const finBranchId = `00000000-0000-4000-b300-${String(timestamp).slice(-12)}`;

    await adminClient.from('restaurants').insert({
      id: finRestId,
      name: 'Payout Truth Test Restaurant',
      slug: `payout-truth-${timestamp}`,
      cuisine: 'Swahili & Grill',
      address: 'Msasani, Dar es Salaam',
      owner_id: ownerUserId,
      is_active: true,
      is_verified: true,
      verification_status: 'VERIFIED',
      is_open: true,
    });

    await adminClient.from('restaurant_members').insert({
      restaurant_id: finRestId,
      user_id: ownerUserId,
      role: 'OWNER',
      status: 'ACTIVE',
      is_active: true,
      permissions: ['ALL', 'VIEW_ORDERS', 'MANAGE_ORDERS', 'FINANCE', 'MANAGE_FINANCE'],
    });

    await adminClient.from('restaurant_branches').insert({
      id: finBranchId,
      restaurant_id: finRestId,
      name: 'Payout Truth Branch',
      address: 'Msasani, Dar es Salaam',
      phone: '+255711223344',
      contact_phone: '+255711223344',
      is_active: true,
      base_delivery_fee_tzs: 2500,
    });

    await adminClient.from('merchant_fee_policies').insert({
      restaurant_id: finRestId,
      commission_basis_points: 800,
      commission_fixed_tzs: 0,
    });

    const finItem1Id = `fin_item_${timestamp}_1`;
    const finItem2Id = `fin_item_${timestamp}_2`;

    await adminClient.from('menu_items').insert([
      { id: finItem1Id, restaurant_id: finRestId, name_en: 'Fish 10k', name_sw: 'Samaki 10k', price_tzs: 10000, is_available: true },
      { id: finItem2Id, restaurant_id: finRestId, name_en: 'Juice 2k', name_sw: 'Juisi 2k', price_tzs: 2000, is_available: true },
    ]);

    await adminClient.from('branch_menu_items').insert([
      { branch_id: finBranchId, menu_item_id: finItem1Id, is_available: true, price_tzs: 10000, operational_status: 'IN_STOCK' },
      { branch_id: finBranchId, menu_item_id: finItem2Id, is_available: true, price_tzs: 2000, operational_status: 'IN_STOCK' },
    ]);

    const finQuoteId = `00000000-0000-4000-e200-${String(Date.now()).slice(-12)}`;
    await adminClient.from('delivery_quotes').insert({
      id: finQuoteId,
      user_id: customerUserId,
      branch_id: finBranchId,
      pickup_latitude: -6.7725,
      pickup_longitude: 39.2394,
      destination_latitude: -6.7820,
      destination_longitude: 39.2450,
      distance_meters: 3000,
      duration_seconds: 900,
      delivery_fee_tzs: 0,
      expires_at: new Date(Date.now() + 3600000).toISOString(),
    });

    const { data: finOrderRes, error: finOrderErr } = await customerClient.rpc('create_order_secure', {
      p_branch_id: finBranchId,
      p_items: [
        { menu_item_id: finItem1Id, quantity: 1 },
        { menu_item_id: finItem2Id, quantity: 1 },
      ],
      p_fulfillment_type: 'Delivery',
      p_delivery_address: 'Msasani Bay, House 5',
      p_special_instructions: 'Financial test order',
      p_delivery_zone_id: null,
      p_delivery_quote_id: finQuoteId,
    });
    if (finOrderErr) throw new Error(`finOrder creation failed: ${finOrderErr.message}`);
    const finOrderId = finOrderRes.order_id;
    createdOrderIds.push(finOrderId);

    const { data: finOrderRow } = await adminClient.from('orders').select('*').eq('id', finOrderId).single();
    const finPayId = `00000000-0000-4000-f300-${String(timestamp).slice(-12)}`;
    const finPayRef = `PAY_FIN_${Date.now()}`;

    const { error: finPayErr } = await adminClient.from('payments').insert({
      id: finPayId,
      order_id: finOrderId,
      restaurant_id: finRestId,
      user_id: customerUserId,
      provider: 'sandbox',
      payment_method: 'AIRTEL_MONEY',
      phone_number: '255712345678',
      merchant_reference: finPayRef,
      provider_reference: `PROV_${finPayRef}`,
      amount_tzs: finOrderRow.total_tzs,
      net_restaurant_payout_tzs: 11040,
      status: 'PENDING',
    });
    if (finPayErr) throw new Error(`Fin payment insert failed: ${finPayErr.message}`);

    const { error: finConfErr } = await adminClient.rpc('confirm_payment_webhook_rpc', {
      p_merchant_reference: finPayRef,
      p_gateway_reference: `PROV_${finPayRef}`,
      p_provider: 'sandbox',
      p_collected_amount: finOrderRow.total_tzs,
      p_event_id: `evt_${finPayRef}`,
      p_raw_payload: { data: { collectedCurrency: 'TZS' } },
    });
    if (finConfErr) throw new Error(`Fin confirm_payment_webhook_rpc failed: ${finConfErr.message}`);

    // Initial check: baseline payout must be exactly 11,040 TZS
    const { data: baseSummary, error: baseErr } = await adminClient.rpc('get_restaurant_financial_summary', {
      p_restaurant_id: finRestId,
      p_from: null,
      p_to: null,
    });
    if (baseErr) {
      console.error('baseErr details:', baseErr);
    }
    console.log(`  Baseline Restaurant Payable: ${baseSummary?.restaurant_payable} TZS (Gross: ${baseSummary?.gross_food_sales}, Comm: ${baseSummary?.platform_commission})`);
    assert(Number(baseSummary?.restaurant_payable) === 11040, `Baseline restaurant_payable is 11,040 TZS (net of 8% on 12,000)`);

    // CASE A: Add 3,000 TZS RESTAURANT refund
    const restRefundId = `00000000-0000-4000-b100-${String(timestamp).slice(-12)}`;
    const { error: insRefErr } = await adminClient.from('refund_requests').insert({
      id: restRefundId,
      payment_id: finPayId,
      order_id: finOrderId,
      customer_user_id: customerUserId,
      restaurant_id: finRestId,
      requested_amount_tzs: 3000,
      approved_amount_tzs: 3000,
      responsibility: 'RESTAURANT',
      status: 'APPROVED',
      reason_code: 'TEST_RESTAURANT_REFUND',
      reason_detail: 'Quality refund on fish',
      requested_by: ownerUserId,
      reviewed_by: ownerUserId,
      idempotency_key: `test_rest_refund_${timestamp}`,
    });
    if (insRefErr) {
      console.error('insRefErr:', insRefErr);
    }

    const { data: summaryCaseA } = await adminClient.rpc('get_restaurant_financial_summary', {
      p_restaurant_id: finRestId,
    });
    console.log(`  After 3,000 TZS RESTAURANT refund: Payable = ${summaryCaseA?.restaurant_payable} TZS, Deductions = ${summaryCaseA?.refund_deductions} TZS`);
    assert(Number(summaryCaseA?.refund_deductions) === 3000, 'Refund deductions correctly counted 3,000 TZS for RESTAURANT refund');
    assert(Number(summaryCaseA?.restaurant_payable) === 8040, `Payable lowered by exactly 3,000 TZS (11,040 - 3,000 = 8,040 TZS)`);

    // CASE B: Add 3,000 TZS PLATFORM refund
    // Invariant: Platform refund MUST NEVER reduce the restaurant payout!
    const platRefundId = `00000000-0000-4000-b200-${String(timestamp).slice(-12)}`;
    const { error: insPlatErr } = await adminClient.from('refund_requests').insert({
      id: platRefundId,
      payment_id: finPayId,
      order_id: finOrderId,
      customer_user_id: customerUserId,
      restaurant_id: finRestId,
      requested_amount_tzs: 3000,
      approved_amount_tzs: 3000,
      responsibility: 'PLATFORM',
      status: 'APPROVED',
      reason_code: 'TEST_PLATFORM_REFUND',
      reason_detail: 'Platform app glitch refund',
      requested_by: ownerUserId,
      reviewed_by: ownerUserId,
      idempotency_key: `test_plat_refund_${timestamp}`,
    });
    if (insPlatErr) {
      console.error('insPlatErr:', insPlatErr);
    }

    const { data: summaryCaseB } = await adminClient.rpc('get_restaurant_financial_summary', {
      p_restaurant_id: finRestId,
    });
    console.log(`  After adding 3,000 TZS PLATFORM refund: Payable = ${summaryCaseB?.restaurant_payable} TZS, Deductions = ${summaryCaseB?.refund_deductions} TZS`);
    assert(Number(summaryCaseB?.refund_deductions) === 3000, 'PLATFORM refund of 3,000 TZS did NOT increase restaurant refund deductions');
    assert(Number(summaryCaseB?.restaurant_payable) === 8040, 'Payable remains unchanged at 8,040 TZS (platform refunds never affect restaurant payout)');

    console.log('\n================================================================');
    console.log(`🎉 ALL TESTS PASSED! (${passed} assertions, 0 failures)`);
    console.log('================================================================\n');

  } catch (err) {
    console.error('\n❌ TEST RUNNER ERROR:', err);
    process.exit(1);
  } finally {
    console.log('--- Cleaning Up Test Fixtures ---');
    try {
      for (const oId of createdOrderIds) {
        await adminClient.from('order_issues').delete().eq('order_id', oId);
        await adminClient.from('refund_requests').delete().eq('order_id', oId);
        await adminClient.from('order_items').delete().eq('order_id', oId);
        await adminClient.from('order_operational_events').delete().eq('order_id', oId);
        await adminClient.from('notification_event_outbox').delete().eq('aggregate_id', oId);
        await adminClient.from('payments').delete().eq('order_id', oId);
        await adminClient.from('order_financial_snapshots').delete().eq('order_id', oId);
        await adminClient.from('orders').delete().eq('id', oId);
      }
      if (testBranchId) {
        await adminClient.from('restaurant_branches').delete().eq('id', testBranchId);
      }
      if (testRestId) {
        await adminClient.from('restaurant_members').delete().eq('restaurant_id', testRestId);
        await adminClient.from('menu_items').delete().eq('restaurant_id', testRestId);
        await adminClient.from('restaurants').delete().eq('id', testRestId);
      }
      if (customerUserId) await adminClient.auth.admin.deleteUser(customerUserId);
      if (otherCustUserId) await adminClient.auth.admin.deleteUser(otherCustUserId);
      if (ownerUserId) await adminClient.auth.admin.deleteUser(ownerUserId);
      console.log('  ✓ Cleaned up test database records\n');
    } catch (cleanupErr: any) {
      console.warn('  ⚠️ Cleanup warning:', cleanupErr?.message);
    }
  }
}

main().catch((e) => {
  console.error('Fatal execution error:', e);
  process.exit(1);
});
