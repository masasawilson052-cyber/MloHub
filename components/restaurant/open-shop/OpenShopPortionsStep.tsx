import { Typography } from '../../../theme/typography';
import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing, Radii } from '../../../constants/theme';
import { OpenShopDishRow } from './OpenShopPricesStep';
import { translate } from '../../../i18n/translate';

interface OpenShopPortionsStepProps {
  dishes: OpenShopDishRow[];
  soldOutIds: Set<string>;
  language: 'en' | 'sw';
  isSaving: boolean;
  errorMessage?: string | null;
  onBack: () => void;
  onOpenShop: (limits: { menuItemId: string; dailyLimit: number | null }[]) => Promise<void>;
}

export const OpenShopPortionsStep: React.FC<OpenShopPortionsStepProps> = ({
  dishes,
  soldOutIds,
  language,
  isSaving,
  errorMessage,
  onBack,
  onOpenShop,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const availableDishes = useMemo(
    () => dishes.filter((d) => !soldOutIds.has(d.id)),
    [dishes, soldOutIds]
  );

  const [draftLimits, setDraftLimits] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const d of dishes) {
      init[d.id] = d.dailyLimit != null && d.dailyLimit > 0 ? String(d.dailyLimit) : '';
    }
    return init;
  });

  const handleLimitChange = (dishId: string, text: string) => {
    const cleaned = text.replace(/[^0-9]/g, '');
    setDraftLimits((prev) => ({ ...prev, [dishId]: cleaned }));
  };

  const handleFinish = async () => {
    const updates: { menuItemId: string; dailyLimit: number | null }[] = [];
    for (const dish of availableDishes) {
      const raw = (draftLimits[dish.id] || '').trim();
      const parsed = raw ? Number.parseInt(raw, 10) : null;
      const normalized = parsed && parsed > 0 ? parsed : null;
      if (normalized !== (dish.dailyLimit ?? null)) {
        updates.push({ menuItemId: dish.id, dailyLimit: normalized });
      }
    }
    await onOpenShop(updates);
  };

  return (
    <View style={styles.container}>
      <Text style={styles.hint}>
        {translate("restaurant.openShopPortionsStep.optionalEnterTodayS", language)}
      </Text>

      {errorMessage && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{errorMessage}</Text>
        </View>
      )}

      <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
        {availableDishes.map((dish) => {
          const val = draftLimits[dish.id] ?? '';
          return (
            <View key={dish.id} style={styles.row}>
              <View style={styles.rowInfo}>
                <Text style={styles.dishName} numberOfLines={1}>
                  {dish.name}
                </Text>
                <Text style={styles.subText}>
                  {val
                    ? translate("restaurant.openShopPortionsStep.limitPortionsToday", language, { v0: val })
                    : translate("restaurant.openShopPortionsStep.noLimit", language)}
                </Text>
              </View>
              <TextInput
                style={styles.limitInput}
                value={val}
                onChangeText={(t) => handleLimitChange(dish.id, t)}
                keyboardType="number-pad"
                placeholder={translate("restaurant.openShopPortionsStep.noLimit", language)}
                placeholderTextColor={colors.inputPlaceholder}
                editable={!isSaving}
                accessibilityLabel={`${dish.name} daily portions`}
              />
            </View>
          );
        })}
      </ScrollView>

      <View style={styles.footerRow}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={onBack}
          disabled={isSaving}
          accessibilityRole="button"
        >
          <Text style={styles.backBtnText}>{translate("restaurant.openShopPortionsStep.back", language)}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.primaryBtn, isSaving && styles.btnDisabled]}
          onPress={() => {
            void handleFinish();
          }}
          disabled={isSaving}
          accessibilityRole="button"
        >
          {isSaving ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <>
              <Ionicons name="storefront" size={20} color={colors.onPrimary} />
              <Text style={styles.primaryBtnText}>
                {translate("restaurant.openShopPortionsStep.openShop", language)}
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { flex: 1 },
    hint: {
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textSecondary,
      marginBottom: Spacing.sm,
      lineHeight: 19,
    },
    errorBox: {
      backgroundColor: colors.dangerSoft,
      borderRadius: Radii.sm,
      padding: Spacing.sm,
      marginBottom: Spacing.sm,
    },
    errorText: {
      fontSize: Typography.bodySmall.fontSize,
      color: colors.danger,
      fontWeight: '600',
    },
    list: { flex: 1 },
    listContent: { gap: Spacing.xs, paddingBottom: Spacing.md },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.md,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      gap: Spacing.sm,
    },
    rowInfo: { flex: 1 },
    dishName: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    subText: {
      fontSize: Typography.caption.fontSize,
      color: colors.textSecondary,
      marginTop: 2,
    },
    limitInput: {
      width: 100,
      backgroundColor: colors.inputBackground,
      borderWidth: 1,
      borderColor: colors.inputBorder,
      borderRadius: Radii.sm,
      paddingHorizontal: 10,
      paddingVertical: 7,
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
      textAlign: 'center',
    },
    footerRow: {
      flexDirection: 'row',
      gap: Spacing.sm,
      marginTop: Spacing.md,
    },
    backBtn: {
      paddingHorizontal: 18,
      paddingVertical: 14,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      justifyContent: 'center',
    },
    backBtnText: {
      fontSize: Typography.body.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    primaryBtn: {
      flex: 1,
      backgroundColor: colors.success,
      borderRadius: Radii.md,
      paddingVertical: 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    btnDisabled: { opacity: 0.6 },
    primaryBtnText: {
      fontSize: Typography.body.fontSize,
      fontWeight: '800',
      color: colors.onPrimary,
    },
  });
