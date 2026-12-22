import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { pickLocalized } from '../../i18n/translate';
import { Button, Icon } from '../ui';
import { OpenAlertButton } from '../restaurant-page/OpenAlertButton';
import { BrandTokens, DarkTokens } from '../../theme/tokens';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { DiscoveryServiceMode, ActiveBranchOffer } from '../../types/discoveryFeed';
import { RestaurantPageData } from '../../types/restaurantPage';
import { formatDistanceLabel, formatOpensAtEat } from '../../repositories/discoveryFeed.repository';
import { formatTzs } from '../../utils/formatters';

export interface RestaurantFactsAndNoticesProps {
  page: RestaurantPageData;
  service: DiscoveryServiceMode;
  offers: ActiveBranchOffer[];
  customerAreaName?: string | null;
  onChangeService: (_next: DiscoveryServiceMode) => void;
  onPressReviews: () => void;
  onChangeAddress: () => void;
}

export const RestaurantFactsAndNotices: React.FC<RestaurantFactsAndNoticesProps> = ({
  page,
  service,
  offers,
  customerAreaName,
  onChangeService,
  onPressReviews,
  onChangeAddress,
}) => {
  const { colors, isDark } = useTheme();
  const { t, language } = useLanguage();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const branch = page.branch!;
  const sf = page.serviceFacts;
  const bothModes = branch.deliveryEnabled && branch.pickupEnabled;
  const isPickup = service === 'PICKUP';
  const etaMin = isPickup ? sf.pickupEtaMin : sf.etaMin;
  const etaMax = isPickup ? sf.pickupEtaMax : sf.etaMax;
  const distStr = formatDistanceLabel(sf.distanceM);
  const opensAt = formatOpensAtEat(page.hours.nextOpenAt);
  const isTooFar = service === 'DELIVERY' && !sf.canDeliver;

  return (
    <View style={styles.wrap}>
      {bothModes ? (
        <View style={styles.segmented}>
          <TouchableOpacity
            style={[styles.segBtn, service === 'DELIVERY' && styles.segBtnActive]}
            onPress={() => onChangeService('DELIVERY')}
          >
            <Text style={[styles.segText, service === 'DELIVERY' && styles.segTextActive]}>
              {t('discoveryServiceDelivery')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.segBtn, service === 'PICKUP' && styles.segBtnActive]}
            onPress={() => onChangeService('PICKUP')}
          >
            <Text style={[styles.segText, service === 'PICKUP' && styles.segTextActive]}>
              {t('discoveryServicePickup')}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <View style={styles.factsCard}>
        <TouchableOpacity style={styles.factCell} onPress={onPressReviews} accessibilityRole="button">
          <View style={styles.ratingTop}>
            <Icon name="star" size={14} color={colors.warning} />
            <Text style={styles.factValue}>{page.reviews.average != null ? page.reviews.average.toFixed(1) : '—'}</Text>
          </View>
          <Text style={styles.factLabel}>{t('restPageRatingsCount').replace('{count}', String(page.reviews.count))}</Text>
        </TouchableOpacity>

        <View style={styles.divider} />

        <View style={styles.factCell}>
          <Text style={[styles.factValue, sf.busyExtraMinutes > 0 && styles.warnValue]}>{`${etaMin}–${etaMax}`}</Text>
          <Text style={styles.factLabel}>{isPickup ? t('restPageReadyInLabel') : t('restPageMinutesLabel')}</Text>
        </View>

        <View style={styles.divider} />

        <View style={styles.factCell}>
          {isPickup ? (
            <>
              <Text style={styles.factValue}>{distStr || '—'}</Text>
              <Text style={styles.factLabel}>{t('restPageAwayLabel')}</Text>
            </>
          ) : (
            <>
              <Text style={[styles.factValue, sf.deliveryFeeFromTzs === 0 && styles.freeValue]}>
                {sf.deliveryFeeFromTzs === 0 ? t('restPageFreeLabel') : sf.deliveryFeeFromTzs != null ? formatTzs(sf.deliveryFeeFromTzs) : '—'}
              </Text>
              <Text style={styles.factLabel}>{t('restPageDeliveryLabel')}</Text>
            </>
          )}
        </View>
      </View>

      {sf.busyExtraMinutes > 0 ? (
        <View style={styles.busyCard}>
          <Text style={styles.busyTitle}>{t('restPageBusyNoticeTitle')}</Text>
          <Text style={styles.busyBody}>{t('restPageBusyNoticeBody').replace('{n}', String(sf.busyExtraMinutes))}</Text>
        </View>
      ) : null}

      {offers.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.offersRow}>
          {offers.map((offer) => (
            <View key={offer.promotionId} style={styles.offerPill}>
              <Icon name="sparkles" size={14} color={BrandTokens.orange700} />
              <Text style={styles.offerText}>{pickLocalized(language, offer.labelEn, offer.labelSw)}</Text>
            </View>
          ))}
        </ScrollView>
      ) : null}

      {page.hours.isPaused || !page.hours.openNow ? (
        <View style={styles.closedBanner}>
          <Text style={styles.closedTitle}>
            {page.hours.isPaused
              ? t('restPageStatusPaused')
              : t('restPageClosedBannerTitle').replace('{time}', opensAt || '')}
          </Text>
          <Text style={styles.closedSub}>{t('restPageClosedBannerSub')}</Text>
          <View style={{ marginTop: Spacing.sm }}>
            <OpenAlertButton
              branchId={branch.id}
              restaurantName={page.restaurant?.name || ''}
              isOpenNow={page.hours.openNow && !page.hours.isPaused}
              nextOpenAt={page.hours.nextOpenAt}
            />
          </View>
        </View>
      ) : null}

      {isTooFar ? (
        <View style={styles.tooFarCard}>
          <Text style={styles.tooFarTitle}>{t('restPageTooFarTitle').replace('{area}', customerAreaName || '')}</Text>
          <Text style={styles.tooFarBody}>
            {t('restPageTooFarBody')
              .replace('{radius}', sf.deliveryRadiusM != null ? (sf.deliveryRadiusM / 1000).toFixed(0) : '5')
              .replace('{branchArea}', branch.areaLabel || '')
              .replace('{distance}', sf.distanceM != null ? (sf.distanceM / 1000).toFixed(1) : '—')}
          </Text>
          <View style={styles.tooFarActions}>
            {branch.pickupEnabled ? (
              <Button
                title={t('restPagePickupInsteadDist').replace('{distance}', distStr || '')}
                variant="primary"
                size="sm"
                onPress={() => onChangeService('PICKUP')}
              />
            ) : null}
            <Button title={t('homeChangeAddress')} variant="outline" size="sm" onPress={onChangeAddress} />
          </View>
        </View>
      ) : null}
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    wrap: { paddingHorizontal: Spacing.md, gap: Spacing.sm },
    segmented: {
      flexDirection: 'row',
      alignSelf: 'flex-start',
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.full,
      padding: 3,
      borderWidth: 1,
      borderColor: colors.border,
    },
    segBtn: { paddingHorizontal: Spacing.md, paddingVertical: 6, borderRadius: Radii.full },
    segBtnActive: { backgroundColor: colors.textPrimary },
    segText: { ...Typography.label, color: colors.textSecondary, fontWeight: '700' },
    segTextActive: { color: colors.card },
    factsCard: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: Spacing.sm + 2,
    },
    factCell: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
    ratingTop: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    factValue: { ...Typography.title, color: colors.textPrimary, fontWeight: '800', fontVariant: ['tabular-nums'] },
    warnValue: { color: colors.warning },
    freeValue: { color: colors.success },
    factLabel: { ...Typography.caption, color: colors.textMuted, marginTop: 2 },
    divider: { width: StyleSheet.hairlineWidth, height: 28, backgroundColor: colors.border },
    busyCard: {
      backgroundColor: colors.warningSoft,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.warning,
      padding: Spacing.sm + 2,
    },
    busyTitle: { ...Typography.bodySemiBold, color: colors.textPrimary },
    busyBody: { ...Typography.bodySmall, color: colors.textSecondary, marginTop: 2 },
    offersRow: { gap: Spacing.xs },
    offerPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: Radii.md,
    },
    offerText: { ...Typography.bodySmall, color: BrandTokens.orange700, fontWeight: '700' },
    closedBanner: {
      backgroundColor: colors.dangerSoft,
      borderRadius: Radii.md,
      padding: Spacing.sm + 2,
    },
    closedTitle: { ...Typography.bodySemiBold, color: colors.error },
    closedSub: { ...Typography.bodySmall, color: colors.textSecondary, marginTop: 2 },
    tooFarCard: {
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.md,
      gap: Spacing.xs,
    },
    tooFarTitle: { ...Typography.title, color: colors.textPrimary, fontWeight: '800' },
    tooFarBody: { ...Typography.bodySmall, color: colors.textSecondary },
    tooFarActions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs, marginTop: Spacing.xs },
  });
