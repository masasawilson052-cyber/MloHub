/**
 * Resolves redirect target for dynamic order/payment paths (/o/*, /pay/*)
 * when a static hosting fallback (+not-found.html) renders before dynamic routing.
 */
export function resolveDynamicNotFoundTarget(
  fullPath: string,
  isAuthenticated: boolean
): string | null {
  const clean = (fullPath || '').trim();
  if (!clean.startsWith('/o/') && !clean.startsWith('/pay/')) {
    return null;
  }
  if (!isAuthenticated) {
    return `/auth/phone?returnTo=${encodeURIComponent(clean)}`;
  }
  return clean;
}
