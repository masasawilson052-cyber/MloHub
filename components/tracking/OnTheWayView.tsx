import React from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CheckCircle2, Phone } from 'lucide-react-native';
import { Order } from '../../types/domain';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { formatDarTime } from '../../utils/openingStatus';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';
import { TrackingMap } from './TrackingMap';
import { HandoverCodeCard } from './HandoverCodeCard';
import { PickupReadyView } from './PickupReadyView';
import { TrackingOrderCard } from './TrackingOrderCard';
import { TrackingStateResult, formatCountdownMinutes } from './trackingState';

export interface OnTheWayViewProps {
  order: Order;
  state: TrackingStateResult;
  nowMs: number;
  isDesktop?: boolean;
  onSeeAllSteps: () => void;
  onOpenDetails: () => void;
}

export const OnTheWayView: React.FC<OnTheWayViewProps> = ({
  order,
  state,
  nowMs,
  isDesktop = false,
  onSeeAllSteps,
  onOpenDetails,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  if (state.view === 'PICKUP_READY') {
    return (
      <PickupReadyView
        order={order}
        handoffCode={state.handoffCode}
        onOpenDetails={onOpenDetails}
      />
    );
  }

  const targetIso = order.etaWindowTo || order.promisedAt || order.estimatedReadyAt;
  const arrivesTime = formatDarTime(targetIso) || '—';
  const { minutesLeft, isAnyMinuteNow } = formatCountdownMinutes(targetIso, nowMs);
  const etaSub = isAnyMinuteNow
    ? t('trackingAnyMinuteNow')
    : t('trackingAboutMinutes').replace('{minutes}', String(minutesLeft));

  const callPhone = state.driverPhoneMasked || order.restaurantContactPhone;
  const driverName = state.driverFirstName;
  const restaurant = order.restaurantShortName || order.restaurantName || 'Restaurant';
  const riderHeadline = driverName
    ? t('trackingRiderBringing').replace('{name}', driverName)
    : t('trackingRestaurantRider').replace('{restaurant}', restaurant);
  const initial = (driverName || restaurant).charAt(0).toUpperCase();

  const sheetBody = (
    <View style={styles.sheetBody}>
      {state.riderOutside ? (
        <View style={styles.arrivedBanner}>
          <CheckCircle2 size={18} color={colors.success} />
          <Text style={styles.arrivedText}>
            {driverName
              ? t('trackingRiderOutside').replace('{name}', driverName)
              : t('trackingRiderOutsideNoName')}
          </Text>
        </View>
      ) : null}

      <View style={styles.etaRow}>
        <View style={styles.onWayPill}>
          <Text style={styles.onWayPillText}>{t('trackingHeadlineOnTheWay')}</Text>
        </View>
        <Text style={styles.etaSub}>{etaSub}</Text>
      </View>

      <Text style={styles.arrivesBig}>
        {t('trackingArrivesAt').replace('{time}', arrivesTime)}
      </Text>

      <View style={styles.riderRow}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{initial}</Text>
        </View>
        <View style={styles.riderInfo}>
          <Text style={styles.riderName}>{riderHeadline}</Text>
          <Text style={styles.riderSub}>
            {t('trackingRestaurantRider').replace('{restaurant}', restaurant)}
          </Text>
        </View>
        {callPhone ? (
          <TouchableOpacity
            style={styles.callBtn}
            onPress={() => void Linking.openURL(`tel:${callPhone.replace(/[^\d+*#]/g, '')}`)}
            accessibilityRole="button"
          >
            <Phone size={16} color={colors.onPrimary} />
            <Text style={styles.callBtnText}>{t('trackingCallBtn')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {state.requiresHandoffCode && state.handoffCode ? (
        <HandoverCodeCard code={state.handoffCode} driverFirstName={driverName} />
      ) : null}

      <TrackingOrderCard order={order} onPressDetails={onOpenDetails} />

      {!isDesktop ? (
        <TouchableOpacity
          style={styles.stepsLink}
          onPress={onSeeAllSteps}
          accessibilityRole="button"
        >
          <Text style={styles.stepsLinkText}>{t('trackingSeeAllSteps')}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );

  if (isDesktop) {
    return (
      <View style={styles.desktopWrap}>
        <TrackingMap
          restaurantLat={order.branchLatitude}
          restaurantLng={order.branchLongitude}
          customerLat={order.deliveryDestinationLatitude}
          customerLng={order.deliveryDestinationLongitude}
          restaurantName={order.restaurantName}
          height={440}
        />
        {sheetBody}
      </View>
    );
  }

  return (
    <View style={styles.mobileWrap}>
      <TrackingMap
        restaurantLat={order.branchLatitude}
        restaurantLng={order.branchLongitude}
        customerLat={order.deliveryDestinationLatitude}
        customerLng={order.deliveryDestinationLongitude}
        restaurantName={order.restaurantName}
        height={320}
      />
      <View style={styles.mobileSheetCard}>
        <View style={styles.sheetHandle} />
        {sheetBody}
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    mobileWrap: {
      flex: 1,
      gap: 0,
    },
    mobileSheetCard: {
      backgroundColor: colors.card,
      borderTopLeftRadius: Radii.xl,
      borderTopRightRadius: Radii.xl,
      borderWidth: 1,
      borderColor: colors.border,
      marginTop: -18,
      padding: Spacing.md,
      gap: Spacing.sm,
    },
    sheetHandle: {
      width: 36,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.borderStrong,
      alignSelf: 'center',
      marginBottom: Spacing.xs,
    },
    desktopWrap: {
      gap: Spacing.md,
    },
    sheetBody: {
      gap: Spacing.md,
    },
    arrivedBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      backgroundColor: colors.successSoft,
      borderWidth: 1,
      borderColor: colors.success,
      borderRadius: Radii.md,
      padding: Spacing.sm,
    },
    arrivedText: {
      ...Typography.bodySmall,
      fontWeight: '700',
      color: colors.success,
      flex: 1,
    },
    etaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    onWayPill: {
      backgroundColor: colors.primarySoft,
      paddingHorizontal: Spacing.sm,
      paddingVertical: 4,
      borderRadius: Radii.pill,
    },
    onWayPillText: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.primary,
    },
    etaSub: {
      ...Typography.bodySmall,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    arrivesBig: {
      ...Typography.displayMedium,
      fontWeight: '800',
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    riderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.lg,
      padding: Spacing.md,
    },
    avatar: {
      width: 42,
      height: 42,
      borderRadius: 21,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: {
      ...Typography.heading,
      fontWeight: '800',
      color: colors.primary,
    },
    riderInfo: {
      flex: 1,
      gap: 2,
    },
    riderName: {
      ...Typography.body,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    riderSub: {
      ...Typography.caption,
      color: colors.textSecondary,
    },
    callBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.primary,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      borderRadius: Radii.pill,
    },
    callBtnText: {
      ...Typography.bodySmall,
      fontWeight: '700',
      color: colors.onPrimary,
    },
    stepsLink: {
      alignSelf: 'center',
      paddingVertical: Spacing.xs,
    },
    stepsLinkText: {
      ...Typography.body,
      fontWeight: '700',
      color: colors.primary,
      textDecorationLine: 'underline',
    },
  });
