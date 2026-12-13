import { Typography } from '../../theme/typography';
import { Colors } from '../../theme/colors';
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { runtimeConfig } from '../../lib/runtimeConfig';
import { formatEnvironmentBannerText } from '../../lib/buildInfo';

/**
 * Thin yellow non-production banner displayed on every screen when
 * EXPO_PUBLIC_APP_ENV is not 'production' (local / staging / demo).
 */
export const EnvironmentBanner: React.FC = () => {
  if (runtimeConfig.isProduction || runtimeConfig.isTest) {
    return null;
  }

  return (
    <View style={styles.bar} accessibilityRole="text">
      <Text style={styles.text} numberOfLines={1}>
        {formatEnvironmentBannerText()}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  bar: {
    backgroundColor: Colors.warning,
    paddingVertical: 3,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 999,
  },
  text: {
    color: Colors.textPrimary,
    fontSize: Typography.caption.fontSize,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
});
