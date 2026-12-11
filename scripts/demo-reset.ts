/**
 * MloHub Prompt 36: Fast Staging Demo Reset (< 2 minutes)
 *
 * Strictly REFUSES production (rrebkpeumvqffuwtqvje).
 * Deletes all orders created after the seeded baseline (non demo_ord_seed_*),
 * resets all platform bad-day switches, closes open incidents, unpauses all
 * demo restaurants/branches, and refreshes health snapshots.
 */
import { createClient } from '@supabase/supabase-js';
import { DEMO_RESTAURANTS } from './seed-demo-catalog';

const PRODUCTION_REF = 'rrebkpeumvqffuwtqvje';
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}
if (SUPABASE_URL.toLowerCase().includes(PRODUCTION_REF)) {
  console.error(`PRODUCTION GUARD TRIGGERED: Refusing to reset production (${PRODUCTION_REF}).`);
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  const startedAt = Date.now();
  console.log(`\n🔄 MloHub Staging Demo Reset -> ${SUPABASE_URL}`);

  // 1. Delete all post-seed orders (anything NOT starting with demo_ord_seed_)
  const { data: extraOrders, error: oErr } = await admin
    .from('orders')
    .select('id')
    .not('id', 'like', 'demo_ord_seed_%');
  if (oErr) throw oErr;

  const extraIds = (extraOrders || []).map((o) => o.id);
  if (extraIds.length > 0) {
    await admin.from('order_issues').delete().in('order_id', extraIds);
    await admin.from('refund_requests').delete().in('order_id', extraIds);
    await admin.from('reviews').delete().in('order_id', extraIds);
    await admin.from('payments').delete().in('order_id', extraIds);
    await admin.from('order_items').delete().in('order_id', extraIds);
    await admin.from('orders').delete().in('id', extraIds);
  }
  console.log(`  ✓ Removed ${extraIds.length} post-seed order(s) and linked records`);

  // 2. Reset all platform bad-day switches and close open incidents
  await admin
    .from('platform_operational_settings')
    .update({
      maintenance_mode: false,
      orders_paused: false,
      paused_zones: [],
      disabled_payment_methods: [],
      restaurant_applications_enabled: true,
      customer_banner_enabled: false,
      customer_banner_en: '',
      customer_banner_sw: '',
      customer_banner_ends_at: null,
      change_reason: 'Demo reset',
      updated_at: new Date().toISOString(),
    })
    .eq('id', true);

  const { data: closedIncs } = await admin
    .from('platform_incidents')
    .update({
      status: 'CLOSED',
      closed_by_name: 'Demo Reset',
      closed_at: new Date().toISOString(),
      close_note: 'Closed automatically by scripts/demo-reset.ts',
    })
    .eq('status', 'OPEN')
    .select('id');
  console.log(`  ✓ Reset platform switches and closed ${(closedIncs || []).length} open incident(s)`);

  // 3. Unpause & restore all 8 demo restaurants and their branches
  const demoRestIds = DEMO_RESTAURANTS.map((r) => r.id);
  await admin
    .from('restaurants')
    .update({
      is_active: true,
      is_published: true,
      is_verified: true,
      is_open: true,
      verification_status: 'VERIFIED',
      archived_at: null,
    })
    .in('id', demoRestIds);

  await admin
    .from('restaurant_branches')
    .update({
      operational_mode: 'OPEN',
      paused_until: null,
      pause_reason: null,
      busy_delay_minutes: 0,
      busy_until: null,
      consecutive_missed_orders: 0,
      portal_heartbeat_at: new Date().toISOString(),
    })
    .in('restaurant_id', demoRestIds);
  console.log(`  ✓ Unpaused all ${demoRestIds.length} demo restaurants and branches`);

  // 4. Refresh health snapshots to seeded baseline
  await admin.rpc('run_nightly_restaurant_health_job');

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(2);
  console.log(`✅ Staging demo reset finished in ${elapsed}s (well under 2-minute budget)!\n`);
}

main().catch((err) => {
  console.error('Demo reset failed:', err);
  process.exit(1);
});
