import { getActiveOrderNumber } from '../../utils/activeOrderScreen';

export interface InAppBannerEvent {
  id: string;
  orderNumber: string;
  title: string;
  restaurantName: string;
  stage?: string;
}

type BannerListener = (_event: InAppBannerEvent | null) => void;

let currentBanner: InAppBannerEvent | null = null;
const listeners = new Set<BannerListener>();

export function subscribeInAppBanner(listener: BannerListener): () => void {
  listeners.add(listener);
  listener(currentBanner);
  return () => {
    listeners.delete(listener);
  };
}

function notify(): void {
  for (const fn of listeners) {
    fn(currentBanner);
  }
}

export function dismissInAppBanner(): void {
  currentBanner = null;
  notify();
}

export function shouldEmitInAppBanner(params: {
  category?: string;
  orderNumber?: string | null;
  activeOrderNumber?: string | null;
}): boolean {
  // Offers never interrupt inside the app
  if (params.category === 'offer' || params.category === 'promotion') {
    return false;
  }
  const cleanOrder = params.orderNumber ? String(params.orderNumber).replace(/^#/, '').trim() : '';
  if (!cleanOrder) return false;
  const active = params.activeOrderNumber ?? getActiveOrderNumber();
  if (active && active === cleanOrder) {
    return false;
  }
  return true;
}

export function emitInAppBanner(params: {
  id: string;
  category?: string;
  orderNumber?: string | null;
  title: string;
  restaurantName?: string;
  stage?: string;
  activeOrderNumber?: string | null;
}): boolean {
  if (!shouldEmitInAppBanner(params)) {
    return false;
  }
  const cleanOrder = String(params.orderNumber).replace(/^#/, '').trim();
  // Stacked: new banner for same or newer order replaces current one
  currentBanner = {
    id: params.id,
    orderNumber: cleanOrder,
    title: params.title,
    restaurantName: params.restaurantName || 'MloHub',
    stage: params.stage,
  };
  notify();
  return true;
}
