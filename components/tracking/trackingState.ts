import { Order } from '../../types/domain';
import { CustomerDeliveryInfo } from '../../repositories/delivery.repository';
import { CustomerOrderRefundTimeline } from '../../types/moneyControl';
import { formatArrivalWindow } from '../../utils/arrivalWindow';
import { formatDarTime } from '../../utils/openingStatus';

export type TrackingViewKind =
  | 'COOKING'
  | 'ON_THE_WAY'
  | 'PICKUP_READY'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'DETAILS';

export type TrackingHeadlineKey =
  | 'trackingHeadlineWaiting'
  | 'trackingHeadlineAccepted'
  | 'trackingHeadlineCooking'
  | 'trackingHeadlinePacked'
  | 'trackingHeadlinePickupReady'
  | 'trackingHeadlineOnTheWay'
  | 'trackingHeadlineDelivered'
  | 'trackingHeadlineCancelled';

export interface TrackingStateResult {
  view: TrackingViewKind;
  isPickup: boolean;
  stageIndex: number;
  totalStages: number;
  late: boolean;
  delayReason: 'KITCHEN' | 'AUTO';
  delayMinutes: number;
  headlineKey: TrackingHeadlineKey;
  requiresHandoffCode: boolean;
  handoffCode: string | null;
  driverFirstName: string | null;
  driverPhoneMasked: string | null;
  riderOutside: boolean;
  refundStatus: CustomerOrderRefundTimeline | null;
}

const TWO_HOURS_MS = 2 * 60 * 60 * 1000;

export function resolveTrackingState(
  order: Order,
  deliveryInfo: CustomerDeliveryInfo | null = null,
  refund: CustomerOrderRefundTimeline | null = null,
  nowMs: number = Date.now()
): TrackingStateResult {
  const isPickup = order.fulfillmentType !== 'Delivery';
  const totalStages = isPickup ? 4 : 5;

  const late = Boolean(order.delayedAt || (order.lateNotifiedCount ?? 0) > 0);
  const delayReason: 'KITCHEN' | 'AUTO' = order.delayedAt ? 'KITCHEN' : 'AUTO';
  const delayMinutes =
    order.delayMinutes && order.delayMinutes > 0
      ? order.delayMinutes
      : Math.max(10, (order.lateNotifiedCount ?? 1) * 10);

  const requiresHandoffCode = Boolean(
    !isPickup && deliveryInfo?.requiresHandoffCode && deliveryInfo?.handoffCode
  );
  const handoffCode = requiresHandoffCode ? deliveryInfo?.handoffCode ?? null : null;
  const driverFirstName = deliveryInfo?.driverFirstName ?? null;
  const driverPhoneMasked = deliveryInfo?.driverPhoneMasked ?? null;
  const riderOutside = Boolean(!isPickup && deliveryInfo?.deliveryArrivedAt);

  const isFinishedStatus =
    order.status === 'COMPLETED' ||
    order.status === 'CANCELLED' ||
    order.status === 'REJECTED';

  if (isFinishedStatus) {
    const finishedIso = order.completedAt || order.cancelledAt || order.updatedAt;
    const finishedMs = finishedIso ? new Date(finishedIso).getTime() : NaN;
    const isOldFinished = Number.isFinite(finishedMs) && nowMs - finishedMs > TWO_HOURS_MS;

    if (isOldFinished) {
      return {
        view: 'DETAILS',
        isPickup,
        stageIndex: totalStages - 1,
        totalStages,
        late: false,
        delayReason,
        delayMinutes,
        headlineKey:
          order.status === 'COMPLETED'
            ? 'trackingHeadlineDelivered'
            : 'trackingHeadlineCancelled',
        requiresHandoffCode: false,
        handoffCode: null,
        driverFirstName,
        driverPhoneMasked,
        riderOutside: false,
        refundStatus: refund,
      };
    }

    if (order.status === 'COMPLETED') {
      return {
        view: 'DELIVERED',
        isPickup,
        stageIndex: totalStages - 1,
        totalStages,
        late: false,
        delayReason,
        delayMinutes,
        headlineKey: 'trackingHeadlineDelivered',
        requiresHandoffCode: false,
        handoffCode: null,
        driverFirstName,
        driverPhoneMasked,
        riderOutside: false,
        refundStatus: null,
      };
    }

    return {
      view: 'CANCELLED',
      isPickup,
      stageIndex: 0,
      totalStages,
      late: false,
      delayReason,
      delayMinutes,
      headlineKey: 'trackingHeadlineCancelled',
      requiresHandoffCode: false,
      handoffCode: null,
      driverFirstName,
      driverPhoneMasked,
      riderOutside: false,
      refundStatus: refund,
    };
  }

  if (order.status === 'OUT_FOR_DELIVERY') {
    return {
      view: 'ON_THE_WAY',
      isPickup: false,
      stageIndex: 3,
      totalStages: 5,
      late,
      delayReason,
      delayMinutes,
      headlineKey: 'trackingHeadlineOnTheWay',
      requiresHandoffCode,
      handoffCode,
      driverFirstName,
      driverPhoneMasked,
      riderOutside,
      refundStatus: null,
    };
  }

  if (order.status === 'READY' && isPickup) {
    return {
      view: 'PICKUP_READY',
      isPickup: true,
      stageIndex: 3,
      totalStages: 4,
      late,
      delayReason,
      delayMinutes,
      headlineKey: 'trackingHeadlinePickupReady',
      requiresHandoffCode: Boolean(deliveryInfo?.requiresHandoffCode && deliveryInfo?.handoffCode),
      handoffCode:
        deliveryInfo?.requiresHandoffCode && deliveryInfo?.handoffCode
          ? deliveryInfo.handoffCode
          : null,
      driverFirstName: null,
      driverPhoneMasked: null,
      riderOutside: false,
      refundStatus: null,
    };
  }

  let stageIndex = 0;
  let headlineKey: TrackingHeadlineKey = 'trackingHeadlineWaiting';
  if (order.status === 'ACCEPTED') {
    stageIndex = 1;
    headlineKey = 'trackingHeadlineAccepted';
  } else if (order.status === 'PREPARING') {
    stageIndex = 2;
    headlineKey = 'trackingHeadlineCooking';
  } else if (order.status === 'READY') {
    stageIndex = 2;
    headlineKey = 'trackingHeadlinePacked';
  }

  return {
    view: 'COOKING',
    isPickup,
    stageIndex,
    totalStages,
    late,
    delayReason,
    delayMinutes,
    headlineKey,
    requiresHandoffCode: Boolean(deliveryInfo?.requiresHandoffCode),
    handoffCode: null,
    driverFirstName: null,
    driverPhoneMasked: null,
    riderOutside: false,
    refundStatus: null,
  };
}

