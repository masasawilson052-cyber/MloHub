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
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';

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
  const styles = createStyles(colors);

  if (!order) return null;

  const isPending = order.status === 'PENDING';

  const handleShareWhatsApp = () => {
    const appUrl = process.env.EXPO_PUBLIC_APP_URL || 'https://mlohub.expo.app';
    const itemsSummary = (order.items || [])
      .map((it) => `${it.quantity || 1}x ${it.itemNameSnapshot}`)
      .join(', ');

    const text =
      language === 'sw'
        ? `Nimeagiza kutoka ${order.restaurantName || 'MloHub'}!\nOda #${order.orderNumber}: ${itemsSummary}.\nFuatilia: ${appUrl}`
        : `Ordered from ${order.restaurantName || 'MloHub'}!\nOrder #${order.orderNumber}: ${itemsSummary}.\nTrack here: ${appUrl}`;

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

              <TouchableOpacity style={styles.closeBtn} onPress={onClose} activeOpacity={0.7}>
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
                    {language === 'sw' ? 'Mahali pa Kupeleka:' : 'Delivery Address:'}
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
                  {language === 'sw' ? 'Ghairi Agizo' : 'Cancel Order'}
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
      fontSize: 16,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    headerSub: {
      ...Typography.Caption,
      fontSize: 13,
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
      fontSize: 11,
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
      fontSize: 12,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    addressText: {
      ...Typography.Body,
      fontSize: 13,
      color: colors.textPrimary,
    },
    shareBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
      backgroundColor: '#25D366',
      borderRadius: Radii.md,
      paddingVertical: Spacing.md,
      marginTop: Spacing.md,
    },
    shareBtnText: {
      ...Typography.Body,
      fontSize: 14,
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
      fontSize: 14,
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
      fontSize: 13,
      fontWeight: '600',
      color: colors.error,
    },
  });
