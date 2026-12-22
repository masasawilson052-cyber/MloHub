import { Order } from '../../../types/domain';

export type HistoryActionKind =
  | 'REORDER'
  | 'RECEIPT'
  | 'RATE_IT'
  | 'ORDER_AGAIN'
  | 'SEE_REFUND';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export function resolveHistoryActions(
  order: Order,
  options: {
    nowMs?: number;
    isRated?: boolean;
  } = {}
): HistoryActionKind[] {
  const nowMs = options.nowMs ?? Date.now();
  const isRated = Boolean(options.isRated);

  if (order.status === 'CANCELLED' || order.status === 'REJECTED') {
    const hasRefund =
      order.paymentStatus === 'SUCCESS' || order.paymentStatus === 'REFUNDED';
    return hasRefund ? ['ORDER_AGAIN', 'SEE_REFUND'] : ['ORDER_AGAIN'];
  }

  if (order.status === 'COMPLETED') {
    if (isRated) {
      return ['REORDER', 'RECEIPT'];
    }
    const completedMs = new Date(order.completedAt || order.updatedAt).getTime();
    const within7Days = Number.isFinite(completedMs) && nowMs - completedMs <= SEVEN_DAYS_MS;
    return within7Days ? ['REORDER', 'RATE_IT'] : ['REORDER', 'RECEIPT'];
  }

  return ['RECEIPT'];
}
