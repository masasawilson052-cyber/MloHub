import React from 'react';
import { Linking, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CheckCircle2, MapPin, Navigation } from 'lucide-react-native';
import { Order } from '../../types/domain';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';
import { TrackingOrderCard } from './TrackingOrderCard';

export interface PickupReadyViewProps {
  order: Order;
  handoffCode: string | null;
  onOpenDetails: () => void;
}

export const PickupReadyView: React.FC<PickupReadyViewProps> = ({
  order,
  handoffCode,
  onOpenDetails,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const openDirections = () => {
    if (order.branchLatitude != null && order.branchLongitude != null) {
      const url = Platform.select({
        ios: `maps://app?daddr=${order.branchLatitude},${order.branchLongitude}`,
        android: `google.navigation:q=${order.branchLatitude},${order.branchLongitude}`,
        default: `https://www.google.com/maps/dir/?api=1&destination=${order.branchLatitude},${order.branchLongitude}`,
      });
      if (url) void Linking.openURL(url);
    }
  };

  return (
    <View style={styles.pickupWrap}>
      <View style={styles.pickupIconCircle}>
        <CheckCircle2 size={36} color={colors.success} />
      </View>
      <Text style={styles.pickupTitle}>{t('trackingHeadlinePickupReady')}</Text>
      <Text style={styles.pickupSub}>{t('trackingPickupShowNumber')}</Text>

      <View style={styles.pickupNumberCard}>
        <Text style={styles.pickupNumber}>{order.orderNumber}</Text>
        {handoffCode ? (
          <Text style={styles.pickupCode}>
            {`${t('trackingPickupCodeLabel')}: ${handoffCode}`}
          </Text>
        ) : null}
      </View>

      {order.restaurantAddress ? (
        <View style={styles.addressCard}>
          <MapPin size={18} color={colors.primary} />
          <Text style={styles.addressText}>{order.restaurantAddress}</Text>
        </View>
      ) : null}

      {order.branchLatitude != null && order.branchLongitude != null ? (
        <TouchableOpacity
          style={styles.directionsBtn}
          onPress={openDirections}
          accessibilityRole="button"
        >
          <Navigation size={18} color={colors.onPrimary} />
          <Text style={styles.directionsText}>{t('trackingPickupDirections')}</Text>
        </TouchableOpacity>
      ) : null}

      <TrackingOrderCard order={order} onPressDetails={onOpenDetails} />
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    pickupWrap: {
      gap: Spacing.md,
      alignItems: 'center',
      paddingTop: Spacing.md,
    },
    pickupIconCircle: {
      width: 72,
      height: 72,
      borderRadius: 36,
      backgroundColor: colors.successSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pickupTitle: {
      ...Typography.title,
      fontWeight: '800',
      color: colors.textPrimary,
      textAlign: 'center',
    },
    pickupSub: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
      textAlign: 'center',
    },
    pickupNumberCard: {
      backgroundColor: colors.card,
      borderWidth: 1.5,
      borderColor: colors.primary,
      borderRadius: Radii.xl,
      paddingVertical: Spacing.lg,
      paddingHorizontal: Spacing.xl,
      alignItems: 'center',
      gap: Spacing.xs,
      width: '100%',
    },
    pickupNumber: {
      ...Typography.displayLarge,
      fontWeight: '800',
      color: colors.primary,
      letterSpacing: 3,
      fontVariant: ['tabular-nums'],
    },
    pickupCode: {
      ...Typography.body,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    addressCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.md,
      padding: Spacing.md,
      width: '100%',
    },
    addressText: {
      ...Typography.bodySmall,
      color: colors.textPrimary,
      flex: 1,
    },
    directionsBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.sm,
      backgroundColor: colors.primary,
      borderRadius: Radii.pill,
      paddingVertical: Spacing.md,
      paddingHorizontal: Spacing.lg,
      width: '100%',
    },
    directionsText: {
      ...Typography.body,
      fontWeight: '700',
      color: colors.onPrimary,
    },
  });
