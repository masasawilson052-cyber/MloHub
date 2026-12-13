import React, { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../theme/spacing';
import { Radii } from '../theme/radius';
import { Typography } from '../theme/typography';
import { useLanguage } from '../context/LanguageContext';
import { useNotifications } from '../context/NotificationContext';
import { useTheme } from '../context/ThemeContext';
import { ThemeColors } from '../theme/palettes';
import { translate } from '../i18n/translate';

interface HeaderProps {
  location: string;
  onOpenLocation: () => void;
  onOpenProfile: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  location,
  onOpenLocation,
  onOpenProfile,
}) => {
  const router = useRouter();
  const { t, language, toggleLanguage } = useLanguage();
  const { unreadCount } = useNotifications();
  const { width } = useWindowDimensions();
  const isDesktop = width >= 900;
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const locationLabel = location ? location.split(',')[0] : t('discoveryHeaderSelectArea');
  const langLabel = translate("customer.registercustomer.en", language);

  return (
    <View style={styles.container}>
      <View style={styles.brandRow}>
        <Image
          source={require('../assets/icon.png')}
          style={styles.logoImage}
          resizeMode="cover"
        />
        <TouchableOpacity
          style={styles.locationButton}
          onPress={onOpenLocation}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={t('discoveryHeaderTapLocation').replace('{location}', locationLabel)}
        >
          <Ionicons name="location" size={14} color={colors.primary} style={styles.locIcon} />
          <Text style={styles.locationMain} numberOfLines={1}>
            {locationLabel}
          </Text>
          <Ionicons name="chevron-down" size={13} color={colors.textSecondary} style={styles.chevron} />
        </TouchableOpacity>
      </View>

      <View style={[styles.rightRow, !isDesktop && styles.mobileRightOffset]}>
        <TouchableOpacity
          style={styles.langTogglePill}
          onPress={toggleLanguage}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={t('discoveryHeaderSwitchLanguage').replace('{lang}', langLabel)}
        >
          <Ionicons name="globe-outline" size={14} color={colors.textPrimary} />
          <Text style={styles.langText}>{langLabel}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.iconButton}
          onPress={() => router.push('/notifications')}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={t('discoveryHeaderNotifications').replace('{count}', String(unreadCount))}
        >
          <Ionicons name="notifications-outline" size={18} color={colors.textPrimary} />
          {unreadCount > 0 ? (
            <View style={styles.notifBadge}>
              <Text style={styles.notifBadgeText}>
                {unreadCount > 99 ? '99+' : String(unreadCount)}
              </Text>
            </View>
          ) : null}
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.iconButton}
          onPress={onOpenProfile}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={t('discoveryHeaderOpenProfile')}
        >
          <Ionicons name="person-outline" size={17} color={colors.textPrimary} />
        </TouchableOpacity>
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.sm + 4,
      paddingVertical: Spacing.sm + 2,
      borderBottomWidth: 1,
      backgroundColor: colors.topbarBackground,
      borderBottomColor: colors.border,
      zIndex: 10,
    },
    brandRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs + 2,
      flex: 1,
      minWidth: 0,
      marginRight: Spacing.xs + 2,
    },
    logoImage: {
      width: 32,
      height: 32,
      borderRadius: Radii.sm + 1,
      flexShrink: 0,
    },
    locationButton: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: Spacing.xs + 2,
      paddingHorizontal: Spacing.sm,
      borderRadius: Radii.full,
      borderWidth: 1,
      backgroundColor: colors.surfaceInteractive,
      borderColor: colors.border,
      flexShrink: 1,
      minWidth: 0,
    },
    locIcon: {
      marginRight: Spacing.xxs,
      flexShrink: 0,
    },
    locationMain: {
      ...Typography.bodySmall,
      color: colors.textPrimary,
      flexShrink: 1,
    },
    chevron: {
      marginLeft: Spacing.xxs,
      flexShrink: 0,
    },
    rightRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      flexShrink: 0,
    },
    mobileRightOffset: {
      marginRight: 40,
    },
    langTogglePill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xxs,
      paddingVertical: Spacing.xs + 2,
      paddingHorizontal: Spacing.sm,
      borderRadius: Radii.full,
      borderWidth: 1,
      backgroundColor: colors.surfaceInteractive,
      borderColor: colors.border,
      height: 34,
    },
    langText: {
      ...Typography.labelSmall,
      color: colors.textPrimary,
    },
    iconButton: {
      width: 34,
      height: 34,
      borderRadius: Radii.full,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      backgroundColor: colors.surfaceInteractive,
      borderColor: colors.border,
      position: 'relative',
    },
    notifBadge: {
      position: 'absolute',
      top: -3,
      right: -3,
      minWidth: 16,
      height: 16,
      borderRadius: Radii.full,
      paddingHorizontal: 3,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1.5,
      backgroundColor: colors.primary,
      borderColor: colors.topbarBackground,
    },
    notifBadgeText: {
      ...Typography.labelSmall,
      color: colors.onPrimary,
    },
  });
