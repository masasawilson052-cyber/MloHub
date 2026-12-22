import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Order } from '../../types/domain';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { formatDarTime } from '../../utils/openingStatus';
import { formatTzs } from '../../utils/format';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';
import { BottomSheet } from '../ui/BottomSheet';
import { TrackingStateResult, formatWindowDisplay } from './trackingState';

export interface TimelineContentProps {
  order: Order;
  state: TrackingStateResult;
}

interface TimelineStepRow {
  key: string;
  label: string;
  timeText: string;
  detailText?: string;
  done: boolean;
  active: boolean;
}

function addMinutesDar(iso: string | undefined, mins: number): string {
  if (!iso) return '—';
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return '—';
  return formatDarTime(new Date(ms + mins * 60000).toISOString()) || '—';
}

export const TimelineContent: React.FC<TimelineContentProps> = ({ order, state }) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const restaurant = order.restaurantShortName || order.restaurantName || 'Restaurant';
  const { windowText } = formatWindowDisplay(order, state.delayMinutes, state.late);
  const headerText = state.isPickup
    ? t('trackingTimelineHeaderPickup').replace('{window}', windowText)
    : t('trackingTimelineHeader').replace('{window}', windowText);

  const pillLabel = state.late ? t('trackingPillRunningLate') : t('trackingPillOnTime');
  const pillBg = state.late ? colors.warningSoft : colors.successSoft;
  const pillFg = state.late ? colors.warning : colors.success;

  const amountStr = formatTzs(order.totalTzs || 0);
  const payDetail =
    order.paymentStatus === 'SUCCESS'
      ? t('trackingStepPaidWith')
          .replace('{amount}', amountStr)
          .replace('{method}', order.paymentMethod || 'Mobile Money')
      : t('trackingStepPayCash').replace('{amount}', amountStr);

  const prepMins = order.branchBasePrepMinutes || order.estimatedPrepMinutes;
  const prepDetail = prepMins
    ? t('trackingStepPrepNote').replace('{minutes}', String(prepMins))
    : undefined;

  const estAccept = addMinutesDar(order.createdAt, 2);
  const estCook = addMinutesDar(order.acceptedAt || order.createdAt, 4);
  const estOnWay = formatDarTime(order.readyAt || order.estimatedReadyAt) || addMinutesDar(order.createdAt, 18);

  const steps: TimelineStepRow[] = [
    {
      key: 'placed',
      label: t('trackingStepOrderPlaced'),
      timeText: formatDarTime(order.createdAt) || '—',
      detailText: payDetail,
      done: true,
      active: order.status === 'PENDING',
    },
    {
      key: 'accepted',
      label: t('trackingStepAcceptedBy').replace('{restaurant}', restaurant),
      timeText: order.acceptedAt ? formatDarTime(order.acceptedAt) : t('trackingAboutTime').replace('{time}', estAccept),
      done: Boolean(order.acceptedAt),
      active: order.status === 'ACCEPTED',
    },
    {
      key: 'cooking',
      label: t('trackingStepCooking'),
      timeText: order.preparingAt ? formatDarTime(order.preparingAt) : t('trackingAboutTime').replace('{time}', estCook),
      detailText: prepDetail,
      done: Boolean(order.preparingAt || order.status === 'READY' || order.status === 'OUT_FOR_DELIVERY' || order.status === 'COMPLETED'),
      active: order.status === 'PREPARING',
    },
  ];

  if (state.isPickup) {
    steps.push({
      key: 'ready',
      label: t('trackingStepReadyDot'),
      timeText: order.readyAt ? formatDarTime(order.readyAt) : windowText,
      done: order.status === 'READY' || order.status === 'COMPLETED',
      active: order.status === 'READY',
    });
  } else {
    steps.push({
      key: 'ontheway',
      label: t('trackingStepOnTheWayDot'),
      timeText: order.outForDeliveryAt
        ? formatDarTime(order.outForDeliveryAt)
        : t('trackingAboutTime').replace('{time}', estOnWay),
      detailText: state.requiresHandoffCode ? t('trackingStepOnTheWayCode') : undefined,
      done: Boolean(order.outForDeliveryAt || order.status === 'COMPLETED'),
      active: order.status === 'OUT_FOR_DELIVERY',
    });
    steps.push({
      key: 'delivered',
      label: t('trackingStepDeliveredDot'),
      timeText: order.completedAt ? formatDarTime(order.completedAt) : windowText,
      done: order.status === 'COMPLETED',
      active: order.status === 'COMPLETED',
    });
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>{headerText}</Text>
        <View style={[styles.pill, { backgroundColor: pillBg }]}>
          <Text style={[styles.pillText, { color: pillFg }]}>{pillLabel}</Text>
        </View>
      </View>

      <View style={styles.list}>
        {steps.map((step, idx) => {
          const isMuted = !step.done && !step.active;
          const dotColor = step.done || step.active ? colors.primary : colors.borderStrong;
          return (
            <View key={step.key} style={styles.row}>
              <View style={styles.rail}>
                <View style={[styles.dot, { backgroundColor: dotColor }]} />
                {idx < steps.length - 1 ? (
                  <View
                    style={[
                      styles.line,
                      { backgroundColor: step.done ? colors.primary : colors.borderStrong },
                    ]}
                  />
                ) : null}
              </View>
              <View style={styles.rowBody}>
                <View style={styles.rowTop}>
                  <Text style={[styles.stepLabel, isMuted && styles.mutedText]}>{step.label}</Text>
                  <Text style={[styles.stepTime, isMuted && styles.mutedText]}>{step.timeText}</Text>
                </View>
                {step.detailText ? (
                  <Text style={[styles.stepDetail, isMuted && styles.mutedText]}>
                    {step.detailText}
                  </Text>
                ) : null}
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
};

export interface TimelineSheetProps {
  visible: boolean;
  onClose: () => void;
  order: Order;
  state: TrackingStateResult;
}

export const TimelineSheet: React.FC<TimelineSheetProps> = ({
  visible,
  onClose,
  order,
  state,
}) => {
  return (
    <BottomSheet visible={visible} onClose={onClose} snapPoints={[0.65, 0.85]}>
      <TimelineContent order={order} state={state} />
    </BottomSheet>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrap: {
      gap: Spacing.md,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Spacing.sm,
    },
    headerTitle: {
      ...Typography.heading,
      fontWeight: '800',
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    pill: {
      paddingHorizontal: Spacing.sm,
      paddingVertical: 4,
      borderRadius: Radii.pill,
    },
    pillText: {
      ...Typography.caption,
      fontWeight: '700',
    },
    list: {
      gap: 2,
    },
    row: {
      flexDirection: 'row',
      gap: Spacing.sm,
      minHeight: 48,
    },
    rail: {
      width: 16,
      alignItems: 'center',
      paddingTop: 4,
    },
    dot: {
      width: 10,
      height: 10,
      borderRadius: 5,
    },
    line: {
      width: 2,
      flex: 1,
      marginVertical: 3,
    },
    rowBody: {
      flex: 1,
      paddingBottom: Spacing.md,
      gap: 2,
    },
    rowTop: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      gap: Spacing.sm,
    },
    stepLabel: {
      ...Typography.body,
      fontWeight: '700',
      color: colors.textPrimary,
      flex: 1,
    },
    stepTime: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    stepDetail: {
      ...Typography.caption,
      color: colors.textSecondary,
    },
    mutedText: {
      color: colors.textMuted,
    },
  });
