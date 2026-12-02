/**
 * Integration test for Prompt 26:
 *   20261202000009_application_draft_and_notification_enum.sql
 *   20261202000010_restaurant_signup_drafts_and_submit.sql
 *
 * Verifies:
 *  1. Anon cannot read restaurant_applications (revoked).
 *  2. User A creates a server DRAFT via save_restaurant_application_draft.
 *  3. User B cannot read User A's draft (RLS returns 0 rows), cannot save it (403),
 *     and cannot submit it (403).
 *  4. Submit fails when phone is NOT verified (PHONE_NOT_VERIFIED).
 *  5. Submit fails when map pin is missing (LOCATION_PIN_REQUIRED).
 *  6. Submit fails when map pin is outside Dar es Salaam service area (OUTSIDE_SERVICE_AREA).
 *  7. Valid submit with verified phone + Dar es Salaam pin transitions DRAFT -> SUBMITTED,
 *     sets submitted_at, enqueues 1 outbox event, 1 in-app notification, and 1 SMS delivery
 *     with dedupe_key = 'app_submitted:' || id and Swahili copy
 *     'Tumepokea ombi lako. Tutakujibu ndani ya siku 1 ya kazi.'.
 *  8. Submitting a second time is idempotent and sends ONLY 1 SMS (no duplicates).
 *  9. Once SUBMITTED, save_restaurant_application_draft rejects edits with 409 Conflict.
 * 10. Admin can still view User A's application.
 *
 * Usage (LOCAL or STAGING ONLY - NEVER production):
 *   SUPABASE_URL=http://127.0.0.1:54321 \
 *   SUPABASE_SERVICE_ROLE_KEY=... \
 *   SUPABASE_ANON_KEY=... \
 *   npx tsx scripts/test-restaurant-signup.ts
 */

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

const anonClient = createClient(SUPABASE_URL, ANON_KEY, {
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

async function createAuthedUser(
  prefix: string,
  role: 'CUSTOMER' | 'ADMIN' = 'CUSTOMER'
): Promise<{ id: string; email: string; client: SupabaseClient }> {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;
  const email = `${prefix}_${suffix}@mlohub.local`;
  const password = `TestPass!${suffix}`;

  const { data: created, error: createErr } = await serviceClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: `${prefix} User` },
  });
  if (createErr || !created.user) {
    throw new Error(`Failed creating test user ${prefix}: ${createErr?.message}`);
  }
  const userId = created.user.id;

  if (role === 'ADMIN') {
    const { error: profErr } = await serviceClient
      .from('profiles')
      .update({ role: 'ADMIN', roles: ['ADMIN'], account_type: 'ADMIN' })
      .eq('id', userId);
    if (profErr) throw new Error(`Failed elevating admin profile: ${profErr.message}`);
  }

  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: signInErr } = await client.auth.signInWithPassword({ email, password });
  if (signInErr) throw new Error(`Failed signing in ${prefix}: ${signInErr.message}`);

  return { id: userId, email, client };
}

