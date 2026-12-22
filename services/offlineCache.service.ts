import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import {
  CACHE_TTL_MS,
  CacheMetaEntry,
  NATIVE_CACHE_BUDGET_BYTES,
  WEB_CACHE_BUDGET_BYTES,
  containsForbiddenSensitiveData,
  isEntryExpired,
  selectLruKeysToEvict,
} from './offlineCacheLogic';

const RESTAURANTS_CACHE_KEY = '@mlohub_cache_restaurants_v1';
const MENU_CACHE_PREFIX = '@mlohub_cache_menu_v1_';
const HOME_FEED_CACHE_PREFIX = '@mlohub_cache_home_feed_v1_';
const DISCOVERY_FEED_CACHE_PREFIX = '@mlohub_cache_discovery_feed_v1_';
const GENERIC_CACHE_PREFIX = '@mlohub_sf_v1_';
const CACHE_INDEX_KEY = '@mlohub_cache_lru_index_v1';

export interface CachedEnvelope<T> {
  data: T;
  updatedAt: number;
  expiresAt?: number;
}

const memoryMap = new Map<string, CachedEnvelope<any>>();

async function readRaw(key: string): Promise<string | null> {
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
    return await AsyncStorage.getItem(key);
  } catch {
    return null;
  }
}

async function removeRaw(key: string): Promise<void> {
  memoryMap.delete(key);
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
      return;
    }
    await AsyncStorage.removeItem(key);
  } catch {
    // ignore
  }
}

