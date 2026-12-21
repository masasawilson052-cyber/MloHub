import React, { useEffect } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';
import { Radii } from '../../theme/radius';
import { Shadows } from '../../theme/shadows';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ZIndex } from '../../theme/zIndex';
import { Icon, IconName } from './Icon';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastProps {
  visible: boolean;
  message: string;
  type?: ToastType;
  duration?: number;
  onDismiss: () => void;
  actionText?: string;
  onAction?: () => void;
  position?: 'top' | 'bottom';
}

export const Toast: React.FC<ToastProps> = ({
  visible,
  message,
  type = 'info',
  duration = 4000,
  onDismiss,
  actionText,
  onAction,
  position = 'bottom',
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const reducedMotion = useReducedMotion();
  const opacity = React.useRef(new Animated.Value(0)).current;

  const handleDismiss = () => {
    Animated.timing(opacity, {
      toValue: 0,
      duration: reducedMotion ? 0 : 150,
      useNativeDriver: true,
    }).start(() => onDismiss());
  };

  useEffect(() => {
    if (visible) {
      Animated.timing(opacity, {
        toValue: 1,
        duration: reducedMotion ? 0 : 200,
        useNativeDriver: true,
      }).start();

      const timer = setTimeout(() => {
        handleDismiss();
      }, duration);

      return () => clearTimeout(timer);
    }
    Animated.timing(opacity, {
      toValue: 0,
      duration: reducedMotion ? 0 : 200,
      useNativeDriver: true,
    }).start();
    return undefined;
  }, [visible, duration]);

  if (!visible) return null;

  const toneMap: Record<ToastType, { icon: IconName; color: string }> = {
    success: { icon: 'checkFilled', color: colors.success },
    error: { icon: 'error', color: colors.danger },
    warning: { icon: 'warning', color: colors.warning },
    info: { icon: 'info', color: colors.info },
  };
  const tone = toneMap[type];

  return (
    <Animated.View
      style={[
        styles.container,
        position === 'top' ? styles.positionTop : styles.positionBottom,
        { opacity },
      ]}
    >
      <View
        style={[
          styles.content,
          {
            backgroundColor: colors.surfaceRaised,
            borderColor: colors.borderStrong,
          },
        ]}
      >
        <Icon name={tone.icon} size={20} color={tone.color} />
        <Text style={[styles.message, { color: colors.textPrimary }]} numberOfLines={2}>
          {message}
        </Text>
        {actionText && onAction ? (
          <TouchableOpacity onPress={onAction} style={styles.actionBtn}>
            <Text style={[styles.actionText, { color: colors.primary }]}>{actionText}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </Animated.View>
  );
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      position: 'absolute',
      left: Spacing.md,
      right: Spacing.md,
      zIndex: ZIndex.toast,
      alignItems: 'center',
    },
    positionTop: {
      top: 56,
    },
    positionBottom: {
      bottom: 90,
    },
    content: {
      flexDirection: 'row',
      alignItems: 'center',
      borderWidth: 1,
      paddingVertical: Spacing.sm + 2,
      paddingHorizontal: Spacing.md,
      borderRadius: Radii.xl,
      gap: Spacing.xs + 2,
      maxWidth: 500,
      width: '100%',
      ...Shadows.lg,
    },
    message: {
      ...Typography.bodySmall,
      flex: 1,
      fontWeight: '600',
    },
    actionBtn: {
      paddingHorizontal: Spacing.xs,
      paddingVertical: 2,
    },
    actionText: {
      ...Typography.labelLarge,
      fontWeight: '700',
    },
  });
