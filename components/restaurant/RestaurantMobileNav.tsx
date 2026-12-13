import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { RestaurantRole } from '../../types/auth';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { translate } from '../../i18n/translate';
import {
  RestaurantTab,
  getPrimaryNavForRole,
} from '../../constants/restaurantPortal';

export { RESTAURANT_MOBILE_PRIMARY } from '../../constants/restaurantPortal';

export interface RestaurantMobileNavProps {
  activeTab: RestaurantTab;
  onSelectTab: (tab: RestaurantTab) => void;
  userRole: RestaurantRole;
  language?: 'en' | 'sw';
  orderBadgeCount?: number;
  kitchenBadgeCount?: number;
  moneyBadgeCount?: number;
  moreBadgeCount?: number;
  reservationBadgeCount?: number;
}

export const RestaurantMobileNav: React.FC<RestaurantMobileNavProps> = ({
  activeTab,
  onSelectTab,
  userRole,
  language = 'en',
  orderBadgeCount = 0,
  kitchenBadgeCount = 0,
  moneyBadgeCount = 0,
  moreBadgeCount = 0,
  reservationBadgeCount = 0,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const items = getPrimaryNavForRole(userRole);

  const resolvedMoreBadge = moreBadgeCount || reservationBadgeCount;
  const resolvedOrdersBadge = orderBadgeCount + kitchenBadgeCount;

  return (
    <View
      style={[
        styles.navContainer,
        { backgroundColor: colors.topbarBackground, borderTopColor: colors.border },
      ]}
    >
      <View style={styles.primaryRow}>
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
                styles.primaryTab,
                isActive && {
                  backgroundColor: colors.primarySoft,
                  borderColor: colors.primary,
                },
              ]}
              onPress={() => onSelectTab(item.id)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={label}
            >
              <View style={styles.iconWrap}>
                <Ionicons
                  name={item.icon}
                  size={20}
                  color={isActive ? colors.primary : colors.textSecondary}
                />
                {badge > 0 && (
                  <View
                    style={[
                      styles.badge,
                      { backgroundColor: isActive ? colors.primary : colors.accent },
                    ]}
                  >
                    <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
                  </View>
                )}
              </View>
              <Text
                style={[
                  styles.primaryLabel,
                  {
                    color: isActive ? colors.primary : colors.textSecondary,
                    fontWeight: isActive ? '700' : '600',
                  },
                ]}
                numberOfLines={1}
              >
                {label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    navContainer: {
      borderTopWidth: 1,
      paddingTop: Spacing.xs,
      paddingBottom: Spacing.xs,
      paddingHorizontal: Spacing.xs,
    },
    primaryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-around',
      gap: 4,
    },
    primaryTab: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 50,
      paddingVertical: 6,
      paddingHorizontal: 4,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: 'transparent',
    },
    iconWrap: {
      position: 'relative',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 2,
    },
    badge: {
      position: 'absolute',
      top: -6,
      right: -12,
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
    primaryLabel: {
      fontSize: Typography.caption.fontSize,
    },
  });
