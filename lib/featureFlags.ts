import { supabase, isSupabaseConfigured } from './supabase';

let activeFlagKeys: string[] = [];

export function getActiveFeatureFlags(): string[] {
  return activeFlagKeys;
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
    return activeFlagKeys;
  } catch {
    return activeFlagKeys;
  }
}
