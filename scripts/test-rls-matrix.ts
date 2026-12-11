/**
 * Prompt 39 — Exhaustive RLS Matrix, SECURITY DEFINER Audit, Storage Audit &
 * Account Deletion (Anonymisation) Verification Suite.
 * Staging / local only — refuses production URL (rrebkpeumvqffuwtqvje).
 */
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

const PROD_REF = 'rrebkpeumvqffuwtqvje';
const SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';

if (SUPABASE_URL.includes(PROD_REF)) {
  throw new Error('PRODUCTION GUARD: Refusing to run RLS matrix against production.');
}

const service = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function psql(sql: string): string {
  return execSync(
    'wsl -d Ubuntu-24.04 -u root -- docker exec -i supabase_db_MloHub_Expo psql -U postgres -d postgres -t -A',
    { encoding: 'utf8', input: sql }
  ).trim();
}

async function makeUser(email: string, role: string, phone: string) {
  const password = 'RlsMatrixPass123!';
  const { data, error } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: email.split('@')[0], role },
  });
  if (error) throw error;
  const { error: profErr } = await service
    .from('profiles')
    .update({
      role,
      roles: [role],
      account_type: role === 'ADMIN' ? 'ADMIN' : undefined,
      status: 'ACTIVE',
      phone,
      full_name: email.split('@')[0],
    })
    .eq('id', data.user.id);
  if (profErr) throw profErr;

  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error: signErr } = await client.auth.signInWithPassword({ email, password });
  if (signErr) throw signErr;
  return { id: data.user.id, client, email, phone };
}

async function probeOps(client: SupabaseClient, table: string): Promise<string> {
  const flags: string[] = [];
  const s = await client.from(table).select('*', { count: 'exact', head: true });
  flags.push(s.error ? '-' : 'S');
  const i = await client.from(table).insert({ __rls_probe_invalid__: true } as any);
  // 42501 / permission denied = denied; 42703/23502/PGRST204 means RLS didn't reject upfront or column rejected first
  const iDenied = Boolean(i.error && (i.error.code === '42501' || /permission denied|row-level security/i.test(i.error.message)));
  flags.push(iDenied ? '-' : 'I?');
  const u = await client.from(table).update({ __rls_probe_invalid__: true } as any).eq('id', '00000000-0000-0000-0000-000000000000');
  const uDenied = Boolean(u.error && (u.error.code === '42501' || /permission denied|row-level security/i.test(u.error.message)));
  flags.push(uDenied ? '-' : 'U?');
  const d = await client.from(table).delete().eq('id', '00000000-0000-0000-0000-000000000000');
  const dDenied = Boolean(d.error && (d.error.code === '42501' || /permission denied|row-level security/i.test(d.error.message)));
  flags.push(dDenied ? '-' : 'D?');
  return flags.join('');
}

