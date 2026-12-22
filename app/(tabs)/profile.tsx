import React, { useEffect, useState } from 'react';
import {
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useTabBarInset } from '../../components/navigation/useTabBarInset';
import { AppPreferencesSection } from '../../components/profile/AppPreferencesSection';
import { ProfileGroup, ProfileGroupRowItem } from '../../components/profile/ProfileGroup';
import { ProfileHeaderCard, SignedOutProfileCard } from '../../components/profile/ProfileHeaderCard';
import {
  buildAddressesSummary,
  buildFavouritesSummary,
  buildNotificationSummary,
  buildPaymentNumbersSummary,
} from '../../components/profile/profileHelpers';
import { ConfirmSheet } from '../../components/ui/ConfirmSheet';
import { DESKTOP_MIN_WIDTH } from '../../constants/layout';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { hasAdminAccess } from '../../db/types';
import { CustomerAddressesRepository } from '../../repositories/customerAddresses.repository';
import { FavouritesRepository } from '../../repositories/favourites.repository';
import { PaymentNumbersRepository } from '../../repositories/paymentNumbers.repository';
import { PlatformSwitchesRepository } from '../../repositories/platformSwitches.repository';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';

export default function ProfileScreen() {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { user, isAuthenticated, logout } = useAuth();
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_MIN_WIDTH;
  const tabBarInset = useTabBarInset();
  const router = useRouter();

  const [favSummary, setFavSummary] = useState(t('profileRowFavouritesEmpty'));
  const [addrSummary, setAddrSummary] = useState(t('profileRowAddressesEmpty'));
  const [paySummary, setPaySummary] = useState(t('profileRowPaymentNumbersEmpty'));
  const [customMealsEnabled, setCustomMealsEnabled] = useState(false);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);

  const version = Constants.expoConfig?.version || '2.0.0';
  const notifSummary = buildNotificationSummary(true, true, t);

  useEffect(() => {
    PlatformSwitchesRepository.getPublicSwitches()
      .then((sw) => {
        setCustomMealsEnabled(Boolean((sw as any)?.customMealsEnabled));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !user?.id) return;
    FavouritesRepository.getMyFavourites()
      .then((res) =>
        setFavSummary(buildFavouritesSummary(res.restaurants.length, res.dishes.length, t))
      )
      .catch(() => {});
    CustomerAddressesRepository.list(user.id)
      .then((list) => setAddrSummary(buildAddressesSummary(list, t)))
      .catch(() => {});
    PaymentNumbersRepository.list()
      .then((list) => setPaySummary(buildPaymentNumbersSummary(list, t)))
      .catch(() => {});
  }, [isAuthenticated, user?.id, t]);

  const handleInvite = async () => {
    await Share.share({
      message: 'Order local meals on MloHub: https://mlohub.co.tz',
    }).catch(() => {});
  };

  const foodRows: ProfileGroupRowItem[] = [
    {
      key: 'favourites',
      icon: 'heart',
      title: t('profileRowFavourites'),
      subtitle: favSummary,
      onPress: () => router.push('/favourites' as any),
    },
    {
      key: 'addresses',
      icon: 'pin',
      title: t('profileRowAddresses'),
      subtitle: addrSummary,
      onPress: () => router.push('/profile/addresses' as any),
    },
    {
      key: 'payment-numbers',
      icon: 'wallet',
      title: t('profileRowPaymentNumbers'),
      subtitle: paySummary,
      onPress: () => router.push('/profile/payment-numbers' as any),
    },
    {
      key: 'receipts',
      icon: 'orders',
      title: t('profileRowReceipts'),
      subtitle: t('profileRowReceiptsSub'),
      onPress: () => router.push('/payments'),
    },
  ];
  if (customMealsEnabled) {
    foodRows.push({
      key: 'custom-meals',
      icon: 'sparkles',
      title: t('profileRowCustomMeals'),
      subtitle: t('profileRowCustomMealsSub'),
      onPress: () => router.push('/(tabs)/custom'),
    });
  }

  const helpLegalRows: ProfileGroupRowItem[] = [
    {
      key: 'help',
      icon: 'help',
      title: t('profileRowHelp'),
      subtitle: t('profileRowHelpSub'),
      onPress: () => router.push('/profile/help' as any),
    },
    ...(isAuthenticated
      ? [
          {
            key: 'privacy',
            icon: 'shield' as const,
            title: t('profileRowPrivacy'),
            subtitle: t('profileRowPrivacySub'),
            onPress: () => router.push('/profile/privacy' as any),
          },
        ]
      : []),
    {
      key: 'invite',
      icon: 'share',
      title: t('profileRowInvite'),
      subtitle: t('profileRowInviteSub'),
      onPress: () => void handleInvite(),
    },
    {
      key: 'about',
      icon: 'info',
      title: t('profileRowAbout'),
      subtitle: t('profileRowAboutSub', { version }),
      onPress: () => router.push('/profile/about' as any),
    },
  ];

  const isAdmin = Boolean(user && hasAdminAccess(user));

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.appBackground }]} edges={['top']}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: tabBarInset + Spacing.xl },
        ]}
      >
        <View style={[styles.inner, isDesktop ? styles.innerDesktop : null]}>
          <View style={isDesktop ? styles.leftPane : styles.fullCol}>
            {isAuthenticated && user ? (
              <ProfileHeaderCard
                name={user.fullName}
                phone={user.phone}
                isPhoneVerified={Boolean(user.isPhoneVerified)}
                onEdit={() => router.push('/profile/edit' as any)}
              />
            ) : (
              <SignedOutProfileCard onContinue={() => router.push('/auth/login')} />
            )}

            {isAuthenticated ? (
              <ProfileGroup title={t('profileSectionFood')} rows={foodRows} />
            ) : null}
          </View>

          <View style={isDesktop ? styles.rightPane : styles.fullCol}>
            <View style={styles.sectionBlock}>
              <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
                {t('profileSectionApp')}
              </Text>
              <AppPreferencesSection />
              {isAuthenticated ? (
                <ProfileGroup
                  rows={[
                    {
                      key: 'notifications',
                      icon: 'bell',
                      title: t('profileRowNotifications'),
                      subtitle: notifSummary,
                      onPress: () => router.push('/notifications/settings'),
                    },
                  ]}
                />
              ) : null}
            </View>

            <ProfileGroup title={t('profileSectionHelpLegal')} rows={helpLegalRows} />

            <ProfileGroup
              rows={[
                {
                  key: 'partner',
                  icon: 'store',
                  title: t('profilePartnerTitle'),
                  subtitle: t('profilePartnerSub'),
                  onPress: () => router.push('/partner'),
                },
                ...(isAdmin
                  ? [
                      {
                        key: 'admin',
                        icon: 'shield' as const,
                        title: t('profileAdminRow'),
                        subtitle: t('profileAdminSub'),
                        onPress: () => router.push('/admin'),
                      },
                    ]
                  : []),
              ]}
            />

            {isAuthenticated ? (
              <TouchableOpacity
                onPress={() => setSignOutConfirmOpen(true)}
                style={[styles.signOutBtn, { borderColor: colors.error }]}
                accessibilityRole="button"
              >
                <Text style={[styles.signOutText, { color: colors.error }]}>
                  {t('profileSignOutBtn')}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </ScrollView>

      <ConfirmSheet
        visible={signOutConfirmOpen}
        onCancel={() => setSignOutConfirmOpen(false)}
        onConfirm={() => {
          setSignOutConfirmOpen(false);
          void logout();
        }}
        title={t('profileSignOutConfirmTitle')}
        message={t('profileSignOutConfirmBody')}
        confirmLabel={t('profileSignOutBtn')}
        confirmVariant="danger"
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scrollContent: { padding: Spacing.md },
  inner: { width: '100%', gap: Spacing.lg },
  innerDesktop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    maxWidth: 1120,
    alignSelf: 'center',
  },
  leftPane: { width: 320, gap: Spacing.lg },
  rightPane: { flex: 1, gap: Spacing.lg },
  fullCol: { gap: Spacing.lg },
  sectionBlock: { gap: Spacing.sm },
  sectionTitle: { ...Typography.label, paddingHorizontal: Spacing.xs },
  signOutBtn: {
    borderRadius: Radii.md,
    borderWidth: 1,
    paddingVertical: Spacing.md,
    alignItems: 'center',
  },
  signOutText: { ...Typography.label },
});
