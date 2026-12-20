export interface PinnedDeliveryLocation {
  latitude: number;
  longitude: number;
  landmark?: string;
}

export const DAR_ES_SALAAM_DEFAULT_COORDS: PinnedDeliveryLocation = {
  latitude: -6.7924,
  longitude: 39.2083,
};

/**
 * Formats a pin + optional landmark into a clean address string when saving or updating checkout.
 */
export function buildPinnedAddressLabel(baseAddress: string, landmark?: string): string {
  const trimmedBase = (baseAddress || '').trim();
  const trimmedLandmark = (landmark || '').trim();
  if (!trimmedLandmark) return trimmedBase;
  if (!trimmedBase) return trimmedLandmark;
  if (trimmedBase.toLowerCase().includes(trimmedLandmark.toLowerCase())) {
    return trimmedBase;
  }
  return `${trimmedBase} (${trimmedLandmark})`;
}

/**
 * Resolves which coordinates should be sent to DeliveryQuoteApi:
 * an explicitly dragged/saved checkout pin always overrides raw GPS/saved address coordinates.
 */
export function resolveQuoteCoordinates(params: {
  pinnedCoords?: { latitude: number; longitude: number } | null;
  fallbackCoords?: { latitude: number; longitude: number } | null;
}): { latitude: number; longitude: number } | null {
  if (
    params.pinnedCoords &&
    Number.isFinite(params.pinnedCoords.latitude) &&
    Number.isFinite(params.pinnedCoords.longitude)
  ) {
    return {
      latitude: params.pinnedCoords.latitude,
      longitude: params.pinnedCoords.longitude,
    };
  }
  if (
    params.fallbackCoords &&
    Number.isFinite(params.fallbackCoords.latitude) &&
    Number.isFinite(params.fallbackCoords.longitude)
  ) {
    return {
      latitude: params.fallbackCoords.latitude,
      longitude: params.fallbackCoords.longitude,
    };
  }
  return null;
}
