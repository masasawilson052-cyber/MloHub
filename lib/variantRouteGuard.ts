import type { AppPlatformVariant } from './appVariant';

const CUSTOMER_BLOCKED_ROOTS = new Set(['admin', 'restaurant-portal', 'partner']);
const PARTNER_BLOCKED_ROOTS = new Set([
  '(tabs)',
  'admin',
  'o',
  'restaurant',
  'compare',
  'payments',
  'onboarding',
]);

/**
 * Enforces variant route boundaries on native builds (`customer` / `partner`).
 * Web (`unified`) keeps full access to all routes.
 */
export function resolveVariantRouteRedirect(
  variant: AppPlatformVariant,
  segments: readonly string[]
): string | null {
  const root = segments[0] || '';
  if (variant === 'customer') {
    if (CUSTOMER_BLOCKED_ROOTS.has(root)) {
      return '/(tabs)';
    }
    return null;
  }
  if (variant === 'partner') {
    if (PARTNER_BLOCKED_ROOTS.has(root)) {
      return '/partner';
    }
    return null;
  }
  return null;
}
