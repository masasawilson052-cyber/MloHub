export interface InternalPaymentRecord {
  id: string;
  provider_reference: string | null;
  merchant_reference: string | null;
  amount_tzs: number;
  status: string;
}

export interface ProviderSettlementItem {
  reference: string;
  amountTzs: number;
  status?: string;
}

export interface DailyReconciliationMismatch {
  reference: string;
  type: 'MISSING_OURS' | 'MISSING_THEIRS' | 'AMOUNT_MISMATCH';
  ourAmountTzs: number | null;
  theirAmountTzs: number | null;
  diffTzs: number;
}

export interface DailyReconciliationSummary {
  matched: number;
  missingOurs: number;
  missingTheirs: number;
  amountDiffTzs: number;
  hasMismatch: boolean;
  mismatches: DailyReconciliationMismatch[];
}

export function compareSettlementReport(
  ourPayments: InternalPaymentRecord[],
  providerReport: ProviderSettlementItem[]
): DailyReconciliationSummary {
  const ourMap = new Map<string, InternalPaymentRecord>();
  for (const p of ourPayments) {
    const ref = (p.provider_reference || p.merchant_reference || '').trim();
    if (ref) ourMap.set(ref, p);
  }

  const theirMap = new Map<string, ProviderSettlementItem>();
  for (const item of providerReport) {
    const ref = String(item.reference || '').trim();
    if (ref) theirMap.set(ref, item);
  }

  let matched = 0;
  let missingOurs = 0;
  let missingTheirs = 0;
  let amountDiffTzs = 0;
  const mismatches: DailyReconciliationMismatch[] = [];

  for (const [ref, theirItem] of theirMap.entries()) {
    const ours = ourMap.get(ref);
    if (!ours) {
      missingOurs += 1;
      amountDiffTzs += Math.abs(Math.round(Number(theirItem.amountTzs || 0)));
      mismatches.push({
        reference: ref,
        type: 'MISSING_OURS',
        ourAmountTzs: null,
        theirAmountTzs: Math.round(Number(theirItem.amountTzs || 0)),
        diffTzs: Math.round(Number(theirItem.amountTzs || 0)),
      });
      continue;
    }

    const ourAmt = Math.round(Number(ours.amount_tzs || 0));
    const theirAmt = Math.round(Number(theirItem.amountTzs || 0));
    if (ourAmt !== theirAmt) {
      const diff = Math.abs(ourAmt - theirAmt);
      amountDiffTzs += diff;
      mismatches.push({
        reference: ref,
        type: 'AMOUNT_MISMATCH',
        ourAmountTzs: ourAmt,
        theirAmountTzs: theirAmt,
        diffTzs: diff,
      });
    } else {
      matched += 1;
    }
  }

  for (const [ref, ours] of ourMap.entries()) {
    if (!theirMap.has(ref)) {
      const ourAmt = Math.round(Number(ours.amount_tzs || 0));
      missingTheirs += 1;
      amountDiffTzs += Math.abs(ourAmt);
      mismatches.push({
        reference: ref,
        type: 'MISSING_THEIRS',
        ourAmountTzs: ourAmt,
        theirAmountTzs: null,
        diffTzs: ourAmt,
      });
    }
  }

  return {
    matched,
    missingOurs,
    missingTheirs,
    amountDiffTzs,
    hasMismatch: missingOurs > 0 || missingTheirs > 0 || amountDiffTzs !== 0,
    mismatches,
  };
}
