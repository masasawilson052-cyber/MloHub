/**
 * ============================================================================
 * MLOHUB UX DB VERIFICATION SUITE
 * ============================================================================
 * Verifies against local Supabase Postgres:
 * 1. TEMPERATURE aspect (5 & 1) + FOOD_HOT / FOOD_COLD tags accepted & stored
 *    via submit_verified_review_secure and listed in get_review_eligibility.
 * 2. Server-side review guards: refuses non-COMPLETED orders (400) and
 *    orders belonging to another user (403).
 * 3. Custom meal conversion failure safety: confirm_payment_webhook_rpc keeps
 *    payment SUCCESS and inserts OPEN payment_review_cases row with reason
 *    'CUSTOM_MEAL_CONVERSION_FAILED' when conversion fails (e.g. locked total mismatch).
 * 4. Receipt payment RLS: customer can read their own payments row, and gets
 *    0 rows when querying another customer's payment.
 * 5. Order history pagination: limit + 1 lookahead ordered by created_at DESC, id DESC
 *    returns 20 on page 1 (hasMore=true), 5 on page 2 (hasMore=false), 0 duplicates, 0 skips.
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
  console.log('🧪 MLOHUB UX DB VERIFICATION SUITE');
  console.log('================================================================\n');

  const supabaseUrl = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const anonKey = process.env.SUPABASE_ANON_KEY || '';

  if (!serviceRoleKey || !anonKey) {
    console.error('❌ Missing SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY');
    process.exit(1);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const suffix = crypto.randomBytes(4).toString('hex');
  const pass = 'TestPassword123!@#';
  const custAEmail = `ux_custa_${suffix}@mlohub.test`;
  const custBEmail = `ux_custb_${suffix}@mlohub.test`;
  const ownerEmail = `ux_owner_${suffix}@mlohub.test`;
  const phoneA = `+25571${Math.floor(1000000 + Math.random() * 9000000)}`;
  const phoneB = `+25572${Math.floor(1000000 + Math.random() * 9000000)}`;
  const ownerPhone = `+25578${Math.floor(1000000 + Math.random() * 9000000)}`;

  const { data: uA, error: eA } = await admin.auth.admin.createUser({
    email: custAEmail, password: pass, email_confirm: true,
    user_metadata: { full_name: 'Customer A', phone: phoneA, role: 'CUSTOMER' },
  });
  if (eA || !uA.user) throw new Error(`Create custA failed: ${eA?.message}`);
  const custAId = uA.user.id;

  const { data: uB, error: eB } = await admin.auth.admin.createUser({
    email: custBEmail, password: pass, email_confirm: true,
    user_metadata: { full_name: 'Customer B', phone: phoneB, role: 'CUSTOMER' },
  });
  if (eB || !uB.user) throw new Error(`Create custB failed: ${eB?.message}`);
  const custBId = uB.user.id;

  const { data: uO, error: eO } = await admin.auth.admin.createUser({
    email: ownerEmail, password: pass, email_confirm: true,
    user_metadata: { full_name: 'Owner UX', phone: ownerPhone, role: 'RESTAURANT_OWNER' },
  });
  if (eO || !uO.user) throw new Error(`Create owner failed: ${eO?.message}`);
  const ownerId = uO.user.id;

  await admin.from('profiles').upsert([
    { id: custAId, full_name: 'Customer A', phone: phoneA, role: 'CUSTOMER', is_phone_verified: true, language: 'en' },
    { id: custBId, full_name: 'Customer B', phone: phoneB, role: 'CUSTOMER', is_phone_verified: true, language: 'sw' },
    { id: ownerId, full_name: 'Owner UX', phone: ownerPhone, role: 'RESTAURANT_OWNER', is_phone_verified: true, language: 'en' },
  ]);

  const restId = `rest_ux_${suffix}`;
  const { error: rErr } = await admin.from('restaurants').insert({
    id: restId,
    name: `UX Bistro ${suffix}`,
    slug: `ux-bistro-${suffix}`,
    cuisine: 'Swahili',
    address: 'Mikocheni, Dar es Salaam',
    owner_id: ownerId,
    is_active: true,
    is_verified: true,
    verification_status: 'VERIFIED',
    is_open: true,
  });
  if (rErr) throw new Error(`Restaurant insert failed: ${rErr.message}`);

  const branchId = crypto.randomUUID();
  await admin.from('restaurant_branches').insert({
    id: branchId,
    restaurant_id: restId,
    name: 'Main Branch',
    address: 'Mikocheni',
    phone: ownerPhone,
    is_active: true,
  });

  const clientA = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
  await clientA.auth.signInWithPassword({ email: custAEmail, password: pass });

  const clientB = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
  await clientB.auth.signInWithPassword({ email: custBEmail, password: pass });

  // --------------------------------------------------------------------------
  // TEST 1: Review TEMPERATURE aspect + FOOD_HOT / FOOD_COLD + Server Guards
  // --------------------------------------------------------------------------
  console.log('--- TEST 1: TEMPERATURE Aspect, FOOD_HOT/FOOD_COLD & Server Guards ---');

  const pendingOrderId = `ord_pend_${suffix}`;
  const completedOrderId = `ord_comp_${suffix}`;
  const completedOrderId2 = `ord_comp2_${suffix}`;

  await admin.from('orders').insert([
    {
      id: pendingOrderId,
      order_number: `MLO-P-${suffix}`,
      user_id: custAId,
      restaurant_id: restId,
      branch_id: branchId,
      status: 'PREPARING',
      payment_status: 'SUCCESS',
      subtotal_tzs: 12000,
      service_fee_tzs: 500,
      delivery_fee_tzs: 2000,
      total_tzs: 14500,
      dining_option: 'Delivery',
    },
    {
      id: completedOrderId,
      order_number: `MLO-C1-${suffix}`,
      user_id: custAId,
      restaurant_id: restId,
      branch_id: branchId,
      status: 'COMPLETED',
      payment_status: 'SUCCESS',
      subtotal_tzs: 12000,
      service_fee_tzs: 500,
      delivery_fee_tzs: 2000,
      total_tzs: 14500,
      dining_option: 'Delivery',
      completed_at: new Date().toISOString(),
    },
    {
      id: completedOrderId2,
      order_number: `MLO-C2-${suffix}`,
      user_id: custAId,
      restaurant_id: restId,
      branch_id: branchId,
      status: 'COMPLETED',
      payment_status: 'SUCCESS',
      subtotal_tzs: 15000,
      service_fee_tzs: 500,
      delivery_fee_tzs: 2000,
      total_tzs: 17500,
      dining_option: 'Delivery',
      completed_at: new Date().toISOString(),
    },
  ]);

  // 1a. Refuses non-COMPLETED order on server
  const { error: nonCompErr } = await clientA.rpc('submit_verified_review_secure', {
    p_source_type: 'ORDER',
    p_source_id: pendingOrderId,
    p_overall_rating: 5,
    p_comment: 'Trying to review preparing order',
    p_aspect_ratings: [{ aspect_type: 'TEMPERATURE', rating_value: 5 }],
    p_tags: ['FOOD_HOT'],
  });
  assert(nonCompErr !== null && nonCompErr.message.includes('completed'), `Refused non-COMPLETED order: ${nonCompErr?.message}`);

  // 1b. Refuses another user's COMPLETED order on server
  const { error: otherUserErr } = await clientB.rpc('submit_verified_review_secure', {
    p_source_type: 'ORDER',
    p_source_id: completedOrderId,
    p_overall_rating: 5,
    p_comment: 'Not my order',
    p_aspect_ratings: [{ aspect_type: 'TEMPERATURE', rating_value: 5 }],
    p_tags: ['FOOD_HOT'],
  });
  assert(otherUserErr !== null && otherUserErr.message.includes('403 Forbidden'), `Refused other user review: ${otherUserErr?.message}`);

  // 1c. Eligibility includes TEMPERATURE
  const { data: elig } = await clientA.rpc('get_review_eligibility', {
    p_source_type: 'ORDER',
    p_source_id: completedOrderId,
  });
  assert(elig?.eligible === true, 'Completed order is eligible for owner');
  assert(Array.isArray(elig?.allowed_aspects) && elig.allowed_aspects.includes('TEMPERATURE'), 'get_review_eligibility includes TEMPERATURE');

  // 1d. Submit Hot -> TEMPERATURE 5 + FOOD_HOT
  const { data: revHot, error: revHotErr } = await clientA.rpc('submit_verified_review_secure', {
    p_source_type: 'ORDER',
    p_source_id: completedOrderId,
    p_overall_rating: 5,
    p_comment: 'Piping hot and tasty!',
    p_aspect_ratings: [
      { aspect_type: 'TEMPERATURE', rating_value: 5 },
      { aspect_type: 'FOOD_QUALITY', rating_value: 5 },
    ],
    p_tags: ['FOOD_HOT', 'GREAT_FLAVOR'],
  });
  assert(revHotErr === null && revHot?.success === true, 'Submitted review with TEMPERATURE=5 and FOOD_HOT');

  const { data: hotAspects } = await admin.from('review_aspect_ratings').select('*').eq('review_id', revHot.review_id);
  const { data: hotTags } = await admin.from('review_tags').select('*').eq('review_id', revHot.review_id);
  assert(hotAspects?.some((a) => a.aspect_type === 'TEMPERATURE' && a.rating_value === 5) === true, 'Stored TEMPERATURE=5 in review_aspect_ratings');
  assert(hotTags?.some((t) => t.tag_code === 'FOOD_HOT') === true, 'Stored FOOD_HOT in review_tags');

  // 1e. Submit Cold -> TEMPERATURE 1 + FOOD_COLD
  const { data: revCold, error: revColdErr } = await clientA.rpc('submit_verified_review_secure', {
    p_source_type: 'ORDER',
    p_source_id: completedOrderId2,
    p_overall_rating: 2,
    p_comment: 'Arrived cold.',
    p_aspect_ratings: [{ aspect_type: 'TEMPERATURE', rating_value: 1 }],
    p_tags: ['FOOD_COLD'],
  });
  assert(revColdErr === null && revCold?.success === true, 'Submitted review with TEMPERATURE=1 and FOOD_COLD');

  const { data: coldAspects } = await admin.from('review_aspect_ratings').select('*').eq('review_id', revCold.review_id);
  const { data: coldTags } = await admin.from('review_tags').select('*').eq('review_id', revCold.review_id);
  assert(coldAspects?.some((a) => a.aspect_type === 'TEMPERATURE' && a.rating_value === 1) === true, 'Stored TEMPERATURE=1 in review_aspect_ratings');
  assert(coldTags?.some((t) => t.tag_code === 'FOOD_COLD') === true, 'Stored FOOD_COLD in review_tags');

  // --------------------------------------------------------------------------
  // TEST 2: Custom Meal Conversion Failure Safety (Item 2)
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 2: Custom Meal Conversion Failure Keeps Payment SUCCESS + Opens Review Case ---');

  const { data: cmReq, error: cmReqErr } = await clientA.rpc('create_structured_custom_meal_request', {
    p_title: 'Mismatch Feast Test',
    p_description: 'Verify conversion error safety',
    p_occasion: 'FAMILY',
    p_servings: 2,
    p_cuisine_type: 'Swahili',
    p_budget_type: 'FIXED',
    p_budget_min_tzs: 20000,
    p_budget_max_tzs: 20000,
    p_spice_level: 'MILD',
    p_ingredients_requested: ['Rice'],
    p_ingredients_to_avoid: [],
    p_dietary_tags: [],
    p_allergens: [],
    p_desired_at: new Date(Date.now() + 4 * 3600 * 1000).toISOString(),
    p_quote_deadline: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
    p_fulfillment_mode: 'RESTAURANT_DELIVERY',
    p_customer_area: 'Mikocheni',
    p_landmark: null,
    p_exact_delivery_address: 'Plot 5',
    p_exact_delivery_phone: phoneA,
    p_reference_images: [],
  });
  assert(cmReqErr === null && cmReq?.success === true, 'Created custom meal request');
  const cmReqId = cmReq.request_id;

  const quoteId = `qte_mis_${suffix}`;
  await admin.from('restaurant_quotes').insert({
    id: quoteId,
    request_id: cmReqId,
    restaurant_id: restId,
    branch_id: branchId,
    subtotal_tzs: 20000,
    delivery_fee_tzs: 2000,
    total_tzs: 22000,
    quoted_price_tzs: 22000,
    estimated_prep_minutes: 30,
    status: 'OFFERED',
    valid_until: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
  });

  const { data: lockRes } = await clientA.rpc('lock_custom_meal_quote_selection', {
    p_request_id: cmReqId,
    p_quote_id: quoteId,
  });
  const lockedTotal = lockRes.grand_total_tzs; // 22500

  // Payment row has intentionally DIFFERENT amount_tzs (19000) than lockedTotal (22500),
  // while gateway collected 19000 matching payment.amount_tzs -> confirm succeeds,
  // but convert_custom_meal_to_order raises amount mismatch!
  const badPayId = `pay_cmmis_${suffix}`;
  const badMerchantRef = `MCH_CMMIS_${suffix}`;
  const badGwRef = `GW_CMMIS_${suffix}`;
  await admin.from('payments').insert({
    id: badPayId,
    custom_meal_request_id: cmReqId,
    quote_id: quoteId,
    user_id: custAId,
    restaurant_id: restId,
    amount_tzs: lockedTotal - 3500,
    platform_commission_tzs: 1500,
    net_restaurant_payout_tzs: lockedTotal - 5000,
    payment_method: 'M_PESA',
    method_code: 'MPESA',
    payment_type: 'CUSTOM_MEAL_FULL',
    phone_number: phoneA,
    provider: 'sandbox',
    merchant_reference: badMerchantRef,
    status: 'PENDING',
  });

  const { data: hookRes, error: hookErr } = await admin.rpc('confirm_payment_webhook_rpc', {
    p_merchant_reference: badMerchantRef,
    p_gateway_reference: badGwRef,
    p_provider: 'sandbox',
    p_collected_amount: lockedTotal - 3500,
    p_event_id: `evt_cmmis_${suffix}`,
    p_raw_payload: { status: 'SUCCESS', currency: 'TZS', amount: lockedTotal - 3500 },
  });

  assert(hookErr === null && hookRes?.success === true, 'confirm_payment_webhook_rpc did NOT roll back on conversion error');
  assert(hookRes?.status === 'SUCCESS', 'Webhook returned SUCCESS');

  const { data: badPayAfter } = await admin.from('payments').select('status, paid_at').eq('id', badPayId).single();
  assert(badPayAfter?.status === 'SUCCESS', 'Payment stays SUCCESS in DB even though conversion failed');

  const { data: reviewCase } = await admin
    .from('payment_review_cases')
    .select('*')
    .eq('payment_id', badPayId)
    .eq('reason', 'CUSTOM_MEAL_CONVERSION_FAILED')
    .single();
  assert(Boolean(reviewCase) && reviewCase.status === 'OPEN', 'OPEN payment_review_cases row created with reason CUSTOM_MEAL_CONVERSION_FAILED');

  // --------------------------------------------------------------------------
  // TEST 3: Receipt Payment RLS (Item 3)
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 3: Receipt Payment RLS Isolation ---');

  const payAId = `pay_rls_a_${suffix}`;
  await admin.from('payments').insert({
    id: payAId,
    order_id: completedOrderId,
    user_id: custAId,
    restaurant_id: restId,
    amount_tzs: 14500,
    platform_commission_tzs: 960,
    net_restaurant_payout_tzs: 13040,
    payment_method: 'M_PESA',
    method_code: 'MPESA',
    phone_number: phoneA,
    provider: 'sandbox',
    merchant_reference: `MCH_RLSA_${suffix}`,
    provider_reference: `GW_RLSA_${suffix}`,
    status: 'SUCCESS',
    paid_at: new Date().toISOString(),
  });

  const { data: ownPay } = await clientA
    .from('payments')
    .select('id, payment_method, provider_reference, paid_at')
    .eq('order_id', completedOrderId);
  assert(ownPay?.length === 1 && ownPay[0].provider_reference === `GW_RLSA_${suffix}`, 'Customer A reads their own payment details for receipt via RLS');

  const { data: otherPay } = await clientB
    .from('payments')
    .select('id, payment_method, provider_reference, paid_at')
    .eq('order_id', completedOrderId);
  assert((otherPay || []).length === 0, 'Customer B gets 0 rows when querying Customer A payment (RLS enforced)');

  // --------------------------------------------------------------------------
  // TEST 4: Paginated Order History (20/page, limit+1, created_at DESC, id DESC)
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 4: Paginated Order History (20 per page, limit+1 lookahead) ---');

  // Insert 23 more COMPLETED orders for custA (total 25 completed orders for custA)
  const bulkOrders = [];
  const baseTs = Date.now() - 1000 * 60 * 60;
  for (let i = 0; i < 23; i++) {
    // Deliberately share timestamps across pairs to verify tie-breaker `id DESC`
    const ts = new Date(baseTs - Math.floor(i / 2) * 60000).toISOString();
    bulkOrders.push({
      id: `ord_pg_${suffix}_${String(i).padStart(2, '0')}`,
      order_number: `MLO-PG-${suffix}-${i}`,
      user_id: custAId,
      restaurant_id: restId,
      branch_id: branchId,
      status: 'COMPLETED',
      payment_status: 'SUCCESS',
      subtotal_tzs: 10000,
      service_fee_tzs: 500,
      delivery_fee_tzs: 2000,
      total_tzs: 12500,
      dining_option: 'Delivery',
      created_at: ts,
    });
  }
  const { error: bulkErr } = await admin.from('orders').insert(bulkOrders);
  assert(bulkErr === null, 'Inserted 23 additional completed orders (25 total)');

  // Page 1: limit 20, offset 0 -> range(0, 20) requests 21 rows (limit + 1)
  const { data: p1Raw } = await clientA
    .from('orders')
    .select('id, created_at')
    .eq('user_id', custAId)
    .in('status', ['COMPLETED', 'CANCELLED'])
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(0, 20);

  const p1HasMore = (p1Raw || []).length > 20;
  const p1 = (p1Raw || []).slice(0, 20);
  assert(p1.length === 20 && p1HasMore === true, 'Page 1 returns 20 orders with hasMore=true via limit+1 lookahead');

  // Page 2: limit 20, offset 20 -> range(20, 40)
  const { data: p2Raw } = await clientA
    .from('orders')
    .select('id, created_at')
    .eq('user_id', custAId)
    .in('status', ['COMPLETED', 'CANCELLED'])
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(20, 40);

  const p2HasMore = (p2Raw || []).length > 20;
  const p2 = (p2Raw || []).slice(0, 20);
  assert(p2.length === 5 && p2HasMore === false, 'Page 2 returns remaining 5 orders with hasMore=false');

  const allIds = [...p1.map((o) => o.id), ...p2.map((o) => o.id)];
  const uniqueIds = new Set(allIds);
  assert(uniqueIds.size === 25 && allIds.length === 25, 'Zero duplicates and zero skipped orders across pages');

  console.log('\n================================================================');
  console.log(`🎉 ALL UX DB TESTS PASSED! (${passed} assertions, ${failed} failures)`);
  console.log('================================================================\n');

  // Cleanup
  await admin.from('payment_review_cases').delete().eq('payment_id', badPayId);
  await admin.from('payments').delete().in('id', [badPayId, payAId]);
  await admin.from('restaurant_quotes').delete().eq('id', quoteId);
  await admin.from('custom_meal_requests').delete().eq('id', cmReqId);
  await admin.from('orders').delete().eq('restaurant_id', restId);
  await admin.from('restaurant_branches').delete().eq('id', branchId);
  await admin.from('restaurants').delete().eq('id', restId);
  await admin.auth.admin.deleteUser(custAId);
  await admin.auth.admin.deleteUser(custBId);
  await admin.auth.admin.deleteUser(ownerId);
}

main().catch((err) => {
  console.error('\n❌ UX DB suite failed:', err);
  process.exit(1);
});
