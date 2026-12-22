import React from 'react';
import { StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ICON_MAP, IconName } from '../../theme/icons';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Icon, resolveIconName } from './Icon';

export interface ListRowProps {
  title: string;
  subtitle?: string;
  leftIcon?: IconName | keyof typeof Ionicons.glyphMap;
  leftIconColor?: string;
  leftContent?: React.ReactNode;
  rightContent?: React.ReactNode;
  showChevron?: boolean;
  divider?: boolean;
  onPress?: () => void;
  destructive?: boolean;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
}

export const ListRow: React.FC<ListRowProps> = ({
  title,
  subtitle,
  leftIcon,
  leftIconColor,
  leftContent,
  rightContent,
  showChevron = true,
  divider = true,
  onPress,
  destructive = false,
  style,
  disabled = false,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const isLucideIcon = typeof leftIcon === 'string' && leftIcon in ICON_MAP;
  const resolvedIconColor = destructive ? colors.danger : leftIconColor || colors.textPrimary;

  const content = (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.card,
          borderBottomColor: colors.divider,
          borderBottomWidth: divider ? StyleSheet.hairlineWidth : 0,
        },
        style,
      ]}
    >
      {leftContent ? (
        <View style={styles.leftWrapper}>{leftContent}</View>
      ) : leftIcon ? (
        <View style={[styles.iconCircle, { backgroundColor: colors.surfaceInteractive }]}>
          {isLucideIcon ? (
            <Icon name={leftIcon as IconName} size={18} color={resolvedIconColor} />
          ) : (
            <Icon
              name={resolveIconName(String(leftIcon as keyof typeof Ionicons.glyphMap))}
              size={20}
              color={resolvedIconColor}
            />
          )}
        </View>
      ) : null}

      <View style={styles.textColumn}>
        <Text
          style={[
            styles.title,
            { color: destructive ? colors.danger : colors.textPrimary },
            destructive && styles.destructiveText,
          ]}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{subtitle}</Text>
        ) : null}
      </View>

      {rightContent ? <View style={styles.rightWrapper}>{rightContent}</View> : null}

      {showChevron && onPress ? (
        <Icon name="chevronRight" size={18} color={colors.textMuted} />
      ) : null}
    </View>
  );

  if (onPress) {
    return (
      <TouchableOpacity
        onPress={onPress}
        disabled={disabled}
        activeOpacity={0.7}
        accessible
        accessibilityRole="button"
        accessibilityLabel={`${title}${subtitle ? `, ${subtitle}` : ''}`}
      >
        {content}
      </TouchableOpacity>
    );
  }

  return content;
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: Spacing.md,
      paddingHorizontal: Spacing.md,
      minHeight: 52,
    },
    leftWrapper: {
      marginRight: Spacing.md,
    },
    iconCircle: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: Spacing.md,
    },
    textColumn: {
      flex: 1,
      justifyContent: 'center',
    },
    title: {
      ...Typography.bodyLarge,
      fontWeight: '500',
    },
    destructiveText: {
      fontWeight: '600',
    },
    subtitle: {
      ...Typography.bodySmall,
      marginTop: 2,
    },
    rightWrapper: {
      marginLeft: Spacing.sm,
      marginRight: Spacing.xs,
    },
  });
