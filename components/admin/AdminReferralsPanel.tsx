import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';
import { Spacing, Radii, Typography } from '../../constants/theme';
import { formatDateOnly } from '../../utils/format';
import { AdminPermission } from '../../types/auth';
import {
  ReferralsRepository,
  AdminReferralRow,
} from '../../repositories/referrals.repository';

interface AdminReferralsPanelProps {
  hasPermission?: (perm?: AdminPermission) => boolean;
}

const STATUS_FILTERS = ['ALL', 'PENDING', 'QUALIFIED', 'REWARDED', 'REJECTED'] as const;

export const AdminReferralsPanel: React.FC<AdminReferralsPanelProps> = ({ hasPermission }) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const styles = useThemedStyles(createStyles);

  const canEditSettings = hasPermission ? hasPermission('settings.edit') : false;

  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [rows, setRows] = useState<AdminReferralRow[]>([]);
  const [friendTzs, setFriendTzs] = useState('2000');
  const [referrerTzs, setReferrerTzs] = useState('2000');
  const [minOrderTzs, setMinOrderTzs] = useState('8000');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async (filter: string) => {
    setLoading(true);
    try {
      const data = await ReferralsRepository.adminListReferrals(filter === 'ALL' ? null : filter);
      setRows(data.referrals || []);
      if (data.settings) {
        setFriendTzs(String(data.settings.referral_friend_tzs));
        setReferrerTzs(String(data.settings.referral_referrer_tzs));
        setMinOrderTzs(String(data.settings.referral_min_order_tzs));
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to load referrals', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadData(statusFilter);
  }, [statusFilter, loadData]);

  const handleSaveSettings = async () => {
    setSaving(true);
    try {
      await ReferralsRepository.adminUpdateSettings(
        Number(friendTzs) || 0,
        Number(referrerTzs) || 0,
        Number(minOrderTzs) || 0
      );
      showToast(t('adminReferralsSavedToast'), 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>{t('adminReferralsTitle')}</Text>
      <Text style={styles.subtitle}>{t('adminReferralsSubtitle')}</Text>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>{t('adminReferralsSettingsTitle')}</Text>
        <View style={styles.formGrid}>
          <View style={styles.field}>
            <Text style={styles.label}>{t('adminReferralsFriendLabel')}</Text>
            <TextInput
              style={styles.input}
              value={friendTzs}
              onChangeText={setFriendTzs}
              keyboardType="numeric"
              editable={canEditSettings}
            />
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>{t('adminReferralsReferrerLabel')}</Text>
            <TextInput
              style={styles.input}
              value={referrerTzs}
              onChangeText={setReferrerTzs}
              keyboardType="numeric"
              editable={canEditSettings}
            />
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>{t('adminReferralsMinOrderLabel')}</Text>
            <TextInput
              style={styles.input}
              value={minOrderTzs}
              onChangeText={setMinOrderTzs}
              keyboardType="numeric"
              editable={canEditSettings}
            />
          </View>
        </View>
        {canEditSettings && (
          <TouchableOpacity
            style={[styles.saveBtn, saving && { opacity: 0.6 }]}
            onPress={handleSaveSettings}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator size="small" color={colors.onPrimary} />
            ) : (
              <Text style={styles.saveBtnText}>{t('adminReferralsSaveBtn')}</Text>
            )}
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.filterRow}>
        {STATUS_FILTERS.map((f) => {
          const active = statusFilter === f;
          return (
            <TouchableOpacity
              key={f}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => setStatusFilter(f)}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {f === 'ALL' ? t('adminReferralsFilterAll') : f}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.card}>
        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginVertical: 20 }} />
        ) : rows.length === 0 ? (
          <Text style={styles.emptyText}>{t('adminReferralsEmpty')}</Text>
        ) : (
          rows.map((r) => (
            <View key={r.id} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>
                  {r.referrer_name || r.referrer_user_id} → {r.referred_name || r.referred_user_id}
                </Text>
                <Text style={styles.rowMeta}>
                  {r.referral_code} · {formatDateOnly(r.created_at)}
                </Text>
                {r.reject_reason && (
                  <Text style={styles.rejectText}>
                    {t('adminReferralsReasonLabel')}: {r.reject_reason}
                  </Text>
                )}
              </View>
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{r.status}</Text>
              </View>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { padding: Spacing.md, gap: Spacing.md },
    title: { fontSize: Typography.heading.fontSize, fontWeight: '800', color: colors.textPrimary },
    subtitle: { fontSize: Typography.labelLarge.fontSize, color: colors.textSecondary },
    card: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.md,
      gap: Spacing.sm,
    },
    sectionTitle: { fontSize: Typography.bodyLarge.fontSize, fontWeight: '700', color: colors.textPrimary },
    formGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
    field: { flex: 1, minWidth: 150, gap: 4 },
    label: { fontSize: Typography.caption.fontSize, fontWeight: '600', color: colors.textSecondary },
    input: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.md,
      paddingHorizontal: Spacing.sm,
      paddingVertical: 8,
      color: colors.textPrimary,
      backgroundColor: colors.appBackground,
    },
    saveBtn: {
      alignSelf: 'flex-start',
      backgroundColor: colors.primary,
      borderRadius: Radii.md,
      paddingHorizontal: Spacing.md,
      paddingVertical: 10,
    },
    saveBtnText: { color: colors.onPrimary, fontWeight: '700', fontSize: Typography.labelLarge.fontSize },
    filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
    },
    chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    chipText: { fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textSecondary },
    chipTextActive: { color: colors.onPrimary },
    emptyText: { fontSize: Typography.labelLarge.fontSize, color: colors.textMuted },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 10,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
      gap: 8,
    },
    rowTitle: { fontSize: Typography.body.fontSize, fontWeight: '700', color: colors.textPrimary },
    rowMeta: { fontSize: Typography.caption.fontSize, color: colors.textSecondary },
    rejectText: { fontSize: Typography.caption.fontSize, color: colors.danger, fontWeight: '600', marginTop: 2 },
    badge: {
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: Radii.sm,
      backgroundColor: colors.surfaceInteractive,
    },
    badgeText: { fontSize: Typography.label.fontSize, fontWeight: '700', color: colors.textPrimary },
  });
