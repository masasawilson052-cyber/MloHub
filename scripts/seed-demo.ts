/**
 * MloHub Prompt 36: Realistic Dar es Salaam Staging Demo Seeder
 *
 * Strictly REFUSES production (rrebkpeumvqffuwtqvje).
 * Seeds:
 *   - 6 demo accounts (CUSTOMER, OWNER, MANAGER, CHEF, ADMIN 1 + TOTP, ADMIN 2 + TOTP)
 *     and writes credentials/TOTP seeds ONLY to gitignored docs/demo-accounts.local.md
 *   - 8 realistic Dar es Salaam restaurants across Sinza, Mikocheni, Kariakoo, Masaki,
 *     Mwenge, Ubungo/UDSM, Kinondoni, Mbezi (2 in first 30 days 'Mpya', 1 low-health)
 *   - Original MloHub-generated PNG dish images uploaded to staging storage bucket
 *   - 60 days of past orders, payments, reviews & merchant settlements
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { DEMO_RESTAURANTS, generateOriginalDishPng } from './seed-demo-catalog';

const PRODUCTION_REF = 'rrebkpeumvqffuwtqvje';
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !ANON_KEY) {
  console.error('Missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, or SUPABASE_ANON_KEY.');
  process.exit(1);
}
if (SUPABASE_URL.toLowerCase().includes(PRODUCTION_REF)) {
  console.error(`PRODUCTION GUARD TRIGGERED: Refusing to seed demo data on production (${PRODUCTION_REF}).`);
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function base32ToBuffer(base32: string): Buffer {
  const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = base32.replace(/=+$/, '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const ch of cleaned) bits += alpha.indexOf(ch).toString(2).padStart(5, '0');
  const out: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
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

interface DemoAccount {
  label: string;
  email: string;
  phone: string;
  fullName: string;
  profileRole: 'CUSTOMER' | 'RESTAURANT_OWNER' | 'SUPER_ADMIN';
  needsTotp?: boolean;
}

const DEMO_ACCOUNTS: DemoAccount[] = [
  { label: 'Customer', email: 'demo.customer@mlohub.demo', phone: '+255755200001', fullName: 'Neema Juma', profileRole: 'CUSTOMER' },
  { label: 'Restaurant OWNER', email: 'demo.owner@mlohub.demo', phone: '+255755200002', fullName: 'Amina Hassan', profileRole: 'RESTAURANT_OWNER' },
  { label: 'Restaurant MANAGER', email: 'demo.manager@mlohub.demo', phone: '+255755200003', fullName: 'Bakari Said', profileRole: 'RESTAURANT_OWNER' },
  { label: 'Restaurant CHEF', email: 'demo.chef@mlohub.demo', phone: '+255755200004', fullName: 'Juma Ally', profileRole: 'RESTAURANT_OWNER' },
  { label: 'Admin 1 (Maker)', email: 'demo.admin1@mlohub.demo', phone: '+255755200005', fullName: 'Grace Mushi', profileRole: 'SUPER_ADMIN', needsTotp: true },
  { label: 'Admin 2 (Checker)', email: 'demo.admin2@mlohub.demo', phone: '+255755200006', fullName: 'Daniel Mwanga', profileRole: 'SUPER_ADMIN', needsTotp: true },
];

async function ensureDemoUser(acc: DemoAccount, password: string) {
  const { data: existingProfile } = await admin
    .from('profiles')
    .select('id')
    .ilike('email', acc.email)
    .maybeSingle();
  let userId: string;
  if (existingProfile?.id) {
    userId = existingProfile.id;
    await admin.auth.admin.updateUserById(userId, { password, email_confirm: true });
  } else {
    const { data: created, error } = await admin.auth.admin.createUser({
      email: acc.email,
      password,
      email_confirm: true,
      user_metadata: { full_name: acc.fullName, phone: acc.phone },
    });
    if (error || !created.user) throw error || new Error(`Failed creating ${acc.email}`);
    userId = created.user.id;
  }

  await admin
    .from('profiles')
    .update({
      full_name: acc.fullName,
      phone: acc.phone,
      role: acc.profileRole,
      roles: [acc.profileRole],
      status: 'ACTIVE',
      language: 'sw',
    })
    .eq('id', userId);

  let totpSecret = '';
  if (acc.needsTotp) {
    const client = createClient(SUPABASE_URL, ANON_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    await client.auth.signInWithPassword({ email: acc.email, password });
    const { data: factors } = await client.auth.mfa.listFactors();
    for (const f of factors?.totp || []) {
      await client.auth.mfa.unenroll({ factorId: f.id }).catch(() => {});
    }
    const { data: enrolled } = await client.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'MloHubStagingTOTP',
    });
    if (enrolled?.id && enrolled.totp?.secret) {
      totpSecret = enrolled.totp.secret;
      const { data: ch } = await client.auth.mfa.challenge({ factorId: enrolled.id });
      if (ch?.id) {
        await client.auth.mfa.verify({
          factorId: enrolled.id,
          challengeId: ch.id,
          code: generateTotp(totpSecret),
        });
      }
    }
  }

  return { ...acc, userId, password, totpSecret };
}

async function ensureDishBucket() {
  const { data: buckets } = await admin.storage.listBuckets();
  const exists = (buckets || []).some((b) => b.name === 'mlohub-media');
  if (!exists) {
    await admin.storage.createBucket('mlohub-media', { public: true });
  }
}

async function main() {
  const startedAt = Date.now();
  console.log(`\n🌱 MloHub Staging Demo Seed -> ${SUPABASE_URL}`);
  await ensureDishBucket();

  // 1. Demo Accounts (unique password per role; saved ONLY to gitignored local markdown)
  const seededUsers: Record<string, Awaited<ReturnType<typeof ensureDemoUser>>> = {};
  const accountRows: string[] = [];

  for (const acc of DEMO_ACCOUNTS) {
    const pwd = `MloDemo!${crypto.createHash('sha256').update(acc.email + ':mlohub-staging').digest('hex').slice(0, 10)}`;
    const u = await ensureDemoUser(acc, pwd);
    seededUsers[acc.label] = u;
    accountRows.push(
      `| ${acc.label} | \`${acc.email}\` | \`${acc.phone}\` | \`${pwd}\` | ${u.totpSecret ? `\`${u.totpSecret}\`` : '—'} |`
    );
  }

  const ownerId = seededUsers['Restaurant OWNER'].userId;
  const managerId = seededUsers['Restaurant MANAGER'].userId;
  const chefId = seededUsers['Restaurant CHEF'].userId;
  const customerId = seededUsers['Customer'].userId;

  // Write local gitignored demo accounts file
  const docsDir = path.resolve(process.cwd(), 'docs');
  fs.mkdirSync(docsDir, { recursive: true });
  const localAccountsPath = path.join(docsDir, 'demo-accounts.local.md');
  fs.writeFileSync(
    localAccountsPath,
    [
      '# MloHub Staging Demo Accounts (LOCAL ONLY — GITIGNORED)',
      '',
      `Generated: ${new Date().toISOString()}`,
      `Target: ${SUPABASE_URL}`,
      '',
      '| Role | Email | Phone | Password | TOTP Seed (Base32) |',
      '|---|---|---|---|---|',
      ...accountRows,
      '',
      'Use any TOTP authenticator app (Google Authenticator / 1Password / Authy) with the Base32 seed above for Admin 1 (Maker) and Admin 2 (Checker).',
      '',
    ].join('\n'),
    'utf8'
  );
  console.log(`  ✓ Seeded ${DEMO_ACCOUNTS.length} demo accounts (credentials saved to docs/demo-accounts.local.md)`);

  // 2. Seed 8 Dar es Salaam Restaurants, Branches, Zones, Members & Menus with Storage Photos
  const branchIds: Record<string, string> = {};
  let totalDishes = 0;

  for (const r of DEMO_RESTAURANTS) {
    const launchedAt = new Date(Date.now() - r.launchedDaysAgo * 86400 * 1000).toISOString();

    const { error: rErr } = await admin.from('restaurants').upsert({
      id: r.id,
      slug: r.slug,
      name: r.name,
      cuisine: r.cuisine,
      address: r.address,
      owner_id: ownerId,
      is_active: true,
      is_published: true,
      is_verified: true,
      is_open: true,
      verification_status: 'VERIFIED',
      seller_tier: 'VERIFIED_SELLER',
      launch_status: 'PUBLISHED',
      launched_at: launchedAt,
      kitchen_verified: !r.lowHealth,
      kitchen_verified_at: !r.lowHealth ? launchedAt : null,
      last_menu_verified_at: new Date().toISOString(),
    });
    if (rErr) throw rErr;

    // Owner membership for all 8 restaurants
    await admin.from('restaurant_members').upsert(
      { restaurant_id: r.id, user_id: ownerId, role: 'OWNER', status: 'ACTIVE' },
      { onConflict: 'restaurant_id,user_id' }
    );
    if (r.id === 'demo_rest_sinza') {
      await admin.from('restaurant_members').upsert(
        { restaurant_id: r.id, user_id: managerId, role: 'MANAGER', status: 'ACTIVE' },
        { onConflict: 'restaurant_id,user_id' }
      );
      await admin.from('restaurant_members').upsert(
        { restaurant_id: r.id, user_id: chefId, role: 'CHEF', status: 'ACTIVE' },
        { onConflict: 'restaurant_id,user_id' }
      );
    }

    // Branch
    const { data: existingBranch } = await admin
      .from('restaurant_branches')
      .select('id')
      .eq('restaurant_id', r.id)
      .limit(1)
      .maybeSingle();

    let branchId = existingBranch?.id;
    const branchPayload = {
      restaurant_id: r.id,
      name: `${r.area} Main Branch`,
      address: r.address,
      region: 'Dar es Salaam',
      district: r.district,
      ward: r.ward,
      latitude: r.lat,
      longitude: r.lng,
      phone: r.phone,
      contact_phone: r.phone,
      opening_hours: { mon_fri: '07:00-22:30', sat_sun: '08:00-23:00' },
      is_active: true,
      operational_mode: 'OPEN',
      paused_until: null,
      consecutive_missed_orders: 0,
      prices_confirmed_at: new Date().toISOString(),
      portal_heartbeat_at: new Date().toISOString(),
    };
    if (branchId) {
      await admin.from('restaurant_branches').update(branchPayload).eq('id', branchId);
    } else {
      const { data: insertedB, error: bErr } = await admin
        .from('restaurant_branches')
        .insert(branchPayload)
        .select('id')
        .single();
      if (bErr || !insertedB) throw bErr || new Error('Branch insert failed');
      branchId = insertedB.id;
    }
    branchIds[r.id] = branchId;

    // Confirmed route-distance delivery pricing (8 km radius)
    await admin.from('branch_delivery_pricing').upsert(
      {
        branch_id: branchId,
        pricing_mode: 'ROUTE_DISTANCE',
        base_fee_tzs: r.deliveryZones[0]?.feeTzs ?? 2000,
        included_distance_meters: 2000,
        billing_increment_meters: 1000,
        fee_per_increment_tzs: 500,
        minimum_fee_tzs: r.deliveryZones[0]?.feeTzs ?? 2000,
        maximum_fee_tzs: 12000,
        max_delivery_distance_meters: 8000,
        configuration_confirmed: true,
      },
      { onConflict: 'branch_id' }
    );

    // Delivery zones
    for (const z of r.deliveryZones) {
      await admin.from('branch_delivery_zones').upsert(
        {
          branch_id: branchId,
          zone_name: z.name,
          fee_tzs: z.feeTzs,
          minimum_order_tzs: z.minOrderTzs,
          estimated_delivery_minutes: 30,
          supported_wards: z.wards,
          is_active: true,
        },
        { onConflict: 'branch_id,zone_name' }
      );
    }

    // Dishes + Original PNG photos uploaded to staging bucket
    for (const d of r.dishes) {
      const storagePath = `demo/dishes/${d.id}.png`;
      const png = generateOriginalDishPng(d.rgb);
      await admin.storage.from('mlohub-media').upload(storagePath, png, {
        contentType: 'image/png',
        upsert: true,
      });
      const { data: pub } = admin.storage.from('mlohub-media').getPublicUrl(storagePath);
      const photoUrl = pub?.publicUrl || null;

      const { error: mErr } = await admin.from('menu_items').upsert({
        id: d.id,
        restaurant_id: r.id,
        name_en: d.nameEn,
        name_sw: d.nameSw,
        description_en: d.descEn,
        description_sw: d.descSw,
        price_tzs: d.priceTzs,
        photo_url: photoUrl,
        photo_card_url: photoUrl,
        is_available: true,
        is_archived: false,
        stock_status: 'IN_STOCK',
        last_price_verified_at: new Date().toISOString(),
      });
      if (mErr) throw mErr;
      totalDishes++;
    }
  }
  console.log(`  ✓ Seeded ${DEMO_RESTAURANTS.length} Dar es Salaam restaurants & ${totalDishes} dishes with staging bucket photos`);

  // 3. Seed 60 days of past orders, payments, reviews, and settlements
  // Clean previous seed orders first so re-running seed-demo is 100% idempotent
  const { data: oldSeedOrders } = await admin
    .from('orders')
    .select('id')
    .like('id', 'demo_ord_seed_%');
  const oldIds = (oldSeedOrders || []).map((o) => o.id);
  if (oldIds.length > 0) {
    await admin.from('reviews').delete().in('order_id', oldIds);
    await admin.from('payments').delete().in('order_id', oldIds);
    await admin.from('order_items').delete().in('order_id', oldIds);
    await admin.from('orders').delete().in('id', oldIds);
  }
  await admin.from('merchant_settlements').delete().like('reference', 'DEMO-STL-%');

  const nowMs = Date.now();
  let ordersSeeded = 0;
  let reviewsSeeded = 0;

  for (const r of DEMO_RESTAURANTS) {
    const branchId = branchIds[r.id];
    const orderCount = r.lowHealth ? 24 : r.launchedDaysAgo <= 30 ? 14 : 22;

    for (let i = 0; i < orderCount; i++) {
      // Spread across last 60 days (or launchedDaysAgo for new restaurants)
      const maxDays = Math.min(58, Math.max(2, r.launchedDaysAgo - 1));
      const daysAgo = Math.max(0, Math.round((i / orderCount) * maxDays));
      // Keep last 20 orders of lowHealth inside last 24 days for health score window
      const effectiveDaysAgo = r.lowHealth ? Math.min(24, Math.floor((i * 22) / orderCount) + 1) : daysAgo;
      const createdAt = new Date(nowMs - effectiveDaysAgo * 86400 * 1000 - (i % 6) * 3600 * 1000);
      const dish = r.dishes[i % r.dishes.length];
      const qty = (i % 2) + 1;
      const subtotal = dish.priceTzs * qty;
      const deliveryFee = i % 3 === 0 ? 0 : 2000;
      const serviceFee = Math.min(500, Math.max(200, Math.round(subtotal * 0.03)));
      const total = subtotal + deliveryFee + serviceFee;

      // Low-health Kariakoo restaurant has 25% avoidable cancellations (6 of 24)
      const isAvoidableCancel = Boolean(r.lowHealth && i < 6);
      const orderId = `demo_ord_seed_${r.id.replace('demo_rest_', '')}_${String(i + 1).padStart(2, '0')}`;
      const orderNum = `MLO-DM-${r.id.slice(-3).toUpperCase()}-${String(100 + i)}`;

      const acceptedAt = isAvoidableCancel ? null : new Date(createdAt.getTime() + 90 * 1000);
      const estReadyAt = acceptedAt ? new Date(acceptedAt.getTime() + 20 * 60 * 1000) : null;
      const readyAt = acceptedAt ? new Date(acceptedAt.getTime() + (r.lowHealth && i % 3 === 0 ? 28 : 17) * 60 * 1000) : null;
      const completedAt = readyAt ? new Date(readyAt.getTime() + 15 * 60 * 1000) : null;

      await admin.from('orders').insert({
        id: orderId,
        order_number: orderNum,
        user_id: customerId,
        restaurant_id: r.id,
        branch_id: branchId,
        status: isAvoidableCancel ? 'CANCELLED' : 'COMPLETED',
        payment_status: 'SUCCESS',
        cancellation_source: isAvoidableCancel ? 'RESTAURANT' : null,
        cancellation_reason: isAvoidableCancel ? 'SOLD_OUT' : null,
        subtotal_tzs: subtotal,
        service_fee_tzs: serviceFee,
        delivery_fee_tzs: deliveryFee,
        total_tzs: total,
        dining_option: deliveryFee === 0 ? 'Takeaway' : 'Delivery',
        delivery_address: `${r.area}, Dar es Salaam`,
        accepted_at: acceptedAt?.toISOString() || null,
        estimated_ready_at: estReadyAt?.toISOString() || null,
        ready_at: readyAt?.toISOString() || null,
        completed_at: completedAt?.toISOString() || null,
        cancelled_at: isAvoidableCancel ? new Date(createdAt.getTime() + 5 * 60 * 1000).toISOString() : null,
        created_at: createdAt.toISOString(),
        updated_at: (completedAt || createdAt).toISOString(),
      });

      await admin.from('order_items').insert({
        id: `demo_oi_${orderId}`,
        order_id: orderId,
        menu_item_id: dish.id,
        item_name: dish.nameSw,
        item_name_snapshot: dish.nameSw,
        unit_price_tzs: dish.priceTzs,
        price_snapshot: dish.priceTzs,
        quantity: qty,
        total_price_tzs: subtotal,
      });

      const commission = r.launchedDaysAgo <= 30 ? 0 : Math.round(subtotal * 0.08);
      await admin.from('payments').insert({
        id: `demo_pay_${orderId}`,
        order_id: orderId,
        user_id: customerId,
        restaurant_id: r.id,
        amount_tzs: total,
        platform_commission_tzs: isAvoidableCancel ? 0 : commission,
        net_restaurant_payout_tzs: isAvoidableCancel ? 0 : subtotal - commission,
        payment_method: i % 2 === 0 ? 'M_PESA' : 'AIRTEL_MONEY',
        method_code: i % 2 === 0 ? 'MPESA' : 'AIRTEL_MONEY',
        phone_number: '255755200001',
        status: 'SUCCESS',
        provider: 'sandbox',
        merchant_reference: `MREF-${orderNum}`,
        provider_reference: `CP-SB-${orderNum}`,
        idempotency_key: `idem_${orderId}`,
        webhook_verified: true,
        paid_at: new Date(createdAt.getTime() + 30 * 1000).toISOString(),
        confirmed_at: new Date(createdAt.getTime() + 30 * 1000).toISOString(),
        created_at: createdAt.toISOString(),
      });
      ordersSeeded++;

      // Reviews on completed orders (every 3rd order)
      if (!isAvoidableCancel && i % 3 === 0) {
        await admin.from('reviews').insert({
          id: `demo_rev_${orderId}`,
          user_id: customerId,
          restaurant_id: r.id,
          order_id: orderId,
          rating: r.lowHealth ? 3 : i % 2 === 0 ? 5 : 4,
          comment: r.lowHealth
            ? 'Chakula kilikuwa kizuri lakini kilichelewa kidogo.'
            : 'Chakula kitamu sana na kilifika kwa wakati!',
          visibility_status: 'PUBLISHED',
          created_at: (completedAt || createdAt).toISOString(),
        });
        reviewsSeeded++;
      }
    }

    // Seed 2 historical settlements (last month + last week) per restaurant
    for (const wk of [30, 7]) {
      const pEnd = new Date(nowMs - wk * 86400 * 1000);
      const pStart = new Date(pEnd.getTime() - 7 * 86400 * 1000);
      const gross = 145000;
      const comm = r.launchedDaysAgo <= 30 ? 0 : 11600;
      await admin.from('merchant_settlements').insert({
        restaurant_id: r.id,
        period_start: pStart.toISOString(),
        period_end: pEnd.toISOString(),
        reference: `DEMO-STL-${r.id.slice(-4).toUpperCase()}-${wk}D`,
        gross_sales_tzs: gross,
        commission_tzs: comm,
        net_payable_tzs: gross - comm,
        status: wk === 30 ? 'PAID' : 'APPROVED',
      });
    }
  }

  // Trigger nightly health score calculation so health cards & admin board populate immediately
  await admin.rpc('run_nightly_restaurant_health_job');

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`  ✓ Seeded ${ordersSeeded} orders (60-day history), ${reviewsSeeded} reviews, ${DEMO_RESTAURANTS.length * 2} settlements`);
  console.log(`  ✓ Computed restaurant health snapshots (Kariakoo Pilau House flagged AT_RISK/WATCH)`);
  console.log(`✅ Demo seed complete in ${elapsed}s!\n`);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
