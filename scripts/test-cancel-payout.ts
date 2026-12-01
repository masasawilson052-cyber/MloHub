/**
 * ============================================================================
 * MLOHUB CANCELLED-ORDER PAYOUT & LEDGER REVERSAL VERIFICATION SUITE
 * ============================================================================
 * Target: LOCAL or STAGING ONLY (hard production guard refuses rrebkpeumvqffuwtqvje).
 *
 * Verifies:
 * (a) 12,000 delivery order paid, then cancelled by customer:
 *     - refund_requests.responsibility = 'PLATFORM' (from cancellation_source = 'CUSTOMER')
 *     - get_restaurant_financial_summary is UNCHANGED from before the order
 *     - financial_ledger_entries net to 0 across every account for that order
 *     - calling finalize_refund_provider_result twice is idempotent (no duplicate rows)
 * (b) 12,000 delivery order paid, then rejected by restaurant:
 *     - refund_requests.responsibility = 'RESTAURANT' (from cancellation_source = 'RESTAURANT')
 *     - get_restaurant_financial_summary is UNCHANGED from before the order
 *     - financial_ledger_entries net to 0 across every account for that order
 * (b2) Admin cancelling through transition_restaurant_order:
 *     - cancellation_source = 'ADMIN' -> refund_requests.responsibility = 'PLATFORM'
 *     - never charged to restaurant; summary unchanged; ledger nets to 0
 * (b3) Partial refund on a cancelled order:
 *     - keeps standard posting logic AND opens payment_review_cases with
 *       reason = 'CANCELLED_ORDER_PARTIAL_REFUND'
 * (c) 12,000 completed delivery order (8% commission = 960 -> net 11,040) with a
 *     3,000 RESTAURANT item refund -> get_restaurant_financial_summary gives
 *     11,040 - 3,000 = 8,040, and completed-order ledger behavior is unchanged.
 * ============================================================================
 */

import { createClient } from '@supabase/supabase-js';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

const PROD_REF = 'rrebkpeumvqffuwtqvje';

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

function enforceNonProductionGuard(supabaseUrl: string) {
  const lower = supabaseUrl.toLowerCase();
  if (lower.includes(PROD_REF)) {
    console.error(`❌ REFUSING EXECUTION: SUPABASE_URL points to production (${PROD_REF}). Aborting.`);
    process.exit(1);
  }
  const prodConfigPath = path.resolve(__dirname, '../config/production-public.json');
  if (fs.existsSync(prodConfigPath)) {
    try {
      const prodCfg = JSON.parse(fs.readFileSync(prodConfigPath, 'utf8'));
      if (prodCfg?.url && lower.includes(String(prodCfg.url).toLowerCase())) {
        console.error(`❌ REFUSING EXECUTION: SUPABASE_URL matches production-public.json (${prodCfg.url}). Aborting.`);
        process.exit(1);
      }
    } catch {
      // ignore parse errors
    }
  }
}

async function computeNetLedgerByAccount(admin: any, paymentId: string): Promise<Record<string, number>> {
  const { data: rows, error } = await admin
    .from('financial_ledger_entries')
    .select('account_type, direction, amount_tzs')
    .eq('payment_id', paymentId);
  if (error) throw new Error(`Failed reading ledger for ${paymentId}: ${error.message}`);

  const nets: Record<string, number> = {};
  for (const r of rows || []) {
    const acc = r.account_type as string;
    const amt = Number(r.amount_tzs || 0);
    // CREDIT positive, DEBIT negative (sign convention cancels out at 0)
    const delta = r.direction === 'CREDIT' ? amt : -amt;
    nets[acc] = (nets[acc] || 0) + delta;
  }
  return nets;
}

