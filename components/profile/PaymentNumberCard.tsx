import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { SavedPaymentNumber } from '../../repositories/paymentNumbers.repository';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Card } from '../ui/Card';
import { Icon } from '../ui/Icon';
import { formatPaymentMethodName } from './profileHelpers';

export interface PaymentNumberCardProps {
  item: SavedPaymentNumber;
  onMakeDefault: (_item: SavedPaymentNumber) => void;
  onRemove: (_item: SavedPaymentNumber) => void;
}

export const PaymentNumberCard: React.FC<PaymentNumberCardProps> = ({
  item,
  onMakeDefault,
  onRemove,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();

  return (
    <Card variant="outlined" padding="md" style={styles.card}>
      <View style={styles.row}>
        <View style={[styles.iconBox, { backgroundColor: colors.primarySoft }]}>
          <Icon name="wallet" size={18} color={colors.primary} />
        </View>
        <View style={styles.info}>
          <Text style={[styles.method, { color: colors.textPrimary }]}>
            {formatPaymentMethodName(item.method)}
          </Text>
          <Text style={[styles.masked, { color: colors.textSecondary }]}>{item.masked}</Text>
        </View>
        {item.isDefault ? (
          <View style={[styles.defaultPill, { backgroundColor: colors.primarySoft }]}>
            <Text style={[styles.defaultText, { color: colors.primary }]}>
              {t('profilePaymentDefaultPill')}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={[styles.actionsRow, { borderTopColor: colors.divider }]}>
        {!item.isDefault ? (
          <TouchableOpacity onPress={() => onMakeDefault(item)} accessibilityRole="button">
            <Text style={[styles.actionText, { color: colors.primary }]}>
              {t('profilePaymentMakeDefault')}
            </Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity onPress={() => onRemove(item)} accessibilityRole="button">
          <Text style={[styles.actionText, { color: colors.error }]}>
            {t('profilePaymentRemove')}
          </Text>
        </TouchableOpacity>
      </View>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: Radii.lg,
    gap: Spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: Radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: {
    flex: 1,
    gap: 2,
  },
  method: {
    ...Typography.label,
  },
  masked: {
    ...Typography.body,
  },
  defaultPill: {
    borderRadius: Radii.pill,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
  },
  defaultText: {
    ...Typography.caption,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.lg,
    borderTopWidth: 1,
    paddingTop: Spacing.sm,
  },
  actionText: {
    ...Typography.label,
  },
});
