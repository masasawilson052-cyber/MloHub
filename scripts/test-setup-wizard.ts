/**
 * Integration test for Prompt 29:
 *   20261211000001_setup_wizard_readiness_and_ai_quota.sql
 *   supabase/functions/menu-from-photo/index.ts
 *
 * Verifies:
 *  1. Production guard blocks running against rrebkpeumvqffuwtqvje.
 *  2. AI menu import quota & membership guard:
 *     - Non-member refused (403 Forbidden)
 *     - Rate limit enforced at 20 calls / restaurant / day EAT (21st call denied)
 *     - Zero rows written to menu_items during AI import calls
 *  3. Launch readiness (get_restaurant_launch_readiness):
 *     - Starts < 100% with can_submit_for_review = false
 *     - submit_restaurant_for_launch_review fails below 100%
 *     - Reaches 100% + can_submit_for_review = true ONLY once ALL real requirements exist
 *       (active branch + coords, cover + logo, opening hours, priced menu item,
 *        confirmed delivery pricing, encrypted payout destination, 3 verified docs)
 *     - 60% dish photo goal is reported (menu_photo_percent / menu_photo_soft_goal_met)
 *       without blocking 100% readiness
 *  4. Gate B admin launch approval (approve_restaurant_launch):
 *     - Refuses launch while payout destination is still PENDING_VERIFICATION
 *     - Succeeds and publishes (PUBLISHED, is_published = true) once AAL2 admin verifies
 *       the payout destination name match
 *
 * Usage (LOCAL or STAGING ONLY - NEVER production):
 *   SUPABASE_URL=http://127.0.0.1:54321 \
 *   SUPABASE_SERVICE_ROLE_KEY=... \
 *   SUPABASE_ANON_KEY=... \
 *   npx tsx scripts/test-setup-wizard.ts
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
  prefix: string,
  role: 'CUSTOMER' | 'ADMIN'
): Promise<{ id: string; email: string; client: SupabaseClient; accessToken: string }> {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;
  const email = `${prefix}_${suffix}@mlohub.local`;
  const password = `TestPass!${suffix}`;
  const { data: created, error } = await serviceClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: `${prefix} User` },
  });
  if (error || !created.user) throw new Error(`createUser failed: ${error?.message}`);
  const id = created.user.id;

  const patch: Record<string, any> =
    role === 'ADMIN'
      ? { role: 'ADMIN', roles: ['ADMIN'], account_type: 'ADMIN', language: 'sw', is_phone_verified: true }
      : { role: 'CUSTOMER', roles: ['CUSTOMER'], account_type: 'CUSTOMER', language: 'sw', is_phone_verified: true };
  const { error: pErr } = await serviceClient.from('profiles').update(patch).eq('id', id);
  if (pErr) throw new Error(`Profile update failed: ${pErr.message}`);

  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: sess, error: sErr } = await client.auth.signInWithPassword({ email, password });
  if (sErr || !sess.session?.access_token) throw new Error(`signIn failed: ${sErr?.message}`);
  return { id, email, client, accessToken: sess.session.access_token };
}

async function upgradeToAal2(client: SupabaseClient) {
  const { data: enrolled, error: eErr } = await client.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: `w_totp_${Date.now()}`,
  });
  if (eErr || !enrolled?.id || !enrolled?.totp?.secret) throw new Error(`MFA enroll failed: ${eErr?.message}`);
  const { data: chal, error: cErr } = await client.auth.mfa.challenge({ factorId: enrolled.id });
  if (cErr || !chal?.id) throw new Error(`MFA challenge failed: ${cErr?.message}`);
  const { error: vErr } = await client.auth.mfa.verify({
    factorId: enrolled.id,
    challengeId: chal.id,
    code: generateTotpCode(enrolled.totp.secret),
  });
  if (vErr) throw new Error(`MFA verify failed: ${vErr.message}`);
}

async function main() {
  console.log(`\n=== Prompt 29: Setup Wizard, AI Menu Quota & Gate B Launch Tests (${SUPABASE_URL}) ===\n`);

  const createdUserIds: string[] = [];
  let appId: string | null = null;
  let restaurantId: string | null = null;

  try {
    const owner = await createAuthedUser('p29_owner', 'CUSTOMER');
    const outsider = await createAuthedUser('p29_outsider', 'CUSTOMER');
    const admin = await createAuthedUser('p29_admin', 'ADMIN');
    createdUserIds.push(owner.id, outsider.id, admin.id);
    await upgradeToAal2(admin.client);

    // 1. Seed approved application (Gate A passed) -> creates private SETUP_REQUIRED restaurant
    const suffix = `${Date.now()}`;
    appId = `app_p29_${suffix}`;
    const { error: appErr } = await serviceClient.from('restaurant_applications').insert({
      id: appId,
      applicant_user_id: owner.id,
      business_name: `Mama Lishe Wizard ${suffix}`,
      owner_name: 'Amina Juma',
      owner_phone: `+255712${suffix.slice(-6)}`,
      owner_email: owner.email,
      business_type: 'MAMA_LISHE',
      cuisine_type: 'Swahili',
      address: 'Kinondoni Studio, Dar es Salaam',
      neighborhood: 'Kinondoni',
      latitude: -6.7825,
      longitude: 39.2662,
      status: 'SUBMITTED',
      phone_verified_at: new Date().toISOString(),
      submitted_at: new Date().toISOString(),
    });
    if (appErr) throw new Error(`Seed application failed: ${appErr.message}`);

    for (const dt of ['BUSINESS_LICENSE', 'TIN_DOCUMENT', 'FOOD_OPERATION_DOCUMENT']) {
      const { error: dErr } = await serviceClient.from('restaurant_verification_documents').insert({
        application_id: appId,
        owner_user_id: owner.id,
        document_type: dt,
        storage_path: `${owner.id}/${appId}/${dt}/doc.jpg`,
        verification_status: 'VERIFIED',
        reviewed_by: admin.id,
        reviewed_at: new Date().toISOString(),
      });
      if (dErr) throw new Error(`Seed doc ${dt} failed: ${dErr.message}`);
    }

    for (const kind of ['STOREFRONT', 'KITCHEN']) {
      const { error: eErr } = await serviceClient.from('restaurant_store_evidence').insert({
        application_id: appId,
        owner_user_id: owner.id,
        kind,
        storage_path: `${owner.id}/${appId}/${kind}/photo.jpg`,
        captured_lat: -6.7825,
        captured_lng: 39.2662,
        live_capture: true,
        status: 'ACCEPTED',
        reviewed_by: admin.id,
        reviewed_at: new Date().toISOString(),
      });
      if (eErr) throw new Error(`Seed evidence ${kind} failed: ${eErr.message}`);
    }

    const { data: gateA, error: gateAErr } = await admin.client.rpc('approve_restaurant_application', {
      p_application_id: appId,
    });
    check(!gateAErr && Boolean(gateA?.restaurant_id), 'Gate A approve creates SETUP_REQUIRED restaurant', gateAErr?.message);
    restaurantId = gateA.restaurant_id as string;

    // ------------------------------------------------------------------------
    // TEST 1: AI menu-from-photo quota refuses non-members, enforces 20/day,
    //         and writes NOTHING to menu_items
    // ------------------------------------------------------------------------
    console.log('\n[1] AI menu-from-photo authorization, 20/day quota, zero menu writes');

    const { error: directErr } = await owner.client.rpc('consume_ai_menu_import_quota', {
      p_restaurant_id: restaurantId,
      p_user_id: owner.id,
      p_mode: 'PHOTO',
      p_daily_limit: 20,
    });
    check(Boolean(directErr), 'Direct authenticated call to consume_ai_menu_import_quota is refused');

    const { error: nonMemberErr } = await serviceClient.rpc('consume_ai_menu_import_quota', {
      p_restaurant_id: restaurantId,
      p_user_id: outsider.id,
      p_mode: 'PHOTO',
      p_daily_limit: 20,
    });
    check(
      Boolean(nonMemberErr && nonMemberErr.message.includes('403')),
      'AI menu quota refuses non-member with 403 Forbidden',
      nonMemberErr?.message
    );

    let allTwentyAllowed = true;
    for (let i = 1; i <= 20; i++) {
      const { data: q, error: qErr } = await serviceClient.rpc('consume_ai_menu_import_quota', {
        p_restaurant_id: restaurantId,
        p_user_id: owner.id,
        p_mode: i % 2 === 0 ? 'DESCRIBE' : 'PHOTO',
        p_daily_limit: 20,
      });
      if (qErr || !q?.allowed || q.used_today !== i) {
        allTwentyAllowed = false;
        console.error(`  Quota call #${i} unexpected:`, q, qErr?.message);
        break;
      }
    }
    check(allTwentyAllowed, 'Owner allowed up to 20 AI calls per restaurant per day');

    const { data: q21, error: q21Err } = await serviceClient.rpc('consume_ai_menu_import_quota', {
      p_restaurant_id: restaurantId,
      p_user_id: owner.id,
      p_mode: 'PHOTO',
      p_daily_limit: 20,
    });
    check(
      !q21Err && q21?.allowed === false && q21?.remaining_today === 0,
      '21st AI call on same day is rate-limited (allowed = false, remaining = 0)',
      JSON.stringify(q21)
    );

    // Optional live Edge Function check when local edge runtime is serving
    try {
      const fnRes = await fetch(`${SUPABASE_URL}/functions/v1/menu-from-photo`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${outsider.accessToken}`,
          apikey: ANON_KEY,
        },
        body: JSON.stringify({ mode: 'status', restaurantId }),
      });
      if (fnRes.status !== 404 && fnRes.status !== 502 && fnRes.status !== 503) {
        check(fnRes.status === 403, `Edge Function menu-from-photo refuses non-member with HTTP 403 (got ${fnRes.status})`);
      }
    } catch {
      console.log('  ℹ Edge runtime not serving locally; DB-level membership & quota checks already verified.');
    }

    const { count: menuCountAfterAi } = await serviceClient
      .from('menu_items')
      .select('id', { count: 'exact', head: true })
      .eq('restaurant_id', restaurantId);
    check(menuCountAfterAi === 0, `Zero rows written to menu_items before owner taps Save (count=${menuCountAfterAi})`);

    // ------------------------------------------------------------------------
    // TEST 2: Readiness reaches 100% ONLY with ALL real requirements
    // ------------------------------------------------------------------------
    console.log('\n[2] Readiness reaches 100% only when all real requirements are met');

    const { data: r0, error: r0Err } = await owner.client.rpc('get_restaurant_launch_readiness', {
      p_restaurant_id: restaurantId,
    });
    check(
      !r0Err && r0?.readiness_percent < 100 && r0?.can_submit_for_review === false,
      `Initial readiness is ${r0?.readiness_percent}% (< 100%) and cannot submit`,
      r0Err?.message
    );

    const { error: earlySubmitErr } = await owner.client.rpc('submit_restaurant_for_launch_review', {
      p_restaurant_id: restaurantId,
    });
    check(Boolean(earlySubmitErr), 'submit_restaurant_for_launch_review fails when readiness < 100%');

    // Add active branch with valid coordinates
    const branchId = crypto.randomUUID();
    const { error: brErr } = await serviceClient.from('restaurant_branches').insert({
      id: branchId,
      restaurant_id: restaurantId,
      name: 'Kinondoni Main',
      address: 'Kinondoni Studio, Dar es Salaam',
      region: 'Dar es Salaam',
      district: 'Kinondoni',
      ward: 'Kinondoni',
      latitude: -6.7825,
      longitude: 39.2662,
      phone: `+255712${suffix.slice(-6)}`,
      is_active: true,
    });
    if (brErr) throw new Error(`Seed branch failed: ${brErr.message}`);

    // Add cover + logo
    const { error: brandErr } = await serviceClient
      .from('restaurants')
      .update({
        cover_image_url: 'https://example.com/cover.jpg',
        logo_url: 'https://example.com/logo.jpg',
      })
      .eq('id', restaurantId);
    if (brandErr) throw new Error(`Seed branding failed: ${brandErr.message}`);

    // Add opening hours
    const { error: hrsErr } = await serviceClient.from('branch_operating_hours').insert({
      branch_id: branchId,
      day_of_week: 1,
      service_type: 'PICKUP',
      opens_at: '08:00',
      closes_at: '22:00',
      is_closed: false,
    });
    if (hrsErr) throw new Error(`Seed hours failed: ${hrsErr.message}`);

    // Add menu category + priced dish WITHOUT photo (tests 60% soft goal doesn't block)
    const catId = `cat_p29_${suffix}`;
    const itemId = `item_p29_${suffix}`;
    const { error: catErr } = await serviceClient.from('menu_categories').insert({
      id: catId,
      restaurant_id: restaurantId,
      name_en: 'Main Dishes',
      name_sw: 'Vyakula Vikuu',
      display_order: 1,
      is_active: true,
    });
    if (catErr) throw new Error(`Seed category failed: ${catErr.message}`);

    const { error: itemErr } = await serviceClient.from('menu_items').insert({
      id: itemId,
      restaurant_id: restaurantId,
      category_id: catId,
      name_en: 'Wali Maharage',
      name_sw: 'Wali Maharage',
      price_tzs: 4500,
      is_available: true,
      is_archived: false,
    });
    if (itemErr) throw new Error(`Seed menu item failed: ${itemErr.message}`);

    // Confirm delivery pricing via secure RPC (outsider refused, owner succeeds)
    const { error: delivOutErr } = await outsider.client.rpc('confirm_branch_delivery_pricing_secure', {
      p_branch_id: branchId,
      p_pricing_mode: 'ROUTE_DISTANCE',
      p_base_fee_tzs: 2000,
      p_minimum_fee_tzs: 2000,
      p_max_delivery_distance_meters: 10000,
    });
    check(Boolean(delivOutErr), 'confirm_branch_delivery_pricing_secure refuses non-member');

    const { data: delivOk, error: delivErr } = await owner.client.rpc('confirm_branch_delivery_pricing_secure', {
      p_branch_id: branchId,
      p_pricing_mode: 'ROUTE_DISTANCE',
      p_base_fee_tzs: 2000,
      p_minimum_fee_tzs: 2000,
      p_max_delivery_distance_meters: 10000,
    });
    check(!delivErr && delivOk?.configuration_confirmed === true, 'Owner confirms delivery settings via secure RPC', delivErr?.message);

    // Still missing payout -> must NOT be 100%
    const { data: rBeforePayout } = await owner.client.rpc('get_restaurant_launch_readiness', {
      p_restaurant_id: restaurantId,
    });
    check(
      rBeforePayout?.readiness_percent === 90 && rBeforePayout?.can_submit_for_review === false,
      `Without payout destination, readiness is ${rBeforePayout?.readiness_percent}% (expected 90%, cannot submit)`
    );

    // Add encrypted payout destination (PENDING_VERIFICATION, owner confirmed name match)
    const { data: destRow, error: destErr } = await serviceClient
      .from('merchant_payout_destinations')
      .insert({
        restaurant_id: restaurantId,
        destination_type: 'MOBILE_MONEY',
        provider: 'MPESA',
        masked_account_identifier: '***678',
        account_name: 'Amina Juma',
        is_default: true,
        verification_status: 'PENDING_VERIFICATION',
        payout_name_confirmed_by_owner: true,
        payout_name_lookup_source: 'MANUAL',
        created_by: owner.id,
      })
      .select('id')
      .single();
    if (destErr || !destRow) throw new Error(`Seed payout destination failed: ${destErr?.message}`);

    const { error: secErr } = await serviceClient.from('merchant_payout_destination_secrets').insert({
      destination_id: destRow.id,
      encrypted_account_reference: 'pgp:v1:test_encrypted_payload_for_local_e2e',
    });
    if (secErr) throw new Error(`Seed payout secret failed: ${secErr.message}`);

    const { data: r100, error: r100Err } = await owner.client.rpc('get_restaurant_launch_readiness', {
      p_restaurant_id: restaurantId,
    });
    check(
      !r100Err &&
        r100?.readiness_percent === 100 &&
        r100?.can_submit_for_review === true &&
        r100?.menu_photo_percent === 0 &&
        r100?.menu_photo_soft_goal_met === false,
      'Readiness reaches 100% with all real requirements even when dish photo soft goal is 0% (non-blocking)',
      JSON.stringify(r100)
    );

    // Adding a dish photo flips the 60% soft goal to met
    await serviceClient.from('menu_items').update({ photo_url: 'https://example.com/wali.jpg' }).eq('id', itemId);
    const { data: rSoft } = await owner.client.rpc('get_restaurant_launch_readiness', {
      p_restaurant_id: restaurantId,
    });
    check(
      rSoft?.menu_photo_percent === 100 && rSoft?.menu_photo_soft_goal_met === true,
      '60% dish photo soft goal reports met once dishes have photos'
    );

    // ------------------------------------------------------------------------
    // TEST 3: Submit to Go Live + Admin Gate B Launch Approval Guards
    // ------------------------------------------------------------------------
    console.log('\n[3] Submit to go live & Admin Gate B payout verification guard');

    const { data: submitRes, error: submitErr } = await owner.client.rpc('submit_restaurant_for_launch_review', {
      p_restaurant_id: restaurantId,
    });
    const submittedStatus = submitRes?.launch_status || submitRes?.status;
    check(
      !submitErr && (submittedStatus === 'GO_LIVE_REVIEW' || submitRes?.success === true),
      `Owner submits at 100% readiness -> GO_LIVE_REVIEW (${JSON.stringify(submitRes)})`,
      submitErr?.message
    );

    const { error: unverifiedPayoutErr } = await admin.client.rpc('approve_restaurant_launch', {
      p_restaurant_id: restaurantId,
      p_notes: 'Should fail before payout name verification',
    });
    check(
      Boolean(unverifiedPayoutErr && unverifiedPayoutErr.message.includes('Payout account name must be verified')),
      'approve_restaurant_launch refuses launch until admin verifies payout account name',
      unverifiedPayoutErr?.message
    );

    // Admin verifies payout destination name matches owner/business
    const { error: verifyDestErr } = await serviceClient
      .from('merchant_payout_destinations')
      .update({
        verification_status: 'VERIFIED',
        verified_by: admin.id,
        verified_at: new Date().toISOString(),
      })
      .eq('id', destRow.id);
    if (verifyDestErr) throw new Error(`Verify payout dest failed: ${verifyDestErr.message}`);

    const { data: launchRes, error: launchErr } = await admin.client.rpc('approve_restaurant_launch', {
      p_restaurant_id: restaurantId,
      p_notes: 'All 4 launch cards & payout name verified',
    });
    check(
      !launchErr && launchRes?.launch_status === 'PUBLISHED' && launchRes?.is_published === true,
      'AAL2 admin approves launch after payout verification -> PUBLISHED & is_published = true',
      launchErr?.message
    );
  } finally {
    if (restaurantId) {
      await serviceClient.from('ai_menu_import_usage').delete().eq('restaurant_id', restaurantId);
      await serviceClient.from('restaurants').delete().eq('id', restaurantId);
    }
    if (appId) {
      await serviceClient.from('restaurant_applications').delete().eq('id', appId);
    }
    for (const uid of createdUserIds) {
      await serviceClient.auth.admin.deleteUser(uid).catch(() => {});
    }
  }

  console.log(`\n=== Result: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('❌ Test crashed:', err);
  process.exit(1);
});
