import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';

export default function RegisterCustomerRedirect() {
  const params = useLocalSearchParams<{ returnTo?: string }>();
  const target = params.returnTo
    ? `/auth/phone?returnTo=${encodeURIComponent(String(params.returnTo))}`
    : '/auth/phone';
  return <Redirect href={target as any} />;
}
