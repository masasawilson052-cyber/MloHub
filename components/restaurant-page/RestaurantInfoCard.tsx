import React, { useMemo } from 'react';
import { View, Text, StyleSheet, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RestaurantPageData } from '../../types/restaurantPage';
import { formatDistanceLabel, formatOpensAtEat } from '../../repositories/discoveryFeed.repository';
import { directionsUrl } from '../../utils/directions';
import { formatTzs } from '../../utils/formatters';
import { isOpen24Hours } from '../../utils/openingStatus';
import { Card, Badge, Button } from '../ui';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { formatNumber } from '../../utils/format';

export interface RestaurantInfoCardProps {
  page: RestaurantPageData;
}

export const RestaurantInfoCard: React.FC<RestaurantInfoCardProps> = ({ page }) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const { hours, serviceFacts, branch, restaurant } = page;
  const opensAt = !hours.openNow ? formatOpensAtEat(hours.nextOpenAt) : null;
  const distanceLabel = formatDistanceLabel(serviceFacts.distanceM);
  const etaText = t('discoveryEtaWindow', { min: serviceFacts.etaMin, max: serviceFacts.etaMax });

  const statusBadge = hours.openNow
    ? hours.isBusy
      ? { label: t('restPageBusy'), variant: 'warning' as const }
      : { label: t('restPageOpenNow'), variant: 'success' as const }
    : hours.isPaused
      ? { label: t('restPagePaused'), variant: 'warning' as const }
      : {
          label: opensAt ? t('restPageOpensAt', { time: opensAt }) : t('restPageClosed'),
          variant: 'neutral' as const,
        };

  const todayHoursText = hours.today
    ? hours.today.isClosed
      ? t('restPageHoursClosedToday')
      : hours.today.opensAt && hours.today.closesAt
        ? isOpen24Hours(hours.today.opensAt, hours.today.closesAt)
          ? t('restPageOpen24Hours')
          : t('restPageHoursToday', { opens: hours.today.opensAt, closes: hours.today.closesAt })
        : null
    : null;

  const isDeliverable = serviceFacts.service === 'DELIVERY' && serviceFacts.canDeliver;
  const deliveryFeeText =
    serviceFacts.deliveryFeeFromTzs != null
      ? serviceFacts.deliveryFeeFromTzs === 0
        ? t('discoveryFreeDelivery')
        : t('discoveryDeliveryFrom', { amount: formatNumber(serviceFacts.deliveryFeeFromTzs) })
      : null;

  const minOrderText =
    serviceFacts.minOrderTzs > 0
      ? t('restPageMinOrder', { amount: formatTzs(serviceFacts.minOrderTzs) })
      : null;

  const takeawayLine = distanceLabel
    ? t('restPageTakeawayOnlyDist', { distance: distanceLabel })
    : t('restPageTakeawayOnly');

  const handleOpenDirections = () => {
    const target = {
      name: restaurant?.name || '',
      address: branch?.address || restaurant?.address || undefined,
      neighborhood: branch?.areaLabel || restaurant?.areaLabel || undefined,
      lat: branch?.latitude ?? restaurant?.latitude ?? undefined,
      lng: branch?.longitude ?? restaurant?.longitude ?? undefined,
    };
    void Linking.openURL(directionsUrl(target)).catch(() => undefined);
  };

  return (
    <Card variant="outlined" padding="md" style={styles.card}>
      <View style={styles.topRow}>
        <Badge label={statusBadge.label} variant={statusBadge.variant} size="sm" />
        {todayHoursText ? <Text style={styles.hoursText}>{todayHoursText}</Text> : null}
      </View>

      {isDeliverable ? (
        <View style={styles.factsRow}>
          {deliveryFeeText ? (
            <View style={styles.factItem}>
              <Ionicons name="bicycle-outline" size={15} color={colors.primary} />
              <Text style={styles.factBold}>{deliveryFeeText}</Text>
            </View>
          ) : null}

          <View style={styles.factItem}>
            <Ionicons name="time-outline" size={15} color={colors.textSecondary} />
            <Text style={styles.factText}>{etaText}</Text>
          </View>

          {minOrderText ? (
            <View style={styles.factItem}>
              <Ionicons name="receipt-outline" size={14} color={colors.textSecondary} />
              <Text style={styles.factText}>{minOrderText}</Text>
            </View>
          ) : null}

          {distanceLabel ? (
            <View style={styles.factItem}>
              <Ionicons name="location-outline" size={14} color={colors.textSecondary} />
              <Text style={styles.factText}>{distanceLabel}</Text>
            </View>
          ) : null}
        </View>
      ) : (
        <View style={styles.takeawayRow}>
          <View style={styles.takeawayInfo}>
            <View style={styles.factItem}>
              <Ionicons name="bag-handle-outline" size={15} color={colors.warning} />
              <Text style={styles.takeawayTitle}>{takeawayLine}</Text>
            </View>
            <View style={styles.factItem}>
              <Ionicons name="time-outline" size={14} color={colors.textSecondary} />
              <Text style={styles.factText}>{etaText}</Text>
            </View>
          </View>
          <Button
            title={t('restPageDirections')}
            variant="secondary"
            size="sm"
            onPress={handleOpenDirections}
          />
        </View>
      )}
    </Card>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      marginHorizontal: Spacing.md,
      marginTop: Spacing.sm,
      marginBottom: Spacing.xs,
      gap: Spacing.sm,
    },
    topRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: Spacing.xs,
    },
    hoursText: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    factsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: Spacing.md,
    },
    factItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xxs + 1,
    },
    factBold: {
      ...Typography.labelLarge,
      color: colors.textPrimary,
    },
    factText: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    takeawayRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Spacing.sm,
    },
    takeawayInfo: {
      flex: 1,
      gap: Spacing.xxs,
    },
    takeawayTitle: {
      ...Typography.labelLarge,
      color: colors.warning,
    },
  });
