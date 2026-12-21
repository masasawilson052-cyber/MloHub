import React, { useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';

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
  const scale = useRef(new Animated.Value(1)).current;
  const isDisabled = disabled || loading;

  const animateTo = (toValue: number) => {
    if (reducedMotion) return;
    Animated.spring(scale, {
      toValue,
      useNativeDriver: true,
      speed: 40,
      bounciness: 0,
    }).start();
  };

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

  if (isDisabled) containerStyle.push(styles.disabled);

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
    <Animated.View style={[fullWidth ? styles.fullWidth : undefined, { transform: [{ scale }] }]}>
      <Pressable
        style={({ pressed }) => [
          containerStyle,
          pressed && !isDisabled ? styles.pressed : null,
          style,
        ]}
        onPress={isDisabled ? undefined : onPress}
        onPressIn={() => {
          if (!isDisabled) animateTo(0.97);
        }}
        onPressOut={() => animateTo(1)}
        disabled={isDisabled}
        accessible
        accessibilityRole="button"
        accessibilityState={{ disabled: isDisabled, busy: loading }}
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
      </Pressable>
    </Animated.View>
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
    pressed: { opacity: 0.9 },
    textSm: { ...Typography.labelLarge, textAlign: 'center' },
    textMd: { ...Typography.bodySemiBold, textAlign: 'center' },
    textLg: { ...Typography.heading3, textAlign: 'center' },
    iconLeftMargin: { marginLeft: Spacing.xs },
    iconRightMargin: { marginRight: Spacing.xs },
  });
