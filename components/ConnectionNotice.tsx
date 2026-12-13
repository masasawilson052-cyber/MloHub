import { Typography } from '../theme/typography';
import { Colors } from '../theme/colors';
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { useLanguage } from '../context/LanguageContext';
import { translate } from '../i18n/translate';

/**
 * Global offline banner shown strictly when the device has no network connection.
 * Displays 'Hakuna mtandao' (Swahili) / 'No internet connection' (English).
 */
export function ConnectionNotice() {
  const { isOnline } = useNetworkStatus();
  const { language } = useLanguage();

  if (isOnline) return null;

  return (
    <View style={styles.bar} accessibilityRole="alert" testID="offline-banner">
      <Ionicons name="cloud-offline-outline" size={16} color={Colors.white} />
      <Text style={styles.text}>
        {translate("customer.connectionNotice.noInternetConnectionShowing", language)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: Colors.error,
    paddingVertical: 6,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  text: {
    color: Colors.white,
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
  },
});
