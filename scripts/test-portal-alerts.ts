import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  amountToEnglishWords,
  amountToSwahiliWords,
  buildNewOrderVoiceLine,
} from '../utils/spokenAmount';

const PRODUCTION_REF = 'rrebkpeumvqffuwtqvje';

function enforceNonProductionGuard(url: string) {
  if (!url) {
    console.error('❌ SUPABASE_URL is empty. Aborting.');
    process.exit(1);
  }
  const lower = url.toLowerCase();
  if (lower.includes(PRODUCTION_REF)) {
    console.error(`🛑 SAFETY GUARD: Refusing to run against production (${PRODUCTION_REF}).`);
    process.exit(1);
  }
  try {
    const prodPath = path.resolve(__dirname, '../config/production-public.json');
    if (fs.existsSync(prodPath)) {
      const prodCfg = JSON.parse(fs.readFileSync(prodPath, 'utf-8'));
      const prodUrl = (prodCfg?.supabaseUrl || '').toLowerCase();
      if (prodUrl && lower.includes(prodUrl.replace(/^https?:\/\//, ''))) {
        console.error(`🛑 SAFETY GUARD: Target URL matches config/production-public.json.`);
        process.exit(1);
      }
    }
  } catch {
    // ignore
  }
}

let passed = 0;
function assert(cond: boolean, label: string) {
  if (!cond) {
    console.error(`  ✗ FAIL: ${label}`);
    throw new Error(`Assertion failed: ${label}`);
  }
  passed++;
  console.log(`  ✓ ${label}`);
}

function testPureBehavior() {
  console.log('--- PART 1: Spoken Amount, Voice Privacy & Audio Assets ---');

  const sw12k = buildNewOrderVoiceLine(12000, 'sw', 1);
  assert(sw12k === 'Agizo jipya, elfu kumi na mbili', `SW 12,000 voice line: "${sw12k}"`);

  const en12k = buildNewOrderVoiceLine(12000, 'en', 1);
  assert(en12k === 'New order, twelve thousand shillings', `EN 12,000 voice line: "${en12k}"`);

  const sw15500 = amountToSwahiliWords(15500);
  assert(sw15500 === 'elfu kumi na tano na mia tano', `SW 15,500 words: "${sw15500}"`);

  const en25500 = amountToEnglishWords(25500);
  assert(en25500 === 'twenty five thousand five hundred', `EN 25,500 words: "${en25500}"`);

  const swMulti = buildNewOrderVoiceLine(8000, 'sw', 3);
  assert(swMulti === 'Maagizo 3 mapya, elfu nane', `SW multi-order voice line: "${swMulti}"`);

  const enMulti = buildNewOrderVoiceLine(8000, 'en', 3);
  assert(enMulti === '3 new orders, eight thousand shillings', `EN multi-order voice line: "${enMulti}"`);

  // Verify WAV sound assets are valid RIFF/WAVE PCM headers
  for (const fileName of ['new-order-chime.wav', 'shift-test-chime.wav']) {
    const filePath = path.resolve(__dirname, '../assets/sounds', fileName);
    const buf = fs.readFileSync(filePath);
    assert(
      buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE' && buf.length > 20000,
      `Valid PCM WAV asset ${fileName} (${buf.length} bytes)`
    );
  }
}

async function testDatabasePushAndSmsFallback() {
  console.log('\n--- PART 2: Local DB Push Recipients (VIEW_ORDERS / is_active) & 3-Min Ignored SMS ---');

  const supabaseUrl = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  enforceNonProductionGuard(supabaseUrl);

  if (!serviceRoleKey) {
    console.error('❌ Missing SUPABASE_SERVICE_ROLE_KEY');
    process.exit(1);
  }
  console.log(`Target URL: ${supabaseUrl}\n`);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const suffix = crypto.randomBytes(4).toString('hex');
  const pass = 'TestPassword123!@#';

  const makeUser = async (tag: string, role: string, phone: string, lang: 'en' | 'sw' = 'sw') => {
    const email = `alert_${tag}_${suffix}@mlohub.test`;
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: pass,
      email_confirm: true,
      user_metadata: { full_name: `Alert ${tag}`, phone, role },
    });
    if (error || !data.user) throw new Error(`Create ${tag} failed: ${error?.message}`);
    const { error: pe } = await admin.from('profiles').upsert({
      id: data.user.id,
      email,
      full_name: `Alert ${tag}`,
      phone,
      role,
      roles: [role],
      is_phone_verified: true,
      language: lang,
    });
    if (pe) throw new Error(`Profile upsert ${tag} failed: ${pe.message}`);
    return data.user.id;
  };

  const randPhone = (prefix: string) => `+255${prefix}${Math.floor(1000000 + Math.random() * 9000000)}`;
  const ownerId = await makeUser('owner', 'RESTAURANT_OWNER', randPhone('71'), 'sw');
  const staffActiveId = await makeUser('staff_active', 'CUSTOMER', randPhone('75'), 'en');
  const staffInactiveId = await makeUser('staff_inactive', 'CUSTOMER', randPhone('76'), 'sw');
  const custId = await makeUser('cust', 'CUSTOMER', randPhone('78'), 'sw');

  const restId = `rest_alert_${suffix}`;
  const branchId = crypto.randomUUID();

  const { error: rErr } = await admin.from('restaurants').insert({
    id: restId,
    name: `Alert Test Kitchen ${suffix}`,
    slug: `alert-test-kitchen-${suffix}`,
    cuisine: 'Swahili',
    address: 'Mikocheni, Dar es Salaam',
    owner_id: ownerId,
    is_active: true,
    is_verified: true,
    verification_status: 'VERIFIED',
    is_open: true,
  });
  if (rErr) throw new Error(`Restaurant insert failed: ${rErr.message}`);

  const { error: bErr } = await admin.from('restaurant_branches').insert({
    id: branchId,
    restaurant_id: restId,
    name: 'Main Branch',
    address: 'Mikocheni',
    region: 'Dar es Salaam',
    phone: randPhone('71'),
    is_active: true,
  });
  if (bErr) throw new Error(`Branch insert failed: ${bErr.message}`);

  // 1 active OWNER, 1 active STAFF (VIEW_ORDERS), 1 INACTIVE member (is_active=false)
  const { error: mErr } = await admin.from('restaurant_members').insert([
    {
      user_id: ownerId,
      restaurant_id: restId,
      role: 'OWNER',
      permissions: ['ALL'],
      is_primary_owner: true,
      is_active: true,
      status: 'ACTIVE',
    },
    {
      user_id: staffActiveId,
      restaurant_id: restId,
      role: 'STAFF',
      permissions: ['VIEW_ORDERS'],
      is_primary_owner: false,
      is_active: true,
      status: 'ACTIVE',
    },
    {
      user_id: staffInactiveId,
      restaurant_id: restId,
      role: 'MANAGER',
      permissions: ['ALL', 'VIEW_ORDERS'],
      is_primary_owner: false,
      is_active: false,
      status: 'ACTIVE',
    },
  ]);
  if (mErr) throw new Error(`Members insert failed: ${mErr.message}`);

  // Create 3 orders:
  // (1) Paid 4 minutes ago, still PENDING -> MUST appear in ignored SMS RPC
  // (2) Paid 30 seconds ago, still PENDING -> must NOT appear yet
  // (3) Paid 5 minutes ago, already ACCEPTED -> must NOT appear
  const orderOldId = `ord_old_${suffix}`;
  const orderFreshId = `ord_fresh_${suffix}`;
  const orderAccId = `ord_acc_${suffix}`;
  const fourMinAgo = new Date(Date.now() - 4 * 60 * 1000).toISOString();
  const thirtySecAgo = new Date(Date.now() - 30 * 1000).toISOString();
  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();

  const { error: oErr } = await admin.from('orders').insert([
    {
      id: orderOldId,
      order_number: `MLO-OLD-${suffix.toUpperCase()}`,
      user_id: custId,
      restaurant_id: restId,
      branch_id: branchId,
      status: 'PENDING',
      payment_status: 'SUCCESS',
      subtotal_tzs: 12000,
      service_fee_tzs: 500,
      delivery_fee_tzs: 0,
      total_tzs: 12500,
      dining_option: 'Delivery',
    },
    {
      id: orderFreshId,
      order_number: `MLO-NEW-${suffix.toUpperCase()}`,
      user_id: custId,
      restaurant_id: restId,
      branch_id: branchId,
      status: 'PENDING',
      payment_status: 'SUCCESS',
      subtotal_tzs: 12000,
      service_fee_tzs: 500,
      delivery_fee_tzs: 0,
      total_tzs: 12500,
      dining_option: 'Delivery',
    },
    {
      id: orderAccId,
      order_number: `MLO-ACC-${suffix.toUpperCase()}`,
      user_id: custId,
      restaurant_id: restId,
      branch_id: branchId,
      status: 'ACCEPTED',
      payment_status: 'SUCCESS',
      subtotal_tzs: 12000,
      service_fee_tzs: 500,
      delivery_fee_tzs: 0,
      total_tzs: 12500,
      dining_option: 'Delivery',
    },
  ]);
  if (oErr) throw new Error(`Orders insert failed: ${oErr.message}`);

  const { error: payErr } = await admin.from('payments').insert([
    {
      id: `pay_old_${suffix}`,
      order_id: orderOldId,
      user_id: custId,
      restaurant_id: restId,
      amount_tzs: 12500,
      net_restaurant_payout_tzs: 11040,
      phone_number: '+255712345678',
      payment_method: 'M_PESA',
      provider: 'M_PESA',
      status: 'SUCCESS',
      paid_at: fourMinAgo,
    },
    {
      id: `pay_fresh_${suffix}`,
      order_id: orderFreshId,
      user_id: custId,
      restaurant_id: restId,
      amount_tzs: 12500,
      net_restaurant_payout_tzs: 11040,
      phone_number: '+255712345678',
      payment_method: 'M_PESA',
      provider: 'M_PESA',
      status: 'SUCCESS',
      paid_at: thirtySecAgo,
    },
    {
      id: `pay_acc_${suffix}`,
      order_id: orderAccId,
      user_id: custId,
      restaurant_id: restId,
      amount_tzs: 12500,
      net_restaurant_payout_tzs: 11040,
      phone_number: '+255712345678',
      payment_method: 'M_PESA',
      provider: 'M_PESA',
      status: 'SUCCESS',
      paid_at: fiveMinAgo,
    },
  ]);
  if (payErr) throw new Error(`Payments insert failed: ${payErr.message}`);

  // Test resolve_event_recipients for RESTAURANT_NEW_PAID_ORDER
  const { data: recips, error: recErr } = await admin.rpc('resolve_event_recipients', {
    p_event_type: 'RESTAURANT_NEW_PAID_ORDER',
    p_aggregate_type: 'ORDER',
    p_aggregate_id: orderOldId,
    p_payload: { order_id: orderOldId, restaurant_id: restId },
  });
  assert(recErr === null, `resolve_event_recipients succeeded${recErr ? ` (${recErr.message})` : ''}`);
  const recipIds = (recips || []).map((r: any) => r.recipient_user_id);
  assert(recipIds.includes(ownerId), 'Active OWNER receives RESTAURANT_NEW_PAID_ORDER push');
  assert(recipIds.includes(staffActiveId), 'Active STAFF with VIEW_ORDERS receives RESTAURANT_NEW_PAID_ORDER push');
  assert(!recipIds.includes(staffInactiveId), 'Inactive member (is_active=false) NEVER receives push');
  assert(!recipIds.includes(custId), 'Customer is NOT in restaurant push recipients');

  // Test get_unaccepted_paid_orders_for_sms(3)
  const { data: ignored1, error: ignErr1 } = await admin.rpc('get_unaccepted_paid_orders_for_sms', {
    p_min_age_minutes: 3,
  });
  assert(ignErr1 === null, `get_unaccepted_paid_orders_for_sms(3) succeeded${ignErr1 ? ` (${ignErr1.message})` : ''}`);
  const ids1 = (ignored1 || []).map((r: any) => r.order_id);
  assert(ids1.includes(orderOldId), 'Paid order unaccepted for 4 min is selected for owner SMS fallback');
  assert(!ids1.includes(orderFreshId), 'Paid order only 30s old is NOT selected yet');
  assert(!ids1.includes(orderAccId), 'Accepted order is NOT selected for ignored-order SMS');

  const oldRow = (ignored1 || []).find((r: any) => r.order_id === orderOldId);
  assert(oldRow?.owner_user_id === ownerId && oldRow?.owner_phone_verified === true, 'Verified owner phone resolved cleanly');

  // Record dedupe SMS log row and confirm idempotency (ONE SMS only)
  const dedupeKey = `order_ignored_3m:${orderOldId}`;
  const { error: logErr } = await admin.from('sms_logs').insert({
    id: `sms_test_${suffix}`,
    order_id: orderOldId,
    recipient: oldRow.owner_phone,
    carrier: 'Mixx by Yas (Tigo)',
    template_id: 'ORDER_UNACCEPTED_3M_OWNER_SMS',
    provider: 'BEEM',
    status: 'SENT',
    dedupe_key: dedupeKey,
  });
  assert(logErr === null, 'Inserted sms_logs dedupe row');

  const { data: ignored2 } = await admin.rpc('get_unaccepted_paid_orders_for_sms', {
    p_min_age_minutes: 3,
  });
  const ids2 = (ignored2 || []).map((r: any) => r.order_id);
  assert(!ids2.includes(orderOldId), 'Dedupe key prevents second SMS for same ignored order');

  // Cleanup test fixtures
  await admin.from('sms_logs').delete().eq('id', `sms_test_${suffix}`);
  await admin.from('payments').delete().in('order_id', [orderOldId, orderFreshId, orderAccId]);
  await admin.from('orders').delete().in('id', [orderOldId, orderFreshId, orderAccId]);
  await admin.from('restaurant_members').delete().eq('restaurant_id', restId);
  await admin.from('restaurant_branches').delete().eq('id', branchId);
  await admin.from('restaurants').delete().eq('id', restId);
}

async function main() {
  console.log('\n================================================================');
  console.log('🔔 MLOHUB RESTAURANT PORTAL ALERTS VERIFICATION SUITE');
  console.log('================================================================\n');

  testPureBehavior();
  await testDatabasePushAndSmsFallback();

  console.log('\n================================================================');
  console.log(`🎉 ALL PORTAL ALERT TESTS PASSED! (${passed} assertions, 0 failures)`);
  console.log('================================================================\n');
}

main().catch((err) => {
  console.error('\n❌ Suite failed:', err);
  process.exit(1);
});
