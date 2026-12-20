import { enforceRateLimit } from './rateLimit.ts';

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

export interface EndpointLimitOutcome {
  allowed: boolean;
  errorCode?:
    | 'REFUND_USER_DAILY_LIMIT_EXCEEDED'
    | 'REFUND_ORDER_LIMIT_EXCEEDED'
    | 'PAYMENT_METHODS_RATE_LIMITED';
}

export async function enforceRefundRateLimits(
  supabase: SupabaseClient,
  userId: string,
  orderOrPaymentId: string,
  clientIp: string
): Promise<EndpointLimitOutcome> {
  const userLimit = await enforceRateLimit(supabase, {
    key: `user:${userId}:request-refund`,
    action: 'REQUEST_REFUND_USER',
    maxHits: 5,
    windowSeconds: 86400,
    ipAddress: clientIp,
    identifier: userId,
    failClosed: true,
  });

  if (!userLimit.allowed) {
    return { allowed: false, errorCode: 'REFUND_USER_DAILY_LIMIT_EXCEEDED' };
  }

  const orderLimit = await enforceRateLimit(supabase, {
    key: `order:${orderOrPaymentId}:request-refund`,
    action: 'REQUEST_REFUND_ORDER',
    maxHits: 3,
    windowSeconds: 86400,
    ipAddress: clientIp,
    identifier: orderOrPaymentId,
    failClosed: true,
  });

  if (!orderLimit.allowed) {
    return { allowed: false, errorCode: 'REFUND_ORDER_LIMIT_EXCEEDED' };
  }

  return { allowed: true };
}

export async function enforcePaymentMethodsRateLimit(
  supabase: SupabaseClient,
  identifier: string,
  clientIp: string
): Promise<EndpointLimitOutcome> {
  const limit = await enforceRateLimit(supabase, {
    key: `pm:${identifier}:payment-methods`,
    action: 'PAYMENT_METHODS_READ',
    maxHits: 60,
    windowSeconds: 3600,
    ipAddress: clientIp,
    identifier,
    failClosed: false,
  });

  if (!limit.allowed) {
    return { allowed: false, errorCode: 'PAYMENT_METHODS_RATE_LIMITED' };
  }

  return { allowed: true };
}
