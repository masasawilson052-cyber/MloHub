import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { BrandTokens, DarkTokens } from '../../theme/tokens';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';

export type DropoffPreference = 'HAND_TO_ME' | 'MEET_AT_GATE' | 'LEAVE_AT_DOOR';

export interface DropoffChoiceProps {
  value: DropoffPreference;
  onChange: (_val: DropoffPreference) => void;
}

export const DropoffChoice: React.FC<DropoffChoiceProps> = ({ value, onChange }) => {
  const { colors, isDark } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const options: { key: DropoffPreference; label: string }[] = [
    { key: 'HAND_TO_ME', label: t('checkoutDropoffHandToMe') },
    { key: 'MEET_AT_GATE', label: t('checkoutDropoffMeetAtGate') },
    { key: 'LEAVE_AT_DOOR', label: t('checkoutDropoffLeaveAtDoor') },
  ];

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{t('checkoutDropoffLabel')}</Text>
      <View style={styles.segment}>
        {options.map((opt) => {
          const active = value === opt.key;
          return (
            <TouchableOpacity
              key={opt.key}
              style={[styles.pill, active && styles.pillActive]}
              onPress={() => onChange(opt.key)}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
            >
              <Text style={[styles.pillText, active && styles.pillTextActive]} numberOfLines={1}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    wrap: { marginTop: Spacing.md },
    label: { ...Typography.labelLarge, color: colors.textPrimary, marginBottom: Spacing.xs },
    segment: { flexDirection: 'row', gap: Spacing.xs, flexWrap: 'wrap' },
    pill: {
      flex: 1,
      minWidth: 96,
      minHeight: 40,
      borderRadius: Radii.pill,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: Spacing.sm,
    },
    pillActive: {
      borderColor: colors.primary,
      backgroundColor: isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint,
    },
    pillText: { ...Typography.caption, fontWeight: '700', color: colors.textSecondary },
    pillTextActive: { color: colors.primary },
  });
