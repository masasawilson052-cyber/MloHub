import { Typography } from '../../../theme/typography';
import { formatDateTime } from '../../../utils/format';
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { PlatformIncident } from '../../../types/platformSwitches';

interface IncidentLogCardProps {
  incidents: PlatformIncident[];
}

export const IncidentLogCard: React.FC<IncidentLogCardProps> = ({ incidents }) => {
  const { colors } = useTheme();
  const { t } = useLanguage();

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.header}>
        <Ionicons name="document-text-outline" size={18} color={colors.primary} />
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {t('adminIncidentsTitle')} ({incidents.length})
        </Text>
      </View>

      {incidents.length === 0 ? (
        <Text style={[styles.empty, { color: colors.textSecondary }]}>
          {t('adminIncidentsEmpty')}
        </Text>
      ) : (
        incidents.map((inc) => {
          const isOpen = inc.status === 'OPEN';
          return (
            <View
              key={inc.id}
              style={[
                styles.row,
                {
                  borderColor: isOpen ? colors.danger : colors.border,
                  backgroundColor: isOpen ? colors.dangerSoft : colors.surfaceInteractive,
                },
              ]}
            >
              <View style={styles.rowTop}>
                <Text style={[styles.keyText, { color: colors.textPrimary }]}>
                  {inc.switchKey}
                  {inc.scopeValue ? ` • ${inc.scopeValue}` : ''}
                </Text>
                <View
                  style={[
                    styles.badge,
                    { backgroundColor: isOpen ? colors.danger : colors.successSoft },
                  ]}
                >
                  <Text
                    style={[
                      styles.badgeText,
                      { color: isOpen ? colors.onPrimary : colors.success },
                    ]}
                  >
                    {inc.status}
                  </Text>
                </View>
              </View>
              <Text style={[styles.reason, { color: colors.textPrimary }]}>{inc.openReason}</Text>
              <Text style={[styles.meta, { color: colors.textSecondary }]}>
                {t('adminIncidentOpenedBy')}: {inc.openedByName} •{' '}
                {formatDateTime(inc.openedAt, 'en')}
              </Text>
              {inc.closedAt && (
                <Text style={[styles.meta, { color: colors.success }]}>
                  {t('adminIncidentClosedBy')}: {inc.closedByName || 'Admin'} •{' '}
                  {formatDateTime(inc.closedAt, 'en')}
                  {inc.closeNote ? ` — ${inc.closeNote}` : ''}
                </Text>
              )}
            </View>
          );
        })
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: Typography.body.fontSize, fontWeight: '800' },
  empty: { fontSize: Typography.bodySmall.fontSize },
  row: { borderWidth: 1, borderRadius: 10, padding: 10, gap: 4 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  keyText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800', flex: 1 },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 99 },
  badgeText: { fontSize: Typography.caption.fontSize, fontWeight: '800' },
  reason: { fontSize: Typography.bodySmall.fontSize },
  meta: { fontSize: Typography.caption.fontSize },
});
