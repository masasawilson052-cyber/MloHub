/**
 * CSV helpers for safe manual payout export and provider statement reconciliation.
 */

export interface ReconciliationStatementRow {
  reference: string;
  amount_tzs: number;
  status: string;
}

/**
 * Escapes a single CSV cell against spreadsheet formula injection (=, +, -, @, tab, CR)
 * and applies RFC 4180 quoting when commas, quotes, or newlines are present.
 */
export function safeCsvCell(value: unknown): string {
  let str = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Parses a Selcom or bank statement CSV into rows for import_payout_reconciliation_csv_secure.
 * Accepts flexible header names (reference/ref/provider_reference, amount_tzs/amount, status).
 */
export function parseReconciliationStatementCsv(csvText: string): ReconciliationStatementRow[] {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) return [];

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9_]/g, ''));
  const refIdx = headers.findIndex((h) => ['reference', 'ref', 'provider_reference', 'transid'].includes(h));
  const amtIdx = headers.findIndex((h) => ['amount_tzs', 'amount', 'debit', 'value'].includes(h));
  const statusIdx = headers.findIndex((h) => ['status', 'state', 'result'].includes(h));

  if (refIdx < 0 || amtIdx < 0) return [];

  const rows: ReconciliationStatementRow[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitCsvLine(lines[i]);
    const ref = (cols[refIdx] || '').trim();
    const rawAmt = (cols[amtIdx] || '').replace(/[^0-9-]/g, '');
    const amount = Number.parseInt(rawAmt, 10);
    if (!ref || !Number.isFinite(amount) || amount <= 0) continue;

    rows.push({
      reference: ref,
      amount_tzs: amount,
      status: statusIdx >= 0 && cols[statusIdx] ? cols[statusIdx].trim().toUpperCase() : 'SUCCESS',
    });
  }

  return rows;
}
