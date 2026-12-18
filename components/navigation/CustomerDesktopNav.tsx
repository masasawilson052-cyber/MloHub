import { log } from '../../lib/log';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { Typography } from '../../theme/typography';
import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, useWindowDimensions } from 'react-native';
import { useRouter, usePathname } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Spacing, Radii } from '../../constants/theme';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { useNotifications } from '../../context/NotificationContext';
import { useTheme } from '../../context/ThemeContext';
import { ThemeQuickSwitcher } from '../theme/ThemeQuickSwitcher';

import { ThemeColors, lightColors } from '../../theme/palettes';
import { translate } from '../../i18n/translate';

interface CustomerDesktopNavProps {
  onOpenCart?: () => void;
}

export const CustomerDesktopNav: React.FC<CustomerDesktopNavProps> = ({ onOpenCart }) => {
  const router = useRouter();
  const pathname = usePathname();
  const { t, language, setLanguage } = useLanguage();
  const { user, isAuthenticated, logout } = useAuth();
  const { totalItems, setIsCartOpen } = useCart();
  const { unreadCount } = useNotifications();
  const { width } = useWindowDimensions();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchExpanded, setIsSearchExpanded] = useState(false);

  const isCompactDesktop = width < 1040;
  const showLogoTagline = width >= 1180;
  const isSearchVisible = !isCompactDesktop || isSearchExpanded || searchQuery.length > 0;

  const handleDesktopLogout = async () => {
    const title = translate("common.customerDesktopNav.signOut", language);
    const message =
      translate("common.customerDesktopNav.areYouSureYou", language);

    const confirmed =
      typeof window !== 'undefined' && typeof window.confirm === 'function'
        ? window.confirm(`${title}\n\n${message}`)
        : true;

    if (confirmed) {
      try {
        await logout();
        router.replace('/auth');
      } catch (err) {
        log.error('[CustomerDesktopNav] Logout error:', err);
      }
    }
  };

  const navItems = [
    { label: t('tabHomeLabel'), path: '/(tabs)', icon: 'home-outline', activeIcon: 'home' },
    { label: t('tabSearchLabel'), path: '/(tabs)/explore', icon: 'search-outline', activeIcon: 'search' },
    { label: t('tabOrders'), path: '/(tabs)/orders', icon: 'receipt-outline', activeIcon: 'receipt' },
    { label: t('tabProfile'), path: '/(tabs)/profile', icon: 'person-outline', activeIcon: 'person' },
  ];

  const isActive = (itemPath: string) => {
    if (itemPath === '/(tabs)' && (pathname === '/' || pathname === '/(tabs)' || pathname === '')) {
      return true;
    }
    return pathname.startsWith(itemPath) && itemPath !== '/(tabs)';
  };

  const handleSearchSubmit = () => {
    const trimmed = searchQuery.trim();
    if (trimmed) {
      router.push(`/(tabs)/explore?q=${encodeURIComponent(trimmed)}` as any);
    } else {
      router.push('/(tabs)/explore' as any);
    }
  };

  return (
    <View
      style={[
        styles.outerContainer,
        {
          backgroundColor: colors.topbarBackground,
          borderBottomColor: colors.border,
        },
      ]}
    >
      <View style={[styles.innerContainer, width < 1040 && { paddingHorizontal: 10, gap: 8 }]}>
        {/* Brand Logo */}
        <TouchableOpacity
          style={styles.logoBtn}
          onPress={() => router.push('/(tabs)')}
          accessibilityRole="button"
          accessibilityLabel="MloHub Home"
        >
          <View style={[styles.logoIconCircle, { backgroundColor: colors.primarySoft }]}>
            <Ionicons name="restaurant" size={18} color={colors.primary} />
          </View>
          <View>
            <Text style={[styles.logoBrand, { color: colors.textPrimary }]}>{translate("common.ui.mlohub")}</Text>
            {showLogoTagline && (
              <Text style={[styles.logoTagline, { color: colors.textMuted }]}>{translate("common.ui.tanzaniaFoodMarketplace")}</Text>
            )}
          </View>
        </TouchableOpacity>

        {/* Desktop Search Bar: Collapsible on < 1040px, inline responsive on >= 1040px */}
        {isCompactDesktop && !isSearchVisible ? (
          <TouchableOpacity
            style={[
              styles.iconActionBtn,
              {
                backgroundColor: colors.surfaceInteractive,
                borderColor: colors.border,
              },
            ]}
            onPress={() => setIsSearchExpanded(true)}
            accessibilityRole="button"
            accessibilityLabel={translate("common.customerDesktopNav.search", language)}
          >
            <Ionicons
              name="search-outline"
              size={18}
              color={colors.textPrimary}
            />
          </TouchableOpacity>
        ) : (
          <View
            style={[
              isCompactDesktop ? styles.searchBarContainerCompact : styles.searchBarContainer,
              !isCompactDesktop && { maxWidth: width >= 1280 ? 280 : 180 },
              {
                backgroundColor: colors.inputBackground,
                borderColor: colors.inputBorder,
              },
            ]}
          >
            <Ionicons
              name="search-outline"
              size={16}
              color={colors.textMuted}
              style={styles.searchIcon}
            />
            <TextInput
              style={[styles.searchInput, { color: colors.textPrimary }]}
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoFocus={isCompactDesktop && isSearchExpanded}
              placeholder={
                isCompactDesktop
                  ? (translate("common.customerDesktopNav.search2", language))
                  : (translate("common.customerDesktopNav.searchDishesRestaurantsAreas", language))
              }
              placeholderTextColor={colors.inputPlaceholder}
              returnKeyType="search"
              onSubmitEditing={handleSearchSubmit}
            />
            {searchQuery.length > 0 ? (
              <TouchableOpacity accessibilityLabel="Clear"
                onPress={() => setSearchQuery('')}
                style={styles.clearSearchBtn}
              >
                <Ionicons name="close-circle" size={16} color={colors.textMuted} />
              </TouchableOpacity>
            ) : isCompactDesktop ? (
              <TouchableOpacity
                onPress={() => setIsSearchExpanded(false)}
                style={styles.clearSearchBtn}
                accessibilityRole="button"
                accessibilityLabel="Close search"
              >
                <Ionicons name="close-circle" size={16} color={colors.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
        )}

        {/* Central Nav Links */}
        <View style={[styles.navLinksRow, width < 1150 && { gap: 2 }]}>
          {navItems.map((item) => {
            const active = isActive(item.path);
            return (
              <TouchableOpacity
                key={item.path}
                style={[
                  styles.navLink,
                  width < 1150 && { paddingHorizontal: 6, gap: 3 },
                  active && { backgroundColor: colors.navActiveBackground },
                ]}
                onPress={() => router.push(item.path as any)}
                accessibilityRole="link"
                accessibilityState={{ selected: active }}
              >
                <Ionicons
                  name={(active ? item.activeIcon : item.icon) as any}
                  size={16}
                  color={active ? colors.primary : colors.navText}
                />
                <Text
                  style={[
                    styles.navLinkLabel,
                    width < 1150 && { fontSize: Typography.caption.fontSize },
                    { color: active ? colors.navActiveText : colors.navText },
                    active && styles.navLinkLabelActive,
                  ]}
                  numberOfLines={1}
                >
                  {item.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Right Actions: Language, Theme, Notifications, Cart, Profile */}
        <View style={[styles.rightActionsRow, width < 1040 && { gap: 5 }]}>
          {/* Language Switch */}
          <TouchableOpacity
            style={[
              styles.langBtn,
              {
                backgroundColor: colors.surfaceInteractive,
                borderColor: colors.border,
              },
            ]}
            onPress={() => setLanguage(language === 'sw' ? 'en' : 'sw')}
            accessibilityRole="button"
            accessibilityLabel="Switch Language"
          >
            <Ionicons name="globe-outline" size={15} color={colors.textPrimary} />
            <Text style={[styles.langBtnText, { color: colors.textPrimary }]}>
              {translate("common.customerDesktopNav.sw2", language)}
            </Text>
          </TouchableOpacity>

          {/* Theme Quick Switcher directly after Language */}
          <ThemeQuickSwitcher />

          {/* Notifications Bell */}
          <TouchableOpacity
            style={[
              styles.iconActionBtn,
              {
                backgroundColor: colors.surfaceInteractive,
                borderColor: colors.border,
              },
            ]}
            onPress={() => router.push('/notifications')}
            accessibilityRole="button"
            accessibilityLabel={`Notifications with ${unreadCount} unread`}
          >
            <Ionicons
              name={unreadCount > 0 ? 'notifications' : 'notifications-outline'}
              size={19}
              color={unreadCount > 0 ? colors.primary : colors.textPrimary}
            />
            {unreadCount > 0 && (
              <View
                style={[
                  styles.notifBadge,
                  {
                    backgroundColor: colors.primary,
                    borderColor: colors.topbarBackground,
                  },
                ]}
              >
                <Text style={styles.notifBadgeText}>
                  {unreadCount > 99 ? '99+' : unreadCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>

          {/* Cart Button */}
          <TouchableOpacity
            style={[
              styles.cartBtn,
              {
                backgroundColor: colors.primarySoft,
                borderColor: colors.border,
              },
            ]}
            onPress={() => (onOpenCart ? onOpenCart() : setIsCartOpen(true))}
            accessibilityRole="button"
            accessibilityLabel={`Cart with ${totalItems} items`}
          >
            <Ionicons name="cart-outline" size={19} color={colors.primary} />
            {totalItems > 0 && (
              <View
                style={[
                  styles.cartBadge,
                  {
                    backgroundColor: colors.danger,
                    borderColor: colors.topbarBackground,
                  },
                ]}
              >
                <Text style={styles.cartBadgeText}>{totalItems}</Text>
              </View>
            )}
          </TouchableOpacity>

          {/* User Status / Profile Button */}
          {isAuthenticated ? (
            <View style={styles.userSection}>
              <TouchableOpacity
                style={styles.userProfileBtn}
                onPress={() => router.push('/(tabs)/profile')}
                accessibilityRole="button"
                accessibilityLabel="Go to Profile"
              >
                <View style={[styles.userAvatar, { backgroundColor: colors.primary }]}>
                  <Text style={styles.userAvatarText}>
                    {(user?.fullName || user?.email || 'U').charAt(0).toUpperCase()}
                  </Text>
                </View>
                <Text
                  style={[styles.userName, { color: colors.textPrimary }]}
                  numberOfLines={1}
                >
                  {user?.fullName?.split(' ')[0] || 'Account'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.desktopLogoutBtn,
                  {
                    backgroundColor: colors.dangerSoft,
                    borderColor: colors.danger,
                  },
                ]}
                onPress={handleDesktopLogout}
                accessibilityRole="button"
                accessibilityLabel={translate("common.customerDesktopNav.signOut2", language)}
              >
                <Ionicons name="log-out-outline" size={15} color={colors.danger} />
                <Text style={[styles.desktopLogoutText, { color: colors.danger }]}>
                  {translate("common.customerDesktopNav.signOut2", language)}
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              style={[styles.loginBtn, { backgroundColor: colors.primary }]}
              onPress={() => router.push('/auth/login?type=customer')}
            >
              <Text style={styles.loginBtnText}>{translate("common.ui.signIn2")}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  outerContainer: {
    borderBottomWidth: 1,
    width: '100%',
    zIndex: 100,
  },
  innerContainer: {
    maxWidth: 1280,
    width: '100%',
    height: 64,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    gap: 12,
  },
  logoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  logoIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoEmoji: {
    fontSize: Typography.heading.fontSize,
  },
  logoBrand: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  logoTagline: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '500',
  },
  searchBarContainer: {
    flex: 1,
    maxWidth: 280,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Radii.full,
    borderWidth: 1,
    paddingHorizontal: 12,
    height: 38,
    flexShrink: 1,
  },
  searchBarContainerCompact: {
    position: 'absolute',
    left: 110,
    right: 250,
    height: 38,
    zIndex: 50,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Radii.full,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  searchIcon: {
    marginRight: 6,
  },
  searchInput: {
    flex: 1,
    fontSize: Typography.bodySmall.fontSize,
    paddingVertical: 0,
  },
  clearSearchBtn: {
    padding: 2,
  },
  navLinksRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  navLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  navLinkLabel: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '600',
  },
  navLinkLabelActive: {
    fontWeight: '700',
  },
  rightActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  langBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
  },
  langBtnText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
  },
  iconActionBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  notifBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    borderRadius: 9,
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
  },
  notifBadgeText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '800',
    color: colors.onPrimary,
  },
  cartBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  cartBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    borderRadius: 9,
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
  },
  cartBadgeText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '800',
    color: colors.onPrimary,
  },
  userSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  userProfileBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 4,
  },
  desktopLogoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  desktopLogoutText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
  },
  userAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  userAvatarText: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
    color: colors.onPrimary,
  },
  userName: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '600',
    maxWidth: 80,
  },
  loginBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
  },
  loginBtnText: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
    color: colors.onPrimary,
  },
});
