import { Typography } from '../../../theme/typography';
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { ClientErrorSummary } from '../../../types/platformSwitches';
import { translate } from '../../../i18n/translate';

interface ClientErrorsHealthCardProps {
  total24h: number;
  topErrors: ClientErrorSummary[];
}

export const ClientErrorsHealthCard: React.FC<ClientErrorsHealthCardProps> = ({
  total24h,
  topErrors,
}) => {
  const { colors } = useTheme();
  const { language } = useLanguage();
  const isSw = language === 'sw';

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.headerRow}>
        <Ionicons
          name="bug-outline"
          size={18}
          color={total24h > 0 ? colors.danger : colors.success}
        />
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {translate("admin.clientErrorsHealth.topClientErrorsLast", isSw ? 'sw' : 'en')}
        </Text>
        <View
          style={[
            styles.badge,
            { backgroundColor: total24h > 0 ? colors.dangerSoft : colors.successSoft },
          ]}
        >
          <Text
            style={[
              styles.badgeText,
              { color: total24h > 0 ? colors.danger : colors.success },
            ]}
          >
            {total24h}
          </Text>
        </View>
      </View>

      {topErrors.length === 0 ? (
        <Text style={[styles.empty, { color: colors.textSecondary }]}>
          {translate("admin.clientErrorsHealth.noClientErrorsRecorded", isSw ? 'sw' : 'en')}
        </Text>
      ) : (
        topErrors.map((err) => (
          <View key={err.fingerprint} style={[styles.row, { borderTopColor: colors.border }]}>
            <View style={styles.flex}>
              <Text style={[styles.msg, { color: colors.textPrimary }]} numberOfLines={2}>
                {err.message}
              </Text>
              <Text style={[styles.meta, { color: colors.textSecondary }]}>
                {err.route} • {err.platform} •{' '}
                {translate("admin.clientErrorsHealth.devices", isSw ? 'sw' : 'en', { v0: err.affectedDevices })}
              </Text>
            </View>
            <View style={[styles.countPill, { backgroundColor: colors.dangerSoft }]}>
              <Text style={[styles.countText, { color: colors.danger }]}>×{err.occurrences}</Text>
            </View>
          </View>
        ))
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontSize: Typography.body.fontSize, fontWeight: '800' },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99 },
  badgeText: { fontSize: Typography.caption.fontSize, fontWeight: '800' },
  empty: { fontSize: Typography.bodySmall.fontSize },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 8, borderTopWidth: 1 },
  flex: { flex: 1 },
  msg: { fontSize: Typography.bodySmall.fontSize, fontWeight: '700' },
  meta: { fontSize: Typography.caption.fontSize, marginTop: 2 },
  countPill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  countText: { fontSize: Typography.caption.fontSize, fontWeight: '800' },
});
