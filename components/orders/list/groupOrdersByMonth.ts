export interface MonthBucket<T> {
  key: string;
  year: number;
  monthIndex: number;
  title: string;
  items: T[];
}

function getDarYearMonth(iso: string | undefined): { year: number; monthIndex: number; ms: number } {
  const date = iso ? new Date(iso) : new Date();
  const ms = Number.isFinite(date.getTime()) ? date.getTime() : 0;
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Africa/Dar_es_Salaam',
      year: 'numeric',
      month: 'numeric',
    });
    const parts = fmt.formatToParts(new Date(ms));
    const y = parseInt(parts.find((p) => p.type === 'year')?.value || '2026', 10);
    const m = parseInt(parts.find((p) => p.type === 'month')?.value || '1', 10) - 1;
    return { year: y, monthIndex: Math.max(0, Math.min(11, m)), ms };
  } catch {
    const d = new Date(ms + 3 * 3600 * 1000);
    return { year: d.getUTCFullYear(), monthIndex: d.getUTCMonth(), ms };
  }
}

export function groupOrdersByMonth<T>(
  items: T[],
  getDateIso: (_item: T) => string | undefined,
  t: (_key: string) => string
): MonthBucket<T>[] {
  const map = new Map<string, MonthBucket<T> & { sortMs: number }>();

  const sorted = [...items].sort((a, b) => {
    const ma = getDarYearMonth(getDateIso(a)).ms;
    const mb = getDarYearMonth(getDateIso(b)).ms;
    return mb - ma;
  });

  for (const item of sorted) {
    const { year, monthIndex, ms } = getDarYearMonth(getDateIso(item));
    const key = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
    const existing = map.get(key);
    if (existing) {
      existing.items.push(item);
    } else {
      map.set(key, {
        key,
        year,
        monthIndex,
        title: t(`orderMonth${monthIndex}`),
        items: [item],
        sortMs: ms,
      });
    }
  }

  return Array.from(map.values())
    .sort((a, b) => b.sortMs - a.sortMs)
    .map(({ sortMs: _s, ...rest }) => rest);
}
