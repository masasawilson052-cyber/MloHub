import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Typography } from '../../theme/typography';
import { Spacing } from '../../theme/spacing';
import { ThemeColors } from '../../theme/palettes';

export interface StageProgressProps {
  stageIndex: number;
  isPickup: boolean;
}

export const StageProgress: React.FC<StageProgressProps> = ({
  stageIndex,
  isPickup,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const reducedMotion = useReducedMotion();
  const pulse = useSharedValue(1);

  useEffect(() => {
    if (reducedMotion) {
      pulse.value = 1;
      return;
    }
    pulse.value = withRepeat(
      withSequence(
        withTiming(1.35, { duration: 900, easing: Easing.inOut(Easing.ease) }),
        withTiming(1, { duration: 900, easing: Easing.inOut(Easing.ease) })
      ),
      -1,
      false
    );
  }, [reducedMotion, pulse]);

  const pulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
  }));

  const labels = isPickup
    ? [
        t('trackingDotPlaced'),
        t('trackingDotAccepted'),
        t('trackingDotCooking'),
        t('trackingDotReady'),
      ]
    : [
        t('trackingDotPlaced'),
        t('trackingDotAccepted'),
        t('trackingDotCooking'),
        t('trackingDotOnTheWay'),
        t('trackingDotDelivered'),
      ];

  return (
    <View style={styles.wrap}>
      <View style={styles.dotsRow}>
        {labels.map((label, idx) => {
          const isDone = idx < stageIndex;
          const isCurrent = idx === stageIndex;
          const lineDone = idx < stageIndex;

          return (
            <React.Fragment key={label}>
              <View style={styles.nodeCol}>
                {isCurrent ? (
                  <Animated.View style={[styles.dotCurrentRing, pulseStyle]}>
                    <View style={styles.dotDone} />
                  </Animated.View>
                ) : (
                  <View style={isDone ? styles.dotDone : styles.dotFuture} />
                )}
              </View>
              {idx < labels.length - 1 ? (
                <View
                  style={[
                    styles.connector,
                    { backgroundColor: lineDone ? colors.primary : colors.borderStrong },
                  ]}
                />
              ) : null}
            </React.Fragment>
          );
        })}
      </View>

      <View style={styles.labelsRow}>
        {labels.map((label, idx) => {
          const active = idx <= stageIndex;
          return (
            <Text
              key={label}
              style={[
                styles.label,
                { color: active ? colors.textPrimary : colors.textMuted },
              ]}
              numberOfLines={1}
            >
              {label}
            </Text>
          );
        })}
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrap: {
      paddingVertical: Spacing.sm,
      gap: Spacing.xs,
    },
    dotsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Spacing.sm,
    },
    nodeCol: {
      width: 18,
      height: 18,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dotDone: {
      width: 12,
      height: 12,
      borderRadius: 6,
      backgroundColor: colors.primary,
    },
    dotCurrentRing: {
      width: 18,
      height: 18,
      borderRadius: 9,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dotFuture: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: colors.borderStrong,
    },
    connector: {
      flex: 1,
      height: 2.5,
      borderRadius: 2,
    },
    labelsRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
    },
    label: {
      ...Typography.labelSmall,
      fontWeight: '700',
      flex: 1,
      textAlign: 'center',
    },
  });
