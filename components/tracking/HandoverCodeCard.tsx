import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';

export interface HandoverCodeCardProps {
  code: string;
  driverFirstName?: string | null;
}

export const HandoverCodeCard: React.FC<HandoverCodeCardProps> = ({
  code,
  driverFirstName,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const hint = driverFirstName
    ? t('trackingHandoverHint').replace('{name}', driverFirstName)
    : t('trackingHandoverHintNoName');

  return (
    <View style={styles.card}>
      <Text style={styles.label}>{t('trackingHandoverLabel')}</Text>
      <Text style={styles.code} selectable={false}>
        {code}
      </Text>
      <Text style={styles.hint}>{hint}</Text>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.primarySoft,
      borderWidth: 1.5,
      borderColor: colors.primary,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      alignItems: 'center',
      gap: 4,
    },
    label: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.8,
    },
    code: {
      ...Typography.displayLarge,
      fontWeight: '800',
      color: colors.primary,
      letterSpacing: 10,
      fontVariant: ['tabular-nums'],
    },
    hint: {
      ...Typography.bodySmall,
      color: colors.textPrimary,
      textAlign: 'center',
    },
  });
