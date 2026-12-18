import { useThemedStyles } from '../../hooks/useThemedStyles';
import { Typography } from '../../theme/typography';
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { isPartnerOnlyApp } from '../../lib/appVariant';
import { UserRole } from '../../types/auth';
import { ApplicationRepository } from '../../repositories/applications.repository';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';

export default function PartnerIndexRoute() {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const {
    isAuthenticated,
    isAuthLoading,
    currentRole,
    activeWorkspace,
    user,
    memberships,
    activeRestaurant,
    switchWorkspace,
    refreshProfile,
    logout,
  } = useAuth();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isCancelled = false;

    const resolveAndNavigate = async () => {
      if (isAuthLoading) return;

      if (!isAuthenticated) {
        router.replace('/auth/login?type=restaurant');
        return;
      }

      if (refreshProfile) {
        try {
          await refreshProfile();
        } catch {}
      }

      const restaurantId =
        user?.activeRestaurantId ||
        (user as any)?.restaurantId ||
        activeRestaurant?.id ||
        memberships?.[0]?.restaurantId;

      const isRestaurantMember =
        currentRole === UserRole.RESTAURANT_OWNER ||
        currentRole === UserRole.RESTAURANT_STAFF ||
        user?.role === UserRole.RESTAURANT_OWNER ||
        user?.activeRole === UserRole.RESTAURANT_OWNER ||
        (Array.isArray(user?.roles) &&
          (user.roles.includes(UserRole.RESTAURANT_OWNER) ||
            user.roles.includes(UserRole.RESTAURANT_STAFF))) ||
        (memberships && memberships.length > 0) ||
        Boolean(restaurantId);

      if (isRestaurantMember) {
        if (activeWorkspace !== 'RESTAURANT_OWNER' && switchWorkspace) {
          try {
            await switchWorkspace('RESTAURANT_OWNER', restaurantId);
          } catch (err: any) {
            if (!isCancelled) {
              setError(err?.message || t('portalErrorTitle'));
            }
            return;
          }
        }
        if (!isCancelled) {
          router.replace('/restaurant-portal');
        }
        return;
      }

      try {
        const myApps = await ApplicationRepository.listMine(user?.email);
        const approved = myApps.find((a) => a.status === 'APPROVED');
        if (approved) {
          const targetId = approved.restaurantId || restaurantId;
          if (activeWorkspace !== 'RESTAURANT_OWNER' && switchWorkspace) {
            try {
              await switchWorkspace('RESTAURANT_OWNER', targetId);
            } catch {}
          }
          if (!isCancelled) {
            router.replace('/restaurant-portal');
            return;
          }
        }

        const activeApp = myApps.find((a) =>
          ['DRAFT', 'SUBMITTED', 'PENDING', 'UNDER_REVIEW', 'CHANGES_REQUESTED', 'REJECTED'].includes(
            a.status
          )
        );
        if (activeApp && !isCancelled) {
          router.replace('/partner/application' as any);
          return;
        }
      } catch {}

      if (!isCancelled) {
        router.replace('/auth/register-restaurant');
      }
    };

    resolveAndNavigate();
    return () => {
      isCancelled = true;
    };
  }, [
    isAuthenticated,
    isAuthLoading,
    currentRole,
    activeWorkspace,
    user,
    switchWorkspace,
    refreshProfile,
  ]);

  if (error) {
    return (
      <View style={styles.container}>
        <Ionicons name="alert-circle" size={48} color={colors.danger} />
        <Text style={styles.errorTitle}>{t('portalErrorTitle')}</Text>
        <Text style={styles.errorSub}>{error}</Text>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={async () => {
            if (isPartnerOnlyApp()) {
              await logout();
              router.replace('/auth/login?type=restaurant');
              return;
            }
            router.replace('/');
          }}
        >
          <Text style={styles.backBtnText}>
            {isPartnerOnlyApp() ? t('signupSignInBtn') : t('appStatusBackHomeBtn')}
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ActivityIndicator size="large" color={colors.primary} />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: colors.appBackground,
      padding: 24,
    },
    errorTitle: {
      fontSize: Typography.heading.fontSize,
      fontWeight: '800',
      color: colors.textPrimary,
      marginTop: 12,
      textAlign: 'center',
    },
    errorSub: {
      fontSize: Typography.bodySmall.fontSize,
      color: colors.textSecondary,
      textAlign: 'center',
      marginTop: 8,
      maxWidth: 360,
    },
    backBtn: {
      marginTop: 20,
      backgroundColor: colors.primary,
      paddingHorizontal: 22,
      paddingVertical: 12,
      borderRadius: 12,
    },
    backBtnText: {
      color: colors.onPrimary,
      fontWeight: '800',
      fontSize: Typography.bodySmall.fontSize,
    },
  });
