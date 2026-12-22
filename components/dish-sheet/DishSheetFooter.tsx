import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { Button, Icon } from '../ui';

export interface DishSheetFooterProps {
  quantity: number;
  onChangeQuantity: (_next: number) => void;
  actionLabel: string;
  disabled: boolean;
  isMissingRequired: boolean;
  onPressAction: () => void;
}

export const DishSheetFooter: React.FC<DishSheetFooterProps> = ({
  quantity,
  onChangeQuantity,
  actionLabel,
  disabled,
  isMissingRequired,
  onPressAction,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.row}>
      <View style={styles.stepper}>
        <TouchableOpacity
          style={[styles.stepBtn, quantity <= 1 && styles.stepDisabled]}
          onPress={() => onChangeQuantity(Math.max(1, quantity - 1))}
          disabled={quantity <= 1 || disabled}
          accessibilityRole="button"
          accessibilityLabel={t('commonDecrease') || 'Decrease quantity'}
        >
          <Icon name="remove" size={18} color={quantity <= 1 ? colors.textMuted : colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.qty}>{quantity}</Text>
        <TouchableOpacity
          style={[styles.stepBtn, quantity >= 20 && styles.stepDisabled]}
          onPress={() => onChangeQuantity(Math.min(20, quantity + 1))}
          disabled={quantity >= 20 || disabled}
          accessibilityRole="button"
          accessibilityLabel={t('commonIncrease') || 'Increase quantity'}
        >
          <Icon name="add" size={18} color={quantity >= 20 ? colors.textMuted : colors.textPrimary} />
        </TouchableOpacity>
      </View>

      <View style={styles.ctaWrap}>
        <Button
          title={actionLabel}
          onPress={onPressAction}
          disabled={disabled}
          variant={isMissingRequired ? 'secondary' : 'primary'}
          fullWidth
        />
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    stepper: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.pill,
      paddingHorizontal: 6,
      height: 48,
      gap: 6,
    },
    stepBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
    stepDisabled: { opacity: 0.45 },
    qty: { ...Typography.bodySemiBold, color: colors.textPrimary, minWidth: 22, textAlign: 'center', fontVariant: ['tabular-nums'] },
    ctaWrap: { flex: 1 },
  });
