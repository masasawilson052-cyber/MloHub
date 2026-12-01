import React from 'react';
import { Order } from '../../../types/domain';
import { ShiftSessionState } from '../../../hooks/useShiftSession';
import { NewOrderAlertState } from '../../../hooks/useNewOrderAlert';
import { PortalConnectionSafetyState } from '../../../hooks/usePortalConnectionSafety';
import { StartShiftOverlay } from './StartShiftOverlay';
import { OfflineWarningBar } from './OfflineWarningBar';
import { NewOrderAlertBanner } from './NewOrderAlertBanner';

export interface PortalAlertsLayerProps {
  restaurantName: string;
  branchName?: string;
  language: 'en' | 'sw';
  shift: ShiftSessionState;
  alerts: NewOrderAlertState;
  connection: PortalConnectionSafetyState;
  onOpenOrder: (order: Order) => void;
}

export const PortalAlertsLayer: React.FC<PortalAlertsLayerProps> = ({
  restaurantName,
  branchName,
  language,
  shift,
  alerts,
  connection,
  onOpenOrder,
}) => {
  const showStartOverlay = shift.isHydrated && (!shift.isShiftActive || shift.isConfirmingSound);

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
