import { normalizePhone, sendSms, sanitizeGsm7 } from '../../_shared/sms.ts';
import { formatEATTime } from '../render.ts';

const SMS_ORDER_EVENTS = [
  'ORDER_ACCEPTED',
  'ORDER_OUT_FOR_DELIVERY',
  'ORDER_READY',
  'ORDER_REJECTED',
  'ORDER_CANCELLED',
  'KITCHEN_OFFLINE',
];

export async function dispatchSmsForRecipient(params: {
  admin: any;
  event: Record<string, any>;
  recipientUserId: string;
  profile: { phone?: string | null; is_phone_verified?: boolean | null } | null;
  userLocale: string;
  category: string;
  allowlist: string[];
  appHost: string;
}) {
  const { admin, event, recipientUserId, profile, userLocale, category, allowlist, appHost } = params;
  const payload = event.payload || {};
  const providerName = (Deno.env.get('SMS_PROVIDER') || 'BEEM').toUpperCase();

  if (SMS_ORDER_EVENTS.includes(event.event_type) && event.aggregate_id) {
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

    if (smsCount < 3 && profile?.is_phone_verified && profile.phone) {
      const norm = normalizePhone(profile.phone);
      if (norm.valid && norm.carrierDigits && norm.e164 && norm.carrier) {
        const allowed = allowlist.length === 0 || allowlist.includes(norm.carrierDigits);
        if (allowed) {
          const isExempt = ['ORDER_REJECTED', 'ORDER_CANCELLED', 'KITCHEN_OFFLINE'].includes(event.event_type);
          let smsAllowed = true;
          if (!isExempt) {
            const { data: smsPref } = await admin
              .from('notification_preferences')
              .select('enabled')
              .eq('user_id', recipientUserId)
              .eq('channel', 'SMS')
              .eq('category', category)
              .maybeSingle();
            if (smsPref && smsPref.enabled === false) smsAllowed = false;
          }

          if (smsAllowed) {
            let smsText = '';
            if (isBranchAlert) {
              const rName = String(payload.restaurant_name || 'MloHub');
              const bName = String(payload.branch_name || '');
              const waiting = Number(payload.waiting_orders || 1);
              smsText =
                userLocale === 'en'
                  ? `MloHub: ${rName} (${bName}) has ${waiting} waiting order(s) and appears offline. Open MloHub Partner.`
                  : `MloHub: ${rName} (${bName}) ina oda ${waiting} zinazosubiri na haionekani hewani. Fungua MloHub Partner.`;
            } else {
              const { data: order } = await admin
                .from('orders')
                .select('id, order_number, dining_option, promised_at, estimated_ready_at, total_tzs, cancellation_reason, restaurant_branches(name, restaurant:restaurants(name))')
                .eq('id', event.aggregate_id)
                .maybeSingle();

              if (order) {
                const orderNum = order.order_number || String(event.aggregate_id).substring(0, 8);
                const shortLink = `${appHost}/o/${orderNum}`;
                const rName =
                  (order.restaurant_branches as any)?.restaurant?.name ||
                  (order.restaurant_branches as any)?.name ||
                  'MloHub';

                if (event.event_type === 'ORDER_ACCEPTED') {
                  const t = formatEATTime(order.promised_at || order.estimated_ready_at);
                  smsText =
                    userLocale === 'en'
                      ? `MloHub: Order ${orderNum} accepted by ${rName}. Time: ${t}. Track: ${shortLink}`
                      : `MloHub: Oda ${orderNum} imekubaliwa na ${rName}. Muda: ${t}. Fuatilia: ${shortLink}`;
                } else if (event.event_type === 'ORDER_OUT_FOR_DELIVERY') {
                  smsText =
                    userLocale === 'en'
                      ? `MloHub: Order ${orderNum} from ${rName} is out for delivery. Track: ${shortLink}`
                      : `MloHub: Oda ${orderNum} kutoka ${rName} ipo njiani. Fuatilia: ${shortLink}`;
                } else if (event.event_type === 'ORDER_READY') {
                  smsText =
                    userLocale === 'en'
                      ? `MloHub: Order ${orderNum} from ${rName} is ready.`
                      : `MloHub: Oda ${orderNum} kutoka ${rName} iko tayari.`;
                } else if (event.event_type === 'ORDER_REJECTED' || event.event_type === 'ORDER_CANCELLED') {
                  smsText =
                    userLocale === 'en'
                      ? `MloHub: Order ${orderNum} was cancelled.`
                      : `MloHub: Oda ${orderNum} imefutwa.`;
                }
              }
            }

            if (smsText) {
              const { sanitized } = sanitizeGsm7(smsText);
              const smsDedupeKey = `${event.id}:${recipientUserId}:SMS`;
              const smsLogId = `sms_log_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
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
                const sendRes = await sendSms({ to: norm.e164, text: sanitized }).catch(() => ({ success: false, messageId: null, provider: providerName }));
                await admin
                  .from('sms_logs')
                  .update(
                    sendRes.success
                      ? { status: 'SENT', provider_message_id: sendRes.messageId, provider: sendRes.provider }
                      : { status: 'FAILED' },
                  )
                  .eq('id', smsLogId);
              }
            }
          }
        }
      }
    }
  }

  if (
    ['APPLICATION_SUBMITTED', 'APPLICATION_APPROVED', 'APPLICATION_CHANGES_REQUESTED', 'APPLICATION_REJECTED'].includes(
      event.event_type,
    )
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
              ? String(payload.body_en || 'Your MloHub application has an update.')
              : String(payload.body_sw || 'Kuna taarifa mpya kuhusu ombi lako la MloHub.');
          const { sanitized } = sanitizeGsm7(rawText);
          const smsDedupeKey = String(payload.dedupe_key || '').trim() || `app:${event.aggregate_id}:${event.event_type}`;
          const smsLogId = `sms_log_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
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
            const sendRes = await sendSms({ to: norm.e164, text: sanitized }).catch(() => ({ success: false, messageId: null, provider: providerName }));
            await admin
              .from('sms_logs')
              .update(
                sendRes.success
                  ? { status: 'SENT', provider_message_id: sendRes.messageId, provider: sendRes.provider }
                  : { status: 'FAILED' },
              )
              .eq('id', smsLogId);
          }
        }
      }
    }
  }
}

export async function dispatchIgnoredOrderSmsFallback(params: {
  admin: any;
  allowlist: string[];
  appHost: string;
}): Promise<number> {
  const { admin, allowlist, appHost } = params;
  let sent = 0;
  const { data: ignoredOrders, error } = await admin.rpc('get_unaccepted_paid_orders_for_sms', {
    p_min_age_minutes: 3,
  });
  if (error || !ignoredOrders) return 0;

  const providerName = (Deno.env.get('SMS_PROVIDER') || 'BEEM').toUpperCase();
  for (const row of ignoredOrders) {
    if (!row.owner_phone_verified || !row.owner_phone) continue;
    const norm = normalizePhone(row.owner_phone);
    if (!norm.valid || !norm.carrierDigits || !norm.e164 || !norm.carrier) continue;
    if (allowlist.length > 0 && !allowlist.includes(norm.carrierDigits)) continue;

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
    const smsLogId = `sms_log_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
    const { error: insertErr } = await admin.from('sms_logs').insert({
      id: smsLogId,
      order_id: row.order_id,
      recipient: norm.e164,
      carrier: norm.carrier,
      template_id: 'ORDER_UNACCEPTED_3M_OWNER_SMS',
      provider: providerName,
      status: 'SENDING',
      dedupe_key: `order_ignored_3m:${row.order_id}`,
    });
    if (!insertErr) {
      const sendRes = await sendSms({ to: norm.e164, text: sanitized }).catch(() => ({ success: false, messageId: null, provider: providerName }));
      if (sendRes.success) sent += 1;
      await admin
        .from('sms_logs')
        .update(
          sendRes.success
            ? { status: 'SENT', provider_message_id: sendRes.messageId, provider: sendRes.provider }
            : { status: 'FAILED' },
        )
        .eq('id', smsLogId);
    }
  }
  return sent;
}
