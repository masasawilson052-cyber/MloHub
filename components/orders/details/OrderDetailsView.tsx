import React, { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Order } from '../../../types/domain';
import { CustomerOrderRefundTimeline } from '../../../types/moneyControl';
import { useLanguage } from '../../../context/LanguageContext';
import { useTheme } from '../../../context/ThemeContext';
import { DESKTOP_MIN_WIDTH } from '../../../constants/layout';
import { ReceiptsRepository } from '../../../repositories/receipts.repository';
import { CustomerReceiptRecord } from '../../../utils/receiptHtml';
import { formatTzs } from '../../../utils/format';
import { formatDarTime } from '../../../utils/openingStatus';
import { Radii } from '../../../theme/radius';
import { Spacing } from '../../../theme/spacing';
import { Typography } from '../../../theme/typography';
import { ThemeColors } from '../../../theme/palettes';
import { RefundTimelineCard } from '../RefundTimelineCard';
import { ReceiptActions } from './ReceiptActions';

export interface OrderDetailsViewProps {
  order: Order;
  refundTimeline: CustomerOrderRefundTimeline | null;
  onReportProblem: () => void;
  onReorderThis: () => void;
  onRateIt?: () => void;
}

export const OrderDetailsView: React.FC<OrderDetailsViewProps> = ({
  order,
  refundTimeline,
  onReportProblem,
  onReorderThis,
  onRateIt,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_MIN_WIDTH;
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const [receipt, setReceipt] = useState<CustomerReceiptRecord | null>(null);

  useEffect(() => {
    let active = true;
    void ReceiptsRepository.getReceipt({ orderId: order.id })
      .then((rec) => {
        if (active) setReceipt(rec);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [order.id]);

  const isCancelled = order.status === 'CANCELLED' || order.status === 'REJECTED';
  const isPickup = order.fulfillmentType !== 'Delivery';
  const items = order.items || [];
  const discountTzs = Math.max(
    0,
    (order.subtotalTzs || 0) + (order.deliveryFeeTzs || 0) + (order.serviceFeeTzs || 0) - (order.totalTzs || 0)
  );

  const paymentLine =
    order.paymentMethod === 'CASH'
      ? t('orderDetailCashOnDelivery')
      : [
          order.paymentMethod || 'Mobile Money',
          receipt?.masked_payer_phone,
          order.paymentReference ? `ref ${order.paymentReference}` : null,
        ]
          .filter(Boolean)
          .join(' · ');

  const leftColumn = (
    <View style={styles.col}>
      <View style={styles.card}>
        {items.map((item) => (
          <View key={item.id} style={styles.row}>
            <Text style={styles.itemName}>{`${item.quantity}× ${item.itemNameSnapshot}`}</Text>
            <Text style={styles.itemPrice}>{formatTzs(item.subtotal || 0)}</Text>
          </View>
        ))}

        <View style={styles.divider} />

        {!isPickup ? (
          <View style={styles.row}>
            <Text style={styles.mutedLabel}>{t('feeBreakdownDeliveryFee')}</Text>
            <Text style={styles.itemPrice}>{formatTzs(order.deliveryFeeTzs || 0)}</Text>
          </View>
        ) : null}

        <View style={styles.row}>
          <Text style={styles.mutedLabel}>{t('feeBreakdownServiceFee')}</Text>
          <Text style={styles.itemPrice}>{formatTzs(order.serviceFeeTzs || 0)}</Text>
        </View>

        {discountTzs > 0 ? (
          <View style={styles.row}>
            <Text style={styles.discountLabel}>{t('feeBreakdownDiscount')}</Text>
            <Text style={styles.discountValue}>{`-${formatTzs(discountTzs)}`}</Text>
          </View>
        ) : null}

        {!isCancelled ? (
          <>
            <View style={styles.divider} />
            <View style={styles.row}>
              <Text style={styles.totalLabel}>{t('orderDetailTotalPaid')}</Text>
              <Text style={styles.totalValue}>{formatTzs(order.totalTzs || 0)}</Text>
            </View>
          </>
        ) : null}
      </View>

      {isCancelled ? (
        <RefundTimelineCard
          refund={refundTimeline}
          fallbackAmountTzs={order.totalTzs || 0}
          language={language}
        />
      ) : null}
    </View>
  );

  const rightColumn = (
    <View style={styles.col}>
      <View style={styles.card}>
        <Text style={styles.restName}>{order.restaurantName || 'Restaurant'}</Text>
        <Text style={styles.subMeta}>
          {`${order.restaurantAddress || ''} ${formatDarTime(order.completedAt || order.createdAt)}`.trim()}
        </Text>
        {onRateIt && order.status === 'COMPLETED' ? (
          <TouchableOpacity style={styles.rateBtn} onPress={onRateIt} accessibilityRole="button">
            <Text style={styles.rateBtnText}>{t('ordersActionRateIt')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionLabel}>{t('orderDetailPaymentLabel')}</Text>
        <Text style={styles.bodyValue}>{paymentLine}</Text>

        <View style={styles.divider} />

        <Text style={styles.sectionLabel}>
          {isPickup ? t('orderDetailPickedUpFrom') : t('orderDetailDeliveredTo')}
        </Text>
        <Text style={styles.bodyValue}>
          {isPickup ? order.restaurantAddress || order.restaurantName || '' : order.deliveryAddress || '—'}
        </Text>
      </View>

      {receipt?.fiscal_receipt?.verification_code || receipt?.fiscal_receipt?.qr_payload ? (
        <View style={styles.card}>
          <Text style={styles.sectionLabel}>{t('orderDetailFiscalReceipt')}</Text>
          {receipt.fiscal_receipt.verification_code ? (
            <Text style={styles.bodyValue} selectable>
              {receipt.fiscal_receipt.verification_code}
            </Text>
          ) : null}
          {receipt.fiscal_receipt.qr_payload ? (
            <TouchableOpacity
              onPress={() => void Linking.openURL(receipt.fiscal_receipt!.qr_payload!).catch(() => {})}
              accessibilityRole="link"
            >
              <Text style={styles.qrLink}>{t('payments.fiscal.verifyLink')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      <ReceiptActions
        order={order}
        onReportProblem={onReportProblem}
        onReorderThis={onReorderThis}
      />
    </View>
  );

  if (isDesktop) {
    return (
      <View style={styles.desktopRow}>
        <View style={styles.desktopCol}>{leftColumn}</View>
        <View style={styles.desktopCol}>{rightColumn}</View>
      </View>
    );
  }

  return (
    <View style={styles.mobileCol}>
      {rightColumn}
      {leftColumn}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    mobileCol: {
      gap: Spacing.md,
    },
    desktopRow: {
      flexDirection: 'row',
      gap: Spacing.lg,
      maxWidth: 960,
      width: '100%',
      alignSelf: 'center',
    },
    desktopCol: {
      flex: 1,
    },
    col: {
      gap: Spacing.md,
    },
    card: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      gap: Spacing.xs,
    },
    row: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    itemName: {
      ...Typography.bodySmall,
      color: colors.textPrimary,
      flex: 1,
    },
    itemPrice: {
      ...Typography.bodySmall,
      fontWeight: '700',
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    mutedLabel: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    discountLabel: {
      ...Typography.bodySmall,
      color: colors.success,
      fontWeight: '700',
    },
    discountValue: {
      ...Typography.bodySmall,
      color: colors.success,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    divider: {
      height: 1,
      backgroundColor: colors.border,
      marginVertical: Spacing.xs,
    },
    totalLabel: {
      ...Typography.body,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    totalValue: {
      ...Typography.bodyLarge,
      fontWeight: '800',
      color: colors.primary,
      fontVariant: ['tabular-nums'],
    },
    restName: {
      ...Typography.heading,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    subMeta: {
      ...Typography.caption,
      color: colors.textSecondary,
    },
    rateBtn: {
      alignSelf: 'flex-start',
      marginTop: Spacing.xs,
      paddingHorizontal: Spacing.md,
      paddingVertical: 6,
      borderRadius: Radii.pill,
      backgroundColor: colors.primarySoft,
    },
    rateBtnText: {
      ...Typography.caption,
      fontWeight: '800',
      color: colors.primary,
    },
    sectionLabel: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    bodyValue: {
      ...Typography.bodySmall,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    qrLink: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.primary,
      textDecorationLine: 'underline',
    },
  });
