import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';

export interface SlimCustomMealBannerProps {
  onPress: () => void;
}

export const SlimCustomMealBanner: React.FC<SlimCustomMealBannerProps> = ({ onPress }) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <Card variant="outlined" padding="md" onPress={onPress} style={styles.card}>
      <View style={styles.row}>
        <View style={styles.iconBox}>
          <Ionicons name="sparkles-outline" size={20} color={colors.primary} />
        </View>
        <Text style={styles.title} numberOfLines={2}>
          {t('discoverySlimCustomTitle')}
        </Text>
        <Button
          title={t('discoverySlimCustomCta')}
          variant="secondary"
          size="sm"
          onPress={onPress}
        />
      </View>
    </Card>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      marginVertical: Spacing.md,
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    iconBox: {
      width: 36,
      height: 36,
      borderRadius: Radii.full,
      backgroundColor: colors.surfaceRaised,
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: {
      ...Typography.bodySemiBold,
      color: colors.textPrimary,
      flex: 1,
    },
  });
