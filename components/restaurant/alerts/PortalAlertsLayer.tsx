import React, { useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import { MenuItem, Order, RestaurantBranch } from '../../../types/domain';
import { ShiftSessionState } from '../../../hooks/useShiftSession';
import { NewOrderAlertState } from '../../../hooks/useNewOrderAlert';
import { PortalConnectionSafetyState } from '../../../hooks/usePortalConnectionSafety';
import { OpenShopChecklistState } from '../../../hooks/useOpenShopChecklist';
import { BannerHost, PrioritizedBannerItem } from '../../ui/BannerHost';
import { PortalOpeningSheet, OpeningSheetStep } from './PortalOpeningSheet';
import { NewOrderAlertBanner } from './NewOrderAlertBanner';
import { OpenShopChecklistModal } from '../open-shop/OpenShopChecklistModal';
import { BatteryGuideModal } from './BatteryGuideModal';
import { authStorage } from '../../../lib/authStorage';
import {
  BATTERY_GUIDE_SEEN_KEY,
  isAlertTestStale,
  LAST_ALERT_TEST_KEY,
} from '../../../lib/batteryGuideLogic';
import { translate } from '../../../i18n/translate';

export interface PortalAlertsLayerProps {
  restaurantName: string;
  branchName?: string;
  activeBranch?: RestaurantBranch | null;
  menuItems?: MenuItem[];
  language: 'en' | 'sw';
  shift: ShiftSessionState;
  alerts: NewOrderAlertState;
  connection: PortalConnectionSafetyState;
  openShop?: OpenShopChecklistState;
  onOpenOrder: (order: Order) => void;
  onResumeAutoPausedBranch?: () => Promise<void>;
  onWorkspaceRefresh?: () => Promise<void>;
}

export const PortalAlertsLayer: React.FC<PortalAlertsLayerProps> = ({
  restaurantName,
  branchName,
  activeBranch,
  menuItems = [],
  language,
  shift,
  alerts,
  connection,
  openShop,
  onOpenOrder,
  onResumeAutoPausedBranch,
  onWorkspaceRefresh,
}) => {
  const [openingDismissed, setOpeningDismissed] = useState(false);
  const [openChecklistRequested, setOpenChecklistRequested] = useState(false);
  const [showBatteryGuide, setShowBatteryGuide] = useState(false);
  const [lastAlertTestAt, setLastAlertTestAt] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let active = true;
    void Promise.all([
      authStorage.getItem(LAST_ALERT_TEST_KEY),
      authStorage.getItem(BATTERY_GUIDE_SEEN_KEY),
    ]).then(([lastIso, seen]) => {
      if (!active) return;
      setLastAlertTestAt(lastIso);
      if (seen !== '1') {
        setShowBatteryGuide(true);
      }
    }).catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const isAutoPausedForMissed =
    activeBranch?.operationalMode === 'PAUSED' &&
    activeBranch?.pauseReason === 'MISSED_ORDERS' &&
    Boolean(onResumeAutoPausedBranch);

  // Single guided opening sheet: Step 1 (start shift) -> Step 2 (test sound) -> Step 3 (today's prices)
  const openingStep: OpeningSheetStep | null = useMemo(() => {
    if (!shift.isHydrated || openingDismissed) return null;
    if (!shift.isShiftActive) return 1;
    if (shift.isConfirmingSound) return 2;
    if (openShop && openShop.isVisible && !openChecklistRequested) return 3;
    return null;
  }, [shift.isHydrated, shift.isShiftActive, shift.isConfirmingSound, openShop, openingDismissed, openChecklistRequested]);

  // All portal status banners routed through BannerHost: only the highest-priority one shows, others under "N more"
  const prioritizedBanners = useMemo<PrioritizedBannerItem[]>(() => {
    const list: PrioritizedBannerItem[] = [];

    // Priority 50: Android alert test stale (> 7 days)
    if (Platform.OS === 'android' && lastAlertTestAt !== undefined && isAlertTestStale(lastAlertTestAt)) {
      list.push({
        id: 'portal-alert-test-stale',
        priority: 50,
        variant: 'warning',
        title: translate('portal.batteryGuide.staleChipTitle', language),
        message: translate('portal.batteryGuide.staleChipMsg', language),
        actionLabel: translate('portal.batteryGuide.testAlert', language),
        onAction: () => setShowBatteryGuide(true),
      });
    }

    // Priority 100: Offline
    if (connection.isOffline) {
      list.push({
        id: 'portal-offline',
        priority: 100,
        variant: 'error',
        title: translate('portal.banner.offlineTitle', language),
        message: translate('portal.banner.offlineMsg', language),
        actionLabel: translate('portal.banner.reconnect', language),
        onAction: () => {
          void connection.triggerManualReconnect();
        },
      });
    }

    // Priority 90: Auto-paused due to missed orders
    if (isAutoPausedForMissed && onResumeAutoPausedBranch) {
      list.push({
        id: 'portal-auto-paused',
        priority: 90,
        variant: 'error',
        title: translate('portal.banner.autoPausedTitle', language),
        message: translate('portal.banner.autoPausedMsg', language),
        actionLabel: translate('portal.banner.resume', language),
        onAction: () => {
          void onResumeAutoPausedBranch();
        },
      });
    }

    // Priority 80: Alerts off / audio locked
    if (shift.isShiftActive && shift.needsAudioReunlock) {
      list.push({
        id: 'portal-alerts-off',
        priority: 80,
        variant: 'warning',
        title: translate('portal.banner.alertsOffTitle', language),
        message: translate('portal.banner.alertsOffMsg', language),
        actionLabel: translate('portal.banner.turnOnAlerts', language),
        onAction: () => {
          void shift.reunlockAudio();
        },
      });
    }

    // Priority 70: Prices not confirmed recently
    if (openShop && activeBranch?.id && openShop.isPricesStale && shift.isShiftActive) {
      list.push({
        id: 'portal-prices-stale',
        priority: 70,
        variant: 'warning',
        title: translate('portal.banner.pricesStaleTitle', language),
        message: translate('portal.banner.pricesStaleMsg', language),
        actionLabel: translate('portal.banner.confirmPrices', language),
        onAction: () => {
          setOpenChecklistRequested(true);
          openShop.openChecklist(1);
        },
      });
    }

    // Priority 50: Install app on web tablet/phone (not already standalone)
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const isStandalone =
        window.matchMedia?.('(display-mode: standalone)')?.matches ||
        (window.navigator as any)?.standalone === true;
      if (!isStandalone) {
        list.push({
          id: 'portal-install-pwa',
          priority: 50,
          variant: 'info',
          title: translate('portal.banner.installTitle', language),
          message: translate('portal.banner.installMsg', language),
        });
      }
    }

    return list;
  }, [
    connection,
    isAutoPausedForMissed,
    onResumeAutoPausedBranch,
    shift,
    openShop,
    activeBranch?.id,
    language,
  ]);

  return (
    <>
      <PortalOpeningSheet
        visible={openingStep !== null}
        step={openingStep ?? 1}
        restaurantName={restaurantName}
        branchName={branchName}
        language={language}
        onStartShift={() => {
          void shift.startShiftAndTestSound();
        }}
        onReplaySound={() => {
          void shift.replayTestSound();
        }}
        onConfirmSound={() => {
          void shift.confirmShiftAudio();
        }}
        onReviewPrices={() => {
          setOpenChecklistRequested(true);
          openShop?.openChecklist(1);
        }}
        onSkipPrices={() => {
          openShop?.dismissForNow();
          setOpeningDismissed(true);
        }}
        onClose={() => {
          if (openingStep === 3) openShop?.dismissForNow();
          setOpeningDismissed(true);
        }}
      />

      {openShop && activeBranch?.id && (
        <OpenShopChecklistModal
          visible={openShop.isVisible && openChecklistRequested}
          initialStep={openShop.initialStep}
          branchId={activeBranch.id}
          branchName={activeBranch.name || branchName}
          menuItems={menuItems}
          language={language}
          onCompleted={async () => {
            setOpenChecklistRequested(false);
            await openShop.markCompletedToday();
          }}
          onDismiss={() => {
            setOpenChecklistRequested(false);
            openShop.dismissForNow();
          }}
          onDataUpdated={async () => {
            if (onWorkspaceRefresh) await onWorkspaceRefresh();
          }}
        />
      )}

      <NewOrderAlertBanner
        unacknowledgedCount={alerts.unacknowledgedCount}
        oldestOrder={alerts.oldestOrder}
        nowMs={alerts.nowMs}
        isMuted={alerts.isMuted}
        muteRemainingSeconds={alerts.muteRemainingSeconds}
        language={language}
        onOpenOrder={onOpenOrder}
        onMuteTwoMinutes={alerts.muteForTwoMinutes}
      />

      <BannerHost banners={prioritizedBanners} />

      <BatteryGuideModal
        visible={showBatteryGuide}
        restaurantId={activeBranch?.restaurantId}
        onClose={() => setShowBatteryGuide(false)}
        onAlertTested={(iso) => setLastAlertTestAt(iso)}
      />
    </>
  );
};
