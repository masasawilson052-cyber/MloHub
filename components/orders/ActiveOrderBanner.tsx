import { useThemedStyles } from '../../hooks/useThemedStyles';
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { useActiveOrders } from '../../hooks/useActiveOrders';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { formatDarTime } from '../../utils/openingStatus';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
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
  const targetIso = latestActiveOrder.promisedAt || latestActiveOrder.estimatedReadyAt;
  const timeFormatted = formatDarTime(targetIso);
  const restaurantName = latestActiveOrder.restaurantName || 'Restaurant';

  const actionVerb = isDelivery
    ? t('trackingActiveBannerArrives')
    : t('trackingActiveBannerReady');

  const bannerText = timeFormatted
    ? `${t('trackingActiveBannerPrefix')} ${restaurantName} ${actionVerb} ${timeFormatted}`
    : `${t('trackingActiveBannerPrefix')} ${restaurantName}`;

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
      accessibilityLabel={bannerText}
    >
      <View style={styles.iconCircle}>
        <Ionicons
          name={isDelivery ? 'bicycle' : 'bag-handle'}
          size={18}
          color={colors.white}
        />
      </View>

      <View style={styles.textWrap}>
        <Text style={styles.bannerText} numberOfLines={1}>
          {bannerText}
        </Text>
      </View>

      <Ionicons name="chevron-forward" size={18} color={colors.white} />
    </TouchableOpacity>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    bannerContainer: {
      backgroundColor: colors.primary,
      borderRadius: Radii.lg,
      paddingVertical: Spacing.sm,
      paddingHorizontal: Spacing.md,
      marginHorizontal: Spacing.md,
      marginBottom: Spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      shadowColor: colors.black,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.15,
      shadowRadius: 4,
      elevation: 3,
    },
    iconCircle: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: 'rgba(255, 255, 255, 0.25)',
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: Spacing.sm,
    },
    textWrap: {
      flex: 1,
      marginRight: Spacing.xs,
    },
    bannerText: {
      ...Typography.Body,
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '700',
      color: colors.white,
    },
  });
