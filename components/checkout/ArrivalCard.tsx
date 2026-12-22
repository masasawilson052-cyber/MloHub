import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { formatArrivalWindow, formatEtaRange } from '../../utils/arrivalWindow';
import { directionsUrl } from '../../utils/directions';
import { ServerOrderPricingPreview } from '../../utils/cartOfferProgress';
import { Icon } from '../ui';

export interface ArrivalCardProps {
  preview: ServerOrderPricingPreview | null;
  isLoading: boolean;
  isPickup: boolean;
  restaurantName: string;
  branchAddress?: string | null;
  branchLat?: number | null;
  branchLng?: number | null;
  isDesktop?: boolean;
}

export const ArrivalCard: React.FC<ArrivalCardProps> = ({
  preview,
  isLoading,
  isPickup,
  restaurantName,
  branchAddress,
  branchLat,
  branchLng,
  isDesktop = false,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const reducedMotion = useReducedMotion();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const prevArriveRef = useRef<number | null>(null);

  const lang = language === 'sw' ? 'sw' : 'en';

  useEffect(() => {
    if (!preview?.arriveFrom) return;
    const nextMs = Date.parse(preview.arriveFrom);
    if (!Number.isFinite(nextMs)) return;
    if (prevArriveRef.current !== null && Math.abs(nextMs - prevArriveRef.current) >= 5 * 60 * 1000 && !reducedMotion) {
      Animated.sequence([
        Animated.timing(scaleAnim, { toValue: 1.02, duration: 140, useNativeDriver: true }),
        Animated.timing(scaleAnim, { toValue: 1, duration: 160, useNativeDriver: true }),
      ]).start();
    }
    prevArriveRef.current = nextMs;
  }, [preview?.arriveFrom, reducedMotion, scaleAnim]);

  const windowStr = (preview ? formatArrivalWindow(preview.arriveFrom, preview.arriveTo, lang) : '') || '';
  const etaStr = preview ? formatEtaRange(preview.etaMin, preview.etaMax, lang) : '';
  const latestTime = windowStr.includes('–') ? windowStr.split('–')[1].trim() : windowStr;

  const dirHref =
    branchLat != null && branchLng != null
      ? directionsUrl({ lat: branchLat, lng: branchLng, name: restaurantName, address: branchAddress ?? undefined })
      : null;

  return (
    <Animated.View style={[styles.card, { transform: [{ scale: scaleAnim }] }]}>
      <Text style={styles.eyebrow}>
        {isPickup ? t('checkoutReadyForPickup') : t('checkoutArrivesLabel')}
      </Text>

      {isLoading && !preview ? (
        <View style={styles.skeletonGroup}>
          <View style={styles.skeletonBig} />
          <View style={styles.skeletonSmall} />
        </View>
      ) : (
        <>
          <Text style={styles.windowText}>
            {isDesktop && windowStr && latestTime
              ? t('checkoutByLatest').replace('{window}', windowStr).replace('{time}', latestTime)
              : windowStr || etaStr}
          </Text>

          {isPickup ? (
            <View style={styles.pickupRow}>
              <Text style={styles.subText} numberOfLines={1}>
                {branchAddress || restaurantName}
              </Text>
              {dirHref ? (
                <TouchableOpacity onPress={() => void Linking.openURL(dirHref)} accessibilityRole="link">
                  <View style={styles.dirLink}>
                    <Icon name="pin" size={14} color={colors.primary} />
                    <Text style={styles.dirText}>{t('checkoutDirections')}</Text>
                  </View>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : (
            <Text style={styles.subText}>
              {t('checkoutFromRestaurant').replace('{eta}', etaStr).replace('{name}', restaurantName)}
            </Text>
          )}
        </>
      )}
    </Animated.View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.card,
      borderRadius: Radii.xl,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.lg,
      marginBottom: Spacing.md,
    },
    eyebrow: { ...Typography.caption, color: colors.textMuted, textTransform: 'uppercase', fontWeight: '700' },
    windowText: {
      ...Typography.display,
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
      marginTop: 4,
    },
    subText: { ...Typography.body, color: colors.textSecondary, marginTop: 4, flexShrink: 1 },
    pickupRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm, marginTop: 4 },
    dirLink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    dirText: { ...Typography.labelLarge, color: colors.primary },
    skeletonGroup: { marginTop: Spacing.xs, gap: Spacing.xs },
    skeletonBig: { height: 34, width: 190, borderRadius: Radii.md, backgroundColor: colors.surfaceMuted },
    skeletonSmall: { height: 18, width: 220, borderRadius: Radii.sm, backgroundColor: colors.surfaceMuted },
  });
