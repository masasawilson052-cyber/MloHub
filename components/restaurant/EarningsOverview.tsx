import React, { useState, useMemo } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Share } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useToast } from '../../context/ToastContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  MerchantPayoutDestination,
  MerchantPayout,
  MerchantSettlement,
  RefundRequest,
  FinancialDispute,
  PayoutDestinationType,
  RestaurantFinancialSummary,
} from '../../types/domain';
import { RestaurantRole } from '../../types/auth';
import { PayoutsRepository } from '../../repositories/payouts.repository';
import { RefundsDisputesPanel } from './RefundsDisputesPanel';
import { useTheme } from '../../context/ThemeContext';
import { createEarningsStyles } from './earnings/earningsStyles';
import { createEarningsPayoutStyles } from './earnings/earningsModalStyles';
import { EarningsOverviewTab } from './earnings/EarningsOverviewTab';
import { EarningsTransactionsTab } from './earnings/EarningsTransactionsTab';
import { EarningsSettlementsTab } from './earnings/EarningsSettlementsTab';
import { EarningsPayoutsTab } from './earnings/EarningsPayoutsTab';
import { EarningsModals } from './earnings/EarningsModals';
import { RestaurantStatementPanel } from './earnings/RestaurantStatementPanel';
import { translate } from '../../i18n/translate';

export interface EarningsRecord {
  orderId: string;
  orderNumber: string;
  createdAt: string;
  grossAmountTzs: number;
  foodTotalTzs?: number;
  deliveryFeeTzs?: number;
  commissionBps?: number;
  commissionReason?: string;
  freeMonthEndDate?: string;
  platformFeeTzs: number;
  refundTzs?: number;
  netPayoutTzs: number;
  paymentStatus: 'PENDING' | 'PENDING_CASH' | 'PROCESSING' | 'SUCCESS' | 'FAILED' | 'CANCELLED' | 'REFUNDED';
  paymentProvider?: string;
}

export type FinanceSection = 'OVERVIEW' | 'STATEMENT' | 'TRANSACTIONS' | 'SETTLEMENTS' | 'PAYOUTS' | 'REFUNDS_DISPUTES';
export type DateFilterPreset = 'TODAY' | '7_DAYS' | '30_DAYS' | 'CUSTOM';

export interface EarningsOverviewProps {
  restaurantId?: string;
  summary?: RestaurantFinancialSummary;
  transactions?: EarningsRecord[];
  settlements?: MerchantSettlement[];
  payouts?: MerchantPayout[];
  destinations?: MerchantPayoutDestination[];
  refunds?: RefundRequest[];
  disputes?: FinancialDispute[];
  userRole?: RestaurantRole;
  onRefresh?: () => Promise<void>;
  onDateFilterChange?: (preset: DateFilterPreset, from?: string, to?: string) => void;
  // Compatibility props
  todayGrossTzs?: number;
  todayNetTzs?: number;
  weekGrossTzs?: number;
  monthGrossTzs?: number;
  language?: 'en' | 'sw';
}

