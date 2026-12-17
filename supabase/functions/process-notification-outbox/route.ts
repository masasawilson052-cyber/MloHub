import { renderTemplate } from './render.ts';

export interface NotificationRoute {
  category: string;
  android_channel: string;
  url_template: string;
  user_can_mute: boolean;
  always_deliver: boolean;
  quiet_hours_apply: boolean;
}

export function buildTargetUrl(urlTemplate: string, payload: Record<string, unknown>): string {
  const rendered = renderTemplate(urlTemplate || '/notifications', payload);
  return rendered.startsWith('/') ? rendered : `/${rendered}`;
}

export async function getRouteFromSql(
  admin: { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> },
  cache: Map<string, NotificationRoute>,
  eventType: string,
): Promise<NotificationRoute> {
  const hit = cache.get(eventType);
  if (hit) return hit;

  const { data, error } = await admin.rpc('get_notification_route', { p_event_type: eventType });
  if (error) throw error;
  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const first = rows[0] as NotificationRoute | undefined;
  const resolved: NotificationRoute = first || {
    category: 'SYSTEM',
    android_channel: 'staff',
    url_template: '/notifications',
    user_can_mute: true,
    always_deliver: false,
    quiet_hours_apply: true,
  };
  cache.set(eventType, resolved);
  return resolved;
}