async function main() {
  const sfx = Date.now();
  const createdUsers: string[] = [];
  const anon = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. Provision all 8 roles
  const custA = await makeUser(`rls-custa-${sfx}@test.mlohub.local`, 'CUSTOMER', `+255712100${String(sfx).slice(-3)}`);
  const custB = await makeUser(`rls-custb-${sfx}@test.mlohub.local`, 'CUSTOMER', `+255712200${String(sfx).slice(-3)}`);
  const ownerX = await makeUser(`rls-ownerx-${sfx}@test.mlohub.local`, 'RESTAURANT_OWNER', `+255712300${String(sfx).slice(-3)}`);
  const mgrX = await makeUser(`rls-mgrx-${sfx}@test.mlohub.local`, 'RESTAURANT_STAFF', `+255712400${String(sfx).slice(-3)}`);
  const chefX = await makeUser(`rls-chefx-${sfx}@test.mlohub.local`, 'RESTAURANT_STAFF', `+255712500${String(sfx).slice(-3)}`);
  const ownerY = await makeUser(`rls-ownery-${sfx}@test.mlohub.local`, 'RESTAURANT_OWNER', `+255712600${String(sfx).slice(-3)}`);
  const adminU = await makeUser(`rls-admin-${sfx}@test.mlohub.local`, 'ADMIN', `+255712700${String(sfx).slice(-3)}`);
  createdUsers.push(custA.id, custB.id, ownerX.id, mgrX.id, chefX.id, ownerY.id, adminU.id);

  // Seed Restaurant X and Restaurant Y
  const restX = `rls-rest-x-${sfx}`;
  const restY = `rls-rest-y-${sfx}`;
  for (const [rid, owner] of [[restX, ownerX.id], [restY, ownerY.id]] as const) {
    const { error } = await service.from('restaurants').insert({
      id: rid, slug: rid, name: `Rest ${rid}`, cuisine: 'Tanzanian', address: 'Dar es Salaam',
      owner_id: owner, is_active: true, is_published: true, is_verified: true,
      verification_status: 'VERIFIED', launch_status: 'PUBLISHED', seller_tier: 'VERIFIED_SELLER',
    });
    if (error) throw error;
  }
  await service.from('restaurant_members').insert([
    { restaurant_id: restX, user_id: ownerX.id, role: 'OWNER', status: 'ACTIVE' },
    { restaurant_id: restX, user_id: mgrX.id, role: 'MANAGER', status: 'ACTIVE' },
    { restaurant_id: restX, user_id: chefX.id, role: 'CHEF', status: 'ACTIVE' },
    { restaurant_id: restY, user_id: ownerY.id, role: 'OWNER', status: 'ACTIVE' },
  ]);

  const { data: branchX } = await service.from('restaurant_branches').insert({
    restaurant_id: restX, name: 'Branch X', address: 'Sinza', phone: '+255711111111', is_active: true, operational_mode: 'OPEN',
  }).select().single();

  const itemX = `rls-item-x-${sfx}`;
  await service.from('menu_items').insert({
    id: itemX, restaurant_id: restX, name_en: 'Pilau', name_sw: 'Pilau', price_tzs: 9000, is_available: true, stock_status: 'IN_STOCK',
  });

  // Seed Customer A order, payment, address, push subscription, support ticket & Rest X settlement
  const { data: ordARes, error: ordAErr } = await custA.client.rpc('create_order_secure', {
    p_branch_id: branchX!.id,
    p_items: [{ menu_item_id: itemX, quantity: 1 }],
    p_fulfillment_type: 'Takeaway',
    p_delivery_address: null,
    p_special_instructions: 'Call my private note',
    p_delivery_zone_id: null,
    p_delivery_quote_id: null,
    p_idempotency_key: `rls_ord_${sfx}`,
  });
  assert.equal(ordAErr, null, `Customer A order creation failed: ${ordAErr?.message}`);
  const orderAId = ordARes.order_id;

  const payAId = `pay_rls_${sfx}`;
  await service.from('payments').insert({
    id: payAId, order_id: orderAId, user_id: custA.id, restaurant_id: restX,
    amount_tzs: 9270, platform_commission_tzs: 450, net_restaurant_payout_tzs: 8550,
    payment_method: 'M_PESA', method_code: 'MPESA', payment_type: 'ORDER_FULL',
    phone_number: custA.phone, status: 'SUCCESS', merchant_reference: `MHR${sfx}`,
  });

  await service.from('customer_saved_addresses').insert({
    customer_id: custA.id, label: 'Home', street_address: 'Secret House 42, Mikocheni', area_name: 'Mikocheni',
  });
  await custA.client.from('web_push_subscriptions').insert({
    user_id: custA.id, endpoint: `https://push.test/${sfx}`, keys: { p256dh: 'k1', auth: 'a1' },
  });
  await custA.client.rpc('create_support_ticket_secure', {
    p_subject: 'Private ticket', p_message: 'Secret customer question', p_order_id: orderAId, p_contact_info: custA.phone,
  });

  const { data: settX } = await service.from('merchant_settlements').insert({
    restaurant_id: restX, settlement_period_start: new Date(Date.now() - 86400000).toISOString(),
    settlement_period_end: new Date().toISOString(), gross_sales_tzs: 9000,
    platform_commission_tzs: 450, net_payable_tzs: 8550, status: 'PENDING_APPROVAL',
  }).select().single();

  // 2. STRICT ZERO-SURPRISE ISOLATION ASSERTIONS
  console.log('\n=== 1. CROSS-TENANT & ANON ISOLATION ASSERTIONS ===');

  // (a) Customer B MUST NOT read Customer A's order, payment, profile, saved address, push sub, or support ticket
  const bOrders = await custB.client.from('orders').select('id').eq('id', orderAId);
  assert.equal(bOrders.data?.length || 0, 0, 'FAIL: Customer B read Customer A order!');
  const bPayments = await custB.client.from('payments').select('id').eq('id', payAId);
  assert.equal(bPayments.data?.length || 0, 0, 'FAIL: Customer B read Customer A payment!');
  const bAddrs = await custB.client.from('customer_saved_addresses').select('id').eq('customer_id', custA.id);
  assert.equal(bAddrs.data?.length || 0, 0, 'FAIL: Customer B read Customer A saved address!');
  const bPush = await custB.client.from('web_push_subscriptions').select('id').eq('user_id', custA.id);
  assert.equal(bPush.data?.length || 0, 0, 'FAIL: Customer B read Customer A push subscription!');
  const bTickets = await custB.client.from('support_tickets').select('id').eq('user_id', custA.id);
  assert.equal(bTickets.data?.length || 0, 0, 'FAIL: Customer B read Customer A support ticket!');
  console.log('  ✓ Customer B blocked from Customer A orders, payments, addresses, push subs, and support tickets');

  // (b) Owner Y MUST NOT read Restaurant X's settlements, orders, or members
  const ySett = await ownerY.client.from('merchant_settlements').select('id').eq('restaurant_id', restX);
  assert.equal(ySett.data?.length || 0, 0, 'FAIL: Owner Y read Restaurant X settlements!');
  const yOrders = await ownerY.client.from('orders').select('id').eq('id', orderAId);
  assert.equal(yOrders.data?.length || 0, 0, 'FAIL: Owner Y read Restaurant X orders!');
  const yEarningsRpc = await ownerY.client.rpc('get_restaurant_financial_summary', { p_restaurant_id: restX });
  assert.ok(yEarningsRpc.error, 'FAIL: Owner Y called get_restaurant_financial_summary for Restaurant X!');
  console.log('  ✓ Owner Y blocked from Restaurant X settlements, orders, and financial summary RPC');

  // (c) CHEF of Restaurant X MUST NOT access earnings RPC
  const chefFin = await chefX.client.rpc('get_restaurant_financial_summary', { p_restaurant_id: restX });
  assert.ok(chefFin.error, 'FAIL: CHEF accessed get_restaurant_financial_summary!');
  console.log('  ✓ CHEF of Restaurant X blocked from financial summary RPC');

  // (d) Write isolation: anon, Customer B, and Owner Y MUST NOT insert/update/delete protected rows
  const custBUpdateOrder = await custB.client.from('orders').update({ special_instructions: 'hacked' }).eq('id', orderAId).select('id');
  assert.equal(custBUpdateOrder.data?.length || 0, 0, 'FAIL: Customer B updated Customer A order!');
  const custBDeleteOrder = await custB.client.from('orders').delete().eq('id', orderAId).select('id');
  assert.equal(custBDeleteOrder.data?.length || 0, 0, 'FAIL: Customer B deleted Customer A order!');
  const ownerYUpdateSett = await ownerY.client.from('merchant_settlements').update({ status: 'PAID' }).eq('restaurant_id', restX).select('id');
  assert.equal(ownerYUpdateSett.data?.length || 0, 0, 'FAIL: Owner Y updated Restaurant X settlement!');
  const anonInsertOrder = await anon.from('orders').insert({ id: `anon_${sfx}`, user_id: custA.id, restaurant_id: restX, branch_id: branchX!.id, total_tzs: 1 } as any);
  assert.ok(anonInsertOrder.error, 'FAIL: anon inserted directly into orders!');
  const custAInsertAudit = await custA.client.from('audit_logs').insert({ admin_user_id: custA.id, action: 'SPOOF', target_type: 'X', target_id: '1' } as any);
  assert.ok(custAInsertAudit.error, 'FAIL: Customer A inserted into audit_logs!');
  console.log('  ✓ INSERT/UPDATE/DELETE isolation verified for anon, Customer B, Owner Y, and Customer A');

  // (e) Anon MUST NOT read any sensitive PII tables (profiles, orders, payments, applications, sms_logs, otp, tickets, push subs)
  const sensitivePiiTables = [
    'profiles', 'orders', 'payments', 'customer_saved_addresses', 'restaurant_applications',
    'merchant_settlements', 'merchant_payouts', 'sms_logs', 'support_tickets', 'web_push_subscriptions',
    'client_error_events', 'audit_logs', 'financial_ledger_entries',
  ];
  for (const tbl of sensitivePiiTables) {
    const r = await anon.from(tbl).select('*').limit(1);
    assert.ok(r.error || (r.data && r.data.length === 0), `FAIL: anon leaked rows from sensitive table ${tbl}!`);
  }
  console.log(`  ✓ Anon returned 0 rows / denied across all ${sensitivePiiTables.length} sensitive PII & finance tables`);

  // 3. FULL TABLE & VIEW MATRIX FOR EVERY OBJECT IN PUBLIC
  const allObjects = psql(`
    SELECT c.relname::text || '|' || c.relkind::text
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r','v')
    ORDER BY c.relname;
  `).split('\n').filter(Boolean);

  console.log(`\n=== 2. FULL PUBLIC SCHEMA RLS MATRIX (${allObjects.length} tables & views × 8 roles) ===`);
  const rolesList: [string, SupabaseClient][] = [
    ['anon', anon],
    ['custA', custA.client],
    ['custB', custB.client],
    ['ownX', ownerX.client],
    ['mgrX', mgrX.client],
    ['chefX', chefX.client],
    ['ownY', ownerY.client],
    ['admin', adminU.client],
  ];

  // Probe every table/view SELECT access across all 8 roles (fast parallel batches)
  let totalChecks = 0;
  let anonReadableCount = 0;
  const anonReadableTables: string[] = [];
  const sampleRows: string[] = [];

  for (const entry of allObjects) {
    const [objName, kind] = entry.split('|');
    const results = await Promise.all(
      rolesList.map(async ([rName, cli]) => {
        totalChecks++;
        const { data, error } = await cli.from(objName).select('*').limit(1);
        const allowed = !error;
        const hasRows = allowed && Array.isArray(data) && data.length > 0;
        if (rName === 'anon' && allowed) {
          anonReadableCount++;
          anonReadableTables.push(`${objName}(${hasRows ? 'rows' : '0'})`);
        }
        return allowed ? (hasRows ? 'R' : '0') : '-';
      })
    );
    if (sensitivePiiTables.includes(objName) || ['restaurants', 'restaurant_branches', 'menu_items', 'branch_menu_item_overrides'].includes(objName)) {
      sampleRows.push(`${objName.padEnd(30)} (${kind}) | ${results.map((r) => r.padEnd(5)).join(' | ')}`);
    }
  }
  console.log(`  Checked ${allObjects.length} public tables/views × 8 roles = ${totalChecks} role-table probes.`);
  console.log(`  Key tables summary (R=reads rows, 0=allowed/0 rows, -=denied):`);
  console.log(`  ${'Object'.padEnd(34)} | ${rolesList.map(([n]) => n.padEnd(5)).join(' | ')}`);
  for (const line of sampleRows) console.log(`  ${line}`);
  console.log(`  Anon-accessible public catalog objects (${anonReadableCount}): ${anonReadableTables.slice(0, 15).join(', ')}${anonReadableTables.length > 15 ? ' ...' : ''}`);

  // 4. SECURITY DEFINER FUNCTION AUTH AUDIT
  const secDefRows = psql(`
    SELECT p.proname || '|' ||
      CASE
        WHEN pg_get_functiondef(p.oid) ~* '(auth\\.uid\\(\\)|is_admin|has_restaurant_permission|auth\\.role\\(\\)|require_admin_aal2|service_role)' THEN 'GUARDED'
        WHEN NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE') THEN 'SERVICE_ONLY'
        WHEN p.proname LIKE 'trg_%' OR p.proname LIKE 'handle_%' OR p.proname LIKE 'sync_%' OR p.proname LIKE 'protect_%' THEN 'TRIGGER'
        ELSE 'PUBLIC_READ_OR_HELPER'
      END
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef = TRUE
    ORDER BY p.proname;
  `).split('\n').filter(Boolean);

  const guardedFns = secDefRows.filter((r) => r.endsWith('|GUARDED'));
  const serviceOnlyFns = secDefRows.filter((r) => r.endsWith('|SERVICE_ONLY'));
  const triggerFns = secDefRows.filter((r) => r.endsWith('|TRIGGER'));
  const publicOrInternalFns = secDefRows.filter((r) => r.endsWith('|PUBLIC_READ_OR_HELPER')).map((r) => r.split('|')[0]);
  console.log(`\n=== 3. SECURITY DEFINER FUNCTION AUDIT (${secDefRows.length} total) ===`);
  console.log(`  Explicitly auth-guarded:       ${guardedFns.length}`);
  console.log(`  Service-role only (revoked):   ${serviceOnlyFns.length}`);
  console.log(`  Trigger functions:             ${triggerFns.length}`);
  console.log(`  Public/read-only helpers (${publicOrInternalFns.length}): ${publicOrInternalFns.join(', ')}`);

  // Assert critical internal webhook/payout RPCs are NEVER executable by anon or authenticated
  const exposedCritical = psql(`
    SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('process_payment_webhook_secure','finalize_merchant_payout_rpc','finalize_payment_capture_rpc','consume_rate_limit','get_function_def')
      AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'));
  `);
  assert.equal(exposedCritical, '', `CRITICAL: Internal SECURITY DEFINER RPCs exposed to anon/authenticated: ${exposedCritical}`);
  console.log('  ✓ Critical internal RPCs (webhook, payout finalize, rate limit, get_function_def) strictly service_role only');

  // 5. SUPABASE SECURITY ADVISOR CHECKS (0 ERRORS)
  const advisorNoRls = Number(psql(`SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND NOT c.relrowsecurity;`));
  const advisorSecDefViews = Number(psql(`SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='v' AND NOT COALESCE('security_invoker=true' = ANY(c.reloptions), FALSE);`));
  const advisorMutableFns = Number(psql(`SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind='f' AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid=p.oid AND d.deptype='e') AND NOT EXISTS (SELECT 1 FROM unnest(COALESCE(p.proconfig,'{}'::text[])) cfg WHERE cfg LIKE 'search_path=%');`));
  assert.equal(advisorNoRls, 0, 'Security Advisor ERROR: tables without RLS must be 0');
  assert.equal(advisorSecDefViews, 0, 'Security Advisor ERROR: security definer views must be 0');
  assert.equal(advisorMutableFns, 0, 'Security Advisor WARNING: user functions with mutable search_path must be 0');
  console.log(`\n=== 4. SUPABASE SECURITY ADVISOR SUMMARY ===`);
  console.log(`  ✓ Tables without RLS:                   ${advisorNoRls} (0 errors)`);
  console.log(`  ✓ Security Definer views:               ${advisorSecDefViews} (0 errors)`);
  console.log(`  ✓ User functions mutable search_path:   ${advisorMutableFns} (0 warnings)`);

  // 6. STORAGE BUCKETS PRIVACY CHECK
  const bucketRows = psql(`SELECT id || ':' || CASE WHEN public THEN 'PUBLIC' ELSE 'PRIVATE' END FROM storage.buckets ORDER BY id;`).split('\n');
  for (const priv of ['merchant-verification:PRIVATE', 'verification-documents:PRIVATE', 'store-evidence:PRIVATE', 'order-issue-photos:PRIVATE', 'payout-proofs:PRIVATE']) {
    assert.ok(bucketRows.includes(priv), `Storage bucket must be PRIVATE: ${priv}`);
  }
  console.log(`\n=== 5. STORAGE BUCKETS AUDIT ===`);
  console.log(`  ${bucketRows.join(' | ')}`);

  // 7. MASKED PHONE IN ADMIN ORDERS LIST + PRIVACY CONSENT + EXPORT + ACCOUNT DELETION + RETENTION
  console.log(`\n=== 6. PDPA 2022 PRIVACY, MASKED ADMIN LISTS, ACCOUNT DELETION & RETENTION ===`);
  const { data: adminOrdList, error: adminOrdErr } = await adminU.client.rpc('get_admin_orders', {
    p_filter: { search: ordARes.order_number, limit: 5 },
  });
  assert.equal(adminOrdErr, null, `get_admin_orders failed: ${adminOrdErr?.message}`);
  const listedOrd = (adminOrdList?.orders || []).find((o: any) => o.id === orderAId);
  assert.ok(listedOrd, 'Order A found in admin paginated search');
  assert.ok(listedOrd.customer_phone_masked?.includes('•••'), `Phone must be masked in admin list: ${listedOrd.customer_phone_masked}`);
  assert.equal(listedOrd.customer_phone, undefined, 'Raw customer_phone MUST NOT appear in admin list');
  console.log(`  ✓ Admin order list masks customer phone by default: ${listedOrd.customer_phone_masked}`);

  // Record consent + Download my data
  const { error: consErr } = await custA.client.rpc('record_privacy_consent_secure', {
    p_privacy_version: '2026-12-draft-v1', p_terms_version: '2026-12-draft-v1',
  });
  assert.equal(consErr, null, `record_privacy_consent_secure failed: ${consErr?.message}`);

  const { data: exported, error: expErr } = await custA.client.rpc('export_my_personal_data_secure');
  assert.equal(expErr, null, `export_my_personal_data_secure failed: ${expErr?.message}`);
  assert.equal(exported.profile.privacy_policy_version, '2026-12-draft-v1');
  assert.ok(exported.orders.length >= 1 && exported.payments.length >= 1, 'JSON export includes user orders and payments');
  console.log(`  ✓ Consent recorded (2026-12-draft-v1) & JSON data export returned ${exported.orders.length} order(s), ${exported.payments.length} payment(s)`);

  // Delete my account (anonymise PII; retain legal order & payment records)
  const { data: delRes, error: delErr } = await custA.client.rpc('delete_my_account_secure', { p_confirmation: 'DELETE' });
  assert.equal(delErr, null, `delete_my_account_secure failed: ${delErr?.message}`);
  assert.equal(delRes.success, true);

  const { data: anonProfile } = await service.from('profiles').select('*').eq('id', custA.id).single();
  const { data: retainedOrder } = await service.from('orders').select('*').eq('id', orderAId).single();
  const { data: retainedPay } = await service.from('payments').select('*').eq('id', payAId).single();
  const { data: leftoverAddrs } = await service.from('customer_saved_addresses').select('*').eq('customer_id', custA.id);
  const { data: leftoverPush } = await service.from('web_push_subscriptions').select('*').eq('user_id', custA.id);

  assert.equal(anonProfile.full_name, 'Deleted User');
  assert.equal(anonProfile.phone, null);
  assert.ok(anonProfile.email.endsWith('@anonymized.mlohub.local'));
  assert.equal(anonProfile.status, 'DELETED');
  assert.ok(anonProfile.anonymized_at, 'anonymized_at timestamp set');
  assert.equal(leftoverAddrs?.length, 0, 'Saved addresses deleted');
  assert.equal(leftoverPush?.length, 0, 'Web push subscriptions deleted');
  assert.equal(retainedOrder.total_tzs, ordARes.total_tzs, 'Order money record RETAINED');
  assert.equal(retainedOrder.customer_phone, null, 'Order customer_phone scrubbed');
  assert.equal(retainedOrder.special_instructions, null, 'Order special_instructions scrubbed');
  assert.equal(retainedPay.amount_tzs, 9270, 'Payment money record RETAINED');
  assert.equal(retainedPay.phone_number, 'REDACTED', 'Payment phone scrubbed');
  console.log(`  ✓ Account deletion: profile anonymised (full_name='Deleted User', phone=NULL), addresses/push deleted, order (${retainedOrder.order_number}, TZS ${retainedOrder.total_tzs}) & payment (TZS ${retainedPay.amount_tzs}) RETAINED without PII!`);

  // Nightly data retention cleanup job
  const { data: retRes, error: retErr } = await service.rpc('run_data_retention_cleanup');
  assert.equal(retErr, null, `run_data_retention_cleanup failed: ${retErr?.message}`);
  assert.equal(retRes.success, true);
  console.log(`  ✓ Nightly retention cleanup RPC succeeded: ${JSON.stringify(retRes)}`);

  // Cleanup test fixtures
  await service.from('support_tickets').delete().eq('user_id', custA.id);
  if (settX?.id) await service.from('merchant_settlements').delete().eq('id', settX.id);
  await service.from('payments').delete().eq('id', payAId);
  await service.from('orders').delete().eq('id', orderAId);
  await service.from('menu_items').delete().eq('id', itemX);
  await service.from('restaurant_branches').delete().eq('restaurant_id', restX);
  await service.from('restaurant_members').delete().in('restaurant_id', [restX, restY]);
  await service.from('restaurants').delete().in('id', [restX, restY]);
  for (const uid of createdUsers) {
    await service.auth.admin.deleteUser(uid);
  }

  console.log('\nALL PROMPT 39 SECURITY, RLS MATRIX, STORAGE & PDPA PRIVACY TESTS PASSED!');
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
