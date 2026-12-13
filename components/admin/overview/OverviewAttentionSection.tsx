import { Typography } from '../../../theme/typography';
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { AdminTabId } from '../AdminSidebar';

export interface AttentionItem {
  id: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'INFO';
  title: string;
  description: string;
  targetTab: AdminTabId;
  count?: number;
}

interface OverviewAttentionSectionProps {
  items: AttentionItem[];
  onNavigateTab: (tab: AdminTabId) => void;
}

export const OverviewAttentionSection: React.FC<OverviewAttentionSectionProps> = ({
  items,
  onNavigateTab,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();

  if (items.length === 0) {
    return (
      <View style={[styles.clearCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={[styles.clearIcon, { backgroundColor: colors.successSoft }]}>
          <Ionicons name="checkmark-done" size={20} color={colors.success} />
        </View>
        <View style={styles.flex}>
          <Text style={[styles.clearTitle, { color: colors.textPrimary }]}>
            {t('adminOverviewAllClear')}
          </Text>
          <Text style={[styles.clearSub, { color: colors.textSecondary }]}>
            {t('adminOverviewAllClearDesc')}
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.list}>
      {items.map((item) => {
        const isCrit = item.severity === 'CRITICAL';
        const isHigh = item.severity === 'HIGH';
        const fg = isCrit ? colors.danger : isHigh ? colors.warning : colors.primary;
        const bg = isCrit ? colors.dangerSoft : isHigh ? colors.warningSoft : colors.primarySoft;

        return (
          <TouchableOpacity
            key={item.id}
            style={[
              styles.card,
              {
                backgroundColor: colors.card,
                borderColor: isCrit ? colors.danger : colors.border,
              },
            ]}
            onPress={() => onNavigateTab(item.targetTab)}
          >
            <View style={styles.topRow}>
              <View style={[styles.badge, { backgroundColor: bg }]}>
                <Text style={[styles.badgeText, { color: fg }]}>{item.severity}</Text>
              </View>
              {item.count != null && (
                <Text style={[styles.count, { color: fg }]}>{item.count}</Text>
              )}
            </View>
            <Text style={[styles.title, { color: colors.textPrimary }]}>{item.title}</Text>
            <Text style={[styles.desc, { color: colors.textSecondary }]}>{item.description}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  clearCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 12, borderWidth: 1 },
  clearIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
  clearTitle: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
  clearSub: { fontSize: Typography.caption.fontSize, marginTop: 2 },
  list: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: { flex: 1, minWidth: 230, borderWidth: 1, borderRadius: 12, padding: 12, gap: 6 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 99 },
  badgeText: { fontSize: Typography.caption.fontSize, fontWeight: '800' },
  count: { fontSize: Typography.body.fontSize, fontWeight: '900' },
  title: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
  desc: { fontSize: Typography.caption.fontSize, lineHeight: 17 },
});
