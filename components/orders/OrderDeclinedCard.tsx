import { useThemedStyles } from '../../hooks/useThemedStyles';
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Order } from '../../types/domain';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useCustomerLocation } from '../../context/CustomerLocationContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing, Radii, Typography } from '../../constants/theme';
import { inferDeclineReasonCode } from '../../utils/orderDeclineReasons';
import { DiscoveryFeedRepository } from '../../repositories/discoveryFeed.repository';
import { DiscoveryFeedItem } from '../../types/discoveryFeed';

import { translate } from '../../i18n/translate';
import { formatNumber } from '../../utils/format';
export interface OrderDeclinedCardProps {
  order: Order;
  onSelectAlternative?: () => void;
}

export const OrderDeclinedCard: React.FC<OrderDeclinedCardProps> = ({
  order,
  onSelectAlternative,
}) => {
  const router = useRouter();
  const { t } = useLanguage();
  const { colors } = useTheme();
  const { location } = useCustomerLocation();
  const styles = useThemedStyles(createStyles);

  const [alternatives, setAlternatives] = useState<DiscoveryFeedItem[]>([]);
  const [loadingAlts, setLoadingAlts] = useState(true);

  const isDeclinedOrCancelled =
    order.status === 'CANCELLED' || order.status === 'REJECTED';

  useEffect(() => {
    if (!isDeclinedOrCancelled) return;
    let active = true;
    const lat = location.latitude ?? -6.7924;
    const lng = location.longitude ?? 39.2083;
    DiscoveryFeedRepository.getDiscoveryFeed({
      latitude: lat,
      longitude: lng,
      service: order.fulfillmentType === 'Takeaway' ? 'PICKUP' : 'DELIVERY',
      sort: 'RECOMMENDED',
      filters: { openNow: true },
      limit: 6,
    })
      .then((res) => {
        if (!active) return;
        const filtered = (res.primary || res.all || [])
          .filter((b: DiscoveryFeedItem) => b.restaurantId !== order.restaurantId && b.openNow)
          .slice(0, 3);
        setAlternatives(filtered);
      })
      .catch(() => {
        if (active) setAlternatives([]);
      })
      .finally(() => {
        if (active) setLoadingAlts(false);
      });
    return () => {
      active = false;
    };
  }, [isDeclinedOrCancelled, order.restaurantId, order.fulfillmentType, location.latitude, location.longitude]);

  if (!isDeclinedOrCancelled) return null;

  const code = inferDeclineReasonCode(order.cancellationReasonCode, order.cancellationReason);
  const reasonKey = `declineReason${code}` as any;
  const reasonLabel =
    code === 'OTHER' && order.cancellationReason && order.cancellationReason.trim().length >= 3
      ? order.cancellationReason.trim()
      : t(reasonKey);

  const headline = t('orderDeclinedHeadline')
    .replace('{restaurant}', order.restaurantName || 'Restaurant')
    .replace('{reason}', reasonLabel);

  const amountStr = formatNumber(Number(order.totalTzs || 0));
  const hasPaid = order.paymentStatus === 'SUCCESS' || order.paymentStatus === 'REFUNDED';
  const refundText =
    order.paymentStatus === 'REFUNDED'
      ? t('orderDeclinedRefundConfirmed').replace('{amount}', amountStr)
      : t('orderDeclinedRefundPending').replace('{amount}', amountStr);

  return (
    <View style={styles.container}>
      <View style={styles.alertCard}>
        <View style={styles.headerRow}>
          <View style={styles.iconWrap}>
            <Ionicons name="close-circle-outline" size={22} color={colors.danger} />
          </View>
          <Text style={styles.headline}>{headline}</Text>
        </View>

        {hasPaid && (
          <View style={styles.refundRow}>
            <Ionicons name="wallet-outline" size={16} color={colors.success} />
            <Text style={styles.refundText}>{refundText}</Text>
          </View>
        )}
      </View>

      <View style={styles.similarSection}>
        <Text style={styles.similarTitle}>{t('orderDeclinedSimilarTitle')}</Text>
        {loadingAlts ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={styles.loadingText}>{t('orderDeclinedSimilarLoading')}</Text>
          </View>
        ) : (
          alternatives.map((alt) => (
            <TouchableOpacity
              key={`${alt.restaurantId}-${alt.branchId}`}
              style={styles.altCard}
              activeOpacity={0.85}
              onPress={() => {
                onSelectAlternative?.();
                router.push(`/restaurant/${alt.restaurantId}` as any);
              }}
            >
              <View style={styles.altInfo}>
                <Text style={styles.altName} numberOfLines={1}>
                  {alt.restaurantName}
                </Text>
                <Text style={styles.altMeta} numberOfLines={1}>
                  {alt.cuisine} · {alt.areaLabel} · {alt.etaMin}–{alt.etaMax}{' '}{translate("common.ui.min")}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.primary} />
            </TouchableOpacity>
          ))
        )}
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { gap: Spacing.md, marginBottom: Spacing.md },
    alertCard: {
      backgroundColor: colors.dangerSoft,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      borderWidth: 1,
      borderColor: colors.danger,
      gap: Spacing.sm,
    },
    headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
    iconWrap: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headline: { ...Typography.body, fontWeight: '700', color: colors.text, flex: 1, lineHeight: 20 },
    refundRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.surface,
      padding: Spacing.sm,
      borderRadius: Radii.md,
    },
    refundText: { ...Typography.caption, color: colors.textSecondary, flex: 1, lineHeight: 18 },
    similarSection: { gap: Spacing.xs },
    similarTitle: { ...Typography.H3, color: colors.text },
    loadingRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, paddingVertical: Spacing.sm },
    loadingText: { ...Typography.caption, color: colors.textMuted },
    altCard: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.md,
      padding: Spacing.sm,
    },
    altInfo: { flex: 1, marginRight: Spacing.sm },
    altName: { ...Typography.body, fontWeight: '700', color: colors.text },
    altMeta: { ...Typography.caption, color: colors.textSecondary, marginTop: 2 },
  });
