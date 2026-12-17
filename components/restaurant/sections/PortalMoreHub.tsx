import React from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet, Switch } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { translate } from '../../../i18n/translate';
import { RestaurantRole } from '../../../types/auth';
import { RestaurantTab } from '../../../constants/restaurantPortal';

export interface PortalMoreHubProps {
  allowedTabs: RestaurantTab[];
  userRole: RestaurantRole;
  portalSimpleMode: boolean;
  onToggleSimpleMode: (enabled: boolean) => void;
  onSelectTab: (tab: RestaurantTab) => void;
  reservationsBadge?: number;
  customMealsBadge?: number;
  reviewsCount?: number;
  language: 'en' | 'sw';
}

interface MoreRowConfig {
  id: RestaurantTab;
  labelKey: string;
  icon: keyof typeof Ionicons.glyphMap;
  badge?: number;
}

export const PortalMoreHub: React.FC<PortalMoreHubProps> = ({
  allowedTabs,
  userRole,
  portalSimpleMode,
  onToggleSimpleMode,
  onSelectTab,
  reservationsBadge = 0,
  customMealsBadge = 0,
  reviewsCount = 0,
  language,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const canSwitchMode = userRole === 'OWNER' || userRole === 'MANAGER';

  const allRows: MoreRowConfig[] = [
    { id: 'offers', labelKey: 'portalNavOffers', icon: 'pricetag-outline' },
    { id: 'reviews', labelKey: 'restaurant.nav.reviews', icon: 'star-outline', badge: reviewsCount > 0 ? undefined : 0 },
    { id: 'reservations', labelKey: 'restaurant.nav.reservations', icon: 'calendar-outline', badge: reservationsBadge },
    { id: 'custom-meals', labelKey: 'restaurant.nav.customMeals', icon: 'sparkles-outline', badge: customMealsBadge },
    { id: 'analytics', labelKey: 'restaurant.nav.analytics', icon: 'trending-up-outline' },
    { id: 'staff', labelKey: 'restaurant.nav.staff', icon: 'people-outline' },
    { id: 'settings', labelKey: 'portal.nav.restaurantSettings', icon: 'settings-outline' },
    { id: 'help', labelKey: 'portal.nav.help', icon: 'help-circle-outline' },
  ];
  const rows = allRows.filter((r) => allowedTabs.includes(r.id));

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{translate('portal.more.title', language)}</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{translate('portal.more.subtitle', language)}</Text>
      </View>

      {canSwitchMode && (
        <View style={[styles.modeCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.modeInfo}>
            <View style={styles.modeTitleRow}>
              <Ionicons name="phone-portrait-outline" size={20} color={colors.primary} />
              <Text style={[styles.modeTitle, { color: colors.textPrimary }]}>
                {translate('portal.simple.title', language)}
              </Text>
            </View>
            <Text style={[styles.modeDesc, { color: colors.textSecondary }]}>
              {portalSimpleMode
                ? translate('portal.more.modeSimpleDesc', language)
                : translate('portal.more.modeFullDesc', language)}
            </Text>
          </View>
          <Switch
            value={portalSimpleMode}
            onValueChange={onToggleSimpleMode}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor={colors.onPrimary}
            accessibilityLabel={translate('portal.simple.title', language)}
          />
        </View>
      )}

      <View style={[styles.listCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {rows.map((row, idx) => (
          <TouchableOpacity
            key={row.id}
            style={[
              styles.row,
              idx < rows.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.divider },
            ]}
            onPress={() => onSelectTab(row.id)}
            activeOpacity={0.75}
            accessibilityRole="button"
          >
            <View style={[styles.iconCircle, { backgroundColor: colors.primarySoft }]}>
              <Ionicons name={row.icon} size={20} color={colors.primary} />
            </View>
            <Text style={[styles.rowLabel, { color: colors.textPrimary }]}>
              {translate(row.labelKey, language)}
            </Text>
            {typeof row.badge === 'number' && row.badge > 0 && (
              <View style={[styles.badge, { backgroundColor: colors.primary }]}>
                <Text style={styles.badgeText}>{row.badge > 99 ? '99+' : row.badge}</Text>
              </View>
            )}
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        ))}
      </View>
    </ScrollView>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { flex: 1 },
    content: { padding: Spacing.md, gap: Spacing.md, maxWidth: 720, width: '100%', alignSelf: 'center' },
    header: { gap: 4 },
    title: { fontSize: Typography.H2.fontSize, fontWeight: '800' },
    subtitle: { fontSize: Typography.bodySmall.fontSize },
    modeCard: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: Spacing.md,
      borderRadius: Radii.lg,
      borderWidth: 1,
      gap: Spacing.md,
    },
    modeInfo: { flex: 1, gap: 4 },
    modeTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    modeTitle: { fontSize: Typography.body.fontSize, fontWeight: '700' },
    modeDesc: { fontSize: Typography.caption.fontSize, lineHeight: 18 },
    listCard: { borderRadius: Radii.lg, borderWidth: 1, overflow: 'hidden' },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 58,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      gap: Spacing.sm,
    },
    iconCircle: {
      width: 38,
      height: 38,
      borderRadius: Radii.full,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowLabel: { flex: 1, fontSize: Typography.body.fontSize, fontWeight: '600' },
    badge: {
      minWidth: 22,
      height: 22,
      borderRadius: Radii.full,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 6,
    },
    badgeText: { fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.onPrimary },
  });
