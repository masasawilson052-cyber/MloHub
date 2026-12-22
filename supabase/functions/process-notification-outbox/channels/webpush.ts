import { sendWebPush } from '../../_shared/webPush.ts';
import { buildOrderNotificationMetadata } from '../ui15Logic.ts';

export async function dispatchWebPushForRecipient(params: {
  admin: any;
  event: Record<string, any>;
  userId: string;
  title: string;
  body: string;
  targetUrl: string;
}) {
  const { admin, event, userId, title, body, targetUrl } = params;
  const { data: webSubs } = await admin
    .from('web_push_subscriptions')
    .select('id, endpoint, keys')
    .eq('user_id', userId);

  const isKitchenAlert = event.event_type === 'RESTAURANT_NEW_PAID_ORDER';
  const meta = buildOrderNotificationMetadata(String(event.event_type || ''), event.aggregate_id, event.category);
  for (const ws of webSubs || []) {
    const res = await sendWebPush(ws as any, {
      title,
      body,
      url: targetUrl,
      tag: meta.tag || `${event.event_type}:${event.aggregate_id || event.id}`,
      renotify: meta.webRenotify,
      eventType: event.event_type,
      requireInteraction: isKitchenAlert,
    });
    if (res.gone) {
      await admin.from('web_push_subscriptions').delete().eq('id', ws.id);
    }
  }
}
