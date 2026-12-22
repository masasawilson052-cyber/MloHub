export const SMS_ALLOWED_ORDER_EVENTS = new Set([
  'ORDER_ACCEPTED',
  'ORDER_OUT_FOR_DELIVERY',
  'ORDER_DELAYED',
  'ORDER_CANCELLED',
  'ORDER_REJECTED',
  'ORDER_READY',
]);

export const WEB_RENOTIFY_ORDER_EVENTS = new Set([
  'ORDER_OUT_FOR_DELIVERY',
  'ORDER_DELIVERY_ARRIVED',
  'ORDER_DELAYED',
  'ORDER_CANCELLED',
  'ORDER_REJECTED',
]);

export interface OutboxNotificationMeta {
  tag?: string;
  collapseId?: string;
  threadId?: string;
  categoryId?: string;
  ttl?: number;
  channelIdOverride?: string;
  priorityOverride?: 'default' | 'high';
  webRenotify: boolean;
}

export function buildOrderNotificationMetadata(
  eventType: string,
  aggregateId: string | null | undefined,
  category?: string
): OutboxNotificationMeta {
  const id = String(aggregateId || '').trim();
  if (eventType === 'PAYMENT_INITIATED') {
    return {
      tag: id ? `pay-${id}` : undefined,
      ttl: 120,
      webRenotify: true,
    };
  }
  if (eventType === 'PROMOTIONAL_CAMPAIGN' || category === 'PROMOTION') {
    return {
      channelIdOverride: 'promotions',
      priorityOverride: 'default',
      webRenotify: false,
    };
  }
  if (category === 'ORDER' || eventType.startsWith('ORDER_')) {
    const orderTag = id ? `order-${id}` : undefined;
    const categoryId =
      eventType === 'ORDER_OUT_FOR_DELIVERY' || eventType === 'ORDER_DELIVERY_ARRIVED'
        ? 'order_on_the_way'
        : 'order_update';
    return {
      tag: orderTag,
      collapseId: orderTag,
      threadId: orderTag,
      categoryId,
      webRenotify: WEB_RENOTIFY_ORDER_EVENTS.has(eventType),
    };
  }
  return { webRenotify: false };
}

export function shouldSendCustomerPush(
  eventType: string,
  diningOption?: string | null
): boolean {
  if (eventType === 'ORDER_CREATED') return false;
  if (eventType === 'ORDER_READY') {
    const d = String(diningOption || 'Delivery');
    return d === 'Takeaway' || d === 'Dine-In' || d === 'Pickup';
  }
  return true;
}

export function shouldSendOrderSms(args: {
  eventType: string;
  smsUpdatesEnabled: boolean;
  diningOption?: string | null;
  hasActiveCustomerPushToken: boolean;
  pushEnabled: boolean;
  orderUpdatesChannel: 'APP' | 'SMS';
  recentPushFailed: boolean;
}): boolean {
  if (!args.smsUpdatesEnabled) return false;
  if (!SMS_ALLOWED_ORDER_EVENTS.has(args.eventType)) return false;
  if (args.eventType === 'ORDER_READY') {
    const d = String(args.diningOption || 'Delivery');
    if (d !== 'Takeaway' && d !== 'Dine-In' && d !== 'Pickup') return false;
  }
  return (
    !args.hasActiveCustomerPushToken ||
    !args.pushEnabled ||
    args.orderUpdatesChannel === 'SMS' ||
    args.recentPushFailed
  );
}

export function resolveRestaurantShortName(
  shortName?: string | null,
  fullName?: string | null
): string {
  const s = (shortName || '').trim();
  if (s) return s.slice(0, 24);
  const f = (fullName || 'MloHub').trim();
  return f.slice(0, 18);
}

export function hasHandoffCodeLeak(
  handoffCode: string | null | undefined,
  rendered: { title?: string; body?: string; data?: Record<string, unknown> }
): boolean {
  const code = String(handoffCode || '').trim();
  if (!code) return false;
  if (rendered.title && rendered.title.includes(code)) return true;
  if (rendered.body && rendered.body.includes(code)) return true;
  if (rendered.data) {
    if ('handoff_code' in rendered.data || 'handoffCode' in rendered.data) return true;
    if (JSON.stringify(rendered.data).includes(code)) return true;
  }
  return false;
}
