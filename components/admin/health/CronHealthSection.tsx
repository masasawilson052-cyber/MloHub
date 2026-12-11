import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { CronHealthItem } from '../../../types/platformSwitches';

interface CronHealthSectionProps {
  crons: CronHealthItem[];
}

export const CronHealthSection: React.FC<CronHealthSectionProps> = ({ crons }) => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const isSw = language === 'sw';

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.header}>
        <Ionicons name="time-outline" size={18} color={colors.primary} />
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {t('adminHealthCronsTitle')}
        </Text>
      </View>

      {crons.map((c) => {
        const isRed = c.status === 'RED';
        const isAmber = c.status === 'AMBER';
        const badgeBg = isRed ? colors.dangerSoft : isAmber ? colors.warningSoft : colors.successSoft;
        const badgeFg = isRed ? colors.danger : isAmber ? colors.warning : colors.success;
        const statusLabel = isRed
          ? t('adminHealthCronMissedRed')
          : isAmber
          ? t('adminHealthCronMissedAmber')
          : t('adminHealthCronHealthy');

        return (
          <View
            key={c.jobName}
            style={[
              styles.row,
              {
                borderColor: isRed ? colors.danger : colors.border,
                backgroundColor: isRed ? colors.dangerSoft : colors.surfaceInteractive,
              },
            ]}
          >
            <View style={styles.rowTop}>
              <Text style={[styles.jobLabel, { color: colors.textPrimary }]}>
                {isSw ? c.labelSw : c.labelEn}
              </Text>
              <View style={[styles.badge, { backgroundColor: badgeBg }]}>
                <Text style={[styles.badgeText, { color: badgeFg }]}>{statusLabel}</Text>
              </View>
            </View>
            <Text style={[styles.meta, { color: colors.textSecondary }]}>
              {c.lastSuccessAt
                ? `${isSw ? 'Ilifanikiwa mwisho' : 'Last success'}: ${new Date(c.lastSuccessAt).toLocaleString()}`
                : t('adminHealthCronNever')}
              {c.missedRuns > 0 ? ` • ${isSw ? 'Imekosa' : 'Missed'}: ${c.missedRuns}` : ''}
            </Text>
            {c.lastError ? (
              <Text style={[styles.err, { color: colors.danger }]} numberOfLines={2}>
                {c.lastError}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 15, fontWeight: '800' },
  row: { borderWidth: 1, borderRadius: 10, padding: 10, gap: 4 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  jobLabel: { fontSize: 13, fontWeight: '800', flex: 1 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99 },
  badgeText: { fontSize: 11, fontWeight: '800' },
  meta: { fontSize: 11.5 },
  err: { fontSize: 11.5, fontWeight: '600' },
});
