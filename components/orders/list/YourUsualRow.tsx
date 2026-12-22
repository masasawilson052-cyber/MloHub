import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLanguage } from '../../../context/LanguageContext';
import { useTheme } from '../../../context/ThemeContext';
import {
  ReorderServerPreview,
  computeReorderPreviewTotal,
  previewOrderAgain,
} from '../../../services/cart/reorderOrder';
import { formatTzs } from '../../../utils/format';
import { Radii } from '../../../theme/radius';
import { Spacing } from '../../../theme/spacing';
import { Typography } from '../../../theme/typography';
import { ThemeColors } from '../../../theme/palettes';
import { UsualOrderCandidate } from './findUsualOrders';

export interface YourUsualRowProps {
  candidates: UsualOrderCandidate[];
  onPressAgain: (_candidate: UsualOrderCandidate, _preview?: ReorderServerPreview) => void;
}

export const YourUsualRow: React.FC<YourUsualRowProps> = ({
  candidates,
  onPressAgain,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const [previews, setPreviews] = useState<Record<string, ReorderServerPreview>>({});

  useEffect(() => {
    let active = true;
    // Lazy fetch at most 5 candidates, cached in session by previewOrderAgain
    const targets = candidates.slice(0, 5);
    for (const c of targets) {
      void previewOrderAgain(c.sampleOrder.id)
        .then((pv) => {
          if (active) {
            setPreviews((prev) => ({ ...prev, [c.sampleOrder.id]: pv }));
          }
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [candidates]);

  if (candidates.length === 0) return null;

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>{t('ordersUsualHeading')}</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {candidates.map((cand) => {
          const pv = previews[cand.sampleOrder.id];
          const isClosed = cand.isClosed || (pv ? !pv.restaurant_available : false);
          const { totalTzs } = computeReorderPreviewTotal(pv ?? null);
          const displayTotal = pv ? totalTzs : cand.sampleOrder.subtotalTzs || cand.sampleOrder.totalTzs;

          return (
            <View key={cand.restaurantId} style={styles.card}>
              <Text style={styles.restName} numberOfLines={1}>
                {cand.restaurantName}
              </Text>
              <Text style={styles.itemsLine} numberOfLines={2}>
                {cand.itemsLine}
              </Text>

              <View style={styles.bottomRow}>
                {isClosed ? (
                  <Text style={styles.closedText}>
                    {cand.opensAt
                      ? t('ordersUsualOpensAt').replace('{time}', cand.opensAt)
                      : t('reorderClosedNoTime')}
                  </Text>
                ) : (
                  <>
                    <Text style={styles.price}>{formatTzs(displayTotal)}</Text>
                    <TouchableOpacity
                      style={styles.againBtn}
                      onPress={() => onPressAgain(cand, pv)}
                      accessibilityRole="button"
                    >
                      <Text style={styles.againBtnText}>{t('ordersUsualAgainBtn')}</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    section: {
      gap: Spacing.sm,
    },
    heading: {
      ...Typography.body,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    scrollContent: {
      gap: Spacing.sm,
      paddingRight: Spacing.md,
    },
    card: {
      width: 210,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      justifyContent: 'space-between',
      gap: Spacing.xs,
    },
    restName: {
      ...Typography.body,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    itemsLine: {
      ...Typography.caption,
      color: colors.textSecondary,
      minHeight: 32,
    },
    bottomRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: Spacing.xs,
    },
    price: {
      ...Typography.bodySmall,
      fontWeight: '800',
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    againBtn: {
      backgroundColor: colors.primarySoft,
      paddingHorizontal: Spacing.md,
      paddingVertical: 6,
      borderRadius: Radii.pill,
    },
    againBtnText: {
      ...Typography.caption,
      fontWeight: '800',
      color: colors.primary,
    },
    closedText: {
      ...Typography.caption,
      color: colors.textMuted,
      fontWeight: '600',
    },
  });
