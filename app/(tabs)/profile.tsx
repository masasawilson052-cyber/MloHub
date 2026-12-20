import { log } from '../../lib/log';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { Typography } from '../../theme/typography';
import React, { useState, useEffect } from 'react';
import {
  ScrollView,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Spacing, Radii } from '../../constants/theme';
import { useLanguage } from '../../context/LanguageContext';
import { getBuildInfo } from '../../lib/buildInfo';
import { getOtaAboutInfo } from '../../lib/otaUpdates';
import { useMloHubDB } from '../../context/DbContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { ConfirmSheet } from '../../components/ui/ConfirmSheet';
import { ScreenState } from '../../components/ui/ScreenState';
import { hasAdminAccess } from '../../types/auth';

import { ProfileHeader } from '../../components/profile/ProfileHeader';
import { AccountSettingsModal } from '../../components/profile/AccountSettingsModal';
import { PreferencesModal } from '../../components/profile/PreferencesModal';
import { LanguageModal } from '../../components/LanguageModal';
import { TellUsFeedbackModal } from '../../components/common/TellUsFeedbackModal';
import { SavedAddressesModal } from '../../components/profile/SavedAddressesModal';
import { SavedFavoritesModal } from '../../components/profile/SavedFavoritesModal';
import { SupportModal } from '../../components/profile/SupportModal';
import { PrivacySecurityModal } from '../../components/profile/PrivacySecurityModal';
import { InviteFriendsModal } from '../../components/profile/InviteFriendsModal';
import { useCustomerLocation } from '../../context/CustomerLocationContext';
import { useTheme } from '../../context/ThemeContext';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { authStorage } from '../../lib/authStorage';
import { isCustomerOnlyApp } from '../../lib/appVariant';

import { ThemeColors, lightColors } from '../../theme/palettes';
import { translate } from '../../i18n/translate';

