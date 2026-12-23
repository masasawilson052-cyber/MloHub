import React from 'react';
import { Slot } from 'expo-router';
import { createRouteErrorBoundary } from '../../components/errors/AppErrorBoundary';

export const ErrorBoundary = createRouteErrorBoundary('notifications');

export default function NotificationsLayout() {
  return <Slot />;
}
