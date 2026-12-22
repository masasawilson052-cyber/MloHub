export interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  channelId: string;
  // 'default' or a bundled sound file name such as 'new-order-chime.wav' (kitchen channel).
  sound: string;
  priority: 'high' | 'default';
  tag?: string;
  collapseId?: string;
  threadId?: string;
  categoryId?: string;
  ttl?: number;
}

export interface ExpoPushTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
}

export function chunkExpoMessages<T>(items: T[], chunkSize = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    out.push(items.slice(i, i + chunkSize));
  }
  return out;
}

export function buildExpoHeaders(accessToken?: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (accessToken && accessToken.trim()) {
    headers.Authorization = `Bearer ${accessToken.trim()}`;
  }
  return headers;
}

export function buildExpoDeliveryIdempotencyKey(eventId: string, userId: string, tokenId: string): string {
  return `${eventId}:${userId}:PUSH:${tokenId}`;
}

const PARTNER_ONLY_EVENTS = new Set([
  'RESTAURANT_NEW_PAID_ORDER',
  'ORDER_REMINDER',
  'BRANCH_AUTO_PAUSED',
  'KITCHEN_OFFLINE',
  'FIRST_PAID_ORDER_RECEIVED',
  'NEW_RESTAURANT_MILESTONE',
  'RESTAURANT_PAYMENT_CAPTURED',
  'SETTLEMENT_GENERATED',
  'DISPUTE_OPENED',
  'RESERVATION_APPROVAL_REQUIRED',
  'CUSTOM_MEAL_INVITATION_SENT',
  'CUSTOM_MEAL_QUOTE_ACCEPTED',
  'APPLICATION_APPROVED',
]);

const CUSTOMER_ONLY_EVENTS = new Set([
  'ORDER_CREATED',
  'ORDER_ACCEPTED',
  'ORDER_PREPARING',
  'ORDER_READY',
  'ORDER_OUT_FOR_DELIVERY',
  'ORDER_COMPLETED',
  'ORDER_CANCELLED',
  'ORDER_REJECTED',
  'ORDER_DELAYED',
  'ORDER_ISSUE_RESPONDED',
  'ORDER_REMINDER_REPLY',
  'PAYMENT_INITIATED',
  'PAYMENT_CONFIRMED',
  'PAYMENT_FAILED',
  'REFUND_REQUESTED',
  'REFUND_PROCESSED',
  'RESERVATION_CREATED',
  'RESERVATION_AWAITING_DEPOSIT',
  'RESERVATION_CONFIRMED',
  'RESERVATION_REMINDER',
  'RESERVATION_SEATED',
  'RESERVATION_COMPLETED',
  'RESERVATION_CANCELLED',
  'RESERVATION_REJECTED',
  'RESERVATION_NO_SHOW',
  'CUSTOM_MEAL_CREATED',
  'CUSTOM_MEAL_QUOTE_RECEIVED',
  'CUSTOM_MEAL_READY',
  'REVIEW_RESPONSE_PUBLISHED',
  'PROMOTIONAL_CAMPAIGN',
]);

/**
 * Filters device push tokens by app_variant so kitchen/partner alerts only go
 * to partner devices and customer alerts only go to customer devices.
 * Legacy/unified tokens ('unified' or missing) receive all events.
 */
export function filterPushTokensByVariant<T extends { app_variant?: string | null }>(
  tokens: T[],
  channelId: string,
  eventType: string
): T[] {
  const isPartnerEvent = channelId === 'kitchen' || PARTNER_ONLY_EVENTS.has(eventType);
  const isCustomerEvent =
    !isPartnerEvent && (channelId === 'orders' || channelId === 'promotions' || CUSTOMER_ONLY_EVENTS.has(eventType));

  if (!isPartnerEvent && !isCustomerEvent) {
    return tokens;
  }

  return tokens.filter((t) => {
    const v = String(t.app_variant || 'unified').trim().toLowerCase();
    if (v === 'unified' || v === '') return true;
    if (isPartnerEvent) return v === 'partner';
    return v === 'customer';
  });
}

export function mapExpoTicketToDeliveryStatus(ticket?: ExpoPushTicket): {
  status: 'PROVIDER_ACCEPTED' | 'FAILED_PERMANENT' | 'FAILED_RETRYABLE';
  providerMessageId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  revokeToken: boolean;
} {
  if (!ticket) {
    return {
      status: 'FAILED_RETRYABLE',
      providerMessageId: null,
      errorCode: 'EMPTY_TICKET',
      errorMessage: 'No ticket returned by Expo',
      revokeToken: false,
    };
  }
  if (ticket.status === 'ok') {
    return {
      status: 'PROVIDER_ACCEPTED',
      providerMessageId: ticket.id || null,
      errorCode: null,
      errorMessage: null,
      revokeToken: false,
    };
  }
  const errCode = ticket.details?.error || 'EXPO_ERROR';
  const permanent = ['DeviceNotRegistered', 'InvalidCredentials', 'MessageTooBig'].includes(errCode);
  return {
    status: permanent ? 'FAILED_PERMANENT' : 'FAILED_RETRYABLE',
    providerMessageId: null,
    errorCode: errCode,
    errorMessage: ticket.message || errCode,
    revokeToken: errCode === 'DeviceNotRegistered',
  };
}
