import { withObserve } from '../_shared/observe.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';

const jsonHeaders = { 'Content-Type': 'application/json' };

Deno.serve(withObserve('sync-sentry-slos', async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204 });

  const workerSecret = Deno.env.get('NOTIFICATION_WORKER_SECRET') || '';
  const reqSecret = req.headers.get('x-worker-secret') || '';
  const authHeader = req.headers.get('Authorization') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (
    (!workerSecret || reqSecret !== workerSecret) &&
    (!serviceKey || authHeader !== `Bearer ${serviceKey}`)
  ) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: jsonHeaders });
  }

  const token = Deno.env.get('SENTRY_AUTH_TOKEN') || '';
  const org = Deno.env.get('SENTRY_ORG') || '';
  const project = Deno.env.get('SENTRY_PROJECT') || '';
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';

  if (!token || !org || !project || !supabaseUrl || !serviceKey) {
    return new Response(
      JSON.stringify({ ok: true, skipped: true, reason: 'SENTRY_AUTH_TOKEN_NOT_SET' }),
      { status: 200, headers: jsonHeaders }
    );
  }

  const adminClient = createClient(supabaseUrl, serviceKey);
  const windows = ['1h', '24h', '7d', '30d'] as const;
  let inserted = 0;

  for (const w of windows) {
    const res = await fetch(
      `https://sentry.io/api/0/organizations/${encodeURIComponent(org)}/sessions/?project=${encodeURIComponent(project)}&field=sum(session)&field=crash_free_rate(session)&statsPeriod=${w}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) continue;
    const data = await res.json();
    const groups = Array.isArray(data?.groups) ? data.groups : [];
    const totals = groups[0]?.totals ?? {};
    const totalSessions = Number(totals['sum(session)'] ?? 0);
    const rate = totals['crash_free_rate(session)'];
    if (typeof rate === 'number' && totalSessions > 0) {
      const pct = Math.round(rate * 10000) / 100;
      const badCount = Math.round(totalSessions * (1 - rate));
      await adminClient.from('slo_external_metrics').insert({
        metric_key: 'crash_free_sessions',
        window_label: w,
        value: pct,
        sample_count: totalSessions,
        bad_count: badCount,
        source: 'sentry',
      });
      inserted++;
    }
  }

  return new Response(JSON.stringify({ ok: true, inserted }), { status: 200, headers: jsonHeaders });
}));
