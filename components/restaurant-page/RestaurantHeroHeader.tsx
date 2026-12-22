import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { DESKTOP_MIN_WIDTH } from '../../constants/layout';
import { Icon } from '../ui';
import { BrandTokens, DarkTokens } from '../../theme/tokens';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { RestaurantPageData } from '../../types/restaurantPage';
import { formatDistanceLabel } from '../../repositories/discoveryFeed.repository';
import { buildRestaurantStatusLine } from './restaurantPageHelpers';

export interface RestaurantHeroHeaderProps {
  page: RestaurantPageData;
  isFavorite: boolean;
  onBack: () => void;
  onShare: () => void;
  onToggleFavorite: () => void;
  onOpenReserve: () => void;
}

export const RestaurantHeroHeader: React.FC<RestaurantHeroHeaderProps> = ({
  page,
  isFavorite,
  onBack,
  onShare,
  onToggleFavorite,
  onOpenReserve,
}) => {
  const { colors, isDark } = useTheme();
  const { t } = useLanguage();
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_MIN_WIDTH;
  const styles = useMemo(() => createStyles(colors, isDark, isDesktop), [colors, isDark, isDesktop]);

  const rest = page.restaurant!;
  const branch = page.branch!;
  const statusLine = buildRestaurantStatusLine(page.hours, branch.operationalMode, t);
  const distLabel = formatDistanceLabel(page.serviceFacts.distanceM);
  const areaLabel = branch.areaLabel || rest.areaLabel;
  const subParts = [rest.cuisine, areaLabel, distLabel ? `${distLabel} ${t('restPageAwayLabel')}` : null].filter(Boolean);
  const dotColor =
    statusLine.tone === 'success'
      ? colors.success
      : statusLine.tone === 'warning'
        ? colors.warning
        : colors.error;

  return (
    <View style={styles.wrap}>
      <View style={styles.photoBox}>
        {rest.coverImageUrl || rest.coverCardUrl ? (
          <Image
            source={{ uri: rest.coverImageUrl || rest.coverCardUrl || '' }}
            style={styles.coverImg}
            contentFit="cover"
            cachePolicy="memory-disk"
          />
        ) : (
          <View style={styles.coverFallback}>
            <Text style={styles.coverLetter}>{(rest.name || 'M').slice(0, 1).toUpperCase()}</Text>
          </View>
        )}

        <LinearGradient
          colors={['rgba(20, 17, 15, 0.52)', 'transparent']}
          style={styles.topGradient}
          pointerEvents="none"
        />

        {!isDesktop ? (
          <View style={styles.floatingActions} pointerEvents="box-none">
            <TouchableOpacity style={styles.circleBtn} onPress={onBack} accessibilityRole="button" accessibilityLabel={t('restPageBack')}>
              <Icon name="back" size={20} color={colors.textPrimary} />
            </TouchableOpacity>
            <View style={styles.rightBtns}>
              <TouchableOpacity style={styles.circleBtn} onPress={onShare} accessibilityRole="button" accessibilityLabel="Share">
                <Icon name="share" size={18} color={colors.textPrimary} />
              </TouchableOpacity>
              <TouchableOpacity style={styles.circleBtn} onPress={onToggleFavorite} accessibilityRole="button" accessibilityLabel={rest.name}>
                <Icon name={isFavorite ? 'heartFilled' : 'heart'} size={18} color={isFavorite ? colors.primary : colors.textPrimary} />
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </View>

      <View style={styles.nameSection}>
        <View style={isDesktop ? styles.desktopTitleRow : undefined}>
          <View style={styles.logoWrap}>
            {rest.logoUrl ? (
              <Image source={{ uri: rest.logoUrl }} style={styles.logoImg} contentFit="cover" cachePolicy="memory-disk" />
            ) : (
              <Text style={styles.logoLetter}>{(rest.name || 'M').slice(0, 1).toUpperCase()}</Text>
            )}
          </View>

          <View style={isDesktop ? styles.desktopNameCol : styles.mobileNameCol}>
            <Text style={styles.name}>{rest.name}</Text>
            {subParts.length > 0 ? <Text style={styles.subtitle}>{subParts.join(' · ')}</Text> : null}

            <View style={styles.statusRow}>
              <View style={styles.statusLeft}>
                <View style={[styles.dot, { backgroundColor: dotColor }]} />
                <Text style={styles.statusText}>{statusLine.text}</Text>
              </View>
              {page.reservationsEnabled ? (
                <TouchableOpacity style={styles.reserveChip} onPress={onOpenReserve} accessibilityRole="button">
                  <Icon name="calendar" size={14} color={colors.textPrimary} />
                  <Text style={styles.reserveText}>{t('restPageReserveTable')}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        </View>
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean, isDesktop: boolean) =>
  StyleSheet.create({
    wrap: { backgroundColor: colors.appBackground },
    photoBox: {
      width: '100%',
      height: isDesktop ? 240 : 250,
      maxHeight: 280,
      position: 'relative',
      backgroundColor: colors.surfaceMuted,
      borderRadius: isDesktop ? Radii.lg : 0,
      overflow: 'hidden',
    },
    coverImg: { width: '100%', height: '100%' },
    coverFallback: {
      width: '100%',
      height: '100%',
      backgroundColor: isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint,
      alignItems: 'center',
      justifyContent: 'center',
    },
    coverLetter: { ...Typography.display, color: colors.primary },
    topGradient: { position: 'absolute', top: 0, left: 0, right: 0, height: 96 },
    floatingActions: {
      position: 'absolute',
      top: Spacing.md,
      left: Spacing.md,
      right: Spacing.md,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    rightBtns: { flexDirection: 'row', gap: Spacing.xs },
    circleBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: isDark ? 'rgba(30, 26, 23, 0.92)' : 'rgba(255, 255, 255, 0.92)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    nameSection: { paddingHorizontal: isDesktop ? 0 : Spacing.md, paddingBottom: Spacing.sm },
    desktopTitleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, marginTop: Spacing.md },
    mobileNameCol: { marginTop: Spacing.xs },
    desktopNameCol: { flex: 1 },
    logoWrap: {
      width: 56,
      height: 56,
      borderRadius: 14,
      borderWidth: 3,
      borderColor: colors.card,
      backgroundColor: isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint,
      marginTop: isDesktop ? 0 : -28,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
    },
    logoImg: { width: '100%', height: '100%' },
    logoLetter: { ...Typography.heading2, color: colors.primary },
    name: { ...Typography.heading1, color: colors.textPrimary, fontWeight: '800' },
    subtitle: { ...Typography.bodySmall, color: colors.textSecondary, marginTop: 2 },
    statusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: Spacing.xs,
      marginTop: Spacing.xs + 2,
    },
    statusLeft: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    dot: { width: 8, height: 8, borderRadius: 4 },
    statusText: { ...Typography.bodySmall, color: colors.textPrimary, fontWeight: '700' },
    reserveChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: Radii.full,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
    },
    reserveText: { ...Typography.caption, color: colors.textPrimary, fontWeight: '700' },
  });
