import { useThemedStyles } from '../../hooks/useThemedStyles';
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing, Radii, Typography } from '../../constants/theme';
import { Icon, resolveIconName } from '../ui/Icon';

export type OrdersHubSection = 'orders' | 'custom' | 'bookings';

export interface OrdersHubHeaderProps {
  activeSection: OrdersHubSection;
}

export const OrdersHubHeader: React.FC<OrdersHubHeaderProps> = ({ activeSection }) => {
  const router = useRouter();
  const { t } = useLanguage();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const items: Array<{ key: OrdersHubSection; label: string; icon: keyof typeof Ionicons.glyphMap; route: string }> = [
    { key: 'orders', label: t('ordersSegmentOrders'), icon: 'receipt-outline', route: '/(tabs)/orders' },
    { key: 'custom', label: t('ordersSegmentCustom'), icon: 'restaurant-outline', route: '/(tabs)/custom' },
    { key: 'bookings', label: t('ordersSegmentBookings'), icon: 'calendar-outline', route: '/(tabs)/bookings' },
  ];

  return (
    <View style={styles.bar}>
      {items.map((item) => {
        const active = item.key === activeSection;
        return (
          <TouchableOpacity
            key={item.key}
            style={[styles.pill, active ? styles.pillActive : null]}
            onPress={() => {
              if (!active) router.push(item.route as any);
            }}
            activeOpacity={0.8}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
          >
            <Icon
              name={resolveIconName(String(item.icon))}
              size={15}
              color={active ? colors.onPrimary : colors.textSecondary}
            />
            <Text style={[styles.pillText, active ? styles.pillTextActive : null]} numberOfLines={1}>
              {item.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      gap: Spacing.xs,
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.xs,
      paddingBottom: Spacing.sm,
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    pill: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      paddingVertical: 8,
      paddingHorizontal: 8,
      borderRadius: Radii.full,
      backgroundColor: colors.surfaceMuted,
    },
    pillActive: {
      backgroundColor: colors.primary,
    },
    pillText: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    pillTextActive: {
      color: colors.onPrimary,
    },
  });
