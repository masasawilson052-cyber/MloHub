import React from 'react';
import { StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ICON_MAP, IconName } from '../../theme/icons';
import { ThemeColors } from '../../theme/palettes';
import { Typography } from '../../theme/typography';
import { Icon, resolveIconName } from './Icon';

export type StatusBadgeTone =
  | 'neutral'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'primary';

export interface StatusBadgeProps {
  label: string;
  tone?: StatusBadgeTone;
  icon?: IconName | keyof typeof Ionicons.glyphMap;
  dot?: boolean;
  size?: 'sm' | 'md';
  style?: ViewStyle;
  textStyle?: TextStyle;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  label,
  tone = 'neutral',
  icon,
  dot = false,
  size = 'sm',
  style,
  textStyle,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const toneColors = {
    neutral: {
      bg: colors.surfaceInteractive,
      border: colors.border,
      text: colors.textSecondary,
      dot: colors.textMuted,
    },
    success: {
      bg: colors.successSoft,
      border: 'transparent',
      text: colors.success,
      dot: colors.success,
    },
    warning: {
      bg: colors.warningSoft,
      border: 'transparent',
      text: colors.warning,
      dot: colors.warning,
    },
    danger: {
      bg: colors.dangerSoft,
      border: 'transparent',
      text: colors.danger,
      dot: colors.danger,
    },
    info: {
      bg: colors.infoSoft,
      border: 'transparent',
      text: colors.info,
      dot: colors.info,
    },
    primary: {
      bg: colors.primarySoft,
      border: 'transparent',
      text: colors.primary,
      dot: colors.primary,
    },
  }[tone];

  const isLucideIcon = typeof icon === 'string' && icon in ICON_MAP;
  const iconSize = size === 'md' ? 13 : 11;

  return (
    <View
      style={[
        styles.badge,
        size === 'md' ? styles.badgeMd : styles.badgeSm,
        {
          backgroundColor: toneColors.bg,
          borderColor: toneColors.border,
        },
        style,
      ]}
    >
      {dot ? <View style={[styles.dot, { backgroundColor: toneColors.dot }]} /> : null}
      {icon ? (
        isLucideIcon ? (
          <Icon name={icon as IconName} size={iconSize} color={toneColors.text} />
        ) : (
          <Icon
            name={resolveIconName(String(icon as keyof typeof Ionicons.glyphMap))}
            size={iconSize}
            color={toneColors.text}
          />
        )
      ) : null}
      <Text
        style={[
          styles.label,
          size === 'md' ? styles.labelMd : styles.labelSm,
          { color: toneColors.text },
          textStyle,
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    badge: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      borderRadius: 999,
      borderWidth: 1,
      gap: 5,
    },
    badgeSm: {
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    badgeMd: {
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    dot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    label: {
      fontWeight: '700',
      letterSpacing: 0.3,
      textTransform: 'uppercase',
    },
    labelSm: {
      fontSize: Typography.caption.fontSize,
    },
    labelMd: {
      fontSize: Typography.caption.fontSize,
    },
  });
