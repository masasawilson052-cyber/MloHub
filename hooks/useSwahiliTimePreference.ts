import { useState, useEffect, useCallback } from 'react';
import { authStorage } from '../lib/authStorage';
import { isSwahiliTimeEnabled, setSwahiliTimeEnabled } from '../utils/eatTime';

const SWAHILI_TIME_STORAGE_KEY = 'mlohub_swahili_time';

export async function hydrateSwahiliTimePreference(): Promise<boolean> {
  try {
    const raw = await authStorage.getItem(SWAHILI_TIME_STORAGE_KEY);
    const enabled = raw === 'true';
    setSwahiliTimeEnabled(enabled);
    return enabled;
  } catch {
    return false;
  }
}

export function useSwahiliTimePreference() {
  const [swahiliTimeEnabled, setState] = useState<boolean>(() => isSwahiliTimeEnabled());

  useEffect(() => {
    let active = true;
    void hydrateSwahiliTimePreference().then((enabled) => {
      if (active) setState(enabled);
    });
    return () => {
      active = false;
    };
  }, []);

  const setSwahiliTimePreference = useCallback(async (enabled: boolean) => {
    const next = Boolean(enabled);
    setSwahiliTimeEnabled(next);
    setState(next);
    try {
      await authStorage.setItem(SWAHILI_TIME_STORAGE_KEY, next ? 'true' : 'false');
    } catch {
      // ignore storage failure
    }
  }, []);

  return { swahiliTimeEnabled, setSwahiliTimePreference };
}
