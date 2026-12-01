import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { useTheme } from '../../context/ThemeContext';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { ReservationEntity } from '../../db/types';
import { formatTzs } from '../../utils/formatters';

export interface BookingCardProps {
  booking: ReservationEntity & {
    depositDueAt?: string | null;
    areaPreference?: string | null;
    tableName?: string | null;
    refundEligibility?: string | null;
  };
  onRequestCancel: (booking: any) => void;
  onPayDeposit: (booking: any) => void;
  language: 'en' | 'sw';
}

const AREA_LABELS: Record<string, { en: string; sw: string }> = {
  ANY: { en: 'Any Area', sw: 'Eneo Lolote' },
  MAIN_DINING: { en: 'Main Dining', sw: 'Eneo Kuu la Ndani' },
  INDOOR: { en: 'Indoor Dining', sw: 'Ndani' },
  OUTDOOR: { en: 'Outdoor / Terrace', sw: 'Nje / Mtaro' },
  TERRACE: { en: 'Terrace', sw: 'Mtaro' },
  BALCONY: { en: 'Balcony', sw: 'Balkoni' },
  BAR: { en: 'Bar / High Top', sw: 'Baa / Viti Virefu' },
  QUIET: { en: 'Quiet Booth', sw: 'Eneo Tulivu' },
};

