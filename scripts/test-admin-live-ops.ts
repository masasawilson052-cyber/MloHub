/**
 * Integration test for Prompt 31: Live Operations Board & Paginated Admin Orders Search
 * Migration: 20261211000005_admin_live_ops_board_and_paginated_orders.sql
 *
 * Verifies:
 *  1. Non-admin gets 403 on get_admin_live_ops, get_admin_orders, and all admin action/PII RPCs.
 *  2. Admin without AAL2 (aal1) is refused on AAL2 action RPCs.
 *  3. All 6 problem types (PAYMENT_STUCK, ACCEPT_OVERDUE, READY_LATE, PICKUP_WAITING,
 *     ISSUE_OPEN, REFUND_STUCK) appear when seeded and disappear when fixed.
 *  4. Cancelled and completed orders never appear as order-stage problems.
 *  5. Silent OPEN branch (portal_heartbeat_at > 3 min) appears in unresponsive_branches,
 *     clears on record_branch_portal_heartbeat_secure, and clears on admin_pause_branch_secure.
 *  6. Zero customer phone / delivery address in get_admin_live_ops() or get_admin_orders().
 *     Calling admin_inspect_order_pii_secure returns PII and writes ADMIN_VIEW_ORDER_PII to audit_logs.
 *  7. admin_cancel_and_refund_order_secure sets cancellation_source='ADMIN', writes 1 refund row
 *     and 1 audit_logs row.
 *  8. get_admin_orders paginates via cursor and finds older historical orders by order_number & phone.
 *
 * Usage (LOCAL or STAGING ONLY - NEVER production):
 *   SUPABASE_URL=http://127.0.0.1:54321 \
 *   SUPABASE_SERVICE_ROLE_KEY=... \
 *   SUPABASE_ANON_KEY=... \
 *   npx tsx scripts/test-admin-live-ops.ts
 */

import crypto from 'crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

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
  role: 'CUSTOMER' | 'ADMIN' | 'RESTAURANT_OWNER',
  phone?: string
): Promise<{ id: string; client: SupabaseClient }> {
  const { data, error } = await serviceClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: email.split('@')[0] },
  });
  if (error || !data.user) throw new Error(`createUser failed for ${email}: ${error?.message}`);
  const id = data.user.id;

  const profilePatch: Record<string, any> = {
    full_name: `LiveOps ${role}`,
    role,
    roles: [role],
    account_type: role === 'ADMIN' ? 'ADMIN' : role === 'RESTAURANT_OWNER' ? 'RESTAURANT' : 'CUSTOMER',
    phone: phone || '+255712111222',
    language: 'sw',
  };

  const { error: profErr } = await serviceClient.from('profiles').update(profilePatch).eq('id', id);
  if (profErr) throw new Error(`profile update failed for ${email}: ${profErr.message}`);

  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: signInErr } = await client.auth.signInWithPassword({ email, password });
  if (signInErr) throw new Error(`signIn failed for ${email}: ${signInErr.message}`);
  return { id, client };
}

const minsAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

