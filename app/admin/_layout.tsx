import React, { useEffect } from 'react';
import { Slot } from 'expo-router';
import { createRouteErrorBoundary } from '../../components/errors/AppErrorBoundary';
import { AdminPreviewProvider } from '../../context/AdminPreviewContext';
import { NotificationProvider } from '../../context/NotificationContext';
import { useLanguage } from '../../context/LanguageContext';

export const ErrorBoundary = createRouteErrorBoundary('admin');

export default function AdminLayout() {
  const { loadArea } = useLanguage();
  useEffect(() => {
    void loadArea('admin');
  }, [loadArea]);

  return (
    <AdminPreviewProvider>
      <NotificationProvider>
        <Slot />
      </NotificationProvider>
    </AdminPreviewProvider>
  );
}
