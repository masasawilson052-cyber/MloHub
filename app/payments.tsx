import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, RefreshControl, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTheme } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { ThemeColors } from '../theme/palettes';
import { PaymentsHistorySkeleton } from '../components/ui/ScreenSkeletons';
import { ConnectionNotice } from '../components/ConnectionNotice';
import { Typography } from '../theme/typography';
import { translate } from '../i18n/translate';
import {
  CustomerPaymentHistoryItem,
  CustomerPaymentsHistoryPayload,
  ReceiptsRepository,
} from '../repositories/receipts.repository';
import { CustomerReceiptRecord } from '../utils/receiptHtml';
import { PaymentsHistoryList } from '../components/payments/PaymentsHistoryList';
import { PaymentReceiptModal } from '../components/payments/PaymentReceiptModal';
import { Icon } from '../components/ui/Icon';

type FilterTab = 'ALL' | 'SUCCESS' | 'PENDING' | 'FAILED' | 'REFUNDS' | 'RECEIPTS';

export default function PaymentsScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const { language } = useLanguage();
  const { isAuthenticated } = useAuth();
  const lang: 'en' | 'sw' = language === 'sw' ? 'sw' : 'en';

  const [filter, setFilter] = useState<FilterTab>('ALL');
  const [data, setData] = useState<CustomerPaymentsHistoryPayload>({ payments: [], refunds: [], receipts: [] });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState<CustomerReceiptRecord | null>(null);
  const [fallbackDate, setFallbackDate] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isAuthenticated) {
      setData({ payments: [], refunds: [], receipts: [] });
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const serverFilter = filter === 'REFUNDS' ? 'ALL' : filter;
      const res = await ReceiptsRepository.getPaymentsHistory(serverFilter, 50, 0);
      setData(res);
    } catch {
      setData({ payments: [], refunds: [], receipts: [] });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isAuthenticated, filter]);

  useEffect(() => {
    load();
  }, [load]);

  const handleOpenReceipt = async (payment: CustomerPaymentHistoryItem) => {
    setFallbackDate(payment.paid_at || payment.created_at);
    const cached = data.receipts.find((r) => r.payment_id === payment.id || (payment.order_id && r.order_id === payment.order_id));
    if (cached) {
      setActiveReceipt(cached);
      setReceiptModalOpen(true);
      return;
    }
    try {
      const fetched = await ReceiptsRepository.getReceipt({ paymentId: payment.id, orderId: payment.order_id });
      setActiveReceipt(fetched);
    } catch {
      setActiveReceipt(null);
    }
    setReceiptModalOpen(true);
  };

  const tabs: { key: FilterTab; labelKey: string }[] = [
    { key: 'ALL', labelKey: 'payments.history.filterAll' },
    { key: 'SUCCESS', labelKey: 'payments.history.filterPaid' },
    { key: 'RECEIPTS', labelKey: 'payments.history.filterReceipts' },
    { key: 'REFUNDS', labelKey: 'payments.history.filterRefunds' },
    { key: 'PENDING', labelKey: 'payments.history.filterPending' },
    { key: 'FAILED', labelKey: 'payments.history.filterFailed' },
  ];

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel={translate('admin.balances.cancel', lang)} onPress={() => router.back()}>
          <Icon name="back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.title}>{translate('payments.history.title', lang)}</Text>
      </View>

      <ConnectionNotice scope="orders" onRetry={() => { void load(); }} />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow} style={styles.chipsWrap}>
        {tabs.map((tab) => {
          const active = filter === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => setFilter(tab.key)}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {translate(tab.labelKey, lang)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load();
            }}
            tintColor={colors.primary}
          />
        }
      >
        {loading ? (
          <PaymentsHistorySkeleton />
        ) : (
          <PaymentsHistoryList
            filter={filter}
            payments={data.payments}
            refunds={data.refunds}
            language={lang}
            onOpenReceipt={handleOpenReceipt}
          />
        )}
      </ScrollView>

      <PaymentReceiptModal
        visible={receiptModalOpen}
        receipt={activeReceipt}
        fallbackOrderDate={fallbackDate}
        language={lang}
        onClose={() => setReceiptModalOpen(false)}
      />
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.appBackground },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.card },
    title: { fontSize: Typography.heading3.fontSize, fontWeight: '800', color: colors.textPrimary },
    chipsWrap: { maxHeight: 54 },
    chipsRow: { paddingHorizontal: 16, paddingVertical: 10, gap: 8, alignItems: 'center' },
    chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
    chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    chipText: { fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textSecondary },
    chipTextActive: { color: colors.white },
    content: { padding: 16, paddingBottom: 36 },
    center: { padding: 40, alignItems: 'center' },
  });
