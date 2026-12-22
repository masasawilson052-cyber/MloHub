import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useNotifications } from '../../context/NotificationContext';
import { useAuth } from '../../context/AuthContext';
import { Icon } from '../ui';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';

export interface HomeTopBarProps {
  addressLabel: string;
  onPressAddress: () => void;
  onPressProfile: () => void;
}

function getInitials(name?: string | null): string {
  const clean = (name || '').trim();
  if (!clean) return 'M';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export const HomeTopBar: React.FC<HomeTopBarProps> = ({
  addressLabel,
  onPressAddress,
  onPressProfile,
}) => {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const { t } = useLanguage();
  const { unreadCount } = useNotifications();
  const { user } = useAuth();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const initials = getInitials((user as any)?.fullName || (user as any)?.name || user?.email);

  return (
    <View style={styles.container}>
      <TouchableOpacity
        style={styles.addressBtn}
        onPress={onPressAddress}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel={`${t('homeDeliverTo')}: ${addressLabel}`}
      >
        <Text style={styles.deliverTo}>{t('homeDeliverTo')}</Text>
        <View style={styles.addressRow}>
          <Text style={styles.addressText} numberOfLines={1}>
            {addressLabel}
          </Text>
          <Icon name="chevronDown" size={18} color={colors.textPrimary} />
        </View>
      </TouchableOpacity>

      <View style={styles.actions}>
        <TouchableOpacity
          style={styles.bellBtn}
          onPress={() => router.push('/notifications' as any)}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={t('discoveryHeaderNotifications').replace('{count}', String(unreadCount))}
        >
          <Icon name="bell" size={20} color={colors.textPrimary} />
          {unreadCount > 0 ? <View style={styles.unreadDot} /> : null}
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.avatarBtn}
          onPress={onPressProfile}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={t('discoveryHeaderOpenProfile')}
        >
          <Text style={styles.avatarText}>{initials}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    container: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.sm,
      paddingBottom: Spacing.xs,
      gap: Spacing.sm,
    },
    addressBtn: {
      flex: 1,
      minWidth: 0,
    },
    deliverTo: {
      ...Typography.caption,
      color: colors.textMuted,
      fontWeight: '600',
    },
    addressRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      marginTop: 1,
    },
    addressText: {
      ...Typography.title,
      fontWeight: '800',
      color: colors.textPrimary,
      flexShrink: 1,
    },
    actions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
    },
    bellBtn: {
      width: 40,
      height: 40,
      borderRadius: Radii.full,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
    },
    unreadDot: {
      position: 'absolute',
      top: 8,
      right: 9,
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.primary,
    },
    avatarBtn: {
      width: 40,
      height: 40,
      borderRadius: Radii.full,
      backgroundColor: isDark ? colors.surfaceElevated : colors.textPrimary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: {
      ...Typography.label,
      color: isDark ? colors.textPrimary : colors.white,
      fontWeight: '800',
    },
  });
