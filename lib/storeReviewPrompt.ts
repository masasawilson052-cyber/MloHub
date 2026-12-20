export const REVIEW_PROMPT_COOLDOWN_MS = 90 * 24 * 60 * 60 * 1000;
export const REVIEW_PROMPT_STORAGE_KEY = '@mlohub_last_store_review_ms';

export function shouldPromptForStoreReview(params: {
  completedOrderCount: number;
  hasOpenIssue: boolean;
  lastPromptedAtMs: number | null;
  nowMs?: number;
}): boolean {
  if (params.completedOrderCount < 3) return false;
  if (params.hasOpenIssue) return false;
  const nowMs = params.nowMs ?? Date.now();
  if (
    params.lastPromptedAtMs != null &&
    Number.isFinite(params.lastPromptedAtMs) &&
    nowMs - params.lastPromptedAtMs < REVIEW_PROMPT_COOLDOWN_MS
  ) {
    return false;
  }
  return true;
}

export async function maybeRequestStoreReview(params: {
  completedOrderCount: number;
  hasOpenIssue: boolean;
  storage: {
    getItem: (_k: string) => Promise<string | null>;
    setItem: (_k: string, _v: string) => Promise<void>;
  };
  nowMs?: number;
}): Promise<boolean> {
  const nowMs = params.nowMs ?? Date.now();
  const raw = await params.storage.getItem(REVIEW_PROMPT_STORAGE_KEY).catch(() => null);
  const lastPromptedAtMs = raw ? Number(raw) : null;

  if (
    !shouldPromptForStoreReview({
      completedOrderCount: params.completedOrderCount,
      hasOpenIssue: params.hasOpenIssue,
      lastPromptedAtMs,
      nowMs,
    })
  ) {
    return false;
  }

  try {
    const StoreReview = require('expo-store-review');
    if (typeof StoreReview?.isAvailableAsync === 'function' && (await StoreReview.isAvailableAsync())) {
      await StoreReview.requestReview();
      await params.storage.setItem(REVIEW_PROMPT_STORAGE_KEY, String(nowMs)).catch(() => {});
      return true;
    }
  } catch {
    // Ignore on web or unsupported devices
  }
  return false;
}

export function checkAndRequestCompletedOrderReview(params: {
  isAuthenticated: boolean;
  activeOrders: Array<{ id?: string; status?: string; hasOpenIssue?: boolean; disputeStatus?: string }>;
  pastOrders: Array<{ id?: string; status?: string }>;
  storage: { getItem: (_key: string) => Promise<string | null>; setItem: (_key: string, _val: string) => Promise<void> };
}): void {
  if (!params.isAuthenticated || params.pastOrders.length < 3) return;
  const completedOrderCount = params.pastOrders.filter((o) => o.status === 'COMPLETED').length;
  const hasOpenIssue = params.activeOrders.some((o) => Boolean(o.hasOpenIssue || o.disputeStatus === 'OPEN'));
  if (completedOrderCount >= 3 && !hasOpenIssue) {
    void maybeRequestStoreReview({ completedOrderCount, hasOpenIssue, storage: params.storage });
  }
}
