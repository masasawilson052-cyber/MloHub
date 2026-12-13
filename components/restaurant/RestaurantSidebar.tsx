import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { Typography } from '../../theme/typography';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { RestaurantRole } from '../../types/auth';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { translate } from '../../i18n/translate';
import {
  RestaurantTab,
  getPrimaryNavForRole,
} from '../../constants/restaurantPortal';

export { RestaurantTab, NavItemConfig, RESTAURANT_NAV_ITEMS } from '../../constants/restaurantPortal';

export interface RestaurantSidebarProps {
  activeTab: RestaurantTab;
  onSelectTab: (tab: RestaurantTab) => void;
  userRole: RestaurantRole;
  language?: 'en' | 'sw';
  orderBadgeCount?: number;
  kitchenBadgeCount?: number;
  moneyBadgeCount?: number;
  moreBadgeCount?: number;
  reservationBadgeCount?: number;
  compact?: boolean;
}

export const RestaurantSidebar: React.FC<RestaurantSidebarProps> = ({
  activeTab,
  onSelectTab,
  userRole,
  language = 'en',
  orderBadgeCount = 0,
  kitchenBadgeCount = 0,
  moneyBadgeCount = 0,
  moreBadgeCount = 0,
  reservationBadgeCount = 0,
  compact = false,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const items = getPrimaryNavForRole(userRole);

  const resolvedMoreBadge = moreBadgeCount || reservationBadgeCount;
  const resolvedOrdersBadge = orderBadgeCount + kitchenBadgeCount;

  return (
    <View
      style={[
        styles.sidebarContainer,
        compact && { width: 76 },
        { backgroundColor: colors.sidebarBackground, borderRightColor: colors.border },
      ]}
    >
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {items.map((item) => {
          const isActive = item.matchesTabs.includes(activeTab);
          let badge = 0;
          if (item.id === 'orders') badge = resolvedOrdersBadge;
          if (item.id === 'earnings') badge = moneyBadgeCount;
          if (item.id === 'more') badge = resolvedMoreBadge;

          const label = translate(item.labelKey, language);

          return (
            <TouchableOpacity
              key={item.id}
              style={[
                styles.navItem,
                compact && styles.navItemCompact,
                isActive && { backgroundColor: colors.navActiveBackground },
              ]}
              onPress={() => onSelectTab(item.id)}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={label}
            >
              {isActive && <View style={[styles.activeBar, { backgroundColor: colors.primary }]} />}
              <View style={[styles.navItemLeft, compact && styles.navItemLeftCompact]}>
                <Ionicons
                  name={item.icon}
                  size={compact ? 22 : 20}
                  color={isActive ? colors.primary : colors.navText}
                  style={compact ? undefined : styles.navIcon}
                />
                {!compact ? (
                  <Text
                    style={[
                      styles.navLabel,
                      {
                        color: isActive ? colors.navActiveText : colors.navText,
                        fontWeight: isActive ? '700' : '600',
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {label}
                  </Text>
                ) : (
                  <Text
                    style={[
                      styles.compactLabel,
                      { color: isActive ? colors.primary : colors.textSecondary },
                    ]}
                    numberOfLines={1}
                  >
                    {label}
                  </Text>
                )}
              </View>

              {badge > 0 && (
                <View
                  style={[
                    compact ? styles.compactBadge : styles.badge,
                    { backgroundColor: isActive ? colors.primary : colors.accent },
                  ]}
                >
                  <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <View style={[styles.footer, { borderTopColor: colors.divider, backgroundColor: colors.surfaceMuted }]}>
        <Text style={[styles.footerRoleText, { color: colors.textSecondary }]} numberOfLines={1}>
          {compact ? userRole : `${translate('portal.ui.role', language)} ${userRole}`}
        </Text>
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    sidebarContainer: {
      width: 224,
      borderRightWidth: 1,
      height: '100%',
      justifyContent: 'space-between',
    },
    scrollContent: {
      paddingVertical: Spacing.md,
      paddingHorizontal: Spacing.sm,
      gap: 4,
    },
    navItem: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 46,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: Radii.md,
      position: 'relative',
    },
    navItemCompact: {
      flexDirection: 'column',
      justifyContent: 'center',
      paddingHorizontal: 6,
      paddingVertical: 10,
      minHeight: 58,
    },
    activeBar: {
      position: 'absolute',
      left: 0,
      top: 8,
      bottom: 8,
      width: 3,
      borderTopRightRadius: 3,
      borderBottomRightRadius: 3,
    },
    navItemLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      flex: 1,
    },
    navItemLeftCompact: {
      flexDirection: 'column',
      alignItems: 'center',
      gap: 4,
    },
    navIcon: {
      marginRight: 10,
    },
    navLabel: {
      fontSize: Typography.bodySmall.fontSize,
    },
    compactLabel: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '600',
    },
    badge: {
      minWidth: 22,
      height: 22,
      borderRadius: Radii.full,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 6,
    },
    compactBadge: {
      position: 'absolute',
      top: 6,
      right: 8,
      minWidth: 18,
      height: 18,
      borderRadius: Radii.full,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 4,
    },
    badgeText: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '800',
      color: colors.onPrimary,
    },
    footer: {
      paddingVertical: Spacing.sm,
      paddingHorizontal: Spacing.md,
      borderTopWidth: 1,
      alignItems: 'center',
    },
    footerRoleText: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
    },
  });
