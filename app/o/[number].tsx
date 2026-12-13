import { Colors } from '../../theme/colors';
import React, { useEffect } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '../../context/AuthContext';
import { authStorage } from '../../lib/authStorage';

export default function OrderShortLinkRedirect() {
  const { number } = useLocalSearchParams<{ number: string }>();
  const router = useRouter();
  const { user, loading } = useAuth();

  useEffect(() => {
    if (loading) return;

    const route = async () => {
      const orderNumber = String(number || '').trim();
      if (!orderNumber) {
        router.replace('/(tabs)/orders');
        return;
      }

      if (user) {
        router.replace(`/(tabs)/orders?order=${orderNumber}` as any);
      } else {
        await authStorage.setItem('PENDING_ORDER_TRACKING', orderNumber);
        router.replace('/auth/login');
      }
    };

    route();
  }, [user, loading, number, router]);

  return (
    <View style={styles.container}>
      <ActivityIndicator size="large" color={Colors.textMuted} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.white,
  },
});
