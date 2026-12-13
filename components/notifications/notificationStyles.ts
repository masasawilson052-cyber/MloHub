import { Typography } from '../../theme/typography';
import { StyleSheet } from 'react-native';
import { ThemeColors } from '../../theme/palettes';
import { Spacing, Radii, Shadows } from '../../constants/theme';
import { NotificationType } from '../../context/NotificationContext';

export interface TypeVisualConfig {
  icon: string;
  bg: string;
  fg: string;
  badgeBg: string;
  badgeFg: string;
  labelEn: string;
  labelSw: string;
}

export function getTypeConfig(type: any, colors: ThemeColors): TypeVisualConfig {
  switch (type) {
    case 'order_placed':
    case 'ORDER_CREATED':
      return {
        icon: 'receipt-outline',
        bg: colors.primarySoft,
        fg: colors.primary,
        badgeBg: colors.primarySoft,
        badgeFg: colors.primary,
        labelEn: 'Order Placed',
        labelSw: 'Oda Imetumwa',
      };
    case 'order_confirmed':
    case 'ORDER_ACCEPTED':
      return {
        icon: 'checkmark-circle-outline',
        bg: colors.successSoft,
        fg: colors.success,
        badgeBg: colors.successSoft,
        badgeFg: colors.success,
        labelEn: 'Accepted',
        labelSw: 'Imekubaliwa',
      };
    case 'order_preparing':
    case 'ORDER_PREPARING':
      return {
        icon: 'restaurant-outline',
        bg: colors.surfaceInteractive,
        fg: colors.textMuted,
        badgeBg: colors.surfaceInteractive,
        badgeFg: colors.textMuted,
        labelEn: 'Preparing',
        labelSw: 'Inaandaliwa',
      };
    case 'order_out_for_delivery':
    case 'ORDER_OUT_FOR_DELIVERY':
      return {
        icon: 'bicycle-outline',
        bg: colors.surfaceInteractive,
        fg: colors.textPrimary,
        badgeBg: colors.surfaceInteractive,
        badgeFg: colors.textPrimary,
        labelEn: 'On the Way',
        labelSw: 'Iko Njiani',
      };
    case 'order_ready':
    case 'ORDER_READY':
      return {
        icon: 'bag-check-outline',
        bg: colors.successSoft,
        fg: colors.success,
        badgeBg: colors.successSoft,
        badgeFg: colors.success,
        labelEn: 'Ready for Pickup',
        labelSw: 'Iko Tayari',
      };
    case 'order_delivered':
    case 'ORDER_COMPLETED':
      return {
        icon: 'checkmark-done-circle-outline',
        bg: colors.successSoft,
        fg: colors.success,
        badgeBg: colors.successSoft,
        badgeFg: colors.success,
        labelEn: 'Completed',
        labelSw: 'Imekamilika',
      };
    case 'order_cancelled':
    case 'ORDER_CANCELLED':
    case 'ORDER_REJECTED':
      return {
        icon: 'close-circle-outline',
        bg: colors.dangerSoft,
        fg: colors.danger,
        badgeBg: colors.dangerSoft,
        badgeFg: colors.danger,
        labelEn: type === 'ORDER_REJECTED' ? 'Rejected' : 'Cancelled',
        labelSw: type === 'ORDER_REJECTED' ? 'Imekataliwa' : 'Imefutwa',
      };
    case 'payment_success':
    case 'PAYMENT_CONFIRMED':
      return {
        icon: 'cash-outline',
        bg: colors.successSoft,
        fg: colors.success,
        badgeBg: colors.successSoft,
        badgeFg: colors.success,
        labelEn: 'Payment Confirmed',
        labelSw: 'Malipo Yamethibitishwa',
      };
    case 'payment_failed':
    case 'PAYMENT_FAILED':
      return {
        icon: 'alert-circle-outline',
        bg: colors.dangerSoft,
        fg: colors.danger,
        badgeBg: colors.dangerSoft,
        badgeFg: colors.danger,
        labelEn: 'Payment Failed',
        labelSw: 'Malipo Yameshindwa',
      };
    case 'reservation_confirmed':
      return {
        icon: 'calendar-outline',
        bg: colors.primarySoft,
        fg: colors.primary,
        badgeBg: colors.primarySoft,
        badgeFg: colors.primary,
        labelEn: 'Reservation Confirmed',
        labelSw: 'Nafasi Imethibitishwa',
      };
    default:
      return {
        icon: 'notifications-outline',
        bg: colors.surfaceInteractive,
        fg: colors.textSecondary,
        badgeBg: colors.surfaceInteractive,
        badgeFg: colors.textSecondary,
        labelEn: 'Notification',
        labelSw: 'Taarifa',
      };
  }
}

export function createNotificationStyles(colors: ThemeColors) {
  return StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.appBackground,
    },
    topHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.lg,
      paddingVertical: Spacing.md,
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderLight,
    },
    headerTitleWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    headerTitle: {
      fontSize: Typography.heading.fontSize,
      fontWeight: '700',
      color: colors.text,
    },
    unreadBadge: {
      backgroundColor: colors.primary,
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: Radii.full,
    },
    unreadBadgeText: {
      color: colors.white,
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
    },
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    iconBtn: {
      padding: Spacing.xs,
    },
    markAllText: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '600',
      color: colors.primary,
    },
    container: {
      flex: 1,
    },
    sectionTitle: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '700',
      color: colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.8,
      paddingHorizontal: Spacing.lg,
      marginTop: Spacing.lg,
      marginBottom: Spacing.sm,
    },
    card: {
      flexDirection: 'row',
      padding: Spacing.md,
      marginHorizontal: Spacing.lg,
      marginBottom: Spacing.sm,
      backgroundColor: colors.surface,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.borderLight,
      ...Shadows.sm,
    },
    cardUnread: {
      backgroundColor: colors.surfaceInteractive,
      borderColor: colors.primarySoft,
    },
    iconBox: {
      width: 44,
      height: 44,
      borderRadius: Radii.md,
      justifyContent: 'center',
      alignItems: 'center',
      marginRight: Spacing.md,
    },
    contentBox: {
      flex: 1,
    },
    cardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 2,
    },
    pill: {
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: Radii.sm,
    },
    pillText: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
    },
    timeText: {
      fontSize: Typography.caption.fontSize,
      color: colors.textMuted,
    },
    cardTitle: {
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '700',
      color: colors.text,
      marginTop: 2,
    },
    cardMessage: {
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textSecondary,
      lineHeight: 18,
      marginTop: 4,
    },
    actionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: Spacing.sm,
      paddingTop: Spacing.xs,
      borderTopWidth: 1,
      borderTopColor: colors.borderLight,
    },
    actionBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    actionBtnText: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '600',
      color: colors.primary,
    },
    deleteBtn: {
      padding: 4,
    },
    dotUnread: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.primary,
      position: 'absolute',
      top: 12,
      right: 12,
    },
    emptyContainer: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: Spacing.xxl,
      marginTop: 60,
    },
    emptyTitle: {
      fontSize: Typography.heading.fontSize,
      fontWeight: '700',
      color: colors.text,
      marginTop: Spacing.md,
    },
    emptySubtitle: {
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textMuted,
      textAlign: 'center',
      marginTop: Spacing.xs,
      lineHeight: 20,
    },
  });
}
