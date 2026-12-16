const ALLOWED_EXACT_PATHS = new Set([
  '/orders',
  '/(tabs)/orders',
  '/restaurant-portal',
  '/bookings',
  '/custom',
  '/payments',
  '/admin',
  '/notifications',
  '/profile',
  '/explore',
  '/partner/application',
  '/auth/staff-invite',
]);

const ALLOWED_QUERY_KEYS = new Set(['order', 'tab', 'case']);

export function sanitizeNotificationUrl(rawUrl?: unknown): string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '/notifications';
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/notifications';

  const qIdx = trimmed.indexOf('?');
  const pathPart = qIdx >= 0 ? trimmed.slice(0, qIdx) : trimmed;
  const queryPart = qIdx >= 0 ? trimmed.slice(qIdx + 1) : '';

  const isOrderDetail = /^\/o\/[A-Za-z0-9_-]+$/.test(pathPart);
  if (!isOrderDetail && !ALLOWED_EXACT_PATHS.has(pathPart)) {
    return '/notifications';
  }

  if (!queryPart) return pathPart;
  const kept: string[] = [];
  for (const pair of queryPart.split('&')) {
    const eq = pair.indexOf('=');
    const k = eq >= 0 ? pair.slice(0, eq) : pair;
    const v = eq >= 0 ? pair.slice(eq + 1) : '';
    if (ALLOWED_QUERY_KEYS.has(k) && v.length > 0 && v.length <= 64 && !/token|secret|pin|otp/i.test(v)) {
      kept.push(`${k}=${encodeURIComponent(decodeURIComponent(v))}`);
    }
  }
  return kept.length > 0 ? `${pathPart}?${kept.join('&')}` : pathPart;
}
