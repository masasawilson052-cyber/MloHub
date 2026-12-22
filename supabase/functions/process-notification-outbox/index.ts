import { withObserve } from '../_shared/observe.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { normalizePhone } from '../_shared/sms.ts';
import { isWebPushConfigured } from '../_shared/webPush.ts';
import { claimOutboxBatch } from './claim.ts';
import { renderBilingualTemplates, selectTemplateEventKey, TemplateRow } from './render.ts';
import { buildTargetUrl, getRouteFromSql, NotificationRoute } from './route.ts';
import { dispatchExpoPushForRecipient } from './channels/push.ts';
import { buildExpoDeliveryIdempotencyKey, chunkExpoMessages } from './channels/pushLogic.ts';
import { drainDueQueuedPushDeliveries } from './channels/queuedPush.ts';
import { dispatchWebPushForRecipient } from './channels/webpush.ts';
import { dispatchIgnoredOrderSmsFallback, dispatchSmsForRecipient } from './channels/sms.ts';
import { shouldSendCustomerPush, shouldSendOrderSms, SMS_ALLOWED_ORDER_EVENTS } from './ui15Logic.ts';

const SMS_ORDER_EVENTS = new Set([
  ...SMS_ALLOWED_ORDER_EVENTS,
  'KITCHEN_OFFLINE',
  'ORDER_ACCEPT_ESCALATION',
]);

const jsonHeaders = { 'Content-Type': 'application/json' };
const response = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: jsonHeaders });

