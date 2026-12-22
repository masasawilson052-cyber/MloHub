import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Order } from '../../../types/domain';
import { useLanguage } from '../../../context/LanguageContext';
import { useTheme } from '../../../context/ThemeContext';
import { useToast } from '../../../context/ToastContext';
import { useCartInteraction } from '../../../hooks/useCartInteraction';
import { useCart } from '../../../context/CartContext';
import {
  ReorderServerPreview,
  computeReorderPreviewTotal,
  executeOrderAgain,
  previewOrderAgain,
} from '../../../services/cart/reorderOrder';
import { formatTzs } from '../../../utils/format';
import { Radii } from '../../../theme/radius';
import { Spacing } from '../../../theme/spacing';
import { Typography } from '../../../theme/typography';
import { ThemeColors } from '../../../theme/palettes';
import { BottomSheet } from '../../ui/BottomSheet';
import { Button } from '../../ui/Button';

export interface ReorderSheetProps {
  visible: boolean;
  order: Order | null;
  initialPreview?: ReorderServerPreview | null;
  onClose: () => void;
}

export const ReorderSheet: React.FC<ReorderSheetProps> = ({
  visible,
  order,
  initialPreview,
  onClose,
}) => {
  const router = useRouter();
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const { requestAddToCart } = useCartInteraction();
  const { setIsCartOpen } = useCart();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const [preview, setPreview] = useState<ReorderServerPreview | null>(initialPreview ?? null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (!visible || !order) return;
    if (initialPreview) {
      setPreview(initialPreview);
      setErrorMsg(null);
      return;
    }
    let active = true;
    setLoading(true);
    setErrorMsg(null);
    void previewOrderAgain(order.id)
      .then((res) => {
        if (active) setPreview(res);
      })
      .catch((err: unknown) => {
        if (active) {
          setPreview(null);
          setErrorMsg(err instanceof Error ? err.message : t('reorderLookupError'));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [visible, order?.id, initialPreview, t]);

  if (!order) return null;

  const restaurant = order.restaurantName || 'Restaurant';
  const { availableCount, totalCount, totalTzs } = computeReorderPreviewTotal(preview);

  const handleConfirmAdd = async () => {
    if (!preview || !preview.restaurant_available || availableCount === 0 || adding) return;
    setAdding(true);
    try {
      const res = await executeOrderAgain({
        order,
        preview,
        addToCart: async (item) =>
          requestAddToCart({
            dishId: item.dishId,
            dishName: item.dishName,
            dishNameSwahili: item.dishNameSwahili,
            description: item.description,
            priceTzs: item.priceTzs,
            basePriceTzs: item.basePriceTzs,
            imageUrl: item.imageUrl,
            restaurantId: item.restaurantId,
            restaurantName: item.restaurantName,
            branchId: item.branchId,
            quantity: item.quantity,
            notes: item.notes,
            selectedModifiers: item.modifiers,
          }),
      });
      if (res.status === 'SUCCESS') {
        onClose();
        setIsCartOpen(true);
      } else if (res.status === 'LOOKUP_FAILED') {
        showToast(res.reason, 'error');
      }
    } finally {
      setAdding(false);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={t('reorderTitle').replace('{restaurant}', restaurant)}
      subtitle={t('reorderSubtitle')}
      snapPoints={[0.65, 0.85]}
    >
      <View style={styles.body}>
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="small" color={colors.primary} />
          </View>
        ) : errorMsg ? (
          <Text style={styles.errorText}>{errorMsg}</Text>
        ) : preview ? (
          <>
            {!preview.restaurant_available ? (
              <View style={styles.closedBanner}>
                <Text style={styles.closedText}>
                  {preview.opens_at
                    ? t('reorderClosedNote')
                        .replace('{restaurant}', restaurant)
                        .replace('{time}', preview.opens_at)
                    : t('reorderClosedNoTime')}
                </Text>
              </View>
            ) : null}

            {preview.available_items.map((it) => (
              <View key={`av-${it.menu_item_id}`} style={styles.itemRow}>
                <Text style={styles.itemName}>{`${it.quantity} × ${it.name}`}</Text>
                <Text style={styles.itemPrice}>
                  {formatTzs((it.price_tzs || 0) * Math.max(1, it.quantity || 1))}
                </Text>
              </View>
            ))}

            {preview.price_changed_items.map((it) => (
              <View key={`pc-${it.menu_item_id}`} style={styles.itemRow}>
                <View style={styles.itemLeft}>
                  <Text style={styles.itemName}>{`${it.quantity} × ${it.name}`}</Text>
                  <Text style={styles.wasPrice}>
                    {t('reorderWasPrice').replace(
                      '{amount}',
                      formatTzs((it.historical_price_tzs || 0) * Math.max(1, it.quantity || 1))
                    )}
                  </Text>
                </View>
                <Text style={styles.newPrice}>
                  {formatTzs((it.current_price_tzs || 0) * Math.max(1, it.quantity || 1))}
                </Text>
              </View>
            ))}

            {preview.unavailable_items.map((it, idx) => (
              <View key={`un-${it.menu_item_id || idx}`} style={styles.unavailBox}>
                <View style={styles.itemRow}>
                  <Text style={styles.unavailName}>{it.name}</Text>
                  <Text style={styles.soldOutText}>{t('reorderSoldOutToday')}</Text>
                </View>
                <TouchableOpacity
                  onPress={() => {
                    onClose();
                    router.push(`/restaurant/${encodeURIComponent(order.restaurantId)}` as any);
                  }}
                  accessibilityRole="button"
                >
                  <Text style={styles.swapLink}>
                    {t('reorderSwapLink').replace('{item}', it.name)}
                  </Text>
                </TouchableOpacity>
              </View>
            ))}

            {preview.restaurant_available && availableCount > 0 ? (
              <View style={styles.footer}>
                <Text style={styles.summaryText}>
                  {t('reorderSummaryCount')
                    .replace('{available}', String(availableCount))
                    .replace('{total}', String(totalCount))
                    .replace('{amount}', formatTzs(totalTzs))}
                </Text>
                <Button
                  title={t('reorderAddToCart').replace('{amount}', formatTzs(totalTzs))}
                  onPress={() => void handleConfirmAdd()}
                  loading={adding}
                  fullWidth
                />
                <Text style={styles.noteText}>{t('reorderNothingPaidNote')}</Text>
              </View>
            ) : null}
          </>
        ) : null}
      </View>
    </BottomSheet>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    body: {
      gap: Spacing.md,
    },
    center: {
      paddingVertical: Spacing.lg,
      alignItems: 'center',
    },
    errorText: {
      ...Typography.bodySmall,
      color: colors.error,
      textAlign: 'center',
    },
    closedBanner: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.md,
      padding: Spacing.md,
    },
    closedText: {
      ...Typography.bodySmall,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    itemRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    itemLeft: {
      flex: 1,
      gap: 2,
    },
    itemName: {
      ...Typography.body,
      fontWeight: '700',
      color: colors.textPrimary,
      flex: 1,
    },
    itemPrice: {
      ...Typography.body,
      fontWeight: '700',
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    wasPrice: {
      ...Typography.caption,
      color: colors.textMuted,
      textDecorationLine: 'line-through',
    },
    newPrice: {
      ...Typography.body,
      fontWeight: '800',
      color: colors.primary,
      fontVariant: ['tabular-nums'],
    },
    unavailBox: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.md,
      padding: Spacing.sm,
      gap: 4,
    },
    unavailName: {
      ...Typography.bodySmall,
      color: colors.textMuted,
      textDecorationLine: 'line-through',
      flex: 1,
    },
    soldOutText: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.error,
    },
    swapLink: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.primary,
    },
    footer: {
      gap: Spacing.sm,
      paddingTop: Spacing.sm,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    summaryText: {
      ...Typography.bodySmall,
      fontWeight: '700',
      color: colors.textPrimary,
      textAlign: 'center',
    },
    noteText: {
      ...Typography.caption,
      color: colors.textSecondary,
      textAlign: 'center',
    },
  });
