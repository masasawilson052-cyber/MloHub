import type { SubsystemStatus } from './index.ts';

export interface NotificationHealthMetrics {
  pendingCount: number;
  oldestPendingAgeSeconds: number;
  eventsPerMinute: number;
  deadLetters24h: number;
  deadLetters1h: number;
  pushAccepted24h: number;
  pushDelivered24h: number;
  smsSentToday: number;
  smsCostTodayTzs: number;
  workerHeartbeat: {
    workerName: string;
    lastHeartbeat: string;
    status: string;
    errorCountLastHour: number;
  } | null;
}

export async function buildNotificationHealthCheck(
  adminClient: any,
  now: Date,
): Promise<{
  check: {
    name: string;
    category: string;
    status: SubsystemStatus;
    message: string;
    checkedAt: string;
    details: NotificationHealthMetrics;
  };
  metrics: NotificationHealthMetrics | null;
}> {
  const checkedAt = now.toISOString();
  const eatDayStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), -3, 0, 0),
  );
  if (now.getUTCHours() >= 21) {
    eatDayStart.setUTCDate(eatDayStart.getUTCDate() + 1);
  }

  try {
    const fiveMinAgo = new Date(now.getTime() - 5 * 60 * 1000).toISOString();
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
    const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();

    const [
      pendingRes,
      oldestRes,
      recent5mRes,
      dead24hRes,
      dead1hRes,
      pushAcceptedRes,
      pushDeliveredRes,
      smsTodayRes,
      hbRes,
    ] = await Promise.all([
      adminClient
        .from('notification_event_outbox')
        .select('id', { count: 'exact', head: true })
        .in('processing_status', ['PENDING', 'FAILED']),
      adminClient
        .from('notification_event_outbox')
        .select('created_at')
        .in('processing_status', ['PENDING', 'FAILED'])
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle(),
      adminClient
        .from('notification_event_outbox')
        .select('id', { count: 'exact', head: true })
        .gte('created_at', fiveMinAgo),
      adminClient
        .from('notification_event_outbox')
        .select('id', { count: 'exact', head: true })
        .eq('processing_status', 'DEAD_LETTER')
        .gte('created_at', dayAgo),
      adminClient
        .from('notification_event_outbox')
        .select('id', { count: 'exact', head: true })
        .eq('processing_status', 'DEAD_LETTER')
        .gte('created_at', oneHourAgo),
      adminClient
        .from('notification_deliveries')
        .select('id', { count: 'exact', head: true })
        .eq('channel', 'PUSH')
        .in('status', ['PROVIDER_ACCEPTED', 'SENT', 'PROVIDER_DELIVERED'])
        .gte('created_at', dayAgo),
      adminClient
        .from('notification_deliveries')
        .select('id', { count: 'exact', head: true })
        .eq('channel', 'PUSH')
        .eq('status', 'PROVIDER_DELIVERED')
        .gte('created_at', dayAgo),
      adminClient
        .from('sms_logs')
        .select('cost_tzs')
        .in('status', ['SENT', 'DELIVERED'])
        .gte('created_at', eatDayStart.toISOString()),
      adminClient
        .from('system_worker_heartbeats')
        .select('worker_name, last_heartbeat, status, error_count_last_hour')
        .eq('worker_name', 'process-notification-outbox')
        .maybeSingle(),
    ]);

    const oldestMs = oldestRes.data?.created_at ? new Date(oldestRes.data.created_at).getTime() : NaN;
    const oldestPendingAgeSeconds = Number.isFinite(oldestMs)
      ? Math.max(0, Math.floor((now.getTime() - oldestMs) / 1000))
      : 0;
    const smsRows = (smsTodayRes.data || []) as Array<{ cost_tzs: number | null }>;
    const smsCostTodayTzs = smsRows.reduce((sum, r) => sum + Number(r.cost_tzs || 0), 0);
    const hb = hbRes.data;

    const metrics: NotificationHealthMetrics = {
      pendingCount: pendingRes.count || 0,
      oldestPendingAgeSeconds,
      eventsPerMinute: Math.round(((recent5mRes.count || 0) / 5) * 100) / 100,
      deadLetters24h: dead24hRes.count || 0,
      deadLetters1h: dead1hRes.count || 0,
      pushAccepted24h: pushAcceptedRes.count || 0,
      pushDelivered24h: pushDeliveredRes.count || 0,
      smsSentToday: smsRows.length,
      smsCostTodayTzs: Math.round(smsCostTodayTzs * 100) / 100,
      workerHeartbeat: hb
        ? {
            workerName: hb.worker_name,
            lastHeartbeat: hb.last_heartbeat,
            status: hb.status,
            errorCountLastHour: hb.error_count_last_hour || 0,
          }
        : null,
    };

    const isDegraded = oldestPendingAgeSeconds > 120 || metrics.deadLetters1h > 20;
    return {
      check: {
        name: 'Notification Delivery Pipeline',
        category: 'Notifications & SMS',
        status: isDegraded ? 'DEGRADED' : 'HEALTHY',
        message: `Oldest pending: ${oldestPendingAgeSeconds}s · ${metrics.eventsPerMinute}/min · Dead (24h): ${metrics.deadLetters24h} · Push ${metrics.pushDelivered24h}/${metrics.pushAccepted24h} · SMS today: ${metrics.smsSentToday} (TZS ${metrics.smsCostTodayTzs})`,
        checkedAt,
        details: metrics,
      },
      metrics,
    };
  } catch (err: any) {
    return {
      check: {
        name: 'Notification Delivery Pipeline',
        category: 'Notifications & SMS',
        status: 'UNVERIFIED',
        message: `Could not query notification metrics: ${err?.message || 'unknown error'}`,
        checkedAt,
        details: {
          pendingCount: 0,
          oldestPendingAgeSeconds: 0,
          eventsPerMinute: 0,
          deadLetters24h: 0,
          deadLetters1h: 0,
          pushAccepted24h: 0,
          pushDelivered24h: 0,
          smsSentToday: 0,
          smsCostTodayTzs: 0,
          workerHeartbeat: null,
        },
      },
      metrics: null,
    };
  }
}
