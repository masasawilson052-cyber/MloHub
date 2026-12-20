import type { AssignedDeliveryOrder } from '../repositories/delivery.repository';

export type DeliveryCardPhase =
  | 'EN_ROUTE'
  | 'ARRIVED'
  | 'ENTER_CODE'
  | 'LOCKED'
  | 'UNVERIFIED_FALLBACK';

export function resolveDeliveryCardPhase(params: {
  order: Pick<AssignedDeliveryOrder, 'deliveryArrivedAt' | 'handoffLocked'>;
  isEnteringCode: boolean;
  isUnverifiedFallback: boolean;
}): DeliveryCardPhase {
  if (params.isUnverifiedFallback) return 'UNVERIFIED_FALLBACK';
  if (params.order.handoffLocked) return 'LOCKED';
  if (params.isEnteringCode) return 'ENTER_CODE';
  if (params.order.deliveryArrivedAt) return 'ARRIVED';
  return 'EN_ROUTE';
}

export function buildGoogleMapsDirectionsUrl(params: {
  lat: number | null;
  lng: number | null;
  address: string | null;
}): string {
  if (typeof params.lat === 'number' && typeof params.lng === 'number') {
    return `https://www.google.com/maps/dir/?api=1&destination=${params.lat},${params.lng}`;
  }
  const q = encodeURIComponent(params.address || 'Dar es Salaam');
  return `https://www.google.com/maps/search/?api=1&query=${q}`;
}

export function canSubmitUnverifiedFallback(params: {
  photoUrl: string;
  note: string;
}): boolean {
  return params.photoUrl.trim().length > 0 && params.note.trim().length >= 3;
}