export default function ProfileScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ showLanguage?: string; invite?: string; ref?: string }>();
  const { language, setLanguage, resetLanguageChoice, t } = useLanguage();
  const { width } = useWindowDimensions();
  const isLargeScreen = width > 768;

  const { logout, user: authUser, isAuthLoading } = useAuth();
  const { user: dbUser, updateUser, loading: dbLoading } = useMloHubDB();
  const { location: customerLocation } = useCustomerLocation();
  const { showToast } = useToast();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const user = authUser || dbUser;

  // Modal States
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [isPreferencesModalOpen, setIsPreferencesModalOpen] = useState(false);
  const [isLanguageModalOpen, setIsLanguageModalOpen] = useState(params.showLanguage === 'true');
  const [isTellUsOpen, setIsTellUsOpen] = useState(false);
  const [isAddressesModalOpen, setIsAddressesModalOpen] = useState(false);
  const [isFavoritesModalOpen, setIsFavoritesModalOpen] = useState(false);
  const [isSupportModalOpen, setIsSupportModalOpen] = useState(false);
  const [isPrivacyModalOpen, setIsPrivacyModalOpen] = useState(false);
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(params.invite === '1' || Boolean(params.ref));
  const [isLogoutConfirmOpen, setIsLogoutConfirmOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Profile data
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [location, setLocation] = useState(user?.location || '');
  const [preferences, setPreferences] = useState<string[]>(
    user?.dietaryPreferences || []
  );

  useEffect(() => {
    if (user) {
      if (user.fullName) setFullName(user.fullName);
      if (user.email) setEmail(user.email);
      if (user.phone) setPhone(user.phone);
      if (user.location) setLocation(user.location);
      if (user.dietaryPreferences) setPreferences(user.dietaryPreferences);
    } else {
      authStorage.getItem('@mlohub_customer_session').then((raw) => {
        if (raw) {
          try {
            const saved = JSON.parse(raw);
            const u = saved.user || saved.profile;
            if (u) {
              if (u.fullName) setFullName(u.fullName);
              if (u.email) setEmail(u.email);
              if (u.phone) setPhone(u.phone);
              if (u.location) setLocation(u.location);
              if (u.dietaryPreferences) setPreferences(u.dietaryPreferences);
            }
          } catch {}
        }
      });
    }
  }, [user]);

  const handleSaveAccount = async (data: { name: string; email: string; phone: string; location: string }) => {
    try {
      setFullName(data.name);
      setPhone(data.phone);
      setLocation(data.location);

      // Persist in local customer session
      try {
        const rawCust = await authStorage.getItem('@mlohub_customer_session');
        if (rawCust) {
          const parsed = JSON.parse(rawCust);
          if (parsed.user) {
            parsed.user.fullName = data.name;
            parsed.user.phone = data.phone;
            parsed.user.location = data.location;
          }
          if (parsed.profile) {
            parsed.profile.fullName = data.name;
            parsed.profile.phone = data.phone;
            parsed.profile.location = data.location;
          }
          await authStorage.setItem('@mlohub_customer_session', JSON.stringify(parsed));
        }
      } catch {}

      if (updateUser) {
        await updateUser({
          fullName: data.name,
          phone: data.phone,
          location: data.location,
        });
      }

      if (user?.id && isSupabaseConfigured()) {
        try {
          await supabase
            .from('profiles')
            .update({
              full_name: data.name,
              phone: data.phone,
              location: data.location,
              updated_at: new Date().toISOString(),
            })
            .eq('id', user.id);
        } catch (dbErr) {
          log.warn('[Profile] Supabase profile update notice:', dbErr);
        }
      }

      if (data.email && data.email !== email && isSupabaseConfigured()) {
        const { error: emailErr } = await supabase.auth.updateUser({ email: data.email });
        if (emailErr) {
          showToast(emailErr.message, 'warning');
        } else {
          showToast(
            translate("customer.profile.aVerificationEmailHas", language),
            'info'
          );
        }
      } else {
        setEmail(data.email);
      }

      showToast(
        translate("customer.profile.yourAccountInformationHas", language),
        'success'
      );
    } catch (err: any) {
      showToast(
        err?.message || (translate("customer.profile.failedToUpdateAccount", language)),
        'error'
      );
    }
  };

  const handleSavePreferences = async (newPrefs: string[]) => {
    try {
      setPreferences(newPrefs);
      if (updateUser) {
        await updateUser({ dietaryPreferences: newPrefs });
      }
      if (user?.id && isSupabaseConfigured()) {
        const { DietaryRepository } = require('../../repositories/dietary.repository');
        await DietaryRepository.save({
          customerId: user.id,
          preferences: newPrefs,
          allergies: [],
        });
      }
      showToast(
        translate("customer.profile.yourDietaryPreferencesHave", language),
        'success'
      );
    } catch (err: any) {
      showToast(
        err?.message || (translate("customer.profile.failedToUpdatePreferences", language)),
        'error'
      );
    }
  };

  const handleLogout = () => {
    setIsLogoutConfirmOpen(true);
  };

  const handleConfirmLogout = async () => {
    setIsLoggingOut(true);
    try {
      await logout();
      setIsLogoutConfirmOpen(false);
      router.replace('/auth');
    } catch (err: any) {
      log.error('[Profile] Sign out error:', err);
      showToast(
        err?.message || (translate("customer.profile.failedToSignOut", language)),
        'error'
      );
    } finally {
      setIsLoggingOut(false);
    }
  };

  const isAdmin = hasAdminAccess((user as any)?.role);
  const isRestaurantOwner =
    (user as any)?.role === 'RESTAURANT_OWNER' ||
    (user as any)?.roles?.includes('RESTAURANT_OWNER');

  return (
    <SafeAreaView
      style={[styles.safeArea, { backgroundColor: colors.appBackground }]}
      edges={['top']}
    >
      <ScreenState
        variant="profile"
        isLoading={(isAuthLoading || dbLoading) && !user && !fullName}
        error={profileError}
        hasData={!isAuthLoading || Boolean(user) || Boolean(fullName)}
        onRetry={() => setProfileError(null)}
        style={{ flex: 1 }}
      >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          isLargeScreen && styles.largeScreenContainer,
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Profile Header */}
        <ProfileHeader
          fullName={fullName}
          email={email}
          phone={phone}
          location={
            customerLocation.addressLine
              ? `${customerLocation.addressLine}${customerLocation.serviceAreaName ? `, ${customerLocation.serviceAreaName}` : ''}`
              : location || 'Dar es Salaam'
          }
          onEditProfile={() => setIsAccountModalOpen(true)}
          isGuest={!user && !fullName.trim() && !email.trim()}
          onSignIn={() => router.push('/auth' as any)}
        />

        {/* SECTION: GENERAL SETTINGS */}
        <View
          style={[
            styles.menuGroup,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
            },
          ]}
        >
          <Text style={[styles.groupHeading, { color: colors.textMuted }]}>{translate("common.ui.preferencesSaved")}</Text>

          <TouchableOpacity
            style={[styles.menuRow, { borderBottomColor: colors.divider }]}
            onPress={() => setIsPreferencesModalOpen(true)}
            accessible={true}
            accessibilityRole="button"
          >
            <View style={[styles.rowIconCircle, { backgroundColor: colors.primarySoft }]}>
              <Ionicons name="nutrition-outline" size={20} color={colors.primary} />
            </View>
            <View style={styles.rowTextCol}>
              <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>{translate("common.ui.dietaryPreferences")}</Text>
              <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]}>
                {preferences.join(', ') || 'None set'}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuRow, { borderBottomColor: colors.divider }]}
            onPress={() => setIsFavoritesModalOpen(true)}
            accessible={true}
            accessibilityRole="button"
          >
            <View style={[styles.rowIconCircle, { backgroundColor: colors.primarySoft }]}>
              <Ionicons name="heart-outline" size={20} color={colors.primary} />
            </View>
            <View style={styles.rowTextCol}>
              <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>{translate("common.ui.savedFavorites")}</Text>
              <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]}>{translate("common.ui.viewAndManageYourFavorite")}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuRow, { borderBottomColor: colors.divider }]}
            onPress={() => setIsAddressesModalOpen(true)}
            accessible={true}
            accessibilityRole="button"
          >
            <View style={[styles.rowIconCircle, { backgroundColor: colors.primarySoft }]}>
              <Ionicons name="location-outline" size={20} color={colors.primary} />
            </View>
            <View style={styles.rowTextCol}>
              <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>{translate("common.ui.savedDeliveryAddresses")}</Text>
              <Text
                style={[styles.rowSubtitle, { color: colors.textSecondary }]}
                numberOfLines={1}
              >
                {customerLocation.addressLine
                  ? `${customerLocation.addressLine}${customerLocation.serviceAreaName ? `, ${customerLocation.serviceAreaName}` : ''}`
                  : 'Manage delivery addresses'}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuRow, { borderBottomColor: colors.divider }]}
            onPress={() => router.push('/payments' as any)}
            accessible={true}
            accessibilityRole="button"
          >
            <View style={[styles.rowIconCircle, { backgroundColor: colors.primarySoft }]}>
              <Ionicons name="card-outline" size={20} color={colors.primary} />
            </View>
            <View style={styles.rowTextCol}>
              <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>
                {translate("customer.profile.paymentHistoryReceipts", language)}
              </Text>
              <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]}>
                {translate("customer.profile.mobileMoneyRecordsAnd", language)}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuRow, { borderBottomColor: colors.divider }]}
            onPress={() => router.push('/notifications')}
            accessible={true}
            accessibilityRole="button"
          >
            <View style={[styles.rowIconCircle, { backgroundColor: colors.primarySoft }]}>
              <Ionicons name="notifications-outline" size={20} color={colors.primary} />
            </View>
            <View style={styles.rowTextCol}>
              <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>{translate("common.ui.notifications")}</Text>
              <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]}>{translate("common.ui.orderUpdatesAndAlerts")}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuRow, { borderBottomColor: colors.borderLight }]}
            onPress={() => setIsLanguageModalOpen(true)}
            accessible={true}
            accessibilityRole="button"
          >
            <View style={[styles.rowIconCircle, { backgroundColor: colors.primarySoft }]}>
              <Ionicons name="globe-outline" size={20} color={colors.primary} />
            </View>
            <View style={styles.rowTextCol}>
              <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>{translate("common.ui.languageLugha")}</Text>
              <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]}>
                {translate("customer.profile.english", language)}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuRow, { borderBottomWidth: 0 }]}
            onPress={resetLanguageChoice}
            accessible={true}
            accessibilityRole="button"
          >
            <View style={[styles.rowIconCircle, { backgroundColor: colors.primarySoft }]}>
              <Ionicons name="refresh-outline" size={20} color={colors.primary} />
            </View>
            <View style={styles.rowTextCol}>
              <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>{t('common.firstOpenLang.resetTitle')}</Text>
              <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]}>
                {t('common.firstOpenLang.resetSubtitle')}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        </View>

        {/* SECTION: PARTNER & ADMIN WORKSPACE SHORTCUTS */}
        {!isCustomerOnlyApp() && (
        <View
          style={[
            styles.menuGroup,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
            },
          ]}
        >
          <Text style={[styles.groupHeading, { color: colors.textMuted }]}>{translate("common.ui.partnerMerchant")}</Text>

          {isRestaurantOwner ? (
            <TouchableOpacity
              style={[
                styles.menuRow,
                { borderBottomColor: colors.divider },
                !isAdmin && { borderBottomWidth: 0 },
              ]}
              onPress={() => router.push('/partner' as any)}
              accessible={true}
              accessibilityRole="button"
            >
              <View style={[styles.rowIconCircle, { backgroundColor: colors.infoSoft }]}>
                <Ionicons name="restaurant-outline" size={20} color={colors.info} />
              </View>
              <View style={styles.rowTextCol}>
                <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>{translate("common.ui.restaurantPartnerPortal")}</Text>
                <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]}>{translate("common.ui.kitchenManagementAndMenuUpdates")}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[
                styles.menuRow,
                { borderBottomColor: colors.divider },
                !isAdmin && { borderBottomWidth: 0 },
              ]}
              onPress={() => router.push('/partner' as any)}
              accessible={true}
              accessibilityRole="button"
            >
              <View style={[styles.rowIconCircle, { backgroundColor: colors.warningSoft }]}>
                <Ionicons name="storefront-outline" size={20} color={colors.warning} />
              </View>
              <View style={styles.rowTextCol}>
                <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>{translate("common.ui.partnerWithMlohub")}</Text>
                <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]}>{translate("common.ui.growYourKitchenListDishes")}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          )}

          {isAdmin && (
            <TouchableOpacity
              style={[styles.menuRow, { borderBottomWidth: 0 }]}
              onPress={() => router.push('/admin' as any)}
              accessible={true}
              accessibilityRole="button"
            >
              <View style={[styles.rowIconCircle, { backgroundColor: colors.primarySoft }]}>
                <Ionicons name="shield-checkmark-outline" size={20} color={colors.primary} />
              </View>
              <View style={styles.rowTextCol}>
                <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>{translate("common.ui.platformAdminConsole")}</Text>
                <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]}>{translate("common.ui.auditingApplicationsAndSecurity")}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          )}
        </View>
        )}

        {/* SECTION: HELP & SUPPORT */}
        <View
          style={[
            styles.menuGroup,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
            },
          ]}
        >
          <Text style={[styles.groupHeading, { color: colors.textMuted }]}>{translate("common.ui.supportAbout")}</Text>

          <TouchableOpacity
            style={[styles.menuRow, { borderBottomColor: colors.divider }]}
            onPress={() => setIsInviteModalOpen(true)}
            accessible={true}
            accessibilityRole="button"
          >
            <View style={[styles.rowIconCircle, { backgroundColor: colors.primarySoft }]}>
              <Ionicons name="gift-outline" size={20} color={colors.primary} />
            </View>
            <View style={styles.rowTextCol}>
              <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>{t('inviteFriendsTitle')}</Text>
              <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]}>{t('inviteFriendsSubtitle')}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuRow, { borderBottomColor: colors.divider }]}
            onPress={() => setIsSupportModalOpen(true)}
            accessible={true}
            accessibilityRole="button"
          >
            <View style={[styles.rowIconCircle, { backgroundColor: colors.primarySoft }]}>
              <Ionicons name="help-circle-outline" size={20} color={colors.primary} />
            </View>
            <View style={styles.rowTextCol}>
              <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>{translate("common.ui.helpCustomerSupport")}</Text>
              <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]}>{translate("common.ui.phoneWhatsappEmailDesk")}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuRow, { borderBottomColor: colors.divider }]}
            onPress={() => setIsPrivacyModalOpen(true)}
            accessible={true}
            accessibilityRole="button"
          >
            <View style={[styles.rowIconCircle, { backgroundColor: colors.primarySoft }]}>
              <Ionicons name="lock-closed-outline" size={20} color={colors.primary} />
            </View>
            <View style={styles.rowTextCol}>
              <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>{translate("common.ui.privacyDataProtection")}</Text>
              <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]}>{translate("common.ui.manageYourPrivacyAndAccount")}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuRow, { borderBottomColor: colors.divider }]}
            onPress={() => setIsTellUsOpen(true)}
            accessible={true}
            accessibilityRole="button"
          >
            <View style={[styles.rowIconCircle, { backgroundColor: colors.primarySoft }]}>
              <Ionicons name="chatbox-ellipses-outline" size={20} color={colors.primary} />
            </View>
            <View style={styles.rowTextCol}>
              <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>{t('pilotFeedback.title')}</Text>
              <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]}>{t('pilotFeedback.subtitle')}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>

          <View style={[styles.menuRow, { borderBottomWidth: 0 }]}>
            <View style={[styles.rowIconCircle, { backgroundColor: colors.surfaceInteractive }]}>
              <Ionicons name="information-circle-outline" size={20} color={colors.textMuted} />
            </View>
            <View style={styles.rowTextCol}>
              <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>{translate("common.ui.aboutMlohub")}</Text>
              {(() => {
                const about = getOtaAboutInfo();
                return (
                  <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]}>
                    {translate("about.summary", language, {
                      appVersion: about.appVersion,
                      runtimeVersion: about.runtimeVersion,
                      channel: about.channel,
                      updateId: about.updateId.slice(0, 8),
                    })}
                  </Text>
                );
              })()}
            </View>
          </View>
        </View>

        {/* SIGN OUT / SIGN IN BUTTON */}
        {!user && !fullName.trim() && !email.trim() ? (
          <TouchableOpacity
            style={[
              styles.logoutBtn,
              {
                backgroundColor: colors.primarySoft,
                borderColor: colors.primary,
              },
            ]}
            onPress={() => router.push('/auth' as any)}
            activeOpacity={0.8}
            accessible={true}
            accessibilityRole="button"
          >
            <Ionicons
              name="log-in-outline"
              size={20}
              color={colors.primary}
              style={{ marginRight: 8 }}
            />
            <Text style={[styles.logoutBtnText, { color: colors.primary }]}>
              {translate("customer.profile.signInOrRegister", language)}
            </Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={[
              styles.logoutBtn,
              {
                backgroundColor: colors.dangerSoft,
                borderColor: colors.danger,
              },
            ]}
            onPress={handleLogout}
            activeOpacity={0.8}
            accessible={true}
            accessibilityRole="button"
          >
            <Ionicons
              name="log-out-outline"
              size={20}
              color={colors.danger}
              style={{ marginRight: 8 }}
            />
            <Text style={[styles.logoutBtnText, { color: colors.danger }]}>
              {translate("customer.profile.signOut", language)}
            </Text>
          </TouchableOpacity>
        )}

        <Text
          style={{
            textAlign: 'center',
            fontSize: Typography.caption.fontSize,
            color: colors.textMuted,
            marginBottom: Spacing.xl,
          }}
        >
          {`Version ${getBuildInfo().commit}`}
        </Text>
      </ScrollView>
      </ScreenState>

      <ConfirmSheet
        visible={isLogoutConfirmOpen}
        title={translate("customer.profile.signOut2", language)}
        message={
          translate("customer.profile.areYouSureYou", language)
        }
        confirmLabel={translate("customer.profile.signOut3", language)}
        cancelLabel={translate("customer.profile.cancel", language)}
        confirmVariant="danger"
        isLoading={isLoggingOut}
        onConfirm={handleConfirmLogout}
        onCancel={() => setIsLogoutConfirmOpen(false)}
      />

      {/* Modals */}
      <SavedAddressesModal
        visible={isAddressesModalOpen}
        onClose={() => setIsAddressesModalOpen(false)}
      />

      <SavedFavoritesModal
        visible={isFavoritesModalOpen}
        onClose={() => setIsFavoritesModalOpen(false)}
      />

      <SupportModal
        visible={isSupportModalOpen}
        onClose={() => setIsSupportModalOpen(false)}
      />

      <PrivacySecurityModal
        visible={isPrivacyModalOpen}
        onClose={() => setIsPrivacyModalOpen(false)}
      />

      <AccountSettingsModal
        visible={isAccountModalOpen}
        onClose={() => setIsAccountModalOpen(false)}
        initialName={fullName}
        initialEmail={email}
        initialPhone={phone}
        initialLocation={
          customerLocation.addressLine
            ? `${customerLocation.addressLine}${customerLocation.serviceAreaName ? `, ${customerLocation.serviceAreaName}` : ''}`
            : location
        }
        onOpenManageAddresses={() => setIsAddressesModalOpen(true)}
        onSave={handleSaveAccount}
      />

      <PreferencesModal
        visible={isPreferencesModalOpen}
        onClose={() => setIsPreferencesModalOpen(false)}
        initialPreferences={preferences}
        onSave={handleSavePreferences}
      />

      <LanguageModal
        visible={isLanguageModalOpen}
        currentLanguage={language}
        onSelectLanguage={setLanguage}
        onClose={() => setIsLanguageModalOpen(false)}
      />
      <TellUsFeedbackModal visible={isTellUsOpen} onClose={() => setIsTellUsOpen(false)} />

      <InviteFriendsModal
        visible={isInviteModalOpen}
        onClose={() => setIsInviteModalOpen(false)}
        initialRefCode={typeof params.ref === 'string' ? params.ref : null}
      />
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.md,
    paddingTop: 52,
    paddingBottom: 100,
  },
  largeScreenContainer: {
    maxWidth: 700,
    width: '100%',
    alignSelf: 'center',
    paddingTop: Spacing.md,
  },
  menuGroup: {
    borderRadius: 14,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderWidth: 1,
    marginBottom: Spacing.md,
  },
  groupHeading: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: Spacing.xs,
    marginBottom: Spacing.xs,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  rowIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.md,
  },
  rowTextCol: {
    flex: 1,
  },
  rowTitle: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '600',
  },
  rowSubtitle: {
    fontSize: Typography.caption.fontSize,
    marginTop: 1,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: Radii.md,
    paddingVertical: 14,
    marginTop: Spacing.sm,
    marginBottom: Spacing.xl,
  },
  logoutBtnText: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
  },
});
