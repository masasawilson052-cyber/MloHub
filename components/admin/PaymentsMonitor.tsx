import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { PaymentTransactionEntity } from '../../db/types';
import { PaymentQueuePanel } from './money-control/PaymentQueuePanel';
import { DailyReconciliationPanel } from './money-control/DailyReconciliationPanel';
import { PaymentsListPanel } from './payments/PaymentsListPanel';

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
    { key: 'QUEUE', label: isSw ? 'Foleni (>10dk)' : 'Stuck Queue' },
    { key: 'RECON', label: isSw ? 'Uhakiki wa Siku' : 'Daily Money Check' },
    { key: 'ALL', label: isSw ? 'Malipo Yote' : 'All Payments' },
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
  title: { fontSize: 20, fontWeight: '900' },
  tabRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tabBtn: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 8 },
  tabText: { fontSize: 12.5, fontWeight: '800' },
});
