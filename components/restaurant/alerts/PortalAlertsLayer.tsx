import React from 'react';
import { MenuItem, Order, RestaurantBranch } from '../../../types/domain';
import { ShiftSessionState } from '../../../hooks/useShiftSession';
import { NewOrderAlertState } from '../../../hooks/useNewOrderAlert';
import { PortalConnectionSafetyState } from '../../../hooks/usePortalConnectionSafety';
import { OpenShopChecklistState } from '../../../hooks/useOpenShopChecklist';
import { StartShiftOverlay } from './StartShiftOverlay';
import { OfflineWarningBar } from './OfflineWarningBar';
import { NewOrderAlertBanner } from './NewOrderAlertBanner';
import { BranchAutoPausedBanner } from './BranchAutoPausedBanner';
import { PriceConfirmationReminderBar } from './PriceConfirmationReminderBar';
import { OpenShopChecklistModal } from '../open-shop/OpenShopChecklistModal';
import { PwaInstallBanner } from '../../common/PwaInstallBanner';
import { WebPushAlertButton } from '../../common/WebPushAlertButton';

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
  const showStartOverlay = shift.isHydrated && (!shift.isShiftActive || shift.isConfirmingSound);
  const isAutoPausedForMissed =
    activeBranch?.operationalMode === 'PAUSED' &&
    activeBranch?.pauseReason === 'MISSED_ORDERS' &&
    Boolean(onResumeAutoPausedBranch);

  return (
    <>
      <StartShiftOverlay
        visible={showStartOverlay}
        restaurantName={restaurantName}
        branchName={branchName}
        isConfirmingSound={shift.isConfirmingSound}
        language={language}
        onStartShift={() => {
          void shift.startShiftAndTestSound();
        }}
        onReplayTestSound={() => {
          void shift.replayTestSound();
        }}
        onConfirmHeard={() => {
          void shift.confirmShiftAudio();
        }}
      />

      {openShop && activeBranch?.id && (
        <OpenShopChecklistModal
          visible={openShop.isVisible && !showStartOverlay}
          initialStep={openShop.initialStep}
          branchId={activeBranch.id}
          branchName={activeBranch.name || branchName}
          menuItems={menuItems}
          language={language}
          onCompleted={openShop.markCompletedToday}
          onDismiss={openShop.dismissForNow}
          onDataUpdated={async () => {
            if (onWorkspaceRefresh) await onWorkspaceRefresh();
          }}
        />
      )}

      <OfflineWarningBar
        isOffline={connection.isOffline}
        needsAudioReunlock={shift.isShiftActive && shift.needsAudioReunlock}
        language={language}
        onReconnect={() => {
          void connection.triggerManualReconnect();
        }}
        onReunlockAudio={() => {
          void shift.reunlockAudio();
        }}
      />

      {openShop && activeBranch?.id && (
        <PriceConfirmationReminderBar
          visible={openShop.isPricesStale && shift.isShiftActive && !showStartOverlay}
          pricesConfirmedAt={activeBranch.pricesConfirmedAt}
          language={language}
          onConfirmPress={() => openShop.openChecklist(1)}
        />
      )}

      {isAutoPausedForMissed && onResumeAutoPausedBranch && (
        <BranchAutoPausedBanner
          visible={true}
          branchName={activeBranch?.name || branchName}
          missedCount={activeBranch?.consecutiveMissedOrders || 2}
          language={language}
          onResume={onResumeAutoPausedBranch}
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

      <PwaInstallBanner mode="kitchen" />
      <WebPushAlertButton variant="kitchen" />
    </>
  );
};
