import { useThemedStyles } from '../../hooks/useThemedStyles';
import { Typography } from '../../theme/typography';
import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { Colors, Spacing, Radii } from '../../constants/theme';
import { DishDiscoveryResult } from '../../types/discovery';
import { formatTzs, formatDistance } from '../../utils/formatters';
import { DishCard } from './DishCard';

import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';

import { translate } from '../../i18n/translate';
interface NoResultsViewProps {
  queryText?: string;
  maxBudget?: number;
  maxDistanceKm?: number;
  onIncreaseBudget?: () => void;
  onExpandDistance?: () => void;
  onClearFilters?: () => void;
  similarDishes?: DishDiscoveryResult[];
}

export const NoResultsView: React.FC<NoResultsViewProps> = ({
  queryText,
  maxBudget,
  maxDistanceKm,
  onIncreaseBudget,
  onExpandDistance,
  onClearFilters,
  similarDishes = [],
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.container}>
      <Text style={styles.icon}></Text>
      <Text style={styles.title}>{translate("customer.ui.noMatchingFoodFound")}</Text>

      <Text style={styles.message}>{translate("customer.ui.weCouldnTFind")}{' '}{queryText ? `"${queryText}"` : 'dishes'}
        {maxBudget ? ` under ${formatTzs(maxBudget)}` : ''}
        {maxDistanceKm ? ` within ${formatDistance(maxDistanceKm)}` : ''}.
      </Text>

      {/* Action Chips */}
      <View style={styles.actionsRow}>
        {maxBudget && onIncreaseBudget ? (
          <TouchableOpacity style={styles.actionChip} onPress={onIncreaseBudget}>
            <Text style={styles.actionChipText}>{' '}{translate("customer.ui.increaseBudget")}</Text>
          </TouchableOpacity>
        ) : null}

        {maxDistanceKm && maxDistanceKm < 10 && onExpandDistance ? (
          <TouchableOpacity style={styles.actionChip} onPress={onExpandDistance}>
            <Text style={styles.actionChipText}>{' '}{translate("customer.ui.expandRadius10Km")}</Text>
          </TouchableOpacity>
        ) : null}

        {onClearFilters ? (
          <TouchableOpacity style={[styles.actionChip, styles.clearChip]} onPress={onClearFilters}>
            <Text style={[styles.actionChipText, styles.clearChipText]}>{translate("customer.ui.clearAllFilters")}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Similar Dishes Section */}
      {similarDishes.length > 0 ? (
        <View style={styles.similarSection}>
          <Text style={styles.similarTitle}>{translate("customer.ui.similarDishesYouMightEnjoy")}</Text>
          {similarDishes.slice(0, 3).map((dish) => (
            <DishCard key={dish.menuItemId} dish={dish} showCompareButton={false} />
          ))}
        </View>
      ) : null}
    </View>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    padding: Spacing.xl,
    alignItems: 'center',
  },
  icon: {
    fontSize: Typography.display.fontSize,
    marginBottom: Spacing.sm,
  },
  title: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: Spacing.xs,
    textAlign: 'center',
  },
  message: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: Spacing.lg,
    maxWidth: 320,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginBottom: Spacing.xl,
  },
  actionChip: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radii.full,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  actionChipText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
    color: colors.primary,
  },
  clearChip: {
    backgroundColor: colors.dangerSoft,
    borderColor: colors.danger,
  },
  clearChipText: {
    color: colors.danger,
  },
  similarSection: {
    width: '100%',
    marginTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: Spacing.lg,
  },
  similarTitle: {
    fontSize: Typography.body.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: Spacing.md,
  },
});