export const EarningsOverview: React.FC<EarningsOverviewProps> = ({
  restaurantId = '',
  summary,
  transactions = [],
  settlements = [],
  payouts = [],
  destinations = [],
  refunds = [],
  disputes = [],
  userRole = 'OWNER',
  onRefresh,
  onDateFilterChange,
  language = 'en',
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createEarningsStyles(colors), [colors]);
  const payoutStyles = useMemo(() => createEarningsPayoutStyles(colors), [colors]);

  const [activeSection, setActiveSection] = useState<FinanceSection>('OVERVIEW');
  const [dateFilter, setDateFilter] = useState<DateFilterPreset>('TODAY');
  const [txFilter, setTxFilter] = useState<'ALL' | 'SUCCESS' | 'PENDING'>('ALL');

  const [isAddDestModalVisible, setIsAddDestModalVisible] = useState(false);
  const [destType, setDestType] = useState<PayoutDestinationType>('MOBILE_MONEY');
  const [provider, setProvider] = useState('M-Pesa');
  const [accountName, setAccountName] = useState('');
  const [rawAccountIdentifier, setRawAccountIdentifier] = useState('');
  const [isDefaultDest, setIsDefaultDest] = useState(false);
  const [isSavingDest, setIsSavingDest] = useState(false);

  const [replacingDest, setReplacingDest] = useState<MerchantPayoutDestination | null>(null);
  const [pendingDisableDestId, setPendingDisableDestId] = useState<string | null>(null);
  const { showToast } = useToast();
  const { t } = useLanguage();

  const isOwnerOrFinance = userRole === 'OWNER';

  // Authoritative figures strictly from get_restaurant_financial_summary (zero client money math)
  const availableToSettle = summary ? Math.max(0, summary.restaurantPayable - summary.settledAmount) : 0;
  const pendingAmount = summary ? summary.pendingAmount : 0;
  const settledAmount = summary ? summary.settledAmount : 0;
  const grossFoodSales = summary ? summary.grossFoodSales : 0;
  const platformCommission = summary ? summary.platformCommission : 0;
  const refundDeductions = summary ? summary.refundDeductions : 0;
  const adjustments = summary ? summary.adjustments : 0;
  const deliveryShare = summary ? summary.deliveryRestaurantShare : 0;
  const netPayable = summary ? summary.restaurantPayable : 0;

  const handleDateFilterSelect = (preset: DateFilterPreset) => {
    setDateFilter(preset);
    if (onDateFilterChange) {
      const now = new Date();
      let fromDate: Date;
      if (preset === 'TODAY') {
        fromDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      } else if (preset === '7_DAYS') {
        fromDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      } else if (preset === '30_DAYS') {
        fromDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      } else {
        fromDate = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
      }
      onDateFilterChange(preset, fromDate.toISOString(), now.toISOString());
    }
  };

  const handleExportStatement = async () => {
    const headers = [
      'Date',
      'Order Reference',
      'Gross (TZS)',
      'Platform Commission (TZS)',
      'Refund (TZS)',
      'Adjustment (TZS)',
      'Net Payable (TZS)',
      'Settlement Status',
      'Payout Status',
    ];
    const rows = transactions.map((tx) => [
      new Date(tx.createdAt).toISOString().split('T')[0],
      tx.orderNumber,
      tx.grossAmountTzs,
      tx.platformFeeTzs,
      tx.refundTzs || 0,
      0,
      tx.netPayoutTzs,
      tx.paymentStatus === 'SUCCESS' ? 'CAPTURED' : 'PENDING',
      tx.paymentStatus,
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    try {
      await Share.share({
        title: `MloHub Merchant Statement - ${restaurantId || 'Store'}`,
        message: csvContent,
      });
    } catch {
      showToast({ message: t('portalExportFailed'), type: 'warning' });
    }
  };

  const handleSaveDestination = async () => {
    if (!accountName.trim() || !rawAccountIdentifier.trim()) {
      showToast({
        message: translate("restaurant.earningsOver.pleaseEnterAllAccount", language),
        type: 'warning',
      });
      return;
    }
    try {
      setIsSavingDest(true);
      const res = await PayoutsRepository.addPayoutDestination({
        restaurantId,
        destinationType: destType,
        provider,
        rawAccountIdentifier: rawAccountIdentifier.trim(),
        accountName: accountName.trim(),
        isDefault: isDefaultDest,
      });
      if (res.success) {
        showToast({ message: t('portalPayoutDestSaved'), type: 'success' });
        setIsAddDestModalVisible(false);
        setAccountName('');
        setRawAccountIdentifier('');
        setIsDefaultDest(false);
        if (onRefresh) await onRefresh();
      } else {
        showToast({ message: res.error || t('portalPayoutDestFailed'), type: 'error' });
      }
    } finally {
      setIsSavingDest(false);
    }
  };

  const handleSetDefault = async (destId: string) => {
    const res = await PayoutsRepository.setDefaultDestination(restaurantId, destId);
    if (res.success) {
      showToast({ message: t('portalPayoutDestDefaultSet'), type: 'success' });
      if (onRefresh) await onRefresh();
    } else {
      showToast({ message: res.error || t('portalPayoutDestFailed'), type: 'error' });
    }
  };

  const handleConfirmReplace = async () => {
    if (!replacingDest) return;
    setReplacingDest(null);
    setIsAddDestModalVisible(true);
  };

  const handleConfirmDisable = (targetId: string) => {
    setPendingDisableDestId(null);
    void (async () => {
      const res = await PayoutsRepository.disableDestination(restaurantId, targetId);
      if (res.success) {
        showToast({ message: t('portalPayoutDestRemoved'), type: 'success' });
        if (onRefresh) await onRefresh();
      } else {
        showToast({ message: res.error || t('portalPayoutDestFailed'), type: 'error' });
      }
    })();
  };

  const filteredTx = useMemo(() => {
    if (txFilter === 'ALL') return transactions;
    return transactions.filter((tx) => tx.paymentStatus === txFilter);
  }, [transactions, txFilter]);

  const canSetupPayouts = userRole === 'OWNER';
  const tabItems: { key: FinanceSection; icon: keyof typeof Ionicons.glyphMap; label: string }[] = [
    { key: 'OVERVIEW', icon: 'pie-chart-outline', label: translate("restaurant.earningsOver.overview", language) },
    { key: 'STATEMENT', icon: 'document-text-outline', label: translate("restaurant.balance.statementTab", language) },
    {
      key: 'TRANSACTIONS',
      icon: 'receipt-outline',
      label: translate("restaurant.earningsOver.transactions", language, { v0: transactions.length }),
    },
    {
      key: 'SETTLEMENTS',
      icon: 'briefcase-outline',
      label: translate("restaurant.earningsOver.settlements", language, { v0: settlements.length }),
    },
    ...(canSetupPayouts
      ? [{ key: 'PAYOUTS' as FinanceSection, icon: 'card-outline' as const, label: translate("restaurant.earningsOver.payoutsDestinations", language) }]
      : []),
    {
      key: 'REFUNDS_DISPUTES',
      icon: 'shield-outline',
      label: translate("restaurant.earningsOver.refundsDisputes", language),
    },
  ];

  return (
    <View style={styles.container}>
      <View style={styles.sectionTabsRow}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sectionTabsScroll}>
          {tabItems.map((tab) => (
            <TouchableOpacity
              key={tab.key}
              style={[styles.sectionTabBtn, activeSection === tab.key && styles.sectionTabBtnActive]}
              onPress={() => setActiveSection(tab.key)}
              activeOpacity={0.8}
            >
              <Ionicons name={tab.icon} size={16} color={activeSection === tab.key ? colors.primary : colors.textMuted} />
              <Text style={[styles.sectionTabText, activeSection === tab.key && styles.sectionTabTextActive]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {activeSection === 'OVERVIEW' && (
        <EarningsOverviewTab
          restaurantId={restaurantId}
          canEditSchedule={userRole === 'OWNER'}
          styles={styles}
          colors={colors}
          language={language}
          dateFilter={dateFilter}
          onSelectDateFilter={handleDateFilterSelect}
          onExportStatement={handleExportStatement}
          availableToSettle={availableToSettle}
          pendingAmount={pendingAmount}
          settledAmount={settledAmount}
          grossFoodSales={grossFoodSales}
          platformCommission={platformCommission}
          refundDeductions={refundDeductions}
          adjustments={adjustments}
          deliveryShare={deliveryShare}
          netPayable={netPayable}
        />
      )}

      {activeSection === 'STATEMENT' && restaurantId ? (
        <RestaurantStatementPanel restaurantId={restaurantId} language={language} />
      ) : null}

      {activeSection === 'TRANSACTIONS' && (
        <EarningsTransactionsTab
          styles={styles}
          colors={colors}
          language={language}
          txFilter={txFilter}
          onChangeTxFilter={setTxFilter}
          filteredTx={filteredTx}
        />
      )}

      {activeSection === 'SETTLEMENTS' && (
        <EarningsSettlementsTab styles={styles} colors={colors} language={language} settlements={settlements} />
      )}

      {activeSection === 'PAYOUTS' && (
        <EarningsPayoutsTab
          styles={styles}
          payoutStyles={payoutStyles}
          colors={colors}
          language={language}
          isOwnerOrFinance={isOwnerOrFinance}
          destinations={destinations}
          payouts={payouts}
          onOpenAddModal={() => setIsAddDestModalVisible(true)}
          onSetDefault={handleSetDefault}
          onReplace={setReplacingDest}
          onDisable={setPendingDisableDestId}
        />
      )}

      {activeSection === 'REFUNDS_DISPUTES' && (
        <RefundsDisputesPanel refunds={refunds} disputes={disputes} onRefresh={onRefresh} language={language} />
      )}

      <EarningsModals
        styles={payoutStyles}
        colors={colors}
        language={language}
        t={t}
        isAddDestModalVisible={isAddDestModalVisible}
        onCloseAddModal={() => setIsAddDestModalVisible(false)}
        destType={destType}
        onChangeDestType={setDestType}
        provider={provider}
        onChangeProvider={setProvider}
        rawAccountIdentifier={rawAccountIdentifier}
        onChangeRawAccountIdentifier={setRawAccountIdentifier}
        accountName={accountName}
        onChangeAccountName={setAccountName}
        isDefaultDest={isDefaultDest}
        onToggleDefaultDest={() => setIsDefaultDest((prev) => !prev)}
        isSavingDest={isSavingDest}
        onSaveDestination={handleSaveDestination}
        replacingDest={replacingDest}
        onCancelReplace={() => setReplacingDest(null)}
        onConfirmReplace={handleConfirmReplace}
        pendingDisableDestId={pendingDisableDestId}
        onCancelDisable={() => setPendingDisableDestId(null)}
        onConfirmDisable={handleConfirmDisable}
      />
    </View>
  );
};
