import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { MloHubLogo } from '../brand/MloHubLogo';

export interface BrandedLoaderProps {
  areaName?: string | null;
  onTimeout?: () => void;
}

export const BrandedLoader: React.FC<BrandedLoaderProps> = ({ areaName, onTimeout }) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const reducedMotion = useReducedMotion();
  const pulse = useRef(new Animated.Value(0.92)).current;

  useEffect(() => {
    if (reducedMotion) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.06, duration: 550, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.92, duration: 550, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reducedMotion]);

  useEffect(() => {
    if (!onTimeout) return;
    const timer = setTimeout(onTimeout, 8000);
    return () => clearTimeout(timer);
  }, [onTimeout]);

  const label = areaName
    ? t('brandedLoaderArea', { area: areaName })
    : t('brandedLoaderGeneric');

  return (
    <View style={[styles.container, { backgroundColor: colors.appBackground }]}>
      <Animated.View style={{ transform: [{ scale: pulse }] }}>
        <MloHubLogo variant="mark" />
      </Animated.View>
      <Text style={[styles.label, { color: colors.textSecondary }]}>{label}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
    padding: Spacing.xl,
  },
  label: {
    ...Typography.body,
    textAlign: 'center',
  },
});
