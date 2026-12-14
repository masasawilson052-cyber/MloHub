import { safeCsvCell } from './payoutBatchCsv';

export interface DailyMoneySummaryRow {
  day_eat: string;
  online_collected_tzs: number;
  cash_fees_billed_tzs: number;
  commission_and_fees_tzs: number;
  refunds_tzs: number;
  payouts_tzs: number;
  vat_net_tzs: number;
}

export interface ReceivablesAgeingRow {
  restaurant_id: string;
  restaurant_name: string;
  owed_tzs: number;
  oldest_debit_at: string | null;
  age_days: number;
}

export interface PayablesSummaryRow {
  restaurant_id: string;
  restaurant_name: string;
  payable_tzs: number;
}

export function buildDailyMoneySummaryCsv(rows: DailyMoneySummaryRow[]): string {
  const header = [
    'day_eat',
    'online_collected_tzs',
    'cash_fees_billed_tzs',
    'commission_and_fees_tzs',
    'refunds_tzs',
    'payouts_tzs',
    'vat_net_tzs',
  ].join(',');

  const lines = rows.map((r) =>
    [
      safeCsvCell(r.day_eat),
      safeCsvCell(r.online_collected_tzs),
      safeCsvCell(r.cash_fees_billed_tzs),
      safeCsvCell(r.commission_and_fees_tzs),
      safeCsvCell(r.refunds_tzs),
      safeCsvCell(r.payouts_tzs),
      safeCsvCell(r.vat_net_tzs),
    ].join(',')
  );

  return [header, ...lines].join('\r\n') + '\r\n';
}

export function buildReceivablesAgeingCsv(rows: ReceivablesAgeingRow[]): string {
  const header = ['restaurant_id', 'restaurant_name', 'owed_tzs', 'age_days', 'oldest_debit_at'].join(',');
  const lines = rows.map((r) =>
    [
      safeCsvCell(r.restaurant_id),
      safeCsvCell(r.restaurant_name),
      safeCsvCell(r.owed_tzs),
      safeCsvCell(r.age_days),
      safeCsvCell(r.oldest_debit_at || ''),
    ].join(',')
  );
  return [header, ...lines].join('\r\n') + '\r\n';
}

export function buildPayablesSummaryCsv(rows: PayablesSummaryRow[]): string {
  const header = ['restaurant_id', 'restaurant_name', 'payable_tzs'].join(',');
  const lines = rows.map((r) =>
    [safeCsvCell(r.restaurant_id), safeCsvCell(r.restaurant_name), safeCsvCell(r.payable_tzs)].join(',')
  );
  return [header, ...lines].join('\r\n') + '\r\n';
}
