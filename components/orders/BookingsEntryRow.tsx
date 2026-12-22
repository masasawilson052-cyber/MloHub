import React from 'react';
import { useRouter } from 'expo-router';
import { useLanguage } from '../../context/LanguageContext';
import { getCustomerTabVisibility, useFeatureFlag } from '../../lib/featureFlags';
import { ListRow } from '../ui/ListRow';

export const BookingsEntryRow: React.FC = () => {
  const router = useRouter();
  const { t } = useLanguage();
  const showCustom = useFeatureFlag('custom_meals');
  const showReservations = useFeatureFlag('reservations');
  const { showBookingsEntry } = getCustomerTabVisibility({
    customMeals: showCustom,
    reservations: showReservations,
  });

  if (!showBookingsEntry) {
    return null;
  }

  return (
    <ListRow
      title={t('ordersTableBookings')}
      subtitle={t('ordersTableBookingsSub')}
      leftIcon="calendar"
      onPress={() => router.push('/(tabs)/bookings')}
    />
  );
};
