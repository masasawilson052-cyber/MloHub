import React, { useMemo, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
  Animated,
} from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Icon } from '../ui';
import { BrandTokens, DarkTokens } from '../../theme/tokens';
import { ThemeColors } from '../../theme/palettes';
import { Radii } from '../../theme/radius';
import { Shadows } from '../../theme/shadows';
import { Typography } from '../../theme/typography';
import { formatTzs } from '../../utils/formatters';
import { FlattenedOrderAgainDish } from './orderAgainHelpers';

export interface OrderAgainDishCardProps {
  dish: FlattenedOrderAgainDish;
  qty?: number;
  onPressCard: (_dish: FlattenedOrderAgainDish) => void;
  onPressAdd: (_dish: FlattenedOrderAgainDish, _sourceRef: React.RefObject<View | null>) => void;
  onDelta?: (_dishId: string, _delta: number) => void;
  fullWidth?: boolean;
}

export const OrderAgainDishCard: React.FC<OrderAgainDishCardProps> = ({
  dish,
  qty = 0,
  onPressCard,
  onPressAdd,
  onDelta,
  fullWidth = false,
}) => {
  const { colors, isDark } = useTheme();
  const { t } = useLanguage();
  const reducedMotion = useReducedMotion();
  const cardRef = useRef<View | null>(null);
  const plusScale = useRef(new Animated.Value(1)).current;
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const initial = (dish.itemName || 'M').trim().slice(0, 1).toUpperCase();

  const handleAddPress = () => {
    if (!dish.isAvailable) return;
    if (Platform.OS !== 'web') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    if (!reducedMotion) {
      Animated.sequence([
        Animated.timing(plusScale, { toValue: 1.15, duration: 90, useNativeDriver: true }),
        Animated.timing(plusScale, { toValue: 1, duration: 110, useNativeDriver: true }),
      ]).start();
    }
    onPressAdd(dish, cardRef);
  };

  return (
    <View ref={cardRef} style={[styles.card, fullWidth ? styles.cardFlex : styles.cardFixed]}>
      <View style={styles.photoBox}>
        <TouchableOpacity
          activeOpacity={0.9}
          onPress={() => onPressCard(dish)}
          accessibilityRole="button"
          accessibilityLabel={`${dish.itemName}, ${dish.restaurantName}, ${formatTzs(dish.priceTzs)}`}
          style={styles.photo}
        >
          {dish.photoCardUrl ? (
            <Image
              source={{ uri: dish.photoCardUrl }}
              style={[styles.photo, !dish.isAvailable && styles.photoDimmed]}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={150}
            />
          ) : (
            <View style={[styles.photoPlaceholder, !dish.isAvailable && styles.photoDimmed]}>
              <Text style={styles.placeholderLetter}>{initial}</Text>
            </View>
          )}
        </TouchableOpacity>

        {dish.isAvailable ? (
          qty > 0 && onDelta ? (
            <View style={[styles.plusWrap, styles.stepper]}>
              <TouchableOpacity
                style={styles.stepBtn}
                onPress={(e) => { e?.stopPropagation?.(); onDelta(dish.menuItemId, -1); }}
                accessibilityRole="button"
                accessibilityLabel={`Decrease ${dish.itemName}`}
              >
                <Icon name="remove" size={14} color={colors.textPrimary} />
              </TouchableOpacity>
              <Text style={styles.stepQty}>{qty}</Text>
              <TouchableOpacity
                style={styles.stepBtn}
                onPress={(e) => { e?.stopPropagation?.(); onDelta(dish.menuItemId, 1); }}
                accessibilityRole="button"
                accessibilityLabel={`Increase ${dish.itemName}`}
              >
                <Icon name="add" size={14} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>
          ) : (
            <Animated.View style={[styles.plusWrap, { transform: [{ scale: plusScale }] }]}>
              <TouchableOpacity
                style={styles.plusBtn}
                onPress={(e) => { e?.stopPropagation?.(); handleAddPress(); }}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={`${t('restPageAddButton')} ${dish.itemName}`}
              >
                <Icon name="add" size={18} color={colors.textPrimary} />
              </TouchableOpacity>
            </Animated.View>
          )
        ) : (
          <View style={styles.notTodayBadge}>
            <Text style={styles.notTodayText}>{t('homeNotToday')}</Text>
          </View>
        )}
      </View>

      <TouchableOpacity
        activeOpacity={0.9}
        onPress={() => onPressCard(dish)}
        accessibilityRole="button"
        accessibilityLabel={`${dish.itemName}, ${dish.restaurantName}, ${formatTzs(dish.priceTzs)}`}
      >
        <Text style={styles.dishName} numberOfLines={1}>
          {dish.itemName}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {`${dish.restaurantName} · ${formatTzs(dish.priceTzs)}`}
        </Text>
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    card: {
      gap: 4,
    },
    cardFixed: {
      width: 148,
    },
    cardFlex: {
      flex: 1,
      minWidth: 0,
    },
    photoBox: {
      width: '100%',
      aspectRatio: 1,
      borderRadius: Radii.lg,
      overflow: 'hidden',
      position: 'relative',
      backgroundColor: colors.surfaceMuted,
    },
    photo: {
      width: '100%',
      height: '100%',
    },
    photoDimmed: {
      opacity: 0.45,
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
    plusWrap: {
      position: 'absolute',
      right: 8,
      bottom: 8,
    },
    plusBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: colors.card,
      alignItems: 'center',
      justifyContent: 'center',
      ...Shadows.floating,
    },
    stepper: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.card,
      borderRadius: Radii.full,
      paddingHorizontal: 4,
      paddingVertical: 2,
      gap: 4,
      ...Shadows.floating,
    },
    stepBtn: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
    stepQty: { ...Typography.bodySmall, fontWeight: '800', color: colors.textPrimary, minWidth: 16, textAlign: 'center' },
    notTodayBadge: {
      position: 'absolute',
      left: 8,
      right: 8,
      bottom: 8,
      paddingVertical: 4,
      paddingHorizontal: 8,
      borderRadius: Radii.full,
      backgroundColor: 'rgba(20, 17, 15, 0.78)',
      alignItems: 'center',
    },
    notTodayText: {
      ...Typography.caption,
      color: colors.white,
      fontWeight: '700',
    },
    dishName: {
      ...Typography.body,
      fontWeight: '800',
      color: colors.textPrimary,
      marginTop: 6,
    },
    meta: {
      ...Typography.bodySmall,
      color: colors.textMuted,
      fontWeight: '500',
    },
  });
