import { CLIENT_EVENT_MAP } from '../../config/analyticsEvents';

export const ANALYTICS_QUEUE_KEY = '@mlohub_analytics_queue';
export const ANALYTICS_CONSENT_KEY = '@mlohub_analytics_consent';
export const ANALYTICS_DEVICE_KEY = '@mlohub_analytics_device_hash';
export const MAX_QUEUE_SIZE = 200;
export const BATCH_SIZE = 20;
export const FLUSH_INTERVAL_MS = 10_000;
export const MAX_EVENT_AGE_MS = 24 * 60 * 60 * 1000;

export interface QueuedAnalyticsEvent {
  event_name: string;
  occurred_at: string;
  session_id: string;
  device_hash: string;
  app_variant: string;
  app_version: string;
  update_id?: string | null;
  platform: string;
  route?: string;
  lang: string;
  network?: string;
  restaurant_id?: string | null;
  order_id?: string | null;
  props: Record<string, unknown>;
}

export interface AnalyticsStorage {
  getItem: (_key: string) => Promise<string | null>;
  setItem: (_key: string, _val: string) => Promise<void>;
  removeItem?: (_key: string) => Promise<void>;
}

export interface AnalyticsTrackerDeps {
  storage: AnalyticsStorage;
  sendBatch: (_events: QueuedAnalyticsEvent[]) => Promise<boolean>;
  sendBeaconBatch?: (_events: QueuedAnalyticsEvent[]) => boolean;
  now?: () => number;
  getContext?: () => {
    sessionId: string;
    deviceHash: string;
    appVariant: string;
    appVersion: string;
    updateId?: string | null;
    platform: string;
    route?: string;
    lang: string;
    network?: string;
  };
}

export function sanitizeClientProps(
  eventName: string,
  rawProps?: Record<string, unknown>
): Record<string, unknown> {
  const allowed = CLIENT_EVENT_MAP[eventName];
  if (!allowed || !rawProps) return {};
  const out: Record<string, unknown> = {};
  for (const key of allowed) {
    if (!(key in rawProps)) continue;
    const v = rawProps[key];
    if (typeof v === 'string') {
      out[key] = v.trim().slice(0, key === 'query' ? 40 : 80);
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      out[key] = v;
    }
  }
  return out;
}

export function createAnalyticsTracker(deps: AnalyticsTrackerDeps) {
  const nowFn = deps.now || (() => Date.now());
  let queue: QueuedAnalyticsEvent[] = [];
  let hydrated = false;
  let consentEnabled = true;
  let flushing = false;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;

  const pruneOld = (items: QueuedAnalyticsEvent[]): QueuedAnalyticsEvent[] => {
    const cutoff = nowFn() - MAX_EVENT_AGE_MS;
    const fresh = items.filter((e) => {
      const ts = new Date(e.occurred_at).getTime();
      return Number.isFinite(ts) && ts >= cutoff;
    });
    if (fresh.length > MAX_QUEUE_SIZE) {
      return fresh.slice(fresh.length - MAX_QUEUE_SIZE);
    }
    return fresh;
  };

  const persist = async () => {
    try {
      await deps.storage.setItem(ANALYTICS_QUEUE_KEY, JSON.stringify(queue));
    } catch {
      // Never block app on storage errors
    }
  };

  const ensureHydrated = async () => {
    if (hydrated) return;
    hydrated = true;
    try {
      const consentRaw = await deps.storage.getItem(ANALYTICS_CONSENT_KEY);
      if (consentRaw === 'false') consentEnabled = false;
      const raw = await deps.storage.getItem(ANALYTICS_QUEUE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          queue = pruneOld([...parsed, ...queue]);
        }
      }
    } catch {
      // Ignore corrupt queue
    }
  };

  const scheduleFlush = () => {
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      void flush();
    }, FLUSH_INTERVAL_MS);
  };

  const flush = async (useBeacon = false): Promise<number> => {
    await ensureHydrated();
    if (!consentEnabled) {
      queue = [];
      await persist();
      return 0;
    }
    queue = pruneOld(queue);
    if (queue.length === 0 || flushing) return 0;

    if (useBeacon && deps.sendBeaconBatch) {
      const batch = queue.slice(0, 50);
      if (deps.sendBeaconBatch(batch)) {
        queue = queue.slice(batch.length);
        await persist();
        return batch.length;
      }
    }

    flushing = true;
    let totalSent = 0;
    try {
      while (queue.length > 0 && consentEnabled) {
        const batch = queue.slice(0, 50);
        const ok = await deps.sendBatch(batch);
        if (!ok) break;
        queue = queue.slice(batch.length);
        totalSent += batch.length;
        await persist();
      }
    } finally {
      flushing = false;
    }
    return totalSent;
  };

  const track = (
    eventName: string,
    rawProps?: Record<string, unknown>,
    overrides?: { restaurantId?: string | null; orderId?: string | null }
  ) => {
    if (!consentEnabled) return;
    if (!(eventName in CLIENT_EVENT_MAP)) return;

    const ctx = deps.getContext
      ? deps.getContext()
      : {
          sessionId: '00000000-0000-4000-8000-000000000001',
          deviceHash: 'unknown',
          appVariant: 'customer',
          appVersion: '1.0.0',
          platform: 'web',
          lang: 'en',
        };

    const item: QueuedAnalyticsEvent = {
      event_name: eventName,
      occurred_at: new Date(nowFn()).toISOString(),
      session_id: ctx.sessionId,
      device_hash: ctx.deviceHash,
      app_variant: ctx.appVariant,
      app_version: ctx.appVersion,
      update_id: ctx.updateId ?? null,
      platform: ctx.platform,
      route: ctx.route,
      lang: ctx.lang,
      network: ctx.network,
      restaurant_id: overrides?.restaurantId ?? (typeof rawProps?.restaurant_id === 'string' ? rawProps.restaurant_id : null),
      order_id: overrides?.orderId ?? null,
      props: sanitizeClientProps(eventName, rawProps),
    };

    queue = pruneOld([...queue, item]);
    void persist();

    if (queue.length >= BATCH_SIZE) {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      void flush();
    } else {
      scheduleFlush();
    }
  };

  const setConsent = async (enabled: boolean) => {
    consentEnabled = Boolean(enabled);
    try {
      await deps.storage.setItem(ANALYTICS_CONSENT_KEY, consentEnabled ? 'true' : 'false');
    } catch {
      // Ignore
    }
    if (!consentEnabled) {
      queue = [];
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      await persist();
    }
  };

  const getConsent = async (): Promise<boolean> => {
    await ensureHydrated();
    return consentEnabled;
  };

  const getQueueLength = () => queue.length;

  return {
    track,
    flush,
    setConsent,
    getConsent,
    getQueueLength,
    ensureHydrated,
  };
}
