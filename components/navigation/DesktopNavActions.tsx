import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { useCustomerLocation } from '../../context/CustomerLocationContext';
import { useLanguage } from '../../context/LanguageContext';
import { useNotifications } from '../../context/NotificationContext';
import { useTheme } from '../../context/ThemeContext';
import { translate } from '../../i18n/translate';
import { log } from '../../lib/log';
import { BrandTokens } from '../../theme/tokens';
import { Radii } from '../../theme/radius';
import { Shadows } from '../../theme/shadows';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { formatTzs } from '../../utils/formatters';
import { Icon } from '../ui/Icon';

export interface DesktopNavActionsProps {
  onOpenCart?: () => void;
}

export const DesktopNavActions: React.FC<DesktopNavActionsProps> = ({ onOpenCart }) => {
  const router = useRouter();
  const { t, language } = useLanguage();
  const { user, isAuthenticated, logout } = useAuth();
  const { totalItems, subtotalTzs, setIsCartOpen } = useCart();
  const { unreadCount } = useNotifications();
  const { location, openLocationSelector } = useCustomerLocation();
  const { colors } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);

  const areaLabel = location?.serviceAreaName || location?.addressLine || t('selectArea');

  const handleLogout = async () => {
    setMenuOpen(false);
    const title = translate('common.customerDesktopNav.signOut', language);
    const message = translate('common.customerDesktopNav.areYouSureYou', language);
    const confirmed =
      typeof window !== 'undefined' && typeof window.confirm === 'function'
        ? window.confirm(`${title}\n\n${message}`)
        : true;
    if (!confirmed) return;
    try {
      await logout();
      router.replace('/auth');
    } catch (err) {
      log.error('[DesktopNavActions] Logout error:', err);
    }
  };

  return (
    <View style={styles.row}>
      <TouchableOpacity
        style={[
          styles.addressChip,
          { backgroundColor: colors.surfaceInteractive, borderColor: colors.border },
        ]}
        onPress={openLocationSelector}
        accessibilityRole="button"
        accessibilityLabel={areaLabel}
      >
        <Icon name="pin" size={15} color={colors.primary} />
        <Text style={[styles.addressText, { color: colors.textPrimary }]} numberOfLines={1}>
          {areaLabel}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={[
          styles.bellBtn,
          { backgroundColor: colors.surfaceInteractive, borderColor: colors.border },
        ]}
        onPress={() => router.push('/notifications')}
        accessibilityRole="button"
        accessibilityLabel={`${t('notifications')} (${unreadCount})`}
      >
        <Icon
          name="bell"
          size={18}
          color={unreadCount > 0 ? colors.primary : colors.textPrimary}
        />
        {unreadCount > 0 ? (
          <View style={[styles.bellBadge, { backgroundColor: BrandTokens.orange600 }]}>
            <Text style={[styles.bellBadgeText, { color: colors.white }]}>
              {unreadCount > 99 ? '99+' : String(unreadCount)}
            </Text>
          </View>
        ) : null}
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.cartChip, { backgroundColor: BrandTokens.orange600 }]}
        onPress={() => (onOpenCart ? onOpenCart() : setIsCartOpen(true))}
        accessibilityRole="button"
        accessibilityLabel={`${t('cartViewOrder')} (${totalItems})`}
      >
        <Icon name="cart" size={16} color={colors.white} />
        <Text style={[styles.cartChipText, { color: colors.white }]} numberOfLines={1}>
          {totalItems > 0 ? `${totalItems} · ${formatTzs(subtotalTzs)}` : formatTzs(0)}
        </Text>
      </TouchableOpacity>

      {isAuthenticated ? (
        <View style={styles.avatarWrap}>
          <TouchableOpacity
            style={[styles.avatarBtn, { backgroundColor: colors.primarySoft }]}
            onPress={() => setMenuOpen((prev) => !prev)}
            accessibilityRole="button"
            accessibilityLabel={t('tabProfile')}
          >
            <Text style={[styles.avatarInitial, { color: colors.primary }]}>
              {(user?.fullName || user?.email || 'U').charAt(0).toUpperCase()}
            </Text>
          </TouchableOpacity>
          {menuOpen ? (
            <View
              style={[
                styles.dropdown,
                { backgroundColor: colors.card, borderColor: colors.border },
                Shadows.md,
              ]}
            >
              <Pressable
                style={styles.dropdownItem}
                onPress={() => {
                  setMenuOpen(false);
                  router.push('/(tabs)/profile');
                }}
              >
                <Icon name="user" size={16} color={colors.textPrimary} />
                <Text style={[styles.dropdownText, { color: colors.textPrimary }]}>
                  {t('tabProfile')}
                </Text>
              </Pressable>
              <Pressable style={styles.dropdownItem} onPress={handleLogout}>
                <Icon name="close" size={16} color={colors.danger} />
                <Text style={[styles.dropdownText, { color: colors.danger }]}>
                  {translate('common.customerDesktopNav.signOut2', language)}
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : (
        <TouchableOpacity
          style={[styles.signInBtn, { backgroundColor: BrandTokens.orange600 }]}
          onPress={() => router.push('/auth/login?type=customer')}
          accessibilityRole="button"
        >
          <Text style={[styles.signInText, { color: colors.white }]}>
            {translate('common.ui.signIn2', language)}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    position: 'relative',
  },
  addressChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.sm,
    height: 36,
    maxWidth: 160,
    borderRadius: Radii.full,
    borderWidth: 1,
  },
  addressText: {
    ...Typography.caption,
    fontWeight: '600',
  },
  bellBtn: {
    width: 36,
    height: 36,
    borderRadius: Radii.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bellBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadgeText: {
    ...Typography.caption,
    fontWeight: '800',
  },
  cartChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    height: 36,
    borderRadius: Radii.full,
  },
  cartChipText: {
    ...Typography.caption,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  avatarWrap: {
    position: 'relative',
  },
  avatarBtn: {
    width: 36,
    height: 36,
    borderRadius: Radii.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: {
    ...Typography.bodyMedium,
    fontWeight: '700',
  },
  dropdown: {
    position: 'absolute',
    top: 44,
    right: 0,
    minWidth: 160,
    borderRadius: Radii.md,
    borderWidth: 1,
    padding: Spacing.xs,
    zIndex: 100,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    padding: Spacing.sm,
    borderRadius: Radii.sm,
  },
  dropdownText: {
    ...Typography.bodySmall,
    fontWeight: '600',
  },
  signInBtn: {
    paddingHorizontal: Spacing.md,
    height: 36,
    borderRadius: Radii.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signInText: {
    ...Typography.caption,
    fontWeight: '700',
  },
});
