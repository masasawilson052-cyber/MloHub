import { Typography } from '../../theme/typography';
import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { PaymentTransactionEntity } from '../../types/entities';
import { PaymentQueuePanel } from './money-control/PaymentQueuePanel';
import { DailyReconciliationPanel } from './money-control/DailyReconciliationPanel';
import { PaymentsListPanel } from './payments/PaymentsListPanel';
import { translate } from '../../i18n/translate';

interface PaymentsMonitorProps {
  payments?: PaymentTransactionEntity[];
  language?: 'en' | 'sw';
}

export const PaymentsMonitor: React.FC<PaymentsMonitorProps> = () => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const isSw = language === 'sw';
  const [viewMode, setViewMode] = useState<'QUEUE' | 'RECON' | 'ALL'>('QUEUE');

  const tabs: { key: 'QUEUE' | 'RECON' | 'ALL'; label: string }[] = [
    { key: 'QUEUE', label: translate("admin.paymentsMonitor.stuckQueue", isSw ? 'sw' : 'en') },
    { key: 'RECON', label: translate("admin.paymentsMonitor.dailyMoneyCheck", isSw ? 'sw' : 'en') },
    { key: 'ALL', label: translate("admin.paymentsMonitor.allPayments", isSw ? 'sw' : 'en') },
  ];

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.appBackground }]}
      contentContainerStyle={styles.content}
    >
      <Text style={[styles.title, { color: colors.textPrimary }]}>
        {t('adminTabPayments')}
      </Text>

      <View style={styles.tabRow}>
        {tabs.map((tab) => {
          const active = viewMode === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              style={[
                styles.tabBtn,
                {
                  backgroundColor: active ? colors.primary : colors.card,
                  borderColor: active ? colors.primary : colors.border,
                },
              ]}
              onPress={() => setViewMode(tab.key)}
            >
              <Text style={[styles.tabText, { color: active ? colors.onPrimary : colors.textPrimary }]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {viewMode === 'QUEUE' && <PaymentQueuePanel language={language} />}
      {viewMode === 'RECON' && <DailyReconciliationPanel language={language} />}
      {viewMode === 'ALL' && <PaymentsListPanel />}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  title: { fontSize: Typography.heading.fontSize, fontWeight: '900' },
  tabRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tabBtn: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 8 },
  tabText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
});
