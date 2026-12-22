import React, { useRef } from 'react';
import { Animated, TouchableOpacity } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../../context/ThemeContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Icon } from '../ui/Icon';

export interface HeartButtonProps {
  saved: boolean;
  onPress: () => void;
  accessibilityLabel: string;
  size?: number;
}

export const HeartButton: React.FC<HeartButtonProps> = ({
  saved,
  onPress,
  accessibilityLabel,
  size = 20,
}) => {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;

  const handlePress = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (!reducedMotion && !saved) {
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.25, duration: 110, useNativeDriver: true }),
        Animated.timing(scale, { toValue: 1, duration: 110, useNativeDriver: true }),
      ]).start();
    }
    onPress();
  };

  return (
    <TouchableOpacity
      onPress={handlePress}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: saved }}
    >
      <Animated.View style={{ transform: [{ scale }] }}>
        <Icon
          name={saved ? 'heartFilled' : 'heart'}
          size={size}
          color={saved ? colors.primary : colors.textMuted}
        />
      </Animated.View>
    </TouchableOpacity>
  );
};
