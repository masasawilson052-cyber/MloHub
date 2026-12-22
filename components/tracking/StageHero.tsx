import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Order } from '../../types/domain';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { formatDarTime } from '../../utils/openingStatus';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';
import { OrderRemindAndCallBar } from '../orders/OrderRemindAndCallBar';
import { StageIllustration } from './StageIllustration';
import { StageProgress } from './StageProgress';
import { TrackingOrderCard } from './TrackingOrderCard';
import { TrackingStateResult, formatWindowDisplay } from './trackingState';

export interface StageHeroProps {
  order: Order;
  state: TrackingStateResult;
  onSeeAllSteps: () => void;
  onOpenDetails: () => void;
  onReminded: () => Promise<void> | void;
  hideIllustration?: boolean;
}

export const StageHero: React.FC<StageHeroProps> = ({
  order,
  state,
  onSeeAllSteps,
  onOpenDetails,
  onReminded,
  hideIllustration = false,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const restaurant = order.restaurantShortName || order.restaurantName || 'Restaurant';
  const headline = t(state.headlineKey).replace('{restaurant}', restaurant);
  const { windowText, latestTime } = formatWindowDisplay(order, state.delayMinutes, state.late);
  const latestKey = state.isPickup ? 'trackingReadyByLatest' : 'trackingArrivesByLatest';

  const nowTime =
    order.status === 'PREPARING'
      ? formatDarTime(order.preparingAt || order.acceptedAt || order.createdAt)
      : order.status === 'ACCEPTED'
      ? formatDarTime(order.acceptedAt || order.createdAt)
      : formatDarTime(order.createdAt);

  let aboutNow = '';
  let aboutNext = '';
  if (order.status === 'PENDING') {
    aboutNow = t('trackingNowWaiting').replace('{restaurant}', restaurant).replace('{time}', nowTime || '—');
    aboutNext = t('trackingNextWaitAccept');
  } else if (order.status === 'ACCEPTED') {
    aboutNow = t('trackingNowAccepted').replace('{restaurant}', restaurant).replace('{time}', nowTime || '—');
    aboutNext = state.isPickup ? t('trackingNextPickup') : state.requiresHandoffCode ? t('trackingNextRiderCode') : '';
  } else if (order.status === 'PREPARING') {
    aboutNow = t('trackingNowCooking').replace('{restaurant}', restaurant).replace('{time}', nowTime || '—');
    aboutNext = state.isPickup ? t('trackingNextPickup') : state.requiresHandoffCode ? t('trackingNextRiderCode') : '';
  } else {
    aboutNow = t('trackingNowPacked');
    aboutNext = state.requiresHandoffCode ? t('trackingNextRiderCode') : '';
  }

  const illStage =
    order.status === 'ACCEPTED' || order.status === 'PREPARING' || order.status === 'READY'
      ? order.status
      : 'PENDING';

  return (
    <View style={styles.wrap}>
      {!hideIllustration ? <StageIllustration stage={illStage} /> : null}

      <Text style={styles.headline}>{headline}</Text>

      <View style={styles.windowBlock}>
        <Text style={styles.windowBig}>{windowText}</Text>
        <Text style={styles.windowSub}>{t(latestKey).replace('{time}', latestTime)}</Text>
      </View>

      <StageProgress stageIndex={state.stageIndex} isPickup={state.isPickup} />

      <View style={styles.sentenceCard}>
        <Text style={styles.sentenceText}>{aboutNow}</Text>
        {aboutNext ? <Text style={styles.nextText}>{aboutNext}</Text> : null}
      </View>

      {!state.late ? <OrderRemindAndCallBar order={order} onReminded={onReminded} /> : null}

      <TrackingOrderCard order={order} onPressDetails={onOpenDetails} />

      <TouchableOpacity
        style={styles.stepsLink}
        onPress={onSeeAllSteps}
        accessibilityRole="button"
      >
        <Text style={styles.stepsLinkText}>{t('trackingSeeAllSteps')}</Text>
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrap: {
      gap: Spacing.md,
    },
    headline: {
      ...Typography.title,
      fontWeight: '800',
      color: colors.textPrimary,
      textAlign: 'center',
    },
    windowBlock: {
      alignItems: 'center',
      gap: 2,
    },
    windowBig: {
      ...Typography.displayLarge,
      fontWeight: '800',
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    windowSub: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    sentenceCard: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      gap: 4,
    },
    sentenceText: {
      ...Typography.body,
      color: colors.textPrimary,
      fontWeight: '600',
    },
    nextText: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    stepsLink: {
      alignSelf: 'center',
      paddingVertical: Spacing.xs,
      paddingHorizontal: Spacing.md,
    },
    stepsLinkText: {
      ...Typography.body,
      fontWeight: '700',
      color: colors.primary,
      textDecorationLine: 'underline',
    },
  });
