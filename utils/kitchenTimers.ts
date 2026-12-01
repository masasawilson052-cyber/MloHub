import { Order, RestaurantBranch } from '../types/domain';

export type KitchenTimerCategory = 'NORMAL' | 'ATTENTION' | 'LATE';

export interface HonestKitchenTimerState {
  category: KitchenTimerCategory;
  remainingSeconds: number; // positive = remaining, negative = overdue
  isOverdue: boolean;
  formattedCountdown: string; // e.g. "12:34" or "+02:15"
}

export const HONEST_READY_MIN_SECONDS = 180; // 3 minutes after accepting

function formatMmSs(absSeconds: number): string {
  const safe = Math.max(0, Math.floor(absSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Computes honest kitchen timer state strictly from estimated_ready_at:
 * - Green (NORMAL): > 3 minutes remaining (> 180s)
 * - Amber (ATTENTION): last 3 minutes (0 < remaining <= 180s)
 * - Red (LATE): past estimated_ready_at (remaining <= 0)
 */
export function getHonestKitchenTimer(
  order: Pick<Order, 'estimatedReadyAt' | 'createdAt' | 'estimatedPrepMinutes'>,
  currentTime: number = Date.now()
): HonestKitchenTimerState {
  const targetMs = order.estimatedReadyAt
    ? new Date(order.estimatedReadyAt).getTime()
    : new Date(order.createdAt).getTime() + (order.estimatedPrepMinutes || 20) * 60 * 1000;

  const remainingSeconds = Math.floor((targetMs - currentTime) / 1000);
  const isOverdue = remainingSeconds <= 0;

  let category: KitchenTimerCategory = 'NORMAL';
  if (remainingSeconds <= 0) {
    category = 'LATE';
  } else if (remainingSeconds <= 180) {
    category = 'ATTENTION';
  }

  return {
    category,
    remainingSeconds,
    isOverdue,
    formattedCountdown: isOverdue
      ? `+${formatMmSs(Math.abs(remainingSeconds))}`
      : formatMmSs(remainingSeconds),
  };
}

/**
 * Returns remaining seconds before an order is eligible to be marked READY
 * (3 minutes after acceptedAt). Returns 0 once eligible, or 180 if unaccepted.
 */
export function getReadyUnlockRemainingSeconds(
  acceptedAt?: string | null,
  currentTime: number = Date.now()
): number {
  if (!acceptedAt) return HONEST_READY_MIN_SECONDS;
  const acceptedMs = new Date(acceptedAt).getTime();
  if (!Number.isFinite(acceptedMs)) return HONEST_READY_MIN_SECONDS;
  const elapsedSec = Math.floor((currentTime - acceptedMs) / 1000);
  return Math.max(0, HONEST_READY_MIN_SECONDS - elapsedSec);
}

/**
 * Returns active busy delay minutes (0 if not BUSY or busyUntil has already passed).
 */
export function getActiveBusyDelayMinutes(
  branch?: Pick<RestaurantBranch, 'operationalMode' | 'busyDelayMinutes' | 'busyUntil'> | null,
  currentTime: number = Date.now()
): number {
  if (!branch || branch.operationalMode !== 'BUSY') return 0;
  if (branch.busyUntil) {
    const untilMs = new Date(branch.busyUntil).getTime();
    if (Number.isFinite(untilMs) && untilMs <= currentTime) {
      return 0;
    }
  }
  return Math.max(0, branch.busyDelayMinutes || 0);
}

/**
 * Returns remaining minutes before Busy mode turns off automatically.
 */
export function getBusyRemainingMinutes(
  branch?: Pick<RestaurantBranch, 'operationalMode' | 'busyUntil'> | null,
  currentTime: number = Date.now()
): number {
  if (!branch || branch.operationalMode !== 'BUSY' || !branch.busyUntil) return 0;
  const untilMs = new Date(branch.busyUntil).getTime();
  if (!Number.isFinite(untilMs) || untilMs <= currentTime) return 0;
  return Math.ceil((untilMs - currentTime) / 60000);
}

/**
 * Default prep minutes = clamp(base_prep_minutes + active_busy_delay, min_prep_minutes, max_prep_minutes).
 */
export function computeDefaultPrepMinutes(
  branch?: Pick<
    RestaurantBranch,
    'basePrepMinutes' | 'minPrepMinutes' | 'maxPrepMinutes' | 'operationalMode' | 'busyDelayMinutes' | 'busyUntil'
  > | null,
  currentTime: number = Date.now()
): number {
  const base = branch?.basePrepMinutes ?? 20;
  const min = branch?.minPrepMinutes ?? 10;
  const max = branch?.maxPrepMinutes ?? 60;
  const busyDelay = getActiveBusyDelayMinutes(branch, currentTime);
  const raw = base + busyDelay;
  return Math.min(Math.max(raw, min), max);
}

/**
 * Categorizes kitchen timer status: uses estimated_ready_at when present,
 * falling back to legacy createdAt thresholds only when estimatedReadyAt is absent.
 */
export function getKitchenTimerCategory(
  order: Pick<Order, 'createdAt'> & Partial<Pick<Order, 'estimatedReadyAt'>>,
  currentTime: number = Date.now()
): KitchenTimerCategory {
  if (order.estimatedReadyAt) {
    return getHonestKitchenTimer(order, currentTime).category;
  }
  const createdAtMs = new Date(order.createdAt).getTime();
  const elapsedMinutes = Math.max(0, Math.floor((currentTime - createdAtMs) / (1000 * 60)));
  if (elapsedMinutes < 15) return 'NORMAL';
  if (elapsedMinutes < 30) return 'ATTENTION';
  return 'LATE';
}

export function isKitchenOrderLate(
  order: Pick<Order, 'createdAt' | 'status'> & Partial<Pick<Order, 'estimatedReadyAt'>>,
  currentTime: number = Date.now()
): boolean {
  if (order.status !== 'ACCEPTED' && order.status !== 'PREPARING') return false;
  return getKitchenTimerCategory(order, currentTime) === 'LATE';
}
