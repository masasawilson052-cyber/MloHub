import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { pickLocalized } from '../../i18n/translate';
import { Typography } from '../../theme/typography';
import { formatTzs } from '../../utils/format';
import { ValueOfficeRepository, type ValueMealLaneItem } from '../../repositories/valueOffice.repository';

interface ValueMealsLaneProps {
  items?: ValueMealLaneItem[];
  maxPriceTzs?: number;
  lat?: number | null;
  lng?: number | null;
  service?: 'DELIVERY' | 'PICKUP';
  onSelectRestaurant: (_restaurantId: string) => void;
}

export const ValueMealsLane: React.FC<ValueMealsLaneProps> = ({
  items: propItems,
  maxPriceTzs: propMaxPrice,
  lat,
  lng,
  service = 'DELIVERY',
  onSelectRestaurant,
}) => {
  const { language, t } = useLanguage();
  const { colors } = useTheme();
  const [fetched, setFetched] = useState<{ maxPriceTzs: number; items: ValueMealLaneItem[] }>({
    maxPriceTzs: propMaxPrice ?? 6000,
    items: propItems ?? [],
  });

  useEffect(() => {
    if (propItems) return;
    let active = true;
    void ValueOfficeRepository.getValueMealsLane(lat, lng, service, 12).then((res) => {
      if (active) setFetched({ maxPriceTzs: res.max_price_tzs, items: res.items });
    });
    return () => {
      active = false;
    };
  }, [propItems, lat, lng, service]);

  const items = propItems ?? fetched.items;
  const maxPriceTzs = propMaxPrice ?? fetched.maxPriceTzs;

  if (!items || items.length === 0) return null;

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{t('valueMealsTitle')}</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          {t('valueMealsSubtitle', { cap: formatTzs(maxPriceTzs) })}
        </Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {items.map((item) => {
          const title = pickLocalized(language, item.name_en, item.name_sw);
          const desc = pickLocalized(language, item.set_description_en || '', item.set_description_sw || '');
          return (
            <TouchableOpacity
              key={`${item.branch_id}:${item.menu_item_id}`}
              style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
              onPress={() => onSelectRestaurant(item.restaurant_id)}
              activeOpacity={0.85}
            >
              {item.photo_url ? (
                <Image source={{ uri: item.photo_url }} style={styles.image} contentFit="cover" />
              ) : (
                <View style={[styles.image, { backgroundColor: colors.background }]} />
              )}
              <View style={styles.body}>
                <Text style={[styles.badge, { color: colors.primary }]}>{t('valueMealBadge')}</Text>
                <Text style={[styles.dishName, { color: colors.textPrimary }]} numberOfLines={1}>
                  {title}
                </Text>
                {desc ? (
                  <Text style={[styles.desc, { color: colors.textSecondary }]} numberOfLines={1}>
                    {desc}
                  </Text>
                ) : null}
                <Text style={[styles.restName, { color: colors.textSecondary }]} numberOfLines={1}>
                  {item.restaurant_name}
                </Text>
                <View style={styles.footer}>
                  <Text style={[styles.price, { color: colors.textPrimary }]}>{formatTzs(item.price_tzs)}</Text>
                  <Text style={[styles.meta, { color: colors.textSecondary }]}>
                    {item.distance_m != null ? `${(item.distance_m / 1000).toFixed(1)} km` : `${Math.round(item.on_time_score)}%`}
                  </Text>
                </View>
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  section: { marginTop: 18, marginBottom: 6 },
  header: { paddingHorizontal: 16, marginBottom: 10 },
  title: { ...Typography.heading2 },
  subtitle: { ...Typography.bodySmall, marginTop: 2 },
  row: { paddingHorizontal: 16, gap: 12 },
  card: { width: 204, borderRadius: 14, borderWidth: 1, overflow: 'hidden' },
  image: { width: '100%', height: 112 },
  body: { padding: 10 },
  badge: { ...Typography.labelSmall, fontWeight: '700', marginBottom: 3 },
  dishName: { ...Typography.bodySemiBold },
  desc: { ...Typography.bodySmall, marginTop: 2 },
  restName: { ...Typography.bodySmall, marginTop: 4 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
  price: { ...Typography.price },
  meta: { ...Typography.metadata },
});