export function formatCountdownMinutes(
  etaWindowToIso: string | undefined,
  nowMs: number = Date.now()
): { minutesLeft: number; isAnyMinuteNow: boolean } {
  if (!etaWindowToIso) {
    return { minutesLeft: 0, isAnyMinuteNow: true };
  }
  const targetMs = new Date(etaWindowToIso).getTime();
  if (!Number.isFinite(targetMs)) {
    return { minutesLeft: 0, isAnyMinuteNow: true };
  }
  const diffMin = Math.ceil((targetMs - nowMs) / 60000);
  if (diffMin <= 0) {
    return { minutesLeft: 0, isAnyMinuteNow: true };
  }
  return { minutesLeft: diffMin, isAnyMinuteNow: false };
}

export function formatDeliveredTiming(
  completedAtIso: string | undefined,
  etaWindowToIso: string | undefined
): { status: 'EARLY' | 'ON_TIME' | 'LATE'; minutes: number } {
  if (!completedAtIso || !etaWindowToIso) {
    return { status: 'ON_TIME', minutes: 0 };
  }
  const completedMs = new Date(completedAtIso).getTime();
  const targetMs = new Date(etaWindowToIso).getTime();
  if (!Number.isFinite(completedMs) || !Number.isFinite(targetMs)) {
    return { status: 'ON_TIME', minutes: 0 };
  }
  const diffMinutes = Math.round((completedMs - targetMs) / 60000);
  if (Math.abs(diffMinutes) <= 2) {
    return { status: 'ON_TIME', minutes: 0 };
  }
  if (diffMinutes < -2) {
    return { status: 'EARLY', minutes: Math.abs(diffMinutes) };
  }
  return { status: 'LATE', minutes: diffMinutes };
}

function shiftIsoMinutes(iso: string | undefined, deltaMinutes: number): string | undefined {
  if (!iso) return undefined;
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return undefined;
  return new Date(ms + deltaMinutes * 60000).toISOString();
}

export function formatWindowDisplay(
  order: Order,
  delayMinutes: number = 0,
  isLate: boolean = false
): {
  windowText: string;
  latestTime: string;
  previousWindowText: string | null;
} {
  const fromIso = order.etaWindowFrom || order.promisedAt || order.estimatedReadyAt;
  const toIso = order.etaWindowTo || order.promisedAt || order.estimatedReadyAt;

  const windowText =
    (order.etaWindowFrom && order.etaWindowTo
      ? formatArrivalWindow(order.etaWindowFrom, order.etaWindowTo)
      : null) ||
    formatDarTime(toIso) ||
    '—';

  const latestTime = formatDarTime(toIso) || formatDarTime(fromIso) || '—';

  let previousWindowText: string | null = null;
  if (isLate && delayMinutes > 0 && order.etaWindowFrom && order.etaWindowTo) {
    const prevFrom = shiftIsoMinutes(order.etaWindowFrom, -delayMinutes);
    const prevTo = shiftIsoMinutes(order.etaWindowTo, -delayMinutes);
    if (prevFrom && prevTo) {
      previousWindowText = formatArrivalWindow(prevFrom, prevTo);
    }
  }

  return { windowText, latestTime, previousWindowText };
}

export function computeItemsSummary(order: Order): string {
  const items = order.items || [];
  if (items.length === 0) return '';
  return items
    .map((item) =>
      item.quantity > 1
        ? `${item.itemNameSnapshot} ×${item.quantity}`
        : item.itemNameSnapshot
    )
    .join(', ');
}

export function sanitizeTrackingPayload<T extends Record<string, unknown>>(payload: T): T {
  const clone: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (k === 'handoffCode' || k === 'handoff_code') continue;
    clone[k] = v;
  }
  return clone as T;
}

export function buildTrackingShareMessage(order: Order): string {
  return `Order #${order.orderNumber} (${order.restaurantName || 'MloHub'})`;
}
