import { useThemedStyles } from '../hooks/useThemedStyles';
import { Typography } from '../theme/typography';
import { formatDateTime } from '../utils/format';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Spacing, Radii, Shadows } from '../constants/theme';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { PaymentRepository } from '../repositories/payments.repository';
import { Payment, PaymentStatus } from '../types/domain';
import { formatTzs } from '../utils/formatters';
import { formatTanzaniaPhoneDisplay } from '../utils/phone';
import { Status } from '../components/ui/Status';
import { EmptyState } from '../components/ui/EmptyState';
import { Button } from '../components/ui/Button';

import { useTheme } from '../context/ThemeContext';
import { ThemeColors, lightColors } from '../theme/palettes';
import { PaymentProviderLogo } from '../components/payments/PaymentProviderLogo';
import { translate } from '../i18n/translate';

type FilterTab = 'ALL' | 'SUCCESS' | 'PENDING' | 'FAILED' | 'REFUNDED';

export default function PaymentsScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const { language } = useLanguage();
  const { user, isAuthenticated } = useAuth();
  const { width } = useWindowDimensions();
  const isLargeScreen = width > 768;

  const [payments, setPayments] = useState<Payment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [selectedFilter, setSelectedFilter] = useState<FilterTab>('ALL');
  const [selectedPayment, setSelectedPayment] = useState<Payment | null>(null);

  const fetchPayments = useCallback(async () => {
    if (!isAuthenticated || !user?.id) {
      setPayments([]);
      setIsLoading(false);
      setIsRefreshing(false);
      return;
    }

    try {
      const records = await PaymentRepository.listByCustomer(user.id);
      setPayments(records);
    } catch (err) {
      console.warn('Could not load payment history:', err);
      setPayments([]);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [isAuthenticated, user?.id]);

  useEffect(() => {
    fetchPayments();
  }, [fetchPayments]);

  const onRefresh = () => {
    setIsRefreshing(true);
    fetchPayments();
  };

  const filteredPayments = useMemo(() => {
    if (selectedFilter === 'ALL') return payments;
    return payments.filter((p) => p.status === selectedFilter);
  }, [payments, selectedFilter]);

  const stats = useMemo(() => {
    const successPayments = payments.filter((p) => p.status === 'SUCCESS');
    const totalPaid = successPayments.reduce((acc, p) => acc + (p.amountTzs || 0), 0);
    const pendingCount = payments.filter((p) => p.status === 'PENDING').length;
    const refundedCount = payments.filter((p) => p.status === 'REFUNDED').length;

    return {
      totalPaid,
      totalCount: payments.length,
      successCount: successPayments.length,
      pendingCount,
      refundedCount,
    };
  }, [payments]);

  const getProviderInfo = (payment: Payment) => {
    const rawMethod = (payment.paymentMethod || '').toUpperCase();
    const rawProvider = (payment.provider || '').toUpperCase();

    if (rawMethod.includes('AIRTEL') || rawProvider.includes('AIRTEL')) {
      return { code: 'AIRTEL_MONEY', name: 'Airtel Money', color: colors.danger, bg: colors.dangerSoft };
    }
    if (rawMethod.includes('MIXX') || rawMethod.includes('TIGO') || rawProvider.includes('TIGO')) {
      return { code: 'MIXX_BY_YAS', name: 'Mixx by Yas', color: colors.info, bg: colors.infoSoft };
    }
    if (rawMethod.includes('HALO') || rawProvider.includes('HALO')) {
      return { code: 'HALOPESA', name: 'HaloPesa', color: colors.primary, bg: colors.primarySoft };
    }
    if (rawMethod.includes('CRDB') || rawProvider.includes('CRDB')) {
      return { code: 'CRDB', name: 'CRDB Bank', color: colors.textPrimary, bg: colors.successSoft };
    }
    if (rawMethod.includes('NMB') || rawProvider.includes('NMB')) {
      return { code: 'NMB', name: 'NMB Bank', color: colors.textMuted, bg: colors.surfaceInteractive };
    }
    if (rawMethod.includes('MPESA') || rawMethod.includes('M_PESA') || rawProvider.includes('VODACOM')) {
      return { code: 'MPESA', name: 'M-Pesa', color: colors.success, bg: colors.successSoft };
    }
    return { code: 'MPESA', name: payment.provider || 'Mobile Money', color: colors.textSecondary, bg: colors.surfaceInteractive };
  };

  const getStatusBadge = (status: PaymentStatus) => {
    switch (status) {
      case 'SUCCESS':
        return {
          status: 'SUCCESS' as const,
          label: translate("customer.payments.paid", language),
        };
      case 'PENDING':
        return {
          status: 'PENDING' as const,
          label: translate("customer.payments.pending", language),
        };
      case 'FAILED':
        return {
          status: 'BUSY' as const,
          label: translate("customer.payments.failed", language),
        };
      case 'REFUNDED':
        return {
          status: 'AVAILABLE' as const,
          label: translate("customer.payments.refunded", language),
        };
      case 'CANCELLED':
        return {
          status: 'OFFLINE' as const,
          label: translate("customer.payments.cancelled", language),
        };
      default:
        return {
          status: 'OFFLINE' as const,
          label: status,
        };
    }
  };

  const formatDate = (isoString?: string) => {
    if (!isoString) return '';
    try {
      const d = new Date(isoString);
      return formatDateTime(d, 'en');
    } catch {
      return isoString;
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <View style={styles.headerTitleCol}>
          <Text style={styles.headerTitle}>
            {translate("customer.payments.paymentHistory", language)}
          </Text>
          <Text style={styles.headerSub}>
            {translate("customer.payments.mobileMoneyTransactionsDigital", language)}
          </Text>
        </View>
      </View>

      {/* Main Content */}
      {isLoading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>
            {translate("customer.payments.loadingTransactions", language)}
          </Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            isLargeScreen && styles.largeScrollContent,
          ]}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />}
          showsVerticalScrollIndicator={false}
        >
          {/* Summary Stats Row */}
          <View style={styles.statsContainer}>
            <View style={styles.statCardPrimary}>
              <Text style={styles.statLabelLight}>
                {translate("customer.payments.totalPaidOut", language)}
              </Text>
              <Text style={styles.statValLight}>{formatTzs(stats.totalPaid)}</Text>
              <Text style={styles.statSubLight}>
                {stats.successCount} {translate("customer.payments.successfulTransactions", language)}
              </Text>
            </View>

            <View style={styles.statsRow}>
              <View style={styles.statCardSmall}>
                <Text style={styles.statLabelSmall}>
                  {translate("customer.payments.total", language)}
                </Text>
                <Text style={styles.statValSmall}>{stats.totalCount}</Text>
              </View>
              <View style={styles.statCardSmall}>
                <Text style={styles.statLabelSmall}>
                  {translate("customer.payments.pending", language)}
                </Text>
                <Text style={[styles.statValSmall, { color: colors.warning }]}>
                  {stats.pendingCount}
                </Text>
              </View>
              <View style={styles.statCardSmall}>
                <Text style={styles.statLabelSmall}>
                  {translate("customer.payments.refunds", language)}
                </Text>
                <Text style={[styles.statValSmall, { color: colors.info }]}>
                  {stats.refundedCount}
                </Text>
              </View>
            </View>
          </View>

          {/* Filter Pills */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterPillsRow}
          >
            {(
              [
                { id: 'ALL', label: translate("customer.payments.all", language) },
                { id: 'SUCCESS', label: translate("customer.payments.successful", language) },
                { id: 'PENDING', label: translate("customer.payments.pending2", language) },
                { id: 'FAILED', label: translate("customer.payments.failed2", language) },
                { id: 'REFUNDED', label: translate("customer.payments.refunded2", language) },
              ] as { id: FilterTab; label: string }[]
            ).map((tab) => {
              const active = selectedFilter === tab.id;
              return (
                <TouchableOpacity
                  key={tab.id}
                  style={[styles.filterPill, active && styles.filterPillActive]}
                  onPress={() => setSelectedFilter(tab.id)}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[styles.filterPillText, active && styles.filterPillTextActive]}
                  >
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Transactions List */}
          {filteredPayments.length === 0 ? (
            <EmptyState
              icon="card-outline"
              title={
                selectedFilter === 'ALL'
                  ? translate("customer.payments.noPaymentHistory", language)
                  : translate("customer.payments.noTransactions", language, { v0: selectedFilter.toLowerCase() })
              }
              message={
                translate("customer.payments.whenYouPlaceFood", language)
              }
              actionTitle={translate("customer.payments.exploreDishes", language)}
              onAction={() => router.push('/(tabs)')}
            />
          ) : (
            <View style={styles.transactionsList}>
              {filteredPayments.map((payment) => {
                const provider = getProviderInfo(payment);
                const badge = getStatusBadge(payment.status);

                return (
                  <TouchableOpacity
                    key={payment.id}
                    style={styles.paymentCard}
                    onPress={() => setSelectedPayment(payment)}
                    activeOpacity={0.8}
                  >
                    <View style={styles.paymentCardTop}>
                      <View style={styles.providerBadgeRow}>
                        <PaymentProviderLogo methodCode={provider.code} size={38} />
                        <View style={{ marginLeft: 8 }}>
                          <Text style={styles.providerName}>{provider.name}</Text>
                          <Text style={styles.paymentDate}>
                            {formatDate(payment.paidAt || payment.createdAt)}
                          </Text>
                        </View>
                      </View>
                      <Status status={badge.status} label={badge.label} size="sm" />
                    </View>

                    <View style={styles.paymentDivider} />

                    <View style={styles.paymentCardBottom}>
                      <View>
                        <Text style={styles.amountLabel}>
                          {translate("customer.payments.amount", language)}
                        </Text>
                        <Text style={styles.amountValue}>{formatTzs(payment.amountTzs)}</Text>
                      </View>

                      <View style={styles.cardActionsRow}>
                        {payment.orderId ? (
                          <TouchableOpacity
                            style={styles.viewOrderBtn}
                            onPress={() => router.push(`/(tabs)/orders?orderId=${payment.orderId}` as any)}
                          >
                            <Ionicons name="receipt-outline" size={14} color={colors.primary} />
                            <Text style={styles.viewOrderBtnText}>
                              {translate("customer.payments.order", language)}
                            </Text>
                          </TouchableOpacity>
                        ) : null}

                        <View style={styles.viewReceiptBtn}>
                          <Text style={styles.viewReceiptText}>
                            {translate("customer.payments.receipt", language)}
                          </Text>
                          <Ionicons name="chevron-forward" size={14} color={colors.textSecondary} />
                        </View>
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </ScrollView>
      )}

      {/* Digital Receipt Modal */}
      {selectedPayment && (
        <Modal
          visible={true}
          animationType="slide"
          transparent={true}
          onRequestClose={() => setSelectedPayment(null)}
        >
          <View style={styles.modalBackdrop}>
            <View style={[styles.modalSheet, isLargeScreen && styles.largeModalSheet]}>
              <View style={styles.modalHeader}>
                <View>
                  <Text style={styles.modalTitle}>
                    {translate("customer.payments.digitalPaymentReceipt", language)}
                  </Text>
                  <Text style={styles.modalSub}>{translate("common.ui.ref")}{' '}{selectedPayment.providerTransactionId || selectedPayment.externalReference || selectedPayment.id}
                  </Text>
                </View>
                <TouchableOpacity accessibilityLabel="Close"
                  style={styles.modalCloseBtn}
                  onPress={() => setSelectedPayment(null)}
                >
                  <Ionicons name="close" size={22} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>

              <ScrollView style={styles.modalScroll} showsVerticalScrollIndicator={false}>
                {/* Status Hero */}
                <View style={styles.receiptHero}>
                  <Text style={styles.receiptHeroLabel}>
                    {translate("customer.payments.amountTransacted", language)}
                  </Text>
                  <Text style={styles.receiptHeroAmount}>
                    {formatTzs(selectedPayment.amountTzs)}
                  </Text>
                  <Status
                    status={getStatusBadge(selectedPayment.status).status}
                    label={getStatusBadge(selectedPayment.status).label}
                    size="md"
                  />
                </View>

                {/* Details Breakdown */}
                <View style={styles.receiptDetailsCard}>
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptKey}>
                      {translate("customer.payments.paymentMethod", language)}
                    </Text>
                    <Text style={styles.receiptVal}>
                      {getProviderInfo(selectedPayment).name}
                    </Text>
                  </View>

                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptKey}>
                      {translate("customer.payments.phoneNumber", language)}
                    </Text>
                    <Text style={styles.receiptVal}>
                      {selectedPayment.phoneNumber
                        ? formatTanzaniaPhoneDisplay(selectedPayment.phoneNumber)
                        : '—'}
                    </Text>
                  </View>

                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptKey}>
                      {translate("customer.payments.dateTime", language)}
                    </Text>
                    <Text style={styles.receiptVal}>
                      {formatDate(selectedPayment.paidAt || selectedPayment.createdAt)}
                    </Text>
                  </View>

                  {selectedPayment.providerTransactionId ? (
                    <View style={styles.receiptRow}>
                      <Text style={styles.receiptKey}>
                        {translate("customer.payments.providerTransId", language)}
                      </Text>
                      <Text style={styles.receiptVal}>
                        {selectedPayment.providerTransactionId}
                      </Text>
                    </View>
                  ) : null}

                  {selectedPayment.orderId ? (
                    <View style={styles.receiptRow}>
                      <Text style={styles.receiptKey}>
                        {translate("customer.payments.orderId", language)}
                      </Text>
                      <Text style={styles.receiptVal}>#{selectedPayment.orderId.slice(0, 12)}</Text>
                    </View>
                  ) : null}

                  {selectedPayment.status === 'REFUNDED' && selectedPayment.refundedAt ? (
                    <View style={styles.receiptRow}>
                      <Text style={[styles.receiptKey, { color: colors.info }]}>
                        {translate("customer.payments.refundProcessed", language)}
                      </Text>
                      <Text style={[styles.receiptVal, { color: colors.info }]}>
                        {formatDate(selectedPayment.refundedAt)}
                      </Text>
                    </View>
                  ) : null}
                </View>

                {/* Security and Authority Guarantee */}
                <View style={styles.receiptGuaranteeCard}>
                  <Ionicons name="shield-checkmark" size={18} color={colors.success} />
                  <Text style={styles.receiptGuaranteeText}>
                    {translate("customer.payments.thisTransactionIsAuthoritatively", language)}
                  </Text>
                </View>
              </ScrollView>

              <View style={styles.modalFooter}>
                {selectedPayment.orderId && (
                  <Button
                    title={translate("customer.payments.viewAssociatedOrder", language)}
                    onPress={() => {
                      const oid = selectedPayment.orderId;
                      setSelectedPayment(null);
                      router.push(`/(tabs)/orders?orderId=${oid}` as any);
                    }}
                    variant="outline"
                    size="md"
                    fullWidth={true}
                    style={{ marginBottom: Spacing.sm }}
                  />
                )}
                <Button
                  title={translate("customer.payments.closeReceipt", language)}
                  onPress={() => setSelectedPayment(null)}
                  variant="primary"
                  size="md"
                  fullWidth={true}
                />
              </View>
            </View>
          </View>
        </Modal>
      )}
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.appBackground, // Warm Ivory
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 12,
  },
  backBtn: {
    padding: 6,
    borderRadius: Radii.full,
    backgroundColor: colors.surfaceInteractive,
  },
  headerTitleCol: {
    flex: 1,
  },
  headerTitle: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  headerSub: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    marginTop: 1,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 10,
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textSecondary,
  },
  scrollContent: {
    padding: Spacing.lg,
  },
  largeScrollContent: {
    maxWidth: 800,
    width: '100%',
    alignSelf: 'center',
  },
  statsContainer: {
    marginBottom: Spacing.lg,
    gap: 10,
  },
  statCardPrimary: {
    backgroundColor: colors.primary,
    borderRadius: Radii.lg,
    padding: Spacing.lg,
    ...Shadows.sm,
  },
  statLabelLight: {
    fontSize: Typography.caption.fontSize,
    color: 'rgba(255, 255, 255, 0.85)',
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  statValLight: {
    fontSize: Typography.display.fontSize,
    fontWeight: '800',
    color: colors.onPrimary,
    marginVertical: 4,
  },
  statSubLight: {
    fontSize: Typography.caption.fontSize,
    color: 'rgba(255, 255, 255, 0.9)',
  },
  statsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  statCardSmall: {
    flex: 1,
    backgroundColor: colors.card,
    borderRadius: Radii.md,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  statLabelSmall: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  statValSmall: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: 2,
  },
  filterPillsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: Spacing.lg,
  },
  filterPill: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radii.full,
  },
  filterPillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterPillText: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  filterPillTextActive: {
    color: colors.onPrimary,
    fontWeight: '700',
  },
  transactionsList: {
    gap: 12,
  },
  paymentCard: {
    backgroundColor: colors.card,
    borderRadius: Radii.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    ...Shadows.sm,
  },
  paymentCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  providerBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  providerIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  providerEmoji: {
    fontSize: Typography.heading.fontSize,
  },
  providerName: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  paymentDate: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    marginTop: 2,
  },
  paymentDivider: {
    height: 1,
    backgroundColor: colors.surfaceInteractive,
    marginVertical: 12,
  },
  paymentCardBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  amountLabel: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    fontWeight: '600',
  },
  amountValue: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: 2,
  },
  cardActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  viewOrderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.successSoft,
    borderWidth: 1,
    borderColor: colors.success,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radii.full,
  },
  viewOrderBtnText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '600',
    color: colors.primary,
  },
  viewReceiptBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: colors.appBackground,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radii.full,
  },
  viewReceiptText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    maxHeight: '90%',
    paddingBottom: 24,
  },
  largeModalSheet: {
    maxWidth: 540,
    width: '100%',
    alignSelf: 'center',
    borderRadius: Radii.xl,
    marginVertical: 40,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  modalTitle: {
    fontSize: Typography.heading.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  modalSub: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    marginTop: 2,
  },
  modalCloseBtn: {
    padding: 6,
  },
  modalScroll: {
    padding: Spacing.lg,
  },
  receiptHero: {
    backgroundColor: colors.appBackground,
    borderRadius: Radii.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  receiptHeroLabel: {
    fontSize: Typography.caption.fontSize,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    fontWeight: '600',
  },
  receiptHeroAmount: {
    fontSize: Typography.display.fontSize,
    fontWeight: '800',
    color: colors.primary,
    marginVertical: 6,
  },
  receiptDetailsCard: {
    backgroundColor: colors.card,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  receiptRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  receiptKey: {
    fontSize: Typography.bodySmall.fontSize,
    color: colors.textSecondary,
  },
  receiptVal: {
    fontSize: Typography.bodySmall.fontSize,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  receiptGuaranteeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.successSoft,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: colors.success,
    padding: Spacing.md,
    gap: 8,
    marginBottom: Spacing.lg,
  },
  receiptGuaranteeText: {
    flex: 1,
    fontSize: Typography.caption.fontSize,
    color: colors.success,
    lineHeight: 16,
  },
  modalFooter: {
    paddingHorizontal: Spacing.lg,
  },
});
