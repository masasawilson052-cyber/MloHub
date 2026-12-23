import React, { useEffect } from 'react';
import { Stack } from 'expo-router';
import { Colors } from '../../constants/theme';
import { useLanguage } from '../../context/LanguageContext';

import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';
import { createRouteErrorBoundary } from '../../components/errors/AppErrorBoundary';

export const ErrorBoundary = createRouteErrorBoundary('auth');

export default function AuthLayout() {
  const { colors } = useTheme();
  const { loadArea } = useLanguage();
  useEffect(() => {
    void loadArea('signup');
  }, [loadArea]);
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.appBackground },
        animation: 'slide_from_right',
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="login" options={{ headerShown: false }} />
      <Stack.Screen name="register-customer" options={{ headerShown: false }} />
      <Stack.Screen name="register-restaurant" options={{ headerShown: false }} />
      <Stack.Screen name="forgot-password" options={{ headerShown: false, presentation: 'modal' }} />
      <Stack.Screen name="reset-password" options={{ headerShown: false }} />
    </Stack>
  );
}
