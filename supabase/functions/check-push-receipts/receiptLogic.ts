export interface ExpoReceiptItem {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
}

export function chunkReceiptIds(ids: string[], chunkSize = 1000): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += chunkSize) {
    out.push(ids.slice(i, i + chunkSize));
  }
  return out;
}

export function mapReceiptOutcome(receipt?: ExpoReceiptItem): {
  status: 'PROVIDER_DELIVERED' | 'FAILED_PERMANENT';
  errorCode: string | null;
  errorMessage: string | null;
  revokeToken: boolean;
} | null {
  if (!receipt) return null;
  if (receipt.status === 'ok') {
    return {
      status: 'PROVIDER_DELIVERED',
      errorCode: null,
      errorMessage: null,
      revokeToken: false,
    };
  }
  const errCode = receipt.details?.error || 'RECEIPT_ERROR';
  return {
    status: 'FAILED_PERMANENT',
    errorCode: errCode,
    errorMessage: receipt.message || errCode,
    revokeToken: errCode === 'DeviceNotRegistered',
  };
}
