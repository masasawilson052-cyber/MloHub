import { Typography } from '../../../theme/typography';
import { formatDateTime } from '../../../utils/format';
import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { useTheme } from '../../../context/ThemeContext';
import { useToast } from '../../../context/ToastContext';
import { AdminLiveOpsRepository } from '../../../repositories/adminLiveOps.repository';
import { useAdminLiveOps } from './useAdminLiveOps';
import { LiveOpsCountsBar } from './LiveOpsCountsBar';
import { LiveOpsProblemCard } from './LiveOpsProblemCard';
import { LiveOpsActionModal, PendingLiveOpsAction } from './LiveOpsActionModal';
import { OrderPiiDetailModal } from './OrderPiiDetailModal';
import { translate } from '../../../i18n/translate';

interface Props {
  language?: 'en' | 'sw';
  onRedCountChange?: (count: number) => void;
}

export const LiveOpsBoard: React.FC<Props> = ({ language = 'en', onRedCountChange }) => {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const isSw = language === 'sw';
  const live = useAdminLiveOps(true);
  const [pendingAction, setPendingAction] = useState<PendingLiveOpsAction | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [inspectOrderId, setInspectOrderId] = useState<string | null>(null);

  React.useEffect(() => {
    onRedCountChange?.(live.redCount);
  }, [live.redCount, onRedCountChange]);

  const executeAction = async (reason: string) => {
    if (!pendingAction) return;
    setActionBusy(true);
    try {
      if (pendingAction.kind === 'NUDGE_ACCEPT') {
        await AdminLiveOpsRepository.nudgeRestaurantAccept(pendingAction.targetId, reason);
        showToast({ message: translate("admin.liveOpsBoard.pushSmsReminderSent", isSw ? 'sw' : 'en'), type: 'success' });
      } else if (pendingAction.kind === 'PAUSE_BRANCH') {
        await AdminLiveOpsRepository.pauseBranch(pendingAction.targetId, reason, 30);
        showToast({ message: translate("admin.liveOpsBoard.branchPausedFor30", isSw ? 'sw' : 'en'), type: 'success' });
      } else if (pendingAction.kind === 'CANCEL_AND_REFUND') {
        await AdminLiveOpsRepository.cancelAndRefundOrder(pendingAction.targetId, reason);
        showToast({ message: translate("admin.liveOpsBoard.orderCancelledAndRefund", isSw ? 'sw' : 'en'), type: 'success' });
      } else if (pendingAction.kind === 'MARK_ISSUE_HANDLED') {
        await AdminLiveOpsRepository.markIssueHandled(pendingAction.targetId, reason);
        showToast({ message: translate("admin.liveOpsBoard.orderIssueMarkedAs", isSw ? 'sw' : 'en'), type: 'success' });
      }
      setPendingAction(null);
      await live.refresh();
    } finally {
      setActionBusy(false);
    }
  };

  const problems = live.snapshot?.problems || [];
  const silentBranches = live.snapshot?.unresponsiveBranches || [];
  const openIncidents = live.snapshot?.openIncidents || [];

  return (
    <View style={{ flex: 1, backgroundColor: colors.appBackground }}>
      {/* Top Bar */}
      <View style={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flex: 1, minWidth: 200 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: live.realtimeLive ? colors.success : colors.warning }} />
            <Text style={{ fontSize: Typography.heading.fontSize, fontWeight: '900', color: colors.textPrimary }}>
              {translate("admin.liveOpsBoard.liveOperationsBoard", isSw ? 'sw' : 'en')}
            </Text>
          </View>
          <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
            {live.realtimeLive
              ? translate("admin.liveOpsBoard.realtimeConnectedUpdatingLive", isSw ? 'sw' : 'en')
              : translate("admin.liveOpsBoard.pollingFallbackEvery20s", isSw ? 'sw' : 'en')}
          </Text>
        </View>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 12,
              paddingVertical: 8,
              borderRadius: Radii.full,
              backgroundColor: live.soundShiftActive ? colors.successSoft : colors.primary,
              borderWidth: live.soundShiftActive ? 1 : 0,
              borderColor: colors.success,
            }}
            onPress={() => (live.soundShiftActive ? live.stopSoundShift() : void live.startSoundShift())}
          >
            <Ionicons
              name={live.soundShiftActive ? 'volume-high' : 'play-circle-outline'}
              size={16}
              color={live.soundShiftActive ? colors.success : colors.onPrimary}
            />
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: live.soundShiftActive ? colors.success : colors.onPrimary }}>
              {live.soundShiftActive
                ? translate("admin.liveOpsBoard.alertsActive", isSw ? 'sw' : 'en')
                : translate("admin.liveOpsBoard.startShiftSound", isSw ? 'sw' : 'en')}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={{ paddingHorizontal: 11, paddingVertical: 8, borderRadius: Radii.full, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: 4 }}
            onPress={() => void live.refresh()}
          >
            <Ionicons name="refresh" size={15} color={colors.textPrimary} />
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textPrimary }}>
              {translate("admin.adminRestaurantHealth.refresh", isSw ? 'sw' : 'en')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {live.snapshot ? (
        <LiveOpsCountsBar counts={live.snapshot.counts} language={language} colors={colors} />
      ) : null}

      <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        {openIncidents.length > 0 && (
          <View style={{ backgroundColor: colors.dangerSoft, borderColor: colors.danger, borderWidth: 1, borderRadius: Radii.md, padding: 12, gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="warning" size={16} color={colors.danger} />
              <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '900', color: colors.danger }}>
                {translate("admin.liveOpsBoard.openPlatformIncidents", isSw ? 'sw' : 'en', { v0: openIncidents.length })}
              </Text>
            </View>
            {openIncidents.map((inc) => (
              <View key={inc.id} style={{ backgroundColor: colors.card, borderRadius: 8, padding: 10, borderWidth: 1, borderColor: colors.border }}>
                <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.textPrimary }}>
                  {inc.switchKey}{inc.scopeValue ? ` • ${inc.scopeValue}` : ''}
                </Text>
                <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary, marginTop: 2 }}>{inc.openReason}</Text>
                <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textTertiary, marginTop: 3 }}>
                  {inc.openedByName} • {formatDateTime(inc.openedAt, 'en')}
                </Text>
              </View>
            ))}
          </View>
        )}
        {!!live.error && (
          <View style={{ backgroundColor: colors.dangerSoft, borderRadius: Radii.md, padding: 12 }}>
            <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.danger }}>{live.error}</Text>
          </View>
        )}

        {live.loading && !live.snapshot ? (
          <ActivityIndicator color={colors.primary} style={{ marginVertical: 40 }} />
        ) : (
          <>
            {/* Problems Section */}
            <View style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.textPrimary }}>
                  {translate("admin.liveOpsBoard.problemOrders", isSw ? 'sw' : 'en', { v0: problems.length })}
                </Text>
                {live.redCount > 0 && (
                  <View style={{ backgroundColor: colors.danger, paddingHorizontal: 9, paddingVertical: 3, borderRadius: Radii.full }}>
                    <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.onPrimary }}>
                      {live.redCount} {translate("admin.liveOpsBoard.critical", isSw ? 'sw' : 'en')}
                    </Text>
                  </View>
                )}
              </View>

              {problems.length === 0 ? (
                <View style={{ backgroundColor: colors.successSoft, borderRadius: Radii.md, borderWidth: 1, borderColor: colors.success, padding: 18, alignItems: 'center', gap: 4 }}>
                  <Ionicons name="checkmark-circle" size={28} color={colors.success} />
                  <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.success }}>
                    {translate("admin.liveOpsBoard.allClearZeroProblem", isSw ? 'sw' : 'en')}
                  </Text>
                </View>
              ) : (
                problems.map((p) => (
                  <LiveOpsProblemCard
                    key={p.problemId}
                    problem={p}
                    language={language}
                    colors={colors}
                    onInspectOrder={setInspectOrderId}
                    onTriggerAction={setPendingAction}
                  />
                ))
              )}
            </View>

            {/* Open Branches Not Answering (> 3 min silent during opening hours) */}
            <View style={{ gap: 8 }}>
              <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.textPrimary }}>
                {translate("admin.liveOpsBoard.openBranchesNotAnswering", isSw ? 'sw' : 'en', { v0: silentBranches.length })}
              </Text>
              {silentBranches.length === 0 ? (
                <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary }}>
                  {translate("admin.liveOpsBoard.allOpenBranchesAre", isSw ? 'sw' : 'en')}
                </Text>
              ) : (
                silentBranches.map((b) => (
                  <View
                    key={b.branchId}
                    style={{ backgroundColor: colors.card, borderRadius: Radii.md, borderWidth: 1, borderColor: colors.warning, padding: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}
                  >
                    <View style={{ flex: 1, minWidth: 160 }}>
                      <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.textPrimary }}>
                        {b.restaurantName} • {b.branchName}
                      </Text>
                      <Text style={{ fontSize: Typography.caption.fontSize, color: colors.warning, fontWeight: '700' }}>
                        {b.minutesSilent != null
                          ? translate("admin.liveOpsBoard.silentForMin", isSw ? 'sw' : 'en', { v0: b.minutesSilent })
                          : translate("admin.liveOpsBoard.noShiftHeartbeatYet", isSw ? 'sw' : 'en')}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {b.contactPhone ? (
                        <TouchableOpacity
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.primarySoft, paddingHorizontal: 10, paddingVertical: 7, borderRadius: Radii.sm }}
                          onPress={() => void Linking.openURL(`tel:${b.contactPhone}`)}
                        >
                          <Ionicons name="call-outline" size={14} color={colors.primary} />
                          <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.primary }}>
                            {translate("admin.liveOpsBoard.call", isSw ? 'sw' : 'en')}
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                      <TouchableOpacity
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.warningSoft, paddingHorizontal: 10, paddingVertical: 7, borderRadius: Radii.sm }}
                        onPress={() =>
                          setPendingAction({
                            kind: 'PAUSE_BRANCH',
                            targetId: b.branchId,
                            titleEn: 'Pause Unresponsive Branch (30 min)',
                            titleSw: 'Simamisha Tawi Lisilojibu (Dakika 30)',
                            subtitle: `${b.restaurantName} • ${b.branchName}`,
                          })
                        }
                      >
                        <Ionicons name="pause-circle-outline" size={14} color={colors.warning} />
                        <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.warning }}>
                          {translate("admin.liveOpsBoard.pause", isSw ? 'sw' : 'en')}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))
              )}
            </View>
          </>
        )}
      </ScrollView>

      <LiveOpsActionModal
        action={pendingAction}
        language={language}
        colors={colors}
        busy={actionBusy}
        onCancel={() => setPendingAction(null)}
        onConfirm={executeAction}
      />

      <OrderPiiDetailModal
        orderId={inspectOrderId}
        language={language}
        colors={colors}
        onClose={() => setInspectOrderId(null)}
      />
    </View>
  );
};
