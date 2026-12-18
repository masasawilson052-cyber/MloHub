import React from 'react';
import { Slot } from 'expo-router';
import { NotificationProvider } from '../../context/NotificationContext';

export default function NotificationsLayout() {
  return (
    <NotificationProvider>
      <Slot />
    </NotificationProvider>
  );
}
