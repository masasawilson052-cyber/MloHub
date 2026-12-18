import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { RestaurantEntity } from '../../types/entities';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { useLanguage } from '../../context/LanguageContext';
import { useNotifications } from '../../context/NotificationContext';
import { ThemeQuickSwitcher } from '../theme/ThemeQuickSwitcher';
import { ThemeColors } from '../../theme/palettes';
import { translate } from '../../i18n/translate';

export type RealtimeStatus = 'LIVE' | 'CONNECTING' | 'RECONNECTING' | 'OFFLINE';

export interface RestaurantPortalHeaderProps {
  restaurant: RestaurantEntity;
  userRoleLabel: string;
  realtimeStatus: RealtimeStatus;
  onRefresh: () => void;
  onLogout: () => void;
  onToggleMobileNav?: () => void;
  branches?: { id: string; name: string; ward?: string | null; district?: string | null }[];
  activeBranchId?: string;
  onSelectBranch?: (branchId: string) => void;
  isShiftActive?: boolean;
  kitchenOnline?: boolean;
  onEndShift?: () => void;
  language?: 'en' | 'sw';
}

export const RestaurantPortalHeader: React.FC<RestaurantPortalHeaderProps> = ({
  restaurant,
  userRoleLabel,
  realtimeStatus,
  onRefresh,
  onLogout,
  branches = [],
  activeBranchId,
  onSelectBranch,
  isShiftActive = false,
  kitchenOnline = false,
  onEndShift,
  language = 'en',
}) => {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { t } = useLanguage();
  const { unreadCount } = useNotifications();
  const [menuOpen, setMenuOpen] = useState(false);

  const isAllBranches = activeBranchId === '' && branches.length > 1;
  const activeBranch = branches.find((b) => b.id === activeBranchId);
  // Area label strictly from the active branch (ward -> district -> name), fallback to restaurant area
  const branchAreaLabel = isAllBranches
    ? translate('portal.header.allBranches', language)
    : activeBranch?.ward ||
      activeBranch?.district ||
      activeBranch?.name ||
      restaurant.neighborhood ||
      restaurant.regionCity ||
      'No branch selected';

  const statusTone =
    realtimeStatus === 'LIVE'
      ? { bg: colors.successSoft, dot: colors.success, text: colors.success, label: t('portalStatusLive') }
      : realtimeStatus === 'CONNECTING'
      ? { bg: colors.infoSoft, dot: colors.info, text: colors.info, label: t('portalStatusConnecting') }
      : realtimeStatus === 'RECONNECTING'
      ? { bg: colors.warningSoft, dot: colors.warning, text: colors.warning, label: t('portalStatusReconnecting') }
      : { bg: colors.dangerSoft, dot: colors.danger, text: colors.danger, label: t('portalStatusOffline') };

  const handleCycleBranch = () => {
    if (branches.length > 1 && onSelectBranch) {
      const canChooseAll = userRoleLabel === 'OWNER' || userRoleLabel === 'ADMIN';
      const ids = canChooseAll ? ['', ...branches.map((b) => b.id)] : branches.map((b) => b.id);
      const idx = ids.indexOf(activeBranchId ?? '');
      const next = ids[(idx + 1) % ids.length];
      onSelectBranch(next);
    }
    setMenuOpen(false);
  };

  return (
    <View style={styles.headerContainer}>
      {/* Left: Restaurant & Branch area — flex: 1 with minWidth: 0 so 360px never overflows */}
      <View style={styles.leftCluster}>
        <View style={styles.brandIconWrap}>
          <Ionicons name="restaurant-outline" size={18} color={colors.primary} />
        </View>
        <View style={styles.nameBlock}>
          <Text style={styles.restaurantName} numberOfLines={1}>
            {restaurant.name}
          </Text>
          <Text style={styles.branchAreaText} numberOfLines={1}>
            {branchAreaLabel}
            {kitchenOnline || isShiftActive ? ` • ${translate('portal.header.kitchenOnline', language)}` : ''}
          </Text>
        </View>
      </View>

      {/* Right: Live status pill, Shift button, Notifications, Overflow menu (Refresh + Logout) */}
      <View style={styles.rightCluster}>
        <View
          style={[styles.statusPill, { backgroundColor: statusTone.bg }]}
          accessibilityLabel={statusTone.label}
        >
          <View style={[styles.statusDot, { backgroundColor: statusTone.dot }]} />
          <Text style={[styles.statusText, { color: statusTone.text }]} numberOfLines={1}>
            {statusTone.label}
          </Text>
        </View>

        {isShiftActive && onEndShift ? (
          <TouchableOpacity
            style={styles.shiftPill}
            onPress={onEndShift}
            accessibilityRole="button"
            accessibilityLabel={translate('portal.header.endShift', language)}
          >
            <Ionicons name="radio-button-on" size={12} color={colors.success} />
            <Text style={styles.shiftText} numberOfLines={1}>
              {translate('portal.header.shiftActive', language)}
            </Text>
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity
          style={styles.iconBtn}
          onPress={() => router.push('/notifications' as any)}
          accessibilityRole="button"
          accessibilityLabel={t('notifications')}
        >
          <Ionicons name="notifications-outline" size={20} color={colors.textPrimary} />
          {unreadCount > 0 ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
            </View>
          ) : null}
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.iconBtn}
          onPress={() => setMenuOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={translate('common.moreOptions', language)}
        >
          <Ionicons name="ellipsis-vertical" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
      </View>

      {/* Overflow Menu: Refresh, Branch switcher, Theme, Log out */}
      <Modal
        visible={menuOpen}
        transparent
        animationType="none"
        onRequestClose={() => setMenuOpen(false)}
      >
        <TouchableOpacity
          style={styles.menuBackdrop}
          activeOpacity={1}
          onPress={() => setMenuOpen(false)}
          accessibilityRole="button"
          accessibilityLabel={translate('common.cancel', language)}
        >
          <View style={styles.menuCard} onStartShouldSetResponder={() => true}>
            <TouchableOpacity
              style={styles.menuRow}
              onPress={() => {
                setMenuOpen(false);
                onRefresh();
              }}
              accessibilityRole="button"
              accessibilityLabel={translate('portal.header.refresh', language)}
            >
              <Ionicons name="refresh-outline" size={18} color={colors.textPrimary} />
              <Text style={styles.menuRowText}>{translate('portal.header.refresh', language)}</Text>
            </TouchableOpacity>

            {branches.length > 1 && onSelectBranch ? (
              <TouchableOpacity
                style={styles.menuRow}
                onPress={handleCycleBranch}
                accessibilityRole="button"
                accessibilityLabel={translate('portal.header.switchBranch', language)}
              >
                <Ionicons name="storefront-outline" size={18} color={colors.primary} />
                <Text style={styles.menuRowText}>
                  {translate('portal.header.switchBranch', language)} ({branchAreaLabel})
                </Text>
              </TouchableOpacity>
            ) : null}

            <View style={styles.menuThemeRow}>
              <ThemeQuickSwitcher compact />
            </View>

            <TouchableOpacity
              style={[styles.menuRow, styles.menuRowDanger]}
              onPress={() => {
                setMenuOpen(false);
                onLogout();
              }}
              accessibilityRole="button"
              accessibilityLabel={translate('portal.header.logout', language)}
            >
              <Ionicons name="log-out-outline" size={18} color={colors.danger} />
              <Text style={[styles.menuRowText, { color: colors.danger }]}>
                {translate('portal.header.logout', language)}
              </Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    headerContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      backgroundColor: colors.topbarBackground,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      gap: Spacing.xs,
    },
    leftCluster: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
    },
    brandIconWrap: {
      width: 34,
      height: 34,
      borderRadius: Radii.md,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    nameBlock: {
      flex: 1,
      minWidth: 0,
    },
    restaurantName: {
      ...Typography.label,
      color: colors.textPrimary,
      fontWeight: '700',
    },
    branchAreaText: {
      ...Typography.caption,
      color: colors.textMuted,
    },
    rightCluster: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      flexShrink: 0,
    },
    statusPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: Spacing.sm,
      paddingVertical: 6,
      borderRadius: Radii.full,
    },
    statusDot: {
      width: 7,
      height: 7,
      borderRadius: Radii.full,
    },
    statusText: {
      ...Typography.caption,
      fontWeight: '700',
    },
    shiftPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: Spacing.sm,
      paddingVertical: 6,
      borderRadius: Radii.full,
      backgroundColor: colors.successSoft,
    },
    shiftText: {
      ...Typography.caption,
      color: colors.success,
      fontWeight: '700',
    },
    iconBtn: {
      width: 40,
      height: 40,
      borderRadius: Radii.full,
      backgroundColor: colors.surfaceInteractive,
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
    },
    badge: {
      position: 'absolute',
      top: 4,
      right: 4,
      minWidth: 16,
      height: 16,
      borderRadius: Radii.full,
      backgroundColor: colors.danger,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 3,
    },
    badgeText: {
      ...Typography.caption,
      color: colors.onPrimary,
      fontWeight: '700',
    },
    menuBackdrop: {
      flex: 1,
      backgroundColor: colors.modalBackdrop,
      justifyContent: 'flex-start',
      alignItems: 'flex-end',
      paddingTop: 56,
      paddingRight: Spacing.md,
    },
    menuCard: {
      width: 220,
      backgroundColor: colors.surfaceRaised,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.xs,
      gap: Spacing.xxs,
    },
    menuRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      borderRadius: Radii.md,
      minHeight: 44,
    },
    menuRowDanger: {
      borderTopWidth: 1,
      borderTopColor: colors.divider,
      marginTop: Spacing.xxs,
    },
    menuRowText: {
      ...Typography.bodySmall,
      color: colors.textPrimary,
      fontWeight: '600',
    },
    menuThemeRow: {
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.xs,
    },
  });
