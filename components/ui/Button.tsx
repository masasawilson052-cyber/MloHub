import React from 'react';
import {
  TouchableOpacity,
  Text,
  StyleSheet,
  ActivityIndicator,
  ViewStyle,
  TextStyle,
  StyleProp,
} from 'react-native';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { useTheme } from '../../context/ThemeContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { ThemeColors } from '../../theme/palettes';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'tertiary'
  | 'destructive'
  | 'outline'
  | 'ghost'
  | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  icon?: React.ReactNode;
  iconPosition?: 'left' | 'right';
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  accessibilityLabel?: string;
  fullWidth?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  icon,
  iconPosition = 'left',
  style,
  textStyle,
  accessibilityLabel,
  fullWidth = false,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const reducedMotion = useReducedMotion();

  const containerStyle: ViewStyle[] = [styles.base];
  if (fullWidth) containerStyle.push(styles.fullWidth);

  if (size === 'sm') containerStyle.push(styles.sizeSm);
  else if (size === 'lg') containerStyle.push(styles.sizeLg);
  else containerStyle.push(styles.sizeMd);

  switch (variant) {
    case 'secondary':
      containerStyle.push(styles.variantSecondary);
      break;
    case 'outline':
      containerStyle.push(styles.variantOutline);
      break;
    case 'tertiary':
    case 'ghost':
      containerStyle.push(styles.variantTertiary);
      break;
    case 'destructive':
    case 'danger':
      containerStyle.push(styles.variantDestructive);
      break;
    case 'primary':
    default:
      containerStyle.push(styles.variantPrimary);
      break;
  }

  if (disabled || loading) containerStyle.push(styles.disabled);

  const textStyleList: TextStyle[] = [
    size === 'sm' ? styles.textSm : size === 'lg' ? styles.textLg : styles.textMd,
  ];
  switch (variant) {
    case 'secondary':
      textStyleList.push({ color: colors.textPrimary });
      break;
    case 'outline':
    case 'tertiary':
    case 'ghost':
      textStyleList.push({ color: colors.primary });
      break;
    case 'destructive':
    case 'danger':
    case 'primary':
    default:
      textStyleList.push({ color: colors.onPrimary });
      break;
  }
  if (disabled) textStyleList.push({ color: colors.textMuted });

  const spinnerColor =
    variant === 'outline' || variant === 'ghost' || variant === 'tertiary' || variant === 'secondary'
      ? colors.primary
      : colors.onPrimary;

  return (
    <TouchableOpacity
      style={[containerStyle, style]}
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={reducedMotion ? 0.95 : 0.78}
      accessible
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || title}
    >
      {loading ? (
        <ActivityIndicator size="small" color={spinnerColor} />
      ) : (
        <>
          {icon && iconPosition === 'left' ? <>{icon}</> : null}
          <Text
            style={[
              textStyleList,
              icon ? (iconPosition === 'left' ? styles.iconLeftMargin : styles.iconRightMargin) : null,
              textStyle,
            ]}
          >
            {title}
          </Text>
          {icon && iconPosition === 'right' ? <>{icon}</> : null}
        </>
      )}
    </TouchableOpacity>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    base: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: Radii.md,
      minHeight: 44,
    },
    fullWidth: { width: '100%' },
    sizeSm: { paddingVertical: Spacing.xs, paddingHorizontal: Spacing.md, minHeight: 44 },
    sizeMd: { paddingVertical: Spacing.sm, paddingHorizontal: Spacing.lg, minHeight: 48 },
    sizeLg: { paddingVertical: Spacing.md, paddingHorizontal: Spacing.xl, minHeight: 52 },
    variantPrimary: { backgroundColor: colors.primaryCta },
    variantSecondary: {
      backgroundColor: colors.surfaceInteractive,
      borderWidth: 1,
      borderColor: colors.border,
    },
    variantOutline: {
      backgroundColor: colors.transparent,
      borderWidth: 1.5,
      borderColor: colors.primary,
    },
    variantTertiary: { backgroundColor: colors.transparent },
    variantDestructive: { backgroundColor: colors.danger },
    disabled: { opacity: 0.55 },
    textSm: { ...Typography.labelLarge, textAlign: 'center' },
    textMd: { ...Typography.bodySemiBold, textAlign: 'center' },
    textLg: { ...Typography.heading3, textAlign: 'center' },
    iconLeftMargin: { marginLeft: Spacing.xs },
    iconRightMargin: { marginRight: Spacing.xs },
  });
