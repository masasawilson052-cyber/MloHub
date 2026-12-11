import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { NewRestaurantNearYou } from '../../types/domain';
import { Radii, Spacing } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { FoodImage } from '../ui/FoodImage';

interface Props {
  restaurants: NewRestaurantNearYou[];
  language: 'en' | 'sw';
}

export const NewNearYouRow: React.FC<Props> = ({ restaurants, language }) => {
  const { colors } = useTheme();
  const router = useRouter();
  const isSw = language === 'sw';

  if (!restaurants || restaurants.length === 0) return null;

  return (
    <View style={styles.wrapper}>
      <View style={styles.headerRow}>
        <View>
          <Text style={[styles.eyebrow, { color: colors.info }]}>
            {isSw ? 'MIPYA KWENYE MLOHUB' : 'NEW ON MLOHUB'}
          </Text>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {isSw ? 'Mipya karibu nawe' : 'New near you'}
          </Text>
        </View>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.rowContent}
      >
        {restaurants.map((r) => (
          <TouchableOpacity
            key={r.restaurantId}
            style={[
              styles.card,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
            activeOpacity={0.86}
            onPress={() => router.push(`/restaurant/${r.restaurantId}` as any)}
          >
            <View style={[styles.imageWrap, { backgroundColor: colors.surface }]}>
              {r.coverImageUrl ? (
                <FoodImage
                  source={r.coverImageUrl}
                  cardSource={r.coverCardUrl}
                  targetWidth={400}
                  style={StyleSheet.absoluteFill}
                  alt={r.restaurantName}
                />
              ) : (
                <View style={styles.fallbackIcon}>
                  <Ionicons name="storefront-outline" size={28} color={colors.textMuted} />
                </View>
              )}
              <View style={[styles.newPill, { backgroundColor: colors.info }]}>
                <Text style={[styles.newPillText, { color: colors.onPrimary }]}>
                  {isSw ? 'Mpya' : 'New'}
                </Text>
              </View>
              {r.distanceKm != null && (
                <View style={styles.distPill}>
                  <Text style={styles.distPillText}>{r.distanceKm.toFixed(1)} km</Text>
                </View>
              )}
            </View>

            <View style={styles.body}>
              <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={1}>
                {r.restaurantName}
              </Text>
              <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
                {[r.cuisine, r.neighborhood].filter(Boolean).join(' • ')}
              </Text>
              <View style={styles.footer}>
                <Text style={[styles.prep, { color: colors.textMuted }]}>
                  ⏱ {r.estimatedPrepTimeMinutes} {isSw ? 'dak' : 'min'}
                </Text>
                {r.minPriceTzs > 0 ? (
                  <Text style={[styles.price, { color: colors.primary }]}>
                    TZS {r.minPriceTzs.toLocaleString()}+
                  </Text>
                ) : null}
              </View>
            </View>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    marginBottom: Spacing.xl,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginBottom: Spacing.sm,
  },
  eyebrow: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  title: {
    fontSize: 19,
    fontWeight: '900',
    marginTop: 2,
  },
  rowContent: {
    gap: 12,
    paddingRight: 8,
  },
  card: {
    width: 224,
    borderRadius: Radii.md,
    borderWidth: 1,
    overflow: 'hidden',
  },
  imageWrap: {
    height: 112,
    width: '100%',
    position: 'relative',
  },
  fallbackIcon: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newPill: {
    position: 'absolute',
    top: 8,
    left: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.full,
  },
  newPillText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  distPill: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: Radii.full,
  },
  distPillText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
  },
  body: {
    padding: 10,
    gap: 4,
  },
  name: {
    fontSize: 14,
    fontWeight: '800',
  },
  meta: {
    fontSize: 12,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  prep: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  price: {
    fontSize: 11.5,
    fontWeight: '800',
  },
});
