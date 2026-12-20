import { useThemedStyles } from '../../hooks/useThemedStyles';
import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  ScrollView,
  TouchableOpacity,
  Linking,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Order } from '../../types/domain';
import { ArrivalCard } from './ArrivalCard';
import { OrderDeclinedCard } from './OrderDeclinedCard';
import { OrderRemindAndCallBar } from './OrderRemindAndCallBar';
import { OrderProgress } from './OrderProgress';
import { OrderReceipt } from './OrderReceipt';
import { CustomerDeliveryHandoffCard } from './CustomerDeliveryHandoffCard';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';
import { translate } from '../../i18n/translate';

export interface OrderDetailSheetProps {
  order: Order | null;
  visible: boolean;
  onClose: () => void;
  onCancelOrder?: (orderId: string) => Promise<void>;
  onOpenHelp?: (order: Order) => void;
  onRefresh?: () => Promise<void>;
  isRefreshing?: boolean;
}

export const OrderDetailSheet: React.FC<OrderDetailSheetProps> = ({
  order,
  visible,
  onClose,
  onCancelOrder,
  onOpenHelp,
  onRefresh,
  isRefreshing = false,
}) => {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  if (!order) return null;

  const isPending = order.status === 'PENDING';

  const handleShareWhatsApp = () => {
    const appUrl = process.env.EXPO_PUBLIC_APP_URL || 'https://mlohub.expo.app';
    const itemsSummary = (order.items || [])
      .map((it) => `${it.quantity || 1}x ${it.itemNameSnapshot}`)
      .join(', ');

    const text =
      translate("customer.orderDetail.orderedFromOrderTrack", language, { v0: order.restaurantName || 'MloHub', v1: order.orderNumber, v2: itemsSummary, v3: appUrl });

    Linking.openURL(`https://wa.me/?text=${encodeURIComponent(text)}`);
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.sheetContainer}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Text style={styles.headerTitle}>#{order.orderNumber}</Text>
              <Text style={styles.headerSub} numberOfLines={1}>
                {order.restaurantName || 'Restaurant'}
              </Text>
            </View>

            <View style={styles.headerRight}>
              {onRefresh ? (
                <TouchableOpacity
                  style={styles.refreshBtn}
                  onPress={onRefresh}
                  disabled={isRefreshing}
                  activeOpacity={0.7}
                >
                  {isRefreshing ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <View style={styles.updatedBadge}>
                      <Ionicons name="refresh" size={13} color={colors.primary} />
                      <Text style={styles.updatedText}>
                        {t('trackingUpdatedJustNow')}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity accessibilityLabel="Close" style={styles.closeBtn} onPress={onClose} activeOpacity={0.7}>
                <Ionicons name="close" size={20} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Body */}
          <ScrollView
            style={styles.scrollArea}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {/* Declined / Cancelled Order Explanation, Refund Status & Similar Nearby */}
            <OrderDeclinedCard order={order} onSelectAlternative={onClose} />

            {/* Arrival & Countdown */}
            <ArrivalCard order={order} onOpenHelp={onOpenHelp} />

            {/* Step Milestones */}
            <OrderProgress order={order} onOpenHelp={onOpenHelp} />

            {/* Delivery Destination (if present) */}
            {order.deliveryAddress ? (
              <View style={styles.addressBox}>
                <View style={styles.addressRow}>
                  <Ionicons name="location-outline" size={18} color={colors.primary} />
                  <Text style={styles.addressLabel}>
                    {translate("customer.orderDetail.deliveryAddress", language)}
                  </Text>
                </View>
                <Text style={styles.addressText}>{order.deliveryAddress}</Text>
              </View>
            ) : null}

            {/* Itemized Receipt & Fee Breakdown */}
            <OrderReceipt order={order} />

            {/* WhatsApp Share Button */}
            <TouchableOpacity
              style={styles.shareBtn}
              onPress={handleShareWhatsApp}
              activeOpacity={0.8}
            >
              <Ionicons name="logo-whatsapp" size={16} color={colors.white} />
              <Text style={styles.shareBtnText}>{t('orderShareWhatsAppButton')}</Text>
            </TouchableOpacity>

            {/* Remind Restaurant + Call Restaurant (after acceptance) + Order Help */}
            <CustomerDeliveryHandoffCard order={order} />
            <OrderRemindAndCallBar
              order={order}
              onReminded={onRefresh}
              onOpenHelp={
                onOpenHelp
                  ? (ord) => {
                      onClose();
                      onOpenHelp(ord);
                    }
                  : undefined
              }
            />

            {/* Cancel Button if order is still PENDING */}
            {isPending && onCancelOrder ? (
              <TouchableOpacity
                style={styles.cancelOrderBtn}
                onPress={() => onCancelOrder(order.id)}
                activeOpacity={0.8}
              >
                <Text style={styles.cancelOrderBtnText}>
                  {translate("customer.orderDetail.cancelOrder", language)}
                </Text>
              </TouchableOpacity>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.5)',
      justifyContent: 'flex-end',
    },
    sheetContainer: {
      backgroundColor: colors.background,
      borderTopLeftRadius: Radii.xl,
      borderTopRightRadius: Radii.xl,
      maxHeight: '92%',
      minHeight: '60%',
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
    headerLeft: {
      flex: 1,
    },
    headerTitle: {
      ...Typography.H3,
      fontSize: Typography.body.fontSize,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    headerSub: {
      ...Typography.Caption,
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textSecondary,
    },
    headerRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
    },
    refreshBtn: {
      paddingHorizontal: Spacing.xs,
      paddingVertical: 4,
    },
    updatedBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      backgroundColor: colors.primary + '12',
      paddingHorizontal: 6,
      paddingVertical: 3,
      borderRadius: Radii.sm,
    },
    updatedText: {
      ...Typography.Caption,
      fontSize: Typography.caption.fontSize,
      fontWeight: '600',
      color: colors.primary,
    },
    closeBtn: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: colors.surfaceInteractive,
      alignItems: 'center',
      justifyContent: 'center',
      marginLeft: Spacing.xs,
    },
    scrollArea: {
      flex: 1,
    },
    scrollContent: {
      padding: Spacing.md,
      paddingBottom: Spacing.xxl,
    },
    addressBox: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      marginTop: Spacing.md,
      borderWidth: 1,
      borderColor: colors.divider,
    },
    addressRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      marginBottom: 4,
    },
    addressLabel: {
      ...Typography.Caption,
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    addressText: {
      ...Typography.Body,
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textPrimary,
    },
    shareBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
      backgroundColor: colors.success,
      borderRadius: Radii.md,
      paddingVertical: Spacing.md,
      marginTop: Spacing.md,
    },
    shareBtnText: {
      ...Typography.Body,
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '700',
      color: colors.white,
    },
    helpBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: Spacing.sm,
      paddingHorizontal: Spacing.md,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.primary,
      backgroundColor: colors.primary + '10',
      marginTop: Spacing.sm,
      gap: Spacing.xs,
    },
    helpBtnText: {
      ...Typography.Body,
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '600',
      color: colors.primary,
    },
    cancelOrderBtn: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: Spacing.sm,
      marginTop: Spacing.sm,
    },
    cancelOrderBtnText: {
      ...Typography.Body,
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '600',
      color: colors.error,
    },
  });
