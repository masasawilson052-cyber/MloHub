import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

const RESTAURANTS_CACHE_KEY = '@mlohub_cache_restaurants_v1';
const MENU_CACHE_PREFIX = '@mlohub_cache_menu_v1_';
const HOME_FEED_CACHE_PREFIX = '@mlohub_cache_home_feed_v1_';
const DISCOVERY_FEED_CACHE_PREFIX = '@mlohub_cache_discovery_feed_v1_';

export interface CachedEnvelope<T> {
  data: T;
  updatedAt: number;
}

async function readItem(key: string): Promise<string | null> {
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
    return await AsyncStorage.getItem(key);
  } catch {
    return null;
  }
}

async function writeItem(key: string, value: string): Promise<void> {
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
      return;
    }
    await AsyncStorage.setItem(key, value);
  } catch {}
}

export class OfflineCacheService {
  public static async saveRestaurants<T>(restaurants: T[]): Promise<void> {
    if (!Array.isArray(restaurants) || restaurants.length === 0) return;
    const envelope: CachedEnvelope<T[]> = { data: restaurants, updatedAt: Date.now() };
    await writeItem(RESTAURANTS_CACHE_KEY, JSON.stringify(envelope));
  }

  public static async getRestaurants<T>(): Promise<CachedEnvelope<T[]> | null> {
    const raw = await readItem(RESTAURANTS_CACHE_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as CachedEnvelope<T[]>;
      if (Array.isArray(parsed?.data) && typeof parsed?.updatedAt === 'number') {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  public static async saveMenu<T>(restaurantId: string, menuPayload: T): Promise<void> {
    if (!restaurantId) return;
    const envelope: CachedEnvelope<T> = { data: menuPayload, updatedAt: Date.now() };
    await writeItem(`${MENU_CACHE_PREFIX}${restaurantId}`, JSON.stringify(envelope));
  }

  public static async getMenu<T>(restaurantId: string): Promise<CachedEnvelope<T> | null> {
    if (!restaurantId) return null;
    const raw = await readItem(`${MENU_CACHE_PREFIX}${restaurantId}`);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as CachedEnvelope<T>;
      if (parsed?.data && typeof parsed?.updatedAt === 'number') {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  public static async saveHomeFeed<T>(cacheKey: string, payload: T): Promise<void> {
    if (!cacheKey || !payload) return;
    const envelope: CachedEnvelope<T> = { data: payload, updatedAt: Date.now() };
    await writeItem(`${HOME_FEED_CACHE_PREFIX}${cacheKey}`, JSON.stringify(envelope));
  }

  public static async getHomeFeed<T>(cacheKey: string): Promise<CachedEnvelope<T> | null> {
    if (!cacheKey) return null;
    const raw = await readItem(`${HOME_FEED_CACHE_PREFIX}${cacheKey}`);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as CachedEnvelope<T>;
      if (parsed?.data && typeof parsed?.updatedAt === 'number') {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  public static async saveDiscoveryFeed<T>(cacheKey: string, payload: T): Promise<void> {
    if (!cacheKey || !payload) return;
    const envelope: CachedEnvelope<T> = { data: payload, updatedAt: Date.now() };
    await writeItem(`${DISCOVERY_FEED_CACHE_PREFIX}${cacheKey}`, JSON.stringify(envelope));
  }

  public static async getDiscoveryFeed<T>(cacheKey: string): Promise<CachedEnvelope<T> | null> {
    if (!cacheKey) return null;
    const raw = await readItem(`${DISCOVERY_FEED_CACHE_PREFIX}${cacheKey}`);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as CachedEnvelope<T>;
      if (parsed?.data && typeof parsed?.updatedAt === 'number') {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  public static formatUpdatedAgo(updatedAt: number, language: 'en' | 'sw' | string): string {
    const mins = Math.max(1, Math.round((Date.now() - updatedAt) / 60000));
    if (mins < 60) {
      return language === 'sw'
        ? `Imesasishwa dakika ${mins} zilizopita`
        : `Updated ${mins} min ago`;
    }
    const hrs = Math.round(mins / 60);
    return language === 'sw'
      ? `Imesasishwa saa ${hrs} zilizopita`
      : `Updated ${hrs} hr ago`;
  }
}
