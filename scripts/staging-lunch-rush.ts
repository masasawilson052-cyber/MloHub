/**
 * Prompt P3-1: Staging Lunch Rush Simulator
 * Places 30 paid staging test orders over 10 minutes (or --count=N --duration-sec=S)
 * for one staging branch using the staging-test-payment path.
 *
 * SAFETY: Strictly refuses the production Supabase URL (rrebkpeumvqffuwtqvje).
 *
 * Usage:
 *   npx tsx scripts/staging-lunch-rush.ts --count=30 --duration-sec=600
 *   npx tsx scripts/staging-lunch-rush.ts --count=5 --duration-sec=15   # quick verification
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const PROD_REF = 'rrebkpeumvqffuwtqvje';

function loadEnvStaging(): Record<string, string> {
  const envPath = path.join(process.cwd(), '.env.staging');
  const out: Record<string, string> = {};
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m) out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
  return out;
}

function parseArg(name: string, fallback: number): number {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  const n = Number(hit.split('=')[1]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function parseStrArg(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split('=')[1] : undefined;
}

export function assertStagingUrl(url: string): void {
  if (!url) throw new Error('Missing EXPO_PUBLIC_SUPABASE_URL');
  if (url.includes(PROD_REF)) {
    throw new Error(`REFUSED: scripts/staging-lunch-rush.ts cannot run against production (${PROD_REF}).`);
  }
}

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const envFile = loadEnvStaging();
  const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || envFile.EXPO_PUBLIC_SUPABASE_URL || '';
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || envFile.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
  assertStagingUrl(supabaseUrl);

  const count = parseArg('count', 30);
  const durationSec = parseArg('duration-sec', 600);
  const intervalMs = count > 1 ? Math.floor((durationSec * 1000) / (count - 1)) : 0;

  const customerEmail = parseStrArg('customer-email') || process.env.DEMO_CUSTOMER_EMAIL || 'demo.customer@mlohub.demo';
  const customerPassword = parseStrArg('customer-password') || process.env.DEMO_CUSTOMER_PASSWORD || '';
  const targetBranchId = parseStrArg('branch-id');

  if (!customerPassword) {
    throw new Error('Set DEMO_CUSTOMER_PASSWORD (or pass --customer-password=...) from docs/demo-accounts.local.md.');
  }

  const client = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
  const { data: authData, error: authErr } = await client.auth.signInWithPassword({
    email: customerEmail,
    password: customerPassword,
  });
  if (authErr || !authData.session) {
    throw new Error(`Customer sign-in failed: ${authErr?.message || 'no session'}`);
  }
  const accessToken = authData.session.access_token;

  // Pick one open active branch + one available dish
  let branchQuery = client
    .from('restaurant_branches')
    .select('id, restaurant_id, name')
    .eq('is_active', true)
    .limit(1);
  if (targetBranchId) branchQuery = branchQuery.eq('id', targetBranchId);
  const { data: branches, error: bErr } = await branchQuery;
  if (bErr || !branches || branches.length === 0) {
    throw new Error(`Could not resolve active staging branch: ${bErr?.message || 'none found'}`);
  }
  const branch = branches[0];

  const { data: items, error: mErr } = await client
    .from('menu_items')
    .select('id, name_en, price_tzs')
    .eq('restaurant_id', branch.restaurant_id)
    .eq('is_available', true)
    .gt('price_tzs', 0)
    .limit(1);
  if (mErr || !items || items.length === 0) {
    throw new Error(`No available menu item found for restaurant ${branch.restaurant_id}`);
  }
  const dish = items[0];

  console.log(
    `[LunchRush] Starting ${count} paid staging orders over ${durationSec}s for branch "${branch.name}" (${branch.id}), dish "${dish.name_en}"`
  );

  let succeeded = 0;
  let failed = 0;
  const latencies: number[] = [];

  for (let i = 1; i <= count; i++) {
    const t0 = Date.now();
    const idempotencyKey = `rush_${Date.now()}_${i}_${crypto.randomBytes(4).toString('hex')}`;
    try {
      const { data: created, error: cErr } = await client.rpc('create_order_secure', {
        p_branch_id: branch.id,
        p_items: [{ menu_item_id: dish.id, quantity: 1 }],
        p_fulfillment_type: 'Takeaway',
        p_special_instructions: `Lunch rush order #${i}`,
        p_idempotency_key: idempotencyKey,
      });
      if (cErr || !created?.order_id) {
        throw new Error(cErr?.message || 'create_order_secure returned no order_id');
      }
      const orderId = String(created.order_id);

      const createPayRes = await fetch(`${supabaseUrl}/functions/v1/create-payment`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
          apikey: anonKey,
        },
        body: JSON.stringify({
          orderId,
          methodCode: 'MPESA',
          paymentType: 'ORDER_FULL',
          payerPhone: '+255712345678',
          idempotencyKey: `pay_${idempotencyKey}`,
        }),
      });
      const createPayJson: any = await createPayRes.json().catch(() => ({}));
      const paymentId = String(createPayJson?.paymentId || createPayJson?.payment?.id || '');
      if (!createPayRes.ok || !paymentId) {
        throw new Error(`create-payment HTTP ${createPayRes.status}: ${JSON.stringify(createPayJson).slice(0, 160)}`);
      }

      const payRes = await fetch(`${supabaseUrl}/functions/v1/staging-test-payment`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
          apikey: anonKey,
        },
        body: JSON.stringify({ paymentId, orderId }),
      });
      if (!payRes.ok) {
        const body = await payRes.text();
        throw new Error(`staging-test-payment HTTP ${payRes.status}: ${body.slice(0, 140)}`);
      }

      const elapsed = Date.now() - t0;
      latencies.push(elapsed);
      succeeded++;
      console.log(`  [${i}/${count}] PAID order=${orderId} (${elapsed} ms)`);
    } catch (err: any) {
      failed++;
      console.error(`  [${i}/${count}] FAILED: ${err?.message || err}`);
    }

    if (i < count && intervalMs > 0) {
      const remaining = Math.max(0, intervalMs - (Date.now() - t0));
      if (remaining > 0) await sleep(remaining);
    }
  }

  latencies.sort((a, b) => a - b);
  const p50 = latencies[Math.floor(latencies.length * 0.5)] ?? 0;
  const p95 = latencies[Math.floor(latencies.length * 0.95)] ?? 0;
  console.log(`\n[LunchRush] DONE: ${succeeded}/${count} paid, ${failed} failed | p50=${p50}ms, p95=${p95}ms`);
  if (failed > 0) process.exit(1);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[LunchRush] Fatal:', err?.message || err);
    process.exit(1);
  });
}
