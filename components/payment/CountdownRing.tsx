import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useTheme } from '../../context/ThemeContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { ThemeColors } from '../../theme/palettes';
import { Typography } from '../../theme/typography';
import { formatCountdownMMSS } from '../../utils/paymentCountdown';

export interface CountdownRingProps {
  remainingSeconds: number;
  totalSeconds: number;
  size?: number;
  strokeWidth?: number;
}

export const CountdownRing: React.FC<CountdownRingProps> = ({
  remainingSeconds,
  totalSeconds,
  size = 112,
  strokeWidth = 8,
}) => {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const safeTotal = Math.max(1, totalSeconds);
  const ratio = Math.max(0, Math.min(1, remainingSeconds / safeTotal));
  const strokeDashoffset = circumference * (1 - ratio);

  return (
    <View style={[styles.wrap, { width: size, height: size }]}>
      {!reducedMotion ? (
        <Svg width={size} height={size} style={styles.svg}>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={colors.surfaceMuted}
            strokeWidth={strokeWidth}
            fill="none"
          />
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={colors.primary}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={`${circumference} ${circumference}`}
            strokeDashoffset={strokeDashoffset}
            rotation="-90"
            origin={`${size / 2}, ${size / 2}`}
            fill="none"
          />
        </Svg>
      ) : (
        <View style={[styles.reducedRing, { width: size, height: size, borderRadius: size / 2 }]} />
      )}
      <Text style={styles.timeText}>{formatCountdownMMSS(remainingSeconds)}</Text>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrap: { alignItems: 'center', justifyContent: 'center', position: 'relative' },
    svg: { position: 'absolute', top: 0, left: 0 },
    reducedRing: {
      position: 'absolute',
      top: 0,
      left: 0,
      borderWidth: 6,
      borderColor: colors.primary,
    },
    timeText: { ...Typography.heading2, fontWeight: '800', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  });
