export interface FiscalReceiptRequest {
  id: string;
  sourceType: 'PAYMENT_RECEIPT' | 'COMMISSION_INVOICE';
  sourceId: string;
  taxableAmountTzs: number;
  vatAmountTzs: number;
}

export interface FiscalReceiptResult {
  status: 'CONFIRMED' | 'FAILED';
  receiptNumber?: string;
  verificationCode?: string;
  qrPayload?: string;
  duplicate?: boolean;
  retryable?: boolean;
  rawResponse?: Record<string, unknown>;
  errorMessage?: string;
}

export interface FiscalReceiptProvider {
  readonly name: 'NONE' | 'VFD_STUB' | 'VFD_API';
  submit(req: FiscalReceiptRequest): Promise<FiscalReceiptResult>;
}

function readServerEnv(key: string): string {
  if (typeof Deno !== 'undefined' && Deno.env?.get) {
    return (Deno.env.get(key) || '').trim();
  }
  if (typeof process !== 'undefined' && process.env) {
    return (process.env[key] || '').trim();
  }
  return '';
}

export class NoneFiscalProvider implements FiscalReceiptProvider {
  readonly name = 'NONE' as const;

  async submit(req: FiscalReceiptRequest): Promise<FiscalReceiptResult> {
    return {
      status: 'FAILED',
      retryable: false,
      errorMessage: `Fiscal receipt provider is NONE (skipped ${req.sourceId}).`,
    };
  }
}

/**
 * Non-production stub for an approved TRA VFD supplier.
 * Strictly refused when APP_ENV === 'production'.
 */
export class VfdStubFiscalProvider implements FiscalReceiptProvider {
  readonly name = 'VFD_STUB' as const;

  async submit(req: FiscalReceiptRequest): Promise<FiscalReceiptResult> {
    const code = `VFD-STUB-${req.sourceId.replace(/[^A-Za-z0-9]/g, '').slice(-8).toUpperCase()}`;
    return {
      status: 'CONFIRMED',
      receiptNumber: `RCT-${code}`,
      verificationCode: code,
      qrPayload: `https://verify.tra.go.tz/stub/${code}`,
      rawResponse: {
        stub: true,
        source_id: req.sourceId,
        taxable_amount_tzs: req.taxableAmountTzs,
        vat_amount_tzs: req.vatAmountTzs,
      },
    };
  }
}

export interface VfdApiConfig {
  baseUrl?: string;
  apiKey?: string;
  timeoutMs?: number;
}

/**
 * Live TRA-approved VFD supplier REST API provider.
 * Base URL and API key must come from server env (VFD_API_BASE_URL, VFD_API_KEY).
 */
export class VfdApiProvider implements FiscalReceiptProvider {
  readonly name = 'VFD_API' as const;
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  constructor(config?: VfdApiConfig) {
    const baseUrl = (config?.baseUrl ?? readServerEnv('VFD_API_BASE_URL')).replace(/\/+$/, '');
    const apiKey = config?.apiKey ?? readServerEnv('VFD_API_KEY');
    const timeoutRaw = config?.timeoutMs ?? Number(readServerEnv('VFD_API_TIMEOUT_MS') || '10000');

    if (!baseUrl || !apiKey) {
      throw new Error('VFD_API_NOT_CONFIGURED: VFD_API_BASE_URL and VFD_API_KEY are required.');
    }
    this.baseUrl = baseUrl;
    this.apiKey = apiKey;
    this.timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? timeoutRaw : 10000;
  }

  async submit(req: FiscalReceiptRequest): Promise<FiscalReceiptResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(`${this.baseUrl}/v1/receipts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
          'X-Idempotency-Key': req.id,
        },
        body: JSON.stringify({
          idempotency_key: req.id,
          source_type: req.sourceType,
          source_id: req.sourceId,
          currency: 'TZS',
          taxable_amount_tzs: req.taxableAmountTzs,
          vat_amount_tzs: req.vatAmountTzs,
        }),
        signal: controller.signal,
      });

      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const receiptNumber = typeof body.receipt_number === 'string' ? body.receipt_number : undefined;
      const verificationCode =
        typeof body.verification_code === 'string' ? body.verification_code : undefined;
      const qrPayload =
        typeof body.qr_url === 'string'
          ? body.qr_url
          : typeof body.qr_payload === 'string'
            ? body.qr_payload
            : undefined;

      // 200/201 success or 409 idempotent duplicate returning the already-issued receipt
      if (res.ok || (res.status === 409 && verificationCode && qrPayload)) {
        return {
          status: 'CONFIRMED',
          receiptNumber,
          verificationCode,
          qrPayload,
          duplicate: res.status === 409 || body.duplicate === true,
          rawResponse: body,
        };
      }

      const errMsg =
        (typeof body.error === 'string' && body.error) ||
        (typeof body.message === 'string' && body.message) ||
        `VFD_API_HTTP_${res.status}`;
      const retryable = res.status >= 500 || res.status === 408 || res.status === 429;
      return {
        status: 'FAILED',
        retryable,
        rawResponse: body,
        errorMessage: errMsg,
      };
    } catch (err: unknown) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      return {
        status: 'FAILED',
        retryable: true,
        errorMessage: isAbort
          ? `VFD_API_TIMEOUT after ${this.timeoutMs}ms`
          : err instanceof Error
            ? err.message
            : 'VFD_API_NETWORK_ERROR',
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

export function createFiscalReceiptProvider(
  providerName: string,
  appEnv: string,
  vfdApiConfig?: VfdApiConfig
): FiscalReceiptProvider {
  if (providerName === 'VFD_API') {
    return new VfdApiProvider(vfdApiConfig);
  }
  if (providerName === 'VFD_STUB') {
    if (appEnv === 'production') {
      throw new Error('VFD_STUB fiscal receipt provider is forbidden in production.');
    }
    return new VfdStubFiscalProvider();
  }
  return new NoneFiscalProvider();
}
