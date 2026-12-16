import { createClient } from 'npm:@supabase/supabase-js@2';
import { normalizePhone } from '../_shared/sms.ts';
import { isWebPushConfigured } from '../_shared/webPush.ts';
import { claimOutboxBatch } from './claim.ts';
import { renderBilingualTemplates, selectTemplateEventKey, TemplateRow } from './render.ts';
import { buildTargetUrl, getRouteFromSql, NotificationRoute } from './route.ts';
import { dispatchExpoPushForRecipient } from './channels/push.ts';
import { dispatchWebPushForRecipient } from './channels/webpush.ts';
import { dispatchIgnoredOrderSmsFallback, dispatchSmsForRecipient } from './channels/sms.ts';

const jsonHeaders = { 'Content-Type': 'application/json' };
const response = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: jsonHeaders });

Deno.serve(async (req: Request) => {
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

  const { events, error: claimError } = await claimOutboxBatch(admin, workerId, Number(body.batchSize) || 100);
  if (claimError) return response(503, { success: false, error: 'OUTBOX_CLAIM_FAILED' });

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
    .filter(Boolean);

  for (const event of events) {
    try {
      const payload = event.payload || {};
      const route = await getRouteFromSql(admin, routeCache, event.event_type);
      const targetUrl = buildTargetUrl(route.url_template, payload);
      const templateEventKey = selectTemplateEventKey(event.event_type, payload);

      const { data: recipients, error: recipientError } = await admin.rpc('resolve_event_recipients', {
        p_event_type: event.event_type,
        p_aggregate_type: event.aggregate_type,
        p_aggregate_id: event.aggregate_id,
        p_payload: payload,
      });
      if (recipientError) throw recipientError;

      const { data: templateRows, error: templateError } = await admin
        .from('notification_templates')
        .select('event_type, channel, locale, title_template, body_template, version')
        .eq('event_type', templateEventKey)
        .in('channel', ['IN_APP', 'PUSH'])
        .eq('is_active', true);
      if (templateError) throw templateError;

      const tplRows = (templateRows || []) as TemplateRow[];
      const inAppRendered = renderBilingualTemplates(tplRows, 'IN_APP', payload);
      const pushRendered = renderBilingualTemplates(tplRows, 'PUSH', payload);
      const isAdminEvent = String(event.event_type || '').startsWith('ADMIN_');

      for (const recipient of recipients || []) {
        const { data: profile } = await admin
          .from('profiles')
          .select('id, phone, is_phone_verified, language')
          .eq('id', recipient.recipient_user_id)
          .maybeSingle();

        const userLocale = profile?.language === 'en' ? 'en' : profile?.language === 'sw' ? 'sw' : recipient.preferred_language === 'en' ? 'en' : 'sw';

        // 1. IN_APP (skip for ADMIN_* because _emit_staff_alert_internal already inserts the notifications row)
        if (!isAdminEvent && inAppRendered.hasTemplate) {
          let inAppEnabled = true;
          if (route.user_can_mute) {
            const { data: inAppPref } = await admin
              .from('notification_preferences')
              .select('enabled')
              .eq('user_id', recipient.recipient_user_id)
              .eq('channel', 'IN_APP')
              .eq('category', route.category)
              .maybeSingle();
            if (inAppPref && inAppPref.enabled === false) inAppEnabled = false;
          }

          if (inAppEnabled) {
            await admin.from('notifications').upsert(
              {
                id: `notif_${crypto.randomUUID()}`,
                user_id: recipient.recipient_user_id,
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
                dedupe_key: `${event.id}:${recipient.recipient_user_id}:IN_APP`,
                data: { ...payload, url: targetUrl },
                created_at: new Date().toISOString(),
              },
              { onConflict: 'user_id,dedupe_key' },
            );
          }
        }

        // 2. WEB PUSH + EXPO PUSH (CRITICAL, HIGH, NORMAL)
        if (['CRITICAL', 'HIGH', 'NORMAL'].includes(String(event.priority))) {
          let pushEnabled = true;
          if (route.user_can_mute) {
            const { data: pushPref } = await admin
              .from('notification_preferences')
              .select('enabled')
              .eq('user_id', recipient.recipient_user_id)
              .eq('channel', 'PUSH')
              .eq('category', route.category)
              .maybeSingle();
            if (pushPref && pushPref.enabled === false) pushEnabled = false;
          }

          if (pushEnabled) {
            const pushTitle = userLocale === 'en' ? pushRendered.titleEn : pushRendered.titleSw;
            const pushBody = userLocale === 'en' ? pushRendered.bodyEn : pushRendered.bodySw;

            if (webPushEnabled) {
              await dispatchWebPushForRecipient({
                admin,
                event,
                userId: recipient.recipient_user_id,
                title: pushTitle,
                body: pushBody,
                targetUrl,
              });
            }

            await dispatchExpoPushForRecipient({
              admin,
              event,
              userId: recipient.recipient_user_id,
              title: pushTitle,
              body: pushBody,
              channelId: route.android_channel,
              targetUrl,
              expoAccessToken,
            });
          }
        }

        // 3. SMS
        if (smsUpdatesEnabled) {
          await dispatchSmsForRecipient({
            admin,
            event,
            recipientUserId: recipient.recipient_user_id,
            profile,
            userLocale,
            category: route.category,
            allowlist,
            appHost,
          });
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
      details: { claimed: events.length, processed, failed, ignoredSmsSent, lastRun: new Date().toISOString() },
      error_count_last_hour: failed,
      updated_at: new Date().toISOString(),
    });
  } catch {
    // best-effort heartbeat
  }

  return response(200, { success: true, workerId, claimed: events.length, processed, failed, ignoredSmsSent });
});
