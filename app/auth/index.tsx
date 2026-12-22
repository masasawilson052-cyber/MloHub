import React, { useMemo } from 'react';
import { ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useRouter } from 'expo-router';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { isPartnerOnlyApp } from '../../lib/appVariant';
import { MloHubLogo } from '../../components/brand/MloHubLogo';
import { Button, Icon } from '../../components/ui';
import { ThemeColors } from '../../theme/palettes';
import { BrandTokens, DarkTokens } from '../../theme/tokens';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';

export const WELCOME_SEEN_STORAGE_KEY = '@mlohub_welcome_seen_v1';

export function markWelcomeSeen(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(WELCOME_SEEN_STORAGE_KEY, '1');
    }
  } catch {}
}

export default function AuthLandingScreen() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const { language, setLanguage, t } = useLanguage();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  if (isPartnerOnlyApp()) {
    return <Redirect href="/auth/login" />;
  }

  const LANG_LABELS: Record<string, string> = { sw: 'SW | EN', en: 'EN | SW' };
  const NEXT_LANG: Record<string, 'en' | 'sw'> = { sw: 'en', en: 'sw' };
  const nextLang = NEXT_LANG[language] ?? 'sw';
  const langLabel = LANG_LABELS[language] || 'EN | SW';

  const handleLookAround = () => {
    markWelcomeSeen();
    router.replace('/(tabs)');
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <StatusBar barStyle="default" backgroundColor={colors.appBackground} />

      <View style={styles.topBar}>
        <View style={styles.logoRow}>
          <MloHubLogo variant="app-icon" height={36} decorative />
          <MloHubLogo variant="wordmark" height={24} />
        </View>

        <TouchableOpacity
          style={styles.langPill}
          onPress={() => void setLanguage(nextLang)}
          accessibilityRole="button"
          accessibilityLabel={t('changeLanguage')}
        >
          <Icon name="globe" size={15} color={colors.textPrimary} />
          <Text style={styles.langText}>{langLabel}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.inner}>
          <View style={styles.heroTile}>
            <Icon name="food" size={56} color={colors.primary} />
          </View>

          <Text style={styles.headline}>{t('authWelcomeHeadline')}</Text>
          <Text style={styles.subline}>{t('authWelcomeSubline')}</Text>

          <View style={styles.ctaGroup}>
            <Button
              title={t('authWelcomeContinuePhone')}
              onPress={() => {
                markWelcomeSeen();
                router.push('/auth/phone' as any);
              }}
              size="lg"
              variant="primary"
              fullWidth
            />
            <Button
              title={t('authWelcomeLookAround')}
              onPress={handleLookAround}
              size="lg"
              variant="secondary"
              fullWidth
            />
          </View>

          <TouchableOpacity
            style={styles.partnerRow}
            onPress={() => router.push('/partner')}
            accessibilityRole="button"
          >
            <Text style={styles.partnerText}>
              {t('authWelcomeOwnRestaurant')}{' '}
              <Text style={styles.partnerLink}>{t('authWelcomeJoinPartner')}</Text>
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: colors.appBackground },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
    },
    logoRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
    langPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: Spacing.sm,
      paddingVertical: 6,
      borderRadius: Radii.pill,
      backgroundColor: colors.surfaceMuted,
    },
    langText: { ...Typography.caption, fontWeight: '700', color: colors.textPrimary },
    scrollContent: { padding: Spacing.lg, flexGrow: 1, justifyContent: 'center' },
    inner: { width: '100%', maxWidth: 460, alignSelf: 'center' },
    heroTile: {
      height: 180,
      borderRadius: Radii.xl,
      backgroundColor: isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: Spacing.xl,
    },
    headline: { ...Typography.display, fontWeight: '800', color: colors.textPrimary },
    subline: { ...Typography.body, color: colors.textSecondary, marginTop: Spacing.sm },
    ctaGroup: { gap: Spacing.sm, marginTop: Spacing.xl },
    partnerRow: { marginTop: Spacing.xl, alignItems: 'center', paddingVertical: Spacing.sm },
    partnerText: { ...Typography.bodySmall, color: colors.textSecondary },
    partnerLink: { color: colors.primary, fontWeight: '700' },
  });
