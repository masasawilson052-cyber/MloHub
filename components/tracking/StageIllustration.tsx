import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '../../context/ThemeContext';

export interface StageIllustrationProps {
  stage: 'PENDING' | 'ACCEPTED' | 'PREPARING' | 'READY' | 'OUT_FOR_DELIVERY';
}

export const StageIllustration: React.FC<StageIllustrationProps> = ({ stage }) => {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const floatVal = useSharedValue(0);
  const pulseVal = useSharedValue(1);

  useEffect(() => {
    if (reducedMotion) {
      floatVal.value = 0;
      pulseVal.value = 1;
      return;
    }
    floatVal.value = withRepeat(
      withSequence(
        withTiming(-6, { duration: 1200, easing: Easing.inOut(Easing.ease) }),
        withTiming(0, { duration: 1200, easing: Easing.inOut(Easing.ease) })
      ),
      -1,
      false
    );
    pulseVal.value = withRepeat(
      withSequence(
        withTiming(1.06, { duration: 1100, easing: Easing.inOut(Easing.ease) }),
        withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.ease) })
      ),
      -1,
      false
    );
  }, [reducedMotion, floatVal, pulseVal]);

  const steamStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: floatVal.value }],
  }));

  const bodyStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulseVal.value }],
  }));

  const isPacked = stage === 'READY';

  return (
    <View style={styles.wrap} accessibilityElementsHidden>
      <View style={[styles.halo, { backgroundColor: colors.primarySoft }]} />
      {isPacked ? (
        <Animated.View style={[styles.scene, bodyStyle]}>
          <Svg width={140} height={130} viewBox="0 0 140 130">
            <Rect
              x="30"
              y="36"
              width="80"
              height="74"
              rx="14"
              fill={colors.primary}
            />
            <Path
              d="M50 36 C50 18, 90 18, 90 36"
              stroke={colors.textPrimary}
              strokeWidth="6"
              strokeLinecap="round"
              fill="none"
            />
            <Circle cx="70" cy="72" r="14" fill={colors.onPrimary} />
            <Path
              d="M63 72 L68 77 L78 66"
              stroke={colors.primary}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </Svg>
        </Animated.View>
      ) : (
        <View style={styles.scene}>
          <Animated.View style={[styles.steamBox, steamStyle]}>
            <Svg width={120} height={44} viewBox="0 0 120 44">
              <Path
                d="M36 38 C32 28, 42 20, 36 10"
                stroke={colors.primary}
                strokeWidth="4"
                strokeLinecap="round"
                fill="none"
              />
              <Path
                d="M60 36 C56 24, 66 16, 60 6"
                stroke={colors.primary}
                strokeWidth="4"
                strokeLinecap="round"
                fill="none"
              />
              <Path
                d="M84 38 C80 28, 90 20, 84 10"
                stroke={colors.primary}
                strokeWidth="4"
                strokeLinecap="round"
                fill="none"
              />
            </Svg>
          </Animated.View>
          <Animated.View style={bodyStyle}>
            <Svg width={140} height={92} viewBox="0 0 140 92">
              <Rect x="24" y="14" width="92" height="10" rx="5" fill={colors.textPrimary} />
              <Rect x="62" y="4" width="16" height="8" rx="4" fill={colors.primary} />
              <Path
                d="M28 28 H112 V62 C112 75, 101 84, 88 84 H52 C39 84, 28 75, 28 62 Z"
                fill={colors.primary}
              />
              <Rect x="14" y="34" width="14" height="8" rx="4" fill={colors.textPrimary} />
              <Rect x="112" y="34" width="14" height="8" rx="4" fill={colors.textPrimary} />
            </Svg>
          </Animated.View>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    height: 156,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  halo: {
    position: 'absolute',
    width: 140,
    height: 140,
    borderRadius: 70,
    opacity: 0.45,
  },
  scene: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  steamBox: {
    marginBottom: -10,
  },
});
