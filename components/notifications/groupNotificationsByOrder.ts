import type { Notification } from '../../context/NotificationContext';

export interface NotificationOrderGroup {
  kind: 'ORDER_GROUP';
  key: string;
  orderNumber: string;
  restaurantName: string;
  latest: Notification;
  older: Notification[];
  hasUnread: boolean;
  latestMs: number;
}

export interface NotificationSingleItem {
  kind: 'SINGLE';
  key: string;
  notification: Notification;
  latestMs: number;
}

export type NotificationInboxEntry = NotificationOrderGroup | NotificationSingleItem;

export interface NotificationDaySection {
  key: string;
  title: string;
  entries: NotificationInboxEntry[];
}

function getDarDayKey(ms: number): string {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Dar_es_Salaam',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return fmt.format(new Date(ms));
  } catch {
    return new Date(ms + 3 * 3600 * 1000).toISOString().slice(0, 10);
  }
}

function extractOrderKey(n: Notification): string | null {
  const raw = n.data?.orderNumber ?? n.data?.order_number ?? n.data?.orderId ?? n.data?.order_id;
  if (!raw) return null;
  const cleaned = String(raw).replace(/^#/, '').trim();
  return cleaned || null;
}

export function groupNotificationsByOrder(
  notifications: Notification[],
  options: { nowMs?: number; t: (_k: string) => string }
): NotificationDaySection[] {
  const nowMs = options.nowMs ?? Date.now();
  const todayKey = getDarDayKey(nowMs);
  const yesterdayKey = getDarDayKey(nowMs - 24 * 60 * 60 * 1000);

  const sorted = [...notifications].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  const groupMap = new Map<string, NotificationOrderGroup>();
  const singles: NotificationSingleItem[] = [];

  for (const n of sorted) {
    const ms = new Date(n.createdAt).getTime();
    const safeMs = Number.isFinite(ms) ? ms : nowMs;
    const orderKey = extractOrderKey(n);

    if (orderKey && (n.category === 'order' || n.category === 'payment')) {
      const existing = groupMap.get(orderKey);
      if (existing) {
        existing.older.push(n);
        if (!n.isRead) existing.hasUnread = true;
      } else {
        groupMap.set(orderKey, {
          kind: 'ORDER_GROUP',
          key: `order:${orderKey}`,
          orderNumber: String(n.data?.orderNumber ?? orderKey).replace(/^#/, ''),
          restaurantName: n.restaurantName || 'MloHub',
          latest: n,
          older: [],
          hasUnread: !n.isRead,
          latestMs: safeMs,
        });
      }
    } else {
      singles.push({
        kind: 'SINGLE',
        key: `single:${n.id}`,
        notification: n,
        latestMs: safeMs,
      });
    }
  }

  const allEntries: NotificationInboxEntry[] = [...groupMap.values(), ...singles].sort(
    (a, b) => b.latestMs - a.latestMs
  );

  const sectionMap = new Map<string, NotificationDaySection>();
  const TEN_MIN_MS = 10 * 60 * 1000;

  for (const entry of allEntries) {
    const isNow = nowMs - entry.latestMs <= TEN_MIN_MS;
    const dayKey = getDarDayKey(entry.latestMs);
    const secKey = isNow ? 'NOW' : dayKey;

    let title = dayKey;
    if (isNow) {
      title = options.t('notifDayNow');
    } else if (dayKey === todayKey) {
      title = options.t('notifDayToday');
    } else if (dayKey === yesterdayKey) {
      title = options.t('notifDayYesterday');
    }

    const existingSec = sectionMap.get(secKey);
    if (existingSec) {
      existingSec.entries.push(entry);
    } else {
      sectionMap.set(secKey, { key: secKey, title, entries: [entry] });
    }
  }

  return Array.from(sectionMap.values());
}
