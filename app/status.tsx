import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { LaunchOpsRepository, type PublicStatusSummary } from '../repositories/launchOps.repository';
import { Typography } from '../theme/typography';
import { formatDateTime } from '../utils/format';

export default function PublicStatusPage() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const [status, setStatus] = useState<PublicStatusSummary | null>(null);

  useEffect(() => {
    let active = true;
    void LaunchOpsRepository.getPublicStatus().then((res) => {
      if (active) setStatus(res);
    });
    return () => {
      active = false;
    };
  }, []);

  const overallColor =
    status?.overall_status === 'OPERATIONAL'
      ? colors.success
      : status?.overall_status === 'MAINTENANCE'
        ? colors.error
        : colors.warning;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{t('statusPageTitle')}</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{t('statusPageSubtitle')}</Text>

        <View style={[styles.banner, { backgroundColor: colors.surface, borderColor: overallColor }]}>
          <Text style={[styles.bannerLabel, { color: overallColor }]}>
            {status?.overall_status ?? 'OPERATIONAL'}
          </Text>
          {status?.generated_at ? (
            <Text style={[styles.meta, { color: colors.textSecondary }]}>
              {formatDateTime(status.generated_at)}
            </Text>
          ) : null}
        </View>

        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t('statusIncidentsTitle')}</Text>
        {!status || status.active_incidents.length === 0 ? (
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.body, { color: colors.textSecondary }]}>{t('statusNoIncidents')}</Text>
          </View>
        ) : (
          status.active_incidents.map((inc) => (
            <View key={inc.id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.warning }]}>
              <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>{inc.component}</Text>
              <Text style={[styles.body, { color: colors.textSecondary }]}>{inc.summary}</Text>
            </View>
          ))
        )}

        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t('statusServicesTitle')}</Text>
        {(status?.services ?? []).map((svc) => (
          <View key={svc.service} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.row}>
              <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>{svc.service}</Text>
              <Text style={[styles.meta, { color: colors.success }]}>{svc.status}</Text>
            </View>
            <Text style={[styles.meta, { color: colors.textSecondary }]}>{formatDateTime(svc.last_seen_at)}</Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { maxWidth: 820, width: '100%', alignSelf: 'center', padding: 16, gap: 12 },
  title: { ...Typography.heading1 },
  subtitle: { ...Typography.bodySmall },
  banner: { padding: 16, borderRadius: 12, borderWidth: 2, gap: 4 },
  bannerLabel: { ...Typography.heading2 },
  sectionTitle: { ...Typography.heading3, marginTop: 8 },
  card: { padding: 14, borderRadius: 12, borderWidth: 1, gap: 4 },
  cardTitle: { ...Typography.bodySemiBold },
  body: { ...Typography.bodySmall },
  meta: { ...Typography.metadata },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
