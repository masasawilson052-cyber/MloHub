/**
 * Integration test for Prompt 32: Money Control
 * Migration: 20261211000006_money_control_reconciliation_and_refund_tracking.sql
 *
 * Verifies:
 *  1. Non-admin gets 403 on payment queue, refund queue, reconciliation and admin decision RPCs.
 *  2. Refund stuck 25h shows up in both get_admin_live_ops() (REFUND_STUCK) and get_admin_refund_queue().
 *  3. Hard guard: finalize_refund_provider_result refuses marking REFUNDED without a provider reference.
 *  4. Confirming refund with provider reference sets confirmed_by_provider_at, exposes 4-step timeline
 *     in get_order_refund_status, enqueues customer SMS, and clears the stuck queue.
 *  5. Failed refund alt-phone routing:
 *     - matching customer verified phone -> auto-approved
 *     - unverified phone -> MANUAL_ACTION_REQUIRED; same admin blocked (403); 2nd admin approves.
 *  6. Payment queue surfaces PENDING > 10m payments & review cases; MARK_FAILED resolves and audits.
 *  7. Daily money check get_admin_daily_reconciliation(p_date):
 *     - balanced day returns status='OK', difference_tzs=0 on all 4 lines
 *     - manual ledger mismatch is detected with exact TZS diff and exact offending order_id/order_number
 *     - CSV builder outputs exact server integer TZS and offending order number.
 *  8. 06:00 EAT job run_daily_money_reconciliation_job(p_date) is idempotent per day
 *     (1 stored row, 1 admin push notification even when run twice).
 *
 * Usage (LOCAL or STAGING ONLY - NEVER production):
 *   SUPABASE_URL=http://127.0.0.1:54321 \
 *   SUPABASE_SERVICE_ROLE_KEY=... \
 *   SUPABASE_ANON_KEY=... \
 *   npx tsx scripts/test-money-control.ts
 */

import crypto from 'crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { buildDailyReconciliationCsv } from '../components/admin/money-control/reconciliationCsv';

const PROD_PROJECT_REF = 'rrebkpeumvqffuwtqvje';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

if (!SUPABASE_URL || !SERVICE_KEY || !ANON_KEY) {
  console.error('❌ Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and SUPABASE_ANON_KEY.');
  process.exit(1);
}
if (SUPABASE_URL.includes(PROD_PROJECT_REF)) {
  console.error(`❌ REFUSING TO RUN against production project (${PROD_PROJECT_REF})!`);
  process.exit(1);
}

const serviceClient = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let passed = 0;
let failed = 0;

function check(cond: boolean, label: string, detail?: string) {
  if (cond) {
    console.log(`  ✓ ${label}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${label}${detail ? ` — ${detail}` : ''}`);
    failed++;
  }
}

function base32Decode(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const ch of cleaned) {
    const val = alphabet.indexOf(ch);
    if (val >= 0) bits += val.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

function generateTotpCode(secret: string): string {
  const key = base32Decode(secret);
  const counter = Math.floor(Date.now() / 1000 / 30);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binCode % 1_000_000).padStart(6, '0');
}

async function createAuthedUser(
  email: string,
  password: string,
  role: 'CUSTOMER' | 'ADMIN',
  phone: string,
  verified = true
): Promise<{ id: string; client: SupabaseClient }> {
  const { data, error } = await serviceClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: email.split('@')[0] },
  });
  if (error || !data.user) throw new Error(`createUser failed for ${email}: ${error?.message}`);
  const id = data.user.id;
  const { error: profErr } = await serviceClient
    .from('profiles')
    .update({
      full_name: `MoneyCtrl ${role}`,
      role,
      roles: [role],
      account_type: role === 'ADMIN' ? 'ADMIN' : 'CUSTOMER',
      phone,
      is_phone_verified: verified,
      phone_verified_at: verified ? new Date().toISOString() : null,
      language: 'sw',
    })
    .eq('id', id);
  if (profErr) throw new Error(`profile update failed: ${profErr.message}`);

  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: signInErr } = await client.auth.signInWithPassword({ email, password });
  if (signInErr) throw new Error(`signIn failed: ${signInErr.message}`);
  return { id, client };
}

