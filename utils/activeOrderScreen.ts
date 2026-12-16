let activeOrderNumber: string | null = null;
const listeners = new Set<(orderNumber: string) => void>();

export function setActiveOrderNumber(orderNumber: string | null): void {
  activeOrderNumber = orderNumber ? String(orderNumber).replace(/^#/, '') : null;
}

export function getActiveOrderNumber(): string | null {
  return activeOrderNumber;
}

export function subscribeActiveOrderRefresh(cb: (orderNumber: string) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function notifyActiveOrderRefresh(orderNumber: string): void {
  const clean = String(orderNumber).replace(/^#/, '');
  for (const cb of listeners) {
    try {
      cb(clean);
    } catch {
      // ignore listener errors
    }
  }
}
