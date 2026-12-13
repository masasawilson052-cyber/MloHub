import { useThemedStyles } from '../../hooks/useThemedStyles';
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Image,
  useWindowDimensions,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Spacing, Radii, Shadows, Typography } from '../../constants/theme';
import { useLanguage } from '../../context/LanguageContext';
import { LanguageModal } from '../../components/LanguageModal';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { Button } from '../../components/ui/Button';
import { translate } from '../../i18n/translate';

const APP_ICON = require('../../assets/icon.png');

export default function AuthLandingScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const { language, setLanguage, t } = useLanguage();
  const { width } = useWindowDimensions();
  const isLargeScreen = width > 768;

  const [isLangModalOpen, setIsLangModalOpen] = useState(false);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <StatusBar barStyle="default" backgroundColor={colors.appBackground} />

      <View style={styles.topBar}>
        <View style={styles.logoRow}>
          <Image source={APP_ICON} style={styles.logoIcon} resizeMode="contain" />
          <Text style={styles.logoText}>{translate("common.ui.mlohub")}</Text>
        </View>

        <TouchableOpacity
          style={styles.langPill}
          onPress={() => setIsLangModalOpen(true)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={t('changeLanguage')}
        >
          <Ionicons name="globe-outline" size={16} color={colors.text} />
          <Text style={styles.langPillText}>
            {translate("customer.profile.english", language)}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          isLargeScreen && styles.largeScreenContent,
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.heroSection}>
          <Text style={styles.welcomeTitle}>{t('heroHeading1')}</Text>
          <Text style={styles.welcomeSubtitle}>{t('heroSub')}</Text>
        </View>

        <View style={styles.ctaGroup}>
          <Button
            title={t('authContinueWithPhone')}
            onPress={() => router.push('/auth/register-customer')}
            size="lg"
            fullWidth
            icon={<Ionicons name="call-outline" size={18} color={colors.onPrimary} />}
          />

          <Button
            title={t('authSignInWithEmail')}
            onPress={() => router.push('/auth/login?mode=email' as any)}
            variant="secondary"
            size="lg"
            fullWidth
            icon={<Ionicons name="mail-outline" size={18} color={colors.text} />}
          />

          <TouchableOpacity
            style={styles.guestLink}
            onPress={() => router.replace('/(tabs)')}
            activeOpacity={0.8}
            accessibilityRole="button"
          >
            <Text style={styles.guestLinkText}>{t('authExploreAsGuest')}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.partnerCard}>
          <View style={styles.partnerRow}>
            <View style={styles.partnerIconBox}>
              <Ionicons name="storefront-outline" size={22} color={colors.primary} />
            </View>
            <View style={styles.partnerTextCol}>
              <Text style={styles.partnerQuestion}>{t('authPartnerQuestion')}</Text>
              <Text style={styles.partnerDesc}>{t('authPartnerDesc')}</Text>
              <TouchableOpacity
                style={styles.partnerLinkBtn}
                onPress={() => router.push('/partner')}
                activeOpacity={0.8}
                accessibilityRole="button"
              >
                <Text style={styles.partnerLinkText}>{t('authPartnerCta')}</Text>
                <Ionicons name="arrow-forward" size={14} color={colors.primary} />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </ScrollView>

      <LanguageModal
        visible={isLangModalOpen}
        currentLanguage={language}
        onSelectLanguage={setLanguage}
        onClose={() => setIsLangModalOpen(false)}
      />
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.appBackground,
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      backgroundColor: colors.surface,
    },
    logoRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
    },
    logoIcon: {
      width: 32,
      height: 32,
      borderRadius: Radii.sm,
    },
    logoText: {
      ...Typography.H3,
      color: colors.text,
    },
    langPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: Spacing.sm,
      paddingVertical: 6,
      borderRadius: Radii.full,
      backgroundColor: colors.surfaceMuted,
    },
    langPillText: {
      ...Typography.caption,
      fontWeight: '600',
      color: colors.text,
    },
    scrollContent: {
      padding: Spacing.lg,
      gap: Spacing.lg,
      flexGrow: 1,
      justifyContent: 'center',
    },
    largeScreenContent: {
      maxWidth: 480,
      width: '100%',
      alignSelf: 'center',
    },
    heroSection: {
      gap: Spacing.xs,
    },
    welcomeTitle: {
      ...Typography.H1,
      color: colors.text,
    },
    welcomeSubtitle: {
      ...Typography.body,
      color: colors.textSecondary,
      lineHeight: 22,
    },
    ctaGroup: {
      gap: Spacing.sm,
    },
    guestLink: {
      alignItems: 'center',
      paddingVertical: Spacing.sm,
    },
    guestLinkText: {
      ...Typography.body,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    partnerCard: {
      backgroundColor: colors.surface,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      borderWidth: 1,
      borderColor: colors.border,
      ...Shadows.sm,
    },
    partnerRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Spacing.md,
    },
    partnerIconBox: {
      width: 44,
      height: 44,
      borderRadius: Radii.md,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    partnerTextCol: {
      flex: 1,
      gap: 4,
    },
    partnerQuestion: {
      ...Typography.body,
      fontWeight: '700',
      color: colors.text,
    },
    partnerDesc: {
      ...Typography.caption,
      color: colors.textSecondary,
    },
    partnerLinkBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      marginTop: 4,
    },
    partnerLinkText: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.primary,
    },
  });
