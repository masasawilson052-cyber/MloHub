import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { formatTzs } from '../../utils/formatters';
import {
  AdminPromoBudgetDashboard,
  AdminPromotionRow,
  PromotionsRepository,
} from '../../repositories/promotions.repository';

export const AdminPromotionsPanel: React.FC = () => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [loading, setLoading] = useState(true);
  const [dashboard, setDashboard] = useState<AdminPromoBudgetDashboard | null>(null);
  const [promos, setPromos] = useState<AdminPromotionRow[]>([]);
  const [pauseReason, setPauseReason] = useState('');
  const [voucherCode, setVoucherCode] = useState('');
  const [voucherDiscount, setVoucherDiscount] = useState('2000');
  const [voucherBudget, setVoucherBudget] = useState('50000');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [dash, list] = await Promise.all([
        PromotionsRepository.adminGetBudgetDashboard(),
        PromotionsRepository.adminListPromotions(),
      ]);
      setDashboard(dash);
      setPromos(list);
    } catch (err: any) {
      showToast(err?.message || 'Failed to load promotions', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateVoucher = async () => {
    if (!voucherCode.trim()) return;
    try {
      const now = new Date();
      const ends = new Date(now.getTime() + 14 * 86400_000);
      await PromotionsRepository.adminCreatePlatformVoucher({
        code: voucherCode,
        discountFixedTzs: Number(voucherDiscount) || 2000,
        budgetTzs: Number(voucherBudget) || null,
        startsAt: now.toISOString(),
        endsAt: ends.toISOString(),
      });
      setVoucherCode('');
      showToast(t('adminPromosCreateVoucher'), 'success');
      await loadAll();
    } catch (err: any) {
      showToast(err?.message || 'Failed to create voucher', 'error');
    }
  };

  const handlePause = async (id: string) => {
    try {
      await PromotionsRepository.adminPausePromotion(id, pauseReason || 'Admin moderation pause');
      setPauseReason('');
      await loadAll();
    } catch (err: any) {
      showToast(err?.message || 'Pause failed', 'error');
    }
  };

  const handleBoost = async (id: string) => {
    try {
      await PromotionsRepository.adminBoostPromotion(id, 50);
      await loadAll();
    } catch (err: any) {
      showToast(err?.message || 'Boost failed', 'error');
    }
  };

  if (loading) {
    return <ActivityIndicator style={{ margin: Spacing.lg }} color={colors.primary} />;
  }

  return (
    <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
      <Text style={[styles.title, { color: colors.textPrimary }]}>{t('adminPromosTitle')}</Text>

      {dashboard ? (
        <View style={styles.kpiRow}>
          <View style={[styles.kpiCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{t('adminPromosSpentToday')}</Text>
            <Text style={[styles.kpiVal, { color: colors.textPrimary }]}>{formatTzs(dashboard.spent_today_tzs)}</Text>
          </View>
          <View style={[styles.kpiCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{t('adminPromosCapLabel')}</Text>
            <Text style={[styles.kpiVal, { color: colors.textPrimary }]}>{formatTzs(dashboard.daily_cap_tzs)}</Text>
          </View>
          <View style={[styles.kpiCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{t('adminPromosSpentMonth')}</Text>
            <Text style={[styles.kpiVal, { color: colors.textPrimary }]}>{formatTzs(dashboard.spent_month_tzs)}</Text>
          </View>
        </View>
      ) : null}

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>{t('adminPromosCreateVoucher')}</Text>
        <View style={styles.row}>
          <TextInput
            value={voucherCode}
            onChangeText={setVoucherCode}
            autoCapitalize="characters"
            placeholder="CODE"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
          />
          <TextInput
            value={voucherDiscount}
            onChangeText={setVoucherDiscount}
            keyboardType="numeric"
            placeholder="TZS"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
          />
          <TextInput
            value={voucherBudget}
            onChangeText={setVoucherBudget}
            keyboardType="numeric"
            placeholder="Budget"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
          />
          <TouchableOpacity onPress={handleCreateVoucher} style={[styles.btn, { backgroundColor: colors.primary }]}>
            <Text style={[styles.btnText, { color: colors.onPrimary }]}>{t('adminPromosCreateVoucher')}</Text>
          </TouchableOpacity>
        </View>
      </View>

      <TextInput
        value={pauseReason}
        onChangeText={setPauseReason}
        placeholder={t('adminPromosReasonPlaceholder')}
        placeholderTextColor={colors.textMuted}
        style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
      />

      {promos.map((p) => (
        <View key={p.id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
            {p.restaurant_name || p.owner_type} · {p.kind} {p.code ? `(${p.code})` : ''} · {p.status}
          </Text>
          <View style={styles.row}>
            <Text style={[styles.meta, { color: colors.textSecondary }]}>
              {`R ${p.restaurant_share_pct}% / P ${p.platform_share_pct}%`}
            </Text>
            <Text style={[styles.meta, { color: colors.textSecondary }]}>
              {t('portalOffersMetricOrders')}: {p.orders_count}
            </Text>
            <Text style={[styles.meta, { color: colors.textSecondary }]}>
              {t('portalOffersMetricSales')}: {formatTzs(p.sales_tzs)}
            </Text>
          </View>
          <View style={styles.row}>
            {p.status === 'ACTIVE' ? (
              <TouchableOpacity onPress={() => void handlePause(p.id)} style={[styles.btnOutline, { borderColor: colors.danger }]}>
                <Text style={[styles.btnText, { color: colors.danger }]}>{t('adminPromosPauseBtn')}</Text>
              </TouchableOpacity>
            ) : null}
            {p.owner_type === 'RESTAURANT' && (p.health_level === 'GOOD' || p.health_level === 'INSUFFICIENT_DATA') ? (
              <TouchableOpacity onPress={() => void handleBoost(p.id)} style={[styles.btnOutline, { borderColor: colors.primary }]}>
                <Text style={[styles.btnText, { color: colors.primary }]}>{t('adminPromosBoostBtn')}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      ))}
    </ScrollView>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { padding: Spacing.md, gap: Spacing.md, paddingBottom: Spacing.xxxl },
    title: { ...Typography.H2 },
    kpiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
    kpiCard: { flex: 1, minWidth: 140, padding: Spacing.sm, borderRadius: Radii.md, borderWidth: 1 },
    kpiLabel: { ...Typography.caption },
    kpiVal: { ...Typography.labelLarge, fontWeight: '700' },
    card: { padding: Spacing.md, borderRadius: Radii.md, borderWidth: 1, gap: Spacing.xs },
    cardTitle: { ...Typography.labelLarge, fontWeight: '700' },
    meta: { ...Typography.caption },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs, alignItems: 'center' },
    input: { ...Typography.bodySmall, minWidth: 110, flex: 1, height: 38, borderWidth: 1, borderRadius: Radii.sm, paddingHorizontal: Spacing.sm },
    btn: { paddingHorizontal: Spacing.md, height: 38, borderRadius: Radii.sm, alignItems: 'center', justifyContent: 'center' },
    btnOutline: { paddingHorizontal: Spacing.sm, paddingVertical: 6, borderRadius: Radii.sm, borderWidth: 1 },
    btnText: { ...Typography.caption, fontWeight: '700' },
  });
