import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Switch,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../../context/ToastContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing, Radii, Typography } from '../../../constants/theme';
import { LoyaltyRepository, StampProgramSummary } from '../../../repositories/loyalty.repository';

interface StampCardSettingsCardProps {
  restaurantId: string;
}

export const StampCardSettingsCard: React.FC<StampCardSettingsCardProps> = ({ restaurantId }) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const styles = useThemedStyles(createStyles);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [targetStamps, setTargetStamps] = useState('5');
  const [discountPct, setDiscountPct] = useState('20');
  const [isActive, setIsActive] = useState(false);
  const [summary, setSummary] = useState<StampProgramSummary | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const data = await LoyaltyRepository.getRestaurantStampSummary(restaurantId);
      setSummary(data);
      if (data.configured && data.target_stamps && data.discount_percent) {
        setTargetStamps(String(data.target_stamps));
        setDiscountPct(String(data.discount_percent));
        setIsActive(data.is_active);
      }
    } catch {
      // Non-fatal
    } finally {
      setLoading(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const handleSave = async () => {
    const n = Math.min(10, Math.max(3, Number(targetStamps) || 5));
    const pct = Math.min(50, Math.max(1, Number(discountPct) || 20));
    setSaving(true);
    try {
      await LoyaltyRepository.upsertStampProgram(restaurantId, n, pct, isActive);
      showToast(t('portalStampSavedToast'), 'success');
      await loadSummary();
    } catch (err: any) {
      showToast(err?.message || 'Error', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Ionicons name="ribbon-outline" size={20} color={colors.primary} />
          <Text style={styles.title}>{t('portalStampCardTitle')}</Text>
        </View>
        <Switch value={isActive} onValueChange={setIsActive} />
      </View>

      <Text style={styles.subtitle}>{t('portalStampCardSubtitle')}</Text>

      {loading ? (
        <ActivityIndicator color={colors.primary} />
      ) : (
        <>
          <View style={styles.inputGrid}>
            <View style={styles.field}>
              <Text style={styles.label}>{t('portalStampTargetLabel')}</Text>
              <TextInput
                style={styles.input}
                value={targetStamps}
                onChangeText={setTargetStamps}
                keyboardType="numeric"
              />
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>{t('portalStampDiscountLabel')}</Text>
              <TextInput
                style={styles.input}
                value={discountPct}
                onChangeText={setDiscountPct}
                keyboardType="numeric"
              />
            </View>
          </View>

          {summary && (
            <View style={styles.statsRow}>
              <View style={styles.statBox}>
                <Text style={styles.statVal}>{summary.active_card_holders}</Text>
                <Text style={styles.statLbl}>{t('portalStampHoldersLabel')}</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={styles.statVal}>{summary.rewards_redeemed_count}</Text>
                <Text style={styles.statLbl}>{t('portalStampRedeemedLabel')}</Text>
              </View>
            </View>
          )}

          <TouchableOpacity
            style={[styles.saveBtn, saving && { opacity: 0.6 }]}
            onPress={handleSave}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator size="small" color={colors.onPrimary} />
            ) : (
              <Text style={styles.saveBtnText}>{t('portalStampSaveBtn')}</Text>
            )}
          </TouchableOpacity>
        </>
      )}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.md,
      gap: Spacing.sm,
      marginTop: Spacing.md,
    },
    headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    title: { fontSize: Typography.bodyLarge.fontSize, fontWeight: '700', color: colors.textPrimary },
    subtitle: { fontSize: Typography.labelLarge.fontSize, color: colors.textSecondary },
    inputGrid: { flexDirection: 'row', gap: Spacing.sm },
    field: { flex: 1, gap: 4 },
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
    statsRow: { flexDirection: 'row', gap: Spacing.sm },
    statBox: {
      flex: 1,
      backgroundColor: colors.surfaceInteractive,
      borderRadius: Radii.md,
      padding: Spacing.sm,
      alignItems: 'center',
    },
    statVal: { fontSize: Typography.heading.fontSize, fontWeight: '800', color: colors.textPrimary },
    statLbl: { fontSize: Typography.caption.fontSize, color: colors.textSecondary },
    saveBtn: {
      backgroundColor: colors.primary,
      borderRadius: Radii.md,
      paddingVertical: 10,
      alignItems: 'center',
    },
    saveBtnText: { color: colors.onPrimary, fontSize: Typography.body.fontSize, fontWeight: '700' },
  });