export const BookingCard: React.FC<BookingCardProps> = ({
  booking,
  onRequestCancel,
  onPayDeposit,
  language,
}) => {
  const { colors } = useTheme();

  const st = (booking.status || '').toLowerCase();
  const isConfirmed = st === 'confirmed' || st === 'seated';
  const isPending = st === 'pending' || st === 'pending_restaurant_approval' || st === 'awaiting_deposit';
  const isCancelled = st === 'cancelled' || st === 'rejected' || st === 'no_show';
  const isCompleted = st === 'completed';

  const depositAmount = booking.depositAmountTzs || 0;
  const isDepositPaid = Boolean(booking.isDepositPaid);
  const hasDeposit = depositAmount > 0;

  // Format deposit deadline in Dar es Salaam
  const formatDepositNotice = () => {
    const formattedAmount = formatTzs(depositAmount);
    if (booking.depositDueAt) {
      try {
        const d = new Date(booking.depositDueAt);
        const timeStr = d.toLocaleTimeString('en-GB', {
          timeZone: 'Africa/Dar_es_Salaam',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        });
        return language === 'sw'
          ? `Amana ${formattedAmount} inatakiwa kabla ya ${timeStr}`
          : `Deposit ${formattedAmount} due by ${timeStr}`;
      } catch {}
    }
    return language === 'sw'
      ? `Amana ${formattedAmount} inatakiwa`
      : `Deposit ${formattedAmount} due`;
  };

  // Resolve table area
  const rawArea = (booking.areaPreference || 'ANY').toUpperCase();
  const areaLabel = AREA_LABELS[rawArea]
    ? AREA_LABELS[rawArea][language]
    : booking.tableName || (language === 'sw' ? 'Eneo Lolote' : 'Any Area');

  const handleDirections = () => {
    const clean = (booking.address || booking.restaurantName || '').trim();
    if (!clean) return;
    Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(clean)}`).catch(() => {});
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      {/* Header */}
      <View style={styles.header}>
        <View style={[styles.avatar, { backgroundColor: `${colors.primary}15` }]}>
          <Ionicons name="restaurant" size={20} color={colors.primary} />
        </View>
        <View style={styles.titleBox}>
          <Text style={[styles.restaurantName, { color: colors.text }]}>{booking.restaurantName}</Text>
          <Text style={[styles.areaText, { color: colors.textSecondary }]}>
            🪑 {areaLabel} {booking.specialNotes ? `• ${booking.specialNotes}` : ''}
          </Text>
        </View>
        <Badge
          label={
            isConfirmed
              ? language === 'sw' ? 'Imethibitishwa' : 'Confirmed'
              : isPending
              ? language === 'sw' ? 'Inasubiri' : 'Pending'
              : isCompleted
              ? language === 'sw' ? 'Imekamilika' : 'Completed'
              : language === 'sw' ? 'Imesitishwa' : 'Cancelled'
          }
          variant={isConfirmed ? 'success' : isPending ? 'warning' : 'neutral'}
          size="sm"
        />
      </View>

      {/* Meta Row: Date, Time & People */}
      <View style={styles.metaRow}>
        <View style={styles.metaItem}>
          <Ionicons name="calendar-outline" size={15} color={colors.textSecondary} />
          <Text style={[styles.metaVal, { color: colors.text }]}>
            {booking.reservationDate} {booking.timeSlot ? `• ${booking.timeSlot}` : ''}
          </Text>
        </View>
        <View style={styles.metaItem}>
          <Ionicons name="people-outline" size={15} color={colors.textSecondary} />
          <Text style={[styles.metaVal, { color: colors.text }]}>
            {booking.guestsCount?.replace(/[^0-9]/g, '') || '2'} {language === 'sw' ? 'Watu' : 'Guests'}
          </Text>
        </View>
      </View>

      {/* Deposit Status Section */}
      {hasDeposit && !isCancelled && (
        <View style={[styles.depositBox, { backgroundColor: isDepositPaid ? `${colors.success}12` : `${colors.primary}12`, borderColor: colors.border }]}>
          <Ionicons
            name={isDepositPaid ? 'checkmark-circle' : 'card-outline'}
            size={18}
            color={isDepositPaid ? colors.success : colors.primary}
          />
          <Text style={[styles.depositText, { color: isDepositPaid ? colors.success : colors.text }]}>
            {isDepositPaid
              ? language === 'sw'
                ? `✓ Amana ${formatTzs(depositAmount)} imelipwa`
                : `✓ Deposit ${formatTzs(depositAmount)} paid`
              : formatDepositNotice()}
          </Text>
          {!isDepositPaid && (
            <Button
              title={language === 'sw' ? 'Lipa Amana' : 'Pay Deposit'}
              size="sm"
              variant="primary"
              onPress={() => onPayDeposit(booking)}
              style={styles.payBtn}
            />
          )}
        </View>
      )}

      {/* Cancelled with Paid Deposit Notice */}
      {isCancelled && (isDepositPaid || booking.refundEligibility === 'MANUAL_REVIEW') && (
        <View style={[styles.refundNoticeBox, { backgroundColor: `${colors.primary}12`, borderColor: colors.primary }]}>
          <Ionicons name="shield-checkmark-outline" size={16} color={colors.primary} />
          <Text style={[styles.refundNoticeText, { color: colors.text }]}>
            {language === 'sw' ? 'Marejesho ya amana yatakaguliwa.' : 'Deposit refund will be reviewed.'}
          </Text>
        </View>
      )}

      {/* Action Buttons */}
      <View style={styles.actionsRow}>
        <TouchableOpacity style={[styles.pillBtn, { borderColor: colors.border }]} onPress={handleDirections}>
          <Ionicons name="navigate-outline" size={14} color={colors.text} />
          <Text style={[styles.pillBtnText, { color: colors.text }]}>
            {language === 'sw' ? 'Mwelekeo' : 'Directions'}
          </Text>
        </TouchableOpacity>

        {(isConfirmed || isPending) && (
          <TouchableOpacity style={[styles.pillBtn, styles.cancelBtn, { borderColor: `${colors.error}40` }]} onPress={() => onRequestCancel(booking)}>
            <Ionicons name="close-outline" size={14} color={colors.error} />
            <Text style={[styles.pillBtnText, { color: colors.error }]}>
              {language === 'sw' ? 'Sitisha' : 'Cancel'}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: Radii.xl,
    padding: Spacing.md + 2,
    gap: Spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBox: {
    flex: 1,
  },
  restaurantName: {
    ...Typography.bodySemiBold,
    fontWeight: '700',
  },
  areaText: {
    ...Typography.caption,
    marginTop: 2,
  },
  metaRow: {
    flexDirection: 'row',
    gap: Spacing.lg,
    paddingVertical: 2,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaVal: {
    ...Typography.bodySmall,
    fontWeight: '600',
  },
  depositBox: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: 1,
    gap: Spacing.xs,
  },
  depositText: {
    ...Typography.bodySmall,
    fontWeight: '600',
    flex: 1,
  },
  payBtn: {
    marginLeft: 'auto',
  },
  refundNoticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: 1,
    gap: Spacing.xs,
  },
  refundNoticeText: {
    ...Typography.bodySmall,
    fontWeight: '600',
    flex: 1,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  pillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.xs + 2,
    paddingHorizontal: Spacing.md,
    borderRadius: Radii.full,
    borderWidth: 1,
    gap: 4,
  },
  cancelBtn: {
    marginLeft: 'auto',
  },
  pillBtnText: {
    ...Typography.caption,
    fontWeight: '700',
  },
});
