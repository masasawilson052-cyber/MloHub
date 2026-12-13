import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { useTheme } from '../../../context/ThemeContext';
import { formatTzs } from '../../../utils/formatters';
import { translate } from '../../../i18n/translate';

export interface OrderItemLine {
  id: string;
  item_name?: string;
  itemNameSnapshot?: string;
  name?: string;
  quantity: number;
  unit_price_tzs?: number;
  priceSnapshot?: number;
  priceTzsSnapshot?: number;
  total_price_tzs?: number;
}

export interface ItemIssuePickerProps {
  orderItems: OrderItemLine[];
  selectedItems: Record<string, number>;
  onQuantityChange: (orderItemId: string, quantity: number) => void;
  language: 'en' | 'sw';
}

export const ItemIssuePicker: React.FC<ItemIssuePickerProps> = ({
  orderItems,
  selectedItems,
  onQuantityChange,
  language,
}) => {
  const { colors } = useTheme();

  return (
    <View style={styles.container}>
      <Text style={[styles.sectionTitle, { color: colors.text }]}>
        {translate("customer.itemIssuePicker.whichItemsHadA", language)}
      </Text>

      {orderItems.map((item) => {
        const name = item.item_name || item.itemNameSnapshot || item.name || 'Food item';
        const maxQty = item.quantity || 1;
        const currentQty = selectedItems[item.id] || 0;
        const unitPrice =
          item.unit_price_tzs ||
          item.priceSnapshot ||
          item.priceTzsSnapshot ||
          (item.total_price_tzs ? Math.round(item.total_price_tzs / maxQty) : 0);
        const isSelected = currentQty > 0;

        return (
          <View
            key={item.id}
            style={[
              styles.itemRow,
              {
                backgroundColor: isSelected ? `${colors.primary}0D` : colors.surface,
                borderColor: isSelected ? colors.primary : colors.border,
              },
            ]}
          >
            <View style={styles.itemInfo}>
              <Text style={[styles.itemName, { color: colors.text }]} numberOfLines={2}>
                {name}
              </Text>
              <Text style={[styles.itemSub, { color: colors.textSecondary }]}>
                {formatTzs(unitPrice)}{' '}{translate("common.ui.x")}{' '}{maxQty} ({translate("customer.itemIssuePicker.ordered", language)})
              </Text>
            </View>

            <View style={styles.stepperWrap}>
              <TouchableOpacity accessibilityLabel="Decrease"
                style={[
                  styles.stepBtn,
                  {
                    backgroundColor: currentQty > 0 ? `${colors.primary}20` : `${colors.border}40`,
                  },
                ]}
                onPress={() => onQuantityChange(item.id, Math.max(0, currentQty - 1))}
                disabled={currentQty === 0}
              >
                <Ionicons
                  name="remove"
                  size={18}
                  color={currentQty > 0 ? colors.primary : colors.textSecondary}
                />
              </TouchableOpacity>

              <Text style={[styles.qtyText, { color: colors.text }]}>{currentQty}</Text>

              <TouchableOpacity accessibilityLabel="Increase"
                style={[
                  styles.stepBtn,
                  {
                    backgroundColor: currentQty < maxQty ? colors.primary : `${colors.border}40`,
                  },
                ]}
                onPress={() => onQuantityChange(item.id, Math.min(maxQty, currentQty + 1))}
                disabled={currentQty >= maxQty}
              >
                <Ionicons
                  name="add"
                  size={18}
                  color={currentQty < maxQty ? colors.white : colors.textSecondary}
                />
              </TouchableOpacity>
            </View>
          </View>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingVertical: Spacing.sm,
  },
  sectionTitle: {
    ...Typography.heading3,
    fontWeight: '700',
    marginBottom: Spacing.md,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.md,
    borderRadius: Radii.lg,
    borderWidth: 1,
    marginBottom: Spacing.sm,
  },
  itemInfo: {
    flex: 1,
    marginRight: Spacing.md,
  },
  itemName: {
    ...Typography.bodyMedium,
    fontWeight: '600',
  },
  itemSub: {
    ...Typography.labelSmall,
    marginTop: 2,
  },
  stepperWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  stepBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyText: {
    ...Typography.bodyMedium,
    fontWeight: '700',
    minWidth: 20,
    textAlign: 'center',
  },
});
