import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useToast } from '../../../context/ToastContext';
import { translate } from '../../../i18n/translate';
import { formatMoney } from '../../../utils/format';
import {
  AdminBalanceSort,
  AdminBalancesPayload,
  AdminRestaurantBalanceRow,
  RestaurantBalanceRepository,
} from '../../../repositories/restaurantBalance.repository';
import { AdminBalanceModals } from './AdminBalanceModals';
import { createAdminBalanceStyles } from './AdminBalanceStyles';

interface Props {
  currentUserId?: string;
  language: 'en' | 'sw';
}

export const AdminRestaurantBalancesPanel: React.FC<Props> = ({ currentUserId, language }) => {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const styles = useMemo(() => createAdminBalanceStyles(colors), [colors]);

  const [sort, setSort] = useState<AdminBalanceSort>('OWED_TO_MLOHUB');
  const [data, setData] = useState<AdminBalancesPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const [statementTarget, setStatementTarget] = useState<AdminRestaurantBalanceRow | null>(null);
  const [adjTarget, setAdjTarget] = useState<AdminRestaurantBalanceRow | null>(null);
  const [adjDirection, setAdjDirection] = useState<'CREDIT_RESTAURANT' | 'DEBIT_RESTAURANT'>('CREDIT_RESTAURANT');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const payload = await RestaurantBalanceRepository.getAdminBalances(sort, 100, 0);
      setData(payload);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load balances', 'error');
    } finally {
      setLoading(false);
    }
  }, [sort, showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSubmitAdjustment = async () => {
    if (!adjTarget) return;
    const amt = parseInt(adjAmount.replace(/[^0-9]/g, ''), 10);
    if (!amt || amt <= 0 || adjReason.trim().length < 5) {
      showToast(translate('admin.balances.reasonLabel', language), 'error');
      return;
    }
    setBusy(true);
    try {
      await RestaurantBalanceRepository.requestAdjustment({
        restaurantId: adjTarget.restaurant_id,
        direction: adjDirection,
        amountTzs: amt,
        reason: adjReason.trim(),
      });
      setAdjTarget(null);
      setAdjAmount('');
      setAdjReason('');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Adjustment request failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAction = async (fn: () => Promise<unknown>, fallbackErr: string) => {
    setBusy(true);
    try {
      await fn();
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : fallbackErr, 'error');
    } finally {
      setBusy(false);
    }
  };

  const sortOptions: { key: AdminBalanceSort; labelKey: string }[] = [
    { key: 'OWED_TO_MLOHUB', labelKey: 'admin.balances.sortOwedToUs' },
    { key: 'OWED_TO_RESTAURANT', labelKey: 'admin.balances.sortOwedToThem' },
    { key: 'ON_HOLD', labelKey: 'admin.balances.sortOnHold' },
    { key: 'NAME', labelKey: 'admin.balances.sortName' },
  ];

  const nextEngine = data?.active_engine === 'V1' ? 'V2' : 'V1';

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        <Text style={styles.engineBadge}>
          {translate('admin.balances.activeEngine', language, { engine: data?.active_engine ?? 'V1' })}
        </Text>
        <TouchableOpacity
          style={styles.switchBtn}
          disabled={busy || !data}
          onPress={() =>
            handleAction(
              () => RestaurantBalanceRepository.requestEngineSwitch(nextEngine, `Switch to ${nextEngine}`),
              'Switch request failed'
            )
          }
        >
          <Ionicons name="swap-horizontal-outline" size={16} color={colors.primary} />
          <Text style={styles.switchBtnText}>
            {translate('admin.balances.switchEngine', language, { engine: nextEngine })}
          </Text>
        </TouchableOpacity>
      </View>

      {data && data.pending_engine_switches.length > 0 ? (
        <View style={styles.pendingBox}>
          <Text style={styles.pendingTitle}>{translate('admin.balances.pendingEngineSwitches', language)}</Text>
          {data.pending_engine_switches.map((sw) => {
            const isSame = currentUserId && sw.requested_by === currentUserId;
            return (
              <View key={sw.id} style={styles.pendingRow}>
                <Text style={styles.pendingText}>{`${sw.from_engine} -> ${sw.to_engine}: ${sw.reason}`}</Text>
                {isSame ? (
                  <Text style={styles.awaitingText}>{translate('admin.balances.awaitingOtherAdmin', language)}</Text>
                ) : (
                  <View style={styles.btnPair}>
                    <TouchableOpacity
                      style={styles.approveBtn}
                      disabled={busy}
                      onPress={() => handleAction(() => RestaurantBalanceRepository.approveEngineSwitch(sw.id, true), 'Approval failed')}
                    >
                      <Text style={styles.approveText}>{translate('admin.balances.approve', language)}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.rejectBtn}
                      disabled={busy}
                      onPress={() => handleAction(() => RestaurantBalanceRepository.approveEngineSwitch(sw.id, false), 'Rejection failed')}
                    >
                      <Text style={styles.rejectText}>{translate('admin.balances.reject', language)}</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      ) : null}

      {data && data.pending_adjustments.length > 0 ? (
        <View style={styles.pendingBox}>
          <Text style={styles.pendingTitle}>{translate('admin.balances.pendingAdjustments', language)}</Text>
          {data.pending_adjustments.map((adj) => {
            const isSame = currentUserId && adj.requested_by === currentUserId;
            return (
              <View key={adj.id} style={styles.pendingRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.pendingText}>{`${adj.restaurant_name} · ${formatMoney(adj.amount_tzs)}`}</Text>
                  <Text style={styles.pendingSub}>{adj.reason}</Text>
                </View>
                {isSame ? (
                  <Text style={styles.awaitingText}>{translate('admin.balances.awaitingOtherAdmin', language)}</Text>
                ) : (
                  <View style={styles.btnPair}>
                    <TouchableOpacity
                      style={styles.approveBtn}
                      disabled={busy}
                      onPress={() => handleAction(() => RestaurantBalanceRepository.approveAdjustment(adj.id, true), 'Approval failed')}
                    >
                      <Text style={styles.approveText}>{translate('admin.balances.approve', language)}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.rejectBtn}
                      disabled={busy}
                      onPress={() => handleAction(() => RestaurantBalanceRepository.approveAdjustment(adj.id, false), 'Rejection failed')}
                    >
                      <Text style={styles.rejectText}>{translate('admin.balances.reject', language)}</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sortRow}>
        {sortOptions.map((opt) => {
          const active = sort === opt.key;
          return (
            <TouchableOpacity
              key={opt.key}
              style={[styles.sortChip, active && styles.sortChipActive]}
              onPress={() => setSort(opt.key)}
            >
              <Text style={[styles.sortChipText, active && styles.sortChipTextActive]}>
                {translate(opt.labelKey, language)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : !data || data.rows.length === 0 ? (
        <Text style={styles.emptyText}>{translate('admin.balances.empty', language)}</Text>
      ) : (
        <View style={styles.list}>
          {data.rows.map((row) => (
            <View key={row.restaurant_id} style={styles.rowCard}>
              <View style={styles.rowHeader}>
                <Text style={styles.restName}>{row.restaurant_name}</Text>
                <Text style={styles.schedTag}>{row.payout_schedule}</Text>
              </View>

              <View style={styles.metricsRow}>
                <View style={styles.metric}>
                  <Text style={styles.metricLabel}>{translate('restaurant.balance.available', language)}</Text>
                  <Text style={[styles.metricVal, { color: colors.success }]}>{formatMoney(row.available_tzs)}</Text>
                </View>
                <View style={styles.metric}>
                  <Text style={styles.metricLabel}>{translate('restaurant.balance.pending', language)}</Text>
                  <Text style={[styles.metricVal, { color: colors.warning }]}>{formatMoney(row.pending_tzs)}</Text>
                </View>
                <View style={styles.metric}>
                  <Text style={styles.metricLabel}>{translate('restaurant.balance.onHold', language)}</Text>
                  <Text style={[styles.metricVal, { color: colors.info }]}>{formatMoney(row.on_hold_tzs)}</Text>
                </View>
                <View style={styles.metric}>
                  <Text style={styles.metricLabel}>{translate('restaurant.balance.owedToMlohub', language)}</Text>
                  <Text style={[styles.metricVal, { color: colors.danger }]}>{formatMoney(row.owed_to_mlohub_tzs)}</Text>
                </View>
              </View>

              <View style={styles.actionsRow}>
                <TouchableOpacity style={styles.actionBtn} onPress={() => setStatementTarget(row)}>
                  <Ionicons name="document-text-outline" size={15} color={colors.primary} />
                  <Text style={styles.actionBtnText}>{translate('admin.balances.viewStatement', language)}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.actionBtn} onPress={() => setAdjTarget(row)}>
                  <Ionicons name="create-outline" size={15} color={colors.textPrimary} />
                  <Text style={[styles.actionBtnText, { color: colors.textPrimary }]}>
                    {translate('admin.balances.newAdjustment', language)}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </View>
      )}

      <AdminBalanceModals
        language={language}
        busy={busy}
        statementTarget={statementTarget}
        adjTarget={adjTarget}
        adjDirection={adjDirection}
        adjAmount={adjAmount}
        adjReason={adjReason}
        onCloseStatement={() => setStatementTarget(null)}
        onCloseAdj={() => setAdjTarget(null)}
        onChangeAdjDirection={setAdjDirection}
        onChangeAdjAmount={setAdjAmount}
        onChangeAdjReason={setAdjReason}
        onSubmitAdj={handleSubmitAdjustment}
      />
    </View>
  );
};
