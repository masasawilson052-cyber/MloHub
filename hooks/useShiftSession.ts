import { useState, useEffect, useCallback, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { authStorage } from '../lib/authStorage';
import {
  unlockAlertAudio,
  playChime,
  isWebAudioUnlocked,
  stopAlertSpeech,
  releaseNativeAudioPlayers,
} from '../services/orderAlertAudio';
import { PushNotificationService } from '../services/pushNotifications.service';
import { PortalWorkspaceRepository } from '../repositories/portalWorkspace.repository';

const KEEP_AWAKE_TAG = 'mlohub-restaurant-shift';

export function getDarEsSalaamDateKey(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Dar_es_Salaam',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to UTC+3 offset
  }
  const eat = new Date(date.getTime() + 3 * 3600 * 1000);
  return eat.toISOString().slice(0, 10);
}

function storageKeyForRestaurant(restaurantId: string): string {
  return `mlohub_shift_day_${restaurantId}`;
}

export interface ShiftSessionState {
  isHydrated: boolean;
  isShiftActive: boolean;
  isConfirmingSound: boolean;
  needsAudioReunlock: boolean;
  wakeLockActive: boolean;
  startShiftAndTestSound: () => Promise<void>;
  replayTestSound: () => Promise<void>;
  confirmShiftAudio: () => Promise<void>;
  reunlockAudio: () => Promise<void>;
  endShift: () => Promise<void>;
}

