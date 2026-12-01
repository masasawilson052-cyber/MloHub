import React from 'react';
import { Order, RestaurantBranch } from '../../../types/domain';
import { ShiftSessionState } from '../../../hooks/useShiftSession';
import { NewOrderAlertState } from '../../../hooks/useNewOrderAlert';
import { PortalConnectionSafetyState } from '../../../hooks/usePortalConnectionSafety';
import { StartShiftOverlay } from './StartShiftOverlay';
import { OfflineWarningBar } from './OfflineWarningBar';
import { NewOrderAlertBanner } from './NewOrderAlertBanner';
import { BranchAutoPausedBanner } from './BranchAutoPausedBanner';

export interface PortalAlertsLayerProps {
  restaurantName: string;
  branchName?: string;
  activeBranch?: RestaurantBranch | null;
  language: 'en' | 'sw';
  shift: ShiftSessionState;
  alerts: NewOrderAlertState;
  connection: PortalConnectionSafetyState;
  onOpenOrder: (order: Order) => void;
  onResumeAutoPausedBranch?: () => Promise<void>;
}

export const PortalAlertsLayer: React.FC<PortalAlertsLayerProps> = ({
  restaurantName,
  branchName,
  activeBranch,
  language,
  shift,
  alerts,
  connection,
  onOpenOrder,
  onResumeAutoPausedBranch,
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
    </>
  );
};
