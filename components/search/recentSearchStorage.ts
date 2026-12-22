import AsyncStorage from '@react-native-async-storage/async-storage';

const RECENT_STORAGE_KEY = '@mlohub_recent_searches_v2';

export async function loadRecentSearches(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((s): s is string => typeof s === 'string').slice(0, 8)
      : [];
  } catch {
    return [];
  }
}

export async function saveRecentSearches(items: string[]): Promise<void> {
  try {
    await AsyncStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(items.slice(0, 8)));
  } catch {
    // ignore storage failures
  }
}

export function pushRecentSearchItem(current: string[], term: string): string[] {
  const clean = term.trim();
  if (!clean) return current;
  return [
    clean,
    ...current.filter((item) => item.toLowerCase() !== clean.toLowerCase()),
  ].slice(0, 8);
}
