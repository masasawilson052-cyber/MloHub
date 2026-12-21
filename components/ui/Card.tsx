import React, { useRef } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';

export interface CardProps {
  children: React.ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  variant?: 'elevated' | 'outlined' | 'flat';
  padding?: keyof typeof Spacing;
  accessibilityLabel?: string;
}

export const Card: React.FC<CardProps> = ({
  children,
  onPress,
  style,
  variant = 'outlined',
  padding = 'md',
  accessibilityLabel,
}) => {
  const { colors, isDark } = useTheme();
  const styles = useThemedStyles(createStyles);
  const reducedMotion = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;

  const animateTo = (toValue: number) => {
    if (reducedMotion || !onPress) return;
    Animated.spring(scale, {
      toValue,
      useNativeDriver: true,
      speed: 40,
      bounciness: 0,
    }).start();
  };

  const getVariantStyle = (): ViewStyle => {
    switch (variant) {
      case 'elevated':
        return {
          backgroundColor: colors.cardElevated,
          borderWidth: 1,
          borderColor: colors.border,
          ...(!isDark
            ? Platform.select({
                web: { boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)' } as ViewStyle,
                default: {
                  shadowColor: colors.textPrimary,
                  shadowOffset: { width: 0, height: 2 },
                  shadowOpacity: 0.04,
                  shadowRadius: 6,
                  elevation: 2,
                },
              }) || {}
            : {}),
        };
      case 'flat':
        return {
          backgroundColor: colors.surfaceMuted,
          borderWidth: 0,
        };
      case 'outlined':
      default:
        return {
          backgroundColor: colors.card,
          borderWidth: 1,
          borderColor: colors.border,
        };
    }
  };

  const containerStyles = [
    styles.base,
    getVariantStyle(),
    { padding: Spacing[padding] },
    style,
  ];

  if (onPress) {
    return (
      <Animated.View style={{ transform: [{ scale }] }}>
        <Pressable
          style={({ pressed }) => [containerStyles, pressed ? styles.pressed : null]}
          onPress={onPress}
          onPressIn={() => animateTo(0.985)}
          onPressOut={() => animateTo(1)}
          accessible
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
        >
          {children}
        </Pressable>
      </Animated.View>
    );
  }

  return <View style={containerStyles}>{children}</View>;
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    base: {
      borderRadius: Radii.lg,
      overflow: 'hidden',
    },
    pressed: {
      opacity: 0.94,
    },
  });
