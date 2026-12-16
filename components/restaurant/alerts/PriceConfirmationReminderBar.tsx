import { Typography } from '../../../theme/typography';
import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing, Radii } from '../../../constants/theme';
import { translate } from '../../../i18n/translate';
import { serverNow } from '../../../utils/eatTime';

export interface PriceConfirmationReminderBarProps {
  visible: boolean;
  pricesConfirmedAt?: string | null;
  language: 'en' | 'sw';
  onConfirmPress: () => void;
}

export const PriceConfirmationReminderBar: React.FC<PriceConfirmationReminderBarProps> = ({
  visible,
  pricesConfirmedAt,
  language,
  onConfirmPress,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (!visible) return null;

  const daysAgo = pricesConfirmedAt
    ? Math.max(0, Math.floor((serverNow() - Date.parse(pricesConfirmedAt)) / (24 * 3600 * 1000)))
    : null;

  const subtitle =
    daysAgo != null && Number.isFinite(daysAgo)
      ? translate("restaurant.priceConfirmationRemin.lastConfirmedDaysAgo", language, { v0: daysAgo })
      : translate("restaurant.priceConfirmationRemin.pricesHaveNotBeen", language);

  return (
    <View style={styles.bar} accessibilityRole="alert">
      <View style={styles.left}>
        <Ionicons name="pricetag" size={18} color={colors.warning} />
        <View style={styles.textWrap}>
          <Text style={styles.title}>
            {translate("restaurant.priceConfirmationRemin.pleaseConfirmYourPrices", language)}
          </Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
        </View>
      </View>
      <TouchableOpacity
        style={styles.actionBtn}
        onPress={onConfirmPress}
        activeOpacity={0.85}
        accessibilityRole="button"
      >
        <Text style={styles.actionBtnText}>
          {translate("restaurant.priceConfirmationRemin.confirmPrices", language)}
        </Text>
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.warningSoft,
      borderBottomWidth: 1,
      borderBottomColor: colors.warning,
      paddingHorizontal: Spacing.md,
      paddingVertical: 10,
      gap: Spacing.sm,
      flexWrap: 'wrap',
    },
    left: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flex: 1,
      minWidth: 200,
    },
    textWrap: { flex: 1 },
    title: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    subtitle: {
      fontSize: Typography.caption.fontSize,
      color: colors.textPrimary,
      opacity: 0.9,
      marginTop: 1,
    },
    actionBtn: {
      backgroundColor: colors.warning,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: Radii.sm,
    },
    actionBtnText: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '800',
      color: colors.textPrimary,
    },
  });
