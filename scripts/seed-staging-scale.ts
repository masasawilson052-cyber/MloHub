/**
 * Staging-only scale seed: 10,000 real auth users + 50,000 orders on a dedicated inactive seed restaurant/branch.
 * Safety: refuses unless SUPABASE_URL targets kjyclojgzeepxksjyzuq AND --confirm-staging is passed.
 */
import { createClient } from '@supabase/supabase-js';

const STAGING_REF = 'kjyclojgzeepxksjyzuq';
const PROD_REF = 'rrebkpeumvqffuwtqvje';
const SEED_REST_ID = 'rest_seed_scale_test';
const SEED_BRANCH_ID = '00000000-0000-4000-8000-000000009999';

async function createAuthUserWithRetry(
  admin: ReturnType<typeof createClient>,
  email: string,
  fullName: string,
): Promise<string | null> {
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const { data, error } = await admin.auth.admin.createUser({
        email,
        email_confirm: true,
        password: crypto.randomUUID(),
        user_metadata: { full_name: fullName },
      });
      if (!error && data.user) return data.user.id;
      const msg = error?.message || '';
      if (msg.includes('already been registered') || msg.includes('already exists')) return null;
      if (error?.status === 429 || error?.status === 0 || msg.includes('rate limit') || msg.includes('fetch failed')) {
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
        continue;
      }
      throw error;
    } catch (err: any) {
      const msg = err?.message || '';
      if (err?.status === 0 || msg.includes('fetch failed') || msg.includes('ECONNRESET')) {
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  return null;
}

async function main() {
  const args = process.argv.slice(2);
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

  if (!args.includes('--confirm-staging')) {
    console.error('Refused: pass --confirm-staging to run staging scale seed.');
    process.exit(1);
  }
  if (url.includes(PROD_REF) || !url.includes(STAGING_REF)) {
    console.error(`Refused: SUPABASE_URL must target staging (${STAGING_REF}), never production.`);
    process.exit(1);
  }
  if (!serviceKey) {
    console.error('Refused: SUPABASE_SERVICE_ROLE_KEY is required.');
    process.exit(1);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // 1. Seed anchor user
  const anchorEmail = 'scale.anchor@seed.mlohub.invalid';
  let anchorId: string | undefined;
  const { data: existing } = await admin.from('profiles').select('id').eq('email', anchorEmail).maybeSingle();
  if (existing?.id) {
    anchorId = existing.id;
  } else {
    const createdId = await createAuthUserWithRetry(admin, anchorEmail, 'Scale Seed Anchor');
    if (createdId) anchorId = createdId;
  }
  if (!anchorId) throw new Error('Unable to resolve seed anchor user');

  // 2. Dedicated inactive seed restaurant + branch
  const { error: restErr } = await admin.from('restaurants').upsert(
    {
      id: SEED_REST_ID,
      name: 'SEED Scale Test',
      slug: 'seed-scale-test',
      cuisine: 'Test',
      address: 'Seed Yard',
      owner_id: anchorId,
      is_open: false,
      is_published: false,
      is_verified: false,
      is_active: false,
      verification_status: 'PENDING_VERIFICATION',
    },
    { onConflict: 'id' },
  );
  if (restErr) throw restErr;

  const { error: brErr } = await admin.from('restaurant_branches').upsert(
    {
      id: SEED_BRANCH_ID,
      restaurant_id: SEED_REST_ID,
      name: 'SEED Scale Test',
      address: 'Seed Yard',
      ward: 'Seed',
      district: 'Kinondoni',
      phone: '+255799000000',
      latitude: -6.779,
      longitude: 39.225,
      is_active: false,
    },
    { onConflict: 'id' },
  );
  if (brErr) throw brErr;

  // 3. Create 10,000 real auth users (concurrency 5, retry on 429)
  const { count: existingSeedUsers } = await admin
    .from('profiles')
    .select('*', { count: 'exact', head: true })
    .like('email', 'seed-%@seed.mlohub.invalid');
  const startUserIdx = (existingSeedUsers || 0) + 1;
  console.log(`Creating seed auth users from ${startUserIdx} to 10000 (concurrency 5)...`);
  for (let i = startUserIdx; i <= 10000; i += 5) {
    const batch = Array.from({ length: Math.min(5, 10000 - i + 1) }, (_, j) => i + j);
    await Promise.all(
      batch.map((n) => createAuthUserWithRetry(admin, `seed-${n}@seed.mlohub.invalid`, `Seed User ${n}`)),
    );
    if (i % 500 === 1) console.log(`Seeded users up to ${i + 4}`);
  }

  // 4. Seed 50,000 orders on SEED_BRANCH_ID, spread 61–240 days ago
  console.log('Seeding 50,000 CANCELLED/PENDING SEED- orders (61-240 days ago)...');
  const nowMs = Date.now();
  const batchSize = 500;
  for (let offset = 0; offset < 50000; offset += batchSize) {
    const orders = Array.from({ length: batchSize }, (_, i) => {
      const idx = offset + i + 1;
      const daysAgo = 61 + (idx % 180); // 61..240 days ago
      const createdIso = new Date(nowMs - daysAgo * 86400 * 1000).toISOString();
      return {
        id: `seed_ord_${idx}`,
        order_number: `SEED-${String(idx).padStart(6, '0')}`,
        user_id: anchorId,
        restaurant_id: SEED_REST_ID,
        branch_id: SEED_BRANCH_ID,
        status: 'CANCELLED',
        cancellation_source: 'CUSTOMER',
        payment_method: 'M_PESA',
        payment_status: 'PENDING',
        subtotal_tzs: 10000,
        delivery_fee_tzs: 2000,
        service_fee_tzs: 500,
        total_tzs: 12500,
        dining_option: 'DELIVERY',
        created_at: createdIso,
      };
    });
    const { error } = await admin.from('orders').upsert(orders, { onConflict: 'id' });
    if (error) throw error;
    await admin
      .from('notification_event_outbox')
      .delete()
      .in('aggregate_id', orders.map((o) => o.id));
    if ((offset + batchSize) % 10000 === 0) console.log(`Seeded orders: ${offset + batchSize}`);
  }

  // 5. Verify zero outbox/notifications/SMS rows for seed orders/users
  const { count: outboxCnt } = await admin
    .from('notification_event_outbox')
    .select('*', { count: 'exact', head: true })
    .like('aggregate_id', 'seed_ord_%');
  const { count: notifCnt } = await admin
    .from('notifications')
    .select('*', { count: 'exact', head: true })
    .like('order_id', 'seed_ord_%');
  const { count: smsCnt } = await admin
    .from('sms_logs')
    .select('*', { count: 'exact', head: true })
    .like('order_id', 'seed_ord_%');

  console.log('POST_SEED_COUNTS:', { outboxCnt, notifCnt, smsCnt });
  if ((outboxCnt || 0) > 0 || (notifCnt || 0) > 0 || (smsCnt || 0) > 0) {
    throw new Error(`Expected 0 outbox/notif/sms rows after seed, got ${JSON.stringify({ outboxCnt, notifCnt, smsCnt })}`);
  }
  console.log('Staging scale seed complete (0 side-effect notifications).');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
