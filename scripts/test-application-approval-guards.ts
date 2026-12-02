/**
 * Integration test for 20261202000008_restore_application_approval_guards.sql
 *
 * Verifies:
 *  1. Customer calling approve_restaurant_application on their own application gets 403.
 *  2. Customer calling all other restored admin RPCs (request_restaurant_application_changes,
 *     archive_restaurant_secure, unarchive_restaurant_secure, suspend_restaurant_secure,
 *     reactivate_restaurant_secure) gets 403.
 *  3. Admin WITHOUT AAL2 (aal1 password session) gets refused on approve_restaurant_application
 *     and all other AAL2-guarded admin RPCs.
 *  4. Admin WITH genuine TOTP AAL2 session gets refused when only 2 of 3 required documents
 *     (BUSINESS_LICENSE, TIN_DOCUMENT, FOOD_OPERATION_DOCUMENT) are verified.
 *  5. Admin WITH AAL2 and all 3 verified documents approves the application cleanly:
 *     - creates 1 restaurant (is_published = false, is_verified = false, launch_status = 'SETUP_REQUIRED')
 *     - creates exactly 1 restaurant_members OWNER row
 *     - upgrades applicant profile role to RESTAURANT_OWNER
 *     - links all 3 verification documents to the new restaurant_id
 *     - writes APPROVE_APPLICATION to audit_logs
 *  6. Calling approve_restaurant_application a second time is idempotent and does NOT create
 *     a second restaurant or duplicate restaurant_members.
 *  7. Public view branch_menu_item_overrides no longer exposes daily_limit, while remaining
 *     readable for allowed columns.
 *
 * Usage (LOCAL or STAGING ONLY - NEVER production):
 *   SUPABASE_URL=http://127.0.0.1:54321 \
 *   SUPABASE_SERVICE_ROLE_KEY=... \
 *   SUPABASE_ANON_KEY=... \
 *   npx tsx scripts/test-application-approval-guards.ts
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
  role: 'CUSTOMER' | 'ADMIN'
): Promise<{ id: string; client: SupabaseClient }> {
  const { data, error } = await serviceClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: email.split('@')[0] },
  });
  if (error || !data.user) throw new Error(`createUser failed for ${email}: ${error?.message}`);
  const id = data.user.id;

  const profilePatch: Record<string, any> =
    role === 'ADMIN'
      ? {
          full_name: 'Guard Test Admin',
          role: 'ADMIN',
          roles: ['ADMIN'],
          account_type: 'ADMIN',
        }
      : {
          full_name: 'Guard Test Customer',
          role: 'CUSTOMER',
          roles: ['CUSTOMER'],
          account_type: 'CUSTOMER',
        };

  const { error: profErr } = await serviceClient.from('profiles').update(profilePatch).eq('id', id);
  if (profErr) throw new Error(`profile upsert failed for ${email}: ${profErr.message}`);

  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: signInErr } = await client.auth.signInWithPassword({ email, password });
  if (signInErr) throw new Error(`signIn failed for ${email}: ${signInErr.message}`);

  return { id, client };
}

async function main() {
  console.log('\n===========================================================================');
  console.log('🛡️  MLOHUB APPLICATION APPROVAL & ADMIN RPC SECURITY GUARDS SUITE');
  console.log('===========================================================================');
  console.log(`Target URL: ${SUPABASE_URL}\n`);

  const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const appId = `app_guard_${suffix}`;
  const createdUserIds: string[] = [];
  let createdRestId: string | null = null;

  try {
    const customer = await createAuthedUser(`cust_guard_${suffix}@mlohub.test`, 'MloHub@Test2026!', 'CUSTOMER');
    createdUserIds.push(customer.id);

    const admin = await createAuthedUser(`admin_guard_${suffix}@mlohub.test`, 'MloHub@Test2026!', 'ADMIN');
    createdUserIds.push(admin.id);

    // Seed PENDING application owned by customer
    const { error: appInsErr } = await serviceClient.from('restaurant_applications').insert({
      id: appId,
      applicant_user_id: customer.id,
      business_name: `Guard Test Kitchen ${suffix}`,
      owner_name: 'Guard Test Customer',
      owner_phone: '+255712000111',
      owner_email: `cust_guard_${suffix}@mlohub.test`,
      cuisine_type: 'Swahili',
      neighborhood: 'Mikocheni',
      address: 'Mikocheni, Dar es Salaam',
      status: 'PENDING',
    });
    if (appInsErr) throw new Error(`application insert failed: ${appInsErr.message}`);

    // Seed 3 verification documents (start all as PENDING)
    const docTypes = ['BUSINESS_LICENSE', 'TIN_DOCUMENT', 'FOOD_OPERATION_DOCUMENT'] as const;
    const docIds: Record<string, string> = {};
    for (const dt of docTypes) {
      const { data: docRow, error: docErr } = await serviceClient
        .from('restaurant_verification_documents')
        .insert({
          application_id: appId,
          owner_user_id: customer.id,
          document_type: dt,
          storage_path: `${customer.id}/${appId}/${dt.toLowerCase()}.pdf`,
          verification_status: 'PENDING',
        })
        .select('id')
        .single();
      if (docErr || !docRow) throw new Error(`doc insert failed (${dt}): ${docErr?.message}`);
      docIds[dt] = docRow.id;
    }

    // -------------------------------------------------------------------------
    // TEST 1: Customer calling approve & other admin RPCs gets 403
    // -------------------------------------------------------------------------
    console.log('TEST 1: Customer gets 403 on approve_restaurant_application & all restored admin RPCs');
    const custApprove = await customer.client.rpc('approve_restaurant_application', {
      p_application_id: appId,
    });
    check(
      Boolean(custApprove.error) && /403|Forbidden|Administrator/i.test(custApprove.error!.message),
      'Customer calling approve_restaurant_application on own application gets 403',
      custApprove.error?.message || JSON.stringify(custApprove.data)
    );

    const custChanges = await customer.client.rpc('request_restaurant_application_changes', {
      p_application_id: appId,
      p_reason: 'Customer trying to alter status',
    });
    check(
      Boolean(custChanges.error) && /403|Forbidden|Administrator/i.test(custChanges.error!.message),
      'Customer calling request_restaurant_application_changes gets 403',
      custChanges.error?.message
    );

    for (const [rpcName, args] of [
      ['archive_restaurant_secure', { p_restaurant_id: 'rest_fake', p_archive_reason: 'hack attempt' }],
      ['unarchive_restaurant_secure', { p_restaurant_id: 'rest_fake', p_reason: 'hack attempt' }],
      ['suspend_restaurant_secure', { p_restaurant_id: 'rest_fake', p_reason: 'hack attempt' }],
      ['reactivate_restaurant_secure', { p_restaurant_id: 'rest_fake' }],
    ] as const) {
      const res = await customer.client.rpc(rpcName, args as any);
      check(
        Boolean(res.error) && /403|Forbidden|Administrator/i.test(res.error!.message),
        `Customer calling ${rpcName} gets 403`,
        res.error?.message
      );
    }

    // -------------------------------------------------------------------------
    // TEST 2: Admin without AAL2 (aal1) gets refused
    // -------------------------------------------------------------------------
    console.log('\nTEST 2: Admin without AAL2 (aal1 session) is refused');
    const aal1Approve = await admin.client.rpc('approve_restaurant_application', {
      p_application_id: appId,
    });
    check(
      Boolean(aal1Approve.error) && /AAL2|MFA|403/i.test(aal1Approve.error!.message),
      'Admin without AAL2 calling approve_restaurant_application is refused',
      aal1Approve.error?.message || JSON.stringify(aal1Approve.data)
    );

    const aal1Changes = await admin.client.rpc('request_restaurant_application_changes', {
      p_application_id: appId,
      p_reason: 'Please re-upload TIN',
    });
    check(
      Boolean(aal1Changes.error) && /AAL2|MFA|403/i.test(aal1Changes.error!.message),
      'Admin without AAL2 calling request_restaurant_application_changes is refused',
      aal1Changes.error?.message
    );

    const aal1Archive = await admin.client.rpc('archive_restaurant_secure', {
      p_restaurant_id: 'rest_fake',
      p_archive_reason: 'No AAL2 archive',
    });
    check(
      Boolean(aal1Archive.error) && /AAL2|MFA|403/i.test(aal1Archive.error!.message),
      'Admin without AAL2 calling archive_restaurant_secure is refused',
      aal1Archive.error?.message
    );

    const aal1Suspend = await admin.client.rpc('suspend_restaurant_secure', {
      p_restaurant_id: 'rest_fake',
      p_reason: 'No AAL2 suspend',
    });
    check(
      Boolean(aal1Suspend.error) && /AAL2|MFA|403/i.test(aal1Suspend.error!.message),
      'Admin without AAL2 calling suspend_restaurant_secure is refused',
      aal1Suspend.error?.message
    );

    const aal1Reactivate = await admin.client.rpc('reactivate_restaurant_secure', {
      p_restaurant_id: 'rest_fake',
    });
    check(
      Boolean(aal1Reactivate.error) && /AAL2|MFA|403/i.test(aal1Reactivate.error!.message),
      'Admin without AAL2 calling reactivate_restaurant_secure is refused',
      aal1Reactivate.error?.message
    );

    // -------------------------------------------------------------------------
    // Upgrade admin session to genuine TOTP AAL2
    // -------------------------------------------------------------------------
    console.log('\nTEST 3: Approval with 2 of 3 verified documents is refused (admin with AAL2)');
    const { data: enrollData, error: enrollErr } = await admin.client.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: `GuardAdminTOTP_${suffix}`,
    });
    if (enrollErr || !enrollData?.totp?.secret) {
      throw new Error(`MFA enroll failed: ${enrollErr?.message}`);
    }
    const { data: chalData, error: chalErr } = await admin.client.auth.mfa.challenge({
      factorId: enrollData.id,
    });
    if (chalErr || !chalData) throw new Error(`MFA challenge failed: ${chalErr?.message}`);

    const totpCode = generateTotpCode(enrollData.totp.secret);
    const { error: verErr } = await admin.client.auth.mfa.verify({
      factorId: enrollData.id,
      challengeId: chalData.id,
      code: totpCode,
    });
    if (verErr) throw new Error(`MFA verify failed: ${verErr.message}`);

    const { data: aalInfo } = await admin.client.auth.mfa.getAuthenticatorAssuranceLevel();
    check(aalInfo?.currentLevel === 'aal2', `Admin upgraded to genuine AAL2 session (${aalInfo?.currentLevel})`);

    // Verify ONLY 2 of 3 documents via real AAL2 RPC
    for (const dt of ['BUSINESS_LICENSE', 'TIN_DOCUMENT'] as const) {
      const rev = await admin.client.rpc('review_restaurant_verification_document', {
        p_document_id: docIds[dt],
        p_decision: 'VERIFIED',
      });
      check(!rev.error, `Admin AAL2 verified ${dt}`, rev.error?.message);
    }

    const twoDocApprove = await admin.client.rpc('approve_restaurant_application', {
      p_application_id: appId,
    });
    check(
      Boolean(twoDocApprove.error) && /Required business verification documents/i.test(twoDocApprove.error!.message),
      'Approval with 2 of 3 verified documents is refused',
      twoDocApprove.error?.message || JSON.stringify(twoDocApprove.data)
    );

    // -------------------------------------------------------------------------
    // TEST 4: Full approval with 3 of 3 verified documents + 2 accepted store photos
    // -------------------------------------------------------------------------
    console.log('\nTEST 4: Good approval creates 1 restaurant, 1 OWNER member, links docs, writes audit');
    const rev3 = await admin.client.rpc('review_restaurant_verification_document', {
      p_document_id: docIds['FOOD_OPERATION_DOCUMENT'],
      p_decision: 'VERIFIED',
    });
    check(!rev3.error, 'Admin AAL2 verified 3rd document (FOOD_OPERATION_DOCUMENT)', rev3.error?.message);

    // Seed and accept both required store photos (STOREFRONT + KITCHEN) per Prompt 28 guard
    for (const kind of ['STOREFRONT', 'KITCHEN'] as const) {
      const { data: evRow, error: evErr } = await serviceClient
        .from('restaurant_store_evidence')
        .insert({
          application_id: appId,
          owner_user_id: customer.id,
          kind,
          storage_path: `${customer.id}/${appId}/${kind}/guard.jpg`,
          live_capture: true,
        })
        .select('id')
        .single();
      if (evErr || !evRow) throw new Error(`Seed ${kind} failed: ${evErr?.message}`);
      const evRev = await admin.client.rpc('review_restaurant_store_evidence', {
        p_evidence_id: evRow.id,
        p_decision: 'ACCEPTED',
      });
      if (evRev.error) throw new Error(`Accept ${kind} failed: ${evRev.error.message}`);
    }

    const goodApprove = await admin.client.rpc('approve_restaurant_application', {
      p_application_id: appId,
    });
    check(!goodApprove.error && goodApprove.data?.success === true, 'approve_restaurant_application succeeded', goodApprove.error?.message);
    createdRestId = goodApprove.data?.restaurant_id || null;
    check(Boolean(createdRestId), `Returned restaurant_id = ${createdRestId}`);
    check(goodApprove.data?.launch_status === 'SETUP_REQUIRED', 'launch_status = SETUP_REQUIRED');
    check(goodApprove.data?.is_published === false, 'is_published = false (Gate A private setup)');

    // Verify restaurants table
    const { data: restRows } = await serviceClient.from('restaurants').select('*').eq('owner_id', customer.id);
    check(restRows?.length === 1 && restRows[0].id === createdRestId, `Exactly 1 restaurant created (${restRows?.length})`);
    check(
      restRows?.[0]?.is_verified === false && restRows?.[0]?.verification_status === 'PENDING_VERIFICATION',
      'Restaurant stays unverified / PENDING_VERIFICATION until Gate B launch approval'
    );

    // Verify exactly 1 OWNER member
    const { data: memberRows } = await serviceClient
      .from('restaurant_members')
      .select('*')
      .eq('restaurant_id', createdRestId!);
    check(
      memberRows?.length === 1 &&
        memberRows[0].user_id === customer.id &&
        memberRows[0].role === 'OWNER' &&
        memberRows[0].is_primary_owner === true &&
        memberRows[0].is_active === true,
      `Exactly 1 active primary OWNER member created (count=${memberRows?.length})`
    );

    // Verify all 3 documents linked to restaurant_id
    const { data: linkedDocs } = await serviceClient
      .from('restaurant_verification_documents')
      .select('id, document_type, restaurant_id')
      .eq('application_id', appId);
    check(
      linkedDocs?.length === 3 && linkedDocs.every((d) => d.restaurant_id === createdRestId),
      `All 3 verification documents linked to restaurant_id=${createdRestId}`
    );

    // Verify applicant profile elevated by RPC
    const { data: profRow } = await serviceClient
      .from('profiles')
      .select('role, active_workspace, active_restaurant_id')
      .eq('id', customer.id)
      .single();
    check(
      profRow?.role === 'RESTAURANT_OWNER' && profRow?.active_restaurant_id === createdRestId,
      'Applicant profile elevated to RESTAURANT_OWNER with active_restaurant_id'
    );

    // Verify audit_logs entry
    const { data: auditRows } = await serviceClient
      .from('audit_logs')
      .select('action, target_id, details')
      .eq('action', 'APPROVE_APPLICATION')
      .eq('target_id', appId);
    check(
      auditRows?.length === 1 && auditRows[0].details?.restaurant_id === createdRestId,
      'APPROVE_APPLICATION audit log recorded with restaurant_id'
    );

    // -------------------------------------------------------------------------
    // TEST 5: Calling approve_restaurant_application twice is idempotent
    // -------------------------------------------------------------------------
    console.log('\nTEST 5: Calling approve_restaurant_application twice does NOT create a second restaurant');
    const secondApprove = await admin.client.rpc('approve_restaurant_application', {
      p_application_id: appId,
    });
    check(
      !secondApprove.error && secondApprove.data?.success === true && secondApprove.data?.restaurant_id === createdRestId,
      'Second call returns same restaurant_id cleanly',
      secondApprove.error?.message || JSON.stringify(secondApprove.data)
    );

    const { data: restRowsAfter } = await serviceClient.from('restaurants').select('id').eq('owner_id', customer.id);
    check(restRowsAfter?.length === 1, `Still exactly 1 restaurant row (count=${restRowsAfter?.length})`);

    const { data: memberRowsAfter } = await serviceClient
      .from('restaurant_members')
      .select('id')
      .eq('restaurant_id', createdRestId!);
    check(memberRowsAfter?.length === 1, `Still exactly 1 OWNER member row (count=${memberRowsAfter?.length})`);

    // -------------------------------------------------------------------------
    // TEST 6: branch_menu_item_overrides view excludes daily_limit
    // -------------------------------------------------------------------------
    console.log('\nTEST 6: Public view branch_menu_item_overrides does not expose daily_limit');
    const anonClient = createClient(SUPABASE_URL, ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const viewWithLimit = await anonClient.from('branch_menu_item_overrides').select('daily_limit').limit(1);
    check(
      Boolean(viewWithLimit.error) && /daily_limit|does not exist/i.test(viewWithLimit.error!.message),
      'branch_menu_item_overrides rejects selecting daily_limit',
      viewWithLimit.error?.message || 'daily_limit was selectable!'
    );

    const viewSafeCols = await anonClient
      .from('branch_menu_item_overrides')
      .select('id, branch_id, menu_item_id, price_tzs, is_available, operational_status')
      .limit(1);
    check(!viewSafeCols.error, 'branch_menu_item_overrides still readable for public columns', viewSafeCols.error?.message);
  } finally {
    // Cleanup test fixtures
    if (createdRestId) {
      await serviceClient.from('restaurant_verification_documents').delete().eq('application_id', appId);
      await serviceClient.from('restaurant_members').delete().eq('restaurant_id', createdRestId);
      await serviceClient.from('restaurants').delete().eq('id', createdRestId);
    } else {
      await serviceClient.from('restaurant_verification_documents').delete().eq('application_id', appId);
    }
    await serviceClient.from('audit_logs').delete().eq('target_id', appId);
    await serviceClient.from('restaurant_applications').delete().eq('id', appId);
    for (const uid of createdUserIds) {
      await serviceClient.from('profiles').delete().eq('id', uid);
      await serviceClient.auth.admin.deleteUser(uid).catch(() => {});
    }
  }

  console.log('\n===========================================================================');
  if (failed > 0) {
    console.error(`❌ FAILED: ${passed} passed, ${failed} failed`);
    process.exit(1);
  }
  console.log(`✅ ALL ${passed} ASSERTIONS PASSED!`);
  console.log('===========================================================================\n');
}

main().catch((err) => {
  console.error('❌ Fatal error:', err);
  process.exit(1);
});
