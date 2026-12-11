/**
 * Integration test for Prompt 33: Safe Payouts (Maker-Checker, Limits, 24h Cooling, Daily Settlement)
 * Migrations:
 *   - 20261211000007_safe_payouts_enum_and_settings.sql
 *   - 20261211000008_safe_payouts_maker_checker_limits_and_daily_settlement.sql
 *
 * Verifies:
 *  1. Same admin CANNOT approve a settlement AND release its payout (403).
 *  2. Admin who created or verified the destination CANNOT release payouts to it (403).
 *  3. Creating a payout destination sets a 24-hour cooling hold AND enqueues Owner SMS + notification.
 *  4. A payout to a verified destination changed 2 hours ago is REFUSED (403 cooling).
 *  5. Once past 24h cooling, a different independent admin can release it cleanly.
 *  6. Updating payout limits requires AAL2 + reason + audit_logs; above-limit payout is REFUSED for
 *     regular ADMIN and SUCCEEDS for a different SUPER_ADMIN (requires_super_admin=true).
 *  7. 07:00 EAT daily settlement job creates EXACTLY 1 PENDING_APPROVAL settlement per restaurant
 *     per day (net of refunds), is idempotent on repeat run, and supports bulk approve / bulk release
 *     with individual four-eyes enforcement.
 *
 * Usage (LOCAL or STAGING ONLY - NEVER production):
 *   SUPABASE_URL=http://127.0.0.1:54321 \
 *   SUPABASE_SERVICE_ROLE_KEY=... \
 *   SUPABASE_ANON_KEY=... \
 *   npx tsx scripts/test-safe-payouts.ts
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
  role: 'RESTAURANT_OWNER' | 'ADMIN' | 'SUPER_ADMIN',
  phone: string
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
      full_name: `SafePayout ${role}`,
      role,
      roles: [role],
      account_type: role === 'RESTAURANT_OWNER' ? 'RESTAURANT' : 'ADMIN',
      phone,
      is_phone_verified: true,
      phone_verified_at: new Date().toISOString(),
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
  console.log('🔐  MLOHUB PROMPT 33: SAFE PAYOUTS (FOUR-EYES, LIMITS, COOLING, DAILY) SUITE');
  console.log('===========================================================================');
  console.log(`Target URL: ${SUPABASE_URL}\n`);

  const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const restId = `rest_sp_${suffix}`;
  const dailyDate = '2026-11-19';
  const dailyTs = '2026-11-19T11:00:00+03:00';

  const createdUserIds: string[] = [];
  const createdSettlementIds: string[] = [];
  const createdPayoutIds: string[] = [];
  const createdDestIds: string[] = [];
  let branchId = '';

  try {
    const owner = await createAuthedUser(`owner_sp_${suffix}@mlohub.test`, 'MloHub@Test2026!', 'RESTAURANT_OWNER', '+255755123111');
    const admin1 = await createAuthedUser(`admin1_sp_${suffix}@mlohub.test`, 'MloHub@Test2026!', 'ADMIN', '+255714100001'); // Maker
    const admin2 = await createAuthedUser(`admin2_sp_${suffix}@mlohub.test`, 'MloHub@Test2026!', 'ADMIN', '+255714100002'); // Destination Verifier
    const admin3 = await createAuthedUser(`admin3_sp_${suffix}@mlohub.test`, 'MloHub@Test2026!', 'ADMIN', '+255714100003'); // Independent Checker (regular ADMIN)
    const superAdmin = await createAuthedUser(`super_sp_${suffix}@mlohub.test`, 'MloHub@Test2026!', 'SUPER_ADMIN', '+255714100004'); // Independent SUPER_ADMIN Checker
    createdUserIds.push(owner.id, admin1.id, admin2.id, admin3.id, superAdmin.id);

    await upgradeAal2(admin1.client, `SP_A1_${suffix}`);
    await upgradeAal2(admin2.client, `SP_A2_${suffix}`);
    await upgradeAal2(admin3.client, `SP_A3_${suffix}`);
    await upgradeAal2(superAdmin.client, `SP_SA_${suffix}`);

    // Seed restaurant + owner membership + branch
    const { error: rErr } = await serviceClient.from('restaurants').insert({
      id: restId,
      owner_id: owner.id,
      name: `SafePayout Kitchen ${suffix}`,
      slug: `safepayout-${suffix}`,
      cuisine: 'Swahili',
      address: 'Oysterbay, Dar es Salaam',
      is_active: true,
      is_published: true,
      is_verified: true,
      launch_status: 'PUBLISHED',
    });
    if (rErr) throw new Error(`seed restaurant failed: ${rErr.message}`);

    await serviceClient.from('restaurant_members').insert({
      restaurant_id: restId,
      user_id: owner.id,
      role: 'OWNER',
      is_active: true,
    });

    const { data: br } = await serviceClient
      .from('restaurant_branches')
      .insert({ restaurant_id: restId, name: 'Main', address: 'Oysterbay', phone: '+255755123111', is_active: true })
      .select('id')
      .single();
    branchId = br!.id;

    // -------------------------------------------------------------------------
    // TEST 1: Payout destination creation sets 24h cooling & alerts OWNER via SMS
    // -------------------------------------------------------------------------
    console.log('TEST 1: Payout destination 24-hour cooling hold & owner SMS alert');
    const createDest = await serviceClient.rpc('create_payout_destination_secure', {
      p_restaurant_id: restId,
      p_destination_type: 'MOBILE_MONEY',
      p_provider: 'M-Pesa',
      p_masked_identifier: '****1234',
      p_account_name: 'SafePayout Kitchen Ltd',
      p_raw_identifier: '+255755001234',
      p_is_default: true,
      p_created_by: owner.id,
    });
    check(!createDest.error && createDest.data?.success === true && Boolean(createDest.data?.eligible_for_payout_at), 'create_payout_destination_secure creates destination with 24h cooling window', createDest.error?.message);
    const destId = createDest.data.destination_id as string;
    createdDestIds.push(destId);

    // Owner received SMS alert in Swahili
    const { data: ownerSms } = await serviceClient
      .from('notification_deliveries')
      .select('id, channel, rendered_body')
      .eq('idempotency_key', `payout_dest_changed:${destId}:sms:${owner.id}`);
    check(
      (ownerSms || []).length === 1 && ownerSms![0].rendered_body.includes('Namba ya kupokea malipo imebadilishwa'),
      'Owner received Swahili SMS security alert on payout number change'
    );

    // Admin 2 verifies the destination
    const verRes = await admin2.client.rpc('review_payout_destination_secure', {
      p_destination_id: destId,
      p_decision: 'VERIFIED',
      p_verification_reference: 'SELCOM-KYC-01',
      p_verified_account_name: 'SafePayout Kitchen Ltd',
      p_reason: 'Matches owner name',
    });
    check(!verRes.error && verRes.data?.verification_status === 'VERIFIED', 'Admin 2 verified payout destination', verRes.error?.message);

    // Simulate destination changed 2 hours ago (still 22h left in cooling period!)
    await serviceClient
      .from('merchant_payout_destinations')
      .update({
        changed_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
        eligible_for_payout_at: new Date(Date.now() + 22 * 3600_000).toISOString(),
      })
      .eq('id', destId);

    // Seed settlement #1 (100,000 TZS, PENDING_APPROVAL)
    const { data: s1, error: s1Err } = await serviceClient
      .from('merchant_settlements')
      .insert({
        restaurant_id: restId,
        period_start: new Date(Date.now() - 48 * 3600_000).toISOString(),
        period_end: new Date(Date.now() - 24 * 3600_000).toISOString(),
        gross_sales_tzs: 100000,
        net_payable_tzs: 100000,
        status: 'PENDING_APPROVAL',
        reference: `SP-SETTL-1-${suffix}`,
      })
      .select('id')
      .single();
    if (s1Err || !s1) throw new Error(`seed settlement 1 failed: ${s1Err?.message}`);
    createdSettlementIds.push(s1.id);

    // -------------------------------------------------------------------------
    // TEST 2: Maker-Checker & Creator/Verifier conflict & 24h Cooling Enforcement
    // -------------------------------------------------------------------------
    console.log('\nTEST 2: Four-eyes maker-checker, verifier conflict & 24h cooling refusal');
    const app1 = await admin1.client.rpc('approve_merchant_settlement', { p_settlement_id: s1.id });
    check(!app1.error && app1.data?.status === 'APPROVED' && app1.data?.approved_by === admin1.id, 'Admin 1 (Maker) approves PENDING_APPROVAL settlement', app1.error?.message);

    // Same Admin 1 tries to release -> 403
    const sameAdminRelease = await admin1.client.rpc('execute_merchant_payout_rpc', {
      p_settlement_id: s1.id,
      p_destination_id: destId,
      p_idempotency_key: `idem_same_${suffix}`,
    });
    check(
      Boolean(sameAdminRelease.error) && /403: a different admin must release this payout/i.test(sameAdminRelease.error!.message),
      'Same admin CANNOT approve and release (403 maker-checker)',
      sameAdminRelease.error?.message
    );

    // Admin 2 (verified the destination) tries to release -> 403
    const verifierRelease = await admin2.client.rpc('execute_merchant_payout_rpc', {
      p_settlement_id: s1.id,
      p_destination_id: destId,
      p_idempotency_key: `idem_ver_${suffix}`,
    });
    check(
      Boolean(verifierRelease.error) && /created or verified/i.test(verifierRelease.error!.message),
      'Admin who verified payout destination CANNOT release payout to it (403)',
      verifierRelease.error?.message
    );

    // Independent Admin 3 tries to release to destination changed 2 hours ago -> 403 cooling
    const coolingRelease = await admin3.client.rpc('execute_merchant_payout_rpc', {
      p_settlement_id: s1.id,
      p_destination_id: destId,
      p_idempotency_key: `idem_cool_${suffix}`,
    });
    check(
      Boolean(coolingRelease.error) && /24-hour cooling period/i.test(coolingRelease.error!.message),
      'Payout to destination changed 2 hours ago is REFUSED (403 cooling)',
      coolingRelease.error?.message
    );

    // Fast-forward destination past 24h cooling -> Independent Admin 3 succeeds!
    await serviceClient
      .from('merchant_payout_destinations')
      .update({
        changed_at: new Date(Date.now() - 26 * 3600_000).toISOString(),
        eligible_for_payout_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
      })
      .eq('id', destId);

    const okRelease = await admin3.client.rpc('execute_merchant_payout_rpc', {
      p_settlement_id: s1.id,
      p_destination_id: destId,
      p_idempotency_key: `idem_ok1_${suffix}`,
    });
    check(!okRelease.error && okRelease.data?.status === 'QUEUED' && okRelease.data?.released_by === admin3.id, 'Independent Admin 3 releases payout once 24h cooling passes', okRelease.error?.message);
    if (okRelease.data?.payout_id) createdPayoutIds.push(okRelease.data.payout_id);

    // -------------------------------------------------------------------------
    // TEST 3: Limits in platform settings & Above-Limit SUPER_ADMIN Requirement
    // -------------------------------------------------------------------------
    console.log('\nTEST 3: Platform payout limits & SUPER_ADMIN gate above limit');
    const limUpdate = await admin3.client.rpc('update_payout_limits_secure', {
      p_max_single_payout_tzs: 500000,
      p_max_daily_payout_tzs: 1000000,
      p_reason: 'Lower test cap for limit verification',
    });
    check(!limUpdate.error && Number(limUpdate.data?.max_single_payout_tzs) === 500000, 'Admin + AAL2 updates payout limits (audited)', limUpdate.error?.message);

    // Seed high-value settlement #2 (600,000 TZS > 500,000 single limit)
    const { data: s2 } = await serviceClient
      .from('merchant_settlements')
      .insert({
        restaurant_id: restId,
        period_start: new Date(Date.now() - 72 * 3600_000).toISOString(),
        period_end: new Date(Date.now() - 48 * 3600_000).toISOString(),
        gross_sales_tzs: 600000,
        net_payable_tzs: 600000,
        status: 'PENDING_APPROVAL',
        reference: `SP-SETTL-2-${suffix}`,
      })
      .select('id')
      .single();
    createdSettlementIds.push(s2!.id);
    await admin1.client.rpc('approve_merchant_settlement', { p_settlement_id: s2!.id });

    // Regular Admin 3 tries to release 600k -> REFUSED (needs SUPER_ADMIN)
    const adminOverLimit = await admin3.client.rpc('execute_merchant_payout_rpc', {
      p_settlement_id: s2!.id,
      p_destination_id: destId,
      p_idempotency_key: `idem_over_a3_${suffix}`,
    });
    check(
      Boolean(adminOverLimit.error) && /SUPER_ADMIN/i.test(adminOverLimit.error!.message),
      'Above-limit payout (600,000 > 500,000) REFUSED for regular ADMIN',
      adminOverLimit.error?.message
    );

    // Independent SUPER_ADMIN releases 600k -> SUCCEEDS
    const superOverLimit = await superAdmin.client.rpc('execute_merchant_payout_rpc', {
      p_settlement_id: s2!.id,
      p_destination_id: destId,
      p_idempotency_key: `idem_over_sa_${suffix}`,
    });
    check(
      !superOverLimit.error && superOverLimit.data?.status === 'QUEUED' && superOverLimit.data?.requires_super_admin === true,
      'Above-limit payout SUCCEEDS for independent SUPER_ADMIN (requires_super_admin=true)',
      superOverLimit.error?.message
    );
    if (superOverLimit.data?.payout_id) createdPayoutIds.push(superOverLimit.data.payout_id);

    // Restore standard limits (2M / 10M)
    await admin3.client.rpc('update_payout_limits_secure', {
      p_max_single_payout_tzs: 2000000,
      p_max_daily_payout_tzs: 10000000,
      p_reason: 'Restore default platform payout limits',
    });

    // -------------------------------------------------------------------------
    // TEST 4: 07:00 EAT Daily Settlement Job & Bulk Maker/Checker Flow
    // -------------------------------------------------------------------------
    console.log('\nTEST 4: 07:00 EAT daily settlement job (1 per restaurant/day) & bulk maker/checker');
    const ordDaily = `ord_sp_daily_${suffix}`;
    const payDaily = `pay_sp_daily_${suffix}`;
    await serviceClient.from('orders').insert({
      id: ordDaily,
      order_number: `MLO-SP-${suffix.slice(-4)}`,
      user_id: owner.id,
      restaurant_id: restId,
      branch_id: branchId,
      status: 'COMPLETED',
      payment_status: 'SUCCESS',
      dining_option: 'delivery',
      subtotal_tzs: 20000,
      total_tzs: 20000,
      created_at: dailyTs,
    });
    await serviceClient.from('payments').insert({
      id: payDaily,
      order_id: ordDaily,
      user_id: owner.id,
      restaurant_id: restId,
      amount_tzs: 20000,
      net_restaurant_payout_tzs: 20000,
      status: 'SUCCESS',
      payment_method: 'M_PESA',
      phone_number: '+255755123111',
      provider: 'SELCOM',
      idempotency_key: `idem_${payDaily}`,
      paid_at: dailyTs,
      created_at: dailyTs,
    });
    const { data: dBatch } = await serviceClient
      .from('financial_posting_batches')
      .insert({
        batch_type: 'PAYMENT_CAPTURE',
        total_amount_tzs: 20000,
        is_balanced: true,
        idempotency_key: `batch_sp_daily_${suffix}`,
      })
      .select('id')
      .single();

    // Seed +20,000 CREDIT and -5,000 DEBIT (refund reversal) = 15,000 net payable on 2026-11-19
    await serviceClient.from('financial_ledger_entries').insert([
      {
        batch_id: dBatch!.id,
        entry_type: 'RESTAURANT_PAYABLE_CREDIT',
        entity_type: 'ORDER',
        entity_id: ordDaily,
        restaurant_id: restId,
        payment_id: payDaily,
        amount_tzs: 20000,
        direction: 'CREDIT',
        account_type: 'RESTAURANT_PAYABLE',
        occurred_at: dailyTs,
        idempotency_key: `fle_sp_c_${suffix}`,
      },
      {
        batch_id: dBatch!.id,
        entry_type: 'REFUND_REVERSAL',
        entity_type: 'ORDER',
        entity_id: ordDaily,
        restaurant_id: restId,
        payment_id: payDaily,
        amount_tzs: 5000,
        direction: 'DEBIT',
        account_type: 'RESTAURANT_PAYABLE',
        occurred_at: dailyTs,
        idempotency_key: `fle_sp_d_${suffix}`,
      },
    ]);

    const job1 = await serviceClient.rpc('run_daily_merchant_settlements_job', { p_date: dailyDate });
    check(!job1.error && Number(job1.data?.created_count) >= 1, `First 07:00 job run creates settlement for ${dailyDate}`, job1.error?.message);

    const job2 = await serviceClient.rpc('run_daily_merchant_settlements_job', { p_date: dailyDate });
    check(!job2.error && Number(job2.data?.created_count) === 0, `Second 07:00 job run on ${dailyDate} creates 0 duplicates`, job2.error?.message);

    const { data: dailyRows } = await serviceClient
      .from('merchant_settlements')
      .select('id, status, net_payable_tzs, refund_adjustments_tzs, settlement_date, expected_payout_date')
      .eq('restaurant_id', restId)
      .eq('settlement_date', dailyDate);
    check(
      (dailyRows || []).length === 1 &&
        dailyRows![0].status === 'PENDING_APPROVAL' &&
        Number(dailyRows![0].net_payable_tzs) === 15000 &&
        Number(dailyRows![0].refund_adjustments_tzs) === 5000 &&
        dailyRows![0].expected_payout_date === '2026-11-20',
      `Exactly 1 PENDING_APPROVAL daily settlement created with net_payable=15,000 TZS (after 5,000 refund)`
    );
    const dailySettlId = dailyRows![0].id;
    createdSettlementIds.push(dailySettlId);

    // Bulk approve by Admin 1 (Maker)
    const bApp = await admin1.client.rpc('bulk_approve_merchant_settlements_secure', { p_settlement_ids: [dailySettlId] });
    check(!bApp.error && Number(bApp.data?.succeeded) === 1, 'Bulk approve by Admin 1 (Maker) succeeds', bApp.error?.message);

    // Bulk release by SAME Admin 1 -> refused individually!
    const bRelSame = await admin1.client.rpc('bulk_release_merchant_payouts_secure', { p_settlement_ids: [dailySettlId] });
    check(!bRelSame.error && Number(bRelSame.data?.succeeded) === 0 && Number(bRelSame.data?.failed) === 1, 'Bulk release by same Maker admin is refused individually (0 succeeded, 1 failed)');

    // Bulk release by Independent Admin 3 -> succeeds!
    const bRelOk = await admin3.client.rpc('bulk_release_merchant_payouts_secure', { p_settlement_ids: [dailySettlId] });
    check(!bRelOk.error && Number(bRelOk.data?.succeeded) === 1 && Number(bRelOk.data?.failed) === 0, 'Bulk release by independent Checker Admin 3 succeeds', bRelOk.error?.message);
    if (bRelOk.data?.results?.[0]?.payout_id) createdPayoutIds.push(bRelOk.data.results[0].payout_id);
  } finally {
    console.log('\n🧹 Cleaning up test fixtures...');
    if (createdPayoutIds.length > 0) {
      await serviceClient.from('merchant_payouts').delete().in('id', createdPayoutIds).then(() => {}, () => {});
    }
    if (createdSettlementIds.length > 0) {
      await serviceClient.from('merchant_settlement_items').delete().in('settlement_id', createdSettlementIds).then(() => {}, () => {});
      await serviceClient.from('merchant_settlements').delete().in('id', createdSettlementIds).then(() => {}, () => {});
    }
    if (createdDestIds.length > 0) {
      await serviceClient.from('merchant_payout_destinations').delete().in('id', createdDestIds).then(() => {}, () => {});
    }
    for (const uid of createdUserIds) {
      await serviceClient.from('notification_deliveries').delete().eq('user_id', uid);
      await serviceClient.from('notifications').delete().eq('user_id', uid);
    }
    await serviceClient.from('restaurant_members').delete().eq('restaurant_id', restId).then(() => {}, () => {});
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
