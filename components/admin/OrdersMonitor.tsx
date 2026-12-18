import { Typography } from '../../theme/typography';
import { formatDateTime } from '../../utils/format';
import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  FlatList,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../constants/theme';
import { formatTzs } from '../../config/platformFees';
import { useTheme } from '../../context/ThemeContext';
import {
  AdminLiveOpsRepository,
  AdminOrderSummaryRow,
} from '../../repositories/adminLiveOps.repository';
import { OrderPiiDetailModal } from './live-ops/OrderPiiDetailModal';
import { translate } from '../../i18n/translate';

interface OrdersMonitorProps {
  language?: 'en' | 'sw';
}

const STATUS_PILLS = ['ALL', 'PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'] as const;

export const OrdersMonitor: React.FC<OrdersMonitorProps> = ({ language = 'en' }) => {
  const { colors } = useTheme();
  const isSw = language === 'sw';

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [rows, setRows] = useState<AdminOrderSummaryRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [inspectOrderId, setInspectOrderId] = useState<string | null>(null);

  const loadPage = useCallback(
    async (cursor: string | null, append: boolean) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError('');
      try {
        const res = await AdminLiveOpsRepository.searchOrders(
          { search: activeSearch, status: statusFilter, limit: 25 },
          cursor
        );
        setRows((prev) => (append ? [...prev, ...res.orders] : res.orders));
        setHasMore(res.hasMore);
        setNextCursor(res.nextCursor);
      } catch (e: any) {
        setError(e?.message || (translate("admin.ordersMonitor.failedToLoadOrders", isSw ? 'sw' : 'en')));
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [activeSearch, statusFilter, isSw]
  );

  useEffect(() => {
    void loadPage(null, false);
  }, [loadPage]);

  const badgeTone = (status: string) => {
    if (status === 'COMPLETED') return { bg: colors.successSoft, fg: colors.success };
    if (status === 'CANCELLED') return { bg: colors.dangerSoft, fg: colors.danger };
    if (status === 'READY' || status === 'OUT_FOR_DELIVERY') return { bg: colors.warningSoft, fg: colors.warning };
    if (status === 'ACCEPTED' || status === 'PREPARING') return { bg: colors.infoSoft, fg: colors.info };
    return { bg: colors.surfaceInteractive, fg: colors.textSecondary };
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.appBackground }}>
      {/* Header */}
      <View style={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8 }}>
        <Text style={{ fontSize: Typography.heading.fontSize, fontWeight: '800', color: colors.textPrimary }}>
          {translate("admin.ordersMonitor.ordersDirectorySearch", isSw ? 'sw' : 'en')}
        </Text>
        <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary }}>
          {translate("admin.ordersMonitor.paginatedServerSearchAcross", isSw ? 'sw' : 'en')}
        </Text>
      </View>

      {/* Search & Status Filters */}
      <View style={{ paddingHorizontal: 16, gap: 8, paddingBottom: 10 }}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: Radii.md, paddingHorizontal: 10 }}>
            <Ionicons name="search" size={16} color={colors.textMuted} />
            <TextInput
              style={{ flex: 1, paddingVertical: 9, color: colors.textPrimary, fontSize: Typography.bodySmall.fontSize }}
              placeholder={translate("admin.ordersMonitor.orderMloOrCustomer", isSw ? 'sw' : 'en')}
              placeholderTextColor={colors.textMuted}
              value={searchInput}
              onChangeText={setSearchInput}
              onSubmitEditing={() => setActiveSearch(searchInput.trim())}
              returnKeyType="search"
            />
            {searchInput.length > 0 && (
              <TouchableOpacity accessibilityLabel="Action"
                onPress={() => {
                  setSearchInput('');
                  setActiveSearch('');
                }}
              >
                <Ionicons name="close-circle" size={16} color={colors.textMuted} />
              </TouchableOpacity>
            )}
          </View>
          <TouchableOpacity
            style={{ backgroundColor: colors.primary, paddingHorizontal: 14, borderRadius: Radii.md, justifyContent: 'center' }}
            onPress={() => setActiveSearch(searchInput.trim())}
          >
            <Text style={{ color: colors.onPrimary, fontSize: Typography.bodySmall.fontSize, fontWeight: '800' }}>
              {translate("admin.ordersMonitor.search", isSw ? 'sw' : 'en')}
            </Text>
          </TouchableOpacity>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {STATUS_PILLS.map((st) => {
            const active = statusFilter === st;
            return (
              <TouchableOpacity
                key={st}
                style={{
                  paddingHorizontal: 11,
                  paddingVertical: 6,
                  borderRadius: Radii.full,
                  borderWidth: 1,
                  borderColor: active ? colors.primary : colors.border,
                  backgroundColor: active ? colors.primary : colors.card,
                }}
                onPress={() => setStatusFilter(st)}
              >
                <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: active ? colors.onPrimary : colors.textSecondary }}>
                  {st}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {!!error && (
        <View style={{ marginHorizontal: 16, marginBottom: 8, backgroundColor: colors.dangerSoft, borderRadius: Radii.md, padding: 10 }}>
          <Text style={{ color: colors.danger, fontSize: Typography.caption.fontSize, fontWeight: '700' }}>{error}</Text>
        </View>
      )}

      {/* Results List (NO customer phone or address until opened & audited) */}
      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginVertical: 32 }} />
      ) : rows.length === 0 ? (
        <View style={{ marginHorizontal: 16, backgroundColor: colors.card, borderRadius: Radii.md, padding: 24, alignItems: 'center', borderWidth: 1, borderColor: colors.border }}>
          <Ionicons name="receipt-outline" size={32} color={colors.textMuted} />
          <Text style={{ marginTop: 8, fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.textPrimary }}>
            {translate("admin.ordersMonitor.noMatchingOrdersFound", isSw ? 'sw' : 'en')}
          </Text>
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(ord) => ord.id}
          windowSize={10}
          initialNumToRender={15}
          maxToRenderPerBatch={15}
          removeClippedSubviews
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32, gap: 8 }}
          renderItem={({ item: ord }) => {
            const tone = badgeTone(ord.status);
            return (
              <TouchableOpacity
                style={{ backgroundColor: colors.card, borderRadius: Radii.md, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 4 }}
                onPress={() => setInspectOrderId(ord.id)}
                activeOpacity={0.85}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.textPrimary }}>
                    #{ord.orderNumber}
                  </Text>
                  <View style={{ backgroundColor: tone.bg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radii.full }}>
                    <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: tone.fg }}>{ord.status}</Text>
                  </View>
                </View>
                <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.textSecondary }}>
                  {ord.restaurantName} {ord.branchName ? `• ${ord.branchName}` : ''}
                </Text>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
                  <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textMuted }}>
                    {ord.diningOption} • {ord.paymentStatus} • {formatDateTime(ord.createdAt, 'en')}
                  </Text>
                  <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.primary }}>
                    {formatTzs(ord.totalTzs)}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          }}
          ListFooterComponent={
            hasMore ? (
              <TouchableOpacity
                style={{ marginTop: 8, paddingVertical: 11, borderRadius: Radii.md, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primarySoft, alignItems: 'center' }}
                onPress={() => void loadPage(nextCursor, true)}
                disabled={loadingMore}
              >
                {loadingMore ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.primary }}>
                    {translate("admin.ordersMonitor.loadOlderOrders", isSw ? 'sw' : 'en')}
                  </Text>
                )}
              </TouchableOpacity>
            ) : null
          }
        />
      )}

      <OrderPiiDetailModal
        orderId={inspectOrderId}
        language={language}
        colors={colors}
        onClose={() => setInspectOrderId(null)}
      />
    </View>
  );
};
