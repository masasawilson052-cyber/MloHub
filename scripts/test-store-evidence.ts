/**
 * Integration test for Prompt 27:
 *   20261202000011_store_evidence_and_duplicate_checks.sql
 *
 * Verifies:
 *  1. Private storage bucket 'store-evidence' exists with public = false and 15 MB limit.
 *  2. Anon cannot read restaurant_store_evidence.
 *  3. Another user (User B) cannot read User A's store evidence (RLS returns 0 rows)
 *     and cannot attach evidence to User A's application.
 *  4. Server ALWAYS computes distance_from_pin_m from application pin even if client
 *     sends a fake distance_from_pin_m = 0, and forces status = 'PENDING'.
 *  5. Non-admin calling check_application_duplicates gets 403 Forbidden.
 *  6. Admin calling check_application_duplicates flags:
 *     - Copied/similar business name (pg_trgm similarity > 0.6) against a live restaurant
 *     - Reused photo SHA-256 hash submitted on another application
 *     - Same phone & same TIN
 *     - Pin within 30 m of a live restaurant
 *     and stores flags on restaurant_applications.duplicate_flags WITHOUT auto-rejecting.
 *  7. Customer-side get_public_restaurant_verification:
 *     - Returns kitchen_verified = false when only STOREFRONT + KITCHEN are ACCEPTED (no VIDEO)
 *     - Returns kitchen_verified = true ONLY when STOREFRONT, KITCHEN, and VIDEO are all ACCEPTED
 *     - Never leaks owner/customer phone numbers or private store-evidence storage paths.
 *
 * Usage (LOCAL or STAGING ONLY - NEVER production):
 *   SUPABASE_URL=http://127.0.0.1:54321 \
 *   SUPABASE_SERVICE_ROLE_KEY=... \
 *   SUPABASE_ANON_KEY=... \
 *   npx tsx scripts/test-store-evidence.ts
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
  if (createErr || !created.user) throw new Error(`createUser failed: ${createErr?.message}`);
  const userId = created.user.id;

  if (role === 'ADMIN') {
    const { error: profErr } = await serviceClient
      .from('profiles')
      .update({ role: 'ADMIN', roles: ['ADMIN'], account_type: 'ADMIN' })
      .eq('id', userId);
    if (profErr) throw new Error(`Admin elevate failed: ${profErr.message}`);
  }

  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: signInErr } = await client.auth.signInWithPassword({ email, password });
  if (signInErr) throw new Error(`signIn failed: ${signInErr.message}`);

  return { id: userId, email, client };
}

async function upgradeToAal2(client: SupabaseClient) {
  const { data: enrolled, error: enrollErr } = await client.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: `ev_totp_${Date.now()}`,
  });
  if (enrollErr || !enrolled?.id || !enrolled?.totp?.secret) {
    throw new Error(`MFA enroll failed: ${enrollErr?.message}`);
  }
  const { data: challenge, error: chalErr } = await client.auth.mfa.challenge({ factorId: enrolled.id });
  if (chalErr || !challenge?.id) throw new Error(`MFA challenge failed: ${chalErr?.message}`);
  const code = generateTotpCode(enrolled.totp.secret);
  const { error: verifyErr } = await client.auth.mfa.verify({
    factorId: enrolled.id,
    challengeId: challenge.id,
    code,
  });
  if (verifyErr) throw new Error(`MFA verify failed: ${verifyErr.message}`);
}

async function main() {
  console.log('\n================================================================');
  console.log('📸 REAL-STORE EVIDENCE, GPS DISTANCE & DUPLICATE CHECK SUITE');
  console.log(`   Target: ${SUPABASE_URL}`);
  console.log('================================================================\n');

  const userA = await createAuthedUser('store_ev_a', 'CUSTOMER');
  const userB = await createAuthedUser('store_ev_b', 'CUSTOMER');
  const admin = await createAuthedUser('store_ev_admin', 'ADMIN');

  const suffix = `${Date.now()}`;
  const liveRestId = `rest_live_ev_${suffix}`;
  const sharedPhone = `+255713${Math.floor(100000 + Math.random() * 899999)}`;
  const sharedTin = `109-${Math.floor(100 + Math.random() * 899)}-${Math.floor(100 + Math.random() * 899)}`;
  const sharedPhotoHash = crypto.createHash('sha256').update(`copied_storefront_${suffix}`).digest('hex');

  let appAId = '';
  let appBId = '';

  try {
    // 1. Private storage bucket 'store-evidence'
    const { data: bucket } = await serviceClient.storage.getBucket('store-evidence');
    check(Boolean(bucket) && bucket?.public === false, 'Private storage bucket store-evidence exists (public = false)');
    check(bucket?.file_size_limit === 15728640, 'store-evidence file_size_limit is 15 MB (15728640)', `got ${bucket?.file_size_limit}`);

    // 2. Anon cannot read restaurant_store_evidence
    const anonRead = await anonClient.from('restaurant_store_evidence').select('id').limit(5);
    check(Boolean(anonRead.error) || (anonRead.data?.length ?? 0) === 0, 'Anon cannot read restaurant_store_evidence');

    // Seed an existing live restaurant at Mwenge (-6.7705, 39.2294)
    const { error: liveErr } = await serviceClient.from('restaurants').insert({
      id: liveRestId,
      owner_id: userB.id,
      name: `Mama Halima Pilau House ${suffix.slice(-4)}`,
      slug: liveRestId,
      cuisine: 'Swahili',
      address: 'Mwenge, Dar es Salaam',
      neighborhood: 'Mwenge',
      payout_phone_number: sharedPhone,
      tin_number: sharedTin,
      lat: -6.7705,
      lng: 39.2294,
      is_active: true,
      is_published: true,
      is_verified: true,
      verification_status: 'VERIFIED',
      launch_status: 'PUBLISHED',
    });
    check(!liveErr, 'Seeded live reference restaurant for duplicate checks', liveErr?.message);

    // User A creates draft with pin at (-6.77055, 39.22945) — ~7.8 m from live restaurant!
    // and copied name "Mama Halima Pilau House <suffix>" + same phone + same TIN
    const draftA = await userA.client.rpc('save_restaurant_application_draft', {
      p_application_id: null,
      p_fields: {
        owner_name: 'Applicant A',
        owner_phone: sharedPhone,
        business_name: `Mama Halima Pilau Houses ${suffix.slice(-4)}`,
        business_type: 'MAMA_LISHE',
        cuisine_type: 'Swahili',
        tin_number: sharedTin,
        latitude: -6.77055,
        longitude: 39.22945,
        landmark: 'Mwenge bus stand',
        current_step: 5,
      },
    });
    check(!draftA.error && Boolean(draftA.data?.id), 'User A created server draft with pin & business details', draftA.error?.message);
    appAId = draftA.data?.id || '';

    // User B creates another draft & uploads a storefront photo with sharedPhotoHash
    const draftB = await userB.client.rpc('save_restaurant_application_draft', {
      p_application_id: null,
      p_fields: {
        owner_name: 'Applicant B',
        owner_phone: '+255714111222',
        business_name: `Unique Bistro ${suffix}`,
        latitude: -6.81,
        longitude: 39.28,
        current_step: 5,
      },
    });
    appBId = draftB.data?.id || '';

    const evBInsert = await userB.client
      .from('restaurant_store_evidence')
      .insert({
        application_id: appBId,
        owner_user_id: userB.id,
        kind: 'STOREFRONT',
        storage_path: `${userB.id}/${appBId}/STOREFRONT/orig.jpg`,
        file_sha256: sharedPhotoHash,
        captured_lat: -6.81,
        captured_lng: 39.28,
        accuracy_m: 10,
        captured_at: new Date().toISOString(),
        live_capture: true,
      })
      .select()
      .single();
    check(!evBInsert.error, 'User B inserted baseline storefront evidence with photo hash', evBInsert.error?.message);

    // 3. Server-computed distance_from_pin_m:
    //    User A sends FAKE distance_from_pin_m = 0 and FAKE status = 'ACCEPTED',
    //    while captured_lat is 0.005 degrees (~556 m) north of the pin (-6.77055)!
    const evAStorefront = await userA.client
      .from('restaurant_store_evidence')
      .insert({
        application_id: appAId,
        owner_user_id: userA.id,
        kind: 'STOREFRONT',
        storage_path: `${userA.id}/${appAId}/STOREFRONT/copy.jpg`,
        file_sha256: sharedPhotoHash,
        captured_lat: -6.76555,
        captured_lng: 39.22945,
        accuracy_m: 12,
        captured_at: new Date().toISOString(),
        live_capture: true,
        distance_from_pin_m: 0, // FAKE VALUE — must be overwritten by server!
        status: 'ACCEPTED', // FAKE STATUS — must be forced to PENDING!
      })
      .select()
      .single();
    check(!evAStorefront.error && Boolean(evAStorefront.data?.id), 'User A inserted STOREFRONT evidence', evAStorefront.error?.message);
    const computedDist = Number(evAStorefront.data?.distance_from_pin_m ?? -1);
    check(
      computedDist > 450 && computedDist < 650,
      `Server overwrote fake distance_from_pin_m=0 with true Haversine distance (${computedDist} m)`,
      `got ${computedDist}`
    );
    check(
      evAStorefront.data?.status === 'PENDING',
      'Server ignored client-forged status=ACCEPTED and forced PENDING',
      `got ${evAStorefront.data?.status}`
    );

    // 4. Cross-user isolation: User B cannot read User A's evidence or insert onto User A's application
    const bReadA = await userB.client
      .from('restaurant_store_evidence')
      .select('id, storage_path')
      .eq('application_id', appAId);
    check(!bReadA.error && (bReadA.data?.length ?? 0) === 0, 'User B cannot read User A store evidence (RLS returns 0 rows)', `rows=${bReadA.data?.length}`);

    const bInsertIntoA = await userB.client
      .from('restaurant_store_evidence')
      .insert({
        application_id: appAId,
        owner_user_id: userB.id,
        kind: 'KITCHEN',
        storage_path: `${userB.id}/${appAId}/KITCHEN/hijack.jpg`,
      });
    check(Boolean(bInsertIntoA.error), 'User B cannot insert store evidence onto User A application', bInsertIntoA.error?.message);

    // 5. Non-admin cannot call check_application_duplicates
    const userDupCheck = await userA.client.rpc('check_application_duplicates', {
      p_application_id: appAId,
    });
    check(
      Boolean(userDupCheck.error) && /403|Forbidden/i.test(userDupCheck.error?.message || ''),
      'Non-admin calling check_application_duplicates gets 403 Forbidden',
      userDupCheck.error?.message
    );

    // 6. Admin calls check_application_duplicates -> flags copied name, reused hash, phone, TIN, nearby pin (<=30m)
    const adminDupCheck = await admin.client.rpc('check_application_duplicates', {
      p_application_id: appAId,
    });
    check(!adminDupCheck.error, 'Admin ran check_application_duplicates cleanly', adminDupCheck.error?.message);
    const flags: any[] = adminDupCheck.data?.flags || [];
    const flagTypes = new Set(flags.map((f) => f.type));
    check(flagTypes.has('SIMILAR_BUSINESS_NAME'), 'Duplicate check flagged copied/similar live restaurant name (pg_trgm > 0.6)', JSON.stringify(flags));
    check(flagTypes.has('REUSED_PHOTO_HASH'), 'Duplicate check flagged reused photo SHA-256 hash', JSON.stringify(flags));
    check(flagTypes.has('DUPLICATE_PHONE'), 'Duplicate check flagged matching phone number');
    check(flagTypes.has('DUPLICATE_TIN'), 'Duplicate check flagged matching TIN number');
    check(flagTypes.has('NEARBY_PIN_30M'), 'Duplicate check flagged pin within 30 m of existing live restaurant');

    // Verify flags stored on application and application was NOT auto-rejected
    const { data: appAfterCheck } = await serviceClient
      .from('restaurant_applications')
      .select('status, duplicate_flags, duplicate_checked_at')
      .eq('id', appAId)
      .single();
    check(appAfterCheck?.status === 'DRAFT', 'Duplicate flags do NOT auto-reject the application', `status=${appAfterCheck?.status}`);
    check(Array.isArray(appAfterCheck?.duplicate_flags) && appAfterCheck.duplicate_flags.length >= 5, 'Duplicate flags persisted on restaurant_applications');

    // 7. Kitchen verified badge requires ALL 3 (STOREFRONT + KITCHEN + VIDEO) ACCEPTED by admin (AAL2)
    // Link liveRestId's evidence directly for a clean verification check
    await upgradeToAal2(admin.client);

    const { data: evKitchen } = await userA.client
      .from('restaurant_store_evidence')
      .insert({
        application_id: appAId,
        owner_user_id: userA.id,
        kind: 'KITCHEN',
        storage_path: `${userA.id}/${appAId}/KITCHEN/k.jpg`,
        captured_lat: -6.77055,
        captured_lng: 39.22945,
        live_capture: true,
      })
      .select()
      .single();

    const { data: evVideo } = await userA.client
      .from('restaurant_store_evidence')
      .insert({
        application_id: appAId,
        owner_user_id: userA.id,
        kind: 'VIDEO',
        storage_path: `${userA.id}/${appAId}/VIDEO/walk.mp4`,
        duration_seconds: 32,
        captured_lat: -6.77055,
        captured_lng: 39.22945,
        live_capture: true,
      })
      .select()
      .single();

    // Link all 3 evidence rows to liveRestId so we can test public verification RPC
    await serviceClient
      .from('restaurant_store_evidence')
      .update({ restaurant_id: liveRestId })
      .eq('application_id', appAId);

    // Accept ONLY storefront + kitchen (no video yet)
    const rev1 = await admin.client.rpc('review_restaurant_store_evidence', {
      p_evidence_id: evAStorefront.data!.id,
      p_decision: 'ACCEPTED',
    });
    const rev2 = await admin.client.rpc('review_restaurant_store_evidence', {
      p_evidence_id: evKitchen!.id,
      p_decision: 'ACCEPTED',
    });
    check(!rev1.error && !rev2.error, 'Admin AAL2 accepted STOREFRONT and KITCHEN photos', rev1.error?.message || rev2.error?.message);

    const pubBeforeVideo = await anonClient.rpc('get_public_restaurant_verification', {
      p_restaurant_id: liveRestId,
    });
    check(
      !pubBeforeVideo.error && pubBeforeVideo.data?.kitchen_verified === false,
      'Public kitchen_verified stays FALSE when video is not yet ACCEPTED',
      JSON.stringify(pubBeforeVideo.data)
    );

    // Now accept VIDEO -> kitchen_verified becomes TRUE
    const rev3 = await admin.client.rpc('review_restaurant_store_evidence', {
      p_evidence_id: evVideo!.id,
      p_decision: 'ACCEPTED',
    });
    check(!rev3.error && rev3.data?.kitchen_verified === true, 'Admin AAL2 accepting VIDEO activates kitchen_verified = true', rev3.error?.message);

    const pubAfterVideo = await anonClient.rpc('get_public_restaurant_verification', {
      p_restaurant_id: liveRestId,
    });
    const pubJson = JSON.stringify(pubAfterVideo.data || {});
    check(pubAfterVideo.data?.kitchen_verified === true, 'Public get_public_restaurant_verification returns kitchen_verified = true');
    check(!pubJson.includes(sharedPhone) && !pubJson.includes('phone'), 'Public verification response contains ZERO phone numbers', pubJson);
    check(!pubJson.includes('store-evidence') && !pubJson.includes('copy.jpg'), 'Public verification response exposes ZERO private store-evidence paths', pubJson);
  } finally {
    if (appAId) {
      await serviceClient.from('restaurant_store_evidence').delete().eq('application_id', appAId);
      await serviceClient.from('restaurant_applications').delete().eq('id', appAId);
    }
    if (appBId) {
      await serviceClient.from('restaurant_store_evidence').delete().eq('application_id', appBId);
      await serviceClient.from('restaurant_applications').delete().eq('id', appBId);
    }
    await serviceClient.from('restaurants').delete().eq('id', liveRestId);
    await serviceClient.auth.admin.deleteUser(userA.id);
    await serviceClient.auth.admin.deleteUser(userB.id);
    await serviceClient.auth.admin.deleteUser(admin.id);
  }

  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
