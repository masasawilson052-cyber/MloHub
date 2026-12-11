import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { runtimeConfig } from '../../lib/runtimeConfig';

/**
 * Thin yellow non-production banner displayed on every screen when
 * EXPO_PUBLIC_APP_ENV is not 'production' (local / staging / demo).
 */
export const EnvironmentBanner: React.FC = () => {
  if (runtimeConfig.isProduction || runtimeConfig.isTest) {
    return null;
  }

  const tag = runtimeConfig.isStaging
    ? 'STAGING'
    : runtimeConfig.isDemo
    ? 'DEMO'
    : 'LOCAL';

  return (
    <View style={styles.bar} accessibilityRole="text">
      <Text style={styles.text} numberOfLines={1}>
        MAJARIBIO / DEMO • {tag}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  bar: {
    backgroundColor: '#FACC15',
    paddingVertical: 3,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 999,
  },
  text: {
    color: '#1F2937',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
});
