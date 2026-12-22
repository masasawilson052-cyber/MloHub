export const PROVIDER_DOWN_TTL_MS = 10 * 60 * 1000;
const STORAGE_KEY = '@mlohub_provider_down_v1';

const memoryDownMap = new Map<string, number>();

function readStore(): Record<string, number> {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw) || {};
    }
  } catch {}
  const obj: Record<string, number> = {};
  memoryDownMap.forEach((v, k) => {
    obj[k] = v;
  });
  return obj;
}

function writeStore(obj: Record<string, number>): void {
  memoryDownMap.clear();
  for (const [k, v] of Object.entries(obj)) {
    memoryDownMap.set(k, v);
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
    }
  } catch {}
}

export function markProviderDown(methodCode: string, nowMs = Date.now()): void {
  const key = String(methodCode || '').toUpperCase();
  if (!key) return;
  const store = readStore();
  store[key] = nowMs + PROVIDER_DOWN_TTL_MS;
  writeStore(store);
}

export function isProviderDown(methodCode: string, nowMs = Date.now()): boolean {
  const key = String(methodCode || '').toUpperCase();
  if (!key) return false;
  const store = readStore();
  const expiresAt = store[key];
  if (!expiresAt) return false;
  if (nowMs >= expiresAt) {
    delete store[key];
    writeStore(store);
    return false;
  }
  return true;
}

export function getDownProviders(nowMs = Date.now()): string[] {
  const store = readStore();
  const active: string[] = [];
  let changed = false;
  for (const [k, expiresAt] of Object.entries(store)) {
    if (nowMs < expiresAt) {
      active.push(k);
    } else {
      delete store[k];
      changed = true;
    }
  }
  if (changed) writeStore(store);
  return active;
}

export function clearProviderDown(methodCode: string): void {
  const key = String(methodCode || '').toUpperCase();
  const store = readStore();
  if (key in store) {
    delete store[key];
    writeStore(store);
  }
}
