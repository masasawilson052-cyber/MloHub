import webpush from 'npm:web-push@3.6.7';

export interface StoredWebPushSub {
  id: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface WebPushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  renotify?: boolean;
  eventType?: string;
  requireInteraction?: boolean;
}

export interface WebPushSendResult {
  ok: boolean;
  skipped?: boolean;
  gone?: boolean;
  statusCode?: number;
  error?: string;
}

export function isWebPushConfigured(): boolean {
  const pub = (Deno.env.get('VAPID_PUBLIC_KEY') || '').trim();
  const priv = (Deno.env.get('VAPID_PRIVATE_KEY') || '').trim();
  return pub.length > 20 && priv.length > 15;
}

let vapidConfigured = false;

export async function sendWebPush(
  sub: StoredWebPushSub,
  payload: WebPushPayload
): Promise<WebPushSendResult> {
  if (!isWebPushConfigured()) {
    return { ok: false, skipped: true, error: 'NOT_CONFIGURED' };
  }

  if (!vapidConfigured) {
    const subject = (Deno.env.get('VAPID_SUBJECT') || 'mailto:support@mlohub.co.tz').trim();
    webpush.setVapidDetails(
      subject,
      (Deno.env.get('VAPID_PUBLIC_KEY') || '').trim(),
      (Deno.env.get('VAPID_PRIVATE_KEY') || '').trim()
    );
    vapidConfigured = true;
  }

  try {
    const res = await webpush.sendNotification(
      {
        endpoint: sub.endpoint,
        keys: sub.keys,
      },
      JSON.stringify(payload),
      { TTL: 300 }
    );
    return { ok: true, statusCode: res?.statusCode || 201 };
  } catch (err: any) {
    const statusCode = Number(err?.statusCode || 0);
    const gone = statusCode === 404 || statusCode === 410;
    return {
      ok: false,
      gone,
      statusCode,
      error: err?.message || 'Web push dispatch failed',
    };
  }
}
