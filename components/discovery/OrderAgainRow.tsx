import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { HomeOrderAgainItem } from '../../types/discoveryFeed';
import { DiscoveryFeedRepository } from '../../repositories/discoveryFeed.repository';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { formatTzs } from '../../utils/formatters';
import { pickLocalized } from '../../i18n/translate';
import { SectionHeader } from '../ui/SectionHeader';

interface OrderAgainRowProps {
  orders: HomeOrderAgainItem[];
  onReorder: (order: HomeOrderAgainItem) => Promise<void>;
}

export const OrderAgainRow: React.FC<OrderAgainRowProps> = ({ orders, onReorder }) => {
  const { colors } = useTheme();
  const { language } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const trackedRef = useRef(false);

  useEffect(() => {
    if (orders.length > 0 && !trackedRef.current) {
      trackedRef.current = true;
      void DiscoveryFeedRepository.trackRailEvent({
        stage: 'RAIL_IMPRESSION',
        railName: 'order_again',
      });
    }
  }, [orders.length]);

  if (orders.length === 0) return null;

  const title = pickLocalized(language, 'Order again', 'Agiza tena');
  const subtitle = pickLocalized(language, 'From your recent completed orders', 'Kutoka kwa maagizo yako yaliyopita');

  return (
    <View style={styles.section}>
      <SectionHeader title={title} subtitle={subtitle} style={styles.header} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {orders.map((ord) => {
          const isBusy = busyId === ord.orderId;
          const summary = ord.items.map((i) => `${i.quantity}x ${i.itemName}`).join(', ');
          return (
            <TouchableOpacity
              key={ord.orderId}
              activeOpacity={0.85}
              disabled={isBusy}
              onPress={async () => {
                setBusyId(ord.orderId);
                void DiscoveryFeedRepository.trackRailEvent({
                  stage: 'RAIL_TAP',
                  railName: 'order_again',
                  restaurantId: ord.restaurantId,
                  branchId: ord.branchId,
                });
                try {
                  await onReorder(ord);
                } finally {
                  setBusyId(null);
                }
              }}
              style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              <View style={styles.cardTop}>
                <Text style={[styles.restName, { color: colors.textPrimary }]} numberOfLines={1}>
                  {ord.restaurantName}
                </Text>
                <View style={[styles.pill, { backgroundColor: colors.primarySoft }]}>
                  {isBusy ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <>
                      <Ionicons name="refresh-outline" size={13} color={colors.primary} />
                      <Text style={[styles.pillText, { color: colors.primary }]}>
                        {pickLocalized(language, 'Reorder', 'Agiza')}
                      </Text>
                    </>
                  )}
                </View>
              </View>
              <Text style={[styles.itemsText, { color: colors.textSecondary }]} numberOfLines={2}>
                {summary || ord.orderNumber}
              </Text>
              <Text style={[styles.totalText, { color: colors.textMuted }]}>
                {formatTzs(ord.totalTzs)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    section: { marginTop: Spacing.sm },
    header: { paddingHorizontal: 0, marginBottom: Spacing.xs },
    row: { gap: Spacing.sm, paddingRight: Spacing.md },
    card: {
      width: 224,
      padding: Spacing.sm + 2,
      borderRadius: Radii.md,
      borderWidth: 1,
      justifyContent: 'space-between',
      gap: Spacing.xs,
    },
    cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.xs },
    restName: { ...Typography.labelLarge, flex: 1 },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: Radii.full,
    },
    pillText: { ...Typography.caption, fontWeight: '700' },
    itemsText: { ...Typography.bodySmall, minHeight: 34 },
    totalText: { ...Typography.caption },
  });
