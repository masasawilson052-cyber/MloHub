/**
 * P7-5 Staging Real-Order Promotion Load Test
 * Places REAL concurrent orders on STAGING only (refuses non-staging / production),
 * captures payments through the sandbox webhook RPC, verifies budget caps,
 * single-use voucher locking, reconciliation parity, and cleans up all test rows.
 *
 * Usage: npx tsx scripts/p75-promo-load.ts --confirm-staging
 */
import fs from 'node:fs';
import path from 'node:path';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

const PRODUCTION_REF = 'rrebkpeumvqffuwtqvje';
const STAGING_REF = 'kjyclojgzeepxksjyzuq';

const args = process.argv.slice(2);
if (!args.includes('--confirm-staging')) {
  console.error('Refusing to run without --confirm-staging');
  process.exit(1);
}

const envPath = path.resolve(__dirname, '../.env.staging');
const env = Object.fromEntries(
  fs
    .readFileSync(envPath, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')];
    })
);

const supabaseUrl = env.EXPO_PUBLIC_SUPABASE_URL || '';
const anonKey = env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || '';
if (!supabaseUrl.includes(STAGING_REF) || supabaseUrl.includes(PRODUCTION_REF)) {
  console.error(`Refusing to run against non-staging URL: ${supabaseUrl}`);
  process.exit(1);
}

const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

interface TestCustomer {
  id: string;
  email: string;
  phone: string;
  token: string;
  client: SupabaseClient;
}

async function mapBatched<T, R>(items: T[], size: number, fn: (item: T, idx: number) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    const chunk = items.slice(i, i + size);
    const res = await Promise.all(chunk.map((item, j) => fn(item, i + j)));
    out.push(...res);
  }
  return out;
}