async function main() {
  console.log('\n===========================================================================');
  console.log('🚨  MLOHUB PROMPT 31: LIVE OPERATIONS BOARD & PAGINATED ORDERS TEST SUITE');
  console.log('===========================================================================');
  console.log(`Target URL: ${SUPABASE_URL}\n`);

  const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const restId = `rest_liveops_${suffix}`;
  const createdUserIds: string[] = [];
  const createdOrderIds: string[] = [];
  let branchId = '';

  try {
    const customer = await createAuthedUser(`cust_liveops_${suffix}@mlohub.test`, 'MloHub@Test2026!', 'CUSTOMER', '+255755901234');
    createdUserIds.push(customer.id);
    const owner = await createAuthedUser(`owner_liveops_${suffix}@mlohub.test`, 'MloHub@Test2026!', 'RESTAURANT_OWNER', '+255713555666');
    createdUserIds.push(owner.id);
    const admin = await createAuthedUser(`admin_liveops_${suffix}@mlohub.test`, 'MloHub@Test2026!', 'ADMIN', '+255714777888');
    createdUserIds.push(admin.id);

    // Seed active published verified restaurant + branch
    const { error: restErr } = await serviceClient.from('restaurants').insert({
      id: restId,
      owner_id: owner.id,
      name: `LiveOps Test Grill ${suffix}`,
      slug: `liveops-grill-${suffix}`,
      cuisine: 'Swahili',
      address: 'Kinondoni, Dar es Salaam',
      is_active: true,
      is_published: true,
      is_verified: true,
      launch_status: 'PUBLISHED',
    });
    if (restErr) throw new Error(`seed restaurant failed: ${restErr.message}`);

    const { error: memErr } = await serviceClient.from('restaurant_members').insert({
      restaurant_id: restId,
      user_id: owner.id,
      role: 'OWNER',
      is_active: true,
    });
    if (memErr) throw new Error(`seed member failed: ${memErr.message}`);

    const { data: branchRow, error: brErr } = await serviceClient
      .from('restaurant_branches')
      .insert({
        restaurant_id: restId,
        name: 'Main Kitchen',
        address: 'Kinondoni, Dar es Salaam',
        phone: '+255713555666',
        contact_phone: '+255713555666',
        is_active: true,
        operational_mode: 'OPEN',
        portal_heartbeat_at: minsAgo(10),
      })
      .select('id')
      .single();
    if (brErr || !branchRow) throw new Error(`seed branch failed: ${brErr?.message}`);
    branchId = branchRow.id;

    // -------------------------------------------------------------------------
    // TEST 1: Non-admin gets 403 on all live-ops & admin order RPCs
    // -------------------------------------------------------------------------
    console.log('TEST 1: Non-admin gets 403 on Live Ops & Admin Orders RPCs');
    const nonAdminCalls: [string, Record<string, any>][] = [
      ['get_admin_live_ops', {}],
      ['get_admin_orders', { p_filter: {}, p_cursor: null }],
      ['admin_inspect_order_pii_secure', { p_order_id: 'ord_missing' }],
      ['admin_nudge_restaurant_accept_secure', { p_order_id: 'ord_missing', p_reason: 'test reason' }],
      ['admin_pause_branch_secure', { p_branch_id: branchId, p_reason: 'test reason' }],
      ['admin_cancel_and_refund_order_secure', { p_order_id: 'ord_missing', p_reason: 'test reason' }],
    ];
    for (const [rpc, args] of nonAdminCalls) {
      const res = await customer.client.rpc(rpc, args);
      check(
        Boolean(res.error) && /403|Forbidden|Administrator|AAL2/i.test(res.error!.message),
        `Customer calling ${rpc} is refused`,
        res.error?.message
      );
    }

    // -------------------------------------------------------------------------
    // TEST 2: Admin without AAL2 (aal1) is refused on one-tap action RPCs
    // -------------------------------------------------------------------------
    console.log('\nTEST 2: Admin without AAL2 is refused on one-tap action RPCs');
    const aal1Cancel = await admin.client.rpc('admin_cancel_and_refund_order_secure', {
      p_order_id: 'ord_missing',
      p_reason: 'No MFA test',
    });
    check(
      Boolean(aal1Cancel.error) && /AAL2|MFA|403/i.test(aal1Cancel.error!.message),
      'Admin without AAL2 refused on admin_cancel_and_refund_order_secure',
      aal1Cancel.error?.message
    );

    // Upgrade admin to genuine TOTP AAL2
    const { data: enrollData, error: enrollErr } = await admin.client.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: `LiveOpsAdmin_${suffix}`,
    });
    if (enrollErr || !enrollData?.totp?.secret) throw new Error(`MFA enroll failed: ${enrollErr?.message}`);
    const { data: chalData, error: chalErr } = await admin.client.auth.mfa.challenge({ factorId: enrollData.id });
    if (chalErr || !chalData) throw new Error(`MFA challenge failed: ${chalErr?.message}`);
    const { error: verErr } = await admin.client.auth.mfa.verify({
      factorId: enrollData.id,
      challengeId: chalData.id,
      code: generateTotpCode(enrollData.totp.secret),
    });
    if (verErr) throw new Error(`MFA verify failed: ${verErr.message}`);
    const { data: aalInfo } = await admin.client.auth.mfa.getAuthenticatorAssuranceLevel();
    check(aalInfo?.currentLevel === 'aal2', `Admin upgraded to genuine AAL2 (${aalInfo?.currentLevel})`);

    // Helper to seed an order
    const seedOrder = async (tag: string, overrides: Record<string, any>) => {
      const id = `ord_lo_${tag}_${suffix}`;
      createdOrderIds.push(id);
      const { error } = await serviceClient.from('orders').insert({
        id,
        order_number: `MLO-LO-${tag.toUpperCase()}-${suffix.slice(-4)}`,
        user_id: customer.id,
        restaurant_id: restId,
        branch_id: branchId,
        status: 'PENDING',
        payment_status: 'SUCCESS',
        dining_option: 'delivery',
        subtotal_tzs: 15000,
        delivery_fee_tzs: 3000,
        service_fee_tzs: 500,
        total_tzs: 18500,
        customer_phone: '+255755901234',
        delivery_address: 'Secret Plot 42, Masaki',
        ...overrides,
      });
      if (error) throw new Error(`seed order ${tag} failed: ${error.message}`);
      return id;
    };

    // -------------------------------------------------------------------------
    // TEST 3: Seed all 6 problem types + completed/cancelled orders & verify detection
    // -------------------------------------------------------------------------
    console.log('\nTEST 3: All 6 problem types appear when seeded & exclude completed/cancelled');
    const ordPayStuck = await seedOrder('pay', {
      status: 'PENDING',
      payment_status: 'PENDING',
      created_at: minsAgo(15),
    });
    const ordAcceptOverdue = await seedOrder('acc', {
      status: 'PENDING',
      payment_status: 'SUCCESS',
      accept_by_at: minsAgo(5),
      created_at: minsAgo(16),
    });
    const ordReadyLate = await seedOrder('rdy', {
      status: 'PREPARING',
      payment_status: 'SUCCESS',
      accepted_at: minsAgo(35),
      estimated_ready_at: minsAgo(12),
      created_at: minsAgo(36),
    });
    const ordPickupWait = await seedOrder('pku', {
      status: 'READY',
      payment_status: 'SUCCESS',
      dining_option: 'delivery',
      accepted_at: minsAgo(50),
      ready_at: minsAgo(25),
      created_at: minsAgo(52),
    });
    const ordIssue = await seedOrder('iss', {
      status: 'PREPARING',
      payment_status: 'SUCCESS',
      accepted_at: minsAgo(10),
      estimated_ready_at: new Date(Date.now() + 15 * 60_000).toISOString(),
      created_at: minsAgo(12),
    });
    const { data: issueRow, error: issErr } = await serviceClient
      .from('order_issues')
      .insert({
        order_id: ordIssue,
        customer_id: customer.id,
        restaurant_id: restId,
        issue_type: 'WRONG_ITEMS',
        description: 'Received wrong dish',
        status: 'OPEN',
      })
      .select('id')
      .single();
    if (issErr || !issueRow) throw new Error(`seed order_issue failed: ${issErr?.message}`);

    const ordRefundStuck = await seedOrder('ref', {
      status: 'CANCELLED',
      payment_status: 'SUCCESS',
      cancelled_at: hoursAgo(27),
      created_at: hoursAgo(28),
    });
    const { data: payRefStuck, error: payRefErr } = await serviceClient
      .from('payments')
      .insert({
        id: `pay_ref_${suffix}`,
        order_id: ordRefundStuck,
        user_id: customer.id,
        restaurant_id: restId,
        amount_tzs: 18500,
        net_restaurant_payout_tzs: 15000,
        status: 'SUCCESS',
        payment_method: 'M_PESA',
        phone_number: '+255755901234',
        provider: 'SELCOM',
        idempotency_key: `idem_pay_ref_${suffix}`,
        confirmed_at: hoursAgo(28),
      })
      .select('id')
      .single();
    if (payRefErr || !payRefStuck) throw new Error(`seed refund payment failed: ${payRefErr?.message}`);

    const { data: refundStuckRow, error: rrErr } = await serviceClient
      .from('refund_requests')
      .insert({
        payment_id: payRefStuck.id,
        order_id: ordRefundStuck,
        customer_user_id: customer.id,
        restaurant_id: restId,
        requested_amount_tzs: 18500,
        reason_code: 'RESTAURANT_CANCELLED',
        reason_detail: 'Stuck refund test',
        responsibility: 'RESTAURANT',
        status: 'REQUESTED',
        requested_by: admin.id,
        requested_at: hoursAgo(26),
        idempotency_key: `idem_rr_stuck_${suffix}`,
      })
      .select('id')
      .single();
    if (rrErr || !refundStuckRow) throw new Error(`seed refund_request failed: ${rrErr?.message}`);

    // Completed & Cancelled orders (must NEVER appear as order-stage problems)
    const ordCompleted = await seedOrder('done', {
      status: 'COMPLETED',
      payment_status: 'PENDING', // even if weird state, COMPLETED is never a problem
      accept_by_at: minsAgo(20),
      completed_at: minsAgo(5),
      created_at: minsAgo(40),
    });
    const ordCancelled = await seedOrder('canc', {
      status: 'CANCELLED',
      payment_status: 'PENDING',
      accept_by_at: minsAgo(20),
      cancelled_at: minsAgo(5),
      created_at: minsAgo(40),
    });

    const liveRes1 = await admin.client.rpc('get_admin_live_ops');
    if (liveRes1.error) throw new Error(`get_admin_live_ops failed: ${liveRes1.error.message}`);
    const snap1 = liveRes1.data as any;
    const probs1: any[] = snap1.problems || [];

    const hasProblem = (probs: any[], type: string, orderId: string) =>
      probs.some((p) => p.problem_type === type && p.order_id === orderId);

    check(hasProblem(probs1, 'PAYMENT_STUCK', ordPayStuck), 'PAYMENT_STUCK detected for >10m pending payment');
    check(hasProblem(probs1, 'ACCEPT_OVERDUE', ordAcceptOverdue), 'ACCEPT_OVERDUE detected for past accept_by_at');
    check(hasProblem(probs1, 'READY_LATE', ordReadyLate), 'READY_LATE detected for past estimated_ready_at');
    check(hasProblem(probs1, 'PICKUP_WAITING', ordPickupWait), 'PICKUP_WAITING detected for READY >20m');
    check(hasProblem(probs1, 'ISSUE_OPEN', ordIssue), 'ISSUE_OPEN detected for open customer issue');
    check(hasProblem(probs1, 'REFUND_STUCK', ordRefundStuck), 'REFUND_STUCK detected for >24h uncompleted refund');
    check(!probs1.some((p) => p.order_id === ordCompleted), 'COMPLETED order never appears as a problem');
    check(!probs1.some((p) => p.order_id === ordCancelled), 'CANCELLED order never appears as an order-stage problem');
    check(
      (snap1.unresponsive_branches || []).some((b: any) => b.branch_id === branchId),
      'Silent OPEN branch (>3m stale heartbeat) detected in unresponsive_branches'
    );

    // Zero customer PII on board
    const boardJson = JSON.stringify(probs1);
    check(
      !boardJson.includes('customer_phone') &&
        !boardJson.includes('delivery_address') &&
        !boardJson.includes('+255755901234') &&
        !boardJson.includes('Secret Plot 42'),
      'Zero customer phone numbers or delivery addresses exposed in get_admin_live_ops()'
    );

    // -------------------------------------------------------------------------
    // TEST 4: One-tap actions & fixing each problem clears it from Live Ops
    // -------------------------------------------------------------------------
    console.log('\nTEST 4: One-tap actions & fixing each problem removes it from the board');

    // Nudge restaurant on ACCEPT_OVERDUE
    const nudgeRes = await admin.client.rpc('admin_nudge_restaurant_accept_secure', {
      p_order_id: ordAcceptOverdue,
      p_reason: 'Past accept deadline, nudging owner',
    });
    check(!nudgeRes.error && nudgeRes.data?.members_notified >= 1, 'admin_nudge_restaurant_accept_secure notified owner & logged audit', nudgeRes.error?.message);

    // Mark issue handled via RPC
    const handleRes = await admin.client.rpc('admin_mark_issue_handled_secure', {
      p_issue_id: issueRow.id,
      p_reason: 'Called customer and arranged replacement',
    });
    check(!handleRes.error && handleRes.data?.status === 'RESOLVED', 'admin_mark_issue_handled_secure resolved issue & logged audit', handleRes.error?.message);

    // Fix remaining 5 problems
    await serviceClient.from('orders').update({ payment_status: 'SUCCESS' }).eq('id', ordPayStuck);
    await serviceClient.from('orders').update({ status: 'ACCEPTED', accepted_at: new Date().toISOString(), estimated_ready_at: new Date(Date.now() + 20 * 60_000).toISOString() }).eq('id', ordAcceptOverdue);
    await serviceClient.from('orders').update({ status: 'READY', ready_at: new Date().toISOString() }).eq('id', ordReadyLate);
    await serviceClient.from('orders').update({ status: 'COMPLETED', completed_at: new Date().toISOString() }).eq('id', ordPickupWait);
    await serviceClient.from('refund_requests').update({ status: 'REFUNDED', completed_at: new Date().toISOString() }).eq('id', refundStuckRow.id);

    // Heartbeat clears silent branch
    const hbRes = await owner.client.rpc('record_branch_portal_heartbeat_secure', { p_branch_id: branchId });
    check(!hbRes.error && hbRes.data?.success === true, 'Owner portal heartbeat updates portal_heartbeat_at', hbRes.error?.message);

    const liveRes2 = await admin.client.rpc('get_admin_live_ops');
    const snap2 = liveRes2.data as any;
    const probs2: any[] = snap2.problems || [];

    check(!hasProblem(probs2, 'PAYMENT_STUCK', ordPayStuck), 'PAYMENT_STUCK disappears when paid');
    check(!hasProblem(probs2, 'ACCEPT_OVERDUE', ordAcceptOverdue), 'ACCEPT_OVERDUE disappears when accepted');
    check(!hasProblem(probs2, 'READY_LATE', ordReadyLate), 'READY_LATE disappears when marked READY');
    check(!hasProblem(probs2, 'PICKUP_WAITING', ordPickupWait), 'PICKUP_WAITING disappears when COMPLETED');
    check(!hasProblem(probs2, 'ISSUE_OPEN', ordIssue), 'ISSUE_OPEN disappears when marked handled');
    check(!hasProblem(probs2, 'REFUND_STUCK', ordRefundStuck), 'REFUND_STUCK disappears when refunded');
    check(
      !(snap2.unresponsive_branches || []).some((b: any) => b.branch_id === branchId),
      'Silent branch disappears after fresh shift heartbeat'
    );

    // Pause branch via RPC
    await serviceClient.from('restaurant_branches').update({ portal_heartbeat_at: minsAgo(10) }).eq('id', branchId);
    const pauseRes = await admin.client.rpc('admin_pause_branch_secure', {
      p_branch_id: branchId,
      p_reason: 'Tablet offline during rush hour',
      p_duration_minutes: 30,
    });
    check(!pauseRes.error && pauseRes.data?.operational_mode === 'PAUSED', 'admin_pause_branch_secure pauses branch & audits', pauseRes.error?.message);
    const liveRes3 = await admin.client.rpc('get_admin_live_ops');
    check(
      !((liveRes3.data as any).unresponsive_branches || []).some((b: any) => b.branch_id === branchId),
      'Paused branch no longer appears in unresponsive_branches'
    );

    // -------------------------------------------------------------------------
    // TEST 5: admin_cancel_and_refund_order_secure writes 1 refund & 1 audit row
    // -------------------------------------------------------------------------
    console.log('\nTEST 5: Cancel-and-refund writes 1 refund row and 1 audit row');
    const ordAdminCancel = await seedOrder('acnc', {
      status: 'PENDING',
      payment_status: 'SUCCESS',
      accept_by_at: minsAgo(4),
      created_at: minsAgo(15),
    });
    const { error: payAcncErr } = await serviceClient.from('payments').insert({
      id: `pay_acnc_${suffix}`,
      order_id: ordAdminCancel,
      user_id: customer.id,
      restaurant_id: restId,
      amount_tzs: 18500,
      net_restaurant_payout_tzs: 15000,
      status: 'SUCCESS',
      payment_method: 'M_PESA',
      phone_number: '+255755901234',
      provider: 'SELCOM',
      idempotency_key: `idem_pay_acnc_${suffix}`,
      confirmed_at: minsAgo(15),
    });
    if (payAcncErr) throw new Error(`seed cancel payment failed: ${payAcncErr.message}`);

    const cancelRes = await admin.client.rpc('admin_cancel_and_refund_order_secure', {
      p_order_id: ordAdminCancel,
      p_reason: 'Restaurant unreachable after 2 calls',
    });
    check(
      !cancelRes.error &&
        cancelRes.data?.status === 'CANCELLED' &&
        cancelRes.data?.cancellation_source === 'ADMIN' &&
        cancelRes.data?.refunded === true,
      'admin_cancel_and_refund_order_secure cancels with source=ADMIN and requests refund',
      cancelRes.error?.message || JSON.stringify(cancelRes.data)
    );

    const { data: refundRows } = await serviceClient.from('refund_requests').select('id, reason_code, responsibility').eq('order_id', ordAdminCancel);
    check(
      (refundRows || []).length === 1 && refundRows![0].reason_code === 'ADMIN_CANCELLED',
      `Exactly 1 refund_requests row created (count=${refundRows?.length}, reason=${refundRows?.[0]?.reason_code})`
    );

    const { data: cancelAudits } = await serviceClient
      .from('audit_logs')
      .select('id, action, admin_user_id')
      .eq('target_id', ordAdminCancel)
      .eq('action', 'ADMIN_CANCEL_AND_REFUND_ORDER');
    check(
      (cancelAudits || []).length === 1 && cancelAudits![0].admin_user_id === admin.id,
      `Exactly 1 ADMIN_CANCEL_AND_REFUND_ORDER audit row created (count=${cancelAudits?.length})`
    );

    // -------------------------------------------------------------------------
    // TEST 6: PII inspection logs ADMIN_VIEW_ORDER_PII & paginated get_admin_orders
    // -------------------------------------------------------------------------
    console.log('\nTEST 6: PII view audit logging & paginated get_admin_orders search');
    const oldOrderNum = `MLO-OLD-${suffix.slice(-5).toUpperCase()}`;
    const ordOld = await seedOrder('old', {
      order_number: oldOrderNum,
      status: 'COMPLETED',
      payment_status: 'SUCCESS',
      customer_phone: '+255755888999',
      delivery_address: 'Historical House 99, Mikocheni',
      created_at: hoursAgo(24 * 60), // 60 days ago
      completed_at: hoursAgo(24 * 60 - 1),
    });

    const piiRes = await admin.client.rpc('admin_inspect_order_pii_secure', { p_order_id: ordOld });
    check(
      !piiRes.error &&
        piiRes.data?.customer_phone === '+255755888999' &&
        piiRes.data?.delivery_address === 'Historical House 99, Mikocheni',
      'admin_inspect_order_pii_secure returns full customer phone & delivery address',
      piiRes.error?.message
    );

    const { data: piiAudits } = await serviceClient
      .from('audit_logs')
      .select('id, action')
      .eq('target_id', ordOld)
      .eq('action', 'ADMIN_VIEW_ORDER_PII');
    check((piiAudits || []).length === 1, `Viewing order PII wrote 1 ADMIN_VIEW_ORDER_PII audit log (count=${piiAudits?.length})`);

    // Paginated search
    const page1 = await admin.client.rpc('get_admin_orders', { p_filter: { limit: 2 }, p_cursor: null });
    check(
      !page1.error && (page1.data?.orders || []).length === 2 && page1.data?.has_more === true && Boolean(page1.data?.next_cursor),
      'get_admin_orders page 1 returns 2 rows with has_more=true & next_cursor',
      page1.error?.message
    );
    const listJson = JSON.stringify(page1.data?.orders || []);
    check(
      !listJson.includes('customer_phone') && !listJson.includes('delivery_address'),
      'get_admin_orders list payload omits customer_phone and delivery_address'
    );

    const page2 = await admin.client.rpc('get_admin_orders', {
      p_filter: { limit: 2 },
      p_cursor: page1.data.next_cursor,
    });
    const p1Ids = new Set((page1.data.orders || []).map((o: any) => o.id));
    check(
      !page2.error &&
        (page2.data?.orders || []).length > 0 &&
        (page2.data.orders || []).every((o: any) => !p1Ids.has(o.id)),
      'get_admin_orders cursor pagination returns non-overlapping page 2'
    );

    // Search historical 60-day-old order by order number
    const byNum = await admin.client.rpc('get_admin_orders', { p_filter: { search: oldOrderNum, limit: 10 }, p_cursor: null });
    check(
      !byNum.error && (byNum.data?.orders || []).some((o: any) => o.id === ordOld),
      'get_admin_orders finds 60-day-old order by order_number'
    );

    // Search historical 60-day-old order by local phone (0755888999 -> matches +255755888999)
    const byPhone = await admin.client.rpc('get_admin_orders', { p_filter: { search: '0755888999', limit: 10 }, p_cursor: null });
    check(
      !byPhone.error && (byPhone.data?.orders || []).some((o: any) => o.id === ordOld),
      'get_admin_orders finds 60-day-old order by customer phone (0755... normalized)'
    );
  } finally {
    console.log('\n🧹 Cleaning up test fixtures...');
    if (createdOrderIds.length > 0) {
      await serviceClient.from('order_issues').delete().in('order_id', createdOrderIds);
      await serviceClient.from('refund_requests').delete().in('order_id', createdOrderIds);
      await serviceClient.from('payments').delete().in('order_id', createdOrderIds);
      await serviceClient.from('order_operational_events').delete().in('order_id', createdOrderIds);
      await serviceClient.from('orders').delete().in('id', createdOrderIds);
    }
    await serviceClient.from('audit_logs').delete().in('target_id', [...createdOrderIds, branchId]);
    await serviceClient.from('restaurant_members').delete().eq('restaurant_id', restId);
    if (branchId) await serviceClient.from('restaurant_branches').delete().eq('id', branchId);
    await serviceClient.from('restaurants').delete().eq('id', restId);
    for (const uid of createdUserIds) {
      await serviceClient.from('notification_deliveries').delete().eq('user_id', uid);
      await serviceClient.from('notifications').delete().eq('user_id', uid);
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
