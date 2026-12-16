import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Typography } from '../../../theme/typography';
import { useLanguage } from '../../../context/LanguageContext';
import { useTheme } from '../../../context/ThemeContext';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Chip } from '../../ui/Chip';
import { EmptyState } from '../../ui/EmptyState';
import { Skeleton } from '../../ui/Skeleton';
import { Toast } from '../../ui/Toast';
import { formatDateTime, formatRelativeTime } from '../../../utils/format';
import { AdminLiveOpsRepository } from '../../../repositories/adminLiveOps.repository';
import { useAdminLiveOps } from '../live-ops/useAdminLiveOps';
import { LiveOpsCountsBar } from '../live-ops/LiveOpsCountsBar';
import { LiveOpsProblemCard } from '../live-ops/LiveOpsProblemCard';
import { LiveOpsActionModal, PendingLiveOpsAction } from '../live-ops/LiveOpsActionModal';
import { OrderPiiDetailModal } from '../live-ops/OrderPiiDetailModal';
import { OperationsLiveOrdersTab } from './OperationsLiveOrdersTab';

type OpsTab = 'NEEDS_ACTION' | 'LIVE_ORDERS' | 'KITCHENS' | 'INCIDENTS';

export function OperationsScreen() {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const live = useAdminLiveOps(true);

  const [tab, setTab] = useState<OpsTab>('NEEDS_ACTION');
  const [pendingAction, setPendingAction] = useState<PendingLiveOpsAction | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [inspectOrderId, setInspectOrderId] = useState<string | null>(null);
  const [toastState, setToastState] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const problems = live.snapshot?.problems || [];
  const autoPaused = live.snapshot?.autoPausedBranches || [];
  const offlineAlerts = live.snapshot?.offlineAlerts || [];
  const p1Cases = live.snapshot?.p1Cases || [];
  const kitchens = live.snapshot?.kitchens || [];
  const incidents = live.snapshot?.openIncidents || [];

  const needsActionCount = problems.length + autoPaused.length + offlineAlerts.length + p1Cases.length;

  const zoneOptions = useMemo(() => {
    const set = new Set<string>();
    kitchens.forEach((k) => {
      if (k.ward) set.add(k.ward);
    });
    return Array.from(set).sort();
  }, [kitchens]);

  const executeAction = async (reason: string) => {
    if (!pendingAction) return;
    setActionBusy(true);
    try {
      if (pendingAction.kind === 'NUDGE_ACCEPT') {
        await AdminLiveOpsRepository.nudgeRestaurantAccept(pendingAction.targetId, reason);
        setToastState({ msg: t('admin.liveOpsBoard.pushSmsReminderSent'), type: 'success' });
      } else if (pendingAction.kind === 'PAUSE_BRANCH') {
        await AdminLiveOpsRepository.pauseBranch(pendingAction.targetId, reason, 30);
        setToastState({ msg: t('admin.liveOpsBoard.branchPausedFor30'), type: 'success' });
      } else if (pendingAction.kind === 'CANCEL_AND_REFUND') {
        await AdminLiveOpsRepository.cancelAndRefundOrder(pendingAction.targetId, reason);
        setToastState({ msg: t('admin.liveOpsBoard.orderCancelledAndRefund'), type: 'success' });
      } else if (pendingAction.kind === 'MARK_ISSUE_HANDLED') {
        await AdminLiveOpsRepository.markIssueHandled(pendingAction.targetId, reason);
        setToastState({ msg: t('admin.liveOpsBoard.orderIssueMarkedAs'), type: 'success' });
      }
      setPendingAction(null);
      await live.refresh();
    } catch (err) {
      setToastState({ msg: err instanceof Error ? err.message : t('common.error'), type: 'error' });
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          <Text style={styles.title}>{t('admin.operations.title')}</Text>
          <Text style={styles.subtitle}>{t('admin.operations.subtitle')}</Text>
        </View>
        <View style={styles.headerActions}>
          <Button
            title={live.soundShiftActive ? t('admin.liveOpsBoard.alertsActive') : t('admin.liveOpsBoard.startShiftSound')}
            variant={live.soundShiftActive ? 'secondary' : 'primary'}
            size="sm"
            onPress={() => (live.soundShiftActive ? live.stopSoundShift() : void live.startSoundShift())}
          />
          <Button title={t('admin.adminRestaurantHealth.refresh')} variant="tertiary" size="sm" onPress={() => void live.refresh()} />
        </View>
      </View>

      {live.snapshot && <LiveOpsCountsBar counts={live.snapshot.counts} language={language} colors={colors} />}

      <View style={styles.tabsRow}>
        <Chip label={t('admin.operations.tab.NEEDS_ACTION', { count: String(needsActionCount) })} selected={tab === 'NEEDS_ACTION'} onPress={() => setTab('NEEDS_ACTION')} />
        <Chip label={t('admin.operations.tab.LIVE_ORDERS')} selected={tab === 'LIVE_ORDERS'} onPress={() => setTab('LIVE_ORDERS')} />
        <Chip label={t('admin.operations.tab.KITCHENS', { count: String(kitchens.length) })} selected={tab === 'KITCHENS'} onPress={() => setTab('KITCHENS')} />
        <Chip label={t('admin.operations.tab.INCIDENTS', { count: String(incidents.length) })} selected={tab === 'INCIDENTS'} onPress={() => setTab('INCIDENTS')} />
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {tab === 'NEEDS_ACTION' && (
          live.loading && !live.snapshot ? (
            <Skeleton height={96} />
          ) : needsActionCount === 0 ? (
            <EmptyState title={t('admin.operations.noNeedsAction')} icon="checkmark-circle-outline" />
          ) : (
            <View style={styles.section}>
              {offlineAlerts.length > 0 && (
                <Card style={styles.groupCard}>
                  <Text style={styles.groupTitle}>{t('admin.operations.offlineKitchensTitle', { count: String(offlineAlerts.length) })}</Text>
                  {offlineAlerts.map((a) => (
                    <View key={a.id} style={styles.rowBetween}>
                      <View style={styles.flex1}>
                        <Text style={styles.boldText}>{`${a.restaurantName} · ${a.branchName}`}</Text>
                        <Text style={styles.metaText}>{t('admin.operations.waitingOrdersCount', { count: String(a.waitingOrdersCount) })}</Text>
                      </View>
                      <Button
                        title={t('admin.liveOpsBoard.pause')}
                        size="sm"
                        variant="secondary"
                        onPress={() => setPendingAction({ kind: 'PAUSE_BRANCH', targetId: a.branchId, titleEn: 'Pause Offline Branch', titleSw: 'Simamisha Tawi', subtitle: `${a.restaurantName} · ${a.branchName}` })}
                      />
                    </View>
                  ))}
                </Card>
              )}

              {autoPaused.length > 0 && (
                <Card style={styles.groupCard}>
                  <Text style={styles.groupTitle}>{t('admin.operations.autoPausedTitle', { count: String(autoPaused.length) })}</Text>
                  {autoPaused.map((b) => (
                    <View key={b.branchId} style={styles.rowBetween}>
                      <Text style={styles.boldText}>{`${b.restaurantName} · ${b.branchName}`}</Text>
                      <Badge label={t('admin.operations.pausedBadge')} variant="warning" />
                    </View>
                  ))}
                </Card>
              )}

              {p1Cases.length > 0 && (
                <Card style={styles.groupCard}>
                  <Text style={styles.groupTitle}>{t('admin.operations.p1CasesTitle', { count: String(p1Cases.length) })}</Text>
                  {p1Cases.map((c) => (
                    <View key={c.id} style={styles.rowBetween}>
                      <Text style={styles.boldText}>{`${c.caseNumber} · ${c.subject}`}</Text>
                      <Badge label="P1" variant="error" />
                    </View>
                  ))}
                </Card>
              )}

              {problems.map((p) => (
                <LiveOpsProblemCard
                  key={p.problemId}
                  problem={p}
                  language={language}
                  colors={colors}
                  onInspectOrder={setInspectOrderId}
                  onTriggerAction={setPendingAction}
                />
              ))}
            </View>
          )
        )}

        {tab === 'LIVE_ORDERS' && <OperationsLiveOrdersTab zoneOptions={zoneOptions} />}

        {tab === 'KITCHENS' && (
          kitchens.length === 0 ? (
            <EmptyState title={t('admin.operations.noKitchens')} icon="restaurant-outline" />
          ) : (
            <View style={styles.section}>
              {kitchens.map((k) => (
                <Card key={k.branchId} style={styles.groupCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.boldText}>{`${k.restaurantName} · ${k.branchName}`}</Text>
                    <View style={styles.badgeRow}>
                      <Badge label={k.isOnline ? t('admin.operations.onlineBadge') : t('admin.operations.offlineBadge')} variant={k.isOnline ? 'success' : 'error'} />
                      {k.operationalMode === 'PAUSED' && <Badge label={t('admin.operations.pausedBadge')} variant="warning" />}
                      {k.operationalMode === 'BUSY' && <Badge label={t('admin.operations.busyBadge')} variant="warning" />}
                    </View>
                  </View>
                  <Text style={styles.metaText}>
                    {`${k.lastSeenAt ? t('admin.operations.lastSeen', { time: formatRelativeTime(k.lastSeenAt, language) }) : t('admin.operations.neverSeen')} · ${t('admin.operations.openOrdersCount', { count: String(k.openOrdersCount) })}`}
                  </Text>
                </Card>
              ))}
            </View>
          )
        )}

        {tab === 'INCIDENTS' && (
          incidents.length === 0 ? (
            <EmptyState title={t('admin.operations.noIncidents')} icon="shield-checkmark-outline" />
          ) : (
            <View style={styles.section}>
              {incidents.map((inc) => (
                <Card key={inc.id} style={styles.groupCard}>
                  <Text style={styles.boldText}>{`${inc.switchKey}${inc.scopeValue ? ` · ${inc.scopeValue}` : ''}`}</Text>
                  <Text style={styles.metaText}>{inc.openReason}</Text>
                  <Text style={styles.metaText}>{`${inc.openedByName} · ${formatDateTime(inc.openedAt, language)}`}</Text>
                </Card>
              ))}
            </View>
          )
        )}
      </ScrollView>

      <LiveOpsActionModal action={pendingAction} language={language} colors={colors} busy={actionBusy} onCancel={() => setPendingAction(null)} onConfirm={executeAction} />
      <OrderPiiDetailModal orderId={inspectOrderId} language={language} colors={colors} onClose={() => setInspectOrderId(null)} />
      <Toast visible={Boolean(toastState)} message={toastState?.msg || ''} type={toastState?.type || 'info'} onDismiss={() => setToastState(null)} />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    root: { flex: 1, gap: Spacing.md },
    headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: Spacing.sm },
    headerText: { flex: 1, minWidth: 220 },
    title: { ...Typography.title, color: colors.textPrimary },
    subtitle: { ...Typography.caption, color: colors.textSecondary },
    headerActions: { flexDirection: 'row', gap: Spacing.xs },
    tabsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    scroll: { flex: 1 },
    scrollContent: { paddingBottom: Spacing.xl },
    section: { gap: Spacing.sm },
    groupCard: { padding: Spacing.md, gap: Spacing.xs },
    groupTitle: { ...Typography.heading, color: colors.textPrimary },
    rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.xs, flexWrap: 'wrap' },
    badgeRow: { flexDirection: 'row', gap: Spacing.xs },
    flex1: { flex: 1 },
    boldText: { ...Typography.body, fontWeight: '600', color: colors.textPrimary },
    metaText: { ...Typography.caption, color: colors.textSecondary },
  });
