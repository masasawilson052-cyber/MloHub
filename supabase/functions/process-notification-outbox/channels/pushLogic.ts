export interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  channelId: string;
  sound: 'default';
  priority: 'high' | 'default';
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
