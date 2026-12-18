import React, { useEffect } from 'react';
import { Slot } from 'expo-router';
import { createRouteErrorBoundary } from '../../components/errors/AppErrorBoundary';
import { useLanguage } from '../../context/LanguageContext';

export const ErrorBoundary = createRouteErrorBoundary('partner');

export default function PartnerLayout() {
  const { loadArea } = useLanguage();
  useEffect(() => {
    void loadArea('portal');
    void loadArea('signup');
  }, [loadArea]);

  return <Slot />;
}
