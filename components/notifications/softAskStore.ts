export interface SoftAskPayload {
  orderNumber?: string;
  restaurantName?: string;
  amountTzs?: number;
  etaWindowText?: string;
}

type SoftAskListener = (_payload: SoftAskPayload | null) => void;

const listeners = new Set<SoftAskListener>();
let pendingPayload: SoftAskPayload | null = null;

export function subscribeSoftAsk(listener: SoftAskListener): () => void {
  listeners.add(listener);
  if (pendingPayload) listener(pendingPayload);
  return () => {
    listeners.delete(listener);
  };
}

export function openSoftAskSheet(payload: SoftAskPayload): void {
  pendingPayload = payload;
  for (const fn of listeners) fn(pendingPayload);
}

export function closeSoftAskSheet(): void {
  pendingPayload = null;
  for (const fn of listeners) fn(null);
}
