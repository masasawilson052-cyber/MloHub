import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Icon, IconName } from './Icon';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';

export interface TabBarItem {
  key: string;
  label: string;
  icon: IconName;
  badge?: number;
}

export interface TabBarProps {
  items: TabBarItem[];
  activeKey: string;
  onSelect: (key: string) => void;
}

export const TabBar: React.FC<TabBarProps> = ({ items, activeKey, onSelect }) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.bar} accessibilityRole="tablist">
      {items.map((item) => {
        const active = item.key === activeKey;
        return (
          <TouchableOpacity
            key={item.key}
            style={styles.tab}
            onPress={() => onSelect(item.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={item.label}
          >
            <Icon name={item.icon} size={22} color={active ? colors.primary : colors.textMuted} />
            <Text style={[styles.label, active ? styles.labelActive : null]} numberOfLines={1}>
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
      backgroundColor: colors.topbarBackground,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      minHeight: 60,
      paddingVertical: Spacing.xs,
    },
    tab: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
      minHeight: 48,
    },
    label: {
      ...Typography.caption,
      color: colors.textMuted,
    },
    labelActive: {
      color: colors.primary,
      fontWeight: '700',
    },
  });
