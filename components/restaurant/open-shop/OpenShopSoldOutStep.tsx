import { Typography } from '../../../theme/typography';
import React, { useMemo } from 'react';
import {
  View,
  Text,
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
import { formatMoney } from '../../../utils/format';

interface OpenShopSoldOutStepProps {
  dishes: OpenShopDishRow[];
  soldOutIds: Set<string>;
  language: 'en' | 'sw';
  isSaving: boolean;
  errorMessage?: string | null;
  onToggleSoldOut: (dishId: string) => void;
  onBack: () => void;
  onContinue: () => Promise<void>;
}

export const OpenShopSoldOutStep: React.FC<OpenShopSoldOutStepProps> = ({
  dishes,
  soldOutIds,
  language,
  isSaving,
  errorMessage,
  onToggleSoldOut,
  onBack,
  onContinue,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const count = soldOutIds.size;

  return (
    <View style={styles.container}>
      <Text style={styles.hint}>
        {translate("restaurant.openShopSoldOutStep.tickDishesThatAren", language)}
      </Text>

      {errorMessage && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{errorMessage}</Text>
        </View>
      )}

      <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
        {dishes.map((dish) => {
          const isTicked = soldOutIds.has(dish.id);
          return (
            <TouchableOpacity
              key={dish.id}
              style={[styles.row, isTicked && styles.rowTicked]}
              onPress={() => onToggleSoldOut(dish.id)}
              disabled={isSaving}
              activeOpacity={0.8}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: isTicked }}
            >
              <View style={[styles.checkbox, isTicked && styles.checkboxChecked]}>
                {isTicked && <Ionicons name="checkmark" size={16} color={colors.onPrimary} />}
              </View>
              <View style={styles.rowInfo}>
                <Text style={[styles.dishName, isTicked && styles.dishNameTicked]} numberOfLines={1}>
                  {dish.name}
                </Text>
                <Text style={styles.subText}>
                  {isTicked
                    ? translate("restaurant.openShopSoldOutStep.soldOutTodayReturns", language)
                    : `${formatMoney(dish.currentPriceTzs)}`}
                </Text>
              </View>
            </TouchableOpacity>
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
            void onContinue();
          }}
          disabled={isSaving}
          accessibilityRole="button"
        >
          {isSaving ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <Text style={styles.primaryBtnText}>
              {count > 0
                ? translate("restaurant.openShopSoldOutStep.continueSoldOut", language, { v0: count })
                : translate("restaurant.openShopSoldOutStep.allAvailable", language)}
            </Text>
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
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.md,
      padding: Spacing.md,
      gap: Spacing.sm,
    },
    rowTicked: {
      backgroundColor: colors.dangerSoft,
      borderColor: colors.danger,
    },
    checkbox: {
      width: 24,
      height: 24,
      borderRadius: Radii.sm,
      borderWidth: 2,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
    },
    checkboxChecked: {
      backgroundColor: colors.danger,
      borderColor: colors.danger,
    },
    rowInfo: { flex: 1 },
    dishName: {
      fontSize: Typography.body.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    dishNameTicked: {
      textDecorationLine: 'line-through',
      color: colors.danger,
    },
    subText: {
      fontSize: Typography.caption.fontSize,
      color: colors.textSecondary,
      marginTop: 2,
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
      backgroundColor: colors.primary,
      borderRadius: Radii.md,
      paddingVertical: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    btnDisabled: { opacity: 0.6 },
    primaryBtnText: {
      fontSize: Typography.body.fontSize,
      fontWeight: '800',
      color: colors.onPrimary,
    },
  });
