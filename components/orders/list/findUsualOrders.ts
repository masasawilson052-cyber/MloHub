import { Order } from '../../../types/domain';

export interface UsualOrderCandidate {
  restaurantId: string;
  restaurantName: string;
  sampleOrder: Order;
  itemsLine: string;
  repeatCount: number;
  isClosed: boolean;
  opensAt?: string;
}

const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;

function signatureForOrder(order: Order): string {
  const items = order.items || [];
  if (items.length === 0) return '';
  // Normalize dish IDs ignoring quantity differences of +/-1 so "usual" catches repeated sets
  const ids = items
    .map((it) => it.menuItemId || it.itemNameSnapshot.trim().toLowerCase())
    .filter(Boolean)
    .sort();
  return ids.join('|');
}

export function findUsualOrders(
  orders: Order[],
  options: {
    nowMs?: number;
    closedRestaurants?: Record<string, { isClosed: boolean; opensAt?: string }>;
  } = {}
): UsualOrderCandidate[] {
  const nowMs = options.nowMs ?? Date.now();
  const completed = orders.filter((o) => o.status === 'COMPLETED');
  if (completed.length < 3) {
    return [];
  }

  const recent = completed.filter((o) => {
    const ms = new Date(o.completedAt || o.createdAt).getTime();
    return Number.isFinite(ms) && nowMs - ms <= NINETY_DAYS_MS;
  });

  const byRestAndSig = new Map<string, { count: number; latest: Order; latestMs: number }>();

  for (const order of recent) {
    const sig = signatureForOrder(order);
    if (!sig) continue;
    const key = `${order.restaurantId}::${sig}`;
    const ms = new Date(order.completedAt || order.createdAt).getTime();
    const existing = byRestAndSig.get(key);
    if (existing) {
      existing.count += 1;
      if (ms > existing.latestMs) {
        existing.latest = order;
        existing.latestMs = ms;
      }
    } else {
      byRestAndSig.set(key, { count: 1, latest: order, latestMs: ms });
    }
  }

  const bestPerRestaurant = new Map<string, { count: number; latest: Order; latestMs: number }>();
  for (const entry of byRestAndSig.values()) {
    if (entry.count < 2) continue;
    const restId = entry.latest.restaurantId;
    const prev = bestPerRestaurant.get(restId);
    if (
      !prev ||
      entry.count > prev.count ||
      (entry.count === prev.count && entry.latestMs > prev.latestMs)
    ) {
      bestPerRestaurant.set(restId, entry);
    }
  }

  return Array.from(bestPerRestaurant.values())
    .sort((a, b) => b.count - a.count || b.latestMs - a.latestMs)
    .slice(0, 5)
    .map(({ count, latest }) => {
      const closedInfo = options.closedRestaurants?.[latest.restaurantId];
      const itemsLine = (latest.items || [])
        .map((it) => (it.quantity > 1 ? `${it.quantity}× ${it.itemNameSnapshot}` : it.itemNameSnapshot))
        .join(', ');
      return {
        restaurantId: latest.restaurantId,
        restaurantName: latest.restaurantShortName || latest.restaurantName || 'Restaurant',
        sampleOrder: latest,
        itemsLine,
        repeatCount: count,
        isClosed: Boolean(closedInfo?.isClosed),
        opensAt: closedInfo?.opensAt,
      };
    });
}
