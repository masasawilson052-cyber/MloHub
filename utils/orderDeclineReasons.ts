import { Order } from '../types/domain';
import { formatDarTime } from './openingStatus';

export const CANCELLATION_REASON_CODES = [
  'ITEM_SOLD_OUT',
  'KITCHEN_TOO_BUSY',
  'CLOSING_SOON',
  'OUTSIDE_DELIVERY_AREA',
  'CANNOT_FULFIL_NOTE',
  'CUSTOMER_REQUEST',
  'PAYMENT_TIMEOUT',
  'ACCEPT_TIMEOUT',
  'ADMIN',
  'OTHER',
] as const;

export type CancellationReasonCode = (typeof CANCELLATION_REASON_CODES)[number];

export const STAFF_DECLINE_REASON_CODES: CancellationReasonCode[] = [
  'ITEM_SOLD_OUT',
  'KITCHEN_TOO_BUSY',
  'CLOSING_SOON',
  'OUTSIDE_DELIVERY_AREA',
  'CANNOT_FULFIL_NOTE',
  'OTHER',
];

export const REMINDER_QUICK_REPLY_CODES = [
  'COOKING_5_MIN',
  'READY_COMING_NOW',
  'SORRY_SMALL_DELAY',
] as const;

export type ReminderQuickReplyCode = (typeof REMINDER_QUICK_REPLY_CODES)[number];

/**
 * Infers a coded reason when legacy text was passed (backward compatibility).
 */
export function inferDeclineReasonCode(
  code?: string | null,
  freeText?: string | null
): CancellationReasonCode {
  if (code) {
    const upper = code.trim().toUpperCase();
    if ((CANCELLATION_REASON_CODES as readonly string[]).includes(upper)) {
      return upper as CancellationReasonCode;
    }
  }
  const lower = (freeText || '').toLowerCase();
  if (lower.includes('sold out') || lower.includes('kimeisha')) return 'ITEM_SOLD_OUT';
  if (lower.includes('busy') || lower.includes('shughuli')) return 'KITCHEN_TOO_BUSY';
  if (lower.includes('closing') || lower.includes('kufunga')) return 'CLOSING_SOON';
  if (lower.includes('outside') || lower.includes('nje ya')) return 'OUTSIDE_DELIVERY_AREA';
  if (lower.includes('note') || lower.includes('maelezo')) return 'CANNOT_FULFIL_NOTE';
  if (lower.includes('not_accepted_in_time') || lower.includes('timeout')) return 'ACCEPT_TIMEOUT';
  return 'OTHER';
}

/**
 * Returns a 10-minute honest time window (start = target - 5m or target, end = target + 10m)
 * formatted in Dar es Salaam time, e.g. { start: "12:40", end: "12:50" }.
 */
export function formatHonestTimeWindow(isoTarget?: string | null): {
  start: string;
  end: string;
} | null {
  if (!isoTarget) return null;
  const ms = new Date(isoTarget).getTime();
  if (!Number.isFinite(ms)) return null;
  const startIso = new Date(ms).toISOString();
  const endIso = new Date(ms + 10 * 60 * 1000).toISOString();
  const start = formatDarTime(startIso);
  const end = formatDarTime(endIso);
  if (!start || !end) return null;
  return { start, end };
}

/**
 * Determines whether the "Remind restaurant" button should be shown & enabled.
 * Shown when:
 * - PENDING and waiting >= 5 minutes, OR
 * - ACCEPTED / PREPARING and past honest ready time (estimatedReadyAt || promisedAt)
 * Max 3 reminders per order, at least 5 minutes apart.
 */
export function getReminderEligibility(
  order: Order,
  nowMs: number = Date.now()
): {
  visible: boolean;
  canSend: boolean;
  reason?: 'LIMIT_REACHED' | 'COOLDOWN';
  cooldownMinutes?: number;
  count: number;
} {
  const count = order.reminderCount || 0;
  let eligibleStage = false;

  if (order.status === 'PENDING') {
    const createdMs = order.createdAt ? new Date(order.createdAt).getTime() : 0;
    if (createdMs > 0 && nowMs - createdMs >= 5 * 60 * 1000) {
      eligibleStage = true;
    }
  } else if (order.status === 'ACCEPTED' || order.status === 'PREPARING') {
    const targetIso = order.estimatedReadyAt || order.promisedAt;
    const targetMs = targetIso ? new Date(targetIso).getTime() : 0;
    if (targetMs > 0 && nowMs >= targetMs) {
      eligibleStage = true;
    }
  }

  if (!eligibleStage) {
    return { visible: false, canSend: false, count };
  }

  if (count >= 3) {
    return { visible: true, canSend: false, reason: 'LIMIT_REACHED', count };
  }

  if (order.lastRemindedAt) {
    const lastMs = new Date(order.lastRemindedAt).getTime();
    const elapsedMs = nowMs - lastMs;
    if (elapsedMs < 5 * 60 * 1000) {
      return {
        visible: true,
        canSend: false,
        reason: 'COOLDOWN',
        cooldownMinutes: Math.max(1, Math.ceil((5 * 60 * 1000 - elapsedMs) / 60000)),
        count,
      };
    }
  }

  return { visible: true, canSend: true, count };
}

/**
 * Call button is shown ONLY after the restaurant has accepted the order
 * (never while PENDING, CANCELLED, or REJECTED) and when a branch phone exists.
 */
export function canCallRestaurantForOrder(order: Order): boolean {
  const acceptedStatuses = ['ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'];
  return (
    acceptedStatuses.includes(order.status) &&
    Boolean(order.restaurantContactPhone && order.restaurantContactPhone.trim())
  );
}
