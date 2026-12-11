/**
 * Prompt 37 — PWA, Web Push Subscriptions, Support Contact & Ticket Integration Test.
 * Production guard: strictly refuses to run against rrebkpeumvqffuwtqvje.
 */
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const PROD_REF = 'rrebkpeumvqffuwtqvje';
const SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';

if (SUPABASE_URL.includes(PROD_REF)) {
  throw new Error('PRODUCTION GUARD: Refusing to run test-pwa-web-push against production.');
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function createAndSignIn(email: string, password: string, role = 'CUSTOMER') {
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: email.split('@')[0], role },
  });
  if (createErr) throw createErr;
  const userId = created.user.id;
  await admin.from('profiles').update({ role }).eq('id', userId);

  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error: signErr } = await client.auth.signInWithPassword({ email, password });
  if (signErr) throw signErr;
  return { userId, client };
}

async function main() {
  const suffix = Date.now();
  const root = path.resolve(__dirname, '..');

  // 1. Static PWA assets & manifest checks
  const manifestPath = path.join(root, 'public', 'manifest.webmanifest');
  const swPath = path.join(root, 'public', 'sw.js');
  const offlinePath = path.join(root, 'public', 'offline.html');
  assert.ok(fs.existsSync(manifestPath), 'manifest.webmanifest must exist');
  assert.ok(fs.existsSync(swPath), 'sw.js must exist');
  assert.ok(fs.existsSync(offlinePath), 'offline.html must exist');

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.short_name, 'MloHub');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.theme_color, '#FF541F');
  assert.ok(
    Array.isArray(manifest.icons) &&
      manifest.icons.some((i: any) => i.sizes === '192x192') &&
      manifest.icons.some((i: any) => i.sizes === '512x512'),
    'Manifest must include 192x192 and 512x512 icons'
  );
  for (const icon of manifest.icons) {
    const iconFile = path.join(root, 'public', icon.src.replace(/^\//, ''));
    assert.ok(fs.existsSync(iconFile) && fs.statSync(iconFile).size > 1000, `Icon exists: ${icon.src}`);
  }
  const offlineHtml = fs.readFileSync(offlinePath, 'utf8');
  assert.ok(offlineHtml.includes('Hakuna mtandao') && offlineHtml.includes('offline'), 'Offline page must be bilingual SW + EN');
  console.log('✓ 1. PWA manifest, 192/512 icons, sw.js, and bilingual offline.html verified');

  // 2. VAPID key generator works and emits valid base64url P-256 keys
  const vapidOut = execSync('npx tsx scripts/generate-vapid-keys.ts', { cwd: root, encoding: 'utf8' });
  const pubMatch = vapidOut.match(/VAPID_PUBLIC_KEY="([A-Za-z0-9_-]+)"/);
  const privMatch = vapidOut.match(/VAPID_PRIVATE_KEY="([A-Za-z0-9_-]+)"/);
  assert.ok(pubMatch && pubMatch[1].length >= 80, 'VAPID public key must be valid base64url uncompressed P-256 point');
  assert.ok(privMatch && privMatch[1].length >= 40, 'VAPID private key must be valid base64url 32-byte scalar');
  console.log('✓ 2. scripts/generate-vapid-keys.ts produces valid P-256 VAPID keypair');

  // 3. RLS on web_push_subscriptions: own rows only
  const userA = await createAndSignIn(`pwa-a-${suffix}@test.mlohub.local`, 'TestPass123!');
  const userB = await createAndSignIn(`pwa-b-${suffix}@test.mlohub.local`, 'TestPass123!');
  const endpointA = `https://fcm.googleapis.com/fcm/send/test-${suffix}`;

  const { error: insErr } = await userA.client.from('web_push_subscriptions').insert({
    user_id: userA.userId,
    endpoint: endpointA,
    keys: { p256dh: 'BTestKeyP256dhValue123456', auth: 'TestAuthSecret123' },
    user_agent: 'Android Chrome Test',
  });
  assert.equal(insErr, null, `User A should insert own web push subscription: ${insErr?.message}`);

  const { data: aRead } = await userA.client.from('web_push_subscriptions').select('*');
  assert.equal(aRead?.length, 1, 'User A should read own subscription');

  const { data: bRead } = await userB.client.from('web_push_subscriptions').select('*');
  assert.equal(bRead?.length, 0, 'User B MUST NOT read User A subscription');

  const { error: bFakeInsert } = await userB.client.from('web_push_subscriptions').insert({
    user_id: userA.userId,
    endpoint: `https://fcm.googleapis.com/fcm/send/spoof-${suffix}`,
    keys: { p256dh: 'SpoofKey', auth: 'SpoofAuth' },
  });
  assert.ok(bFakeInsert, 'User B MUST NOT insert subscription for User A');
  console.log('✓ 3. web_push_subscriptions RLS enforces strict own-rows-only isolation');

  // 4. Support contact in platform settings -> get_public_platform_switches().support_contact
  const { error: nonAdminContactErr } = await userA.client.rpc('update_support_contact_secure', {
    p_support_phone: '+255712000111',
    p_support_whatsapp: '+255712000111',
    p_reason: 'Unauthorized customer attempt',
  });
  assert.ok(nonAdminContactErr, 'Non-admin MUST be refused update_support_contact_secure');

  await admin
    .from('platform_operational_settings')
    .update({ support_phone: '+255711223344', support_whatsapp: '+255711223355' })
    .eq('id', true);

  const { data: switchesData, error: swErr } = await userA.client.rpc('get_public_platform_switches');
  assert.equal(swErr, null, `get_public_platform_switches failed: ${swErr?.message}`);
  assert.equal(switchesData.support_contact.phone, '+255711223344');
  assert.equal(switchesData.support_contact.whatsapp, '+255711223355');

  // Clear support contact so fallback mode works cleanly
  await admin
    .from('platform_operational_settings')
    .update({ support_phone: '', support_whatsapp: '' })
    .eq('id', true);
  const { data: emptySwitches } = await userA.client.rpc('get_public_platform_switches');
  assert.equal(emptySwitches.support_contact.phone, '');
  assert.equal(emptySwitches.support_contact.whatsapp, '');
  console.log('✓ 4. Support phone & WhatsApp stored in platform settings and exposed via get_public_platform_switches()');

  // 5. In-app support tickets fallback + RLS
  const { data: ticketRes, error: ticketErr } = await userA.client.rpc('create_support_ticket_secure', {
    p_subject: 'Need help with my order',
    p_message: 'Testing in-app support message when phone/WhatsApp are empty.',
    p_order_id: null,
    p_contact_info: '+255700112233',
  });
  assert.equal(ticketErr, null, `create_support_ticket_secure failed: ${ticketErr?.message}`);
  const ticketId = ticketRes?.ticket_id;
  assert.ok(ticketId, 'Support ticket id must be returned');

  const { data: aTickets } = await userA.client.from('support_tickets').select('*').eq('id', ticketId);
  assert.equal(aTickets?.length, 1, 'User A can read own support ticket');

  const { data: bTickets } = await userB.client.from('support_tickets').select('*').eq('id', ticketId);
  assert.equal(bTickets?.length, 0, 'User B MUST NOT read User A support ticket');
  console.log('✓ 5. create_support_ticket_secure creates admin support ticket with strict RLS');

  // Cleanup test users
  await admin.auth.admin.deleteUser(userA.userId);
  await admin.auth.admin.deleteUser(userB.userId);
  console.log('\nALL PROMPT 37 DB/PWA/WEB-PUSH CHECKS PASSED!');
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
