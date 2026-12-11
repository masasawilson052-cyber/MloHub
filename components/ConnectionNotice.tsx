import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { useLanguage } from '../context/LanguageContext';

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
      <Ionicons name="cloud-offline-outline" size={16} color="#FFFFFF" />
      <Text style={styles.text}>
        {language === 'sw'
          ? 'Hakuna mtandao — unaona taarifa zilizohifadhiwa'
          : 'No internet connection — showing saved data'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: '#B91C1C',
    paddingVertical: 6,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  text: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
});
