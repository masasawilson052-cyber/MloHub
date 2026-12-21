import React, { useEffect, useRef } from 'react';
import { Animated, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../../context/ThemeContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { ThemeColors } from '../../theme/palettes';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';

export interface SkeletonProps {
  width?: number | `${number}%`;
  height?: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
}

export const Skeleton: React.FC<SkeletonProps> = ({
  width = '100%',
  height = 20,
  borderRadius = Radii.sm,
  style,
}) => {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const translateX = useRef(new Animated.Value(-160)).current;

  useEffect(() => {
    if (reducedMotion) return;
    const sweep = Animated.loop(
      Animated.timing(translateX, {
        toValue: 260,
        duration: 1200,
        useNativeDriver: true,
      })
    );
    sweep.start();
    return () => sweep.stop();
  }, [reducedMotion, translateX]);

  return (
    <View
      style={[
        {
          backgroundColor: colors.surfaceHover,
          width: width as ViewStyle['width'],
          height,
          borderRadius,
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {!reducedMotion ? (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            { transform: [{ translateX }] },
          ]}
        >
          <LinearGradient
            colors={[colors.surfaceHover, colors.surfaceRaised, colors.surfaceHover]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={stylesStatic.shimmerStrip}
          />
        </Animated.View>
      ) : null}
    </View>
  );
};

export const SkeletonRow: React.FC = () => {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.row}>
      <Skeleton width={48} height={48} borderRadius={Radii.md} />
      <View style={styles.rowText}>
        <Skeleton width="65%" height={16} />
        <Skeleton width="40%" height={12} />
      </View>
    </View>
  );
};

export const SkeletonCard: React.FC = () => {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.card}>
      <Skeleton width="100%" height={140} borderRadius={Radii.md} />
      <Skeleton width="70%" height={18} />
      <Skeleton width="45%" height={14} />
    </View>
  );
};

export const SkeletonHero: React.FC = () => {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.hero}>
      <Skeleton width="100%" height={180} borderRadius={Radii.lg} />
      <Skeleton width="55%" height={22} />
      <Skeleton width="80%" height={14} />
    </View>
  );
};

export const SkeletonList: React.FC<{ count?: number }> = ({ count = 3 }) => {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.list}>
      {Array.from({ length: count }).map((_, idx) => (
        <SkeletonRow key={idx} />
      ))}
    </View>
  );
};

const stylesStatic = StyleSheet.create({
  shimmerStrip: {
    width: 160,
    height: '100%',
  },
});

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      padding: Spacing.sm,
      borderRadius: Radii.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    rowText: { flex: 1, gap: Spacing.xs },
    card: {
      gap: Spacing.xs,
      padding: Spacing.sm,
      borderRadius: Radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    hero: {
      gap: Spacing.sm,
      paddingBottom: Spacing.md,
    },
    list: { gap: Spacing.sm },
  });
