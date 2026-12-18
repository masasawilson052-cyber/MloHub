import React from 'react';
import { Slot } from 'expo-router';
import { createRouteErrorBoundary } from '../../components/errors/AppErrorBoundary';

export const ErrorBoundary = createRouteErrorBoundary('restaurant-portal');

export default function RestaurantPortalLayout() {
  return <Slot />;
}
