import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { useAuth } from '../../context/AuthContext';
import { useActiveOrders } from '../../hooks/useActiveOrders';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { formatArrivalWindow } from '../../utils/arrivalWindow';
import { formatDarTime } from '../../utils/openingStatus';
import { Icon } from '../ui';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Shadows } from '../../theme/shadows';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';

function stageLabelKey(status: string, isPickup: boolean): string {
  if (status === 'ACCEPTED') return 'trackingBannerStageAccepted';
  if (status === 'PREPARING') return 'trackingBannerStageCooking';
  if (status === 'READY') return isPickup ? 'trackingBannerStageReady' : 'trackingBannerStagePacked';
  if (status === 'OUT_FOR_DELIVERY') return 'trackingBannerStageOnTheWay';
  return 'trackingBannerStageWaiting';
}

export const ActiveOrderBanner: React.FC = () => {
  const router = useRouter();
  const { isAuthenticated } = useAuth();
  const { activeOrders, latestActiveOrder } = useActiveOrders();
  const { t } = useLanguage();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  if (!isAuthenticated || !latestActiveOrder) {
    return null;
  }

  const isPickup = (latestActiveOrder.fulfillmentType || 'Delivery') !== 'Delivery';
  const stageText = t(stageLabelKey(latestActiveOrder.status, isPickup));
  const restaurantName =
    latestActiveOrder.restaurantShortName || latestActiveOrder.restaurantName || 'Restaurant';

  const windowText =
    latestActiveOrder.etaWindowFrom && latestActiveOrder.etaWindowTo
      ? formatArrivalWindow(latestActiveOrder.etaWindowFrom, latestActiveOrder.etaWindowTo)
      : formatDarTime(latestActiveOrder.promisedAt || latestActiveOrder.estimatedReadyAt);

  const extraCount = activeOrders.length > 1 ? activeOrders.length - 1 : 0;

  return (
    <View style={styles.row}>
      <TouchableOpacity
        style={styles.bannerContainer}
        onPress={() => router.push(`/o/${encodeURIComponent(latestActiveOrder.orderNumber)}` as any)}
        activeOpacity={0.85}
        accessible={true}
        accessibilityRole="button"
        accessibilityLabel={`${stageText} · ${restaurantName}`}
      >
        <View style={styles.iconCircle}>
          <Icon name={isPickup ? 'takeaway' : 'scooter'} size={18} color={colors.primary} />
        </View>

        <View style={styles.textWrap}>
          <Text style={styles.bannerText} numberOfLines={1}>
            <Text style={styles.stageBold}>{stageText}</Text>
            {` · ${restaurantName}`}
          </Text>
        </View>

        {windowText ? (
          <Text style={styles.windowText}>{windowText}</Text>
        ) : null}

        <Icon name="chevronRight" size={18} color={colors.textSecondary} />
      </TouchableOpacity>

      {extraCount > 0 ? (
        <TouchableOpacity
          style={styles.morePill}
          onPress={() => router.push('/(tabs)/orders' as any)}
          accessibilityRole="button"
        >
          <Text style={styles.moreText}>
            {t('trackingBannerMore').replace('{count}', String(extraCount))}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      marginHorizontal: Spacing.md,
      marginTop: Spacing.xs,
      marginBottom: Spacing.sm,
      gap: Spacing.xs,
    },
    bannerContainer: {
      flex: 1,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.lg,
      paddingVertical: Spacing.sm,
      paddingHorizontal: Spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      ...Shadows.floating,
    },
    iconCircle: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 2,
    },
    textWrap: {
      flex: 1,
    },
    bannerText: {
      ...Typography.bodySmall,
      color: colors.textPrimary,
    },
    stageBold: {
      fontWeight: '800',
    },
    windowText: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    morePill: {
      backgroundColor: colors.primarySoft,
      borderRadius: Radii.pill,
      paddingHorizontal: Spacing.sm,
      paddingVertical: Spacing.sm,
    },
    moreText: {
      ...Typography.caption,
      fontWeight: '800',
      color: colors.primary,
    },
  });
