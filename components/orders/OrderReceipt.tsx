import { useThemedStyles } from '../../hooks/useThemedStyles';
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Share, Platform, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Order } from '../../types/domain';
import { FeeBreakdown } from '../checkout/FeeBreakdown';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { ReceiptsRepository } from '../../repositories/receipts.repository';
import { CustomerReceiptRecord } from '../../utils/receiptHtml';
import { formatTzs } from '../../utils/formatters';
import {
  formatPaymentMethodLabel,
  formatReceiptTimeEAT,
  formatShareableReceiptText,
} from '../../services/orders/receiptFormatter';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';
import { translate } from '../../i18n/translate';

export interface OrderReceiptProps {
  order: Order;
}

export const OrderReceipt: React.FC<OrderReceiptProps> = ({ order }) => {
  const { language } = useLanguage();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const styles = useThemedStyles(createStyles);
  const isSw = language === 'sw';
  const [fiscalReceipt, setFiscalReceipt] = useState<CustomerReceiptRecord['fiscal_receipt']>(null);

  useEffect(() => {
    let active = true;
    if (!order?.id) return;
    ReceiptsRepository.getReceipt({ orderId: order.id })
      .then((rec) => {
        if (active) setFiscalReceipt(rec?.fiscal_receipt ?? null);
      })
      .catch(() => {
        if (active) setFiscalReceipt(null);
      });
    return () => {
      active = false;
    };
  }, [order?.id]);

  const items = order.items || [];
  const isDelivery = (order.fulfillmentType || 'Delivery') === 'Delivery';

  const handleShareReceipt = async () => {
    const text = formatShareableReceiptText(order, isSw ? 'sw' : 'en');
    try {
      if (Platform.OS === 'web') {
        const nav: any = typeof navigator !== 'undefined' ? navigator : null;
        if (nav?.share) {
          await nav.share({
            title: translate("customer.orderReceipt.receipt", isSw ? 'sw' : 'en', { v0: order.orderNumber }),
            text,
          });
          return;
        }
        if (nav?.clipboard?.writeText) {
          await nav.clipboard.writeText(text);
          showToast(
            translate("customer.orderReceipt.receiptCopiedAndReady", isSw ? 'sw' : 'en'),
            'success'
          );
          return;
        }
      }
      await Share.share({
        title: translate("customer.orderReceipt.receipt", isSw ? 'sw' : 'en', { v0: order.orderNumber }),
        message: text,
      });
    } catch {
      showToast(
        translate("customer.orderReceipt.couldNotShareReceipt", isSw ? 'sw' : 'en'),
        'error'
      );
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.headerMeta}>
          <Text style={styles.title}>{translate("customer.payments.receipt", isSw ? 'sw' : 'en')}</Text>
          <Text style={styles.subTitle} numberOfLines={1}>
            #{order.orderNumber} • {order.restaurantName || 'MloHub'}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.shareBtn}
          onPress={handleShareReceipt}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={translate("customer.orderReceipt.shareReceipt", isSw ? 'sw' : 'en')}
        >
          <Ionicons name="share-outline" size={16} color={colors.primary} />
          <Text style={styles.shareText}>{translate("customer.orderReceipt.share", isSw ? 'sw' : 'en')}</Text>
        </TouchableOpacity>
      </View>

      {/* Items list */}
      <View style={styles.itemsList}>
        {items.map((item, index) => {
          const name = item.itemNameSnapshot || 'Item';
          const qty = Math.max(1, item.quantity || 1);
          const price = item.priceSnapshot || item.priceTzsSnapshot || 0;
          const lineTotal = price * qty;

          return (
            <View key={item.id || String(index)} style={styles.itemRow}>
              <View style={styles.itemInfo}>
                <Text style={styles.itemName} numberOfLines={1}>
                  {qty}{translate("common.ui.x")}{' '}{name}
                </Text>
              </View>
              <Text style={styles.itemPrice}>{formatTzs(lineTotal)}</Text>
            </View>
          );
        })}
      </View>

      <View style={styles.divider} />

      {/* Standard FeeBreakdown component */}
      <FeeBreakdown
        foodSubtotalTzs={order.subtotalTzs}
        deliveryFeeTzs={order.deliveryFeeTzs}
        serviceFeeTzs={order.serviceFeeTzs}
        totalTzs={order.totalTzs}
        fulfillmentType={order.fulfillmentType || 'Delivery'}
        hideDeliveryFee={!isDelivery}
        compact={true}
      />

      <View style={styles.paymentDetailsBlock}>
        <View style={styles.metaRow}>
          <Text style={styles.paymentLabel}>
            {translate("customer.orderReceipt.paymentStatus", isSw ? 'sw' : 'en')}
          </Text>
          <View
            style={[
              styles.paymentBadge,
              order.paymentStatus === 'SUCCESS' ? styles.badgePaid : styles.badgePending,
            ]}
          >
            <Text
              style={
                order.paymentStatus === 'SUCCESS'
                  ? styles.badgePaidText
                  : styles.badgePendingText
              }
            >
              {order.paymentStatus === 'SUCCESS'
                ? translate("customer.orderReceipt.paid", isSw ? 'sw' : 'en')
                : order.paymentStatus}
            </Text>
          </View>
        </View>

        <View style={styles.metaRow}>
          <Text style={styles.paymentLabel}>
            {translate("customer.orderReceipt.paymentMethod", isSw ? 'sw' : 'en')}
          </Text>
          <Text style={styles.paymentValue}>
            {formatPaymentMethodLabel(order.paymentMethod, isSw ? 'sw' : 'en')}
          </Text>
        </View>

        {order.paymentReference ? (
          <View style={styles.metaRow}>
            <Text style={styles.paymentLabel}>
              {translate("customer.orderReceipt.reference", isSw ? 'sw' : 'en')}
            </Text>
            <Text style={styles.paymentValue} selectable>
              {order.paymentReference}
            </Text>
          </View>
        ) : null}

        {order.paidAt ? (
          <View style={styles.metaRow}>
            <Text style={styles.paymentLabel}>
              {translate("customer.orderReceipt.paidTime", isSw ? 'sw' : 'en')}
            </Text>
            <Text style={styles.paymentValue}>{formatReceiptTimeEAT(order.paidAt)}{' '}{translate("customer.ui.eat")}</Text>
          </View>
        ) : null}

        {fiscalReceipt?.verification_code || fiscalReceipt?.qr_payload ? (
          <View style={styles.metaRow}>
            <Text style={styles.paymentLabel}>
              {translate('payments.fiscal.title', isSw ? 'sw' : 'en')}
            </Text>
            <View style={{ alignItems: 'flex-end', gap: 2 }}>
              {fiscalReceipt.verification_code ? (
                <Text style={styles.paymentValue} selectable>
                  {fiscalReceipt.verification_code}
                </Text>
              ) : null}
              {fiscalReceipt.qr_payload ? (
                <TouchableOpacity
                  onPress={() => Linking.openURL(fiscalReceipt.qr_payload!).catch(() => {})}
                  accessibilityRole="link"
                >
                  <Text style={[styles.paymentValue, { color: colors.primary, textDecorationLine: 'underline' }]}>
                    {translate('payments.fiscal.verifyLink', isSw ? 'sw' : 'en')}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      borderWidth: 1,
      borderColor: colors.divider,
      marginTop: Spacing.md,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: Spacing.sm,
      gap: Spacing.sm,
    },
    headerMeta: {
      flex: 1,
    },
    title: {
      ...Typography.H3,
      fontSize: Typography.body.fontSize,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    subTitle: {
      ...Typography.Caption,
      fontSize: Typography.caption.fontSize,
      color: colors.textSecondary,
      marginTop: 2,
    },
    shareBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: Spacing.sm,
      paddingVertical: 6,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.primary + '40',
      backgroundColor: colors.primary + '12',
    },
    shareText: {
      ...Typography.Caption,
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
      color: colors.primary,
    },
    itemsList: {
      gap: Spacing.xs,
    },
    itemRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    itemInfo: {
      flex: 1,
      marginRight: Spacing.sm,
    },
    itemName: {
      ...Typography.Body,
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textPrimary,
    },
    itemPrice: {
      ...Typography.Body,
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    divider: {
      height: 1,
      backgroundColor: colors.divider,
      marginVertical: Spacing.sm,
    },
    paymentDetailsBlock: {
      marginTop: Spacing.sm,
      paddingTop: Spacing.sm,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
      gap: 6,
    },
    metaRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    paymentLabel: {
      ...Typography.Caption,
      fontSize: Typography.caption.fontSize,
      color: colors.textSecondary,
    },
    paymentValue: {
      ...Typography.Caption,
      fontSize: Typography.caption.fontSize,
      fontWeight: '600',
      color: colors.textPrimary,
      textAlign: 'right',
    },
    paymentBadge: {
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: Radii.sm,
    },
    badgePaid: {
      backgroundColor: colors.success + '15',
    },
    badgePaidText: {
      ...Typography.Caption,
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
      color: colors.success,
    },
    badgePending: {
      backgroundColor: colors.warning + '15',
    },
    badgePendingText: {
      ...Typography.Caption,
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
      color: colors.warning,
    },
  });
