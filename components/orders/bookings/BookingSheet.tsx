import React from 'react';
import { Linking, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MapPin, Phone } from 'lucide-react-native';
import { useLanguage } from '../../../context/LanguageContext';
import { useTheme } from '../../../context/ThemeContext';
import { formatTzs } from '../../../utils/format';
import { Radii } from '../../../theme/radius';
import { Spacing } from '../../../theme/spacing';
import { Typography } from '../../../theme/typography';
import { ThemeColors } from '../../../theme/palettes';
import { BottomSheet } from '../../ui/BottomSheet';
import { Button } from '../../ui/Button';
import { TableBookingItem, parseBookingDateParts } from '../list/UpcomingTableCard';

export interface BookingSheetProps {
  visible: boolean;
  booking: TableBookingItem | null;
  onClose: () => void;
  onRequestCancel: (_booking: TableBookingItem) => void;
}

export const BookingSheet: React.FC<BookingSheetProps> = ({
  visible,
  booking,
  onClose,
  onRequestCancel,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  if (!booking) return null;

  const { dayIdx, dayNum, monthIdx } = parseBookingDateParts(booking.reservationDate);
  const summaryText = t('bookingSummaryPeople')
    .replace('{day}', t(`orderShortDay${dayIdx}`))
    .replace('{date}', `${dayNum} ${t(`orderShortMonth${monthIdx}`)}`)
    .replace('{time}', (booking.reservationTime || '').slice(0, 5))
    .replace('{count}', String(booking.partySize || 2));

  const hasPaidDeposit = Boolean(booking.isDepositPaid && (booking.depositAmountTzs || 0) > 0);
  const isConfirmed = (booking.status || '').toLowerCase() === 'confirmed';

  const openDirections = () => {
    if (booking.restaurantLat != null && booking.restaurantLng != null) {
      const url = Platform.select({
        ios: `maps://app?daddr=${booking.restaurantLat},${booking.restaurantLng}`,
        android: `google.navigation:q=${booking.restaurantLat},${booking.restaurantLng}`,
        default: `https://www.google.com/maps/dir/?api=1&destination=${booking.restaurantLat},${booking.restaurantLng}`,
      });
      if (url) void Linking.openURL(url);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={booking.restaurantName || 'Restaurant'}
      snapPoints={[0.55, 0.75]}
    >
      <View style={styles.body}>
        <View style={styles.statusRow}>
          <View style={[styles.pill, { backgroundColor: isConfirmed ? colors.successSoft : colors.warningSoft }]}>
            <Text style={[styles.pillText, { color: isConfirmed ? colors.success : colors.warning }]}>
              {t(isConfirmed ? 'ordersBookingStatusConfirmed' : 'ordersBookingStatusRequested')}
            </Text>
          </View>
        </View>

        <Text style={styles.summary}>{summaryText}</Text>

        {hasPaidDeposit ? (
          <View style={styles.depositBox}>
            <Text style={styles.depositText}>
              {t('bookingDepositPaidLine')
                .replace('{amount}', formatTzs(booking.depositAmountTzs || 0))
                .replace('{method}', booking.depositPaymentMethod || 'M-Pesa')}
            </Text>
          </View>
        ) : null}

        <View style={styles.actionsRow}>
          {booking.restaurantLat != null && booking.restaurantLng != null ? (
            <TouchableOpacity style={styles.actionBtn} onPress={openDirections} accessibilityRole="button">
              <MapPin size={16} color={colors.primary} />
              <Text style={styles.actionText}>{t('bookingDirectionsBtn')}</Text>
            </TouchableOpacity>
          ) : null}
          {booking.restaurantPhone ? (
            <TouchableOpacity
              style={styles.actionBtn}
              onPress={() => void Linking.openURL(`tel:${booking.restaurantPhone!.replace(/[^\d+]/g, '')}`)}
              accessibilityRole="button"
            >
              <Phone size={16} color={colors.primary} />
              <Text style={styles.actionText}>{t('bookingCallBtn')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        <Button
          title={t('bookingCancelBtn')}
          variant="outline"
          onPress={() => onRequestCancel(booking)}
          fullWidth
        />
      </View>
    </BottomSheet>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    body: {
      gap: Spacing.md,
    },
    statusRow: {
      flexDirection: 'row',
    },
    pill: {
      paddingHorizontal: Spacing.sm,
      paddingVertical: 4,
      borderRadius: Radii.pill,
    },
    pillText: {
      ...Typography.caption,
      fontWeight: '800',
    },
    summary: {
      ...Typography.bodyLarge,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    depositBox: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.md,
      padding: Spacing.md,
    },
    depositText: {
      ...Typography.bodySmall,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    actionsRow: {
      flexDirection: 'row',
      gap: Spacing.sm,
    },
    actionBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: Spacing.sm,
      borderRadius: Radii.pill,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    actionText: {
      ...Typography.bodySmall,
      fontWeight: '700',
      color: colors.primary,
    },
  });
