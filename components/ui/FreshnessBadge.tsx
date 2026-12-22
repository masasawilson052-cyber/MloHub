import { useThemedStyles } from '../../hooks/useThemedStyles';
import React from 'react';
import { View, Text, StyleSheet, ViewStyle, StyleProp } from 'react-native';
import { Colors } from '../../theme/colors';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { FreshnessTier } from '../../types/discovery';

import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';
import { Icon, resolveIconName } from './Icon';

export interface FreshnessBadgeProps {
  tier: FreshnessTier;
  label?: string;
  style?: StyleProp<ViewStyle>;
  size?: 'sm' | 'md';
}

export const FreshnessBadge: React.FC<FreshnessBadgeProps> = ({
  tier,
  label,
  style,
  size = 'md',
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const getConfig = () => {
    switch (tier) {
      case 'FRESH':
        return {
          iconName: 'checkmark-circle' as const,
          iconColor: colors.success,
          bgColor: colors.successLight,
          textColor: colors.success,
          borderColor: colors.success,
          defaultLabel: 'Verified today',
        };
      case 'RECENT':
        return {
          iconName: 'checkmark-circle-outline' as const,
          iconColor: colors.primary,
          bgColor: colors.primaryMuted,
          textColor: colors.primaryDark,
          borderColor: colors.primaryLight,
          defaultLabel: 'Verified recently',
        };
      case 'AGING':
        return {
          iconName: 'time-outline' as const,
          iconColor: colors.warning,
          bgColor: colors.warningLight,
          textColor: colors.warning,
          borderColor: colors.warning,
          defaultLabel: 'Updated this month',
        };
      case 'STALE':
        return {
          iconName: 'alert-circle-outline' as const,
          iconColor: colors.error,
          bgColor: colors.errorLight,
          textColor: colors.error,
          borderColor: colors.danger,
          defaultLabel: 'Price may be outdated',
        };
      case 'UNKNOWN':
      default:
        return {
          iconName: 'help-circle-outline' as const,
          iconColor: colors.textMuted,
          bgColor: colors.surfaceSecondary,
          textColor: colors.textSecondary,
          borderColor: colors.divider,
          defaultLabel: 'Not recently verified',
        };
    }
  };

  const config = getConfig();
  const displayLabel = label || config.defaultLabel;
  const isSmall = size === 'sm';

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: config.bgColor,
          borderColor: config.borderColor,
          paddingVertical: isSmall ? 2 : Spacing.xxs,
          paddingHorizontal: isSmall ? Spacing.xs : Spacing.sm,
        },
        style,
      ]}
      accessible={true}
      accessibilityRole="text"
      accessibilityLabel={`Menu freshness: ${displayLabel}`}
    >
      <Icon
        name={resolveIconName(String(config.iconName))}
        size={isSmall ? 12 : 14}
        color={config.iconColor}
        style={styles.icon}
      />
      <Text
        style={[
          styles.text,
          {
            color: config.textColor,
            fontSize: isSmall ? 11 : 12,
          },
        ]}
        numberOfLines={1}
      >
        {displayLabel}
      </Text>
    </View>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Radii.full,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  icon: {
    marginRight: 4,
  },
  text: {
    fontWeight: '600',
    lineHeight: 16,
  },
});
