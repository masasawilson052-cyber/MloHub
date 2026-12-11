import { useState, useEffect, useCallback, useRef } from 'react';
import { Platform } from 'react-native';
import { supabase, isSupabaseConfigured } from '../../../lib/supabase';
import {
  AdminLiveOpsRepository,
  AdminLiveOpsSnapshot,
} from '../../../repositories/adminLiveOps.repository';
import { unlockAlertAudio, playChime } from '../../../services/orderAlertAudio';

const FALLBACK_POLL_MS = 20_000;

export function useAdminLiveOps(enabled: boolean = true) {
  const [snapshot, setSnapshot] = useState<AdminLiveOpsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [realtimeLive, setRealtimeLive] = useState(false);
  const [soundShiftActive, setSoundShiftActive] = useState(false);

  const seenRedIdsRef = useRef<Set<string>>(new Set());
  const hasHydratedRef = useRef(false);
  const soundActiveRef = useRef(false);
  soundActiveRef.current = soundShiftActive;

  const refresh = useCallback(async () => {
    try {
      setError(null);
      const data = await AdminLiveOpsRepository.getLiveOps();
      setSnapshot(data);

      const redIds = data.problems.filter((p) => p.severity === 'RED').map((p) => p.problemId);
      const hasNewRed = redIds.some((id) => !seenRedIdsRef.current.has(id));
      seenRedIdsRef.current = new Set(redIds);

      if (hasHydratedRef.current && hasNewRed && soundActiveRef.current) {
        void playChime('new-order');
      }
      hasHydratedRef.current = true;
    } catch (err: any) {
      setError(err?.message || 'Failed to load live operations.');
    } finally {
      setLoading(false);
    }
  }, []);

  const startSoundShift = useCallback(async () => {
    await unlockAlertAudio();
    await playChime('shift-test');
    setSoundShiftActive(true);
  }, []);

  const stopSoundShift = useCallback(() => {
    setSoundShiftActive(false);
  }, []);

  // Initial load + Realtime subscription on orders & payments
  useEffect(() => {
    if (!enabled) return;
    void refresh();

    if (!isSupabaseConfigured()) return;

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void refresh();
      }, 450);
    };

    const channel = supabase
      .channel('admin-live-ops-board')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_issues' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'refund_requests' }, scheduleRefresh)
      .subscribe((status) => {
        setRealtimeLive(status === 'SUBSCRIBED');
      });

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      void supabase.removeChannel(channel);
      setRealtimeLive(false);
    };
  }, [enabled, refresh]);

  // Fallback polling every 20s whenever realtime is not connected
  useEffect(() => {
    if (!enabled || realtimeLive) return;
    const interval = setInterval(() => {
      void refresh();
    }, FALLBACK_POLL_MS);
    return () => clearInterval(interval);
  }, [enabled, realtimeLive, refresh]);

  // Browser tab title: '(N) MloHub Admin' when red problems exist
  const redCount = snapshot ? snapshot.problems.filter((p) => p.severity === 'RED').length : 0;
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    document.title = redCount > 0 ? `(${redCount}) MloHub Admin` : 'MloHub Admin';
    return () => {
      if (typeof document !== 'undefined') document.title = 'MloHub Admin';
    };
  }, [redCount]);

  return {
    snapshot,
    loading,
    error,
    realtimeLive,
    redCount,
    soundShiftActive,
    startSoundShift,
    stopSoundShift,
    refresh,
  };
}
