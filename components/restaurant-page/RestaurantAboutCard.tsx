import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { Icon } from '../ui';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { RestaurantPageData } from '../../types/restaurantPage';
import { formatTzs } from '../../utils/formatters';
import { isOpen24Hours } from '../../utils/openingStatus';
import { RestaurantLocationCard } from './RestaurantLocationCard';
import { getShortWeekdayLabel } from './restaurantPageHelpers';

export interface RestaurantAboutCardProps {
  page: RestaurantPageData;
  onPressReviews: () => void;
}

export const RestaurantAboutCard: React.FC<RestaurantAboutCardProps> = ({
  page,
  onPressReviews,
}) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const [showWeek, setShowWeek] = useState(false);
  const styles = useMemo(() => createStyles(colors), [colors]);

  const rest = page.restaurant!;
  const branch = page.branch!;
  const todayStr = page.hours.today
    ? page.hours.today.isClosed
      ? t('restPageHoursClosedToday')
      : isOpen24Hours(page.hours.today.opensAt, page.hours.today.closesAt)
        ? t('restPageOpen24Hours')
        : `${page.hours.today.opensAt || '08:00'} – ${page.hours.today.closesAt || '22:00'}`
    : t('restPageHoursClosedToday');

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t('restPageAboutTitle', { name: rest.name })}</Text>

      <RestaurantLocationCard page={page} />

      <TouchableOpacity style={styles.row} onPress={() => setShowWeek((v) => !v)} accessibilityRole="button">
        <Icon name="clock" size={16} color={colors.textSecondary} />
        <Text style={styles.rowText}>{todayStr}</Text>
        <Icon name={showWeek ? 'chevronUp' : 'chevronDown'} size={16} color={colors.textMuted} />
      </TouchableOpacity>

      {showWeek && page.hours.week.length > 0 ? (
        <View style={styles.weekWrap}>
          {page.hours.week.map((day) => {
            const dayName = getShortWeekdayLabel(day.dayOfWeek, language);
            const val = day.isClosed
              ? t('restPageClosed')
              : isOpen24Hours(day.opensAt, day.closesAt)
                ? t('restPageOpen24Hours')
                : `${day.opensAt || '08:00'} – ${day.closesAt || '22:00'}`;
            return (
              <View key={day.dayOfWeek} style={styles.weekRow}>
                <Text style={styles.weekDay}>{dayName}</Text>
                <Text style={styles.weekVal}>{val}</Text>
              </View>
            );
          })}
        </View>
      ) : null}

      {branch.address ? (
        <View style={styles.row}>
          <Icon name="pin" size={16} color={colors.textSecondary} />
          <Text style={styles.rowText}>{branch.address}</Text>
        </View>
      ) : null}

      <View style={styles.row}>
        <Icon name="money" size={16} color={colors.textSecondary} />
        <Text style={styles.rowText}>
          {t('restPageMinOrder', { amount: formatTzs(page.serviceFacts.minOrderTzs) })}
        </Text>
      </View>

      <TouchableOpacity style={styles.reviewsRow} onPress={onPressReviews} accessibilityRole="button">
        <Icon name="star" size={16} color={colors.warning} />
        <Text style={styles.reviewsText}>
          {`${page.reviews.average != null ? page.reviews.average.toFixed(1) : '—'} · ${t('restPageRatingsCount', { count: page.reviews.count })} — ${t('restPageReadReviews')}`}
        </Text>
        <Icon name="chevronRight" size={16} color={colors.textMuted} />
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      marginHorizontal: Spacing.md,
      marginTop: Spacing.lg,
      padding: Spacing.md,
      backgroundColor: colors.card,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      gap: Spacing.sm,
    },
    title: { ...Typography.heading3, color: colors.textPrimary, fontWeight: '800' },
    row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
    rowText: { ...Typography.bodySmall, color: colors.textSecondary, flex: 1 },
    weekWrap: { paddingLeft: 24, gap: 4 },
    weekRow: { flexDirection: 'row', justifyContent: 'space-between' },
    weekDay: { ...Typography.caption, color: colors.textMuted, fontWeight: '700' },
    weekVal: { ...Typography.caption, color: colors.textSecondary },
    reviewsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      paddingTop: Spacing.xs,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    reviewsText: { ...Typography.bodySmall, color: colors.textPrimary, fontWeight: '700', flex: 1 },
  });
