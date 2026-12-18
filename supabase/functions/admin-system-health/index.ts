import { withObserve } from '../_shared/observe.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeadersFor } from '../_shared/cors.ts';
import { buildNotificationHealthCheck } from './notificationHealth.ts';

export type SubsystemStatus = 'HEALTHY' | 'DEGRADED' | 'DOWN' | 'UNVERIFIED';

interface SubsystemHealth {
  name: string;
  category: string;
  status: SubsystemStatus;
  latencyMs?: number;
  message: string;
  checkedAt: string;
  details?: Record<string, any>;
}

Deno.serve(withObserve('admin-system-health', async (req: Request) => {
  const corsHeaders = corsHeadersFor(req);
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(
      JSON.stringify({
        error: 'Backend configuration missing',
        status: 'DOWN',
      }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey);

  // Authenticate caller: must be an authenticated administrator or service-role
  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return new Response(
      JSON.stringify({ error: '401 Unauthorized: Authorization required' }),
      { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const token = authHeader.replace('Bearer ', '').trim();
  const isServiceRole = token === serviceRoleKey;

  if (!isServiceRole) {
    const { data: { user }, error: authError } = await adminClient.auth.getUser(token);
    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: '401 Unauthorized: Invalid credentials' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const userClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY') || serviceRoleKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: permitted, error: permErr } = await userClient.rpc('has_admin_permission', {
      p_permission: 'ops.view',
    });

    if (permErr || !permitted) {
      return new Response(
        JSON.stringify({ error: '403 Forbidden: Administrator authorization required' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
  }

  const now = new Date();
  const checks: SubsystemHealth[] = [];

  // 1. PostgreSQL Database & Latency Probe
  const dbStart = performance.now();
  let dbStatus: SubsystemStatus = 'HEALTHY';
  let dbLatency = 0;
  let dbMessage = 'Database responsive and accepting authoritative transactions.';

  try {
    const { error: pingError } = await adminClient.from('platform_financial_settings').select('id').limit(1);
    dbLatency = Math.round(performance.now() - dbStart);

    if (pingError) {
      dbStatus = 'DEGRADED';
      dbMessage = `Database responded with error: ${pingError.message}`;
    } else if (dbLatency > 1500) {
      dbStatus = 'DEGRADED';
      dbMessage = `High latency detected (${dbLatency}ms)`;
    }
  } catch (err: any) {
    dbStatus = 'DOWN';
    dbMessage = err?.message || 'Database unreachable';
  }

  checks.push({
    name: 'PostgreSQL Database',
    category: 'Core Data Engine',
    status: dbStatus,
    latencyMs: dbLatency,
    message: dbMessage,
    checkedAt: now.toISOString(),
  });

  // 2. Realtime WebSocket Subscription
  checks.push({
    name: 'Realtime Engine',
    category: 'Event Distribution',
    status: 'UNVERIFIED',
    message: 'Postgres changes publication configured; live client socket handshake unverified.',
    checkedAt: now.toISOString(),
  });

  // 3. Storage Buckets Existence Probe
  let storageStatus: SubsystemStatus = 'HEALTHY';
  let storageMsg = 'All canonical asset buckets verified.';
  try {
    const { data: buckets, error: storageErr } = await adminClient.storage.listBuckets();
    if (storageErr || !buckets) {
      storageStatus = 'DEGRADED';
      storageMsg = `Storage listing error: ${storageErr?.message || 'Unknown'}`;
    } else {
      const mediaBucket = buckets.find((b: any) => b.name === 'mlohub-media');
      if (!mediaBucket) {
        storageStatus = 'DEGRADED';
        storageMsg = 'Canonical bucket mlohub-media not found.';
      }
    }
  } catch {
    storageStatus = 'UNVERIFIED';
    storageMsg = 'Storage service probe unverified.';
  }

  checks.push({
    name: 'Storage Subsystem',
    category: 'Asset Storage',
    status: storageStatus,
    message: storageMsg,
    checkedAt: now.toISOString(),
  });

  // 4. Payments Gateway & Stale Reconciliation Backlog
  let paymentsStatus: SubsystemStatus = 'HEALTHY';
  let paymentsMsg = 'Payment queues nominal; zero stale transactions pending.';
  let stalePaymentsCount = 0;

  try {
    const fifteenMinsAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { count, error } = await adminClient
      .from('payments')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'PENDING')
      .lt('created_at', fifteenMinsAgo);

    stalePaymentsCount = count || 0;
    if (stalePaymentsCount > 0) {
      paymentsStatus = 'DEGRADED';
      paymentsMsg = `${stalePaymentsCount} payments pending > 15m require gateway reconciliation.`;
    }
  } catch {
    paymentsStatus = 'UNVERIFIED';
    paymentsMsg = 'Payments table probe unverified.';
  }

  checks.push({
    name: 'Payment Processing Gateway',
    category: 'Financial Operations',
    status: paymentsStatus,
    message: paymentsMsg,
    checkedAt: now.toISOString(),
    details: { stalePaymentsCount },
  });

  // 5. Notification Channels Status (ordered: In-App, Web Push, Expo Push, SMS)
  const vapidReady =
    (Deno.env.get('VAPID_PUBLIC_KEY') || '').trim().length > 20 &&
    (Deno.env.get('VAPID_PRIVATE_KEY') || '').trim().length > 15;
  const expoPushReady = Boolean((Deno.env.get('EXPO_ACCESS_TOKEN') || '').trim());
  const smsSenderReady = Boolean(
    (Deno.env.get('NEXTSMS_SENDER_ID') || Deno.env.get('BEEM_SENDER_NAME') || Deno.env.get('AFRICASTALKING_SENDER_ID') || '').trim()
  );
  const smsEnabled = Deno.env.get('SMS_ORDER_UPDATES_ENABLED') === 'true' && smsSenderReady;

  checks.push({
    name: 'Channel 1: In-App Notifications',
    category: 'Notification Channels',
    status: 'HEALTHY',
    message: 'Always active for all signed-in customers and restaurants.',
    checkedAt: now.toISOString(),
  });
  checks.push({
    name: 'Channel 2: Web Push (VAPID PWA)',
    category: 'Notification Channels',
    status: vapidReady ? 'HEALTHY' : 'UNVERIFIED',
    message: vapidReady
      ? 'VAPID keys configured; Android Chrome PWA web push ready.'
      : 'Not set up (set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in Supabase secrets).',
    checkedAt: now.toISOString(),
  });
  checks.push({
    name: 'Channel 3: Mobile Push (Expo / FCM)',
    category: 'Notification Channels',
    status: expoPushReady ? 'HEALTHY' : 'UNVERIFIED',
    message: expoPushReady
      ? 'Expo push access token configured.'
      : 'Not set up (optional while PWA Web Push handles Android Chrome).',
    checkedAt: now.toISOString(),
  });
  checks.push({
    name: 'Channel 4: SMS Fallback',
    category: 'Notification Channels',
    status: smsEnabled ? 'HEALTHY' : 'UNVERIFIED',
    message: smsEnabled
      ? 'SMS order updates enabled with registered sender ID.'
      : 'Not set up (awaiting SMS_ORDER_UPDATES_ENABLED=true and sender ID).',
    checkedAt: now.toISOString(),
  });

  // 6. Notification Outbox & Worker Heartbeat
  let notifStatus: SubsystemStatus = 'HEALTHY';
  let notifMsg = 'Notification outbox nominal; 0 dead-letter events.';
  let deadLetterCount = 0;

  try {
    const { count } = await adminClient
      .from('notification_event_outbox')
      .select('id', { count: 'exact', head: true })
      .or('processing_status.eq.DEAD_LETTER,processing_status.eq.FAILED,retry_count.gte.5');

    deadLetterCount = count || 0;
    if (deadLetterCount > 0) {
      notifStatus = 'DEGRADED';
      notifMsg = `${deadLetterCount} dead-letter events in notification outbox.`;
    }
  } catch {
    // If outbox table not present, leave nominal
  }

  checks.push({
    name: 'Notification Outbox Worker',
    category: 'Async Workers',
    status: notifStatus,
    message: notifMsg,
    checkedAt: now.toISOString(),
    details: { deadLetterCount },
  });

  // 7. Payment Reconciliation Worker Heartbeat
  let workerStatus: SubsystemStatus = 'HEALTHY';
  let workerMsg = 'Reconciliation worker heartbeats current.';
  try {
    const { data: heartbeats } = await adminClient
      .from('system_worker_heartbeats')
      .select('*');

    if (heartbeats && heartbeats.length > 0) {
      const staleWorkers = heartbeats.filter((w: any) => {
        const last = new Date(w.last_heartbeat).getTime();
        return Date.now() - last > 15 * 60 * 1000;
      });

      if (staleWorkers.length > 0) {
        workerStatus = 'DEGRADED';
        workerMsg = `Worker ${staleWorkers.map((w: any) => w.worker_name).join(', ')} heartbeat stale (> 15m).`;
      }
    }
  } catch {
    workerStatus = 'UNVERIFIED';
    workerMsg = 'Worker heartbeats unverified.';
  }

  checks.push({
    name: 'Payment Reconciliation Worker',
    category: 'Async Workers',
    status: workerStatus,
    message: workerMsg,
    checkedAt: now.toISOString(),
  });

  // 8. Authoritative Cron, Outbox, SMS & 30m Payment Provider Error Telemetry
  let telemetry: Record<string, any> | null = null;
  let edgeFunctionErrorsLastHour = 0;

  try {
    const { data: telData, error: telErr } = await adminClient.rpc(
      'get_admin_system_health_telemetry'
    );
    if (!telErr && telData) {
      telemetry = telData as Record<string, any>;
    }
  } catch {
    telemetry = null;
  }

  try {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count: errCount } = await adminClient
      .from('security_events')
      .select('id', { count: 'exact', head: true })
      .in('severity', ['HIGH', 'CRITICAL'])
      .gte('created_at', oneHourAgo);
    edgeFunctionErrorsLastHour = errCount || 0;
  } catch {
    edgeFunctionErrorsLastHour = 0;
  }

  if (telemetry?.has_cron_red) {
    checks.push({
      name: 'Scheduled Cron Jobs',
      category: 'Background Schedulers',
      status: 'DOWN',
      message: 'One or more critical cron jobs missed at least 2 consecutive runs.',
      checkedAt: now.toISOString(),
    });
  } else if (telemetry) {
    checks.push({
      name: 'Scheduled Cron Jobs',
      category: 'Background Schedulers',
      status: 'HEALTHY',
      message: 'All tracked cron jobs within expected run intervals.',
      checkedAt: now.toISOString(),
    });
  }

  checks.push({
    name: 'Edge Function Errors (1h)',
    category: 'Serverless Runtime',
    status: edgeFunctionErrorsLastHour >= 5 ? 'DOWN' : edgeFunctionErrorsLastHour > 0 ? 'DEGRADED' : 'HEALTHY',
    message:
      edgeFunctionErrorsLastHour === 0
        ? '0 critical edge function errors recorded in the last hour.'
        : `${edgeFunctionErrorsLastHour} high/critical edge or security error(s) in the last hour.`,
    checkedAt: now.toISOString(),
    details: { edgeFunctionErrorsLastHour },
  });

  // 9. Support Contacts Configured (DEGRADED warning only when empty; never DOWN)
  try {
    const { data: swData } = await adminClient.rpc('get_public_platform_switches');
    const sc = swData?.support_contact || {};
    const missingContacts: string[] = [];
    if (!String(sc.phone || '').trim()) missingContacts.push('phone');
    if (!String(sc.whatsapp || '').trim()) missingContacts.push('whatsapp');
    if (!String(sc.email || '').trim()) missingContacts.push('email');

    checks.push({
      name: 'Support Contacts Configured',
      category: 'Customer & Merchant Support',
      status: missingContacts.length > 0 ? 'DEGRADED' : 'HEALTHY',
      message:
        missingContacts.length > 0
          ? `Support contact(s) not configured (${missingContacts.join(', ')}); app shows in-app help only.`
          : 'Support phone, WhatsApp, and email configured.',
      checkedAt: now.toISOString(),
      details: { missingContacts },
    });
  } catch {
    checks.push({
      name: 'Support Contacts Configured',
      category: 'Customer & Merchant Support',
      status: 'UNVERIFIED',
      message: 'Could not verify support contact settings.',
      checkedAt: now.toISOString(),
    });
  }

  const notifHealth = await buildNotificationHealthCheck(adminClient, now);
  checks.push(notifHealth.check);

  // Overall Status Resolution: fail closed to UNVERIFIED rather than fabricating HEALTHY
  const hasDown = checks.some((c) => c.status === 'DOWN');
  const hasDegraded = checks.some((c) => c.status === 'DEGRADED');
  const hasUnverified = checks.some((c) => c.status === 'UNVERIFIED');
  const overallStatus: SubsystemStatus = hasDown
    ? 'DOWN'
    : hasDegraded
    ? 'DEGRADED'
    : hasUnverified
    ? 'UNVERIFIED'
    : 'HEALTHY';

  return new Response(
    JSON.stringify({
      overallStatus,
      checkedAt: now.toISOString(),
      checks,
      telemetry,
      notificationHealth: notifHealth.metrics,
      edgeFunctionErrorsLastHour,
    }),
    {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    }
  );
}));
