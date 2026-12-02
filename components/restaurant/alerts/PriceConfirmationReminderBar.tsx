import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing, Radii } from '../../../constants/theme';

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
    ? Math.max(0, Math.floor((Date.now() - Date.parse(pricesConfirmedAt)) / (24 * 3600 * 1000)))
    : null;

  const subtitle =
    daysAgo != null && Number.isFinite(daysAgo)
      ? language === 'sw'
        ? `Bei zilikaguliwa mwisho siku ${daysAgo} zilizopita.`
        : `Last confirmed ${daysAgo} days ago.`
      : language === 'sw'
      ? 'Bei hazijawahi kuthibitishwa bado.'
      : 'Prices have not been confirmed yet.';

  return (
    <View style={styles.bar} accessibilityRole="alert">
      <View style={styles.left}>
        <Ionicons name="pricetag" size={18} color={colors.warning} />
        <View style={styles.textWrap}>
          <Text style={styles.title}>
            {language === 'sw' ? 'Tafadhali thibitisha bei zako' : 'Please confirm your prices'}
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
          {language === 'sw' ? 'Thibitisha' : 'Confirm prices'}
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
      fontSize: 13,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    subtitle: {
      fontSize: 12,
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
      fontSize: 12,
      fontWeight: '800',
      color: colors.textPrimary,
    },
  });