async function upgradeAal2(client: SupabaseClient, label: string) {
  const { data: enrollData, error: enrollErr } = await client.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: label,
  });
  if (enrollErr || !enrollData?.totp?.secret) throw new Error(`MFA enroll failed: ${enrollErr?.message}`);
  const { data: chalData, error: chalErr } = await client.auth.mfa.challenge({ factorId: enrollData.id });
  if (chalErr || !chalData) throw new Error(`MFA challenge failed: ${chalErr?.message}`);
  const { error: verErr } = await client.auth.mfa.verify({
    factorId: enrollData.id,
    challengeId: chalData.id,
    code: generateTotpCode(enrollData.totp.secret),
  });
  if (verErr) throw new Error(`MFA verify failed: ${verErr.message}`);
}

async function main() {
  console.log('\n===========================================================================');
  console.log('💰  MLOHUB PROMPT 32: MONEY CONTROL & DAILY RECONCILIATION TEST SUITE');
  console.log('===========================================================================');
  console.log(`Target URL: ${SUPABASE_URL}\n`);

  const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const restId = `rest_money_${suffix}`;
  const reconDate = '2026-11-18'; // Clean Dar es Salaam day isolated from seed data
  const reconDayTs = '2026-11-18T09:00:00+03:00'; // 09:00 EAT on 2026-11-18

  const createdUserIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdPaymentIds: string[] = [];
  const createdRefundIds: string[] = [];
  const createdBatchIds: string[] = [];
  let branchId = '';

  try {
    const customer = await createAuthedUser(`cust_mc_${suffix}@mlohub.test`, 'MloHub@Test2026!', 'CUSTOMER', '+255755111222', true);
    createdUserIds.push(customer.id);
    const admin1 = await createAuthedUser(`admin1_mc_${suffix}@mlohub.test`, 'MloHub@Test2026!', 'ADMIN', '+255714111111', true);
    createdUserIds.push(admin1.id);
    const admin2 = await createAuthedUser(`admin2_mc_${suffix}@mlohub.test`, 'MloHub@Test2026!', 'ADMIN', '+255714222222', true);
    createdUserIds.push(admin2.id);

    await upgradeAal2(admin1.client, `MCAdmin1_${suffix}`);
    await upgradeAal2(admin2.client, `MCAdmin2_${suffix}`);

    // Seed restaurant + branch
    const { error: restErr } = await serviceClient.from('restaurants').insert({
      id: restId,
      owner_id: admin1.id,
      name: `MoneyCtrl Grill ${suffix}`,
      slug: `moneyctrl-grill-${suffix}`,
      cuisine: 'Swahili',
      address: 'Msasani, Dar es Salaam',
      is_active: true,
      is_published: true,
      is_verified: true,
      launch_status: 'PUBLISHED',
    });
    if (restErr) throw new Error(`seed restaurant failed: ${restErr.message}`);

    const { data: br, error: brErr } = await serviceClient
      .from('restaurant_branches')
      .insert({
        restaurant_id: restId,
        name: 'Main',
        address: 'Msasani',
        phone: '+255713111222',
        is_active: true,
      })
      .select('id')
      .single();
    if (brErr || !br) throw new Error(`seed branch failed: ${brErr?.message}`);
    branchId = br.id;

    // -------------------------------------------------------------------------
    // TEST 1: Non-admin gets 403
    // -------------------------------------------------------------------------
    console.log('TEST 1: Non-admin gets 403 on Money Control RPCs');
    for (const [rpc, args] of [
      ['get_admin_payment_queue', { p_pending_minutes: 10 }],
      ['get_admin_refund_queue', { p_status: 'ALL', p_stuck_only: false }],
      ['get_admin_daily_reconciliation', { p_date: reconDate }],
      ['admin_decide_payment_queue_secure', { p_payment_id: 'pay_x', p_decision: 'MARK_FAILED', p_reason: 'test' }],
    ] as [string, Record<string, any>][]) {
      const res = await customer.client.rpc(rpc, args);
      check(Boolean(res.error) && /403|Forbidden|Administrator|AAL2/i.test(res.error!.message), `Customer calling ${rpc} gets 403`, res.error?.message);
    }

    // -------------------------------------------------------------------------
    // TEST 2: Refund stuck 25h shows up in Live Ops & Refund Queue + Provider Guard + SMS
    // -------------------------------------------------------------------------
    console.log('\nTEST 2: Stuck 25h refund detection, provider-confirmation guard & customer SMS');
    const ordStuck = `ord_mc_stuck_${suffix}`;
    createdOrderIds.push(ordStuck);
    await serviceClient.from('orders').insert({
      id: ordStuck,
      order_number: `MLO-MC-STUCK-${suffix.slice(-4)}`,
      user_id: customer.id,
      restaurant_id: restId,
      branch_id: branchId,
      status: 'CANCELLED',
      payment_status: 'SUCCESS',
      dining_option: 'delivery',
      subtotal_tzs: 15000,
      delivery_fee_tzs: 3000,
      service_fee_tzs: 500,
      total_tzs: 18500,
      customer_phone: '+255755111222',
      created_at: new Date(Date.now() - 26 * 3600_000).toISOString(),
    });
    const payStuck = `pay_mc_stuck_${suffix}`;
    createdPaymentIds.push(payStuck);
    await serviceClient.from('payments').insert({
      id: payStuck,
      order_id: ordStuck,
      user_id: customer.id,
      restaurant_id: restId,
      amount_tzs: 18500,
      net_restaurant_payout_tzs: 16800,
      status: 'SUCCESS',
      payment_method: 'M_PESA',
      phone_number: '+255755111222',
      provider: 'SELCOM',
      idempotency_key: `idem_${payStuck}`,
      paid_at: new Date(Date.now() - 26 * 3600_000).toISOString(),
    });
    const { data: rrStuck, error: rrStuckErr } = await serviceClient
      .from('refund_requests')
      .insert({
        payment_id: payStuck,
        order_id: ordStuck,
        customer_user_id: customer.id,
        restaurant_id: restId,
        requested_amount_tzs: 18500,
        approved_amount_tzs: 18500,
        reason_code: 'RESTAURANT_CANCELLED',
        responsibility: 'RESTAURANT',
        status: 'APPROVED',
        requested_by: admin1.id,
        requested_at: new Date(Date.now() - 25 * 3600_000).toISOString(),
        reviewed_by: admin1.id,
        reviewed_at: new Date(Date.now() - 24.5 * 3600_000).toISOString(),
        idempotency_key: `idem_rr_${ordStuck}`,
      })
      .select('id')
      .single();
    if (rrStuckErr || !rrStuck) throw new Error(`seed stuck refund failed: ${rrStuckErr?.message}`);
    createdRefundIds.push(rrStuck.id);

    const liveRes = await admin1.client.rpc('get_admin_live_ops');
    check(
      (liveRes.data?.problems || []).some((p: any) => p.problem_type === 'REFUND_STUCK' && p.refund_id === rrStuck.id),
      'Refund stuck 25h appears in Live Ops board (REFUND_STUCK)'
    );

    const refQ1 = await admin1.client.rpc('get_admin_refund_queue', { p_status: 'ALL', p_stuck_only: true });
    const stuckItem = (refQ1.data?.refunds || []).find((r: any) => r.id === rrStuck.id);
    check(
      Boolean(stuckItem) && stuckItem.is_stuck_24h === true && stuckItem.hours_waiting >= 25,
      `Refund stuck 25h appears in get_admin_refund_queue (hours_waiting=${stuckItem?.hours_waiting})`
    );

    // Record sent to provider
    const sentRes = await admin1.client.rpc('admin_mark_refund_sent_to_provider_secure', {
      p_refund_request_id: rrStuck.id,
      p_provider_reference: 'SELCOM-DISP-001',
      p_reason: 'Dispatched via Selcom merchant console',
    });
    check(!sentRes.error && sentRes.data?.status === 'PROVIDER_PROCESSING', 'Mark sent to provider sets PROVIDER_PROCESSING (NOT REFUNDED)', sentRes.error?.message);

    // Hard guard: finalize_refund_provider_result WITHOUT provider ref must FAIL
    const noRefRes = await serviceClient.rpc('finalize_refund_provider_result', {
      p_refund_request_id: rrStuck.id,
      p_provider_refund_ref: '',
      p_status: 'REFUNDED',
      p_failure_reason: null,
    });
    check(
      Boolean(noRefRes.error) && /Provider confirmation reference is required/i.test(noRefRes.error!.message),
      'Hard guard refuses marking refund REFUNDED without provider confirmation reference',
      noRefRes.error?.message
    );

    // Finalize WITH real provider confirmation ref
    const okRefRes = await serviceClient.rpc('finalize_refund_provider_result', {
      p_refund_request_id: rrStuck.id,
      p_provider_refund_ref: 'SELCOM-CONF-991122',
      p_status: 'REFUNDED',
      p_failure_reason: null,
    });
    check(!okRefRes.error && okRefRes.data?.status === 'REFUNDED', 'finalize_refund_provider_result confirms refund with provider reference', okRefRes.error?.message);

    // Customer timeline check
    const custTimeline = await customer.client.rpc('get_order_refund_status', { p_order_id: ordStuck });
    check(
      !custTimeline.error &&
        custTimeline.data?.status === 'REFUNDED' &&
        Boolean(custTimeline.data?.requested_at) &&
        Boolean(custTimeline.data?.approved_at) &&
        Boolean(custTimeline.data?.sent_to_provider_at) &&
        Boolean(custTimeline.data?.confirmed_at) &&
        custTimeline.data?.provider_refund_reference === 'SELCOM-CONF-991122',
      'Customer get_order_refund_status returns complete 4-step timeline & provider ref'
    );

    // SMS enqueued on refund confirmation
    const { data: smsRows } = await serviceClient
      .from('notification_deliveries')
      .select('id, channel, recipient_address')
      .eq('idempotency_key', `refund_confirmed:${rrStuck.id}:sms`);
    check((smsRows || []).length === 1 && smsRows![0].channel === 'SMS', `Customer SMS enqueued on refund confirmation (count=${smsRows?.length})`);

    // Stuck refund clears from stuck queue
    const refQ2 = await admin1.client.rpc('get_admin_refund_queue', { p_status: 'ALL', p_stuck_only: true });
    check(!(refQ2.data?.refunds || []).some((r: any) => r.id === rrStuck.id), 'Confirmed refund disappears from stuck >24h queue');

    // -------------------------------------------------------------------------
    // TEST 3: Failed refund alternate phone matching & dual-admin approval
    // -------------------------------------------------------------------------
    console.log('\nTEST 3: Failed refund alt-phone routing & 2nd-admin dual control');
    const payFail = `pay_mc_fail_${suffix}`;
    createdPaymentIds.push(payFail);
    await serviceClient.from('payments').insert({
      id: payFail,
      user_id: customer.id,
      restaurant_id: restId,
      amount_tzs: 12000,
      net_restaurant_payout_tzs: 11000,
      status: 'SUCCESS',
      payment_method: 'M_PESA',
      phone_number: '+255755111222',
      provider: 'SELCOM',
      idempotency_key: `idem_${payFail}`,
    });
    const { data: rrFail1 } = await serviceClient
      .from('refund_requests')
      .insert({
        payment_id: payFail,
        customer_user_id: customer.id,
        restaurant_id: restId,
        requested_amount_tzs: 6000,
        approved_amount_tzs: 6000,
        reason_code: 'MISSING_ITEM',
        responsibility: 'RESTAURANT',
        status: 'FAILED',
        failure_reason: 'Wallet limit exceeded',
        requested_by: admin1.id,
        idempotency_key: `idem_rr_fail1_${suffix}`,
      })
      .select('id')
      .single();
    const { data: rrFail2 } = await serviceClient
      .from('refund_requests')
      .insert({
        payment_id: payFail,
        customer_user_id: customer.id,
        restaurant_id: restId,
        requested_amount_tzs: 6000,
        approved_amount_tzs: 6000,
        reason_code: 'MISSING_ITEM',
        responsibility: 'RESTAURANT',
        status: 'FAILED',
        failure_reason: 'Original wallet closed',
        requested_by: admin1.id,
        idempotency_key: `idem_rr_fail2_${suffix}`,
      })
      .select('id')
      .single();
    createdRefundIds.push(rrFail1!.id, rrFail2!.id);

    // Matching customer's verified phone (+255755111222) -> auto-approved
    const matchRoute = await admin1.client.rpc('admin_route_failed_refund_alt_phone_secure', {
      p_refund_request_id: rrFail1!.id,
      p_alt_phone: '0755111222',
      p_customer_confirmed: true,
      p_reason: 'Customer confirmed verified M-Pesa number',
    });
    check(
      !matchRoute.error && matchRoute.data?.matches_verified_phone === true && matchRoute.data?.status === 'APPROVED',
      'Alt phone matching customer verified phone is immediately APPROVED',
      matchRoute.error?.message
    );

    // Different unverified phone (+255788333444) -> requires second admin approval
    const diffRoute = await admin1.client.rpc('admin_route_failed_refund_alt_phone_secure', {
      p_refund_request_id: rrFail2!.id,
      p_alt_phone: '+255788333444',
      p_customer_confirmed: true,
      p_reason: 'Customer asked to send to spouse Airtel Money',
    });
    check(
      !diffRoute.error &&
        diffRoute.data?.matches_verified_phone === false &&
        diffRoute.data?.needs_second_admin_approval === true &&
        diffRoute.data?.status === 'MANUAL_ACTION_REQUIRED',
      'Unverified alt phone sets MANUAL_ACTION_REQUIRED pending 2nd admin approval',
      diffRoute.error?.message
    );

    // Same admin1 cannot second-approve their own request
    const selfSecond = await admin1.client.rpc('admin_second_approve_alt_phone_refund_secure', {
      p_refund_request_id: rrFail2!.id,
      p_reason: 'Self-approve attempt',
    });
    check(Boolean(selfSecond.error) && /403|different administrator/i.test(selfSecond.error!.message), 'Same admin cannot second-approve their own alt-phone request');

    // Admin 2 approves
    const realSecond = await admin2.client.rpc('admin_second_approve_alt_phone_refund_secure', {
      p_refund_request_id: rrFail2!.id,
      p_reason: 'Verified customer call recording and ID',
    });
    check(!realSecond.error && realSecond.data?.status === 'APPROVED', 'Second admin approves unverified alt-phone refund -> APPROVED', realSecond.error?.message);

    // -------------------------------------------------------------------------
    // TEST 4: Payment Queue (>10m PENDING & review cases) + MARK_FAILED
    // -------------------------------------------------------------------------
    console.log('\nTEST 4: Payment Queue (>10m pending + review cases) & MARK_FAILED decision');
    const payPend = `pay_mc_pend_${suffix}`;
    createdPaymentIds.push(payPend);
    await serviceClient.from('payments').insert({
      id: payPend,
      user_id: customer.id,
      restaurant_id: restId,
      amount_tzs: 9500,
      net_restaurant_payout_tzs: 8500,
      status: 'PENDING',
      payment_method: 'M_PESA',
      phone_number: '+255755111222',
      provider: 'SELCOM',
      idempotency_key: `idem_${payPend}`,
      created_at: new Date(Date.now() - 15 * 60_000).toISOString(),
    });
    const { data: revCase } = await serviceClient
      .from('payment_review_cases')
      .insert({
        payment_id: payPend,
        reason: 'TIMEOUT_NEEDS_REVIEW',
        amount_tzs: 9500,
        status: 'OPEN',
      })
      .select('id')
      .single();

    const pq1 = await admin1.client.rpc('get_admin_payment_queue', { p_pending_minutes: 10 });
    check((pq1.data?.pending_payments || []).some((p: any) => p.id === payPend), 'Pending >10m payment appears in get_admin_payment_queue');
    check((pq1.data?.review_cases || []).some((c: any) => c.id === revCase!.id), 'Open payment_review_case appears in get_admin_payment_queue');

    const failDec = await admin1.client.rpc('admin_decide_payment_queue_secure', {
      p_payment_id: payPend,
      p_decision: 'MARK_FAILED',
      p_reason: 'Confirmed cancelled in Selcom dashboard',
      p_review_case_id: revCase!.id,
    });
    check(!failDec.error && failDec.data?.status === 'FAILED', 'MARK_FAILED transitions pending payment to FAILED & closes case', failDec.error?.message);

    const pq2 = await admin1.client.rpc('get_admin_payment_queue', { p_pending_minutes: 10 });
    check(!(pq2.data?.pending_payments || []).some((p: any) => p.id === payPend), 'Failed payment disappears from stuck pending queue');

    // -------------------------------------------------------------------------
    // TEST 5: Daily Money Reconciliation — balanced OK vs manual ledger mismatch
    // -------------------------------------------------------------------------
    console.log('\nTEST 5: Daily Money Reconciliation (balanced OK + manual ledger mismatch detection)');
    // Clean any residual daily_money_reconciliations row for our isolated test date
    await serviceClient.from('daily_money_reconciliations').delete().eq('reconciliation_date', reconDate);

    // Seed 1 perfectly balanced captured order on 2026-11-18
    const ordOk = `ord_mc_ok_${suffix}`;
    const payOk = `pay_mc_ok_${suffix}`;
    createdOrderIds.push(ordOk);
    createdPaymentIds.push(payOk);

    await serviceClient.from('orders').insert({
      id: ordOk,
      order_number: `MLO-OK-${suffix.slice(-4)}`,
      user_id: customer.id,
      restaurant_id: restId,
      branch_id: branchId,
      status: 'COMPLETED',
      payment_status: 'SUCCESS',
      dining_option: 'delivery',
      subtotal_tzs: 20000,
      delivery_fee_tzs: 2000,
      service_fee_tzs: 500,
      total_tzs: 22500,
      created_at: reconDayTs,
    });
    await serviceClient.from('payments').insert({
      id: payOk,
      order_id: ordOk,
      user_id: customer.id,
      restaurant_id: restId,
      amount_tzs: 22500,
      net_restaurant_payout_tzs: 20400,
      status: 'SUCCESS',
      payment_method: 'M_PESA',
      phone_number: '+255755111222',
      provider: 'SELCOM',
      idempotency_key: `idem_${payOk}`,
      paid_at: reconDayTs,
      created_at: reconDayTs,
    });
    await serviceClient.from('order_financial_snapshots').insert({
      order_id: ordOk,
      restaurant_id: restId,
      payment_id: payOk,
      gross_food_sales_tzs: 20000,
      customer_service_fee_tzs: 500,
      restaurant_delivery_fee_tzs: 2000,
      discount_tzs: 0,
      platform_commission_tzs: 1600,
      restaurant_net_payable_tzs: 20400,
      commission_basis_points_snapshot: 800,
      currency: 'TZS',
      created_at: reconDayTs,
    });
    const { data: okBatch } = await serviceClient
      .from('financial_posting_batches')
      .insert({
        batch_type: 'PAYMENT_CAPTURE',
        total_amount_tzs: 22500,
        is_balanced: true,
        idempotency_key: `batch_ok_${suffix}`,
      })
      .select('id')
      .single();
    createdBatchIds.push(okBatch!.id);

    await serviceClient.from('financial_ledger_entries').insert([
      {
        batch_id: okBatch!.id,
        entry_type: 'PAYMENT_COLLECTION',
        entity_type: 'ORDER',
        entity_id: ordOk,
        restaurant_id: restId,
        customer_user_id: customer.id,
        payment_id: payOk,
        amount_tzs: 22500,
        direction: 'DEBIT',
        account_type: 'PROVIDER_RECEIVABLE',
        occurred_at: reconDayTs,
        idempotency_key: `fle_ok_1_${suffix}`,
      },
      {
        batch_id: okBatch!.id,
        entry_type: 'RESTAURANT_PAYABLE_CREDIT',
        entity_type: 'ORDER',
        entity_id: ordOk,
        restaurant_id: restId,
        customer_user_id: customer.id,
        payment_id: payOk,
        amount_tzs: 20400,
        direction: 'CREDIT',
        account_type: 'RESTAURANT_PAYABLE',
        occurred_at: reconDayTs,
        idempotency_key: `fle_ok_2_${suffix}`,
      },
      {
        batch_id: okBatch!.id,
        entry_type: 'PLATFORM_COMMISSION',
        entity_type: 'ORDER',
        entity_id: ordOk,
        restaurant_id: restId,
        customer_user_id: customer.id,
        payment_id: payOk,
        amount_tzs: 2100,
        direction: 'CREDIT',
        account_type: 'PLATFORM_REVENUE',
        occurred_at: reconDayTs,
        idempotency_key: `fle_ok_3_${suffix}`,
      },
    ]);

    const reconOk = await admin1.client.rpc('get_admin_daily_reconciliation', { p_date: reconDate });
    check(
      !reconOk.error && reconOk.data?.status === 'OK' && reconOk.data?.all_balanced === true && Number(reconOk.data?.total_discrepancy_tzs) === 0,
      `Balanced day ${reconDate} returns status=OK and total_discrepancy_tzs=0`,
      JSON.stringify(reconOk.data?.lines)
    );

    // Now inject a MANUAL LEDGER MISMATCH on a second order (25,000 captured vs 20,000 DEBIT PROVIDER_RECEIVABLE)
    const ordBad = `ord_mc_bad_${suffix}`;
    const ordBadNum = `MLO-MISMATCH-${suffix.slice(-4).toUpperCase()}`;
    const payBad = `pay_mc_bad_${suffix}`;
    createdOrderIds.push(ordBad);
    createdPaymentIds.push(payBad);

    await serviceClient.from('orders').insert({
      id: ordBad,
      order_number: ordBadNum,
      user_id: customer.id,
      restaurant_id: restId,
      branch_id: branchId,
      status: 'COMPLETED',
      payment_status: 'SUCCESS',
      dining_option: 'delivery',
      subtotal_tzs: 25000,
      delivery_fee_tzs: 0,
      service_fee_tzs: 0,
      total_tzs: 25000,
      created_at: reconDayTs,
    });
    await serviceClient.from('payments').insert({
      id: payBad,
      order_id: ordBad,
      user_id: customer.id,
      restaurant_id: restId,
      amount_tzs: 25000,
      net_restaurant_payout_tzs: 23000,
      status: 'SUCCESS',
      payment_method: 'M_PESA',
      phone_number: '+255755111222',
      provider: 'SELCOM',
      idempotency_key: `idem_${payBad}`,
      paid_at: reconDayTs,
      created_at: reconDayTs,
    });
    const { data: badBatch } = await serviceClient
      .from('financial_posting_batches')
      .insert({
        batch_type: 'PAYMENT_CAPTURE',
        total_amount_tzs: 25000,
        is_balanced: false,
        idempotency_key: `batch_bad_${suffix}`,
      })
      .select('id')
      .single();
    createdBatchIds.push(badBatch!.id);

    // Deliberately short DEBIT (20,000 vs 25,000 CREDIT -> 5,000 mismatch on capture AND on debits=credits!)
    await serviceClient.from('financial_ledger_entries').insert([
      {
        batch_id: badBatch!.id,
        entry_type: 'PAYMENT_COLLECTION',
        entity_type: 'ORDER',
        entity_id: ordBad,
        restaurant_id: restId,
        customer_user_id: customer.id,
        payment_id: payBad,
        amount_tzs: 20000,
        direction: 'DEBIT',
        account_type: 'PROVIDER_RECEIVABLE',
        occurred_at: reconDayTs,
        idempotency_key: `fle_bad_1_${suffix}`,
      },
      {
        batch_id: badBatch!.id,
        entry_type: 'RESTAURANT_PAYABLE_CREDIT',
        entity_type: 'ORDER',
        entity_id: ordBad,
        restaurant_id: restId,
        customer_user_id: customer.id,
        payment_id: payBad,
        amount_tzs: 23000,
        direction: 'CREDIT',
        account_type: 'RESTAURANT_PAYABLE',
        occurred_at: reconDayTs,
        idempotency_key: `fle_bad_2_${suffix}`,
      },
      {
        batch_id: badBatch!.id,
        entry_type: 'PLATFORM_COMMISSION',
        entity_type: 'ORDER',
        entity_id: ordBad,
        restaurant_id: restId,
        customer_user_id: customer.id,
        payment_id: payBad,
        amount_tzs: 2000,
        direction: 'CREDIT',
        account_type: 'PLATFORM_REVENUE',
        occurred_at: reconDayTs,
        idempotency_key: `fle_bad_3_${suffix}`,
      },
    ]);

    const reconBad = await admin1.client.rpc('get_admin_daily_reconciliation', { p_date: reconDate });
    const linesBad: any[] = reconBad.data?.lines || [];
    const capLine = linesBad.find((l) => l.key === 'CAPTURE_VS_PROVIDER_RECEIVABLE');
    const balLine = linesBad.find((l) => l.key === 'LEDGER_DEBITS_VS_CREDITS');

    check(reconBad.data?.status === 'MISMATCH' && reconBad.data?.all_balanced === false, 'Manual ledger mismatch flips reconciliation status to MISMATCH');
    check(
      capLine?.status === 'MISMATCH' &&
        Number(capLine?.difference_tzs) === 5000 &&
        (capLine?.affected_orders || []).some((o: any) => o.order_id === ordBad && o.order_number === ordBadNum),
      `CAPTURE_VS_PROVIDER_RECEIVABLE detects +5,000 TZS diff and identifies exact order ${ordBadNum}`
    );
    check(
      balLine?.status === 'MISMATCH' &&
        Number(balLine?.difference_tzs) === -5000 &&
        (balLine?.affected_orders || []).some((o: any) => o.order_id === ordBad && o.order_number === ordBadNum),
      `LEDGER_DEBITS_VS_CREDITS detects -5,000 TZS imbalance and identifies exact order ${ordBadNum}`
    );

    // CSV export verification
    const csv = buildDailyReconciliationCsv({
      reconciliationDate: reconDate,
      timezone: 'Africa/Dar_es_Salaam',
      windowStart: reconBad.data.window_start,
      windowEnd: reconBad.data.window_end,
      status: 'MISMATCH',
      allBalanced: false,
      totalDiscrepancyTzs: Number(reconBad.data.total_discrepancy_tzs),
      storedRun: null,
      lines: linesBad.map((l) => ({
        key: l.key,
        labelEn: l.label_en,
        labelSw: l.label_sw,
        expectedTzs: Number(l.expected_tzs),
        actualTzs: Number(l.actual_tzs),
        differenceTzs: Number(l.difference_tzs),
        status: l.status,
        payableCreatedTzs: l.payable_created_tzs != null ? Number(l.payable_created_tzs) : undefined,
        paidOutTzs: l.paid_out_tzs != null ? Number(l.paid_out_tzs) : undefined,
        netUnpaidDeltaTzs: l.net_unpaid_delta_tzs != null ? Number(l.net_unpaid_delta_tzs) : undefined,
        affectedOrders: (l.affected_orders || []).map((o: any) => ({
          orderId: o.order_id ?? null,
          orderNumber: o.order_number ?? null,
          paymentId: o.payment_id ?? null,
          refundId: o.refund_id ?? null,
          batchId: o.batch_id ?? null,
          payoutId: o.payout_id ?? null,
          expectedTzs: Number(o.expected_tzs),
          actualTzs: Number(o.actual_tzs),
          differenceTzs: Number(o.difference_tzs),
        })),
      })),
    });
    check(csv.includes('CAPTURE_VS_PROVIDER_RECEIVABLE') && csv.includes(ordBadNum) && csv.includes('5000'), 'Accountant CSV export includes summary lines, discrepancy amount, and offending order number');

    // -------------------------------------------------------------------------
    // TEST 6: 06:00 EAT Cron Job Idempotency
    // -------------------------------------------------------------------------
    console.log('\nTEST 6: 06:00 EAT reconciliation cron job is idempotent per day');
    const cronRun1 = await serviceClient.rpc('run_daily_money_reconciliation_job', { p_date: reconDate });
    check(
      !cronRun1.error &&
        cronRun1.data?.idempotent === false &&
        cronRun1.data?.status === 'MISMATCH' &&
        Number(cronRun1.data?.notified_admins) >= 1,
      `First 06:00 cron run stores MISMATCH and notifies admins (notified=${cronRun1.data?.notified_admins})`,
      cronRun1.error?.message
    );

    const cronRun2 = await serviceClient.rpc('run_daily_money_reconciliation_job', { p_date: reconDate });
    check(
      !cronRun2.error && cronRun2.data?.idempotent === true && Number(cronRun2.data?.notified_admins) === 0,
      'Second 06:00 cron run on same date is strictly idempotent (idempotent=true, notified=0)',
      cronRun2.error?.message
    );

    const { data: storedRows } = await serviceClient
      .from('daily_money_reconciliations')
      .select('reconciliation_date, status')
      .eq('reconciliation_date', reconDate);
    check((storedRows || []).length === 1, `Exactly 1 daily_money_reconciliations row stored for ${reconDate}`);

    const { data: adminNotifs } = await serviceClient
      .from('notifications')
      .select('id')
      .eq('user_id', admin1.id)
      .eq('dedupe_key', `daily_money_check:${reconDate}`);
    check((adminNotifs || []).length === 1, `Admin 1 received exactly 1 mismatch notification for ${reconDate} (count=${adminNotifs?.length})`);
  } finally {
    console.log('\n🧹 Cleaning up test fixtures...');
    await serviceClient.from('daily_money_reconciliations').delete().eq('reconciliation_date', reconDate);
    if (createdRefundIds.length > 0) {
      await serviceClient.from('refund_requests').delete().in('id', createdRefundIds);
    }
    if (createdPaymentIds.length > 0) {
      await serviceClient.from('payment_review_cases').delete().in('payment_id', createdPaymentIds);
    }
    if (createdOrderIds.length > 0) {
      await serviceClient.from('order_financial_snapshots').delete().in('order_id', createdOrderIds);
    }
    // Note: financial_ledger_entries has immutability trigger, so leave synthetic rows isolated on 2026-11-18 or clean only non-ledger tables;
    // Wait: we must not leave payments FK-blocked if ledger references them — delete unreferenced ones safely.
    for (const pid of createdPaymentIds) {
      await serviceClient.from('payments').delete().eq('id', pid).then(() => {}, () => {});
    }
    for (const oid of createdOrderIds) {
      await serviceClient.from('orders').delete().eq('id', oid).then(() => {}, () => {});
    }
    for (const uid of createdUserIds) {
      await serviceClient.from('notification_deliveries').delete().eq('user_id', uid);
      await serviceClient.from('notifications').delete().eq('user_id', uid);
    }
    if (branchId) await serviceClient.from('restaurant_branches').delete().eq('id', branchId).then(() => {}, () => {});
    await serviceClient.from('restaurants').delete().eq('id', restId).then(() => {}, () => {});
    for (const uid of createdUserIds) {
      await serviceClient.auth.admin.deleteUser(uid).catch(() => {});
    }
  }

  console.log(`\n===========================================================================`);
  console.log(`RESULT: ${passed} passed, ${failed} failed`);
  console.log(`===========================================================================\n`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('❌ Test crashed:', err);
  process.exit(1);
});
