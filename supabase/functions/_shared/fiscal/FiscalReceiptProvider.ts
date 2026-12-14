export interface FiscalReceiptRequest {
  id: string;
  sourceType: 'PAYMENT_RECEIPT' | 'COMMISSION_INVOICE';
  sourceId: string;
  taxableAmountTzs: number;
  vatAmountTzs: number;
}

export interface FiscalReceiptResult {
  status: 'CONFIRMED' | 'FAILED';
  verificationCode?: string;
  qrPayload?: string;
  rawResponse?: Record<string, unknown>;
  errorMessage?: string;
}

export interface FiscalReceiptProvider {
  readonly name: 'NONE' | 'VFD_STUB';
  submit(req: FiscalReceiptRequest): Promise<FiscalReceiptResult>;
}

export class NoneFiscalProvider implements FiscalReceiptProvider {
  readonly name = 'NONE' as const;

  async submit(req: FiscalReceiptRequest): Promise<FiscalReceiptResult> {
    return {
      status: 'FAILED',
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

export function createFiscalReceiptProvider(
  providerName: string,
  appEnv: string
): FiscalReceiptProvider {
  if (providerName === 'VFD_STUB') {
    if (appEnv === 'production') {
      throw new Error('VFD_STUB fiscal receipt provider is forbidden in production.');
    }
    return new VfdStubFiscalProvider();
  }
  return new NoneFiscalProvider();
}
