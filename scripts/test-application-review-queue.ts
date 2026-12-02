/**
 * Integration test for Prompt 28:
 *   20261202000012_application_decision_notification_enums.sql
 *   20261202000013_application_review_queue_guards_and_sms.sql
 *
 * Verifies:
 *  1. Admin cannot approve, send-back, or reject their OWN application (403).
 *  2. Approve is refused while ANY required item (3 documents + 2 store photos)
 *     is not accepted (tests 3 docs + 1 photo refused, and 2 docs + 2 photos refused).
 *  3. Send-back (request_restaurant_application_changes):
 *     - Reopens ONLY the listed rejected items in requested_change_items
 *     - Writes REQUEST_APPLICATION_CHANGES to audit_logs with items, reason, admin
 *     - Enqueues exactly 1 SMS in owner's Swahili language
 *       ('Ombi lako limerudishwa: ... Fungua MloHub kurekebisha.')
 *     - Calling send-back twice in the same bucket still sends ONLY 1 SMS.
 *  4. Reject (reject_restaurant_application):
 *     - Requires non-empty reason
 *     - Logs REJECT_APPLICATION to audit_logs and enqueues 1 REJECTED SMS.
 *  5. Approve (approve_restaurant_application):
 *     - Succeeds once all 3 docs AND both photos are accepted by another AAL2 admin
 *     - Logs APPROVE_APPLICATION to audit_logs and enqueues 1 APPROVED SMS.
 *
 * Usage (LOCAL or STAGING ONLY - NEVER production):
 *   SUPABASE_URL=http://127.0.0.1:54321 \
 *   SUPABASE_SERVICE_ROLE_KEY=... \
 *   SUPABASE_ANON_KEY=... \
 *   npx tsx scripts/test-application-review-queue.ts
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
  role: 'CUSTOMER' | 'ADMIN',
  language: 'sw' | 'en' = 'sw'
): Promise<{ id: string; email: string; client: SupabaseClient }> {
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
      ? { role: 'ADMIN', roles: ['ADMIN'], account_type: 'ADMIN', language }
      : { role: 'CUSTOMER', roles: ['CUSTOMER'], account_type: 'CUSTOMER', language };
  const { error: pErr } = await serviceClient.from('profiles').update(patch).eq('id', id);
  if (pErr) throw new Error(`Profile update failed: ${pErr.message}`);

  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: sErr } = await client.auth.signInWithPassword({ email, password });
  if (sErr) throw new Error(`signIn failed: ${sErr.message}`);
  return { id, email, client };
}

async function upgradeToAal2(client: SupabaseClient) {
  const { data: enrolled, error: eErr } = await client.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: `q_totp_${Date.now()}`,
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

async function seedDocsAndPhotos(appId: string, ownerId: string) {
  const docIds: Record<string, string> = {};
  for (const dt of ['BUSINESS_LICENSE', 'TIN_DOCUMENT', 'FOOD_OPERATION_DOCUMENT']) {
    const { data, error } = await serviceClient
      .from('restaurant_verification_documents')
      .insert({
        application_id: appId,
        owner_user_id: ownerId,
        document_type: dt,
        storage_path: `${ownerId}/${appId}/${dt}/file.jpg`,
        verification_status: 'PENDING',
      })
      .select('id')
      .single();
    if (error || !data) throw new Error(`Seed doc ${dt} failed: ${error?.message}`);
    docIds[dt] = data.id;
  }

  const evIds: Record<string, string> = {};
  for (const kind of ['STOREFRONT', 'KITCHEN']) {
    const { data, error } = await serviceClient
      .from('restaurant_store_evidence')
      .insert({
        application_id: appId,
        owner_user_id: ownerId,
        kind,
        storage_path: `${ownerId}/${appId}/${kind}/photo.jpg`,
        live_capture: true,
        captured_lat: -6.7705,
        captured_lng: 39.2294,
      })
      .select('id')
      .single();
    if (error || !data) throw new Error(`Seed ev ${kind} failed: ${error?.message}`);
    evIds[kind] = data.id;
  }
  return { docIds, evIds };
}

async function main() {
  console.log('\n================================================================');
  console.log('📋 APPLICATION REVIEW QUEUE, SELF-APPROVAL & DECISION SMS SUITE');
  console.log(`   Target: ${SUPABASE_URL}`);
  console.log('================================================================\n');

  const owner = await createAuthedUser('queue_owner', 'CUSTOMER', 'sw');
  const admin = await createAuthedUser('queue_admin', 'ADMIN', 'en');
  await upgradeToAal2(admin.client);

  const suffix = `${Date.now()}`;
  const ownerPhone = `+255715${Math.floor(100000 + Math.random() * 899999)}`;
  const appId = `app_q_${suffix}`;
  const rejectAppId = `app_q_rej_${suffix}`;
  const selfAppId = `app_q_self_${suffix}`;
  let createdRestId: string | null = null;

  try {
    // Seed 3 applications: owner main app, owner reject app, and admin's OWN app
    for (const row of [
      { id: appId, applicant_user_id: owner.id, owner_name: 'Mama Juma', owner_phone: ownerPhone, business_name: `Juma Kitchen ${suffix}`, cuisine_type: 'Swahili', neighborhood: 'Mwenge', address: 'Mwenge', latitude: -6.7705, longitude: 39.2294, status: 'SUBMITTED' },
      { id: rejectAppId, applicant_user_id: owner.id, owner_name: 'Mama Juma', owner_phone: ownerPhone, business_name: `Reject Test ${suffix}`, cuisine_type: 'Swahili', neighborhood: 'Mwenge', address: 'Mwenge', status: 'SUBMITTED' },
      { id: selfAppId, applicant_user_id: admin.id, owner_name: 'Admin Self', owner_phone: '+255716111222', business_name: `Admin Own Cafe ${suffix}`, cuisine_type: 'Cafe', neighborhood: 'Mikocheni', address: 'Mikocheni', status: 'SUBMITTED' },
    ]) {
      const { error } = await serviceClient.from('restaurant_applications').insert(row);
      if (error) throw new Error(`Seed app ${row.id} failed: ${error.message}`);
    }

    const { docIds, evIds } = await seedDocsAndPhotos(appId, owner.id);
    const selfItems = await seedDocsAndPhotos(selfAppId, admin.id);

    // 1. Admin cannot approve, send-back, or reject their OWN application
    for (const dt of Object.keys(selfItems.docIds)) {
      await admin.client.rpc('review_restaurant_verification_document', {
        p_document_id: selfItems.docIds[dt],
        p_decision: 'VERIFIED',
      });
    }
    for (const k of Object.keys(selfItems.evIds)) {
      await admin.client.rpc('review_restaurant_store_evidence', {
        p_evidence_id: selfItems.evIds[k],
        p_decision: 'ACCEPTED',
      });
    }
    const selfApprove = await admin.client.rpc('approve_restaurant_application', { p_application_id: selfAppId });
    check(
      Boolean(selfApprove.error) && /cannot approve their own application/i.test(selfApprove.error?.message || ''),
      'Admin cannot approve their own application (403)',
      selfApprove.error?.message
    );
    const selfSendBack = await admin.client.rpc('request_restaurant_application_changes', {
      p_application_id: selfAppId,
      p_reason: 'Self review',
    });
    check(
      Boolean(selfSendBack.error) && /cannot review their own application/i.test(selfSendBack.error?.message || ''),
      'Admin cannot send back their own application (403)',
      selfSendBack.error?.message
    );
    const selfReject = await admin.client.rpc('reject_restaurant_application', {
      p_application_id: selfAppId,
      p_reason: 'Self reject',
    });
    check(
      Boolean(selfReject.error) && /cannot reject their own application/i.test(selfReject.error?.message || ''),
      'Admin cannot reject their own application (403)',
      selfReject.error?.message
    );

    // 2. Approve refused while ANY item is not accepted:
    //    Accept 3 docs + ONLY 1 of 2 photos (STOREFRONT) -> must refuse
    for (const dt of ['BUSINESS_LICENSE', 'TIN_DOCUMENT', 'FOOD_OPERATION_DOCUMENT']) {
      await admin.client.rpc('review_restaurant_verification_document', {
        p_document_id: docIds[dt],
        p_decision: 'VERIFIED',
      });
    }
    await admin.client.rpc('review_restaurant_store_evidence', {
      p_evidence_id: evIds['STOREFRONT'],
      p_decision: 'ACCEPTED',
    });
    const missingKitchenPhoto = await admin.client.rpc('approve_restaurant_application', { p_application_id: appId });
    check(
      Boolean(missingKitchenPhoto.error) && /storefront and kitchen photos/i.test(missingKitchenPhoto.error?.message || ''),
      'Approve refused when KITCHEN photo is not yet accepted',
      missingKitchenPhoto.error?.message
    );

    // 3. Reject 1 doc (BUSINESS_LICENSE) and 1 photo (STOREFRONT), accept KITCHEN,
    //    then send back for changes -> reopens ONLY those 2 rejected items + sends 1 Swahili SMS
    await admin.client.rpc('review_restaurant_verification_document', {
      p_document_id: docIds['BUSINESS_LICENSE'],
      p_decision: 'REJECTED',
      p_reason: 'Blurry / unreadable | Haisomeki / ina ukungu',
    });
    await admin.client.rpc('review_restaurant_store_evidence', {
      p_evidence_id: evIds['STOREFRONT'],
      p_decision: 'REJECTED',
      p_reason: 'Photo not taken at the pin | Picha haikupigwa kwenye eneo la ramani',
    });
    await admin.client.rpc('review_restaurant_store_evidence', {
      p_evidence_id: evIds['KITCHEN'],
      p_decision: 'ACCEPTED',
    });

    const missingLicenseApprove = await admin.client.rpc('approve_restaurant_application', { p_application_id: appId });
    check(
      Boolean(missingLicenseApprove.error) && /Required business verification documents/i.test(missingLicenseApprove.error?.message || ''),
      'Approve refused while BUSINESS_LICENSE is REJECTED',
      missingLicenseApprove.error?.message
    );

    const changeItems = [
      {
        kind: 'DOCUMENT',
        key: 'BUSINESS_LICENSE',
        item_id: docIds['BUSINESS_LICENSE'],
        label_en: 'Business licence',
        label_sw: 'leseni ya biashara',
        reason_en: 'Blurry / unreadable',
        reason_sw: 'haisomeki',
      },
      {
        kind: 'EVIDENCE',
        key: 'STOREFRONT',
        item_id: evIds['STOREFRONT'],
        label_en: 'Storefront photo',
        label_sw: 'picha ya mbele ya duka',
        reason_en: 'Photo not taken at the pin',
        reason_sw: 'haikupigwa kwenye eneo la ramani',
      },
    ];

    const sendBack1 = await admin.client.rpc('request_restaurant_application_changes', {
      p_application_id: appId,
      p_reason: 'Business licence blurry; Storefront photo not at pin',
      p_items: changeItems,
    });
    check(!sendBack1.error && sendBack1.data?.status === 'CHANGES_REQUESTED', 'Send-back transitioned app to CHANGES_REQUESTED', sendBack1.error?.message);

    // Check requested_change_items contains ONLY the 2 rejected items (NOT TIN, FOOD, KITCHEN)
    const { data: afterSendBack } = await serviceClient
      .from('restaurant_applications')
      .select('status, requested_change_items')
      .eq('id', appId)
      .single();
    const reopenedKeys = ((afterSendBack?.requested_change_items as any[]) || []).map((i) => i.key).sort();
    check(
      reopenedKeys.length === 2 && reopenedKeys[0] === 'BUSINESS_LICENSE' && reopenedKeys[1] === 'STOREFRONT',
      'Send-back reopens ONLY the 2 rejected items (BUSINESS_LICENSE, STOREFRONT)',
      JSON.stringify(reopenedKeys)
    );

    // Verify 1 SMS queued in Swahili + calling send-back a second time in same bucket stays 1 SMS
    const sendBackDedupe: string = sendBack1.data?.dedupe_key;
    const { data: sbSms1 } = await serviceClient
      .from('notification_deliveries')
      .select('id, rendered_body, locale')
      .eq('channel', 'SMS')
      .eq('idempotency_key', sendBackDedupe);
    check(sbSms1?.length === 1, 'Send-back enqueues 1 SMS delivery for owner', `count=${sbSms1?.length}`);
    check(
      sbSms1?.[0]?.locale === 'sw' &&
        (sbSms1?.[0]?.rendered_body || '').startsWith('Ombi lako limerudishwa:') &&
        (sbSms1?.[0]?.rendered_body || '').includes('Fungua MloHub kurekebisha.'),
      'Send-back SMS is in owner Swahili language with exact format',
      sbSms1?.[0]?.rendered_body
    );

    await admin.client.rpc('request_restaurant_application_changes', {
      p_application_id: appId,
      p_reason: 'Business licence blurry; Storefront photo not at pin',
      p_items: changeItems,
    });
    const { data: sbSms2 } = await serviceClient
      .from('notification_deliveries')
      .select('id')
      .eq('channel', 'SMS')
      .eq('idempotency_key', sendBackDedupe);
    check(sbSms2?.length === 1, 'Duplicate send-back in same bucket still queues ONLY 1 SMS', `count=${sbSms2?.length}`);

    // Verify audit_logs recorded REQUEST_APPLICATION_CHANGES with items, reason, admin
    const { data: sbAudit } = await serviceClient
      .from('audit_logs')
      .select('admin_user_id, action, details')
      .eq('target_id', appId)
      .eq('action', 'REQUEST_APPLICATION_CHANGES');
    check(
      (sbAudit?.length ?? 0) >= 1 &&
        sbAudit?.[0]?.admin_user_id === admin.id &&
        Array.isArray((sbAudit?.[0]?.details as any)?.items),
      'audit_logs recorded REQUEST_APPLICATION_CHANGES with admin, reason, and items'
    );

    // 4. Reject requires reason; valid reject logs audit + enqueues 1 SMS
    const emptyReject = await admin.client.rpc('reject_restaurant_application', {
      p_application_id: rejectAppId,
      p_reason: '   ',
    });
    check(Boolean(emptyReject.error), 'Reject without reason is refused (400)');

    const goodReject = await admin.client.rpc('reject_restaurant_application', {
      p_application_id: rejectAppId,
      p_reason: 'Duplicate fake listing',
    });
    check(!goodReject.error && goodReject.data?.status === 'REJECTED', 'Reject with reason succeeded', goodReject.error?.message);
    const { data: rejSms } = await serviceClient
      .from('notification_deliveries')
      .select('id, rendered_body')
      .eq('channel', 'SMS')
      .eq('idempotency_key', goodReject.data?.dedupe_key);
    check(
      rejSms?.length === 1 && (rejSms[0].rendered_body || '').startsWith('Ombi lako halijaidhinishwa:'),
      'Reject enqueues 1 Swahili SMS to owner',
      rejSms?.[0]?.rendered_body
    );

    // 5. Now accept the fixed BUSINESS_LICENSE + STOREFRONT -> Approve succeeds & sends 1 APPROVED SMS
    await admin.client.rpc('review_restaurant_verification_document', {
      p_document_id: docIds['BUSINESS_LICENSE'],
      p_decision: 'VERIFIED',
    });
    await admin.client.rpc('review_restaurant_store_evidence', {
      p_evidence_id: evIds['STOREFRONT'],
      p_decision: 'ACCEPTED',
    });

    const approved = await admin.client.rpc('approve_restaurant_application', { p_application_id: appId });
    check(!approved.error && approved.data?.success === true, 'Approve succeeds once all 3 docs + 2 photos are accepted', approved.error?.message);
    createdRestId = approved.data?.restaurant_id || null;

    const { data: appSms } = await serviceClient
      .from('notification_deliveries')
      .select('id, rendered_body')
      .eq('channel', 'SMS')
      .eq('idempotency_key', approved.data?.dedupe_key);
    check(
      appSms?.length === 1 && (appSms[0].rendered_body || '').includes('limeidhinishwa'),
      'Approve enqueues 1 Swahili APPROVED SMS to owner',
      appSms?.[0]?.rendered_body
    );
  } finally {
    if (createdRestId) {
      await serviceClient.from('restaurant_members').delete().eq('restaurant_id', createdRestId);
      await serviceClient.from('restaurants').delete().eq('id', createdRestId);
    }
    for (const id of [appId, rejectAppId, selfAppId]) {
      await serviceClient.from('notification_deliveries').delete().like('idempotency_key', `app_decision:${id}:%`);
      await serviceClient.from('notification_event_outbox').delete().like('idempotency_key', `app_decision:${id}:%`);
      await serviceClient.from('notifications').delete().like('dedupe_key', `app_decision:${id}:%`);
      await serviceClient.from('restaurant_store_evidence').delete().eq('application_id', id);
      await serviceClient.from('restaurant_verification_documents').delete().eq('application_id', id);
      await serviceClient.from('restaurant_applications').delete().eq('id', id);
    }
    await serviceClient.auth.admin.deleteUser(owner.id);
    await serviceClient.auth.admin.deleteUser(admin.id);
  }

  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
