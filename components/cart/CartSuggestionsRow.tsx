import React, { useMemo } from 'react';
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { BrandTokens, DarkTokens } from '../../theme/tokens';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { formatMoney } from '../../utils/format';
import { RestaurantPageDish } from '../../types/restaurantPage';
import { Icon } from '../ui';

export interface CartSuggestionsRowProps {
  dishes: RestaurantPageDish[];
  onAddSuggestion: (_dish: RestaurantPageDish) => void;
}

export const CartSuggestionsRow: React.FC<CartSuggestionsRowProps> = ({
  dishes,
  onAddSuggestion,
}) => {
  const { colors, isDark } = useTheme();
  const { t, language } = useLanguage();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  if (!dishes || dishes.length === 0) return null;

  const isSw = language === 'sw';
  const visible = dishes.slice(0, 4);

  return (
    <View style={styles.section}>
      <Text style={styles.title}>{t('cartGoesWellTitle')}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {visible.map((dish) => {
          const name = isSw && dish.nameSw ? dish.nameSw : dish.nameEn;
          const imgUri = dish.photoCardUrl || dish.photoUrl;
          return (
            <View key={dish.id} style={styles.card}>
              {imgUri ? (
                <Image source={{ uri: imgUri }} style={styles.img} resizeMode="cover" />
              ) : (
                <View style={styles.imgFallback}>
                  <Text style={styles.imgInitial}>{name.slice(0, 1).toUpperCase()}</Text>
                </View>
              )}
              <View style={styles.info}>
                <Text style={styles.dishName} numberOfLines={2}>{name}</Text>
                <View style={styles.bottomRow}>
                  <Text style={styles.price}>{formatMoney(dish.priceTzs)}</Text>
                  <TouchableOpacity
                    style={styles.addBtn}
                    onPress={() => onAddSuggestion(dish)}
                    accessibilityRole="button"
                    accessibilityLabel={`${t('commonAdd') || 'Add'} ${name}`}
                  >
                    <Icon name="add" size={16} color={colors.onPrimary} />
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    section: { marginTop: Spacing.lg },
    title: { ...Typography.heading3, color: colors.textPrimary, marginBottom: Spacing.sm },
    row: { gap: Spacing.sm, paddingRight: Spacing.sm },
    card: {
      width: 146,
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    img: { width: '100%', height: 84 },
    imgFallback: {
      width: '100%',
      height: 84,
      backgroundColor: isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint,
      alignItems: 'center',
      justifyContent: 'center',
    },
    imgInitial: { ...Typography.heading2, color: colors.primary },
    info: { padding: Spacing.sm, flex: 1, justifyContent: 'space-between' },
    dishName: { ...Typography.bodySmall, fontWeight: '700', color: colors.textPrimary, minHeight: 34 },
    bottomRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: Spacing.xs },
    price: { ...Typography.caption, fontWeight: '700', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    addBtn: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
