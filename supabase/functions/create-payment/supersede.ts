export const PROMPT_WINDOW_SECONDS = 120;

export interface PendingPaymentRow {
  id: string;
  order_id?: string | null;
  status: string;
  method_code?: string | null;
  provider?: string | null;
  provider_reference?: string | null;
  merchant_reference?: string | null;
  amount_tzs: number;
  phone_number?: string | null;
  ussd_push_initiated?: boolean | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface SupersedeResolution {
  action: 'PROCEED_NEW' | 'RESPOND';
  statusCode?: number;
  body?: Record<string, unknown>;
}

export async function resolveSupersedePendingPayment(args: {
  activeOrderPayment: PendingPaymentRow;
  requestedMethodCode: string;
  nowMs?: number;
  queryGatewayStatus: (
    providerName: string,
    providerReference: string,
    merchantReference: string
  ) => Promise<{ status: string; gatewayReference?: string; rawResponse?: unknown }>;
  confirmPaidPayment: (
    payment: PendingPaymentRow,
    providerName: string,
    gatewayReference: string,
    rawResponse: unknown
  ) => Promise<{ ok: boolean; error?: string }>;
  expirePendingPayment: (paymentId: string, reason: string) => Promise<void>;
}): Promise<SupersedeResolution> {
  const {
    activeOrderPayment,
    requestedMethodCode,
    nowMs = Date.now(),
    queryGatewayStatus,
    confirmPaidPayment,
    expirePendingPayment,
  } = args;

  const createdMs = new Date(
    activeOrderPayment.created_at || activeOrderPayment.updated_at || 0
  ).getTime();
  const ageSeconds = Math.max(0, (nowMs - createdMs) / 1000);
  const sameProvider =
    String(activeOrderPayment.method_code || '').toUpperCase() ===
    requestedMethodCode.toUpperCase();

  if (sameProvider && ageSeconds < PROMPT_WINDOW_SECONDS) {
    const retryAfterSeconds = Math.max(1, Math.ceil(PROMPT_WINDOW_SECONDS - ageSeconds));
    return {
      action: 'RESPOND',
      statusCode: 409,
      body: {
        success: false,
        error: 'PROMPT_STILL_ACTIVE',
        retryAfterSeconds,
        paymentId: activeOrderPayment.id,
        message: 'Your last prompt is still open on your phone. Approve or cancel it, then try again.',
      },
    };
  }

  const providerName = String(activeOrderPayment.provider || 'selcom').toLowerCase();
  let gwResult: { status: string; gatewayReference?: string; rawResponse?: unknown };
  try {
    gwResult = await queryGatewayStatus(
      providerName,
      activeOrderPayment.provider_reference || '',
      activeOrderPayment.merchant_reference || ''
    );
  } catch {
    return {
      action: 'RESPOND',
      statusCode: 503,
      body: {
        success: false,
        error: 'GATEWAY_UNAVAILABLE',
        message: 'Payment gateway is temporarily unavailable. Please try again in a minute.',
      },
    };
  }

  const gwStatus = String(gwResult?.status || '').toUpperCase();

  if (gwStatus === 'PAID' || gwStatus === 'SUCCESS' || gwStatus === 'COMPLETED') {
    const confirmed = await confirmPaidPayment(
      activeOrderPayment,
      providerName,
      gwResult.gatewayReference || activeOrderPayment.provider_reference || '',
      gwResult.rawResponse || gwResult
    );
    if (!confirmed.ok) {
      return {
        action: 'RESPOND',
        statusCode: 500,
        body: {
          success: false,
          error: confirmed.error || 'CONFIRMATION_FAILED',
          message: 'Failed to confirm existing completed payment.',
        },
      };
    }
    return {
      action: 'RESPOND',
      statusCode: 200,
      body: {
        success: true,
        paymentId: activeOrderPayment.id,
        providerReference: activeOrderPayment.provider_reference,
        merchantReference: activeOrderPayment.merchant_reference,
        status: 'SUCCESS',
        amountTzs: activeOrderPayment.amount_tzs,
        message: 'Order payment has already been completed.',
      },
    };
  }

  if (gwStatus === 'PENDING' || gwStatus === 'PROCESSING') {
    return {
      action: 'RESPOND',
      statusCode: 409,
      body: {
        success: false,
        error: 'PROMPT_STILL_ACTIVE',
        retryAfterSeconds: 30,
        paymentId: activeOrderPayment.id,
        message: 'Your last prompt is still open on your phone. Approve or cancel it, then try again.',
      },
    };
  }

  await expirePendingPayment(activeOrderPayment.id, 'SUPERSEDED_BY_CUSTOMER');
  return { action: 'PROCEED_NEW' };
}
