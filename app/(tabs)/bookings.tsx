import { useEffect } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTheme } from '../../context/ThemeContext';

export default function BookingsRedirectScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ bookingId?: string }>();
  const { colors } = useTheme();

  useEffect(() => {
    const dest = params.bookingId
      ? `/(tabs)/orders?bookingId=${encodeURIComponent(params.bookingId)}`
      : '/(tabs)/orders';
    router.replace(dest as any);
  }, [params.bookingId, router]);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ActivityIndicator size="small" color={colors.primary} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
