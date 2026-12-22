import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { CustomerSavedAddress } from '../../types/domain';
import { Card } from '../ui/Card';
import { Icon } from '../ui/Icon';

export interface AddressCardProps {
  address: CustomerSavedAddress;
  onEdit: (_address: CustomerSavedAddress) => void;
  onMakeDefault: (_address: CustomerSavedAddress) => void;
  onDelete: (_address: CustomerSavedAddress) => void;
}

export const AddressCard: React.FC<AddressCardProps> = ({
  address,
  onEdit,
  onMakeDefault,
  onDelete,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const hasPin = address.latitude != null && address.longitude != null;

  return (
    <Card variant="outlined" padding="md" style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.labelRow}>
          <Icon name="pin" size={16} color={colors.primary} />
          <Text style={[styles.label, { color: colors.textPrimary }]}>{address.label}</Text>
        </View>
        {address.isDefault ? (
          <View style={[styles.defaultPill, { backgroundColor: colors.primarySoft }]}>
            <Text style={[styles.defaultText, { color: colors.primary }]}>
              {t('profileAddressesDefaultPill')}
            </Text>
          </View>
        ) : null}
      </View>

      <Text style={[styles.line, { color: colors.textPrimary }]}>
        {address.streetAddress}
        {address.areaName ? `, ${address.areaName}` : ''}
      </Text>

      {hasPin ? (
        <Text style={[styles.pinStatus, { color: colors.success }]}>
          {t('profileAddressesPinSet')}
          {address.deliveryInstructions ? ` · "${address.deliveryInstructions}"` : ''}
        </Text>
      ) : (
        <Text style={[styles.pinStatus, { color: colors.warning }]}>
          {t('profileAddressesNoPin')}
        </Text>
      )}

      <View style={[styles.actionsRow, { borderTopColor: colors.divider }]}>
        <TouchableOpacity onPress={() => onEdit(address)} accessibilityRole="button">
          <Text style={[styles.actionText, { color: colors.textPrimary }]}>
            {t('profileAddressesEdit')}
          </Text>
        </TouchableOpacity>
        {!address.isDefault ? (
          <TouchableOpacity onPress={() => onMakeDefault(address)} accessibilityRole="button">
            <Text style={[styles.actionText, { color: colors.primary }]}>
              {t('profileAddressesMakeDefault')}
            </Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity onPress={() => onDelete(address)} accessibilityRole="button">
          <Text style={[styles.actionText, { color: colors.error }]}>
            {t('profileAddressesDelete')}
          </Text>
        </TouchableOpacity>
      </View>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: Radii.lg,
    gap: Spacing.xs,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  label: {
    ...Typography.label,
  },
  defaultPill: {
    borderRadius: Radii.pill,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
  },
  defaultText: {
    ...Typography.caption,
  },
  line: {
    ...Typography.body,
  },
  pinStatus: {
    ...Typography.caption,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.lg,
    borderTopWidth: 1,
    paddingTop: Spacing.sm,
    marginTop: Spacing.xs,
  },
  actionText: {
    ...Typography.label,
  },
});