async function main() {
  console.log('\n================================================================');
  console.log('🧪 RESTAURANT SIGN-UP DRAFTS, RLS, LOCATION & DEDUPE SMS SUITE');
  console.log(`   Target: ${SUPABASE_URL}`);
  console.log('================================================================\n');

  const userA = await createAuthedUser('mama_lishe_a', 'CUSTOMER');
  const userB = await createAuthedUser('other_user_b', 'CUSTOMER');
  const adminUser = await createAuthedUser('signup_admin', 'ADMIN');

  const phoneA = `+255712${Math.floor(100000 + Math.random() * 899999)}`;
  let appId = '';

  try {
    // 1. Anon cannot read restaurant_applications
    const anonRead = await anonClient.from('restaurant_applications').select('id').limit(5);
    check(
      Boolean(anonRead.error) || (anonRead.data?.length ?? 0) === 0,
      'Anon cannot read restaurant_applications',
      anonRead.error ? `blocked: ${anonRead.error.message}` : `rows=${anonRead.data?.length}`
    );

    // 2. User A creates a server DRAFT (phone NOT yet verified)
    const draftRes = await userA.client.rpc('save_restaurant_application_draft', {
      p_application_id: null,
      p_fields: {
        owner_name: 'Mama Amina',
        owner_phone: phoneA,
        owner_email: userA.email,
        business_name: 'Mama Amina Kitchen',
        business_type: 'MAMA_LISHE',
        cuisine_type: 'Swahili',
        service_offerings: ['DELIVERY', 'PICKUP'],
        landmark: 'Karibu na Kituo cha Daladala Mwenge',
        current_step: 2,
      },
    });
    check(!draftRes.error && Boolean(draftRes.data?.id), 'User A created server DRAFT via save_restaurant_application_draft', draftRes.error?.message);
    appId = draftRes.data?.id || '';
    check(draftRes.data?.status === 'DRAFT', 'New application status is DRAFT', `got ${draftRes.data?.status}`);
    check(draftRes.data?.business_type === 'MAMA_LISHE', 'Draft persisted business_type MAMA_LISHE');

    // 3. Cross-user isolation: User B cannot read, edit, or submit User A's draft
    const bRead = await userB.client
      .from('restaurant_applications')
      .select('id, business_name')
      .eq('id', appId);
    check(!bRead.error && (bRead.data?.length ?? 0) === 0, 'User B cannot read User A draft (RLS returns 0 rows)', `rows=${bRead.data?.length}`);

    const bSave = await userB.client.rpc('save_restaurant_application_draft', {
      p_application_id: appId,
      p_fields: { business_name: 'Hijacked Kitchen' },
    });
    check(
      Boolean(bSave.error) && /403|Forbidden/i.test(bSave.error?.message || ''),
      'User B cannot save User A draft (403 Forbidden)',
      bSave.error?.message
    );

    const bSubmit = await userB.client.rpc('submit_restaurant_application', {
      p_application_id: appId,
    });
    check(
      Boolean(bSubmit.error) && /403|Forbidden/i.test(bSubmit.error?.message || ''),
      'User B cannot submit User A draft (403 Forbidden)',
      bSubmit.error?.message
    );

    // 4. Submit fails without verified phone
    const unverifiedSubmit = await userA.client.rpc('submit_restaurant_application', {
      p_application_id: appId,
    });
    check(
      Boolean(unverifiedSubmit.error) && /PHONE_NOT_VERIFIED/i.test(unverifiedSubmit.error?.message || ''),
      'Submit fails when phone OTP is not verified (PHONE_NOT_VERIFIED)',
      unverifiedSubmit.error?.message
    );

    // Simulate completed RESTAURANT_SIGNUP OTP verification for phoneA
    const { error: otpInsertErr } = await serviceClient.from('otp_challenges').insert({
      id: `otp_test_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      phone: phoneA,
      purpose: 'RESTAURANT_SIGNUP',
      otp_hash: 'test_verified_hash_' + Date.now(),
      attempts_count: 1,
      max_attempts: 5,
      is_verified: true,
      expires_at: new Date(Date.now() + 600_000).toISOString(),
    });
    check(!otpInsertErr, 'Seeded verified RESTAURANT_SIGNUP OTP challenge for phoneA', otpInsertErr?.message);

    // 5. Submit fails without map pin
    const noPinSubmit = await userA.client.rpc('submit_restaurant_application', {
      p_application_id: appId,
    });
    check(
      Boolean(noPinSubmit.error) && /LOCATION_PIN_REQUIRED/i.test(noPinSubmit.error?.message || ''),
      'Submit fails without map pin (LOCATION_PIN_REQUIRED)',
      noPinSubmit.error?.message
    );

    // 6. Save pin OUTSIDE Dar es Salaam (e.g. Arusha -3.3869, 36.6830) -> submit fails
    const badPinSave = await userA.client.rpc('save_restaurant_application_draft', {
      p_application_id: appId,
      p_fields: { latitude: -3.3869, longitude: 36.683, current_step: 3 },
    });
    check(!badPinSave.error, 'Saved out-of-area pin to draft', badPinSave.error?.message);

    const outOfAreaSubmit = await userA.client.rpc('submit_restaurant_application', {
      p_application_id: appId,
    });
    check(
      Boolean(outOfAreaSubmit.error) && /OUTSIDE_SERVICE_AREA/i.test(outOfAreaSubmit.error?.message || ''),
      'Submit fails when pin is outside Dar es Salaam service area (OUTSIDE_SERVICE_AREA)',
      outOfAreaSubmit.error?.message
    );

    // 7. Save valid Dar es Salaam pin (Mwenge: -6.7705, 39.2294) + submit
    const goodPinSave = await userA.client.rpc('save_restaurant_application_draft', {
      p_application_id: appId,
      p_fields: {
        latitude: -6.7705,
        longitude: 39.2294,
        region: 'Dar es Salaam',
        district: 'Kinondoni',
        ward: 'Mwenge',
        upload_docs_later: true,
        current_step: 5,
      },
    });
    check(!goodPinSave.error && Boolean(goodPinSave.data?.phone_verified_at), 'Draft updated with Dar pin + phone_verified_at stamped', goodPinSave.error?.message);

    const submit1 = await userA.client.rpc('submit_restaurant_application', {
      p_application_id: appId,
    });
    check(
      !submit1.error && submit1.data?.success === true && submit1.data?.status === 'SUBMITTED',
      'Valid submit transitions DRAFT -> SUBMITTED',
      submit1.error?.message || JSON.stringify(submit1.data)
    );
    check(Boolean(submit1.data?.submitted_at), 'submitted_at timestamp is set');
    const expectedDedupe = `app_submitted:${appId}`;
    check(submit1.data?.dedupe_key === expectedDedupe, `dedupe_key equals ${expectedDedupe}`);

    // Verify 1 outbox event, 1 notification, 1 SMS delivery with exact Swahili text
    const { data: outbox1 } = await serviceClient
      .from('notification_event_outbox')
      .select('id, event_type, idempotency_key')
      .eq('idempotency_key', expectedDedupe);
    check((outbox1?.length ?? 0) === 1, 'Exactly 1 APPLICATION_SUBMITTED outbox event created', `count=${outbox1?.length}`);

    const { data: notifs1 } = await serviceClient
      .from('notifications')
      .select('id, message_sw, dedupe_key')
      .eq('user_id', userA.id)
      .eq('dedupe_key', expectedDedupe);
    check((notifs1?.length ?? 0) === 1, 'Exactly 1 in-app notification created', `count=${notifs1?.length}`);
    check(
      notifs1?.[0]?.message_sw === 'Tumepokea ombi lako. Tutakujibu ndani ya siku 1 ya kazi.',
      'Swahili confirmation copy matches exact spec',
      notifs1?.[0]?.message_sw
    );

    const { data: sms1 } = await serviceClient
      .from('notification_deliveries')
      .select('id, channel, status, idempotency_key, rendered_body')
      .eq('channel', 'SMS')
      .eq('idempotency_key', expectedDedupe);
    check((sms1?.length ?? 0) === 1, 'Exactly 1 SMS delivery intent queued on first submit', `count=${sms1?.length}`);
    check(
      sms1?.[0]?.rendered_body === 'Tumepokea ombi lako. Tutakujibu ndani ya siku 1 ya kazi.',
      'SMS delivery rendered_body contains exact Swahili message',
      sms1?.[0]?.rendered_body
    );

    // 8. Submit twice -> idempotent, still ONLY 1 SMS and 1 outbox event
    const submit2 = await userA.client.rpc('submit_restaurant_application', {
      p_application_id: appId,
    });
    check(
      !submit2.error && submit2.data?.already_submitted === true,
      'Second submit returns already_submitted = true (idempotent)',
      submit2.error?.message || JSON.stringify(submit2.data)
    );

    const { data: sms2 } = await serviceClient
      .from('notification_deliveries')
      .select('id')
      .eq('channel', 'SMS')
      .eq('idempotency_key', expectedDedupe);
    check((sms2?.length ?? 0) === 1, 'Submitting twice queues ONLY 1 SMS (no duplicate)', `count=${sms2?.length}`);

    const { data: outbox2 } = await serviceClient
      .from('notification_event_outbox')
      .select('id')
      .eq('idempotency_key', expectedDedupe);
    check((outbox2?.length ?? 0) === 1, 'Submitting twice emits ONLY 1 outbox event', `count=${outbox2?.length}`);

    // 9. Editing draft after SUBMITTED is rejected with 409 Conflict
    const editAfterSubmit = await userA.client.rpc('save_restaurant_application_draft', {
      p_application_id: appId,
      p_fields: { business_name: 'Late Edit' },
    });
    check(
      Boolean(editAfterSubmit.error) && /409|Conflict/i.test(editAfterSubmit.error?.message || ''),
      'save_restaurant_application_draft returns 409 Conflict once SUBMITTED',
      editAfterSubmit.error?.message
    );

    // 10. Admin can read User A's application
    const adminRead = await adminUser.client
      .from('restaurant_applications')
      .select('id, status')
      .eq('id', appId);
    check(
      !adminRead.error && adminRead.data?.length === 1 && adminRead.data[0].status === 'SUBMITTED',
      'Platform admin can read submitted application',
      adminRead.error?.message
    );
  } finally {
    // Cleanup test records
    if (appId) {
      await serviceClient.from('notification_deliveries').delete().eq('idempotency_key', `app_submitted:${appId}`);
      await serviceClient.from('notification_event_outbox').delete().eq('idempotency_key', `app_submitted:${appId}`);
      await serviceClient.from('notifications').delete().eq('dedupe_key', `app_submitted:${appId}`);
      await serviceClient.from('restaurant_applications').delete().eq('id', appId);
    }
    await serviceClient.from('otp_challenges').delete().eq('phone', phoneA);
    await serviceClient.auth.admin.deleteUser(userA.id);
    await serviceClient.auth.admin.deleteUser(userB.id);
    await serviceClient.auth.admin.deleteUser(adminUser.id);
  }

  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
