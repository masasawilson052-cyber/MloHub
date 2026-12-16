import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, ScrollView, StyleSheet, ActivityIndicator } from 'react-native';
import { useLanguage } from '../../../context/LanguageContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Typography } from '../../../theme/typography';
import { Card } from '../../ui/Card';
import { Button } from '../../ui/Button';
import { Banner } from '../../ui/Banner';
import { formatMoney } from '../../../utils/format';
import { fetchTrustSignals, TrustSignalsData } from '../../../repositories/admin360Moderation.repository';
import { Customer360Modal } from '../three60/Customer360Modal';
import { Restaurant360Modal } from '../three60/Restaurant360Modal';

export const TrustSignalsScreen: React.FC = () => {
  const { t } = useLanguage();
  const styles = useThemedStyles(createStyles);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [signals, setSignals] = useState<TrustSignalsData | null>(null);
  const [customer360Id, setCustomer360Id] = useState<string | null>(null);
  const [restaurant360Id, setRestaurant360Id] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchTrustSignals();
      setSignals(res);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('common.error'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>{t('admin.trust.title')}</Text>
      <Text style={styles.subtitle}>{t('admin.trust.subtitle')}</Text>

      {error ? <Banner variant="error" message={error} /> : null}

      {loading || !signals ? (
        <ActivityIndicator size="large" />
      ) : (
        <>
          <Card style={styles.card}>
            <Text style={styles.sectionTitle}>{t('admin.trust.highRefunds')} ({signals.customer_high_refunds.length})</Text>
            {signals.customer_high_refunds.length === 0 ? (
              <Text style={styles.meta}>{t('admin.trust.none')}</Text>
            ) : (
              signals.customer_high_refunds.map((c) => (
                <View key={c.user_id} style={styles.rowBetween}>
                  <Text style={styles.item}>{c.full_name} ({c.refund_count})</Text>
                  <Button title={t('admin.three60.customer.viewBtn')} variant="tertiary" onPress={() => setCustomer360Id(c.user_id)} />
                </View>
              ))
            )}
          </Card>

          <Card style={styles.card}>
            <Text style={styles.sectionTitle}>{t('admin.trust.cashIncidents')} ({signals.customer_cash_incidents.length})</Text>
            {signals.customer_cash_incidents.length === 0 ? (
              <Text style={styles.meta}>{t('admin.trust.none')}</Text>
            ) : (
              signals.customer_cash_incidents.map((c) => (
                <View key={c.user_id} style={styles.rowBetween}>
                  <Text style={styles.item}>{c.full_name} ({c.incident_count})</Text>
                  <Button title={t('admin.three60.customer.viewBtn')} variant="tertiary" onPress={() => setCustomer360Id(c.user_id)} />
                </View>
              ))
            )}
          </Card>

          <Card style={styles.card}>
            <Text style={styles.sectionTitle}>
              {t('admin.trust.sharedPhones')} ({signals.shared_phones.length}) · {t('admin.trust.sharedDevices')} ({signals.shared_devices.length})
            </Text>
            {signals.shared_phones.map((p, idx) => (
              <Text key={`sp-${idx}`} style={styles.meta}>{p.masked_phone} ({p.account_count})</Text>
            ))}
            {signals.shared_devices.map((d, idx) => (
              <Text key={`sd-${idx}`} style={styles.meta}>{d.device_hint} ({d.account_count})</Text>
            ))}
            {signals.shared_phones.length === 0 && signals.shared_devices.length === 0 ? (
              <Text style={styles.meta}>{t('admin.trust.none')}</Text>
            ) : null}
          </Card>

          <Card style={styles.card}>
            <Text style={styles.sectionTitle}>{t('admin.trust.highDecline')} ({signals.restaurant_high_decline.length})</Text>
            {signals.restaurant_high_decline.length === 0 ? (
              <Text style={styles.meta}>{t('admin.trust.none')}</Text>
            ) : (
              signals.restaurant_high_decline.map((r) => (
                <View key={r.restaurant_id} style={styles.rowBetween}>
                  <Text style={styles.item}>{r.restaurant_name} · {r.decline_rate_pct}%</Text>
                  <Button title={t('admin.three60.restaurant.viewBtn')} variant="tertiary" onPress={() => setRestaurant360Id(r.restaurant_id)} />
                </View>
              ))
            )}
          </Card>

          <Card style={styles.card}>
            <Text style={styles.sectionTitle}>{t('admin.trust.cashDebt')} ({signals.restaurant_cash_debt.length})</Text>
            {signals.restaurant_cash_debt.length === 0 ? (
              <Text style={styles.meta}>{t('admin.trust.none')}</Text>
            ) : (
              signals.restaurant_cash_debt.map((r) => (
                <View key={r.restaurant_id} style={styles.rowBetween}>
                  <Text style={styles.item}>{r.restaurant_name} · {formatMoney(r.owed_tzs)} / {formatMoney(r.max_owed_tzs)}</Text>
                  <Button title={t('admin.three60.restaurant.viewBtn')} variant="tertiary" onPress={() => setRestaurant360Id(r.restaurant_id)} />
                </View>
              ))
            )}
          </Card>
        </>
      )}

      <Customer360Modal visible={Boolean(customer360Id)} userId={customer360Id} onClose={() => setCustomer360Id(null)} onChanged={load} />
      <Restaurant360Modal visible={Boolean(restaurant360Id)} restaurantId={restaurant360Id} onClose={() => setRestaurant360Id(null)} onChanged={load} />
    </ScrollView>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { padding: 16, gap: 12 },
    title: { color: colors.textPrimary, fontSize: Typography.title.fontSize, fontWeight: '700' },
    subtitle: { color: colors.textSecondary, fontSize: Typography.body.fontSize },
    card: { padding: 14, gap: 8 },
    sectionTitle: { color: colors.textPrimary, fontSize: Typography.heading.fontSize, fontWeight: '700' },
    item: { color: colors.textPrimary, fontSize: Typography.body.fontSize, flex: 1 },
    meta: { color: colors.textSecondary, fontSize: Typography.caption.fontSize },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  });