async function main() {
  console.log('\n================================================================');
  console.log('💰 MLOHUB CANCELLED-ORDER PAYOUT & LEDGER REVERSAL SUITE');
  console.log('================================================================\n');

  const supabaseUrl = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const anonKey = process.env.SUPABASE_ANON_KEY || '';

  enforceNonProductionGuard(supabaseUrl);
  console.log(`Target URL: ${supabaseUrl}\n`);

  if (!serviceRoleKey || !anonKey) {
    console.error('❌ Missing SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY');
    process.exit(1);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const suffix = crypto.randomBytes(4).toString('hex');
  const pass = 'TestPassword123!@#';
  const custEmail = `cp_cust_${suffix}@mlohub.test`;
  const ownerEmail = `cp_owner_${suffix}@mlohub.test`;
  const adminEmail = `cp_admin_${suffix}@mlohub.test`;
  const custPhone = `+25571${Math.floor(1000000 + Math.random() * 9000000)}`;
  const ownerPhone = `+25578${Math.floor(1000000 + Math.random() * 9000000)}`;
  const adminPhone = `+25576${Math.floor(1000000 + Math.random() * 9000000)}`;

  // 1. Provision test users (Customer, Restaurant Owner, Admin)
  const { data: uC, error: eC } = await admin.auth.admin.createUser({
    email: custEmail, password: pass, email_confirm: true,
    user_metadata: { full_name: 'Cancel Payout Customer', phone: custPhone, role: 'CUSTOMER' },
  });
  if (eC || !uC.user) throw new Error(`Create customer failed: ${eC?.message}`);
  const custId = uC.user.id;

  const { data: uO, error: eO } = await admin.auth.admin.createUser({
    email: ownerEmail, password: pass, email_confirm: true,
    user_metadata: { full_name: 'Cancel Payout Owner', phone: ownerPhone, role: 'RESTAURANT_OWNER' },
  });
  if (eO || !uO.user) throw new Error(`Create owner failed: ${eO?.message}`);
  const ownerId = uO.user.id;

  const { data: uA, error: eA } = await admin.auth.admin.createUser({
    email: adminEmail, password: pass, email_confirm: true,
    user_metadata: { full_name: 'Cancel Payout Admin', phone: adminPhone, role: 'ADMIN' },
  });
  if (eA || !uA.user) throw new Error(`Create admin failed: ${eA?.message}`);
  const adminUserId = uA.user.id;

  const { error: profErr } = await admin.from('profiles').upsert([
    { id: custId, email: custEmail, full_name: 'Cancel Payout Customer', phone: custPhone, role: 'CUSTOMER', roles: ['CUSTOMER'], is_phone_verified: true, language: 'en' },
    { id: ownerId, email: ownerEmail, full_name: 'Cancel Payout Owner', phone: ownerPhone, role: 'RESTAURANT_OWNER', roles: ['RESTAURANT_OWNER'], is_phone_verified: true, language: 'en' },
    { id: adminUserId, email: adminEmail, full_name: 'Cancel Payout Admin', phone: adminPhone, role: 'ADMIN', roles: ['ADMIN'], is_phone_verified: true, language: 'en' },
  ]);
  if (profErr) throw new Error(`Upsert profiles failed: ${profErr.message}`);

  // 2. Provision Restaurant (created >30 days ago so standard 8% delivery commission applies, not 0% new-restaurant promo)
  const restId = `rest_cp_${suffix}`;
  const sixtyDaysAgo = new Date(Date.now() - 60 * 24 * 3600 * 1000).toISOString();
  const { error: rErr } = await admin.from('restaurants').insert({
    id: restId,
    name: `Cancel Payout Grill ${suffix}`,
    slug: `cancel-payout-grill-${suffix}`,
    cuisine: 'Swahili Grill',
    address: 'Mikocheni, Dar es Salaam',
    owner_id: ownerId,
    is_active: true,
    is_verified: true,
    verification_status: 'VERIFIED',
    is_open: true,
    created_at: sixtyDaysAgo,
  });
  if (rErr) throw new Error(`Restaurant insert failed: ${rErr.message}`);

  await admin.from('restaurant_members').insert({
    restaurant_id: restId,
    user_id: ownerId,
    role: 'OWNER',
    status: 'ACTIVE',
    is_active: true,
    permissions: ['ALL', 'VIEW_ORDERS', 'MANAGE_ORDERS', 'FINANCE', 'MANAGE_FINANCE'],
  });

  const branchId = crypto.randomUUID();
  await admin.from('restaurant_branches').insert({
    id: branchId,
    restaurant_id: restId,
    name: 'Main Branch',
    address: 'Mikocheni',
    phone: ownerPhone,
    is_active: true,
  });

  const custClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
  await custClient.auth.signInWithPassword({ email: custEmail, password: pass });

  const ownerClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
  await ownerClient.auth.signInWithPassword({ email: ownerEmail, password: pass });

  const adminUserClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
  await adminUserClient.auth.signInWithPassword({ email: adminEmail, password: pass });

  // Helper: create a 12,000 delivery order (subtotal 12,000, delivery 0, service_fee 500, total 12,500)
  // and capture its payment via confirm_payment_webhook_rpc.
  async function createAndCapture12kDeliveryOrder(tag: string) {
    const orderId = `ord_cp_${tag}_${suffix}`;
    const paymentId = `pay_cp_${tag}_${suffix}`;
    const merchantRef = `MCH_CP_${tag}_${suffix}`;
    const gwRef = `GW_CP_${tag}_${suffix}`;

    const { error: ordErr } = await admin.from('orders').insert({
      id: orderId,
      order_number: `MLO-CP-${tag.toUpperCase()}-${suffix}`,
      user_id: custId,
      restaurant_id: restId,
      branch_id: branchId,
      status: 'PENDING',
      payment_status: 'PENDING',
      subtotal_tzs: 12000,
      delivery_fee_tzs: 0,
      service_fee_tzs: 500,
      total_tzs: 12500,
      dining_option: 'Delivery',
    });
    if (ordErr) throw new Error(`Order insert (${tag}) failed: ${ordErr.message}`);

    const { error: payErr } = await admin.from('payments').insert({
      id: paymentId,
      order_id: orderId,
      user_id: custId,
      restaurant_id: restId,
      amount_tzs: 12500,
      platform_commission_tzs: 960,
      net_restaurant_payout_tzs: 11040,
      payment_method: 'M_PESA',
      phone_number: custPhone,
      provider: 'sandbox',
      merchant_reference: merchantRef,
      status: 'PENDING',
    });
    if (payErr) throw new Error(`Payment insert (${tag}) failed: ${payErr.message}`);

    const { data: capRes, error: capErr } = await admin.rpc('confirm_payment_webhook_rpc', {
      p_merchant_reference: merchantRef,
      p_gateway_reference: gwRef,
      p_provider: 'sandbox',
      p_collected_amount: 12500,
      p_event_id: `evt_cp_${tag}_${suffix}`,
      p_raw_payload: { status: 'SUCCESS', currency: 'TZS', amount: 12500 },
    });
    if (capErr || !capRes?.success) {
      throw new Error(`Payment capture (${tag}) failed: ${capErr?.message || JSON.stringify(capRes)}`);
    }

    return { orderId, paymentId };
  }

  async function getSummary() {
    const { data, error } = await ownerClient.rpc('get_restaurant_financial_summary', {
      p_restaurant_id: restId,
    });
    if (error) throw new Error(`get_restaurant_financial_summary failed: ${error.message}`);
    return data;
  }

  const baseline = await getSummary();
  assert(baseline.restaurant_payable === 0 && baseline.gross_food_sales === 0, `Baseline summary starts at 0 TZS`);

  // ==========================================================================
  // TEST (a): 12,000 delivery order paid, then CANCELLED BY CUSTOMER
  // ==========================================================================
  console.log('\n--- TEST (a): Paid 12,000 Order Cancelled by Customer ---');
  const orderA = await createAndCapture12kDeliveryOrder('a');

  // Verify snapshot was created with real 8% commission (960) -> net 11,040
  const { data: snapA } = await admin.from('order_financial_snapshots').select('*').eq('order_id', orderA.orderId).single();
  assert(
    snapA?.platform_commission_tzs === 960 && snapA?.restaurant_net_payable_tzs === 11040 && snapA?.customer_service_fee_tzs === 500,
    `Snapshot captured real values: comm=${snapA?.platform_commission_tzs}, net=${snapA?.restaurant_net_payable_tzs}, fee=${snapA?.customer_service_fee_tzs}`
  );

  // Customer cancels
  const { data: cancelARes, error: cancelAErr } = await custClient.rpc('cancel_customer_order_secure', {
    p_order_id: orderA.orderId,
    p_cancellation_reason: 'Changed mind',
  });
  assert(cancelAErr === null && cancelARes?.success === true && Boolean(cancelARes?.refund_request_id), 'Customer cancelled paid order and created refund request');

  const { data: rrA } = await admin.from('refund_requests').select('*').eq('id', cancelARes.refund_request_id).single();
  assert(rrA.responsibility === 'PLATFORM', `Customer cancel refund_requests.responsibility is PLATFORM (got ${rrA.responsibility})`);

  // Approve & finalize refund
  await admin.from('refund_requests').update({ approved_amount_tzs: 12500, status: 'APPROVED' }).eq('id', rrA.id);
  const { data: finA1, error: finAErr1 } = await admin.rpc('finalize_refund_provider_result', {
    p_refund_request_id: rrA.id,
    p_provider_refund_ref: `REF_A_${suffix}`,
    p_status: 'REFUNDED',
  });
  assert(finAErr1 === null && finA1?.success === true && finA1?.exact_cancelled_order_reversal === true, 'Finalized exact cancelled-order reversal');

  // Idempotency check: running finalize twice posts nothing new
  const { count: ledgerCountBeforeA } = await admin
    .from('financial_ledger_entries')
    .select('id', { count: 'exact', head: true })
    .eq('payment_id', orderA.paymentId);
  const { data: finA2, error: finAErr2 } = await admin.rpc('finalize_refund_provider_result', {
    p_refund_request_id: rrA.id,
    p_provider_refund_ref: `REF_A_${suffix}`,
    p_status: 'REFUNDED',
  });
  const { count: ledgerCountAfterA } = await admin
    .from('financial_ledger_entries')
    .select('id', { count: 'exact', head: true })
    .eq('payment_id', orderA.paymentId);
  assert(finAErr2 === null && finA2?.idempotent === true && ledgerCountBeforeA === ledgerCountAfterA, `Second finalize call is idempotent (ledger rows unchanged: ${ledgerCountAfterA})`);

  // Assert payout summary is UNCHANGED from baseline
  const summaryAfterA = await getSummary();
  assert(
    summaryAfterA.restaurant_payable === baseline.restaurant_payable &&
      summaryAfterA.gross_food_sales === baseline.gross_food_sales &&
      summaryAfterA.refund_deductions === baseline.refund_deductions,
    `Payout summary unchanged after customer cancel (payable=${summaryAfterA.restaurant_payable}, gross=${summaryAfterA.gross_food_sales}, refunds=${summaryAfterA.refund_deductions})`
  );

  // Assert ledger nets to 0 for EVERY account
  const netsA = await computeNetLedgerByAccount(admin, orderA.paymentId);
  assert(
    netsA.PROVIDER_RECEIVABLE === 0 && netsA.RESTAURANT_PAYABLE === 0 && netsA.PLATFORM_REVENUE === 0,
    `Ledger nets to 0 across all accounts for order A: ${JSON.stringify(netsA)}`
  );

  // ==========================================================================
  // TEST (b): 12,000 delivery order paid, then REJECTED BY RESTAURANT
  // ==========================================================================
  console.log('\n--- TEST (b): Paid 12,000 Order Rejected by Restaurant ---');
  const orderB = await createAndCapture12kDeliveryOrder('b');

  const { data: rejectBRes, error: rejectBErr } = await ownerClient.rpc('transition_restaurant_order', {
    p_order_id: orderB.orderId,
    p_next_status: 'CANCELLED',
    p_actor_user_id: ownerId,
    p_cancellation_reason: 'Out of ingredients',
  });
  assert(rejectBErr === null && rejectBRes?.success === true && Boolean(rejectBRes?.refund_request_id), 'Restaurant rejected paid order and created refund request');

  const { data: ordBAfter } = await admin.from('orders').select('status, cancellation_source').eq('id', orderB.orderId).single();
  const { data: rrB } = await admin.from('refund_requests').select('*').eq('id', rejectBRes.refund_request_id).single();
  assert(ordBAfter?.cancellation_source === 'RESTAURANT', `Order B cancellation_source is RESTAURANT`);
  assert(rrB.responsibility === 'RESTAURANT', `Restaurant rejection refund_requests.responsibility is RESTAURANT (got ${rrB.responsibility})`);

  await admin.from('refund_requests').update({ approved_amount_tzs: 12500, status: 'APPROVED' }).eq('id', rrB.id);
  const { data: finB, error: finBErr } = await admin.rpc('finalize_refund_provider_result', {
    p_refund_request_id: rrB.id,
    p_provider_refund_ref: `REF_B_${suffix}`,
    p_status: 'REFUNDED',
  });
  assert(finBErr === null && finB?.success === true && finB?.exact_cancelled_order_reversal === true, 'Finalized exact cancelled-order reversal for restaurant rejection');

  const summaryAfterB = await getSummary();
  assert(
    summaryAfterB.restaurant_payable === baseline.restaurant_payable &&
      summaryAfterB.gross_food_sales === baseline.gross_food_sales &&
      summaryAfterB.refund_deductions === baseline.refund_deductions,
    `Payout summary unchanged after restaurant rejection (payable=${summaryAfterB.restaurant_payable}, gross=${summaryAfterB.gross_food_sales}, refunds=${summaryAfterB.refund_deductions})`
  );

  const netsB = await computeNetLedgerByAccount(admin, orderB.paymentId);
  assert(
    netsB.PROVIDER_RECEIVABLE === 0 && netsB.RESTAURANT_PAYABLE === 0 && netsB.PLATFORM_REVENUE === 0,
    `Ledger nets to 0 across all accounts for order B: ${JSON.stringify(netsB)}`
  );

  // ==========================================================================
  // TEST (b2): Admin Cancelling Through transition_restaurant_order -> PLATFORM
  // ==========================================================================
  console.log('\n--- TEST (b2): Admin Cancelling via transition_restaurant_order -> PLATFORM ---');
  const orderAdmin = await createAndCapture12kDeliveryOrder('adm');

  const { data: admCancelRes, error: admCancelErr } = await adminUserClient.rpc('transition_restaurant_order', {
    p_order_id: orderAdmin.orderId,
    p_next_status: 'CANCELLED',
    p_actor_user_id: adminUserId,
    p_cancellation_reason: 'Admin intervention',
  });
  assert(
    admCancelErr === null && admCancelRes?.success === true && Boolean(admCancelRes?.refund_request_id),
    `Admin cancelled order via transition_restaurant_order${admCancelErr ? ` (err: ${admCancelErr.message})` : ''}`
  );

  const { data: ordAdmAfter } = await admin.from('orders').select('cancellation_source').eq('id', orderAdmin.orderId).single();
  const { data: rrAdm } = await admin.from('refund_requests').select('*').eq('id', admCancelRes.refund_request_id).single();
  assert(ordAdmAfter?.cancellation_source === 'ADMIN', `Admin cancel cancellation_source is ADMIN`);
  assert(rrAdm.responsibility === 'PLATFORM', `Admin cancel responsibility is PLATFORM (not charged to restaurant; got ${rrAdm.responsibility})`);

  await admin.from('refund_requests').update({ approved_amount_tzs: 12500, status: 'APPROVED' }).eq('id', rrAdm.id);
  await admin.rpc('finalize_refund_provider_result', {
    p_refund_request_id: rrAdm.id,
    p_provider_refund_ref: `REF_ADM_${suffix}`,
    p_status: 'REFUNDED',
  });
  const netsAdm = await computeNetLedgerByAccount(admin, orderAdmin.paymentId);
  assert(
    netsAdm.PROVIDER_RECEIVABLE === 0 && netsAdm.RESTAURANT_PAYABLE === 0 && netsAdm.PLATFORM_REVENUE === 0,
    `Ledger nets to 0 for admin-cancelled order: ${JSON.stringify(netsAdm)}`
  );

  // ==========================================================================
  // TEST (b3): Partial Refund on Cancelled Order -> Standard Logic + Review Case
  // ==========================================================================
  console.log('\n--- TEST (b3): Partial Refund on Cancelled Order -> Review Case ---');
  const orderPart = await createAndCapture12kDeliveryOrder('part');
  const { data: partCancel } = await custClient.rpc('cancel_customer_order_secure', {
    p_order_id: orderPart.orderId,
    p_cancellation_reason: 'Partial test',
  });
  await admin.from('refund_requests').update({ approved_amount_tzs: 5000, status: 'APPROVED' }).eq('id', partCancel.refund_request_id);
  const { data: finPart, error: finPartErr } = await admin.rpc('finalize_refund_provider_result', {
    p_refund_request_id: partCancel.refund_request_id,
    p_provider_refund_ref: `REF_PART_${suffix}`,
    p_status: 'PARTIALLY_REFUNDED',
  });
  assert(finPartErr === null && finPart?.success === true && finPart?.exact_cancelled_order_reversal === false, 'Partial refund on cancelled order used standard logic (not exact 3-row reversal)');

  const { data: partReviewCase } = await admin
    .from('payment_review_cases')
    .select('*')
    .eq('payment_id', orderPart.paymentId)
    .eq('reason', 'CANCELLED_ORDER_PARTIAL_REFUND')
    .single();
  assert(Boolean(partReviewCase) && partReviewCase.status === 'OPEN', 'OPEN payment_review_cases row created with reason CANCELLED_ORDER_PARTIAL_REFUND');

  // ==========================================================================
  // TEST (c): Completed 12,000 Order + 3,000 RESTAURANT Refund -> 11,040 - 3,000 = 8,040
  // ==========================================================================
  console.log('\n--- TEST (c): Completed 12,000 Order + 3,000 RESTAURANT Item Refund = 8,040 ---');
  const orderC = await createAndCapture12kDeliveryOrder('c');

  // Transition order C to COMPLETED
  await admin.from('orders').update({ status: 'COMPLETED', completed_at: new Date().toISOString() }).eq('id', orderC.orderId);

  const summaryBeforeRefundC = await getSummary();
  assert(summaryBeforeRefundC.restaurant_payable === 11040, `Completed 12,000 delivery order (8% comm=960) yields 11,040 payable (got ${summaryBeforeRefundC.restaurant_payable})`);

  // Create & finalize a 3,000 RESTAURANT item refund on completed order C
  const { data: rrC, error: rrCErr } = await admin.from('refund_requests').insert({
    payment_id: orderC.paymentId,
    order_id: orderC.orderId,
    customer_user_id: custId,
    restaurant_id: restId,
    requested_amount_tzs: 3000,
    approved_amount_tzs: 3000,
    reason_code: 'MISSING_ITEMS',
    reason_detail: 'Missing side dish',
    responsibility: 'RESTAURANT',
    status: 'APPROVED',
    requested_by: custId,
    idempotency_key: `item_refund_c_${suffix}`,
    affected_items: [],
  }).select().single();
  if (rrCErr) throw new Error(`Insert refund C failed: ${rrCErr.message}`);

  const { data: finC, error: finCErr } = await admin.rpc('finalize_refund_provider_result', {
    p_refund_request_id: rrC.id,
    p_provider_refund_ref: `REF_C_${suffix}`,
    p_status: 'PARTIALLY_REFUNDED',
  });
  assert(finCErr === null && finC?.success === true && finC?.exact_cancelled_order_reversal === false, 'Completed-order item refund uses unchanged standard logic');

  const summaryAfterRefundC = await getSummary();
  assert(
    summaryAfterRefundC.restaurant_payable === 8040 && summaryAfterRefundC.refund_deductions === 3000,
    `Completed 12,000 order - 3,000 RESTAURANT refund = 8,040 payable (got payable=${summaryAfterRefundC.restaurant_payable}, deductions=${summaryAfterRefundC.refund_deductions})`
  );

  const netsC = await computeNetLedgerByAccount(admin, orderC.paymentId);
  assert(
    netsC.RESTAURANT_PAYABLE === 8040 && netsC.PLATFORM_REVENUE === 1460 && netsC.PROVIDER_RECEIVABLE === -9500,
    `Completed-order ledger reflects 8,040 restaurant payable, 1,460 platform revenue, -9,500 net provider receivable: ${JSON.stringify(netsC)}`
  );

  console.log('\n================================================================');
  console.log(`🎉 ALL CANCELLED-ORDER PAYOUT & LEDGER TESTS PASSED! (${passed} assertions, ${failed} failures)`);
  console.log('================================================================\n');

  // Cleanup test fixtures
  const paymentIds = [orderA.paymentId, orderB.paymentId, orderAdmin.paymentId, orderPart.paymentId, orderC.paymentId];
  const orderIds = [orderA.orderId, orderB.orderId, orderAdmin.orderId, orderPart.orderId, orderC.orderId];
  await admin.from('payment_review_cases').delete().in('payment_id', paymentIds);
  await admin.from('financial_ledger_entries').delete().in('payment_id', paymentIds);
  await admin.from('refund_requests').delete().in('payment_id', paymentIds);
  // Note: order_financial_snapshots is immutable (no DELETE); leave isolated test restaurant or clean non-immutable rows
  await admin.from('restaurant_members').delete().eq('restaurant_id', restId);
  await admin.from('restaurant_branches').delete().eq('id', branchId);
  await admin.auth.admin.deleteUser(custId);
  await admin.auth.admin.deleteUser(ownerId);
  await admin.auth.admin.deleteUser(adminUserId);
}

main().catch((err) => {
  console.error('\n❌ Suite execution failed:', err);
  process.exit(1);
});
