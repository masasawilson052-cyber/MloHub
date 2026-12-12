import React, { useMemo } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Chip } from '../ui';
import { PopularSearchTerm } from '../../types/exploreSearch';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';

export interface ExploreRecentAndPopularProps {
  recentSearches: string[];
  popularTerms: PopularSearchTerm[];
  onSelectQuery: (term: string) => void;
  onClearRecent: () => void;
}

export const ExploreRecentAndPopular: React.FC<ExploreRecentAndPopularProps> = ({
  recentSearches,
  popularTerms,
  onSelectQuery,
  onClearRecent,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (recentSearches.length === 0 && popularTerms.length === 0) return null;

  return (
    <View style={styles.container}>
      {recentSearches.length > 0 ? (
        <View style={styles.block}>
          <View style={styles.headerRow}>
            <Text style={styles.heading}>{t('discoveryRecentSearches')}</Text>
            <TouchableOpacity onPress={onClearRecent} activeOpacity={0.75} accessibilityRole="button">
              <Text style={styles.clearAction}>{t('discoveryClearRecent')}</Text>
            </TouchableOpacity>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
            {recentSearches.map((term) => (
              <Chip
                key={term}
                label={term}
                icon={<Ionicons name="time-outline" size={14} color={colors.textSecondary} />}
                onPress={() => onSelectQuery(term)}
              />
            ))}
          </ScrollView>
        </View>
      ) : null}

      {popularTerms.length > 0 ? (
        <View style={styles.block}>
          <Text style={styles.heading}>{t('discoveryPopularNearYou')}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
            {popularTerms.map((item) => {
              const label = language === 'sw' && item.termSw ? item.termSw : item.termEn;
              return (
                <Chip
                  key={`${item.termEn}-${item.termSw}`}
                  label={label}
                  icon={<Ionicons name="trending-up-outline" size={14} color={colors.primary} />}
                  onPress={() => onSelectQuery(label)}
                />
              );
            })}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      gap: Spacing.sm,
      marginBottom: Spacing.md,
    },
    block: {
      gap: Spacing.xs,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    heading: {
      ...Typography.labelLarge,
      color: colors.textSecondary,
    },
    clearAction: {
      ...Typography.labelLarge,
      color: colors.primary,
    },
    chipsRow: {
      flexDirection: 'row',
      gap: Spacing.xs + 2,
      paddingRight: Spacing.sm,
    },
  });
