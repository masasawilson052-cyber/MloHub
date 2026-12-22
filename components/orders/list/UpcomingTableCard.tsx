import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLanguage } from '../../../context/LanguageContext';
import { useTheme } from '../../../context/ThemeContext';
import { Radii } from '../../../theme/radius';
import { Spacing } from '../../../theme/spacing';
import { Typography } from '../../../theme/typography';
import { ThemeColors } from '../../../theme/palettes';

export interface TableBookingItem {
  id: string;
  restaurantId: string;
  restaurantName?: string;
  restaurantAddress?: string;
  restaurantPhone?: string;
  restaurantLat?: number;
  restaurantLng?: number;
  reservationDate: string;
  reservationTime: string;
  partySize: number;
  status: string;
  isDepositPaid?: boolean;
  depositAmountTzs?: number;
  depositPaymentMethod?: string;
}

export interface UpcomingTableCardProps {
  booking: TableBookingItem;
  onPress: (_booking: TableBookingItem) => void;
}

function bookingStatusKey(status: string): string {
  const s = (status || '').toLowerCase();
  if (s === 'confirmed' || s === 'seated') return 'ordersBookingStatusConfirmed';
  if (s === 'awaiting_deposit') return 'ordersBookingStatusWaitingDeposit';
  if (s === 'completed') return 'ordersBookingStatusVisited';
  if (s === 'cancelled' || s === 'rejected' || s === 'no_show' || s === 'expired') {
    return 'ordersBookingStatusCancelled';
  }
  return 'ordersBookingStatusRequested';
}

export function parseBookingDateParts(dateStr: string): {
  dayIdx: number;
  dayNum: number;
  monthIdx: number;
} {
  const dt = new Date(`${dateStr}T12:00:00Z`);
  if (!Number.isFinite(dt.getTime())) {
    return { dayIdx: 0, dayNum: 1, monthIdx: 0 };
  }
  return {
    dayIdx: dt.getUTCDay(),
    dayNum: dt.getUTCDate(),
    monthIdx: dt.getUTCMonth(),
  };
}

export const UpcomingTableCard: React.FC<UpcomingTableCardProps> = ({
  booking,
  onPress,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const { dayIdx, dayNum, monthIdx } = parseBookingDateParts(booking.reservationDate);
  const statusKey = bookingStatusKey(booking.status);
  const isConfirmed = (booking.status || '').toLowerCase() === 'confirmed';

  return (
    <TouchableOpacity
      style={styles.card}
      onPress={() => onPress(booking)}
      accessibilityRole="button"
    >
      <View style={styles.dateBadge}>
        <Text style={styles.badgeDay}>{t(`orderShortDay${dayIdx}`)}</Text>
        <Text style={styles.badgeNum}>{String(dayNum)}</Text>
        <Text style={styles.badgeMonth}>{t(`orderShortMonth${monthIdx}`)}</Text>
      </View>

      <View style={styles.body}>
        <Text style={styles.restaurant} numberOfLines={1}>
          {booking.restaurantName || 'Restaurant'}
        </Text>
        <Text style={styles.meta}>
          {t('ordersTableForPeople')
            .replace('{count}', String(booking.partySize || 2))
            .replace('{time}', (booking.reservationTime || '').slice(0, 5))}
        </Text>
      </View>

      <View style={[styles.pill, isConfirmed ? styles.pillConfirmed : styles.pillPending]}>
        <Text style={[styles.pillText, { color: isConfirmed ? colors.success : colors.warning }]}>
          {t(statusKey)}
        </Text>
      </View>
    </TouchableOpacity>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      gap: Spacing.md,
    },
    dateBadge: {
      width: 48,
      paddingVertical: 5,
      borderRadius: Radii.md,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
    },
    badgeDay: {
      ...Typography.labelSmall,
      color: colors.primary,
      fontWeight: '800',
    },
    badgeNum: {
      ...Typography.heading,
      color: colors.textPrimary,
      fontWeight: '800',
      lineHeight: 24,
    },
    badgeMonth: {
      ...Typography.labelSmall,
      color: colors.textSecondary,
      fontWeight: '700',
    },
    body: {
      flex: 1,
      gap: 2,
    },
    restaurant: {
      ...Typography.body,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    meta: {
      ...Typography.caption,
      color: colors.textSecondary,
    },
    pill: {
      paddingHorizontal: Spacing.sm,
      paddingVertical: 4,
      borderRadius: Radii.pill,
    },
    pillConfirmed: {
      backgroundColor: colors.successSoft,
    },
    pillPending: {
      backgroundColor: colors.warningSoft,
    },
    pillText: {
      ...Typography.labelSmall,
      fontWeight: '800',
    },
  });
