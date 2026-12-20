import React, { useState, useEffect } from 'react';
import {
  ScrollView,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Restaurant } from '../../types/domain';
import { ReservationModal } from '../../components/ReservationModal';
import { PaymentCheckoutModal } from '../../components/PaymentCheckoutModal';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { useLanguage } from '../../context/LanguageContext';
import { useMloHubDB } from '../../context/DbContext';
import { useTheme } from '../../context/ThemeContext';
import { RestaurantRepository } from '../../repositories/restaurants.repository';
import { ScreenState } from '../../components/ui/ScreenState';
import { ConfirmSheet } from '../../components/ui/ConfirmSheet';
import { BookingCard } from '../../components/bookings';
import { ReservationRepository } from '../../repositories/reservations.repository';
import { useAuth } from '../../context/AuthContext';
import { translate } from '../../i18n/translate';
import { useFeatureFlag } from '../../lib/featureFlags';
import { ComingSoonFeature } from '../../components/common/ComingSoonFeature';

type BookingStatusTab = 'UPCOMING' | 'PAST' | 'CANCELLED';

export default function BookingsScreen() {
  const reservationsEnabled = useFeatureFlag('reservations');
  const { colors } = useTheme();
  const { language } = useLanguage();
  const { width } = useWindowDimensions();
  const isLargeScreen = width > 768;
  const { reservations, restaurants, cancelReservation, loading: dbLoading } = useMloHubDB();
  const { user } = useAuth();

  const [activeTab, setActiveTab] = useState<BookingStatusTab>('UPCOMING');
  const [selectedRestaurant, setSelectedRestaurant] = useState<Restaurant | null>(null);
  const [bookableRestaurants, setBookableRestaurants] = useState<Restaurant[]>([]);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Cancellation Sheet State
  const [cancelModalBooking, setCancelModalBooking] = useState<any | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  // Pay Deposit Modal State
  const [paymentBooking, setPaymentBooking] = useState<any | null>(null);

  const loadBookingsData = async () => {
    setIsLoadingList(true);
    setLoadError(null);
    try {
      const [res] = await Promise.all([
        RestaurantRepository.listBookable(),
        user?.id ? ReservationRepository.listByCustomer(user.id) : Promise.resolve([]),
      ]);
      setBookableRestaurants(res && res.length > 0 ? res : (restaurants || []).slice(0, 6) as any);
    } catch (err: any) {
      setLoadError(err?.message || 'Failed to load bookings.');
      setBookableRestaurants((restaurants || []).slice(0, 6) as any);
    } finally {
      setIsLoadingList(false);
    }
  };

  useEffect(() => {
    loadBookingsData();
  }, [user?.id]);

  const filteredReservations = reservations.filter((r) => {
    const st = (r.status || '').toLowerCase();
    if (activeTab === 'UPCOMING') {
      if (!reservationsEnabled) {
    return <ComingSoonFeature feature="reservations" />;
  }

  return (
        st === 'pending' ||
        st === 'pending_restaurant_approval' ||
        st === 'awaiting_deposit' ||
        st === 'confirmed' ||
        st === 'seated'
      );
    } else if (activeTab === 'PAST') {
      return st === 'completed';
    } else if (activeTab === 'CANCELLED') {
      return st === 'cancelled' || st === 'rejected' || st === 'no_show' || st === 'expired';
    }
    return false;
  });

  const handleConfirmCancel = async () => {
    if (!cancelModalBooking) return;
    setIsCancelling(true);
    const wasPaid = Boolean(cancelModalBooking.isDepositPaid && (cancelModalBooking.depositAmountTzs || 0) > 0);
    try {
      await cancelReservation(cancelModalBooking.id);
      setNoticeMessage(
        wasPaid
          ? translate("customer.bookings.reservationCancelledDepositRefund", language)
          : translate("customer.bookings.yourReservationWasCancelled", language)
      );
    } catch (err: any) {
      setNoticeMessage(err?.message || 'Failed to cancel reservation');
    } finally {
      setIsCancelling(false);
      setCancelModalBooking(null);
    }
  };

  if (!reservationsEnabled) {
    return <ComingSoonFeature feature="reservations" />;
  }

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.appBackground }]} edges={['top']}>
      <ScrollView contentContainerStyle={[styles.content, isLargeScreen && styles.largeContainer]} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.text }]}>
            {translate("customer.bookings.tableBookings", language)}
          </Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            {translate("customer.bookings.manageYourDiningReservations", language)}
          </Text>
        </View>

        {/* Segmented Control */}
        <View style={[styles.tabs, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {(['UPCOMING', 'PAST', 'CANCELLED'] as BookingStatusTab[]).map((tabKey) => {
            const isSelected = activeTab === tabKey;
            const tabTitle =
              tabKey === 'UPCOMING'
                ? translate("customer.bookings.upcoming", language)
                : tabKey === 'PAST'
                ? translate("customer.bookings.past", language)
                : translate("customer.bookings.cancelled", language);
            if (!reservationsEnabled) {
    return <ComingSoonFeature feature="reservations" />;
  }

  return (
              <TouchableOpacity
                key={tabKey}
                style={[styles.tab, isSelected && { backgroundColor: colors.primary }]}
                onPress={() => setActiveTab(tabKey)}
              >
                <Text style={[styles.tabText, { color: isSelected ? colors.textInverse : colors.text }]}>
                  {tabTitle}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Notice Banner */}
        {noticeMessage ? (
          <View style={[styles.notice, { backgroundColor: `${colors.primary}12`, borderColor: colors.primary }]}>
            <Ionicons name="information-circle-outline" size={18} color={colors.primary} />
            <Text style={[styles.noticeText, { color: colors.text }]}>{noticeMessage}</Text>
          </View>
        ) : null}

        {/* Bookings List */}
        <ScreenState
          variant="bookings"
          isLoading={(isLoadingList || dbLoading) && reservations.length === 0}
          error={reservations.length === 0 ? loadError : null}
          isEmpty={filteredReservations.length === 0}
          hasData={filteredReservations.length > 0}
          onRetry={loadBookingsData}
          emptyIcon="calendar-outline"
          emptyTitle={
            activeTab === 'UPCOMING'
              ? translate("customer.bookings.noUpcomingReservations", language)
              : activeTab === 'PAST'
              ? translate("customer.bookings.noPastReservations", language)
              : translate("customer.bookings.noCancelledReservations", language)
          }
          emptyMessage={
            activeTab === 'UPCOMING'
              ? translate("customer.bookings.bookATableFor", language)
              : translate("customer.bookings.yourCompletedDiningTable", language)
          }
          emptyActionTitle={translate("customer.bookings.bookATable", language)}
          onEmptyAction={() => {
            if (bookableRestaurants.length > 0) setSelectedRestaurant(bookableRestaurants[0]);
          }}
        >
          <View style={styles.list}>
            {filteredReservations.map((b) => (
              <BookingCard
                key={b.id}
                booking={b}
                onRequestCancel={(booking) => setCancelModalBooking(booking)}
                onPayDeposit={(booking) => setPaymentBooking(booking)}
                language={language as 'en' | 'sw'}
              />
            ))}
          </View>
        </ScreenState>

        {/* Book Nearby Restaurants Section */}
        <View style={styles.nearbySection}>
          <Text style={[styles.nearbyHeading, { color: colors.text }]}>
            {translate("customer.bookings.bookATableNearby", language)}
          </Text>
          <View style={styles.restaurantList}>
            {bookableRestaurants.slice(0, 6).map((r) => (
              <View key={r.id} style={[styles.restaurantRow, { borderColor: colors.border }]}>
                <View style={styles.restaurantInfo}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Ionicons name="restaurant-outline" size={16} color={colors.primary} /><Text style={[styles.rName, { color: colors.text }]}>{r.name}</Text></View>
                  <Text style={[styles.rSub, { color: colors.textSecondary }]}>{r.cuisine || 'Restaurant'}</Text>
                </View>
                <TouchableOpacity
                  style={[styles.bookBtn, { backgroundColor: colors.primary }]}
                  onPress={() => setSelectedRestaurant(r)}
                >
                  <Text style={[styles.bookBtnText, { color: colors.textInverse }]}>{translate("customer.bookings.bookTable", language)}</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>

      {/* Cross-Platform Confirm Cancellation Sheet */}
      <ConfirmSheet
        visible={cancelModalBooking !== null}
        title={translate("customer.bookings.cancelReservation", language)}
        message={
          cancelModalBooking?.isDepositPaid
            ? translate("customer.bookings.areYouSureYou", language)
            : translate("customer.bookings.areYouSureYou2", language)
        }
        confirmLabel={translate("customer.bookings.yesCancel", language)}
        cancelLabel={translate("customer.bookings.keep", language)}
        confirmVariant="danger"
        isLoading={isCancelling}
        onConfirm={handleConfirmCancel}
        onCancel={() => setCancelModalBooking(null)}
      />

      {/* Reservation Booking Modal */}
      <ReservationModal
        visible={selectedRestaurant !== null}
        restaurant={selectedRestaurant}
        onClose={() => setSelectedRestaurant(null)}
      />

      {/* Pay Deposit Modal */}
      {paymentBooking && (
        <PaymentCheckoutModal
          visible={paymentBooking !== null}
          onClose={() => setPaymentBooking(null)}
          onPaymentSuccess={() => {
            setPaymentBooking(null);
            setNoticeMessage(translate("customer.bookings.depositPaidSuccessfully", language));
          }}
          restaurantName={paymentBooking.restaurantName || 'Restaurant'}
          restaurantId={paymentBooking.restaurantId}
          reservationId={paymentBooking.id}
          amountTzs={paymentBooking.depositAmountTzs || 0}
          paymentTypeOverride="RESERVATION_DEPOSIT_50"
          title={translate("customer.bookings.tableReservationDeposit", language)}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { padding: Spacing.md, paddingBottom: 100 },
  largeContainer: { maxWidth: 760, width: '100%', alignSelf: 'center' },
  header: { marginBottom: Spacing.md },
  title: { ...Typography.heading1, fontWeight: '800' },
  subtitle: { ...Typography.bodySmall, marginTop: 4 },
  tabs: { flexDirection: 'row', borderRadius: Radii.lg, padding: 4, borderWidth: 1, marginBottom: Spacing.md },
  tab: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: Radii.md },
  tabText: { ...Typography.bodySmall, fontWeight: '700' },
  list: { gap: Spacing.md },
  notice: { flexDirection: 'row', alignItems: 'center', padding: Spacing.md, borderRadius: Radii.md, borderWidth: 1, gap: Spacing.xs, marginBottom: Spacing.md },
  noticeText: { ...Typography.bodySmall, flex: 1, fontWeight: '600' },
  nearbySection: { marginTop: Spacing.xl },
  nearbyHeading: { ...Typography.heading3, fontWeight: '700', marginBottom: Spacing.md },
  restaurantList: { gap: Spacing.sm },
  restaurantRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: Spacing.md, borderRadius: Radii.lg, borderWidth: 1 },
  restaurantInfo: { flex: 1 },
  rName: { ...Typography.bodySemiBold, fontWeight: '700' },
  rSub: { ...Typography.caption, marginTop: 2 },
  bookBtn: { paddingVertical: Spacing.xs + 4, paddingHorizontal: Spacing.md, borderRadius: Radii.md },
  bookBtnText: { ...Typography.bodySmall, fontWeight: '700' },
});
