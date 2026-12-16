/**
 * Batched cleanup script for staging scale seed rows (orders, outbox, seed restaurant, and auth users).
 */
import { createClient } from '@supabase/supabase-js';

const STAGING_REF = 'kjyclojgzeepxksjyzuq';
const PROD_REF = 'rrebkpeumvqffuwtqvje';
const SEED_REST_ID = 'rest_seed_scale_test';

async function main() {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (url.includes(PROD_REF) || !url.includes(STAGING_REF)) {
    console.error(`Refused: must target staging (${STAGING_REF}).`);
    process.exit(1);
  }
  if (!serviceKey) throw new Error('SUPABASE_SERVICE_ROLE_KEY required');

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // 1. Batched delete of seed_ord_% orders (2,000 per request)
  let deletedOrders = 0;
  while (true) {
    const { data: ids, error: selErr } = await admin.from('orders').select('id').like('id', 'seed_ord_%').limit(2000);
    if (selErr) throw selErr;
    if (!ids || ids.length === 0) break;
    const idList = ids.map((r) => r.id);
    const { error: delErr } = await admin.from('orders').delete().in('id', idList);
    if (delErr) throw delErr;
    deletedOrders += idList.length;
    console.log(`Deleted seed orders: ${deletedOrders}`);
  }

  // 2. Batched delete of any outbox rows referencing seed_ord_%
  while (true) {
    const { data: ids } = await admin
      .from('notification_event_outbox')
      .select('id')
      .like('aggregate_id', 'seed_ord_%')
      .limit(1000);
    if (!ids || ids.length === 0) break;
    await admin.from('notification_event_outbox').delete().in('id', ids.map((x) => x.id));
  }

  // 3. Delete dedicated seed restaurant (cascades branch)
  await admin.from('restaurants').delete().eq('id', SEED_REST_ID);

  // 4. Batched auth.admin.deleteUser for @seed.mlohub.invalid
  let deletedUsers = 0;
  while (true) {
    const { data: users, error: uErr } = await admin
      .from('profiles')
      .select('id')
      .like('email', '%@seed.mlohub.invalid')
      .limit(50);
    if (uErr) throw uErr;
    if (!users || users.length === 0) break;
    await Promise.all(users.map((u) => admin.auth.admin.deleteUser(u.id)));
    deletedUsers += users.length;
    console.log(`Deleted seed auth users: ${deletedUsers}`);
  }

  console.log('Staging seed cleanup complete.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
