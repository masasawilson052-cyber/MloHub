import React, { useMemo, useRef } from 'react';
import { View, Text, TouchableOpacity, Pressable, StyleSheet, Animated } from 'react-native';
import { AppImage } from '../ui/AppImage';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Icon } from '../ui';
import { BrandTokens, DarkTokens } from '../../theme/tokens';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { DiscoveryFeedItem, DiscoveryServiceMode } from '../../types/discoveryFeed';
import { formatDistanceLabel, formatOpensAtEat } from '../../repositories/discoveryFeed.repository';
import { formatEtaRange } from '../../utils/arrivalWindow';
import { formatTzs } from '../../utils/formatters';

export interface RestaurantFeedCardProps {
  restaurant: DiscoveryFeedItem;
  service: DiscoveryServiceMode;
  offerLabel?: string | null;
  isOffline?: boolean;
  isFavorite?: boolean;
  onToggleFavorite?: (_restaurantId: string) => void;
  onPress: (_restaurant: DiscoveryFeedItem) => void;
}

export const RestaurantFeedCard: React.FC<RestaurantFeedCardProps> = ({
  restaurant,
  service,
  offerLabel,
  isOffline = false,
  isFavorite = false,
  onToggleFavorite,
  onPress,
}) => {
  const { colors, isDark } = useTheme();
  const { t, language } = useLanguage();
  const reducedMotion = useReducedMotion();
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const lang = language === 'sw' ? 'sw' : 'en';
  const isClosed = !restaurant.openNow;
  const opensAt = isClosed ? formatOpensAtEat(restaurant.nextOpenAt) : null;
  const etaRange = formatEtaRange(restaurant.etaMin, restaurant.etaMax, lang);
  const distLabel = formatDistanceLabel(restaurant.distanceM);
  const photoUri = restaurant.coverCardUrl || restaurant.coverImageUrl;
  const initial = (restaurant.restaurantName || 'M').trim().slice(0, 1).toUpperCase();

  const handlePressIn = () => {
    if (reducedMotion) return;
    Animated.timing(scaleAnim, { toValue: 0.98, duration: 90, useNativeDriver: true }).start();
  };

  const handlePressOut = () => {
    if (reducedMotion) return;
    Animated.timing(scaleAnim, { toValue: 1, duration: 120, useNativeDriver: true }).start();
  };

  const feeLabel =
    restaurant.deliveryFeeFromTzs === 0
      ? t('homeFreeDelivery')
      : restaurant.deliveryFeeFromTzs != null
        ? t('homeDeliveryFee').replace('{fee}', formatTzs(restaurant.deliveryFeeFromTzs))
        : null;

  return (
    <Animated.View style={[styles.wrap, { transform: [{ scale: scaleAnim }] }]}>
      <Pressable
        onPress={() => onPress(restaurant)}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        accessibilityRole="button"
        accessibilityLabel={restaurant.restaurantName}
      >
        <View style={styles.photoBox}>
          {photoUri ? (
            <AppImage
              source={photoUri}
              preset="cover"
              fallbackName={restaurant.restaurantName}
              style={[styles.photo, isClosed && styles.photoClosed]}
              borderRadius={0}
            />
          ) : (
            <View style={[styles.photoPlaceholder, isClosed && styles.photoClosed]}>
              <Text style={styles.placeholderLetter}>{initial}</Text>
            </View>
          )}

          {offerLabel ? (
            <View style={styles.offerBadge}>
              <Text style={styles.offerText} numberOfLines={1}>
                {offerLabel}
              </Text>
            </View>
          ) : restaurant.isNew ? (
            <View style={styles.newBadge}>
              <Text style={styles.newText}>{t('homeNewBadge')}</Text>
            </View>
          ) : null}

          {onToggleFavorite ? (
            <TouchableOpacity
              style={styles.heartBtn}
              onPress={() => onToggleFavorite(restaurant.restaurantId)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={restaurant.restaurantName}
            >
              <Icon
                name="heart"
                size={18}
                color={isFavorite ? colors.primary : colors.white}
              />
            </TouchableOpacity>
          ) : null}

          {isClosed ? (
            <View style={styles.closedOverlay}>
              <Text style={styles.closedText}>
                {opensAt
                  ? t('restPageOpensAt').replace('{time}', opensAt)
                  : t('restPageClosed')}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.headerRow}>
          <Text style={styles.name} numberOfLines={1}>
            {restaurant.restaurantName}
          </Text>
          {restaurant.rating != null ? (
            <View style={styles.ratingRow}>
              <Icon name="star" size={14} color={colors.warning} />
              <Text style={styles.ratingText}>{restaurant.rating.toFixed(1)}</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.metaRow}>
          {isOffline ? (
            <Text style={styles.metaText}>{t('homeTimesOffline')}</Text>
          ) : service === 'PICKUP' ? (
            <Text style={[styles.metaText, restaurant.isBusy && styles.busyText]}>
              {distLabel
                ? `${t('homeReadyIn').replace('{range}', etaRange)} · ${distLabel}`
                : t('homeReadyIn').replace('{range}', etaRange)}
            </Text>
          ) : (
            <>
              <Text style={[styles.metaText, restaurant.isBusy && styles.busyText]}>
                {etaRange}
              </Text>
              {restaurant.isBusy ? (
                <Text style={styles.busyTag}>{` · ${t('homeBusyLabel')}`}</Text>
              ) : null}
              {feeLabel ? (
                <Text
                  style={[
                    styles.metaText,
                    restaurant.deliveryFeeFromTzs === 0 && styles.freeText,
                  ]}
                >
                  {` · ${feeLabel}`}
                </Text>
              ) : null}
            </>
          )}
        </View>
      </Pressable>
    </Animated.View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    wrap: {
      flex: 1,
      marginBottom: Spacing.md,
    },
    photoBox: {
      width: '100%',
      aspectRatio: 16 / 9,
      borderRadius: Radii.lg,
      overflow: 'hidden',
      backgroundColor: colors.surfaceMuted,
      position: 'relative',
    },
    photo: {
      width: '100%',
      height: '100%',
    },
    photoClosed: {
      opacity: 0.6,
    },
    photoPlaceholder: {
      width: '100%',
      height: '100%',
      backgroundColor: isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint,
      alignItems: 'center',
      justifyContent: 'center',
    },
    placeholderLetter: {
      ...Typography.heading1,
      fontWeight: '800',
      color: colors.primary,
    },
    offerBadge: {
      position: 'absolute',
      top: 10,
      left: 10,
      backgroundColor: BrandTokens.orange600,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: Radii.full,
      maxWidth: '70%',
    },
    offerText: {
      ...Typography.caption,
      color: colors.white,
      fontWeight: '800',
    },
    newBadge: {
      position: 'absolute',
      top: 10,
      left: 10,
      backgroundColor: colors.textPrimary,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: Radii.full,
    },
    newText: {
      ...Typography.caption,
      color: colors.card,
      fontWeight: '800',
    },
    heartBtn: {
      position: 'absolute',
      top: 10,
      right: 10,
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: 'rgba(20, 17, 15, 0.45)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    closedOverlay: {
      position: 'absolute',
      bottom: 10,
      left: 10,
      backgroundColor: 'rgba(20, 17, 15, 0.8)',
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: Radii.full,
    },
    closedText: {
      ...Typography.caption,
      color: colors.white,
      fontWeight: '700',
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: Spacing.xs + 2,
      gap: Spacing.xs,
    },
    name: {
      ...Typography.title,
      fontWeight: '800',
      color: colors.textPrimary,
      flex: 1,
    },
    ratingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
    },
    ratingText: {
      ...Typography.label,
      color: colors.textPrimary,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      marginTop: 2,
    },
    metaText: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    busyText: {
      color: colors.warning,
      fontWeight: '700',
    },
    busyTag: {
      ...Typography.bodySmall,
      color: colors.warning,
      fontWeight: '700',
    },
    freeText: {
      color: colors.success,
      fontWeight: '700',
    },
  });
