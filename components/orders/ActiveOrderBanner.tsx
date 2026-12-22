import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { useAuth } from '../../context/AuthContext';
import { useActiveOrders } from '../../hooks/useActiveOrders';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { formatDarTime } from '../../utils/openingStatus';
import { Icon } from '../ui';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Shadows } from '../../theme/shadows';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';

export const ActiveOrderBanner: React.FC = () => {
  const router = useRouter();
  const { isAuthenticated } = useAuth();
  const { latestActiveOrder } = useActiveOrders();
  const { t } = useLanguage();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  if (!isAuthenticated || !latestActiveOrder) {
    return null;
  }

  const isDelivery = (latestActiveOrder.fulfillmentType || 'Delivery') === 'Delivery';
  const targetIso =
    latestActiveOrder.etaWindowFrom ||
    latestActiveOrder.promisedAt ||
    latestActiveOrder.estimatedReadyAt;
  const timeFormatted = formatDarTime(targetIso);
  const restaurantName = latestActiveOrder.restaurantName || 'Restaurant';

  const actionVerb = isDelivery
    ? t('trackingActiveBannerArrives')
    : t('trackingActiveBannerReady');

  const summary = timeFormatted
    ? `${t('trackingActiveBannerPrefix')} · ${actionVerb} ${timeFormatted} · ${restaurantName} — ${t('homeActiveTrack')}`
    : `${t('trackingActiveBannerPrefix')} · ${restaurantName} — ${t('homeActiveTrack')}`;

  const handlePress = () => {
    router.push({
      pathname: '/(tabs)/orders',
      params: { orderId: latestActiveOrder.id },
    });
  };

  return (
    <TouchableOpacity
      style={styles.bannerContainer}
      onPress={handlePress}
      activeOpacity={0.85}
      accessible={true}
      accessibilityRole="button"
      accessibilityLabel={summary}
    >
      <View style={styles.iconCircle}>
        <Icon name={isDelivery ? 'scooter' : 'takeaway'} size={18} color={colors.primary} />
      </View>

      <View style={styles.textWrap}>
        <Text style={styles.bannerText} numberOfLines={1}>
          {summary}
        </Text>
      </View>

      <Icon name="chevronRight" size={18} color={colors.textSecondary} />
    </TouchableOpacity>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    bannerContainer: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.lg,
      paddingVertical: Spacing.sm,
      paddingHorizontal: Spacing.md,
      marginHorizontal: Spacing.md,
      marginTop: Spacing.xs,
      marginBottom: Spacing.sm,
      flexDirection: 'row',
      alignItems: 'center',
      ...Shadows.floating,
    },
    iconCircle: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: Spacing.sm,
    },
    textWrap: {
      flex: 1,
      marginRight: Spacing.xs,
    },
    bannerText: {
      ...Typography.bodySmall,
      color: colors.textPrimary,
      fontWeight: '700',
    },
  });
