import type { DailyMoneyReconciliationReport } from '../../../types/moneyControl';

function csvCell(value: unknown): string {
  const s = value == null ? '' : String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Generates an accountant-ready RFC-4180 CSV for a Dar es Salaam day.
 * All money values are exact integer TZS computed on the server.
 */
export function buildDailyReconciliationCsv(report: DailyMoneyReconciliationReport): string {
  const rows: string[][] = [
    ['MloHub Daily Money Reconciliation', report.reconciliationDate, report.timezone, report.status],
    ['Window Start', report.windowStart, 'Window End', report.windowEnd],
    ['Total Discrepancy (TZS)', String(report.totalDiscrepancyTzs), 'All Balanced', report.allBalanced ? 'YES' : 'NO'],
    [],
    ['SECTION', 'LINE_KEY', 'DESCRIPTION', 'EXPECTED_TZS', 'ACTUAL_TZS', 'DIFFERENCE_TZS', 'STATUS', 'EXTRA_NOTES'],
  ];

  for (const line of report.lines) {
    const extra =
      line.key === 'RESTAURANT_PAYABLE_CREATED_VS_PAID_OUT'
        ? `Payable Created=${line.payableCreatedTzs ?? 0} TZS; Paid Out=${line.paidOutTzs ?? 0} TZS; Net Unpaid Delta=${line.netUnpaidDeltaTzs ?? 0} TZS`
        : `Affected Orders=${line.affectedOrders.length}`;
    rows.push([
      'SUMMARY',
      line.key,
      line.labelEn,
      String(line.expectedTzs),
      String(line.actualTzs),
      String(line.differenceTzs),
      line.status,
      extra,
    ]);
  }

  rows.push([]);
  rows.push(['SECTION', 'LINE_KEY', 'ORDER_NUMBER', 'ORDER_ID', 'PAYMENT_OR_REFUND_OR_PAYOUT_ID', 'EXPECTED_TZS', 'ACTUAL_TZS', 'DIFFERENCE_TZS']);

  let hasDiscrepancyRow = false;
  for (const line of report.lines) {
    for (const item of line.affectedOrders) {
      hasDiscrepancyRow = true;
      rows.push([
        'DISCREPANCY_DETAIL',
        line.key,
        item.orderNumber || '',
        item.orderId || '',
        item.paymentId || item.refundId || item.payoutId || item.batchId || '',
        String(item.expectedTzs),
        String(item.actualTzs),
        String(item.differenceTzs),
      ]);
    }
  }

  if (!hasDiscrepancyRow) {
    rows.push(['DISCREPANCY_DETAIL', 'NONE', '', '', '', '0', '0', '0']);
  }

  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

export async function exportReconciliationCsv(
  report: DailyMoneyReconciliationReport
): Promise<{ ok: boolean; filename: string }> {
  const csv = buildDailyReconciliationCsv(report);
  const filename = `mlohub-reconciliation-${report.reconciliationDate}.csv`;

  if (typeof document !== 'undefined' && typeof Blob !== 'undefined') {
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { ok: true, filename };
  }

  const { Share } = await import('react-native');
  await Share.share({
    title: filename,
    message: csv,
  });
  return { ok: true, filename };
}
