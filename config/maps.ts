/**
 * Central MapTiler configuration.
 * EXPO_PUBLIC_MAPTILER_KEY is a public browser key restricted by allowed origins in MapTiler.
 * Never read EXPO_PUBLIC_MAPTILER_KEY anywhere outside this file.
 */
export function getMapTilerKey(): string {
  return (process.env.EXPO_PUBLIC_MAPTILER_KEY || '').trim().replace(/^<|>$/g, '');
}

export function getMapTilerStyleUrl(isDark: boolean): string | null {
  const key = getMapTilerKey();
  if (!key) return null;
  const styleId = isDark ? 'streets-v2-dark' : 'streets-v2';
  return `https://api.maptiler.com/maps/${styleId}/style.json?key=${encodeURIComponent(key)}`;
}

export function getMapTilerStaticImageUrl(
  lat: number | null | undefined,
  lng: number | null | undefined,
  opts?: { width?: number; height?: number; zoom?: number; isDark?: boolean }
): string | null {
  const key = getMapTilerKey();
  if (!key || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const w = Math.max(80, Math.min(640, Math.round(opts?.width ?? 160)));
  const h = Math.max(80, Math.min(640, Math.round(opts?.height ?? 160)));
  const z = opts?.zoom ?? 15;
  const styleId = opts?.isDark ? 'streets-v2-dark' : 'streets-v2';
  return `https://api.maptiler.com/maps/${styleId}/static/${lng},${lat},${z}/${w}x${h}.png?key=${encodeURIComponent(key)}&markers=${lng},${lat},%23C93C0C`;
}

export function computeRouteDistanceKm(
  lat1?: number | null,
  lng1?: number | null,
  lat2?: number | null,
  lng2?: number | null
): number | null {
  if (![lat1, lng1, lat2, lng2].every((v) => typeof v === 'number' && Number.isFinite(v))) {
    return null;
  }
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad((lat2 as number) - (lat1 as number));
  const dLng = toRad((lng2 as number) - (lng1 as number));
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1 as number)) *
      Math.cos(toRad(lat2 as number)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function buildGoogleMapsDirectionsUrl(
  lat?: number | null,
  lng?: number | null,
  label?: string
): string {
  if (typeof lat === 'number' && Number.isFinite(lat) && typeof lng === 'number' && Number.isFinite(lng)) {
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  }
  const q = encodeURIComponent(label || 'Dar es Salaam');
  return `https://www.google.com/maps/search/?api=1&query=${q}`;
}
