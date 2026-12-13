import { Typography } from '../../theme/typography';
import React from 'react';
import { ScrollView, TouchableOpacity, Text, StyleSheet, View } from 'react-native';
import { NotificationCategory } from '../../context/NotificationContext';
import { useTheme } from '../../context/ThemeContext';
import { Spacing, Radii } from '../../constants/theme';

export interface TabItem {
  id: NotificationCategory;
  label: string;
  count: number;
}

export interface NotificationFilterTabsProps {
  tabs: TabItem[];
  selectedCategory: NotificationCategory;
  onSelectCategory: (cat: NotificationCategory) => void;
}

export const NotificationFilterTabs: React.FC<NotificationFilterTabsProps> = ({
  tabs,
  selectedCategory,
  onSelectCategory,
}) => {
  const { colors } = useTheme();

  return (
    <View style={[styles.container, { borderBottomColor: colors.borderLight }]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {tabs.map((tab) => {
          const isActive = selectedCategory === tab.id;
          return (
            <TouchableOpacity
              key={tab.id}
              style={[
                styles.tab,
                { backgroundColor: isActive ? colors.primary : colors.surfaceInteractive },
              ]}
              onPress={() => onSelectCategory(tab.id)}
              activeOpacity={0.7}
            >
              <Text style={[styles.tabText, { color: isActive ? colors.white : colors.textSecondary }]}>
                {tab.label}
              </Text>
              {tab.count > 0 && (
                <View
                  style={[
                    styles.countBadge,
                    { backgroundColor: isActive ? 'rgba(255,255,255,0.3)' : colors.borderLight },
                  ]}
                >
                  <Text style={[styles.countText, { color: isActive ? colors.white : colors.textMuted }]}>
                    {tab.count}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    borderBottomWidth: 1,
    paddingVertical: Spacing.sm,
  },
  scroll: {
    paddingHorizontal: Spacing.lg,
    gap: Spacing.xs,
  },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
    borderRadius: Radii.full,
    gap: 6,
  },
  tabText: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '600',
  },
  countBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: Radii.full,
  },
  countText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
  },
});