Deno.serve(withObserve('process-notification-outbox', async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (req.method !== 'POST') return response(405, { success: false, error: 'METHOD_NOT_ALLOWED' });

  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const workerSecret = Deno.env.get('NOTIFICATION_WORKER_SECRET');
  if (!serviceRoleKey || !supabaseUrl || !workerSecret || req.headers.get('x-worker-secret') !== workerSecret) {
    return response(401, { success: false, error: 'WORKER_UNAUTHORIZED' });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey);
  const workerId = `notification-worker-${crypto.randomUUID()}`;
  const body = await req.json().catch(() => ({}));
  const requestedBatch = Number(body.batchSize) || 200;
  const runStartedAt = Date.now();

  let totalClaimed = 0;
  let processed = 0;
  let failed = 0;
  const routeCache = new Map<string, NotificationRoute>();
  const appHost = Deno.env.get('APP_HOST') || 'mlohub.expo.app';
  const expoAccessToken = Deno.env.get('EXPO_ACCESS_TOKEN') || null;
  const webPushEnabled = isWebPushConfigured();
  const smsSenderConfigured = Boolean(
    (Deno.env.get('NEXTSMS_SENDER_ID') || Deno.env.get('BEEM_SENDER_NAME') || Deno.env.get('AFRICASTALKING_SENDER_ID') || '').trim(),
  );
  const smsUpdatesEnabled = Deno.env.get('SMS_ORDER_UPDATES_ENABLED') === 'true' && smsSenderConfigured;
  const allowlist = (Deno.env.get('SMS_TEST_ALLOWLIST') || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => normalizePhone(p).carrierDigits)
    .filter((p): p is string => Boolean(p));

  const queuedPushSent = await drainDueQueuedPushDeliveries(admin, expoAccessToken).catch(() => 0);

  while (Date.now() - runStartedAt < 8000) {
    const { events, error: claimError } = await claimOutboxBatch(admin, workerId, requestedBatch);
    if (claimError) {
      if (totalClaimed === 0) return response(503, { success: false, error: 'OUTBOX_CLAIM_FAILED' });
      break;
    }
    if (events.length === 0) break;
    totalClaimed += events.length;

    const uniqueEventTypes = Array.from(new Set(events.map((e) => String(e.event_type))));
    await Promise.all(uniqueEventTypes.map((et) => getRouteFromSql(admin, routeCache, et)));

    const uniqueTplKeys = Array.from(
      new Set(events.map((e) => selectTemplateEventKey(String(e.event_type), e.payload || {}))),
    );
    const { data: allTplRows } = await admin
      .from('notification_templates')
      .select('event_type, channel, locale, title_template, body_template, version')
      .in('event_type', uniqueTplKeys)
      .in('channel', ['IN_APP', 'PUSH'])
      .eq('is_active', true);

    const templatesByKey = new Map<string, TemplateRow[]>();
    for (const row of (allTplRows || []) as TemplateRow[]) {
      const list = templatesByKey.get(row.event_type) || [];
      list.push(row);
      templatesByKey.set(row.event_type, list);
    }

    const recipientsByEventId = new Map<string, any[]>();
    const allRecipientIds = new Set<string>();
    for (const evChunk of chunkExpoMessages(events, 10)) {
      await Promise.all(
        evChunk.map(async (event) => {
          try {
            const { data: recs, error: recErr } = await admin.rpc('resolve_event_recipients', {
              p_event_type: event.event_type,
              p_aggregate_type: event.aggregate_type,
              p_aggregate_id: event.aggregate_id,
              p_payload: event.payload || {},
            });
            if (!recErr && Array.isArray(recs)) {
              recipientsByEventId.set(String(event.id), recs);
              for (const r of recs) {
                if (r?.recipient_user_id) allRecipientIds.add(String(r.recipient_user_id));
              }
            }
          } catch {
            // handled per-event
          }
        }),
      );
    }

    const userIds = Array.from(allRecipientIds);
    const profilesById = new Map<string, any>();
    const tokensByUserId = new Map<string, any[]>();
    const deliveryDecisions = new Map<string, { deliver: boolean; reason: string; deliver_after: string | null }>();

    const deliveryChecks: Array<{ user_id: string; channel: string; event_type: string; communication_class: string }> = [];
    for (const event of events) {
      const recs = recipientsByEventId.get(String(event.id)) || [];
      const checkPush = ['CRITICAL', 'HIGH', 'NORMAL'].includes(String(event.priority));
      const checkSms = smsUpdatesEnabled && SMS_ORDER_EVENTS.has(String(event.event_type));
      for (const r of recs) {
        const uid = String(r.recipient_user_id);
        if (checkPush) {
          deliveryChecks.push({
            user_id: uid,
            channel: 'PUSH',
            event_type: String(event.event_type),
            communication_class: String(event.communication_class || 'TRANSACTIONAL'),
          });
        }
        if (checkSms) {
          deliveryChecks.push({
            user_id: uid,
            channel: 'SMS',
            event_type: String(event.event_type),
            communication_class: String(event.communication_class || 'TRANSACTIONAL'),
          });
        }
      }
    }

    if (userIds.length > 0) {
      const [{ data: profRows }, { data: tokRows }, evalRes] = await Promise.all([
        admin.from('profiles').select('id, phone, is_phone_verified, language').in('id', userIds),
        admin.from('push_tokens').select('id, user_id, expo_token, platform, app_variant').in('user_id', userIds).is('revoked_at', null),
        deliveryChecks.length > 0
          ? admin.rpc('_evaluate_outbox_deliveries', { p_checks: deliveryChecks })
          : Promise.resolve({ data: [] }),
      ]);
      for (const p of profRows || []) profilesById.set(String(p.id), p);
      for (const t of tokRows || []) {
        const list = tokensByUserId.get(String(t.user_id)) || [];
        list.push(t);
        tokensByUserId.set(String(t.user_id), list);
      }
      for (const d of (evalRes?.data || []) as any[]) {
        deliveryDecisions.set(`${d.user_id}:${d.channel}:${d.event_type}`, {
          deliver: Boolean(d.deliver),
          reason: String(d.reason || 'OK'),
          deliver_after: d.deliver_after || null,
        });
      }
    }

    for (const evChunk of chunkExpoMessages(events, 10)) {
      await Promise.all(
        evChunk.map(async (event) => {
          try {
            const payload = event.payload || {};
            const route = await getRouteFromSql(admin, routeCache, event.event_type);
            const targetUrl = buildTargetUrl(route.url_template, payload);
            const tplKey = selectTemplateEventKey(event.event_type, payload);
            const tplRows = templatesByKey.get(tplKey) || [];
            const inAppRendered = renderBilingualTemplates(tplRows, 'IN_APP', payload);
            const pushRendered = renderBilingualTemplates(tplRows, 'PUSH', payload);
            const isAdminEvent = String(event.event_type || '').startsWith('ADMIN_');
            const recipients = recipientsByEventId.get(String(event.id)) || [];

            for (const recipient of recipients) {
              const uid = String(recipient.recipient_user_id);
              const profile = profilesById.get(uid) || null;
              const userLocale =
                profile?.language === 'en' ? 'en' : profile?.language === 'sw' ? 'sw' : recipient.preferred_language === 'en' ? 'en' : 'sw';

              if (!isAdminEvent && event.aggregate_type !== 'SUPPORT_CASE' && inAppRendered.hasTemplate) {
                await admin.from('notifications').upsert(
                  {
                    id: `notif_${crypto.randomUUID()}`,
                    user_id: uid,
                    type: event.event_type,
                    category: route.category,
                    title_en: inAppRendered.titleEn,
                    title_sw: inAppRendered.titleSw,
                    message_en: inAppRendered.bodyEn,
                    message_sw: inAppRendered.bodySw,
                    event_id: event.id,
                    communication_class: event.communication_class,
                    priority: event.priority,
                    locale: userLocale,
                    dedupe_key: `${event.id}:${uid}:IN_APP`,
                    data: { ...payload, url: targetUrl },
                    created_at: new Date().toISOString(),
                  },
                  { onConflict: 'user_id,dedupe_key' },
                );
              }

              const allowCustomerPush = shouldSendCustomerPush(String(event.event_type || ''), payload.dining_option);
              let promoDailyCapHit = false;
              if (event.event_type === 'PROMOTIONAL_CAMPAIGN') {
                const dayAgoIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
                const { count: promoCount } = await admin
                  .from('notification_deliveries')
                  .select('*', { count: 'exact', head: true })
                  .eq('user_id', uid)
                  .eq('channel', 'PUSH')
                  .eq('status', 'PROVIDER_ACCEPTED')
                  .gte('created_at', dayAgoIso);
                promoDailyCapHit = (promoCount || 0) >= 1;
              }

              if (allowCustomerPush && !promoDailyCapHit && ['CRITICAL', 'HIGH', 'NORMAL'].includes(String(event.priority))) {
                const pushDecision = deliveryDecisions.get(`${uid}:PUSH:${event.event_type}`) || {
                  deliver: true,
                  reason: 'OK',
                  deliver_after: null,
                };
                const pushTitle = userLocale === 'en' ? pushRendered.titleEn : pushRendered.titleSw;
                const pushBody = userLocale === 'en' ? pushRendered.bodyEn : pushRendered.bodySw;
                const userTokens = tokensByUserId.get(uid) || [];

                if (!pushDecision.deliver) {
                  if (pushDecision.reason === 'QUIET_HOURS' && pushDecision.deliver_after) {
                    for (const pt of userTokens) {
                      await admin.from('notification_deliveries').upsert(
                        {
                          outbox_event_id: event.id,
                          user_id: uid,
                          channel: 'PUSH',
                          recipient_address: pt.expo_token,
                          provider: 'EXPO',
                          status: 'QUEUED',
                          idempotency_key: buildExpoDeliveryIdempotencyKey(String(event.id), uid, String(pt.id)),
                          next_attempt_at: pushDecision.deliver_after,
                          error_code: 'QUIET_HOURS',
                          rendered_title: pushTitle,
                          rendered_body: pushBody,
                          provider_response: {
                            channelId: route.android_channel,
                            targetUrl,
                            eventType: event.event_type,
                            orderNumber: payload.order_number,
                            aggregateId: event.aggregate_id,
                            priority: event.priority,
                            sound: event.event_type === 'RESTAURANT_NEW_PAID_ORDER' ? 'new-order-chime.wav' : 'default',
                          },
                          updated_at: new Date().toISOString(),
                        },
                        { onConflict: 'idempotency_key' },
                      );
                    }
                  } else {
                    await admin.from('notification_deliveries').upsert(
                      {
                        outbox_event_id: event.id,
                        user_id: uid,
                        channel: 'PUSH',
                        recipient_address: 'SUPPRESSED',
                        provider: 'PREFERENCE_GUARD',
                        status: 'SUPPRESSED',
                        idempotency_key: `${event.id}:${uid}:PUSH:SUPPRESSED`,
                        error_code: pushDecision.reason,
                        rendered_title: pushTitle,
                        rendered_body: pushBody,
                        updated_at: new Date().toISOString(),
                      },
                      { onConflict: 'idempotency_key' },
                    );
                  }
                } else {
                  if (webPushEnabled) {
                    await dispatchWebPushForRecipient({ admin, event, userId: uid, title: pushTitle, body: pushBody, targetUrl });
                  }

                  await dispatchExpoPushForRecipient({
                    admin,
                    event,
                    userId: uid,
                    title: pushTitle,
                    body: pushBody,
                    channelId: route.android_channel,
                    targetUrl,
                    expoAccessToken,
                    preloadedTokens: userTokens,
                    sound: event.event_type === 'RESTAURANT_NEW_PAID_ORDER' ? 'new-order-chime.wav' : 'default',
                  });
                }
              }

              if (smsUpdatesEnabled && SMS_ORDER_EVENTS.has(String(event.event_type))) {
                const smsDecision = deliveryDecisions.get(`${uid}:SMS:${event.event_type}`) || {
                  deliver: true,
                  reason: 'OK',
                  deliver_after: null,
                };
                const pushDecisionForSms = deliveryDecisions.get(`${uid}:PUSH:${event.event_type}`);
                const userTokensForSms = tokensByUserId.get(uid) || [];
                const hasCustomerToken = userTokensForSms.some(
                  (pt: any) => !pt.app_variant || pt.app_variant === 'customer'
                );
                const pushEnabled = pushDecisionForSms?.reason !== 'MASTER_OFF';

                let orderUpdatesChannel: 'APP' | 'SMS' = 'APP';
                if (SMS_ALLOWED_ORDER_EVENTS.has(String(event.event_type))) {
                  const { data: prefRow } = await admin
                    .from('notification_preferences')
                    .select('order_updates_channel')
                    .eq('user_id', uid)
                    .eq('category', 'ALL')
                    .limit(1)
                    .maybeSingle();
                  if (prefRow?.order_updates_channel === 'SMS') orderUpdatesChannel = 'SMS';
                }

                const { count: failedPushCount } = await admin
                  .from('notification_deliveries')
                  .select('*', { count: 'exact', head: true })
                  .eq('outbox_event_id', event.id)
                  .eq('user_id', uid)
                  .eq('channel', 'PUSH')
                  .eq('status', 'FAILED');

                const isOrderSmsEvent = SMS_ALLOWED_ORDER_EVENTS.has(String(event.event_type));
                const canSendOrderSms = !isOrderSmsEvent || shouldSendOrderSms({
                  eventType: String(event.event_type),
                  smsUpdatesEnabled,
                  diningOption: payload.dining_option,
                  hasActiveCustomerPushToken: hasCustomerToken,
                  pushEnabled,
                  orderUpdatesChannel,
                  recentPushFailed: (failedPushCount || 0) > 0,
                });

                if (!smsDecision.deliver || !canSendOrderSms) {
                  await admin.from('notification_deliveries').upsert(
                    {
                      outbox_event_id: event.id,
                      user_id: uid,
                      channel: 'SMS',
                      recipient_address: 'SUPPRESSED',
                      provider: 'PREFERENCE_GUARD',
                      status: 'SUPPRESSED',
                      idempotency_key: `${event.id}:${uid}:SMS:SUPPRESSED`,
                      error_code: smsDecision.reason,
                      updated_at: new Date().toISOString(),
                    },
                    { onConflict: 'idempotency_key' },
                  );
                } else {
                  await dispatchSmsForRecipient({
                    admin,
                    event,
                    recipientUserId: uid,
                    profile,
                    userLocale,
                    category: route.category,
                    allowlist,
                    appHost,
                  });
                }
              }
            }

            const { error: processedError } = await admin
              .from('notification_event_outbox')
              .update({
                processing_status: 'PROCESSED',
                processed_at: new Date().toISOString(),
                lease_until: null,
                last_error: null,
              })
              .eq('id', event.id)
              .eq('worker_id', workerId);
            if (processedError) throw processedError;
            processed += 1;
          } catch (error) {
            failed += 1;
            await admin
              .from('notification_event_outbox')
              .update({
                processing_status: event.retry_count + 1 >= event.max_retries ? 'DEAD_LETTER' : 'FAILED',
                retry_count: event.retry_count + 1,
                next_retry_at: new Date(Date.now() + Math.min(300000, 30000 * (event.retry_count + 1))).toISOString(),
                last_error: error instanceof Error ? error.message : String(error),
                lease_until: null,
              })
              .eq('id', event.id)
              .eq('worker_id', workerId);
          }
        }),
      );
    }
  }

  let ignoredSmsSent = 0;
  if (smsUpdatesEnabled) {
    ignoredSmsSent = await dispatchIgnoredOrderSmsFallback({ admin, allowlist, appHost }).catch(() => 0);
  }

  try {
    await admin.from('system_worker_heartbeats').upsert({
      worker_name: 'process-notification-outbox',
      last_heartbeat: new Date().toISOString(),
      status: failed > 0 && processed === 0 ? 'DEGRADED' : 'HEALTHY',
      details: { claimed: totalClaimed, processed, failed, ignoredSmsSent, lastRun: new Date().toISOString() },
      error_count_last_hour: failed,
      updated_at: new Date().toISOString(),
    });
  } catch {
    // best-effort heartbeat
  }

  return response(200, { success: true, workerId, claimed: totalClaimed, processed, failed, ignoredSmsSent, queuedPushSent });
}));
