import { createClient } from 'npm:@supabase/supabase-js@2';
import { normalizePhone, sendSms, sanitizeGsm7 } from '../_shared/sms.ts';
import { isWebPushConfigured, sendWebPush } from '../_shared/webPush.ts';

const jsonHeaders = { 'Content-Type': 'application/json' };
const response = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: jsonHeaders });

function render(template: string, payload: Record<string, unknown>): string {
  return template.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_, key: string) => String(payload[key] ?? ''));
}

export function formatEATTime(isoString?: string | null): string {
  if (!isoString) return '--:--';
  const d = new Date(isoString);
  return d.toLocaleTimeString('en-GB', {
    timeZone: 'Africa/Dar_es_Salaam',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

const SMS_ORDER_EVENTS = [
  'ORDER_ACCEPTED',
  'ORDER_OUT_FOR_DELIVERY',
  'ORDER_READY',
  'ORDER_REJECTED',
  'ORDER_CANCELLED',
  'KITCHEN_OFFLINE',
];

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
  const batchSize = Math.min(Math.max(Number(body.batchSize) || 10, 1), 50);

  const { data: events, error: claimError } = await admin.rpc('claim_outbox_events_secure', {
    p_worker_id: workerId,
    p_batch_size: batchSize,
    p_lease_seconds: 60,
  });
  if (claimError) return response(503, { success: false, error: 'OUTBOX_CLAIM_FAILED' });

  let processed = 0;
  let failed = 0;
  const appHost = Deno.env.get('APP_HOST') || 'mlohub.expo.app';
  const webPushEnabled = isWebPushConfigured();
  const smsSenderConfigured = Boolean(
    (Deno.env.get('NEXTSMS_SENDER_ID') || Deno.env.get('BEEM_SENDER_NAME') || Deno.env.get('AFRICASTALKING_SENDER_ID') || '').trim()
  );
  const smsUpdatesEnabled =
    Deno.env.get('SMS_ORDER_UPDATES_ENABLED') === 'true' && smsSenderConfigured;
  const rawAllowlist = Deno.env.get('SMS_TEST_ALLOWLIST') || '';
  const allowlist = rawAllowlist
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => normalizePhone(p).carrierDigits)
    .filter(Boolean);

  for (const event of events || []) {
    try {
      const payload = event.payload || {};
      const { data: recipients, error: recipientError } = await admin.rpc('resolve_event_recipients', {
        p_event_type: event.event_type,
        p_aggregate_type: event.aggregate_type,
        p_aggregate_id: event.aggregate_id,
        p_payload: payload,
      });
      if (recipientError) throw recipientError;

      // 1. IN_APP & PUSH TEMPLATES
      const { data: templateRows, error: templateError } = await admin
        .from('notification_templates')
        .select('event_type, channel, locale, title_template, body_template, version')
        .eq('event_type', event.event_type)
        .in('channel', ['IN_APP', 'PUSH'])
        .eq('is_active', true);
      if (templateError) throw templateError;

      const templates = new Map(
        (templateRows || []).filter((t) => t.channel === 'IN_APP').map((t) => [t.locale, t])
      );
      const pushTemplates = new Map(
        (templateRows || []).filter((t) => t.channel === 'PUSH').map((t) => [t.locale, t])
      );

      for (const recipient of recipients || []) {
        // Fetch recipient profile for verified phone and language
        const { data: profile, error: profileErr } = await admin
          .from('profiles')
          .select('id, phone, is_phone_verified, language')
          .eq('id', recipient.recipient_user_id)
          .maybeSingle();

        if (profileErr) {
          console.error(`[Worker] Error fetching profile for user ${recipient.recipient_user_id}:`, profileErr);
        }

        const userLocale = profile?.language || (recipient as any).preferred_locale || (recipient as any).preferred_language || 'sw';

        // Preference check for IN_APP
        const { data: inAppPref } = await admin
          .from('notification_preferences')
          .select('enabled')
          .eq('user_id', recipient.recipient_user_id)
          .eq('channel', 'IN_APP')
          .eq('category', 'ORDER')
          .maybeSingle();

        if (inAppPref && inAppPref.enabled === false) {
          continue;
        }

        const template = templates.get(userLocale) || templates.get('en') || templates.get('sw');
        const isNotAcceptedTimeout =
          event.event_type === 'ORDER_CANCELLED' &&
          payload.cancellation_reason === 'NOT_ACCEPTED_IN_TIME';
        const timeoutAmountStr = Number(payload.total_tzs || 0).toLocaleString('en-US');

        if (template || isNotAcceptedTimeout) {
          const dedupeKey = `${event.id}:${recipient.recipient_user_id}:IN_APP`;
          const title = isNotAcceptedTimeout
            ? userLocale === 'en'
              ? `Order #${payload.order_number || ''} cancelled`
              : `Oda #${payload.order_number || ''} imefutwa`
            : render(template!.title_template, payload);
          const message = isNotAcceptedTimeout
            ? userLocale === 'en'
              ? `The restaurant didn't confirm in time. Your TZS ${timeoutAmountStr} is being refunded.`
              : `Mgahawa haukuthibitisha kwa wakati. TZS ${timeoutAmountStr} yako inarejeshwa.`
            : render(template!.body_template, payload);
          await admin.from('notifications').upsert(
            {
              id: `notif_${crypto.randomUUID()}`,
              user_id: recipient.recipient_user_id,
              type: event.event_type,
              category: 'ORDER',
              title_en: isNotAcceptedTimeout ? `Order #${payload.order_number || ''} cancelled` : title,
              title_sw: isNotAcceptedTimeout ? `Oda #${payload.order_number || ''} imefutwa` : title,
              message_en: isNotAcceptedTimeout
                ? `The restaurant didn't confirm in time. Your TZS ${timeoutAmountStr} is being refunded.`
                : message,
              message_sw: isNotAcceptedTimeout
                ? `Mgahawa haukuthibitisha kwa wakati. TZS ${timeoutAmountStr} yako inarejeshwa.`
                : message,
              event_id: event.id,
              communication_class: event.communication_class,
              priority: event.priority,
              locale: userLocale,
              dedupe_key: dedupeKey,
              data: payload,
              created_at: new Date().toISOString(),
            },
            { onConflict: 'user_id,dedupe_key' }
          );
        }

        // 2. WEB PUSH (VAPID, Android Chrome PWA) + 3. EXPO PUSH (Ordered channels)
        if (['HIGH', 'NORMAL'].includes(event.priority)) {
          const { data: pushPref } = await admin
            .from('notification_preferences')
            .select('enabled')
            .eq('user_id', recipient.recipient_user_id)
            .eq('channel', 'PUSH')
            .eq('category', 'ORDER')
            .maybeSingle();

          if (!pushPref || pushPref.enabled !== false) {
            const pushTemplate =
              pushTemplates.get(userLocale) ||
              pushTemplates.get('en') ||
              pushTemplates.get('sw') ||
              template;

            const isAdminAlert = String(event.event_type || '').startsWith('ADMIN_');
            const resolvedPushTitle = isNotAcceptedTimeout
              ? userLocale === 'en'
                ? `Order #${payload.order_number || ''} cancelled`
                : `Oda #${payload.order_number || ''} imefutwa`
              : isAdminAlert && (payload.title_en || payload.title_sw)
              ? String(userLocale === 'en' ? payload.title_en || payload.title_sw : payload.title_sw || payload.title_en)
              : pushTemplate
              ? render(pushTemplate.title_template, payload)
              : userLocale === 'en'
              ? 'MloHub Update'
              : 'Taarifa ya MloHub';
            const resolvedPushBody = isNotAcceptedTimeout
              ? userLocale === 'en'
                ? `The restaurant didn't confirm in time. Your TZS ${timeoutAmountStr} is being refunded.`
                : `Mgahawa haukuthibitisha kwa wakati. TZS ${timeoutAmountStr} yako inarejeshwa.`
              : isAdminAlert && (payload.body_en || payload.body_sw)
              ? String(userLocale === 'en' ? payload.body_en || payload.body_sw : payload.body_sw || payload.body_en)
              : pushTemplate
              ? render(pushTemplate.body_template, payload)
              : userLocale === 'en'
              ? 'You have a new update on MloHub.'
              : 'Una taarifa mpya kwenye MloHub.';

            // 2a. Web Push (VAPID) — skips quietly when not configured; removes dead subs on 404/410
            if (webPushEnabled) {
              const { data: webSubs } = await admin
                .from('web_push_subscriptions')
                .select('id, endpoint, keys')
                .eq('user_id', recipient.recipient_user_id);

              const isKitchenEvent = ['ORDER_PLACED', 'NEW_ORDER', 'RESTAURANT_NEW_ORDER'].includes(
                event.event_type
              );
              const targetUrl = isKitchenEvent
                ? '/restaurant-portal'
                : event.event_type === 'PAYOUT_PAID' || event.event_type === 'DAILY_SUMMARY'
                ? '/restaurant-portal?tab=earnings'
                : payload.order_number
                ? `/o/${payload.order_number}`
                : '/orders';

              for (const ws of webSubs || []) {
                const res = await sendWebPush(ws as any, {
                  title: resolvedPushTitle,
                  body: resolvedPushBody,
                  url: targetUrl,
                  tag: `${event.event_type}:${event.aggregate_id || event.id}`,
                  eventType: event.event_type,
                  requireInteraction: isKitchenEvent,
                });
                if (res.gone) {
                  await admin.from('web_push_subscriptions').delete().eq('id', ws.id);
                }
              }
            }

            // 2b. Expo Push (native EAS/FCM) — skips quietly if user has no Expo push tokens
            const { data: pushTokens } = await admin
              .from('push_tokens')
              .select('id, expo_token, platform')
              .eq('user_id', recipient.recipient_user_id)
              .is('revoked_at', null);

            for (const pt of pushTokens || []) {
              try {
                const pushRes = await fetch('https://exp.host/--/api/v2/push/send', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                  body: JSON.stringify({
                    to: pt.expo_token,
                    title: resolvedPushTitle,
                    body: resolvedPushBody,
                    data: {
                      orderId: event.aggregate_id,
                      orderNumber: payload.order_number,
                      eventType: event.event_type,
                    },
                    channelId: 'orders',
                    sound: 'default',
                    priority: event.priority === 'HIGH' ? 'high' : 'default',
                  }),
                });
                const pushJson = await pushRes.json().catch(() => ({}));
                const ticket = pushJson?.data;
                if (ticket?.details?.error === 'DeviceNotRegistered') {
                  await admin.rpc('revoke_push_token', { p_token: pt.expo_token });
                }
              } catch (pushErr) {
                console.error('[PUSH] Failed dispatching push notification:', pushErr);
              }
            }
          }
        }

        // 3. SMS NOTIFICATIONS
        if (smsUpdatesEnabled && SMS_ORDER_EVENTS.includes(event.event_type) && event.aggregate_id) {
          const isBranchAlert = event.event_type === 'KITCHEN_OFFLINE';
          let smsCount = 0;
          if (!isBranchAlert) {
            const { count } = await admin
              .from('sms_logs')
              .select('*', { count: 'exact', head: true })
              .eq('order_id', event.aggregate_id)
              .in('status', ['SENDING', 'SENT']);
            smsCount = count || 0;
          }

          if (smsCount < 3) {
            if (profile?.is_phone_verified && profile.phone) {
              const norm = normalizePhone(profile.phone);
              if (norm.valid && norm.carrierDigits && norm.e164 && norm.carrier) {
                // Check allowlist if configured
                const allowed = allowlist.length === 0 || allowlist.includes(norm.carrierDigits);
                if (allowed) {
                  // Check preferences: ORDER_REJECTED, ORDER_CANCELLED, and KITCHEN_OFFLINE ALWAYS send
                  const isExempt = ['ORDER_REJECTED', 'ORDER_CANCELLED', 'KITCHEN_OFFLINE'].includes(event.event_type);
                  let smsAllowed = true;
                  if (!isExempt) {
                    const { data: smsPref } = await admin
                      .from('notification_preferences')
                      .select('enabled')
                      .eq('user_id', recipient.recipient_user_id)
                      .eq('channel', 'SMS')
                      .eq('category', 'ORDER')
                      .maybeSingle();
                    if (smsPref && smsPref.enabled === false) {
                      smsAllowed = false;
                    }
                  }

                  if (smsAllowed) {
                    const lang = userLocale;
                    let smsText = '';
                    let orderForSms: any = null;

                    if (isBranchAlert) {
                      const rName = String(payload.restaurant_name || 'MloHub');
                      const bName = String(payload.branch_name || '');
                      const waiting = Number(payload.waiting_orders || 1);
                      smsText =
                        lang === 'en'
                          ? `MloHub: ${rName} (${bName}) has ${waiting} waiting order(s) and appears offline. Open MloHub Partner.`
                          : `MloHub: ${rName} (${bName}) ina oda ${waiting} zinazosubiri na haionekani hewani. Fungua MloHub Partner.`;
                    } else {
                      const { data: order } = await admin
                        .from('orders')
                        .select('id, order_number, dining_option, branch_id, status, promised_at, estimated_ready_at, total_tzs, payment_status, cancellation_reason, restaurant_branches(name, restaurant:restaurants(name))')
                        .eq('id', event.aggregate_id)
                        .maybeSingle();
                      orderForSms = order;
                    }

                    if (orderForSms) {
                      const order = orderForSms;
                      const orderNum = order.order_number || event.aggregate_id.substring(0, 8);
                      const shortLink = `${appHost}/o/${orderNum}`;
                      const rName =
                        (order.restaurant_branches as any)?.restaurant?.name ||
                        (order.restaurant_branches as any)?.name ||
                        'MloHub';

                      if (event.event_type === 'ORDER_ACCEPTED') {
                        if (String(order.dining_option || '').toLowerCase() === 'delivery') {
                          const arrivalTime = formatEATTime(order.promised_at || order.estimated_ready_at);
                          smsText =
                            lang === 'en'
                              ? `MloHub: Order ${orderNum} accepted by ${rName}. Food arrives by ${arrivalTime}. Track: ${shortLink}`
                              : `MloHub: Oda ${orderNum} imekubaliwa na ${rName}. Chakula kitafika saa ${arrivalTime}. Fuatilia: ${shortLink}`;
                        } else {
                          const readyTime = formatEATTime(order.estimated_ready_at || order.promised_at);
                          smsText =
                            lang === 'en'
                              ? `MloHub: Order ${orderNum} accepted by ${rName}. Ready by ${readyTime}. Track: ${shortLink}`
                              : `MloHub: Oda ${orderNum} imekubaliwa na ${rName}. Itakuwa tayari saa ${readyTime}. Fuatilia: ${shortLink}`;
                        }
                      } else if (event.event_type === 'ORDER_OUT_FOR_DELIVERY') {
                        smsText =
                          lang === 'en'
                            ? `MloHub: Order ${orderNum} is on the way. Track: ${shortLink}`
                            : `MloHub: Oda ${orderNum} iko njiani inaletwa kwako. Fuatilia: ${shortLink}`;
                      } else if (event.event_type === 'ORDER_READY') {
                        smsText =
                          lang === 'en'
                            ? `MloHub: Order ${orderNum} is ready for pickup at ${rName}. Track: ${shortLink}`
                            : `MloHub: Oda ${orderNum} iko tayari kuchukuliwa ${rName}. Fuatilia: ${shortLink}`;
                      } else if (event.event_type === 'ORDER_REJECTED') {
                        const isPaid = order.payment_status === 'SUCCESS';
                        const amount = Number(order.total_tzs || 0).toLocaleString('en-US');
                        const refundNotice = isPaid
                          ? lang === 'en'
                            ? ` Refund of TZS ${amount} is being processed.`
                            : ` Marejesho ya TZS ${amount} yanashughulikiwa.`
                          : '';
                        smsText =
                          lang === 'en'
                            ? `MloHub: Order ${orderNum} was rejected by restaurant.${refundNotice} Track: ${shortLink}`
                            : `MloHub: Oda ${orderNum} imekataliwa na mkahawa.${refundNotice} Fuatilia: ${shortLink}`;
                      } else if (event.event_type === 'ORDER_CANCELLED') {
                        const isPaid = order.payment_status === 'SUCCESS';
                        const amount = Number(order.total_tzs || 0).toLocaleString('en-US');
                        if (order.cancellation_reason === 'NOT_ACCEPTED_IN_TIME') {
                          smsText =
                            lang === 'en'
                              ? `MloHub: The restaurant didn't confirm order ${orderNum} in time. Your TZS ${amount} is being refunded. ${shortLink}`
                              : `MloHub: Mgahawa haukuthibitisha oda ${orderNum} kwa wakati. TZS ${amount} yako inarejeshwa. ${shortLink}`;
                        } else {
                          const refundNotice = isPaid
                            ? lang === 'en'
                              ? ` Refund of TZS ${amount} is being processed.`
                              : ` Marejesho ya TZS ${amount} yanashughulikiwa.`
                            : '';
                          smsText =
                            lang === 'en'
                              ? `MloHub: Order ${orderNum} cancelled.${refundNotice} Track: ${shortLink}`
                              : `MloHub: Oda ${orderNum} imefutwa.${refundNotice} Fuatilia: ${shortLink}`;
                        }
                      }
                    }

                    if (smsText) {
                        const { sanitized } = sanitizeGsm7(smsText);
                        const smsDedupeKey = `${event.id}:${recipient.recipient_user_id}:SMS`;
                        const smsLogId = `sms_log_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
                        const providerName = (Deno.env.get('SMS_PROVIDER') || 'BEEM').toUpperCase();

                        // Pre-insert with SENDING to protect against concurrency duplicate charges
                        const { error: insertErr } = await admin.from('sms_logs').insert({
                          id: smsLogId,
                          order_id: isBranchAlert ? null : event.aggregate_id,
                          recipient: norm.e164,
                          carrier: norm.carrier,
                          template_id: event.event_type,
                          provider: providerName,
                          status: 'SENDING',
                          dedupe_key: smsDedupeKey,
                        });

                        if (!insertErr) {
                          try {
                            const sendRes = await sendSms({
                              to: norm.e164,
                              text: sanitized,
                            });
                            if (sendRes.success) {
                              await admin
                                .from('sms_logs')
                                .update({
                                  status: 'SENT',
                                  provider_message_id: sendRes.messageId,
                                  provider: sendRes.provider,
                                })
                                .eq('id', smsLogId);
                            } else {
                              await admin.from('sms_logs').update({ status: 'FAILED' }).eq('id', smsLogId);
                            }
                          } catch (smsErr) {
                            console.error('[SMS] Send failure:', smsErr);
                            await admin.from('sms_logs').update({ status: 'FAILED' }).eq('id', smsLogId);
                          }
                        } else {
                          console.log('[SMS] Skipped duplicate dispatch via dedupe_key');
                        }
                      }
                  }
                }
              }
            }
          }
        }
        // 3b. BRANCH_AUTO_PAUSED OWNER SMS
        if (smsUpdatesEnabled && event.event_type === 'BRANCH_AUTO_PAUSED' && profile?.is_phone_verified && profile.phone) {
          const norm = normalizePhone(profile.phone);
          if (norm.valid && norm.carrierDigits && norm.e164 && norm.carrier) {
            const allowed = allowlist.length === 0 || allowlist.includes(norm.carrierDigits);
            if (allowed) {
              const missedCount = Number(payload.missed_count || 2);
              const rawText =
                userLocale === 'en'
                  ? `MloHub: Your store was paused after ${missedCount} missed orders. Resume in the portal.`
                  : `Duka limesimamishwa kwa sababu ya maagizo ${missedCount} yaliyokosekana. Fungua tena kwenye portal.`;
              const { sanitized } = sanitizeGsm7(rawText);
              const smsDedupeKey = `${event.id}:${recipient.recipient_user_id}:SMS`;
              const smsLogId = `sms_log_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
              const providerName = (Deno.env.get('SMS_PROVIDER') || 'BEEM').toUpperCase();

              const { error: insertErr } = await admin.from('sms_logs').insert({
                id: smsLogId,
                order_id: payload.order_id || null,
                recipient: norm.e164,
                carrier: norm.carrier,
                template_id: 'BRANCH_AUTO_PAUSED',
                provider: providerName,
                status: 'SENDING',
                dedupe_key: smsDedupeKey,
              });

              if (!insertErr) {
                try {
                  const sendRes = await sendSms({ to: norm.e164, text: sanitized });
                  if (sendRes.success) {
                    await admin
                      .from('sms_logs')
                      .update({
                        status: 'SENT',
                        provider_message_id: sendRes.messageId,
                        provider: sendRes.provider,
                      })
                      .eq('id', smsLogId);
                  } else {
                    await admin.from('sms_logs').update({ status: 'FAILED' }).eq('id', smsLogId);
                  }
                } catch (smsErr) {
                  console.error('[SMS] Auto-pause send failure:', smsErr);
                  await admin.from('sms_logs').update({ status: 'FAILED' }).eq('id', smsLogId);
                }
              }
            }
          }
        }
        // 3c. APPLICATION LIFECYCLE APPLICANT SMS (behind SMS_ORDER_UPDATES_ENABLED + SMS_TEST_ALLOWLIST)
        if (
          smsUpdatesEnabled &&
          [
            'APPLICATION_SUBMITTED',
            'APPLICATION_APPROVED',
            'APPLICATION_CHANGES_REQUESTED',
            'APPLICATION_REJECTED',
          ].includes(event.event_type)
        ) {
          const targetPhone = payload.owner_phone || profile?.phone;
          if (targetPhone && (profile?.is_phone_verified || payload.owner_phone)) {
            const norm = normalizePhone(String(targetPhone));
            if (norm.valid && norm.carrierDigits && norm.e164 && norm.carrier) {
              const allowed = allowlist.length === 0 || allowlist.includes(norm.carrierDigits);
              if (allowed) {
                const rawText =
                  event.event_type === 'APPLICATION_SUBMITTED'
                    ? userLocale === 'en'
                      ? 'We have received your application. We will get back to you within 1 working day.'
                      : 'Tumepokea ombi lako. Tutakujibu ndani ya siku 1 ya kazi.'
                    : userLocale === 'en'
                    ? String(payload.body_en || payload.body_sw || 'Your MloHub application has an update.')
                    : String(payload.body_sw || payload.body_en || 'Kuna taarifa mpya kuhusu ombi lako la MloHub.');
                const { sanitized } = sanitizeGsm7(rawText);
                const smsDedupeKey =
                  String(payload.dedupe_key || '').trim() || `app_submitted:${event.aggregate_id}`;
                const smsLogId = `sms_log_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
                const providerName = (Deno.env.get('SMS_PROVIDER') || 'BEEM').toUpperCase();

                const { error: insertErr } = await admin.from('sms_logs').insert({
                  id: smsLogId,
                  order_id: null,
                  recipient: norm.e164,
                  carrier: norm.carrier,
                  template_id: event.event_type,
                  provider: providerName,
                  status: 'SENDING',
                  dedupe_key: smsDedupeKey,
                });

                if (!insertErr) {
                  try {
                    const sendRes = await sendSms({ to: norm.e164, text: sanitized });
                    if (sendRes.success) {
                      await admin
                        .from('sms_logs')
                        .update({
                          status: 'SENT',
                          provider_message_id: sendRes.messageId,
                          provider: sendRes.provider,
                        })
                        .eq('id', smsLogId);
                      await admin
                        .from('notification_deliveries')
                        .update({ status: 'SENT', sent_at: new Date().toISOString() })
                        .eq('idempotency_key', smsDedupeKey);
                    } else {
                      await admin.from('sms_logs').update({ status: 'FAILED' }).eq('id', smsLogId);
                    }
                  } catch (smsErr) {
                    console.error('[SMS] Application submitted send failure:', smsErr);
                    await admin.from('sms_logs').update({ status: 'FAILED' }).eq('id', smsLogId);
                  }
                }
              }
            }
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
  }

  // 4. 3-MINUTE IGNORED PAID ORDER SMS FALLBACK TO VERIFIED RESTAURANT OWNER
  let ignoredSmsSent = 0;
  if (smsUpdatesEnabled) {
    try {
      const { data: ignoredOrders, error: ignoredErr } = await admin.rpc('get_unaccepted_paid_orders_for_sms', {
        p_min_age_minutes: 3,
      });
      if (ignoredErr) {
        console.error('[SMS Fallback] RPC get_unaccepted_paid_orders_for_sms error:', ignoredErr);
      } else {
        for (const row of ignoredOrders || []) {
          if (!row.owner_phone_verified || !row.owner_phone) continue;
          const norm = normalizePhone(row.owner_phone);
          if (!norm.valid || !norm.carrierDigits || !norm.e164 || !norm.carrier) continue;

          const allowed = allowlist.length === 0 || allowlist.includes(norm.carrierDigits);
          if (!allowed) continue;

          // Shared 3 SMS per order cap
          const { count: smsCount } = await admin
            .from('sms_logs')
            .select('*', { count: 'exact', head: true })
            .eq('order_id', row.order_id)
            .in('status', ['SENDING', 'SENT']);
          if ((smsCount || 0) >= 3) continue;

          const orderNum = String(row.order_number || row.order_id).replace(/^#/, '');
          const amount = Number(row.total_tzs || 0).toLocaleString('en-US');
          const portalLink = `https://${appHost.replace(/^https?:\/\//, '')}/restaurant-portal?order=${encodeURIComponent(orderNum)}`;
          const ownerLang = row.owner_language === 'en' ? 'en' : 'sw';
          const rawText =
            ownerLang === 'en'
              ? `MloHub: New order #${orderNum} TZS ${amount} is waiting. Accept within 5 min: ${portalLink}`
              : `MloHub: Agizo jipya #${orderNum} TZS ${amount} linasubiri. Kubali ndani ya dakika 5: ${portalLink}`;

          const { sanitized } = sanitizeGsm7(rawText);
          const dedupeKey = `order_ignored_3m:${row.order_id}`;
          const smsLogId = `sms_log_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
          const providerName = (Deno.env.get('SMS_PROVIDER') || 'BEEM').toUpperCase();

          const { error: insertErr } = await admin.from('sms_logs').insert({
            id: smsLogId,
            order_id: row.order_id,
            recipient: norm.e164,
            carrier: norm.carrier,
            template_id: 'ORDER_UNACCEPTED_3M_OWNER_SMS',
            provider: providerName,
            status: 'SENDING',
            dedupe_key: dedupeKey,
          });

          if (!insertErr) {
            try {
              const sendRes = await sendSms({ to: norm.e164, text: sanitized });
              if (sendRes.success) {
                ignoredSmsSent += 1;
                await admin
                  .from('sms_logs')
                  .update({
                    status: 'SENT',
                    provider_message_id: sendRes.messageId,
                    provider: sendRes.provider,
                  })
                  .eq('id', smsLogId);
              } else {
                await admin.from('sms_logs').update({ status: 'FAILED' }).eq('id', smsLogId);
              }
            } catch (sendErr) {
              console.error('[SMS Fallback] Send failure:', sendErr);
              await admin.from('sms_logs').update({ status: 'FAILED' }).eq('id', smsLogId);
            }
          }
        }
      }
    } catch (fallbackErr) {
      console.error('[SMS Fallback] Unexpected error:', fallbackErr);
    }
  }

  try {
    await admin.from('system_worker_heartbeats').upsert({
      worker_name: 'process-notification-outbox',
      last_heartbeat: new Date().toISOString(),
      status: failed > 0 && processed === 0 ? 'DEGRADED' : 'HEALTHY',
      details: {
        claimed: (events || []).length,
        processed,
        failed,
        ignoredSmsSent,
        lastRun: new Date().toISOString(),
      },
      error_count_last_hour: failed,
      updated_at: new Date().toISOString(),
    });
  } catch {
    // best-effort heartbeat
  }

  return response(200, {
    success: true,
    workerId,
    claimed: (events || []).length,
    processed,
    failed,
    ignoredSmsSent,
  });
});
