export const WEB_CACHE_BUDGET_BYTES = 3 * 1024 * 1024;
export const NATIVE_CACHE_BUDGET_BYTES = 15 * 1024 * 1024;

export const CACHE_TTL_MS = {
  FEED: 24 * 60 * 60 * 1000,
  MENU: 3 * 24 * 60 * 60 * 1000,
  ORDERS: 7 * 24 * 60 * 60 * 1000,
  FAVOURITES: 7 * 24 * 60 * 60 * 1000,
  DEFAULT: 24 * 60 * 60 * 1000,
} as const;

const FORBIDDEN_SUBSTRINGS = [
  'payment_number',
  'paymentnumber',
  'msisdn',
  'handoff_code',
  'handoffcode',
  'access_token',
  'refresh_token',
];

export interface CacheMetaEntry {
  key: string;
  sizeBytes: number;
  lastAccessAt: number;
  expiresAt: number;
  userScoped?: boolean;
}

export function containsForbiddenSensitiveData(serialized: string): boolean {
  const lower = serialized.toLowerCase();
  return FORBIDDEN_SUBSTRINGS.some((needle) => lower.includes(needle));
}

export function isEntryExpired(expiresAt: number, nowMs: number = Date.now()): boolean {
  return Number.isFinite(expiresAt) && nowMs > expiresAt;
}

export function selectLruKeysToEvict(
  entries: CacheMetaEntry[],
  incomingBytes: number,
  budgetBytes: number,
  nowMs: number = Date.now()
): string[] {
  const toDelete: string[] = [];
  let remainingBytes = 0;
  const active: CacheMetaEntry[] = [];

  for (const e of entries) {
    if (isEntryExpired(e.expiresAt, nowMs)) {
      toDelete.push(e.key);
    } else {
      active.push(e);
      remainingBytes += e.sizeBytes;
    }
  }

  active.sort((a, b) => a.lastAccessAt - b.lastAccessAt);
  let idx = 0;
  while (remainingBytes + incomingBytes > budgetBytes && idx < active.length) {
    toDelete.push(active[idx].key);
    remainingBytes -= active[idx].sizeBytes;
    idx += 1;
  }

  return toDelete;
}
