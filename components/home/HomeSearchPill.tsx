import React, { useMemo } from 'react';
import { Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { Icon } from '../ui';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';

export interface HomeSearchPillProps {
  onPress: () => void;
}

export const HomeSearchPill: React.FC<HomeSearchPillProps> = ({ onPress }) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <TouchableOpacity
      style={styles.pill}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={t('homeSearchPlaceholder')}
    >
      <Icon name="search" size={18} color={colors.textMuted} />
      <Text style={styles.placeholder} numberOfLines={1}>
        {t('homeSearchPlaceholder')}
      </Text>
    </TouchableOpacity>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    pill: {
      height: 48,
      marginHorizontal: Spacing.md,
      marginTop: Spacing.xs,
      marginBottom: Spacing.sm,
      paddingHorizontal: Spacing.md,
      borderRadius: Radii.full,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    placeholder: {
      ...Typography.body,
      color: colors.textMuted,
      flex: 1,
    },
  });
