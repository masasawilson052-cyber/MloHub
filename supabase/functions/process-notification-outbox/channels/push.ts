import {
  buildExpoDeliveryIdempotencyKey,
  buildExpoHeaders,
  chunkExpoMessages,
  ExpoPushMessage,
  ExpoPushTicket,
  filterPushTokensByVariant,
  mapExpoTicketToDeliveryStatus,
} from './pushLogic.ts';
import { buildOrderNotificationMetadata } from '../ui15Logic.ts';

export async function dispatchExpoPushForRecipient(params: {
  admin: any;
  event: Record<string, any>;
  userId: string;
  title: string;
  body: string;
  channelId: string;
  targetUrl: string;
  expoAccessToken?: string | null;
  preloadedTokens?: Array<{ id: string; expo_token: string; platform: string; app_variant?: string | null }>;
  sound?: string;
}): Promise<number> {
  const { admin, event, userId, title, body, channelId, targetUrl, expoAccessToken, preloadedTokens, sound } = params;
  const rawTokens = preloadedTokens !== undefined
    ? preloadedTokens
    : (
        await admin
          .from('push_tokens')
          .select('id, expo_token, platform, app_variant')
          .eq('user_id', userId)
          .is('revoked_at', null)
      ).data;

  const pushTokens = filterPushTokensByVariant(rawTokens || [], channelId, String(event.event_type || ''));
  if (pushTokens.length === 0) return 0;

  const candidateKeys = pushTokens.map((pt: any) =>
    buildExpoDeliveryIdempotencyKey(String(event.id), userId, String(pt.id)),
  );
  const { data: existingAccepted } = await admin
    .from('notification_deliveries')
    .select('idempotency_key')
    .in('idempotency_key', candidateKeys)
    .eq('status', 'PROVIDER_ACCEPTED');

  const skipKeys = new Set((existingAccepted || []).map((r: any) => r.idempotency_key));
  const pendingTokens = pushTokens.filter(
    (pt: any) => !skipKeys.has(buildExpoDeliveryIdempotencyKey(String(event.id), userId, String(pt.id))),
  );
  if (pendingTokens.length === 0) return 0;

  const meta = buildOrderNotificationMetadata(String(event.event_type || ''), event.aggregate_id, event.category);
  const resolvedChannelId = meta.channelIdOverride || channelId;
  const resolvedPriority =
    meta.priorityOverride || (['CRITICAL', 'HIGH'].includes(String(event.priority)) ? 'high' : 'default');

  const messages: ExpoPushMessage[] = pendingTokens.map((pt: any) => ({
    to: pt.expo_token,
    title,
    body,
    data: {
      orderId: event.aggregate_id,
      orderNumber: event.payload?.order_number,
      eventType: event.event_type,
      stage: event.payload?.stage || null,
      etaTo: event.payload?.eta_window_to || event.payload?.eta_to || null,
      url: targetUrl,
    },
    channelId: resolvedChannelId,
    sound: sound || 'default',
    priority: resolvedPriority,
    ...(meta.tag ? { tag: meta.tag } : {}),
    ...(meta.collapseId ? { collapseId: meta.collapseId } : {}),
    ...(meta.threadId ? { threadId: meta.threadId } : {}),
    ...(meta.categoryId ? { categoryId: meta.categoryId } : {}),
    ...(meta.ttl ? { ttl: meta.ttl } : {}),
  }));

  let sentCount = 0;
  const tokenChunks = chunkExpoMessages(pendingTokens, 100);
  const msgChunks = chunkExpoMessages(messages, 100);
  const headers = buildExpoHeaders(expoAccessToken);

  for (let c = 0; c < msgChunks.length; c++) {
    try {
      const pushRes = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers,
        body: JSON.stringify(msgChunks[c]),
      });
      const pushJson = await pushRes.json().catch(() => ({}));
      const tickets: ExpoPushTicket[] = Array.isArray(pushJson?.data)
        ? pushJson.data
        : pushJson?.data
        ? [pushJson.data]
        : [];

      const nowIso = new Date().toISOString();
      for (let i = 0; i < tokenChunks[c].length; i++) {
        const pt = tokenChunks[c][i] as any;
        const mapped = mapExpoTicketToDeliveryStatus(tickets[i]);
        const idempKey = buildExpoDeliveryIdempotencyKey(String(event.id), userId, String(pt.id));

        await admin.from('notification_deliveries').upsert(
          {
            outbox_event_id: event.id,
            user_id: userId,
            channel: 'PUSH',
            recipient_address: pt.expo_token,
            provider: 'EXPO',
            status: mapped.status,
            idempotency_key: idempKey,
            provider_message_id: mapped.providerMessageId,
            error_code: mapped.errorCode,
            error_message: mapped.errorMessage,
            last_attempt_at: nowIso,
            provider_response: tickets[i] || {},
          },
          { onConflict: 'idempotency_key' },
        );

        if (mapped.status === 'PROVIDER_ACCEPTED') sentCount += 1;
        if (mapped.revokeToken) {
          await admin.rpc('revoke_push_token', { p_token: pt.expo_token });
        }
      }
    } catch (pushErr) {
      console.error('[PUSH] Failed dispatching Expo push chunk:', pushErr);
    }
  }

  return sentCount;
}
