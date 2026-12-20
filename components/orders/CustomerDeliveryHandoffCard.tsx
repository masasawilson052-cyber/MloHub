import React, { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import {
  CustomerDeliveryInfo,
  DeliveryRepository,
} from '../../repositories/delivery.repository';
import { Order } from '../../types/domain';
import { formatTzs } from '../../utils/format';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';

export const CustomerDeliveryHandoffCard: React.FC<{ order: Order }> = ({ order }) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const [info, setInfo] = useState<CustomerDeliveryInfo | null>(null);

  useEffect(() => {
    if (order.status !== 'OUT_FOR_DELIVERY') return;
    let active = true;
    void DeliveryRepository.getCustomerDeliveryInfo(order.id)
      .then((res) => {
        if (active && res) setInfo(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [order.id, order.status]);

  if (order.status !== 'OUT_FOR_DELIVERY' || !info) return null;

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      {info.deliveryArrivedAt ? (
        <View style={[styles.arrivedBanner, { backgroundColor: colors.successSoft, borderColor: colors.success }]}>
          <Ionicons name="checkmark-circle" size={18} color={colors.success} />
          <Text style={[styles.arrivedText, { color: colors.success }]}>
            {t('customer.delivery.arrivedBanner')}
          </Text>
        </View>
      ) : null}

      {info.driverFirstName ? (
        <View style={styles.driverRow}>
          <View style={styles.driverInfo}>
            <Ionicons name="bicycle-outline" size={20} color={colors.primary} />
            <Text style={[styles.driverName, { color: colors.textPrimary }]}>
              {t('customer.delivery.riderLabel', { name: info.driverFirstName })}
            </Text>
          </View>
          {info.driverPhoneMasked ? (
            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.callBtn, { backgroundColor: colors.primary }]}
              onPress={() => void Linking.openURL(`tel:${info.driverPhoneMasked}`)}
            >
              <Ionicons name="call-outline" size={16} color={colors.onPrimary} />
              <Text style={[styles.callText, { color: colors.onPrimary }]}>
                {t('customer.delivery.callRider')}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {info.requiresHandoffCode && info.handoffCode ? (
        <View style={[styles.codePanel, { backgroundColor: colors.surface, borderColor: colors.primary }]}>
          <Text style={[styles.codeLabel, { color: colors.textSecondary }]}>
            {t('customer.delivery.handoffCodeLabel')}
          </Text>
          <Text style={[styles.codeValue, { color: colors.primary }]}>
            {info.handoffCode}
          </Text>
          <Text style={[styles.codeHint, { color: colors.textSecondary }]}>
            {t('customer.delivery.handoffCodeHint')}
          </Text>
        </View>
      ) : null}

      {info.amountToCollectTzs > 0 ? (
        <View style={[styles.cashRow, { backgroundColor: colors.warningSoft, borderColor: colors.warning }]}>
          <Ionicons name="cash-outline" size={18} color={colors.warning} />
          <Text style={[styles.cashText, { color: colors.textPrimary }]}>
            {t('customer.delivery.cashToPay', { amount: formatTzs(info.amountToCollectTzs) })}
          </Text>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  card: { padding: Spacing.md, borderRadius: 14, borderWidth: 1, gap: 10, marginBottom: Spacing.sm },
  arrivedBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10, borderWidth: 1 },
  arrivedText: { ...Typography.bodySmall, fontWeight: '700', flex: 1 },
  driverRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  driverInfo: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  driverName: { ...Typography.body, fontWeight: '700' },
  callBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  callText: { ...Typography.bodySmall, fontWeight: '700' },
  codePanel: { padding: 14, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', gap: 4 },
  codeLabel: { ...Typography.caption, fontWeight: '700' },
  codeValue: { ...Typography.title, fontWeight: '800', letterSpacing: 8 },
  codeHint: { ...Typography.caption, textAlign: 'center' },
  cashRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10, borderWidth: 1 },
  cashText: { ...Typography.bodySmall, fontWeight: '700', flex: 1 },
});
