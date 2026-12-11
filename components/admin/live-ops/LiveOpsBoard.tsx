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
        showToast({ message: isSw ? 'Ujumbe wa kukumbusha umetumwa (Push + SMS).' : 'Push + SMS reminder sent to restaurant.', type: 'success' });
      } else if (pendingAction.kind === 'PAUSE_BRANCH') {
        await AdminLiveOpsRepository.pauseBranch(pendingAction.targetId, reason, 30);
        showToast({ message: isSw ? 'Tawi limesimamishwa kwa dakika 30.' : 'Branch paused for 30 minutes.', type: 'success' });
      } else if (pendingAction.kind === 'CANCEL_AND_REFUND') {
        await AdminLiveOpsRepository.cancelAndRefundOrder(pendingAction.targetId, reason);
        showToast({ message: isSw ? 'Oda imeghairiwa na marejesho yameombwa.' : 'Order cancelled and refund requested.', type: 'success' });
      } else if (pendingAction.kind === 'MARK_ISSUE_HANDLED') {
        await AdminLiveOpsRepository.markIssueHandled(pendingAction.targetId, reason);
        showToast({ message: isSw ? 'Tatizo limewekwa kuwa limetatuliwa.' : 'Order issue marked as handled.', type: 'success' });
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
            <Text style={{ fontSize: 18, fontWeight: '900', color: colors.textPrimary }}>
              {isSw ? 'Uendeshaji wa Moja kwa Moja (Live)' : 'Live Operations Board'}
            </Text>
          </View>
          <Text style={{ fontSize: 12, color: colors.textSecondary }}>
            {live.realtimeLive
              ? isSw ? 'Realtime imeunganishwa • Inasasisha papo hapo' : 'Realtime connected • Updating live'
              : isSw ? 'Inasasisha kila sekunde 20 (fallback)' : 'Polling fallback every 20s'}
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
            <Text style={{ fontSize: 12, fontWeight: '800', color: live.soundShiftActive ? colors.success : colors.onPrimary }}>
              {live.soundShiftActive
                ? isSw ? 'Sauti Imewashwa' : 'Alerts Active'
                : isSw ? 'Anza Zamu (Sauti)' : 'Start Shift (Sound)'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={{ paddingHorizontal: 11, paddingVertical: 8, borderRadius: Radii.full, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: 4 }}
            onPress={() => void live.refresh()}
          >
            <Ionicons name="refresh" size={15} color={colors.textPrimary} />
            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textPrimary }}>
              {isSw ? 'Sasisha' : 'Refresh'}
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
              <Text style={{ fontSize: 13.5, fontWeight: '900', color: colors.danger }}>
                {isSw ? `Matukio Yaliyo Wazi (${openIncidents.length})` : `Open Platform Incidents (${openIncidents.length})`}
              </Text>
            </View>
            {openIncidents.map((inc) => (
              <View key={inc.id} style={{ backgroundColor: colors.card, borderRadius: 8, padding: 10, borderWidth: 1, borderColor: colors.border }}>
                <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.textPrimary }}>
                  {inc.switchKey}{inc.scopeValue ? ` • ${inc.scopeValue}` : ''}
                </Text>
                <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>{inc.openReason}</Text>
                <Text style={{ fontSize: 11, color: colors.textTertiary, marginTop: 3 }}>
                  {inc.openedByName} • {new Date(inc.openedAt).toLocaleString()}
                </Text>
              </View>
            ))}
          </View>
        )}
        {!!live.error && (
          <View style={{ backgroundColor: colors.dangerSoft, borderRadius: Radii.md, padding: 12 }}>
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.danger }}>{live.error}</Text>
          </View>
        )}

        {live.loading && !live.snapshot ? (
          <ActivityIndicator color={colors.primary} style={{ marginVertical: 40 }} />
        ) : (
          <>
            {/* Problems Section */}
            <View style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: colors.textPrimary }}>
                  {isSw ? `Oda Zenye Matatizo (${problems.length})` : `Problem Orders (${problems.length})`}
                </Text>
                {live.redCount > 0 && (
                  <View style={{ backgroundColor: colors.danger, paddingHorizontal: 9, paddingVertical: 3, borderRadius: Radii.full }}>
                    <Text style={{ fontSize: 11, fontWeight: '800', color: colors.onPrimary }}>
                      {live.redCount} {isSw ? 'DHARURA' : 'CRITICAL'}
                    </Text>
                  </View>
                )}
              </View>

              {problems.length === 0 ? (
                <View style={{ backgroundColor: colors.successSoft, borderRadius: Radii.md, borderWidth: 1, borderColor: colors.success, padding: 18, alignItems: 'center', gap: 4 }}>
                  <Ionicons name="checkmark-circle" size={28} color={colors.success} />
                  <Text style={{ fontSize: 14, fontWeight: '800', color: colors.success }}>
                    {isSw ? 'Kila kitu kiko sawa — hakuna oda zenye matatizo!' : 'All clear — zero problem orders right now!'}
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
              <Text style={{ fontSize: 14, fontWeight: '800', color: colors.textPrimary }}>
                {isSw
                  ? `Migahawa Iliyo Wazi Isiyojibu (${silentBranches.length})`
                  : `Open Branches Not Answering (${silentBranches.length})`}
              </Text>
              {silentBranches.length === 0 ? (
                <Text style={{ fontSize: 12.5, color: colors.textSecondary }}>
                  {isSw ? 'Migahawa yote iliyo wazi ina mawasiliano mazuri.' : 'All open branches are answering normally.'}
                </Text>
              ) : (
                silentBranches.map((b) => (
                  <View
                    key={b.branchId}
                    style={{ backgroundColor: colors.card, borderRadius: Radii.md, borderWidth: 1, borderColor: colors.warning, padding: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}
                  >
                    <View style={{ flex: 1, minWidth: 160 }}>
                      <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.textPrimary }}>
                        {b.restaurantName} • {b.branchName}
                      </Text>
                      <Text style={{ fontSize: 12, color: colors.warning, fontWeight: '700' }}>
                        {b.minutesSilent != null
                          ? isSw ? `Kimya kwa dakika ${b.minutesSilent}` : `Silent for ${b.minutesSilent} min`
                          : isSw ? 'Hakuna zamu iliyoanza (heartbeat)' : 'No shift heartbeat yet'}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {b.contactPhone ? (
                        <TouchableOpacity
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.primarySoft, paddingHorizontal: 10, paddingVertical: 7, borderRadius: Radii.sm }}
                          onPress={() => void Linking.openURL(`tel:${b.contactPhone}`)}
                        >
                          <Ionicons name="call-outline" size={14} color={colors.primary} />
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.primary }}>
                            {isSw ? 'Piga' : 'Call'}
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
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.warning }}>
                          {isSw ? 'Simamisha' : 'Pause'}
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
