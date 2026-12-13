import { formatTzs } from '../utils/formatters';
import { Ionicons } from '@expo/vector-icons';
import { FontFamilies } from '../theme/fonts';
import { pickLocalized } from '../i18n/translate';
import { useThemedStyles } from '../hooks/useThemedStyles';
import { Typography } from '../theme/typography';
import { formatTimeOnly } from '../utils/format';
import React, { useState, useEffect, useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Platform,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { Restaurant, ReservationSlot, AreaPreference } from '../types/domain';
import { Colors, Spacing, Radii, Shadows } from '../constants/theme';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ReservationRepository } from '../repositories/reservations.repository';
import { BranchRepository } from '../repositories/branches.repository';
import { PaymentCheckoutModal } from './PaymentCheckoutModal';
import { PaymentTransactionEntity } from '../db/types';

import { useTheme } from '../context/ThemeContext';
import { ThemeColors, lightColors } from '../theme/palettes';
import { translate } from '../i18n/translate';

interface ReservationModalProps {
  visible: boolean;
  restaurant: Restaurant | null;
  onClose: () => void;
}

export const ReservationModal: React.FC<ReservationModalProps> = ({
  visible,
  restaurant,
  onClose,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const { showToast } = useToast();

  const [branches, setBranches] = useState<any[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);
  const [guests, setGuests] = useState('2');
  const [dateStr, setDateStr] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [dateLabel, setDateLabel] = useState<string>('Today');

  const next14Days = useMemo(() => {
    const days: { iso: string; label: string; weekday: string; dayNum: number; month: string }[] = [];
    const today = new Date();
    for (let i = 0; i < 14; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      const iso = d.toISOString().split('T')[0];
      const weekday = d.toLocaleDateString(translate("customer.reservation.enUs", language), { weekday: 'short' });
      const month = d.toLocaleDateString(translate("customer.reservation.enUs", language), { month: 'short' });
      const dayNum = d.getDate();
      let label = `${weekday} ${dayNum} ${month}`;
      if (i === 0) label = translate("customer.reservation.today", language, { v0: dayNum });
      else if (i === 1) label = translate("customer.reservation.tomorrow", language, { v0: dayNum });
      days.push({ iso, label, weekday, dayNum, month });
    }
    return days;
  }, [language]);
  const [availableSlots, setAvailableSlots] = useState<ReservationSlot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<ReservationSlot | null>(null);
  const [areaPref, setAreaPref] = useState<AreaPreference>('ANY');
  const [specialRequests, setSpecialRequests] = useState('');
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [confirmed, setConfirmed] = useState(false);
  const [createdReference, setCreatedReference] = useState<string | null>(null);
  const [createdReservationId, setCreatedReservationId] = useState<string | null>(null);
  const [depositRequired, setDepositRequired] = useState(false);
  const [depositAmount, setDepositAmount] = useState(0);
  const [showCheckoutModal, setShowCheckoutModal] = useState(false);
  const [paidPayment, setPaidPayment] = useState<PaymentTransactionEntity | null>(null);

  // Load branches when restaurant opens
  useEffect(() => {
    if (!restaurant?.id || !visible) return;

    BranchRepository.listByRestaurant(restaurant.id)
      .then((brList) => {
        setBranches(brList);
        if (brList.length > 0) {
          setSelectedBranchId(brList[0].id);
        }
      })
      .catch((err) => console.error('Failed to load branches', err));
  }, [restaurant?.id, visible]);

  // Query server availability whenever branch, date, or guests change
  useEffect(() => {
    if (!restaurant?.id || !selectedBranchId || !visible) return;

    const numGuests = Math.max(1, parseInt(guests.replace('+', ''), 10) || 2);
    setLoadingSlots(true);
    setSelectedSlot(null);

    ReservationRepository.getAvailability({
      restaurantId: restaurant.id,
      branchId: selectedBranchId,
      date: dateStr,
      partySize: numGuests,
    })
      .then((slots) => {
        setAvailableSlots(slots);
        const firstAvail = slots.find((s) => s.isAvailable);
        if (firstAvail) setSelectedSlot(firstAvail);
      })
      .catch((err) => {
        console.error('Availability check error', err);
        setAvailableSlots([]);
      })
      .finally(() => setLoadingSlots(false));
  }, [restaurant?.id, selectedBranchId, dateStr, guests, visible]);

  if (!restaurant) return null;

  const handleDateSelect = (offsetDays: number, label: string) => {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    setDateStr(d.toISOString().split('T')[0]);
    setDateLabel(label);
  };

  const handleProceed = async () => {
    if (!user?.id) {
      showToast(
        translate("customer.reservation.pleaseSignInOr", language),
        'warning'
      );
      return;
    }

    if (!selectedBranchId || !selectedSlot) {
      showToast(
        translate("customer.reservation.pleaseSelectAnAvailable", language),
        'warning'
      );
      return;
    }

    const numGuests = Math.max(1, parseInt(guests.replace('+', ''), 10) || 2);
    setSubmitting(true);

    try {
      const result = await ReservationRepository.createSecure({
        restaurantId: restaurant.id,
        branchId: selectedBranchId,
        scheduledAt: selectedSlot.slotStart,
        partySize: numGuests,
        areaPreference: areaPref,
        specialRequests: specialRequests || undefined,
      });

      setCreatedReservationId(result.reservationId);
      setCreatedReference(result.reference);
      setDepositRequired(result.depositRequired);
      setDepositAmount(result.depositAmountTzs);

      if (result.depositRequired && result.depositAmountTzs > 0) {
        setShowCheckoutModal(true);
      } else {
        setConfirmed(true);
      }
    } catch (e: any) {
      console.error('Reservation creation error', e);
      showToast(e?.message || (translate("customer.reservation.failedToCreateReservation", language)), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePaymentSuccess = (payment: PaymentTransactionEntity) => {
    setPaidPayment(payment);
    setShowCheckoutModal(false);
    setConfirmed(true);
  };

  const handleClose = () => {
    setConfirmed(false);
    setShowCheckoutModal(false);
    setCreatedReservationId(null);
    setCreatedReference(null);
    setPaidPayment(null);
    onClose();
  };

  const formatSlotTime = (isoString: string) => {
    try {
      const d = new Date(isoString);
      return formatTimeOnly(d, 'en');
    } catch {
      return isoString;
    }
  };

  return (
    <>
      <Modal visible={visible && !showCheckoutModal} transparent animationType="fade" onRequestClose={handleClose}>
        <View style={styles.overlay}>
          <View style={styles.modalBox}>
            <TouchableOpacity accessibilityLabel="Close" style={styles.closeBtn} onPress={handleClose}>
              <Ionicons name="close" size={20} color={colors.textPrimary} />
            </TouchableOpacity>

            {!confirmed ? (
              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={styles.tagWrap}>
                  <Text style={styles.tagText}> {t('tableReservationTitle').toUpperCase()}</Text>
                </View>

                <Text style={styles.title}>{t('tableReservationTitle')}</Text>
                <Text style={styles.subtitle}>
                  {restaurant.name}
                </Text>

                {/* Branch Selector if multiple branches */}
                {branches.length > 1 && (
                  <View style={{ marginBottom: Spacing.sm }}>
                    <Text style={styles.label}>{translate("customer.reservation.branchLocation", language)}</Text>
                    <View style={styles.pillRow}>
                      {branches.map((b) => (
                        <TouchableOpacity
                          key={b.id}
                          style={[styles.pill, selectedBranchId === b.id && styles.pillActive]}
                          onPress={() => setSelectedBranchId(b.id)}
                        >
                          <Text style={[styles.pillText, selectedBranchId === b.id && styles.pillTextActive]}>
                            {b.name}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                )}

                {/* Guest Selector */}
                <Text style={styles.label}>{t('numGuestsLabel')}</Text>
                <View style={styles.pillRow}>
                  {['1', '2', '4', '6', '8+'].map((g) => (
                    <TouchableOpacity
                      key={g}
                      style={[styles.pill, guests === g && styles.pillActive]}
                      onPress={() => setGuests(g)}
                    >
                      <Text style={[styles.pillText, guests === g && styles.pillTextActive]}>
                        {g} {pickLocalized(language, (g === '1' ? 'Guest' : 'Guests'), (g === '1' ? 'Mgeni' : 'Wageni'))}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {/* 14-Day Date Selector */}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Spacing.xs }}>
                  <Text style={styles.label}>{t('dateLabel')}</Text>
                  <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary, fontWeight: '600' }}>{dateLabel}</Text>
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.horizontalDateList}
                  style={{ marginBottom: Spacing.sm }}
                >
                  {next14Days.map((dayItem) => {
                    const isSelected = dateStr === dayItem.iso;
                    return (
                      <TouchableOpacity
                        key={dayItem.iso}
                        style={[styles.dateCardPill, isSelected && styles.dateCardPillActive]}
                        onPress={() => {
                          setDateStr(dayItem.iso);
                          setDateLabel(dayItem.label);
                        }}
                        accessible={true}
                        accessibilityRole="button"
                        accessibilityLabel={dayItem.label}
                      >
                        <Text style={[styles.dateCardWeekday, isSelected && styles.dateCardTextActive]}>
                          {dayItem.weekday}
                        </Text>
                        <Text style={[styles.dateCardDayNum, isSelected && styles.dateCardTextActive]}>
                          {dayItem.dayNum}
                        </Text>
                        <Text style={[styles.dateCardMonth, isSelected && styles.dateCardTextActive]}>
                          {dayItem.month}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                {/* Area Preference */}
                <Text style={styles.label}>{translate("customer.reservation.seatingAreaPreference", language)}</Text>
                <View style={styles.pillRow}>
                  {(['ANY', 'INDOOR', 'OUTDOOR', 'WINDOW', 'QUIET'] as AreaPreference[]).map((pref) => (
                    <TouchableOpacity
                      key={pref}
                      style={[styles.pill, areaPref === pref && styles.pillActive]}
                      onPress={() => setAreaPref(pref)}
                    >
                      <Text style={[styles.pillText, areaPref === pref && styles.pillTextActive]}>
                        {pref}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {/* Server-calculated Available Slots */}
                <Text style={styles.label}>{translate("customer.reservation.availableTimeSlots", language)}</Text>
                {loadingSlots ? (
                  <View style={{ padding: Spacing.md, alignItems: 'center' }}>
                    <ActivityIndicator size="small" color={colors.primary} />
                  </View>
                ) : availableSlots.length === 0 ? (
                  <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary, marginVertical: Spacing.xs }}>
                    {translate("customer.reservation.noAvailableSlotsFor", language)}
                  </Text>
                ) : (
                  <View style={styles.pillRow}>
                    {availableSlots.map((slot) => {
                      const isSelected = selectedSlot?.slotStart === slot.slotStart;
                      return (
                        <TouchableOpacity
                          key={slot.slotStart}
                          disabled={!slot.isAvailable}
                          style={[
                            styles.pill,
                            isSelected && styles.pillActive,
                            !slot.isAvailable && { backgroundColor: colors.surfaceInteractive, opacity: 0.5 },
                          ]}
                          onPress={() => setSelectedSlot(slot)}
                        >
                          <Text
                            style={[
                              styles.pillText,
                              isSelected && styles.pillTextActive,
                              !slot.isAvailable && { color: colors.textMuted },
                            ]}
                          >
                            {formatSlotTime(slot.slotStart)}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}

                {/* Deposit Notice Box */}
                {selectedSlot && (
                  <View style={styles.depositNoticeBox}>
                    <View style={styles.depositNoticeRow}>
                      <Text style={styles.depositNoticeTitle}>
                        {selectedSlot.depositRequired
                          ? (translate("customer.reservation.tableDepositRequired", language))
                          : (translate("customer.reservation.noDepositRequired", language))}
                      </Text>
                      {selectedSlot.depositRequired && (
                        <Text style={styles.depositNoticeAmount}>{translate("ui.lit.k287")}{' '}{selectedSlot.depositAmountTzs.toLocaleString()}
                        </Text>
                      )}
                    </View>
                    <Text style={styles.depositNoticeSub}>
                      {selectedSlot.depositRequired
                        ? (translate("customer.reservation.theRestaurantRequiresA", language, { v0: selectedSlot.depositAmountTzs.toLocaleString() }))
                        : (selectedSlot.confirmationMode === 'MANUAL'
                            ? (translate("customer.reservation.yourBookingWillBe", language))
                            : (translate("customer.reservation.yourTableWillBe", language)))}
                    </Text>
                  </View>
                )}

                <TouchableOpacity
                  style={[styles.submitBtn, (!selectedSlot || submitting) && { opacity: 0.5 }]}
                  disabled={!selectedSlot || submitting}
                  onPress={handleProceed}
                  activeOpacity={0.85}
                >
                  {submitting ? (
                    <ActivityIndicator size="small" color={colors.onPrimary} />
                  ) : (
                    <Text style={styles.submitBtnText}>
                      {selectedSlot?.depositRequired
                        ? (translate("customer.reservation.payDepositTzsBook", language, { v0: selectedSlot.depositAmountTzs.toLocaleString() }))
                        : (translate("customer.reservation.confirmTableBooking", language))}
                    </Text>
                  )}
                </TouchableOpacity>
              </ScrollView>
            ) : (
              <View style={styles.successBox}>
                <View style={styles.successCircle}>
                  <Text style={styles.successIcon}></Text>
                </View>
                <Text style={styles.successTitle}>{t('bookingSuccessTitle')}</Text>
                <Text style={styles.successMsg}>
                  {pickLocalized(language, (
                    <>{translate("ui.lit.k012")}{' '}<Text style={styles.boldText}>{guests}{' '}{translate("ui.lit.k330")}</Text>{' '}{translate("ui.lit.k327")}{' '}
                      <Text style={styles.boldText}>{restaurant.name}</Text>{' '}{translate("ui.lit.k332")}{'\n'}{translate("ui.lit.k238")}{' '}<Text style={styles.boldText}>{createdReference || createdReservationId}</Text>
                      {paidPayment ? (
                        <Text style={{ color: colors.textPrimary, fontWeight: '800' }}>
                          {'\n\n'}{translate('reservation.depositVerified', language, { amount: formatTzs(paidPayment.amountTzs), method: paidPayment.paymentMethod })}
                        </Text>
                      ) : null}
                    </>
                  ), (
                    <>{translate("ui.lit.k181")}{' '}<Text style={styles.boldText}>{translate("ui.lit.k348")}{' '}{guests}</Text>{' '}{translate("ui.lit.k334")}{' '}
                      <Text style={styles.boldText}>{restaurant.name}</Text>{' '}{translate("ui.lit.k333")}{'\n'}{translate("ui.lit.k240")}{' '}<Text style={styles.boldText}>{createdReference || createdReservationId}</Text>
                      {paidPayment ? (
                        <Text style={{ color: colors.textPrimary, fontWeight: '800' }}>
                          {'\n\n'}{translate('reservation.depositVerified', language, { amount: formatTzs(paidPayment.amountTzs), method: paidPayment.paymentMethod })}
                        </Text>
                      ) : null}
                    </>
                  ))}
                </Text>
                <TouchableOpacity style={styles.submitBtn} onPress={handleClose}>
                  <Text style={styles.submitBtnText}>{t('doneBtn')}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* CLICKPESA PAYMENT CHECKOUT MODAL */}
      <PaymentCheckoutModal
        visible={showCheckoutModal}
        onClose={() => setShowCheckoutModal(false)}
        onPaymentSuccess={handlePaymentSuccess}
        restaurantName={restaurant.name}
        restaurantId={restaurant.id}
        reservationId={createdReservationId || undefined}
        amountTzs={depositAmount}
        isReservation={true}
        guestCount={guests}
        title={translate("customer.reservation.tableDepositCheckout", language)}
      />
    </>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  modalBox: {
    backgroundColor: colors.card,
    borderRadius: Radii.xxl,
    width: '100%',
    maxWidth: 440,
    maxHeight: '90%',
    padding: Spacing.xl,
    ...Shadows.lg,
    position: 'relative',
  },
  closeBtn: {
    position: 'absolute',
    top: Spacing.lg,
    right: Spacing.lg,
    zIndex: 10,
    padding: 6,
  },
  closeText: {
    fontSize: Typography.body.fontSize,
    color: colors.textMuted,
    fontWeight: 'bold',
  },
  tagWrap: {
    alignSelf: 'flex-start',
    backgroundColor: colors.primarySoft,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: Radii.full,
    marginBottom: Spacing.xs,
  },
  tagText: {
    color: colors.primary,
    fontSize: Typography.caption.fontSize,
    fontWeight: '900',
  },
  title: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
    fontFamily: FontFamilies.bold,
  },
  subtitle: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    marginBottom: Spacing.md,
  },
  label: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  horizontalDateList: {
    paddingVertical: 4,
    gap: 8,
  },
  dateCardPill: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: Radii.md,
    backgroundColor: colors.surfaceInteractive,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    minWidth: 58,
  },
  dateCardPillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  dateCardWeekday: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '600',
    color: colors.textSecondary,
    textTransform: 'uppercase',
  },
  dateCardDayNum: {
    fontSize: Typography.body.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
    marginVertical: 2,
  },
  dateCardMonth: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  dateCardTextActive: {
    color: colors.onPrimary,
  },
  pill: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: Radii.full,
    backgroundColor: colors.surfaceInteractive,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  pillText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  pillTextActive: {
    color: colors.onPrimary,
    fontWeight: '700',
  },
  depositNoticeBox: {
    backgroundColor: colors.successSoft,
    borderWidth: 1,
    borderColor: colors.success,
    borderRadius: Radii.md,
    padding: Spacing.sm,
    marginVertical: Spacing.sm,
  },
  depositNoticeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2,
  },
  depositNoticeTitle: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
    color: colors.success,
  },
  depositNoticeAmount: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '800',
    color: colors.success,
  },
  depositNoticeSub: {
    fontSize: Typography.caption.fontSize,
    color: colors.success,
    lineHeight: 14,
  },
  submitBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: Radii.full,
    alignItems: 'center',
    marginTop: Spacing.md,
    ...Shadows.sm,
  },
  submitBtnText: {
    color: colors.onPrimary,
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '800',
  },
  successBox: {
    alignItems: 'center',
    paddingVertical: Spacing.lg,
  },
  successCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.successSoft,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  successIcon: {
    fontSize: Typography.display.fontSize,
  },
  successTitle: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: Spacing.xs,
  },
  successMsg: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: Spacing.lg,
  },
  boldText: {
    fontWeight: '800',
    color: colors.textPrimary,
  },
});
