import { Typography } from '../../theme/typography';
import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { RefundTrackerPanel } from './money-control/RefundTrackerPanel';
import { RefundsManagePanel } from './refunds/RefundsManagePanel';
import { translate } from '../../i18n/translate';

interface RefundsDisputesCenterProps {
  language?: 'en' | 'sw';
}

export const RefundsDisputesCenter: React.FC<RefundsDisputesCenterProps> = () => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const isSw = language === 'sw';
  const [mode, setMode] = useState<'TRACKER' | 'MANAGE'>('TRACKER');

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.appBackground }]}
      contentContainerStyle={styles.content}
    >
      <Text style={[styles.title, { color: colors.textPrimary }]}>
        {t('adminTabRefunds')}
      </Text>
      <View style={styles.tabRow}>
        {(
          [
            { key: 'TRACKER', label: translate("admin.refundsDisputesCenter.refundTracker", isSw ? 'sw' : 'en') },
            { key: 'MANAGE', label: translate("admin.refundsDisputesCenter.approvalsDisputes", isSw ? 'sw' : 'en') },
          ] as const
        ).map((tb) => {
          const active = mode === tb.key;
          return (
            <TouchableOpacity
              key={tb.key}
              style={[
                styles.tabBtn,
                {
                  backgroundColor: active ? colors.primary : colors.card,
                  borderColor: active ? colors.primary : colors.border,
                },
              ]}
              onPress={() => setMode(tb.key)}
            >
              <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: active ? colors.onPrimary : colors.textPrimary }}>
                {tb.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {mode === 'TRACKER' ? <RefundTrackerPanel language={language} /> : <RefundsManagePanel />}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  title: { fontSize: Typography.heading.fontSize, fontWeight: '900' },
  tabRow: { flexDirection: 'row', gap: 8 },
  tabBtn: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 14, paddingVertical: 8 },
});
