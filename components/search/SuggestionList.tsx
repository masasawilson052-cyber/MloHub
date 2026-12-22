import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { SearchSuggestionItem } from '../../types/exploreSearch';
import { formatTzs } from '../../utils/formatters';
import { Icon } from '../ui/Icon';
import { pickLocalized } from './groupMixedResults';
import { splitMatchHighlight } from './useSuggestions';

export interface SuggestionListProps {
  query: string;
  suggestions: SearchSuggestionItem[];
  loading: boolean;
  showFooterTip: boolean;
  onSelectSuggestion: (_item: SearchSuggestionItem) => void;
  onFillSuggestion: (_text: string) => void;
}

export const SuggestionList: React.FC<SuggestionListProps> = ({
  query,
  suggestions,
  loading,
  showFooterTip,
  onSelectSuggestion,
  onFillSuggestion,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();

  if (loading && suggestions.length === 0) {
    return (
      <View style={styles.loadingWrap}>
        <ActivityIndicator size="small" color={colors.primary} />
      </View>
    );
  }

  if (suggestions.length === 0) {
    return null;
  }

  const getIconName = (type: SearchSuggestionItem['suggestionType']) => {
    if (type === 'RESTAURANT') return 'store' as const;
    if (type === 'CUISINE') return 'sparkles' as const;
    if (type === 'RECENT') return 'clock' as const;
    return 'search' as const;
  };

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.cardElevated,
          borderColor: colors.border,
        },
      ]}
    >
      {suggestions.map((item, idx) => {
        const label = pickLocalized(language, item.labelEn, item.labelSw);
        const subtitle = pickLocalized(language, item.subtitleEn, item.subtitleSw);
        const parts = splitMatchHighlight(label, query);

        return (
          <View
            key={`${item.suggestionType}-${item.id || label}-${idx}`}
            style={[
              styles.row,
              idx < suggestions.length - 1
                ? { borderBottomWidth: 1, borderBottomColor: colors.border }
                : null,
            ]}
          >
            <TouchableOpacity
              style={styles.rowMain}
              onPress={() => onSelectSuggestion(item)}
              accessibilityRole="button"
            >
              <Icon name={getIconName(item.suggestionType)} size={16} color={colors.textSecondary} />
              <View style={styles.textCol}>
                <Text style={[styles.label, { color: colors.textPrimary }]} numberOfLines={1}>
                  {parts.prefix}
                  {parts.match ? <Text style={styles.boldMatch}>{parts.match}</Text> : null}
                  {parts.suffix}
                </Text>
                {subtitle ? (
                  <Text style={[styles.subtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                    {subtitle}
                    {item.priceTzs != null ? ` · ${formatTzs(item.priceTzs)}` : ''}
                  </Text>
                ) : item.priceTzs != null ? (
                  <Text style={[styles.subtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                    {formatTzs(item.priceTzs)}
                  </Text>
                ) : null}
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => onFillSuggestion(label)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={t('searchSuggestionFillA11y')}
              style={styles.fillBtn}
            >
              <Icon name="back" size={16} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
        );
      })}

      {showFooterTip ? (
        <View style={[styles.footerTip, { backgroundColor: colors.surfaceMuted }]}>
          <Icon name="info" size={14} color={colors.textSecondary} />
          <Text style={[styles.footerTipText, { color: colors.textSecondary }]}>
            {t('searchSuggestionsFooterTip')}
          </Text>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  loadingWrap: {
    paddingVertical: Spacing.md,
    alignItems: 'center',
  },
  card: {
    borderRadius: Radii.md,
    borderWidth: 1,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    gap: Spacing.sm,
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
  label: {
    ...Typography.body,
  },
  boldMatch: {
    fontWeight: '700',
  },
  subtitle: {
    ...Typography.caption,
  },
  fillBtn: {
    padding: 4,
  },
  footerTip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  footerTipText: {
    ...Typography.caption,
    flex: 1,
  },
});
