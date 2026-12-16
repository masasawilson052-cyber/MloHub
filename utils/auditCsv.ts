export interface AuditCsvRow {
  id: string;
  created_at: string;
  admin_user_id: string;
  admin_name: string | null;
  action: string;
  target_type: string;
  target_id: string;
  reason: string | null;
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function escapeCsvCell(raw: unknown): string {
  const str = raw == null ? '' : String(raw);
  const safe = FORMULA_PREFIX_RE.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildAuditLogsCsv(rows: AuditCsvRow[]): string {
  const header = ['id', 'created_at', 'admin_user_id', 'admin_name', 'action', 'target_type', 'target_id', 'reason'];
  const lines = [header.join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.id,
        r.created_at,
        r.admin_user_id,
        r.admin_name ?? '',
        r.action,
        r.target_type,
        r.target_id,
        r.reason ?? '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return lines.join('\n');
}
