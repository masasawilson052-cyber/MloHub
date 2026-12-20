import { useEffect, useState } from 'react';
import { supabase, isSupabaseConfigured } from './supabase';

let activeFlagKeys: string[] = [];
const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // Ignore listener errors
    }
  });
}

export function getActiveFeatureFlags(): string[] {
  return activeFlagKeys;
}

export function isFeatureFlagActive(key: string): boolean {
  return activeFlagKeys.includes(key);
}

export function setActiveFeatureFlagsForTest(keys: string[]): void {
  activeFlagKeys = [...keys];
  notifyListeners();
}

export function useFeatureFlag(key: string): boolean {
  const [active, setActive] = useState(() => isFeatureFlagActive(key));
  useEffect(() => {
    setActive(isFeatureFlagActive(key));
    const onUpdate = () => setActive(isFeatureFlagActive(key));
    listeners.add(onUpdate);
    return () => {
      listeners.delete(onUpdate);
    };
  }, [key]);
  return active;
}

export function getCustomerTabVisibility(flags: { customMeals: boolean; reservations: boolean }) {
  return {
    customHref: flags.customMeals ? ('/custom' as const) : null,
    bookingsHref: flags.reservations ? ('/bookings' as const) : null,
  };
}

export async function refreshFeatureFlags(deviceId?: string | null): Promise<string[]> {
  if (!isSupabaseConfigured()) return activeFlagKeys;
  try {
    const { data, error } = await supabase.rpc('get_feature_flags', {
      p_device_id: deviceId || null,
    });
    if (error || !data || typeof data !== 'object') return activeFlagKeys;
    const keys: string[] = [];
    for (const [key, val] of Object.entries(data as Record<string, { active?: boolean }>)) {
      if (val && val.active === true) keys.push(key);
    }
    activeFlagKeys = keys;
    notifyListeners();
    return activeFlagKeys;
  } catch {
    return activeFlagKeys;
  }
}