export function useShiftSession(
  restaurantId: string | undefined,
  language: 'en' | 'sw',
  branchId?: string
): ShiftSessionState {
  const [isHydrated, setIsHydrated] = useState(false);
  const [isShiftActive, setIsShiftActive] = useState(false);
  const [isConfirmingSound, setIsConfirmingSound] = useState(false);
  const [needsAudioReunlock, setNeedsAudioReunlock] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const wakeLockSentinelRef = useRef<any>(null);

  const acquireWakeLock = useCallback(async () => {
    if (Platform.OS === 'web') {
      try {
        const nav: any = typeof navigator !== 'undefined' ? navigator : null;
        if (nav?.wakeLock?.request && document.visibilityState === 'visible') {
          if (wakeLockSentinelRef.current && !wakeLockSentinelRef.current.released) {
            setWakeLockActive(true);
            return;
          }
          const sentinel = await nav.wakeLock.request('screen');
          wakeLockSentinelRef.current = sentinel;
          setWakeLockActive(true);
          sentinel.addEventListener?.('release', () => {
            setWakeLockActive(false);
          });
        }
      } catch {
        setWakeLockActive(false);
      }
      return;
    }

    try {
      const KeepAwake = require('expo-keep-awake');
      if (KeepAwake?.activateKeepAwakeAsync) {
        await KeepAwake.activateKeepAwakeAsync(KEEP_AWAKE_TAG);
        setWakeLockActive(true);
      }
    } catch {
      setWakeLockActive(false);
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    if (Platform.OS === 'web') {
      try {
        if (wakeLockSentinelRef.current && !wakeLockSentinelRef.current.released) {
          await wakeLockSentinelRef.current.release();
        }
      } catch {
        // ignore
      }
      wakeLockSentinelRef.current = null;
      setWakeLockActive(false);
      return;
    }

    try {
      const KeepAwake = require('expo-keep-awake');
      if (KeepAwake?.deactivateKeepAwake) {
        await KeepAwake.deactivateKeepAwake(KEEP_AWAKE_TAG);
      }
    } catch {
      // ignore
    }
    setWakeLockActive(false);
  }, []);

  // Hydrate same-day persisted shift for this device + restaurant
  useEffect(() => {
    let active = true;
    if (!restaurantId) {
      setIsHydrated(true);
      return;
    }
    const hydrate = async () => {
      try {
        const storedDay = await authStorage.getItem(storageKeyForRestaurant(restaurantId));
        const today = getDarEsSalaamDateKey();
        if (!active) return;
        if (storedDay === today) {
          setIsShiftActive(true);
          if (Platform.OS === 'web' && !isWebAudioUnlocked()) {
            setNeedsAudioReunlock(true);
          } else {
            await acquireWakeLock();
          }
        } else {
          setIsShiftActive(false);
          setNeedsAudioReunlock(false);
        }
      } catch {
        if (active) setIsShiftActive(false);
      } finally {
        if (active) setIsHydrated(true);
      }
    };
    void hydrate();
    return () => {
      active = false;
    };
  }, [restaurantId, acquireWakeLock]);

  // Re-acquire web wake lock when tab returns to visible during an active shift
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined' || !isShiftActive) return;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void acquireWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isShiftActive, acquireWakeLock]);

  // Auto-resume suspended Web AudioContext on the first user gesture after page reload
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !isShiftActive || !needsAudioReunlock) {
      return;
    }
    const onGesture = async () => {
      const unlocked = await unlockAlertAudio();
      if (unlocked) {
        setNeedsAudioReunlock(false);
        await acquireWakeLock();
      }
    };
    window.addEventListener('pointerdown', onGesture, { once: true });
    window.addEventListener('keydown', onGesture, { once: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [isShiftActive, needsAudioReunlock, acquireWakeLock]);

  // Send portal_heartbeat every 60s while shift is active AND when app returns to foreground
  useEffect(() => {
    if (!isShiftActive || !branchId) return;
    const deviceLabel =
      Platform.OS === 'web'
        ? typeof navigator !== 'undefined' && /Android|iPad|Tablet/i.test(navigator.userAgent || '')
          ? 'Kitchen Tablet Web'
          : 'Portal Web'
        : `Kitchen ${Platform.OS}`;
    const appVersion = process.env.EXPO_PUBLIC_BUILD_COMMIT || '1.0.0';
    const ping = () => {
      void PortalWorkspaceRepository.sendHeartbeat(branchId, deviceLabel, appVersion).catch(() => undefined);
    };
    ping();
    const timer = setInterval(ping, 60_000);

    const onWebVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        ping();
      }
    };
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onWebVisible);
    }
    const appStateSub = AppState.addEventListener?.('change', (nextState) => {
      if (nextState === 'active') ping();
    });

    return () => {
      clearInterval(timer);
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onWebVisible);
      }
      appStateSub?.remove?.();
    };
  }, [isShiftActive, branchId]);

  // Release wake lock on unmount
  useEffect(() => {
    return () => {
      void releaseWakeLock();
      stopAlertSpeech();
      releaseNativeAudioPlayers();
    };
  }, [releaseWakeLock]);

  const startShiftAndTestSound = useCallback(async () => {
    const unlocked = await unlockAlertAudio();
    await acquireWakeLock();
    await playChime('shift-test');
    setNeedsAudioReunlock(Platform.OS === 'web' && !unlocked);
    setIsConfirmingSound(true);
  }, [acquireWakeLock]);

  const replayTestSound = useCallback(async () => {
    await unlockAlertAudio();
    await playChime('shift-test');
  }, []);

  const confirmShiftAudio = useCallback(async () => {
    if (restaurantId) {
      await authStorage.setItem(storageKeyForRestaurant(restaurantId), getDarEsSalaamDateKey()).catch(() => undefined);
    }
    setIsConfirmingSound(false);
    setIsShiftActive(true);
    setNeedsAudioReunlock(false);
    // Request push permission right after Start shift (never at login)
    if (Platform.OS !== 'web') {
      void PushNotificationService.promptRestaurantPushAfterShiftStart(language === 'sw');
    }
  }, [restaurantId, language]);

  const reunlockAudio = useCallback(async () => {
    const unlocked = await unlockAlertAudio();
    await acquireWakeLock();
    if (unlocked) {
      setNeedsAudioReunlock(false);
      await playChime('shift-test');
    }
  }, [acquireWakeLock]);

  const endShift = useCallback(async () => {
    if (restaurantId) {
      await authStorage.removeItem(storageKeyForRestaurant(restaurantId)).catch(() => undefined);
    }
    stopAlertSpeech();
    await releaseWakeLock();
    setIsShiftActive(false);
    setIsConfirmingSound(false);
    setNeedsAudioReunlock(false);
  }, [restaurantId, releaseWakeLock]);

  return {
    isHydrated,
    isShiftActive,
    isConfirmingSound,
    needsAudioReunlock,
    wakeLockActive,
    startShiftAndTestSound,
    replayTestSound,
    confirmShiftAudio,
    reunlockAudio,
    endShift,
  };
}
