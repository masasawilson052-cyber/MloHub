import React, { useEffect, useMemo } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { usePathname, useRouter } from 'expo-router';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { Button } from '../components/ui/Button';
import { Skeleton } from '../components/ui/Skeleton';
import { Spacing } from '../theme/spacing';
import { Typography } from '../theme/typography';
import { resolveDynamicNotFoundTarget } from '../utils/dynamicNotFoundRoute';

export default function NotFoundScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, loading: authLoading } = useAuth();
  const { t } = useLanguage();
  const { colors } = useTheme();

  const fullPath = useMemo(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      return `${window.location.pathname || ''}${window.location.search || ''}`;
    }
    return pathname || '';
  }, [pathname]);

  const target = useMemo(
    () => (authLoading ? null : resolveDynamicNotFoundTarget(fullPath, Boolean(user))),
    [authLoading, fullPath, user]
  );

  useEffect(() => {
    if (authLoading || !target) return;
    router.replace(target as any);
  }, [authLoading, target, router]);

  if (authLoading || fullPath.startsWith('/o/') || fullPath.startsWith('/pay/')) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.appBackground }]}>
        <View style={styles.card}>
          <Skeleton width={220} height={28} borderRadius={12} />
          <Skeleton width={260} height={84} borderRadius={16} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.appBackground }]}>
      <View style={styles.card}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{t('pageErrorTitle')}</Text>
        <Button title={t('pageErrorGoHome')} onPress={() => router.replace('/(tabs)')} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  card: {
    alignItems: 'center',
    gap: Spacing.md,
    maxWidth: 340,
  },
  title: {
    ...Typography.heading3,
    textAlign: 'center',
  },
});
