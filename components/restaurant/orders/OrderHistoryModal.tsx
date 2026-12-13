import React, { useState, useEffect, useCallback } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Order } from '../../../types/domain';
import { PortalWorkspaceRepository } from '../../../repositories/portalWorkspace.repository';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { formatDateTime } from '../../../utils/format';
import { formatTzs } from '../../../utils/formatters';
import { translate } from '../../../i18n/translate';

export interface OrderHistoryModalProps {
  visible: boolean;
  onClose: () => void;
  restaurantId: string;
  branchId?: string;
  language: 'en' | 'sw';
}

export const OrderHistoryModal: React.FC<OrderHistoryModalProps> = ({
  visible,
  onClose,
  restaurantId,
  branchId,
  language,
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Order[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPage = useCallback(
    async (targetPage: number) => {
      if (!restaurantId) return;
      setLoading(true);
      setError(null);
      try {
        const res = await PortalWorkspaceRepository.getOrderHistory({
          restaurantId,
          branchId: branchId || null,
          dateFrom: dateFrom.trim() || null,
          dateTo: dateTo.trim() || null,
          search: search.trim() || null,
          page: targetPage,
          pageSize: 30,
        });
        setItems(res.items);
        setTotal(res.total);
        setPage(res.page);
        setHasMore(res.hasMore);
      } catch (e: any) {
        setError(e?.message || translate('portal.orders.notSentTryAgain', language));
      } finally {
        setLoading(false);
      }
    },
    [restaurantId, branchId, dateFrom, dateTo, search, language]
  );

  useEffect(() => {
    if (visible) {
      void loadPage(1);
    }
  }, [visible, loadPage]);

  if (!visible) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>{translate('portal.orders.historyTitle', language)}</Text>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel={translate('common.close', language)}
            >
              <Ionicons name="close" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <View style={styles.filterBar}>
            <TextInput
              style={styles.searchInput}
              value={search}
              onChangeText={setSearch}
              placeholder={translate('portal.orders.searchOrderPlaceholder', language)}
              placeholderTextColor={colors.inputPlaceholder}
              returnKeyType="search"
              onSubmitEditing={() => void loadPage(1)}
            />
            <View style={styles.dateRow}>
              <TextInput
                style={styles.dateInput}
                value={dateFrom}
                onChangeText={setDateFrom}
                placeholder={translate('portal.orders.dateFrom', language)}
                placeholderTextColor={colors.inputPlaceholder}
              />
              <TextInput
                style={styles.dateInput}
                value={dateTo}
                onChangeText={setDateTo}
                placeholder={translate('portal.orders.dateTo', language)}
                placeholderTextColor={colors.inputPlaceholder}
              />
              <TouchableOpacity
                style={styles.applyBtn}
                onPress={() => void loadPage(1)}
                accessibilityRole="button"
                accessibilityLabel={translate('common.search', language)}
              >
                <Ionicons name="search-outline" size={18} color={colors.onPrimary} />
              </TouchableOpacity>
            </View>
          </View>

          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          ) : error ? (
            <View style={styles.centerBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : items.length === 0 ? (
            <View style={styles.centerBox}>
              <Ionicons name="receipt-outline" size={32} color={colors.textMuted} />
              <Text style={styles.emptyText}>{translate('portal.orders.noHistoryOrders', language)}</Text>
            </View>
          ) : (
            <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
              {items.map((o) => (
                <View key={o.id} style={styles.row}>
                  <View style={styles.rowTop}>
                    <Text style={styles.orderNum}>#{o.orderNumber}</Text>
                    <Text style={styles.statusText}>{o.status}</Text>
                  </View>
                  <View style={styles.rowBottom}>
                    <Text style={styles.metaText}>
                      {o.customerName} • {formatDateTime(o.createdAt, language)}
                    </Text>
                    <Text style={styles.amountText}>{formatTzs(o.subtotalTzs || o.totalTzs)}</Text>
                  </View>
                </View>
              ))}
            </ScrollView>
          )}

          <View style={styles.footer}>
            <TouchableOpacity
              style={[styles.pageBtn, page <= 1 && styles.pageBtnDisabled]}
              disabled={page <= 1 || loading}
              onPress={() => void loadPage(page - 1)}
              accessibilityRole="button"
              accessibilityLabel={translate('common.ui.prev', language)}
            >
              <Text style={styles.pageBtnText}>{translate('common.ui.prev', language)}</Text>
            </TouchableOpacity>

            <Text style={styles.pageSummary}>
              {translate('portal.orders.pageSummary', language, { page, total })}
            </Text>

            <TouchableOpacity
              style={[styles.pageBtn, !hasMore && styles.pageBtnDisabled]}
              disabled={!hasMore || loading}
              onPress={() => void loadPage(page + 1)}
              accessibilityRole="button"
              accessibilityLabel={translate('common.ui.next', language)}
            >
              <Text style={styles.pageBtnText}>{translate('common.ui.next', language)}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: colors.modalBackdrop,
      justifyContent: 'center',
      padding: Spacing.md,
    },
    sheet: {
      backgroundColor: colors.surfaceRaised,
      borderRadius: Radii.xl,
      maxHeight: '88%',
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: Spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
    title: {
      ...Typography.heading,
      color: colors.textPrimary,
      fontWeight: '700',
    },
    closeBtn: {
      width: 40,
      height: 40,
      borderRadius: Radii.full,
      alignItems: 'center',
      justifyContent: 'center',
    },
    filterBar: {
      padding: Spacing.md,
      gap: Spacing.xs,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
    searchInput: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.md,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      color: colors.textPrimary,
      backgroundColor: colors.appBackground,
      ...Typography.bodySmall,
    },
    dateRow: {
      flexDirection: 'row',
      gap: Spacing.xs,
      alignItems: 'center',
    },
    dateInput: {
      flex: 1,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.md,
      paddingHorizontal: Spacing.sm,
      paddingVertical: Spacing.xs,
      color: colors.textPrimary,
      backgroundColor: colors.appBackground,
      ...Typography.caption,
    },
    applyBtn: {
      width: 44,
      height: 36,
      borderRadius: Radii.md,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    list: {
      padding: Spacing.md,
    },
    row: {
      paddingVertical: Spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
      gap: 4,
    },
    rowTop: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    orderNum: {
      ...Typography.label,
      color: colors.textPrimary,
      fontWeight: '700',
    },
    statusText: {
      ...Typography.caption,
      color: colors.primary,
      fontWeight: '700',
    },
    rowBottom: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    metaText: {
      ...Typography.caption,
      color: colors.textSecondary,
    },
    amountText: {
      ...Typography.label,
      color: colors.textPrimary,
      fontWeight: '700',
    },
    centerBox: {
      padding: Spacing.xl,
      alignItems: 'center',
      gap: Spacing.sm,
    },
    emptyText: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    errorText: {
      ...Typography.bodySmall,
      color: colors.danger,
    },
    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: Spacing.md,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    pageBtn: {
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.xs,
      borderRadius: Radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      minHeight: 40,
      justifyContent: 'center',
    },
    pageBtnDisabled: {
      opacity: 0.4,
    },
    pageBtnText: {
      ...Typography.caption,
      color: colors.textPrimary,
      fontWeight: '700',
    },
    pageSummary: {
      ...Typography.caption,
      color: colors.textSecondary,
    },
  });
