import React from 'react';
import { Slot } from 'expo-router';
import { CustomerProviders } from '../../components/providers/CustomerProviders';

export default function RestaurantLayout() {
  return (
    <CustomerProviders>
      <Slot />
    </CustomerProviders>
  );
}
