import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useTheme } from '../../../context/ThemeContext';
import { useToast } from '../../../context/ToastContext';
import { translate } from '../../../i18n/translate';
import { formatDateOnly, formatMoney } from '../../../utils/format';
import { AdminCashReport, CashOnDeliveryRepository } from '../../../repositories/cashOnDelivery.repository';
import { createAdminCashStyles } from './AdminCashStyles';

interface Props {
  language: 'en' | 'sw';
}

export const AdminCashReportPanel: React.FC<Props> = ({ language }) => {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const styles = useMemo(() => createAdminCashStyles(colors), [colors]);

  const [report, setReport] = useState<AdminCashReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await CashOnDeliveryRepository.getAdminReport(30);
      setReport(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load cash report', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const runAction = async (fn: () => Promise<unknown>, fallback: string) => {
    setBusy(true);
    try {
      await fn();
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : fallback, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !report) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  if (!report) return null;

  const isV2 = report.settings.settlement_engine === 'V2';
  const cashOn = report.settings.cash_enabled;

  return (
    <View style={styles.container}>
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionTitle}>{translate('admin.cash.platformSwitch', language)}</Text>
            {!isV2 ? <Text style={styles.subText}>{translate('admin.cash.requiresV2', language)}</Text> : null}
          </View>
          <TouchableOpacity
            style={[styles.toggleBtn, cashOn && styles.toggleBtnActive]}
            disabled={busy || (!cashOn && !isV2)}
            onPress={() =>
              runAction(
                () =>
                  CashOnDeliveryRepository.updatePlatformSettings({
                    cashEnabled: !cashOn,
                    reason: !cashOn ? 'Admin enabled platform cash on delivery' : 'Admin disabled platform cash on delivery',
                  }),
                'Could not update cash switch'
              )
            }
          >
            <Text style={[styles.toggleText, cashOn && styles.toggleTextActive]}>
              {cashOn ? translate('admin.cash.enabled', language) : translate('admin.cash.disabled', language)}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>{translate('admin.cash.ageingTitle', language)}</Text>
        <View style={styles.ageingRow}>
          <View style={styles.ageingBox}>
            <Text style={styles.ageingLabel}>{translate('admin.cash.bucket07', language)}</Text>
            <Text style={styles.ageingVal}>{formatMoney(report.receivables_ageing.bucket_0_7_tzs)}</Text>
          </View>
          <View style={styles.ageingBox}>
            <Text style={styles.ageingLabel}>{translate('admin.cash.bucket814', language)}</Text>
            <Text style={styles.ageingVal}>{formatMoney(report.receivables_ageing.bucket_8_14_tzs)}</Text>
          </View>
          <View style={styles.ageingBox}>
            <Text style={styles.ageingLabel}>{translate('admin.cash.bucket1530', language)}</Text>
            <Text style={styles.ageingVal}>{formatMoney(report.receivables_ageing.bucket_15_30_tzs)}</Text>
          </View>
          <View style={styles.ageingBox}>
            <Text style={styles.ageingLabel}>{translate('admin.cash.bucket30Plus', language)}</Text>
            <Text style={[styles.ageingVal, { color: colors.danger }]}>
              {formatMoney(report.receivables_ageing.bucket_30_plus_tzs)}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>{translate('admin.cash.byRestaurant', language)}</Text>
        {report.by_restaurant.map((r) => (
          <View key={r.restaurant_id} style={styles.listItem}>
            <View style={{ flex: 1 }}>
              <Text style={styles.itemTitle}>{r.restaurant_name}</Text>
              <Text style={styles.itemMeta}>
                {`${r.completed_orders}/${r.total_orders} · ${formatMoney(r.completed_cash_tzs)}`}
              </Text>
              {r.cash_suspended_for_debt ? (
                <Text style={styles.dangerTag}>{translate('admin.cash.suspendedDebt', language)}</Text>
              ) : null}
            </View>
            <TouchableOpacity
              style={styles.actionBtn}
              disabled={busy}
              onPress={() =>
                runAction(
                  () =>
                    CashOnDeliveryRepository.setRestaurantApproval(
                      r.restaurant_id,
                      !r.cash_approved_by_admin,
                      !r.cash_approved_by_admin ? 'Admin approved COD' : 'Admin revoked COD'
                    ),
                  'Approval update failed'
                )
              }
            >
              <Text style={styles.actionBtnText}>
                {r.cash_approved_by_admin
                  ? translate('admin.cash.revokeRestaurant', language)
                  : translate('admin.cash.approveRestaurant', language)}
              </Text>
            </TouchableOpacity>
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>{translate('admin.cash.incidentsTitle', language)}</Text>
        {report.incidents.length === 0 ? (
          <Text style={styles.subText}>{translate('admin.cash.emptyIncidents', language)}</Text>
        ) : (
          report.incidents.map((inc) => (
            <View key={inc.id} style={styles.listItem}>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemTitle}>{`${inc.restaurant_name} · ${inc.reason_code}`}</Text>
                <Text style={styles.itemMeta}>{`${formatDateOnly(inc.reported_at, language)} — ${inc.note}`}</Text>
              </View>
              {inc.admin_waived ? (
                <Text style={styles.subText}>{translate('admin.cash.waived', language)}</Text>
              ) : (
                <TouchableOpacity
                  style={styles.actionBtn}
                  disabled={busy}
                  onPress={() =>
                    runAction(
                      () => CashOnDeliveryRepository.waiveIncident(inc.id, 'Waived after admin review'),
                      'Waive failed'
                    )
                  }
                >
                  <Text style={styles.actionBtnText}>{translate('admin.cash.waiveIncident', language)}</Text>
                </TouchableOpacity>
              )}
            </View>
          ))
        )}
      </View>
    </View>
  );
};
