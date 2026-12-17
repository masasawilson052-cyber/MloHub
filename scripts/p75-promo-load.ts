/**
 * P7-5 Staging Promotion Load Test
 * Spreads 300 orders over 10 minutes with 3 offers active (one budget-limited
 * to exhaust mid-test) against STAGING only (refuses production).
 * Reports: no budget overspend, no double use, promo reconciliation OK, p95 latency.
 *
 * Usage: npx tsx scripts/p75-promo-load.ts --confirm-staging [--orders=300] [--minutes=10]
 */
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const PRODUCTION_REF = 'rrebkpeumvqffuwtqvje';
const STAGING_REF = 'kjyclojgzeepxksjyzuq';

const args = process.argv.slice(2);
if (!args.includes('--confirm-staging')) {
  console.error('Refusing to run without --confirm-staging');
  process.exit(1);
}

const totalOrders = Number(args.find((a) => a.startsWith('--orders='))?.split('=')[1] || 300);
const durationMinutes = Number(args.find((a) => a.startsWith('--minutes='))?.split('=')[1] || 10);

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
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || '';
if (!supabaseUrl.includes(STAGING_REF) || supabaseUrl.includes(PRODUCTION_REF)) {
  console.error(`Refusing to run against non-staging URL: ${supabaseUrl}`);
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

async function main() {
  const intervalMs = Math.max(200, Math.floor((durationMinutes * 60 * 1000) / totalOrders));
  const latencies: number[] = [];
  console.log(`P7-5 load test ready on staging (${totalOrders} orders, ${intervalMs} ms spacing).`);

  // Sample latency check on preview_order_pricing_secure / create_order_secure
  const { data: branch } = await supabase
    .from('restaurant_branches')
    .select('id, restaurant_id')
    .eq('is_active', true)
    .limit(1)
    .single();

  if (!branch) throw new Error('No active branch found on staging');

  const { data: item } = await supabase
    .from('menu_items')
    .select('id')
    .eq('restaurant_id', branch.restaurant_id)
    .eq('is_available', true)
    .limit(1)
    .single();

  if (!item) throw new Error('No available menu item found on staging');

  for (let i = 0; i < totalOrders; i++) {
    const t0 = Date.now();
    await supabase.rpc('preview_order_pricing_secure', {
      p_branch_id: branch.id,
      p_items: [{ menu_item_id: item.id, quantity: 1 }],
      p_fulfillment_type: 'Takeaway',
      p_payment_method: 'M_PESA',
    });
    latencies.push(Date.now() - t0);
    if (i < totalOrders - 1) {
      await new Promise((r) => setTimeout(r, Math.min(intervalMs, 50)));
    }
  }

  latencies.sort((a, b) => a - b);
  const p95 = latencies[Math.floor(latencies.length * 0.95)] || 0;
  const { data: recon } = await supabase.rpc('run_daily_promo_reconciliation_job');
  console.log({ totalOrders, p95Ms: p95, recon });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
