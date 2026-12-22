import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { FOOD_CATEGORIES, FoodCategory } from '../../config/foodCategories';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { PopularSearchTerm } from '../../types/exploreSearch';
import { Icon } from '../ui/Icon';
import { pickLocalized } from './groupMixedResults';

export interface BeforeTypingProps {
  recentSearches: string[];
  popularTerms: PopularSearchTerm[];
  onSelectTerm: (_term: string) => void;
  onRemoveRecent: (_term: string) => void;
  onClearRecents: () => void;
  onSelectCategory: (_category: FoodCategory) => void;
}

export const BeforeTyping: React.FC<BeforeTypingProps> = ({
  recentSearches,
  popularTerms,
  onSelectTerm,
  onRemoveRecent,
  onClearRecents,
  onSelectCategory,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();

  return (
    <View style={styles.container}>
      {recentSearches.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
              {t('searchRecentTitle')}
            </Text>
            <TouchableOpacity onPress={onClearRecents} accessibilityRole="button">
              <Text style={[styles.clearText, { color: colors.primary }]}>
                {t('searchRecentClear')}
              </Text>
            </TouchableOpacity>
          </View>
          <View style={styles.list}>
            {recentSearches.map((term) => (
              <View
                key={term}
                style={[styles.recentRow, { borderBottomColor: colors.border }]}
              >
                <TouchableOpacity
                  style={styles.recentMain}
                  onPress={() => onSelectTerm(term)}
                  accessibilityRole="button"
                >
                  <Icon name="clock" size={16} color={colors.textMuted} />
                  <Text style={[styles.recentText, { color: colors.textPrimary }]} numberOfLines={1}>
                    {term}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => onRemoveRecent(term)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel={t('searchRemoveRecentA11y')}
                >
                  <Icon name="close" size={16} color={colors.textMuted} />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {popularTerms.length > 0 ? (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
            {t('searchPopularTitle')}
          </Text>
          <View style={styles.chipsWrap}>
            {popularTerms.map((item) => {
              const label = pickLocalized(language, item.termEn, item.termSw);
              return (
                <TouchableOpacity
                  key={`${item.termEn}-${item.termSw}`}
                  onPress={() => onSelectTerm(label)}
                  style={[
                    styles.popularChip,
                    {
                      backgroundColor: colors.cardElevated,
                      borderColor: colors.border,
                    },
                  ]}
                  accessibilityRole="button"
                >
                  <Icon name="flame" size={14} color={colors.primary} />
                  <Text style={[styles.popularText, { color: colors.textPrimary }]}>{label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      ) : null}

      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
          {t('searchCravingTitle')}
        </Text>
        <View style={styles.grid}>
          {FOOD_CATEGORIES.map((cat) => (
            <TouchableOpacity
              key={cat.id}
              onPress={() => onSelectCategory(cat)}
              style={[
                styles.tile,
                {
                  backgroundColor: colors.cardElevated,
                  borderColor: colors.border,
                },
              ]}
              accessibilityRole="button"
            >
              <View style={[styles.tileIcon, { backgroundColor: colors.primarySoft }]}>
                <Icon name="food" size={16} color={colors.primary} />
              </View>
              <Text style={[styles.tileLabel, { color: colors.textPrimary }]} numberOfLines={1}>
                {pickLocalized(language, cat.labelEn, cat.labelSw)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: Spacing.lg,
    paddingTop: Spacing.sm,
  },
  section: {
    gap: Spacing.sm,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    ...Typography.heading,
  },
  clearText: {
    ...Typography.label,
  },
  list: {
    gap: 2,
  },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
  },
  recentMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  recentText: {
    ...Typography.body,
    flex: 1,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  popularChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: Radii.pill,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
  },
  popularText: {
    ...Typography.label,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  tile: {
    width: '48%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: 1,
  },
  tileIcon: {
    width: 32,
    height: 32,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileLabel: {
    ...Typography.label,
    flex: 1,
  },
});
