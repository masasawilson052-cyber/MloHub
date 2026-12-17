import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { formatTzs } from '../../../utils/formatters';
import { RestaurantPromotionRow } from '../../../repositories/promotions.repository';

interface RestaurantOfferCardProps {
  offer: RestaurantPromotionRow;
  onStatusChange: (id: string, next: 'ACTIVE' | 'PAUSED' | 'ENDED') => void;
}

export const RestaurantOfferCard: React.FC<RestaurantOfferCardProps> = ({
  offer,
  onStatusChange,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.offerHead}>
        <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
          {offer.kind} · {offer.status}
        </Text>
        <View style={styles.actionsRow}>
          {offer.status === 'ACTIVE' ? (
            <TouchableOpacity
              onPress={() => onStatusChange(offer.id, 'PAUSED')}
              style={[styles.actionBtn, { borderColor: colors.border }]}
            >
              <Text style={[styles.actionText, { color: colors.textPrimary }]}>
                {t('portalOffersPauseBtn')}
              </Text>
            </TouchableOpacity>
          ) : offer.status === 'PAUSED' ? (
            <TouchableOpacity
              onPress={() => onStatusChange(offer.id, 'ACTIVE')}
              style={[styles.actionBtn, { borderColor: colors.primary }]}
            >
              <Text style={[styles.actionText, { color: colors.primary }]}>
                {t('portalOffersResumeBtn')}
              </Text>
            </TouchableOpacity>
          ) : null}
          {offer.status !== 'ENDED' ? (
            <TouchableOpacity
              onPress={() => onStatusChange(offer.id, 'ENDED')}
              style={[styles.actionBtn, { borderColor: colors.danger }]}
            >
              <Text style={[styles.actionText, { color: colors.danger }]}>
                {t('portalOffersEndBtn')}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      <View style={styles.metricsGrid}>
        <Text style={[styles.metricItem, { color: colors.textSecondary }]}>
          {t('portalOffersMetricOrders')}: {offer.results?.orders_count ?? 0}
        </Text>
        <Text style={[styles.metricItem, { color: colors.textSecondary }]}>
          {t('portalOffersMetricSales')}: {formatTzs(offer.results?.sales_tzs ?? 0)}
        </Text>
        <Text style={[styles.metricItem, { color: colors.textSecondary }]}>
          {t('portalOffersMetricCost')}: {formatTzs(offer.results?.discount_cost_tzs ?? 0)}
        </Text>
        <Text style={[styles.metricItem, { color: colors.textSecondary }]}>
          {t('portalOffersMetricNewCust')}: {offer.results?.new_customers_count ?? 0}
        </Text>
        <Text style={[styles.metricItem, { color: colors.textSecondary }]}>
          {t('portalOffersMetricCostPerCust')}:{' '}
          {offer.results?.cost_per_new_customer_tzs != null
            ? formatTzs(offer.results.cost_per_new_customer_tzs)
            : '—'}
        </Text>
        <Text style={[styles.metricItem, { color: colors.textSecondary }]}>
          {t('portalOffersMetricRoi')}:{' '}
          {offer.results?.sales_per_discount_tzs != null
            ? `${offer.results.sales_per_discount_tzs}x`
            : '—'}
        </Text>
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: { padding: Spacing.md, borderRadius: Radii.md, borderWidth: 1, gap: Spacing.sm },
    cardTitle: { ...Typography.labelLarge, fontWeight: '700' },
    offerHead: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: Spacing.xs,
    },
    actionsRow: { flexDirection: 'row', gap: Spacing.xs },
    actionBtn: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radii.sm, borderWidth: 1 },
    actionText: { ...Typography.caption, fontWeight: '700' },
    metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
    metricItem: { ...Typography.caption, minWidth: 130 },
  });
