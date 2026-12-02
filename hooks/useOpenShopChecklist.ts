import { useState, useEffect, useCallback } from 'react';
import { authStorage } from '../lib/authStorage';
import { getDarEsSalaamDateKey } from './useShiftSession';
import { isPriceConfirmationStale, isLargePriceChange } from '../utils/openShopHelpers';

export { isPriceConfirmationStale, isLargePriceChange };

function storageKeyForBranch(branchId: string): string {
  return `mlohub_open_shop_day_${branchId}`;
}

export interface OpenShopChecklistState {
  isHydrated: boolean;
  isCompletedToday: boolean;
  isVisible: boolean;
  initialStep: 1 | 2 | 3;
  isPricesStale: boolean;
  openChecklist: (step?: 1 | 2 | 3) => void;
  markCompletedToday: () => Promise<void>;
  dismissForNow: () => void;
}

export function useOpenShopChecklist(params: {
  branchId?: string | null;
  pricesConfirmedAt?: string | null;
  isShiftReady: boolean;
  hasMenuItems: boolean;
  canManageMenu: boolean;
}): OpenShopChecklistState {
  const { branchId, pricesConfirmedAt, isShiftReady, hasMenuItems, canManageMenu } = params;
  const [isHydrated, setIsHydrated] = useState(false);
  const [isCompletedToday, setIsCompletedToday] = useState(false);
  const [dismissedSession, setDismissedSession] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [initialStep, setInitialStep] = useState<1 | 2 | 3>(1);

  useEffect(() => {
    let active = true;
    setIsHydrated(false);
    setDismissedSession(false);
    setManualOpen(false);

    if (!branchId) {
      setIsCompletedToday(true);
      setIsHydrated(true);
      return;
    }

    (async () => {
      try {
        const stored = await authStorage.getItem(storageKeyForBranch(branchId));
        if (!active) return;
        const todayKey = getDarEsSalaamDateKey();
        setIsCompletedToday(stored === todayKey);
      } catch {
        if (active) setIsCompletedToday(false);
      } finally {
        if (active) setIsHydrated(true);
      }
    })();

    return () => {
      active = false;
    };
  }, [branchId]);

  const markCompletedToday = useCallback(async () => {
    setIsCompletedToday(true);
    setManualOpen(false);
    setDismissedSession(true);
    if (!branchId) return;
    try {
      await authStorage.setItem(storageKeyForBranch(branchId), getDarEsSalaamDateKey());
    } catch {
      // Non-fatal
    }
  }, [branchId]);

  const openChecklist = useCallback((step: 1 | 2 | 3 = 1) => {
    setInitialStep(step);
    setManualOpen(true);
  }, []);

  const dismissForNow = useCallback(() => {
    setManualOpen(false);
    setDismissedSession(true);
  }, []);

  const autoShow =
    isHydrated &&
    Boolean(branchId) &&
    canManageMenu &&
    isShiftReady &&
    hasMenuItems &&
    !isCompletedToday &&
    !dismissedSession;

  return {
    isHydrated,
    isCompletedToday,
    isVisible: manualOpen || autoShow,
    initialStep,
    isPricesStale: isPriceConfirmationStale(pricesConfirmedAt),
    openChecklist,
    markCompletedToday,
    dismissForNow,
  };
}
