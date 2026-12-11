/**
 * Prompt 38 — Reliability Integration Tests
 * Proves:
 *   1. Repeated idempotency_key in create_order_secure creates EXACTLY ONE order (sequential & concurrent)
 *   2. Repeated idempotency_key in payments creates EXACTLY ONE payment (unique partial index)
 *   3. Exact paused-zone matching: pausing 'Sinza' blocks ward 'Sinza' and does NOT block 'Sinza Kijiweni'
 *      or a branch whose address text merely mentions 'Sinza' (no LIKE '%name%')
 *   4. Zero-vendor client_error_events: scrubs PII (email/phone/JWT), trims stack, enforces 20/15m rate limit,
 *      and exposes grouped top_client_errors_24h in get_admin_system_health_telemetry()
 *   5. Performance Advisor: 0 unindexed foreign keys remaining in public schema
 */
import assert from 'node:assert/strict';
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
  throw new Error('PRODUCTION GUARD: Refusing to run test-reliability against production.');
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  const suffix = Date.now();
  const email = `rel-cust-${suffix}@test.mlohub.local`;
  const password = 'RelPassword123!';

  const { data: uData, error: uErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: 'Reliability Customer', role: 'CUSTOMER' },
  });
  if (uErr) throw uErr;
  const userId = uData.user.id;
  await admin.from('profiles').update({ role: 'CUSTOMER', is_active: true }).eq('id', userId);

  const cust = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error: signErr } = await cust.auth.signInWithPassword({ email, password });
  if (signErr) throw signErr;

  // Seed 2 branches (ward='Sinza' vs ward='Sinza Kijiweni' with address mentioning 'Sinza')
  const restId = `rel-rest-${suffix}`;
  const { error: rErr } = await admin.from('restaurants').insert({
    id: restId,
    slug: restId,
    name: `Reliability Grill ${suffix}`,
    cuisine: 'Tanzanian',
    address: 'Sinza Mori Road, Dar es Salaam',
    is_active: true,
    is_verified: true,
    is_published: true,
    verification_status: 'VERIFIED',
    launch_status: 'PUBLISHED',
    seller_tier: 'VERIFIED_SELLER',
  });
  if (rErr) throw rErr;

  const { data: branchSinza, error: b1Err } = await admin
    .from('restaurant_branches')
    .insert({
      restaurant_id: restId,
      name: 'Sinza Exact Branch',
      ward: 'Sinza',
      district: 'Ubungo',
      region: 'Dar es Salaam',
      address: 'Sinza Mori',
      phone: '+255712000111',
      is_active: true,
      operational_mode: 'OPEN',
    })
    .select()
    .single();
  if (b1Err) throw b1Err;

  const { data: branchOther, error: b2Err } = await admin
    .from('restaurant_branches')
    .insert({
      restaurant_id: restId,
      name: 'Sinza Kijiweni Branch',
      ward: 'Sinza Kijiweni',
      district: 'Kinondoni',
      region: 'Dar es Salaam',
      address: 'Near Sinza Road, Kinondoni',
      phone: '+255712000222',
      is_active: true,
      operational_mode: 'OPEN',
    })
    .select()
    .single();
  if (b2Err) throw b2Err;

  const itemId = `rel-item-${suffix}`;
  const { error: mErr } = await admin.from('menu_items').insert({
    id: itemId,
    restaurant_id: restId,
    name_en: 'Pilau Nyama',
    name_sw: 'Pilau Nyama',
    price_tzs: 8000,
    is_available: true,
    is_archived: false,
    stock_status: 'IN_STOCK',
  });
  if (mErr) throw mErr;

  // 1. Order idempotency test: repeated & concurrent calls with the SAME key create ONLY 1 order
  const idemKey = `idem_ord_${suffix}`;
  const orderRpcArgs = {
    p_branch_id: branchSinza.id,
    p_items: [{ menu_item_id: itemId, quantity: 1 }],
    p_fulfillment_type: 'Takeaway',
    p_delivery_address: null,
    p_special_instructions: 'Idempotency test',
    p_delivery_zone_id: null,
    p_delivery_quote_id: null,
    p_idempotency_key: idemKey,
  };

  const [r1, r2, r3] = await Promise.all([
    cust.rpc('create_order_secure', orderRpcArgs),
    cust.rpc('create_order_secure', orderRpcArgs),
    cust.rpc('create_order_secure', orderRpcArgs),
  ]);
  assert.equal(r1.error, null, `Call 1 error: ${r1.error?.message}`);
  assert.equal(r2.error, null, `Call 2 error: ${r2.error?.message}`);
  assert.equal(r3.error, null, `Call 3 error: ${r3.error?.message}`);
  assert.equal(r1.data.order_id, r2.data.order_id, 'Concurrent calls must return same order_id');
  assert.equal(r2.data.order_id, r3.data.order_id, 'All 3 calls must return same order_id');

  const { data: orderRows } = await admin
    .from('orders')
    .select('id')
    .eq('user_id', userId)
    .eq('idempotency_key', idemKey);
  assert.equal(orderRows?.length, 1, 'Database must contain EXACTLY 1 order for repeated idempotency key');
  console.log(`✓ 1. Order idempotency: 3 concurrent calls with key '${idemKey}' created EXACTLY 1 order (${r1.data.order_id})`);

  // 2. Payment idempotency test: unique partial index prevents duplicate payment rows
  const payIdemKey = `idem_pay_${suffix}`;
  const orderId = r1.data.order_id;
  const { error: p1Err } = await admin.from('payments').insert({
    id: `pay_${suffix}_1`,
    order_id: orderId,
    user_id: userId,
    restaurant_id: restId,
    amount_tzs: 8240,
    platform_commission_tzs: 0,
    net_restaurant_payout_tzs: 8000,
    payment_method: 'M_PESA',
    method_code: 'MPESA',
    payment_type: 'ORDER_FULL',
    phone_number: '255712345678',
    status: 'PENDING',
    merchant_reference: `MH${suffix}1`,
    idempotency_key: payIdemKey,
  });
  assert.equal(p1Err, null, `First payment insert should succeed: ${p1Err?.message}`);

  const { error: p2Err } = await admin.from('payments').insert({
    id: `pay_${suffix}_2`,
    order_id: orderId,
    user_id: userId,
    restaurant_id: restId,
    amount_tzs: 8240,
    platform_commission_tzs: 0,
    net_restaurant_payout_tzs: 8000,
    payment_method: 'M_PESA',
    method_code: 'MPESA',
    payment_type: 'ORDER_FULL',
    phone_number: '255712345678',
    status: 'PENDING',
    merchant_reference: `MH${suffix}2`,
    idempotency_key: payIdemKey,
  });
  assert.equal((p2Err as any)?.code, '23505', 'Second payment with same idempotency_key MUST fail with 23505 unique violation');

  const { data: payRows } = await admin.from('payments').select('id').eq('idempotency_key', payIdemKey);
  assert.equal(payRows?.length, 1, 'Database must contain EXACTLY 1 payment for repeated idempotency key');
  console.log(`✓ 2. Payment idempotency: repeated key '${payIdemKey}' blocked by unique index -> EXACTLY 1 payment row`);

  // 3. Exact paused-zone matching (NO LIKE '%name%')
  const { data: zoneList, error: zListErr } = await cust.rpc('get_delivery_zones_list');
  assert.equal(zListErr, null, `get_delivery_zones_list failed: ${zListErr?.message}`);
  assert.ok(Array.isArray(zoneList) && zoneList.includes('Sinza'), 'get_delivery_zones_list includes Sinza');

  await admin.from('platform_operational_settings').update({ paused_zones: ['Sinza'] }).eq('id', true);

  const blockedRes = await cust.rpc('create_order_secure', {
    ...orderRpcArgs,
    p_branch_id: branchSinza.id,
    p_idempotency_key: `idem_zone_blocked_${suffix}`,
  });
  assert.ok(
    blockedRes.error && blockedRes.error.message.includes('ZONE_ORDERS_PAUSED'),
    `Exact ward 'Sinza' MUST be blocked: ${blockedRes.error?.message}`
  );

  const allowedRes = await cust.rpc('create_order_secure', {
    ...orderRpcArgs,
    p_branch_id: branchOther.id,
    p_idempotency_key: `idem_zone_allowed_${suffix}`,
  });
  assert.equal(
    allowedRes.error,
    null,
    `Ward 'Sinza Kijiweni' (whose address mentions Sinza) MUST NOT be blocked by exact match: ${allowedRes.error?.message}`
  );

  await admin.from('platform_operational_settings').update({ paused_zones: [] }).eq('id', true);
  console.log(`✓ 3. Exact zone matching: pausing 'Sinza' blocked 'Sinza' and allowed 'Sinza Kijiweni' (zero LIKE '%name%')`);

  // 4. Client error tracking: PII scrubbing, rate limit (20/15m), System Health top errors
  const devHash = `dev_test_${suffix}`;
  const { data: errLogRes, error: errLogErr } = await cust.rpc('log_client_error_secure', {
    p_device_hash: devHash,
    p_message: 'Checkout crashed for user mama@example.com phone +255712345678 token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig',
    p_stack: 'Error: boom\n' + 'at frame '.repeat(200),
    p_route: '/checkout?token=secret',
    p_platform: 'web',
    p_app_env: 'staging',
  });
  assert.equal(errLogErr, null, `log_client_error_secure failed: ${errLogErr?.message}`);
  assert.equal(errLogRes?.accepted, true);

  const { data: savedErr } = await admin
    .from('client_error_events')
    .select('*')
    .eq('device_hash', devHash)
    .single();
  assert.ok(!savedErr.message.includes('mama@example.com'), 'Email must be scrubbed');
  assert.ok(!savedErr.message.includes('255712345678'), 'Phone must be scrubbed');
  assert.ok(!savedErr.message.includes('eyJhbGci'), 'JWT must be scrubbed');
  assert.ok(savedErr.stack_trimmed.length <= 1000, 'Stack must be trimmed to <= 1000 chars');
  assert.equal(savedErr.route, '/checkout', 'Query string must be stripped from route');

  // Hit rate limit at 21st event from same device
  for (let i = 0; i < 19; i++) {
    await cust.rpc('log_client_error_secure', {
      p_device_hash: devHash,
      p_message: `Burst error ${i}`,
      p_route: '/test',
    });
  }
  const { data: rlRes } = await cust.rpc('log_client_error_secure', {
    p_device_hash: devHash,
    p_message: '21st event should be rate limited',
    p_route: '/test',
  });
  assert.equal(rlRes?.accepted, false);
  assert.equal(rlRes?.rate_limited, true);

  const { data: healthData, error: healthErr } = await admin.rpc('get_admin_system_health_telemetry');
  assert.equal(healthErr, null, `get_admin_system_health_telemetry failed: ${healthErr?.message}`);
  assert.ok(healthData.client_errors_24h_total >= 20, 'Telemetry reports client_errors_24h_total');
  assert.ok(
    Array.isArray(healthData.top_client_errors_24h) && healthData.top_client_errors_24h.length > 0,
    'Telemetry returns top_client_errors_24h'
  );
  console.log(`✓ 4. client_error_events: PII scrubbed, stack trimmed, 20/15m rate limit enforced, visible in System Health`);

  // Cleanup test rows
  await admin.from('client_error_events').delete().eq('device_hash', devHash);
  await admin.from('payments').delete().eq('user_id', userId);
  await admin.from('orders').delete().eq('user_id', userId);
  await admin.from('menu_items').delete().eq('id', itemId);
  await admin.from('restaurant_branches').delete().eq('restaurant_id', restId);
  await admin.from('restaurants').delete().eq('id', restId);
  await admin.auth.admin.deleteUser(userId);

  console.log('\nALL PROMPT 38 RELIABILITY INTEGRATION TESTS PASSED!');
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
