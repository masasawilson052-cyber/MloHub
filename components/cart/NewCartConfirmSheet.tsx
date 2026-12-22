import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage, formatItemCount } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { formatMoney } from '../../utils/format';
import { BottomSheet, Button } from '../ui';

export interface NewCartPromptData {
  oldRestaurantName: string;
  newRestaurantName: string;
  newDishName: string;
  oldItemCount: number;
  oldItemNames: string[];
  oldSubtotalTzs: number;
}

export interface NewCartConfirmSheetProps {
  visible: boolean;
  prompt: NewCartPromptData | null;
  onConfirmNewCart: () => void;
  onKeepCurrentCart: () => void;
}

export const NewCartConfirmSheet: React.FC<NewCartConfirmSheetProps> = ({
  visible,
  prompt,
  onConfirmNewCart,
  onKeepCurrentCart,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (!prompt) return null;

  const itemSummary = prompt.oldItemNames.slice(0, 3).join(', ');
  const summaryText = t('newCartSummaryLine')
    .replace('{restaurant}', prompt.oldRestaurantName)
    .replace('{count}', formatItemCount(prompt.oldItemCount, language))
    .replace('{items}', itemSummary)
    .replace('{total}', formatMoney(prompt.oldSubtotalTzs));

  const bodyText = t('newCartBody')
    .replace('{oldRestaurant}', prompt.oldRestaurantName)
    .replace('{dish}', prompt.newDishName);

  return (
    <BottomSheet
      visible={visible}
      onClose={onKeepCurrentCart}
      title={t('newCartTitle')}
      maxHeightRatio={0.65}
    >
      <Text style={styles.body}>{bodyText}</Text>

      <View style={styles.summaryCard}>
        <Text style={styles.summaryText}>{summaryText}</Text>
      </View>

      <View style={styles.actions}>
        <Button
          title={t('newCartConfirm').replace('{newRestaurant}', prompt.newRestaurantName)}
          onPress={onConfirmNewCart}
          variant="primary"
          fullWidth
        />
        <Button
          title={t('newCartKeep').replace('{oldRestaurant}', prompt.oldRestaurantName)}
          onPress={onKeepCurrentCart}
          variant="secondary"
          fullWidth
        />
      </View>
    </BottomSheet>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    body: { ...Typography.body, color: colors.textSecondary, marginBottom: Spacing.md },
    summaryCard: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.md,
      padding: Spacing.md,
      marginBottom: Spacing.lg,
    },
    summaryText: { ...Typography.bodyMedium, color: colors.textPrimary },
    actions: { gap: Spacing.sm, paddingBottom: Spacing.sm },
  });