async function readIndex(): Promise<CacheMetaEntry[]> {
  const raw = await readRaw(CACHE_INDEX_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeRawDirect(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(key, value);
    return;
  }
  await AsyncStorage.setItem(key, value);
}

async function writeWithBudget(
  key: string,
  serialized: string,
  ttlMs: number,
  userScoped: boolean = false
): Promise<void> {
  if (containsForbiddenSensitiveData(serialized)) {
    return;
  }
  const budget = Platform.OS === 'web' ? WEB_CACHE_BUDGET_BYTES : NATIVE_CACHE_BUDGET_BYTES;
  const now = Date.now();
  const entries = (await readIndex()).filter((e) => e.key !== key);
  const toEvict = selectLruKeysToEvict(entries, serialized.length, budget, now);
  for (const oldKey of toEvict) {
    await removeRaw(oldKey);
  }
  const nextIndex = [
    ...entries.filter((e) => !toEvict.includes(e.key)),
    {
      key,
      sizeBytes: serialized.length,
      lastAccessAt: now,
      expiresAt: now + ttlMs,
      userScoped,
    },
  ];
  try {
    await writeRawDirect(key, serialized);
    await writeRawDirect(CACHE_INDEX_KEY, JSON.stringify(nextIndex));
  } catch {
    // QuotaExceededError fallback: drop oldest half and retry once
    const sorted = entries.slice().sort((a, b) => a.lastAccessAt - b.lastAccessAt);
    const dropCount = Math.max(1, Math.ceil(sorted.length / 2));
    for (const victim of sorted.slice(0, dropCount)) {
      await removeRaw(victim.key);
    }
    try {
      await writeRawDirect(key, serialized);
      await writeRawDirect(
        CACHE_INDEX_KEY,
        JSON.stringify([...sorted.slice(dropCount), nextIndex[nextIndex.length - 1]])
      );
    } catch {
      // ignore if storage remains full
    }
  }
}

export class OfflineCacheService {
  public static getMemory<T>(key: string): CachedEnvelope<T> | null {
    const hit = memoryMap.get(`${GENERIC_CACHE_PREFIX}${key}`);
    if (!hit) return null;
    if (hit.expiresAt && isEntryExpired(hit.expiresAt)) {
      memoryMap.delete(`${GENERIC_CACHE_PREFIX}${key}`);
      return null;
    }
    return hit;
  }

  public static async setSavedFirst<T>(
    key: string,
    data: T,
    ttlMs: number = CACHE_TTL_MS.DEFAULT,
    userScoped: boolean = false
  ): Promise<void> {
    const fullKey = `${GENERIC_CACHE_PREFIX}${key}`;
    const envelope: CachedEnvelope<T> = {
      data,
      updatedAt: Date.now(),
      expiresAt: Date.now() + ttlMs,
    };
    memoryMap.set(fullKey, envelope);
    await writeWithBudget(fullKey, JSON.stringify(envelope), ttlMs, userScoped);
  }

  public static async getSavedFirst<T>(key: string): Promise<CachedEnvelope<T> | null> {
    const fullKey = `${GENERIC_CACHE_PREFIX}${key}`;
    const mem = this.getMemory<T>(key);
    if (mem) return mem;
    const raw = await readRaw(fullKey);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as CachedEnvelope<T>;
      if (parsed?.expiresAt && isEntryExpired(parsed.expiresAt)) {
        await removeRaw(fullKey);
        return null;
      }
      if (parsed && 'data' in parsed && typeof parsed.updatedAt === 'number') {
        memoryMap.set(fullKey, parsed);
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  public static async clearUserScoped(): Promise<void> {
    const index = await readIndex();
    const kept: CacheMetaEntry[] = [];
    for (const entry of index) {
      if (entry.userScoped) {
        await removeRaw(entry.key);
      } else {
        kept.push(entry);
      }
    }
    await writeRawDirect(CACHE_INDEX_KEY, JSON.stringify(kept)).catch(() => {});
  }

  public static async saveRestaurants<T>(restaurants: T[]): Promise<void> {
    if (!Array.isArray(restaurants) || restaurants.length === 0) return;
    const envelope: CachedEnvelope<T[]> = { data: restaurants, updatedAt: Date.now() };
    await writeWithBudget(RESTAURANTS_CACHE_KEY, JSON.stringify(envelope), CACHE_TTL_MS.FEED);
  }

  public static async getRestaurants<T>(): Promise<CachedEnvelope<T[]> | null> {
    const raw = await readRaw(RESTAURANTS_CACHE_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as CachedEnvelope<T[]>;
      return Array.isArray(parsed?.data) ? parsed : null;
    } catch {
      return null;
    }
  }

  public static async saveMenu<T>(restaurantId: string, menuPayload: T): Promise<void> {
    if (!restaurantId) return;
    const envelope: CachedEnvelope<T> = { data: menuPayload, updatedAt: Date.now() };
    await writeWithBudget(`${MENU_CACHE_PREFIX}${restaurantId}`, JSON.stringify(envelope), CACHE_TTL_MS.MENU);
  }

  public static async getMenu<T>(restaurantId: string): Promise<CachedEnvelope<T> | null> {
    if (!restaurantId) return null;
    const raw = await readRaw(`${MENU_CACHE_PREFIX}${restaurantId}`);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as CachedEnvelope<T>;
      return parsed?.data ? parsed : null;
    } catch {
      return null;
    }
  }

  public static async saveHomeFeed<T>(cacheKey: string, payload: T): Promise<void> {
    if (!cacheKey || !payload) return;
    const envelope: CachedEnvelope<T> = { data: payload, updatedAt: Date.now() };
    await writeWithBudget(`${HOME_FEED_CACHE_PREFIX}${cacheKey}`, JSON.stringify(envelope), CACHE_TTL_MS.FEED);
  }

  public static async getHomeFeed<T>(cacheKey: string): Promise<CachedEnvelope<T> | null> {
    if (!cacheKey) return null;
    const raw = await readRaw(`${HOME_FEED_CACHE_PREFIX}${cacheKey}`);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as CachedEnvelope<T>;
      return parsed?.data ? parsed : null;
    } catch {
      return null;
    }
  }

  public static async saveDiscoveryFeed<T>(cacheKey: string, payload: T): Promise<void> {
    if (!cacheKey || !payload) return;
    const envelope: CachedEnvelope<T> = { data: payload, updatedAt: Date.now() };
    await writeWithBudget(`${DISCOVERY_FEED_CACHE_PREFIX}${cacheKey}`, JSON.stringify(envelope), CACHE_TTL_MS.FEED);
  }

  public static async getDiscoveryFeed<T>(cacheKey: string): Promise<CachedEnvelope<T> | null> {
    if (!cacheKey) return null;
    const raw = await readRaw(`${DISCOVERY_FEED_CACHE_PREFIX}${cacheKey}`);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as CachedEnvelope<T>;
      return parsed?.data ? parsed : null;
    } catch {
      return null;
    }
  }
}
