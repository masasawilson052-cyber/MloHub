import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Typography } from '../../../theme/typography';
import { Radii } from '../../../theme/radius';
import { useLanguage } from '../../../context/LanguageContext';
import { useTheme } from '../../../context/ThemeContext';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Chip } from '../../ui/Chip';
import { EmptyState } from '../../ui/EmptyState';
import { ErrorState } from '../../ui/ErrorState';
import { SearchInput } from '../../ui/SearchInput';
import { Skeleton } from '../../ui/Skeleton';
import { formatDateTime, formatMoney } from '../../../utils/format';
import { AdminLiveOpsRepository, AdminOrderSummaryRow } from '../../../repositories/adminLiveOps.repository';
import { OrderPiiDetailModal } from '../live-ops/OrderPiiDetailModal';

interface OperationsLiveOrdersTabProps {
  zoneOptions: string[];
}

const STATUS_PILLS = ['ALL', 'PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'] as const;
const TYPE_PILLS = ['ALL', 'Delivery', 'Takeaway', 'Dine-In'] as const;
const METHOD_PILLS = ['ALL', 'CASH', 'M_PESA', 'AIRTEL_MONEY', 'MIXX_BY_YAS', 'HALOPESA', 'CARD'] as const;

export function OperationsLiveOrdersTab({ zoneOptions }: OperationsLiveOrdersTabProps) {
  const { t, language } = useLanguage();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [zoneFilter, setZoneFilter] = useState('ALL');

  const [rows, setRows] = useState<AdminOrderSummaryRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [inspectOrderId, setInspectOrderId] = useState<string | null>(null);

  const loadPage = useCallback(
    async (cursor: string | null, append: boolean) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setErrorMsg(null);
      try {
        const res = await AdminLiveOpsRepository.searchOrders(
          {
            search: search.trim(),
            status: statusFilter,
            diningOption: typeFilter,
            paymentMethod: methodFilter,
            zone: zoneFilter,
            limit: 25,
          },
          cursor
        );
        setRows((prev) => (append ? [...prev, ...res.orders] : res.orders));
        setHasMore(res.hasMore);
        setNextCursor(res.nextCursor);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : t('common.error'));
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [search, statusFilter, typeFilter, methodFilter, zoneFilter, t]
  );

  useEffect(() => {
    void loadPage(null, false);
  }, [loadPage]);

  return (
    <View style={styles.root}>
      <SearchInput
        value={search}
        onChangeText={setSearch}
        placeholder={t('admin.ordersMonitor.orderMloOrCustomer')}
      />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
        {STATUS_PILLS.map((st) => (
          <Chip key={st} label={st} selected={statusFilter === st} onPress={() => setStatusFilter(st)} />
        ))}
      </ScrollView>

      <View style={styles.filterGroup}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
          {TYPE_PILLS.map((tp) => (
            <Chip
              key={tp}
              label={tp === 'ALL' ? t('admin.operations.allTypes') : tp}
              selected={typeFilter === tp}
              onPress={() => setTypeFilter(tp)}
            />
          ))}
          {METHOD_PILLS.map((pm) => (
            <Chip
              key={pm}
              label={pm === 'ALL' ? t('admin.operations.allMethods') : pm}
              selected={methodFilter === pm}
              onPress={() => setMethodFilter(pm)}
            />
          ))}
        </ScrollView>

        {zoneOptions.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
            <Chip label={t('admin.operations.allZones')} selected={zoneFilter === 'ALL'} onPress={() => setZoneFilter('ALL')} />
            {zoneOptions.map((z) => (
              <Chip key={z} label={z} selected={zoneFilter === z} onPress={() => setZoneFilter(z)} />
            ))}
          </ScrollView>
        )}
      </View>

      {errorMsg ? (
        <ErrorState title={t('common.error')} message={errorMsg} onRetry={() => void loadPage(null, false)} />
      ) : loading ? (
        <View style={styles.skeletonWrap}>
          <Skeleton height={76} />
          <Skeleton height={76} />
          <Skeleton height={76} />
        </View>
      ) : rows.length === 0 ? (
        <EmptyState title={t('admin.ordersMonitor.noMatchingOrdersFound')} icon="receipt-outline" />
      ) : (
        <View style={styles.listWrap}>
          {rows.map((ord) => (
            <TouchableOpacity key={ord.id} onPress={() => setInspectOrderId(ord.id)} activeOpacity={0.85}>
              <Card style={styles.orderCard}>
                <View style={styles.rowBetween}>
                  <Text style={styles.orderNum}>{`#${ord.orderNumber}`}</Text>
                  <Badge
                    label={ord.status}
                    variant={ord.status === 'COMPLETED' ? 'success' : ord.status === 'CANCELLED' ? 'error' : 'info'}
                  />
                </View>
                <Text style={styles.restName}>
                  {`${ord.restaurantName}${ord.branchName ? ` · ${ord.branchName}` : ''}`}
                </Text>
                <View style={styles.rowBetween}>
                  <Text style={styles.metaText}>
                    {`${ord.diningOption} · ${ord.paymentStatus} · ${formatDateTime(ord.createdAt, language)}`}
                  </Text>
                  <Text style={styles.totalText}>{formatMoney(ord.totalTzs)}</Text>
                </View>
              </Card>
            </TouchableOpacity>
          ))}
          {hasMore && (
            <Button
              title={t('admin.ordersMonitor.loadOlderOrders')}
              variant="secondary"
              onPress={() => void loadPage(nextCursor, true)}
              loading={loadingMore}
            />
          )}
        </View>
      )}

      <OrderPiiDetailModal
        orderId={inspectOrderId}
        language={language}
        colors={colors}
        onClose={() => setInspectOrderId(null)}
      />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    root: { gap: Spacing.sm },
    chipsRow: { gap: Spacing.xs, alignItems: 'center' },
    filterGroup: { gap: Spacing.xs },
    skeletonWrap: { gap: Spacing.sm },
    listWrap: { gap: Spacing.sm },
    orderCard: { padding: Spacing.md, gap: Spacing.xs, borderRadius: Radii.md },
    rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.xs },
    orderNum: { ...Typography.body, fontWeight: '700', color: colors.textPrimary },
    restName: { ...Typography.bodySmall, color: colors.textSecondary },
    metaText: { ...Typography.caption, color: colors.textSecondary, flex: 1 },
    totalText: { ...Typography.bodySmall, fontWeight: '700', color: colors.primary },
  });
