/**
 * P6-5 Staging Lunch-Peak Notification Load Test
 * Spreads 500 test orders (~3,500 outbox lifecycle events) evenly over 10 minutes
 * against STAGING only (refuses production), then reports p50/p95 latency,
 * dead letters, non-allowlisted SMS count, and cleans up all test rows.
 *
 * Usage: npx tsx scripts/p65-lunch-load.ts --confirm-staging [--orders=500] [--minutes=10]
 */
import fs from 'node:fs';
import path from 'node:path';

const PRODUCTION_REF = 'rrebkpeumvqffuwtqvje';
const STAGING_REF = 'kjyclojgzeepxksjyzuq';

const args = process.argv.slice(2);
if (!args.includes('--confirm-staging')) {
  console.error('Refusing to run without --confirm-staging');
  process.exit(1);
}

const totalOrders = Number(args.find((a) => a.startsWith('--orders='))?.split('=')[1] || 500);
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
    }),
);

const supabaseUrl = env.EXPO_PUBLIC_SUPABASE_URL || '';
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || '';
if (!supabaseUrl.includes(STAGING_REF) || supabaseUrl.includes(PRODUCTION_REF)) {
  console.error(`Refusing to run against non-staging URL: ${supabaseUrl}`);
  process.exit(1);
}

const headers = {
  apikey: serviceKey,
  Authorization: `Bearer ${serviceKey}`,
  'Content-Type': 'application/json',
};

async function rest<T = any>(p: string, opts: RequestInit = {}): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      const res = await fetch(`${supabaseUrl}${p}`, {
        ...opts,
        headers: { ...headers, ...(opts.headers || {}) },
        signal: AbortSignal.timeout(25_000),
      });
      const txt = await res.text();
      if (!res.ok) throw new Error(`${res.status} ${p}: ${txt}`);
      return txt ? JSON.parse(txt) : (null as T);
    } catch (err) {
      lastErr = err;
      if (attempt < 11) {
        const delayMs = Math.min(10_000, 500 * Math.pow(2, attempt));
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  throw lastErr;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const LIFECYCLE_EVENTS = [
  'ORDER_CREATED',
  'PAYMENT_CONFIRMED',
  'RESTAURANT_NEW_PAID_ORDER',
  'ORDER_ACCEPTED',
  'ORDER_PREPARING',
  'ORDER_READY',
  'ORDER_COMPLETED',
] as const;

async function main() {
  const startedAt = new Date();
  const runTag = `p65_load_${Date.now()}`;
  console.log(`Starting P6-5 staging load test (${totalOrders} orders over ${durationMinutes}m, tag=${runTag})...`);

  const [{ id: testUserId }] = await rest<any[]>('/rest/v1/profiles?select=id&limit=1');
  const intervalMs = Math.max(20, Math.floor((durationMinutes * 60 * 1000) / totalOrders));
  const createdIds: string[] = [];

  try {
    for (let i = 0; i < totalOrders; i++) {
      const targetMs = startedAt.getTime() + i * intervalMs;
      const waitMs = targetMs - Date.now();
      if (waitMs > 0) await sleep(waitMs);
      const orderId = `ord_${runTag}_${i}`;
      const batch = LIFECYCLE_EVENTS.map((ev) => ({
        id: `nevt_${runTag}_${i}_${ev}`,
        event_type: ev,
        aggregate_type: 'ORDER',
        aggregate_id: orderId,
        payload: {
          user_id: testUserId,
          order_number: `LOAD-${i}`,
          restaurant_name: 'P65 Load Kitchen',
        },
        idempotency_key: `${runTag}:${i}:${ev}`,
        priority: ev === 'RESTAURANT_NEW_PAID_ORDER' ? 'CRITICAL' : 'HIGH',
        communication_class: 'TRANSACTIONAL',
      }));
      await rest('/rest/v1/notification_event_outbox?on_conflict=id', {
        method: 'POST',
        headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: JSON.stringify(batch),
      });
      for (const row of batch) createdIds.push(row.id);
      if ((i + 1) % 50 === 0) console.log(`  Enqueued ${i + 1}/${totalOrders} orders (${createdIds.length} events)...`);
    }

    // Allow up to 45s for final events to drain
    for (let wait = 0; wait < 9; wait++) {
      const pending = await rest<any[]>(
        `/rest/v1/notification_event_outbox?id=like.nevt_${runTag}_*&processing_status=in.(PENDING,PROCESSING,FAILED)&select=id`,
      );
      if (pending.length === 0) break;
      await sleep(5000);
    }

    const rows = await rest<Array<{ id: string; processing_status: string; created_at: string; processed_at: string | null }>>(
      `/rest/v1/notification_event_outbox?id=like.nevt_${runTag}_*&select=id,processing_status,created_at,processed_at`,
    );
    const latencies = rows
      .filter((r) => r.processing_status === 'PROCESSED' && r.processed_at)
      .map((r) => Math.max(0, new Date(r.processed_at!).getTime() - new Date(r.created_at).getTime()))
      .sort((a, b) => a - b);

    const p50 = latencies[Math.floor(latencies.length * 0.5)] ?? -1;
    const p95 = latencies[Math.floor(latencies.length * 0.95)] ?? -1;
    const deadLetters = rows.filter((r) => r.processing_status === 'DEAD_LETTER').length;

    const smsRows = await rest<Array<{ id: string; recipient: string }>>(
      `/rest/v1/sms_logs?created_at=gte.${encodeURIComponent(startedAt.toISOString())}&select=id,recipient`,
    );

    console.log(JSON.stringify({ totalEvents: rows.length, processed: latencies.length, p50Ms: p50, p95Ms: p95, deadLetters, smsSentDuringRun: smsRows.length }, null, 2));
  } finally {
    // Batched cleanup
    for (let i = 0; i < createdIds.length; i += 200) {
      const chunk = createdIds.slice(i, i + 200).join(',');
      await rest(`/rest/v1/notification_event_outbox?id=in.(${chunk})`, { method: 'DELETE' }).catch(() => {});
    }
    const remaining = await rest<any[]>(
      `/rest/v1/notification_event_outbox?id=like.nevt_p65_load_%&select=id&limit=10`,
    ).catch(() => []);
    if (remaining.length > 0) {
      await rest(`/rest/v1/notification_event_outbox?id=like.nevt_p65_load_%`, { method: 'DELETE' }).catch(() => {});
    }
    const finalCount = await rest<any[]>(
      `/rest/v1/notification_event_outbox?id=like.nevt_p65_load_%&select=id`,
    ).catch(() => []);
    console.log(`Cleanup complete. Remaining p65_load rows: ${finalCount.length}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
