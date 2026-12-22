import React, { useMemo } from 'react';
import { View, Text, FlatList, TouchableOpacity, StyleSheet } from 'react-native';
import { FOOD_CATEGORIES, FoodCategory } from '../../config/foodCategories';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { pickLocalized } from '../../i18n/translate';
import { Icon, IconName, SectionHeader } from '../ui';
import { BrandTokens, DarkTokens } from '../../theme/tokens';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';

export interface CravingRowProps {
  onSelectCategory: (_category: FoodCategory) => void;
}

const CATEGORY_ICON_MAP: Record<string, IconName> = {
  breakfast: 'cafe',
  pilau: 'flame',
  chipsi: 'fastFood',
  nyama_choma: 'flame',
  seafood: 'fish',
  mama_ntilie: 'dineIn',
  juice_snacks: 'sparkles',
  healthy: 'food',
};

export const CravingRow: React.FC<CravingRowProps> = ({ onSelectCategory }) => {
  const { colors, isDark } = useTheme();
  const { t, language } = useLanguage();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  return (
    <View style={styles.section}>
      <SectionHeader title={t('homeCravingTitle')} />
      <FlatList
        horizontal
        data={FOOD_CATEGORIES}
        keyExtractor={(item) => item.id}
        initialNumToRender={5}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => {
          const label = pickLocalized(language, item.labelEn, item.labelSw);
          const iconName: IconName = CATEGORY_ICON_MAP[item.id] ?? 'dineIn';
          return (
            <TouchableOpacity
              style={styles.chip}
              onPress={() => onSelectCategory(item)}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={label}
            >
              <View style={styles.circle}>
                <Icon name={iconName} size={24} color={colors.primary} />
              </View>
              <Text style={styles.label} numberOfLines={2}>
                {label}
              </Text>
            </TouchableOpacity>
          );
        }}
      />
    </View>
  );
};

const createStyles = (colors: ThemeColors, isDark: boolean) =>
  StyleSheet.create({
    section: {
      marginTop: Spacing.md,
    },
    listContent: {
      paddingHorizontal: Spacing.md,
      gap: Spacing.sm + 4,
    },
    chip: {
      width: 72,
      alignItems: 'center',
      gap: 6,
    },
    circle: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: isDark ? DarkTokens.orangeTint : BrandTokens.orangeTint,
      alignItems: 'center',
      justifyContent: 'center',
    },
    label: {
      ...Typography.caption,
      color: colors.textPrimary,
      fontWeight: '700',
      textAlign: 'center',
    },
  });
