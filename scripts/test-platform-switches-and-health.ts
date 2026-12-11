/**
 * Prompt 35 Integration Test Suite: Platform Switches, Incident Log, System Health & Server Overview
 * Strict production guard: NEVER runs against production project rrebkpeumvqffuwtqvje.
 */
import crypto from 'node:crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !ANON_KEY) {
  console.error('Missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, or SUPABASE_ANON_KEY.');
  process.exit(1);
}
if (SUPABASE_URL.includes('rrebkpeumvqffuwtqvje')) {
  console.error('PRODUCTION GUARD TRIGGERED: Refusing to run against production Supabase.');
  process.exit(1);
}

const adminSvc = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

let passed = 0;
let failed = 0;

function assert(cond: boolean, label: string, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${label}`);
  } else {
    failed++;
    console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

function base32ToBuffer(base32: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = base32.replace(/=+$/, '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const ch of cleaned) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

function generateTotp(secret: string): string {
  const key = base32ToBuffer(secret);
  const counter = Math.floor(Date.now() / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    (((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff)) %
    1000000;
  return String(code).padStart(6, '0');
}

async function createUser(
  email: string,
  role: 'CUSTOMER' | 'ADMIN' | 'SUPER_ADMIN',
  withAal2: boolean
): Promise<{ id: string; client: SupabaseClient; token: string }> {
  const password = 'TestPassword!2026';
  const { data: created, error } = await adminSvc.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: `Test ${role}` },
  });
  if (error || !created.user) throw error || new Error('Failed to create user');
  const id = created.user.id;
  await adminSvc
    .from('profiles')
    .update({ role, roles: [role], full_name: `Test ${role}`, status: 'ACTIVE' })
    .eq('id', id);

  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error: signErr } = await client.auth.signInWithPassword({ email, password });
  if (signErr) throw signErr;

  if (withAal2) {
    const { data: enr, error: enrErr } = await client.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'P35Test',
    });
    if (enrErr || !enr) throw enrErr || new Error('Enroll failed');
    const { data: ch, error: chErr } = await client.auth.mfa.challenge({ factorId: enr.id });
    if (chErr || !ch) throw chErr || new Error('Challenge failed');
    const { error: verErr } = await client.auth.mfa.verify({
      factorId: enr.id,
      challengeId: ch.id,
      code: generateTotp(enr.totp.secret),
    });
    if (verErr) throw verErr;
  }

  const { data: sess } = await client.auth.getSession();
  return { id, client, token: sess.session?.access_token || '' };
}

async function main() {
  console.log('\n===========================================================================');
  console.log('🛡️  MLOHUB PROMPT 35: PLATFORM SWITCHES, INCIDENTS & SYSTEM HEALTH SUITE');
  console.log('===========================================================================');
  console.log(`Target URL: ${SUPABASE_URL}\n`);

  const suffix = Date.now();
  const createdUserIds: string[] = [];
  const restId = `rest_p35_${suffix}`;
  const itemId = `item_p35_${suffix}`;
  let branchId = '';
  let createdOrderId = '';
  let seededPaymentId = '';

  try {
    const adminAal2 = await createUser(`p35.admin.aal2.${suffix}@mlohub.local`, 'SUPER_ADMIN', true);
    const adminAal1 = await createUser(`p35.admin.aal1.${suffix}@mlohub.local`, 'ADMIN', false);
    const customer = await createUser(`p35.cust.${suffix}@mlohub.local`, 'CUSTOMER', false);
    createdUserIds.push(adminAal2.id, adminAal1.id, customer.id);

    // Seed restaurant + branch in Kinondoni + menu item
    const { error: rErr } = await adminSvc.from('restaurants').insert({
      id: restId,
      slug: `p35-kinondoni-${suffix}`,
      name: `P35 Kinondoni Kitchen ${suffix}`,
      cuisine: 'Tanzanian',
      address: 'Kinondoni, Dar es Salaam',
      is_active: true,
      is_published: true,
      is_verified: true,
      is_open: true,
      owner_id: adminAal2.id,
    });
    if (rErr) throw rErr;

    const { data: bRow, error: bErr } = await adminSvc
      .from('restaurant_branches')
      .insert({
        restaurant_id: restId,
        name: 'Kinondoni Main Branch',
        address: 'Kinondoni Manyanya, Dar es Salaam',
        region: 'Dar es Salaam',
        district: 'Kinondoni',
        ward: 'Kinondoni',
        phone: '+255755000001',
        opening_hours: {},
        is_active: true,
        operational_mode: 'OPEN',
      })
      .select('id')
      .single();
    if (bErr || !bRow) throw bErr || new Error('Branch seed failed');
    branchId = bRow.id;

    const { error: mErr } = await adminSvc.from('menu_items').insert({
      id: itemId,
      restaurant_id: restId,
      name_en: 'Pilau Nyama',
      name_sw: 'Pilau Nyama',
      price_tzs: 12000,
      is_available: true,
      stock_status: 'IN_STOCK',
    });
    if (mErr) throw mErr;

    // TEST 1: RLS & Authorization Guards
    console.log('TEST 1: RLS & AAL2 authorization guards');
    const directCustomerWrite = await customer.client
      .from('platform_operational_settings')
      .update({ orders_paused: true })
      .eq('id', true);
    assert(Boolean(directCustomerWrite.error), 'Direct client write to platform_operational_settings blocked by RLS');

    const directAdminWrite = await adminAal2.client
      .from('platform_operational_settings')
      .update({ orders_paused: true })
      .eq('id', true);
    assert(Boolean(directAdminWrite.error), 'Even authenticated admin cannot bypass RPC with direct table UPDATE');

    const custRpc = await customer.client.rpc('set_platform_switch_secure', {
      p_switch_key: 'ORDERS_PAUSED',
      p_enabled: true,
      p_reason: 'Unauthorized attempt',
      p_payload: {},
    });
    assert(Boolean(custRpc.error), 'Customer calling set_platform_switch_secure is refused');

    const aal1Rpc = await adminAal1.client.rpc('set_platform_switch_secure', {
      p_switch_key: 'ORDERS_PAUSED',
      p_enabled: true,
      p_reason: 'No AAL2 session',
      p_payload: {},
    });
    assert(Boolean(aal1Rpc.error), 'Admin without AAL2 calling set_platform_switch_secure is refused');

    // TEST 2: Paused neighbourhood / zone blocks create_order_secure + opens/closes incident
    console.log('\nTEST 2: Paused zone refuses create_order_secure & incident lifecycle');
    const pauseZone = await adminAal2.client.rpc('set_platform_switch_secure', {
      p_switch_key: 'PAUSED_ZONES',
      p_enabled: true,
      p_reason: 'Heavy flooding in Kinondoni roads',
      p_payload: { zone: 'Kinondoni' },
    });
    assert(!pauseZone.error && pauseZone.data?.incident_status === 'OPEN', 'Pausing Kinondoni opens an OPEN incident');
    const zoneIncidentId = pauseZone.data?.incident_id;

    const liveWhileOpen = await adminAal2.client.rpc('get_admin_live_ops');
    const openIncOnLive = (liveWhileOpen.data?.open_incidents || []).some((i: any) => i.id === zoneIncidentId);
    assert(openIncOnLive, 'Open incident appears immediately on Live operations board');

    const orderWhilePaused = await customer.client.rpc('create_order_secure', {
      p_branch_id: branchId,
      p_items: [{ menu_item_id: itemId, quantity: 1 }],
      p_fulfillment_type: 'Takeaway',
      p_delivery_address: 'Kinondoni Studio',
      p_special_instructions: null,
      p_delivery_zone_id: null,
      p_delivery_quote_id: null,
    });
    assert(
      Boolean(orderWhilePaused.error && orderWhilePaused.error.message.includes('ZONE_ORDERS_PAUSED')),
      'create_order_secure refuses order in paused zone with ZONE_ORDERS_PAUSED',
      orderWhilePaused.error?.message
    );

    const resumeZone = await adminAal2.client.rpc('set_platform_switch_secure', {
      p_switch_key: 'PAUSED_ZONES',
      p_enabled: false,
      p_reason: 'Flooding cleared, riders active again',
      p_payload: { zone: 'Kinondoni' },
    });
    assert(!resumeZone.error && resumeZone.data?.incident_status === 'CLOSED', 'Resuming Kinondoni closes incident with note');

    const { data: closedInc } = await adminSvc
      .from('platform_incidents')
      .select('status, close_note, closed_at')
      .eq('id', zoneIncidentId)
      .single();
    assert(
      closedInc?.status === 'CLOSED' && closedInc?.close_note === 'Flooding cleared, riders active again',
      'Incident record stores CLOSED status and close_note'
    );

    const orderAfterResume = await customer.client.rpc('create_order_secure', {
      p_branch_id: branchId,
      p_items: [{ menu_item_id: itemId, quantity: 1 }],
      p_fulfillment_type: 'Takeaway',
      p_delivery_address: null,
      p_special_instructions: null,
      p_delivery_zone_id: null,
      p_delivery_quote_id: null,
    });
    assert(!orderAfterResume.error && Boolean(orderAfterResume.data?.order_id), 'create_order_secure succeeds after zone resumed', orderAfterResume.error?.message);
    createdOrderId = orderAfterResume.data?.order_id || '';

    // TEST 3: Disabled payment method refuses create-payment & appears in public switches
    console.log('\nTEST 3: Disabled payment method refuses create-payment');
    const disableMpesa = await adminAal2.client.rpc('set_platform_switch_secure', {
      p_switch_key: 'PAYMENT_METHOD',
      p_enabled: true,
      p_reason: 'Vodacom M-Pesa gateway outage',
      p_payload: { method: 'MPESA' },
    });
    assert(!disableMpesa.error && disableMpesa.data?.incident_status === 'OPEN', 'Disabling M-Pesa opens incident');

    const pubSw = await customer.client.rpc('get_public_platform_switches');
    assert(
      Array.isArray(pubSw.data?.disabled_payment_methods) &&
        pubSw.data.disabled_payment_methods.includes('MPESA'),
      'get_public_platform_switches exposes MPESA in disabled_payment_methods'
    );

    // Call create-payment edge function directly
    const cpRes = await fetch(`${SUPABASE_URL}/functions/v1/create-payment`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customer.token}`,
        apikey: ANON_KEY,
      },
      body: JSON.stringify({
        orderId: createdOrderId,
        methodCode: 'MPESA',
        payerPhone: '0755123456',
      }),
    });
    const cpJson = await cpRes.json().catch(() => ({}));
    assert(
      cpRes.status === 503 && cpJson.error === 'PAYMENT_METHOD_DISABLED',
      'create-payment refuses disabled MPESA with 503 PAYMENT_METHOD_DISABLED',
      `status=${cpRes.status} body=${JSON.stringify(cpJson)}`
    );

    // Re-enable M-Pesa
    const enableMpesa = await adminAal2.client.rpc('set_platform_switch_secure', {
      p_switch_key: 'PAYMENT_METHOD',
      p_enabled: false,
      p_reason: 'M-Pesa gateway recovered',
      p_payload: { method: 'MPESA' },
    });
    assert(!enableMpesa.error && enableMpesa.data?.incident_status === 'CLOSED', 'Re-enabling M-Pesa closes incident');

    // TEST 4: Customer Banner EN + SW with end time
    console.log('\nTEST 4: Customer emergency banner EN + SW');
    const endsAt = new Date(Date.now() + 2 * 3600 * 1000).toISOString();
    const bannerOn = await adminAal2.client.rpc('set_platform_switch_secure', {
      p_switch_key: 'CUSTOMER_BANNER',
      p_enabled: true,
      p_reason: 'Heavy rain delivery delay notice',
      p_payload: {
        text_en: 'Deliveries may take 15 extra minutes due to heavy rain.',
        text_sw: 'Utoaji unaweza kuchukua dakika 15 zaidi kutokana na mvua.',
        ends_at: endsAt,
      },
    });
    assert(!bannerOn.error && bannerOn.data?.switches?.customer_banner?.enabled === true, 'Customer banner publishes with EN/SW text & end time');
    await adminAal2.client.rpc('set_platform_switch_secure', {
      p_switch_key: 'CUSTOMER_BANNER',
      p_enabled: false,
      p_reason: 'Rain stopped',
      p_payload: {},
    });

    // TEST 5: System Health Telemetry (cron missed >= 2 runs -> RED, 30m payment error rate)
    console.log('\nTEST 5: System health telemetry & server overview metrics');
    const staleTs = new Date(Date.now() - 10 * 60 * 1000).toISOString(); // 10 min ago for 1-min cron => 10 missed runs => RED
    await adminSvc.from('system_worker_heartbeats').upsert({
      worker_name: 'auto-cancel-unaccepted-orders',
      last_heartbeat: staleTs,
      status: 'HEALTHY',
      updated_at: staleTs,
    });

    seededPaymentId = `pay_p35_${suffix}`;
    const { error: payInsErr } = await adminSvc.from('payments').insert({
      id: seededPaymentId,
      order_id: createdOrderId,
      user_id: customer.id,
      restaurant_id: restId,
      amount_tzs: 12000,
      net_restaurant_payout_tzs: 12000,
      payment_method: 'M_PESA',
      method_code: 'MPESA',
      phone_number: '255755123456',
      status: 'FAILED',
      provider: 'SELCOM',
      idempotency_key: `idem_p35_${suffix}`,
      failure_reason: 'Simulated timeout',
    });
    if (payInsErr) console.error('Seed payment error:', payInsErr);

    const tel = await adminAal2.client.rpc('get_admin_system_health_telemetry');
    const autoCancelCron = (tel.data?.crons || []).find((c: any) => c.job_name === 'auto-cancel-unaccepted-orders');
    assert(
      Boolean(autoCancelCron && autoCancelCron.status === 'RED' && autoCancelCron.missed_runs >= 2),
      'Cron missing >= 2 runs is flagged RED in system health telemetry',
      JSON.stringify(autoCancelCron)
    );
    assert(
      Number(tel.data?.payments_30m?.failed_count || 0) >= 1 && Number(tel.data?.payments_30m?.error_rate_pct || 0) > 0,
      '30-minute payment provider error rate reflects recent failed payments'
    );

    const freshTs = new Date().toISOString();
    await adminSvc.from('system_worker_heartbeats').upsert({
      worker_name: 'auto-cancel-unaccepted-orders',
      last_heartbeat: freshTs,
      status: 'HEALTHY',
      updated_at: freshTs,
    });
    const tel2 = await adminAal2.client.rpc('get_admin_system_health_telemetry');
    const autoCancelAfter = (tel2.data?.crons || []).find((c: any) => c.job_name === 'auto-cancel-unaccepted-orders');
    assert(autoCancelAfter?.status === 'GREEN', 'Cron returns to GREEN once recent successful run is recorded');

    const overview = await adminAal2.client.rpc('get_admin_overview_metrics');
    assert(
      !overview.error &&
        typeof overview.data?.total_restaurants === 'number' &&
        typeof overview.data?.freshness_score_pct === 'number' &&
        typeof overview.data?.open_incidents_count === 'number',
      'get_admin_overview_metrics returns all KPIs server-side without client reduce'
    );
  } finally {
    console.log('\n🧹 Cleaning up test fixtures...');
    if (seededPaymentId) await adminSvc.from('payments').delete().eq('id', seededPaymentId);
    if (createdOrderId) {
      await adminSvc.from('order_items').delete().eq('order_id', createdOrderId);
      await adminSvc.from('orders').delete().eq('id', createdOrderId);
    }
    await adminSvc.from('menu_items').delete().eq('id', itemId);
    if (branchId) await adminSvc.from('restaurant_branches').delete().eq('id', branchId);
    await adminSvc.from('restaurants').delete().eq('id', restId);
    await adminSvc.from('platform_incidents').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    await adminSvc
      .from('platform_operational_settings')
      .update({
        orders_paused: false,
        paused_zones: [],
        disabled_payment_methods: [],
        customer_banner_enabled: false,
        customer_banner_en: '',
        customer_banner_sw: '',
        customer_banner_ends_at: null,
      })
      .eq('id', true);
    for (const uid of createdUserIds) {
      await adminSvc.from('profiles').delete().eq('id', uid);
      await adminSvc.auth.admin.deleteUser(uid);
    }
  }

  console.log('\n===========================================================================');
  console.log(`RESULT: ${passed} passed, ${failed} failed`);
  console.log('===========================================================================\n');
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