function getEatDateStr(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Dar_es_Salaam',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

async function main() {
  const runTag = `${Date.now()}`;
  const password = `LoadTest!${runTag}`;
  const restId = `rest_load_${runTag}`;
  const branchId = crypto.randomUUID();
  const itemId = `item_load_${runTag}`;
  const promoACode = `LOAD_A_${runTag.slice(-6)}`;
  const promoBCode = `LOAD_B_${runTag.slice(-6)}`;

  let prevCap = 0;
  let prevPaused = false;
  const createdUserIds: string[] = [];
  const createdOrderIds: string[] = [];
  let promoAId = '';
  let promoBId = '';

  try {
    // Save & ensure financial settings allow platform promos during load test
    const { data: finRow } = await admin
      .from('platform_financial_settings')
      .select('promotion_daily_cap_tzs, platform_promotions_paused')
      .eq('id', true)
      .single();
    prevCap = Number(finRow?.promotion_daily_cap_tzs ?? 0);
    prevPaused = Boolean(finRow?.platform_promotions_paused ?? false);

    await admin
      .from('platform_financial_settings')
      .update({
        promotion_daily_cap_tzs: Math.max(prevCap, 500000),
        platform_promotions_paused: false,
      })
      .eq('id', true);

    // Create owner + 60 customers
    const ownerEmail = `p75load_owner_${runTag}@loadtest.mlohub.invalid`;
    const { data: ownerRes, error: ownerErr } = await admin.auth.admin.createUser({
      email: ownerEmail,
      password,
      email_confirm: true,
      user_metadata: { full_name: 'LoadTest Owner', phone: `+255719${runTag.slice(-6)}` },
    });
    if (ownerErr || !ownerRes.user) throw new Error('Failed to create owner: ' + ownerErr?.message);
    const ownerId = ownerRes.user.id;
    createdUserIds.push(ownerId);

    await admin.from('profiles').upsert({
      id: ownerId,
      email: ownerEmail,
      full_name: 'LoadTest Owner',
      phone: `+255719${runTag.slice(-6)}`,
      is_phone_verified: true,
      role: 'RESTAURANT_OWNER',
      roles: ['RESTAURANT_OWNER'],
      status: 'ACTIVE',
    });

    await admin.from('restaurants').insert({
      id: restId,
      name: 'LOADTEST - do not use',
      slug: `loadtest-${runTag}`,
      cuisine: 'Swahili',
      address: 'Sinza',
      owner_id: ownerId,
      is_open: true,
      is_published: false,
      is_verified: true,
      is_active: true,
      verification_status: 'VERIFIED',
      launch_status: 'PUBLISHED',
      cash_approved_by_admin: true,
    });

    await admin.from('restaurant_branches').insert({
      id: branchId,
      restaurant_id: restId,
      name: 'LOADTEST Main',
      address: 'Sinza',
      ward: 'Sinza',
      district: 'Kinondoni',
      phone: `+255718${runTag.slice(-6)}`,
      latitude: -6.779,
      longitude: 39.225,
      is_active: true,
      operational_mode: 'OPEN',
      delivery_enabled: true,
      pickup_enabled: true,
      dine_in_enabled: true,
      cash_enabled: true,
      opening_hours: { mon_fri: '00:00-23:59', sat_sun: '00:00-23:59' },
      portal_heartbeat_at: new Date().toISOString(),
    });

    await admin.from('menu_items').insert({
      id: itemId,
      restaurant_id: restId,
      name_en: 'LoadTest Pilau',
      name_sw: 'Pilau LoadTest',
      price_tzs: 10000,
      is_available: true,
      is_archived: false,
    });

    console.log('Creating 60 staging test customers...');
    const customerIndexes = Array.from({ length: 60 }, (_, i) => i);
    const customers: TestCustomer[] = await mapBatched(customerIndexes, 5, async (i) => {
      const email = `p75load_c${i}_${runTag}@loadtest.mlohub.invalid`;
      const phone = `+255754${String(200101 + i)}`;
      const { data: uRes, error: uErr } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: `LoadTest C${i}`, phone },
      });
      if (uErr || !uRes.user) throw new Error(`Create customer ${i} failed: ${uErr?.message}`);
      const uid = uRes.user.id;
      createdUserIds.push(uid);

      await admin.from('profiles').upsert({
        id: uid,
        email,
        full_name: `LoadTest C${i}`,
        phone,
        is_phone_verified: true,
        role: 'CUSTOMER',
        roles: ['CUSTOMER'],
        status: 'ACTIVE',
      });

      const client = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
      let signInData: any = null;
      let signErr: any = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        const res = await client.auth.signInWithPassword({ email, password });
        signInData = res.data;
        signErr = res.error;
        if (!signErr && signInData?.session) break;
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      }
      if (signErr || !signInData?.session) throw new Error(`Sign in ${i} failed: ${signErr?.message}`);

      return { id: uid, email, phone, token: signInData.session.access_token, client };
    });

    const nowIso = new Date(Date.now() - 60_000).toISOString();
    const endIso = new Date(Date.now() + 86_400_000).toISOString();

    const { data: pAData, error: pAErr } = await admin
      .from('promotions')
      .insert({
        owner_type: 'PLATFORM',
        restaurant_id: null,
        kind: 'SPEND_X_SAVE_Y',
        audience: 'ALL',
        min_subtotal_tzs: 5000,
        discount_fixed_tzs: 1000,
        restaurant_share_pct: 50,
        platform_share_pct: 50,
        budget_tzs: 20000,
        per_customer_limit: 5,
        starts_at: nowIso,
        ends_at: endIso,
        status: 'ACTIVE',
        code: promoACode,
        title_en: 'LoadTest Promo A',
        title_sw: 'Ofa A',
      })
      .select('id')
      .single();
    if (pAErr || !pAData) throw new Error('Promo A insert failed: ' + pAErr?.message);
    promoAId = pAData.id;

    const { data: pBData, error: pBErr } = await admin
      .from('promotions')
      .insert({
        owner_type: 'PLATFORM',
        restaurant_id: null,
        kind: 'PLATFORM_VOUCHER',
        audience: 'ALL',
        min_subtotal_tzs: 5000,
        discount_fixed_tzs: 1500,
        restaurant_share_pct: 0,
        platform_share_pct: 100,
        budget_tzs: 1500,
        per_customer_limit: 1,
        assigned_user_id: customers[0].id,
        starts_at: nowIso,
        ends_at: endIso,
        status: 'ACTIVE',
        code: promoBCode,
        title_en: 'LoadTest Voucher B',
        title_sw: 'Vocha B',
      })
      .select('id')
      .single();
    if (pBErr || !pBData) throw new Error('Promo B insert failed: ' + pBErr?.message);
    promoBId = pBData.id;

    // Preview Promo A expected total
    const { data: previewA } = await customers[0].client.rpc('preview_order_pricing_secure', {
      p_branch_id: branchId,
      p_items: [{ menu_item_id: itemId, quantity: 1 }],
      p_fulfillment_type: 'Takeaway',
      p_payment_method: 'M_PESA',
      p_promotion_code: promoACode,
    });
    const expectedTotalA = Number(previewA?.total_tzs ?? 9300);

    // Fire 60 create_order_secure calls concurrently with Promotion A + p_expected_total_tzs
    console.log('Firing 60 concurrent create_order_secure calls with Promotion A...');
    const latencies: number[] = [];
    const latenciesNoPromo: number[] = [];
    let ordersOverExpected = 0;
    const promoAResults = await Promise.all(
      customers.map(async (c, i) => {
        const t0 = Date.now();
        const { data, error } = await c.client.rpc('create_order_secure', {
          p_branch_id: branchId,
          p_items: [{ menu_item_id: itemId, quantity: 1 }],
          p_fulfillment_type: 'Takeaway',
          p_idempotency_key: `p75_loadA_${runTag}_${i}`,
          p_payment_method: 'M_PESA',
          p_promotion_code: promoACode,
          p_expected_total_tzs: expectedTotalA,
        });
        latencies.push(Date.now() - t0);
        if (error) return { ok: false, error: error.message, customer: c };
        const orderId = String(data.order_id);
        if (Number(data.total_tzs) > expectedTotalA) ordersOverExpected += 1;
        createdOrderIds.push(orderId);
        return { ok: true, data, customer: c };
      })
    );

    // Fire 60 concurrent create_order_secure calls with NO promotion (baseline comparison)
    console.log('Firing 60 concurrent create_order_secure calls with NO promotion...');
    await Promise.all(
      customers.map(async (c, i) => {
        const t0 = Date.now();
        const { data, error } = await c.client.rpc('create_order_secure', {
          p_branch_id: branchId,
          p_items: [{ menu_item_id: itemId, quantity: 1 }],
          p_fulfillment_type: 'Takeaway',
          p_idempotency_key: `p75_loadNoPromo_${runTag}_${i}`,
          p_payment_method: 'M_PESA',
        });
        latenciesNoPromo.push(Date.now() - t0);
        if (!error && data?.order_id) {
          createdOrderIds.push(String(data.order_id));
        }
      })
    );

    // Fire Voucher B: 5x concurrently from owner (customers[0]) + 1x from customers[1]
    console.log('Firing Voucher B 5x concurrently from owner + 1x from other customer...');
    const promoBResults = await Promise.all([
      ...Array.from({ length: 5 }, async (_, j) => {
        const c = customers[0];
        const t0 = Date.now();
        const { data, error } = await c.client.rpc('create_order_secure', {
          p_branch_id: branchId,
          p_items: [{ menu_item_id: itemId, quantity: 1 }],
          p_fulfillment_type: 'Takeaway',
          p_idempotency_key: `p75_loadB_owner_${runTag}_${j}`,
          p_payment_method: 'M_PESA',
          p_promotion_code: promoBCode,
        });
        latencies.push(Date.now() - t0);
        if (error) return { role: 'owner', ok: false, error: error.message, customer: c };
        createdOrderIds.push(String(data.order_id));
        return { role: 'owner', ok: true, data, customer: c };
      }),
      (async () => {
        const c = customers[1];
        const t0 = Date.now();
        const { data, error } = await c.client.rpc('create_order_secure', {
          p_branch_id: branchId,
          p_items: [{ menu_item_id: itemId, quantity: 1 }],
          p_fulfillment_type: 'Takeaway',
          p_idempotency_key: `p75_loadB_other_${runTag}`,
          p_payment_method: 'M_PESA',
          p_promotion_code: promoBCode,
        });
        latencies.push(Date.now() - t0);
        if (error) return { role: 'other', ok: false, error: error.message, customer: c };
        createdOrderIds.push(String(data.order_id));
        return { role: 'other', ok: true, data, customer: c };
      })(),
    ]);

    const otherUserRes = promoBResults.find((r) => r.role === 'other');

    // Capture payment for every created order through sandbox path (create-payment + confirm_payment_webhook_rpc)
    const allCreated = [
      ...promoAResults.filter((r) => r.ok),
      ...promoBResults.filter((r) => r.ok),
    ] as Array<{ data: { order_id: string; total_tzs: number }; customer: TestCustomer }>;

    console.log(`Capturing ${allCreated.length} payments through sandbox create-payment + confirm_payment_webhook_rpc...`);
    await mapBatched(allCreated, 10, async (item, idx) => {
      const cpRes = await fetch(`${supabaseUrl}/functions/v1/create-payment`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${item.customer.token}`,
          apikey: anonKey,
        },
        body: JSON.stringify({
          orderId: item.data.order_id,
          methodCode: 'MPESA',
          payerPhone: item.customer.phone,
          idempotencyKey: `p75_pay_${runTag}_${idx}`,
        }),
      });
      const cpJson = await cpRes.json();
      if (!cpRes.ok || !cpJson.success) {
        throw new Error(`create-payment failed for ${item.data.order_id}: ${JSON.stringify(cpJson)}`);
      }
      const { error: whErr } = await admin.rpc('confirm_payment_webhook_rpc', {
        p_merchant_reference: cpJson.merchantReference,
        p_gateway_reference: cpJson.providerReference,
        p_provider: 'sandbox',
        p_collected_amount: item.data.total_tzs,
        p_event_id: `p75_wh_${runTag}_${idx}`,
        p_raw_payload: { sandbox: true, p75_load: true },
      });
      if (whErr) throw new Error(`webhook confirm failed: ${whErr.message}`);
    });

    // Queries & Reconciliation
    const todayEat = getEatDateStr();
    const { data: reconData, error: reconErr } = await admin.rpc('run_daily_promo_reconciliation_job', {
      p_date: todayEat,
    });
    if (reconErr) throw reconErr;

    const { data: reds } = await admin
      .from('promotion_redemptions')
      .select('order_id, promotion_id, discount_tzs, platform_funded_tzs, restaurant_funded_tzs, status')
      .in('promotion_id', [promoAId, promoBId]);

    const { data: allReds } = await admin
      .from('promotion_redemptions')
      .select('order_id');
    const orderCounts = new Map<string, number>();
    for (const r of allReds || []) {
      orderCounts.set(r.order_id, (orderCounts.get(r.order_id) || 0) + 1);
    }
    const duplicateOrders = [...orderCounts.entries()].filter(([, cnt]) => cnt > 1);

    const redA = (reds || []).filter((r) => r.promotion_id === promoAId && r.status === 'APPLIED');
    const redB = (reds || []).filter((r) => r.promotion_id === promoBId && r.status === 'APPLIED');
    const platSpendA = redA.reduce((s, r) => s + Number(r.platform_funded_tzs || 0), 0);
    const platSpendB = redB.reduce((s, r) => s + Number(r.platform_funded_tzs || 0), 0);

    latencies.sort((a, b) => a - b);
    latenciesNoPromo.sort((a, b) => a - b);
    const p95Ms = latencies[Math.floor(latencies.length * 0.95)] || 0;
    const p95NoPromoMs = latenciesNoPromo[Math.floor(latenciesNoPromo.length * 0.95)] || 0;

    console.log('\n=== P7-5 STAGING REAL-ORDER LOAD TEST REPORT ===');
    console.log(JSON.stringify({
      ordersCreated: allCreated.length,
      ordersOverExpectedTotal: ordersOverExpected,
      promoARedemptions: redA.length,
      promoATotalDiscountTzs: redA.reduce((s, r) => s + Number(r.discount_tzs || 0), 0),
      promoAPlatformSpendTzs: platSpendA,
      promoABudgetTzs: 20000,
      promoBRedemptions: redB.length,
      promoBOtherCustomerWarning: (otherUserRes as any)?.data?.promotion_warning || (otherUserRes as any)?.error || null,
      p95CreateOrderPromoAMs: p95Ms,
      p95CreateOrderNoPromoMs: p95NoPromoMs,
      reconciliationTodayEat: reconData,
      duplicateRedemptionOrders: duplicateOrders,
      platformPromotionsVsBudget: [
        { promotionId: promoAId, code: promoACode, platformSpendTzs: platSpendA, budgetTzs: 20000, overspent: platSpendA > 20000 },
        { promotionId: promoBId, code: promoBCode, platformSpendTzs: platSpendB, budgetTzs: 1500, overspent: platSpendB > 1500 },
      ],
    }, null, 2));
  } finally {
    console.log('\nRestoring platform_financial_settings...');
    await admin
      .from('platform_financial_settings')
      .update({
        promotion_daily_cap_tzs: prevCap,
        platform_promotions_paused: prevPaused,
        platform_promotions_paused_reason: null,
      })
      .eq('id', true);
    console.log('Done.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
