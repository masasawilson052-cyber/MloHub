import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { formatMoney } from '../../utils/format';
import { CartItem } from '../../services/cart/cartCore';
import { formatCartLineOptionsSummary } from '../../services/cart/cartChanges';
import { Icon } from '../ui';

export interface CartLineItemRowProps {
  item: CartItem;
  onEdit: (_item: CartItem) => void;
  onDecrement: (_item: CartItem) => void;
  onIncrement: (_item: CartItem) => void;
}

export const CartLineItemRow: React.FC<CartLineItemRowProps> = ({
  item,
  onEdit,
  onDecrement,
  onIncrement,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const name = language === 'sw' && item.dishNameSwahili ? item.dishNameSwahili : item.dishName;
  const optionsSummary = formatCartLineOptionsSummary(item);
  const lineTotal = item.priceTzs * item.quantity;

  return (
    <View style={styles.row}>
      <View style={styles.left}>
        <Text style={styles.name}>{name}</Text>
        {optionsSummary ? <Text style={styles.options}>{optionsSummary}</Text> : null}
        <TouchableOpacity
          style={styles.editBtn}
          onPress={() => onEdit(item)}
          accessibilityRole="button"
          accessibilityLabel={`${t('cartEditLine')} ${name}`}
        >
          <Text style={styles.editText}>{t('cartEditLine')}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.right}>
        <Text style={styles.lineTotal}>{formatMoney(lineTotal)}</Text>
        <View style={styles.stepper}>
          <TouchableOpacity
            style={styles.stepBtn}
            onPress={() => onDecrement(item)}
            accessibilityRole="button"
            accessibilityLabel={
              item.quantity <= 1
                ? `${t('commonRemove') || 'Remove'} ${name}`
                : `${t('commonDecrease') || 'Decrease'} ${name}`
            }
          >
            <Icon
              name={item.quantity <= 1 ? 'trash' : 'remove'}
              size={15}
              color={item.quantity <= 1 ? colors.danger : colors.primary}
            />
          </TouchableOpacity>
          <Text style={styles.qty}>{item.quantity}</Text>
          <TouchableOpacity
            style={styles.stepBtn}
            onPress={() => onIncrement(item)}
            accessibilityRole="button"
            accessibilityLabel={`${t('commonIncrease') || 'Increase'} ${name}`}
          >
            <Icon name="add" size={15} color={colors.primary} />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      paddingVertical: Spacing.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.divider,
      gap: Spacing.md,
    },
    left: { flex: 1 },
    name: { ...Typography.bodyLarge, fontWeight: '800', color: colors.textPrimary },
    options: { ...Typography.bodySmall, color: colors.textMuted, marginTop: 2 },
    editBtn: { marginTop: 6, alignSelf: 'flex-start', paddingVertical: 2 },
    editText: { ...Typography.labelLarge, color: colors.primary },
    right: { alignItems: 'flex-end', gap: Spacing.xs },
    lineTotal: { ...Typography.bodySemiBold, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    stepper: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.pill,
      paddingHorizontal: 4,
      height: 36,
      gap: 4,
    },
    stepBtn: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
    qty: { ...Typography.bodySemiBold, color: colors.textPrimary, minWidth: 18, textAlign: 'center', fontVariant: ['tabular-nums'] },
  });
