import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Typography } from '../../../theme/typography';
import { useLanguage } from '../../../context/LanguageContext';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Chip } from '../../ui/Chip';
import { ErrorState } from '../../ui/ErrorState';
import { Modal } from '../../ui/Modal';
import { Skeleton } from '../../ui/Skeleton';
import { TextField } from '../../ui/TextField';
import { Toast } from '../../ui/Toast';
import { formatMoney, pickLocalized } from '../../../utils/format';
import { AdminZonesRepository, ServiceAreaOverviewRow, ServiceZonesOverviewPayload } from '../../../repositories/adminZones.repository';
import { ZonePauseModal } from './ZonePauseModal';

interface ServiceZonesScreenProps {
  canEditSettings?: boolean;
  canActOps?: boolean;
}

export function ServiceZonesScreen({ canEditSettings = false, canActOps = false }: ServiceZonesScreenProps) {
  const { t, language } = useLanguage();
  const styles = useThemedStyles(createStyles);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [data, setData] = useState<ServiceZonesOverviewPayload>({ cities: [], areas: [], branch_delivery_zones: [] });
  const [pauseTarget, setPauseTarget] = useState<ServiceAreaOverviewRow | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editingArea, setEditingArea] = useState<ServiceAreaOverviewRow | null>(null);
  const [cityId, setCityId] = useState('');
  const [areaName, setAreaName] = useState('');
  const [latStr, setLatStr] = useState('');
  const [lngStr, setLngStr] = useState('');
  const [radiusStr, setRadiusStr] = useState('5');
  const [savingArea, setSavingArea] = useState(false);
  const [toastState, setToastState] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await AdminZonesRepository.getOverview();
      setData(res);
      if (!cityId && res.cities.length > 0) setCityId(res.cities[0].id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setLoading(false);
    }
  }, [cityId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const openAreaModal = (area: ServiceAreaOverviewRow | null) => {
    setEditingArea(area);
    setCityId(area?.city_id || data.cities[0]?.id || '');
    setAreaName(area?.name || '');
    setLatStr(area?.center_latitude != null ? String(area.center_latitude) : '');
    setLngStr(area?.center_longitude != null ? String(area.center_longitude) : '');
    setRadiusStr(area ? String(area.radius_km) : '5');
    setEditOpen(true);
  };

  const handleSaveArea = async () => {
    if (!cityId || areaName.trim().length < 2) return;
    setSavingArea(true);
    try {
      await AdminZonesRepository.upsertArea({
        id: editingArea?.id || null,
        cityId,
        name: areaName,
        centerLatitude: latStr.trim() ? Number(latStr) : null,
        centerLongitude: lngStr.trim() ? Number(lngStr) : null,
        radiusKm: Number(radiusStr || 5),
      });
      setEditOpen(false);
      await load();
    } catch (err) {
      setToastState({ msg: err instanceof Error ? err.message : t('common.error'), type: 'error' });
    } finally {
      setSavingArea(false);
    }
  };

  const handleResume = async (area: ServiceAreaOverviewRow) => {
    try {
      await AdminZonesRepository.resumeZone(area.id);
      await load();
    } catch (err) {
      setToastState({ msg: err instanceof Error ? err.message : t('common.error'), type: 'error' });
    }
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <View style={styles.flex1}>
          <Text style={styles.title}>{t('admin.zones.title')}</Text>
          <Text style={styles.subtitle}>{t('admin.zones.subtitle')}</Text>
        </View>
        {canEditSettings && (
          <Button title={t('admin.zones.addArea')} size="sm" onPress={() => openAreaModal(null)} />
        )}
      </View>

      <Card style={styles.infoCard}>
        <Text style={styles.metaText}>{t('admin.zones.mapFallbackNote')}</Text>
      </Card>

      {errorMsg ? (
        <ErrorState title={t('common.error')} message={errorMsg} onRetry={load} />
      ) : loading ? (
        <Skeleton height={110} />
      ) : (
        <View style={styles.section}>
          {data.areas.map((area) => (
            <Card key={area.id} style={styles.areaCard}>
              <View style={styles.rowBetween}>
                <Text style={styles.areaName}>{`${area.city_name} · ${area.name}`}</Text>
                <View style={styles.badgeRow}>
                  <Badge label={t('admin.zones.openRestaurants', { count: String(area.open_restaurants_count) })} variant="info" />
                  {area.active_pause && (
                    <Badge label={t('admin.zones.pausedBadge', { scope: area.active_pause.scope })} variant="error" />
                  )}
                </View>
              </View>

              <Text style={styles.metaText}>
                {t('admin.zones.areaCoords', {
                  lat: area.center_latitude != null ? String(area.center_latitude) : '-',
                  lng: area.center_longitude != null ? String(area.center_longitude) : '-',
                  radius: String(area.radius_km),
                })}
              </Text>
              <Text style={styles.metaText}>
                {t('admin.zones.todayMetrics', {
                  orders: String(area.today.orders_count),
                  missed: String(area.today.missed_orders_count),
                  avg: area.today.avg_delivery_minutes != null ? String(area.today.avg_delivery_minutes) : '-',
                })}
              </Text>
              <Text style={styles.metaText}>
                {t('admin.zones.weekMetrics', {
                  orders: String(area.last_7d.orders_count),
                  missed: String(area.last_7d.missed_orders_count),
                  avg: area.last_7d.avg_delivery_minutes != null ? String(area.last_7d.avg_delivery_minutes) : '-',
                })}
              </Text>

              {area.active_pause && (
                <Text style={styles.pauseMsg}>
                  {pickLocalized(language, area.active_pause.customer_message_en, area.active_pause.customer_message_sw)}
                </Text>
              )}

              <View style={styles.actionsRow}>
                {canEditSettings && (
                  <Button title={t('admin.zones.editArea')} size="sm" variant="tertiary" onPress={() => openAreaModal(area)} />
                )}
                {canActOps && !area.active_pause && (
                  <Button title={t('admin.zones.pauseZone')} size="sm" variant="destructive" onPress={() => setPauseTarget(area)} />
                )}
                {canActOps && area.active_pause && (
                  <Button title={t('admin.zones.resumeZone')} size="sm" variant="secondary" onPress={() => void handleResume(area)} />
                )}
              </View>
            </Card>
          ))}

          <Card style={styles.areaCard}>
            <Text style={styles.areaName}>{t('admin.zones.branchZonesTitle', { count: String(data.branch_delivery_zones.length) })}</Text>
            {data.branch_delivery_zones.map((bz) => (
              <Text key={bz.id} style={styles.metaText}>
                {`${bz.restaurant_name} (${bz.branch_name}) · ${bz.zone_name} · ${formatMoney(bz.fee_tzs)} · ${bz.estimated_delivery_minutes} min`}
              </Text>
            ))}
          </Card>
        </View>
      )}

      <ZonePauseModal
        area={pauseTarget}
        onClose={() => setPauseTarget(null)}
        onPaused={load}
        onError={(msg) => setToastState({ msg, type: 'error' })}
      />

      <Modal visible={editOpen} onClose={() => setEditOpen(false)} title={editingArea ? t('admin.zones.editArea') : t('admin.zones.addArea')}>
        <View style={styles.section}>
          <Text style={styles.metaText}>{t('admin.zones.cityLabel')}</Text>
          <View style={styles.badgeRow}>
            {data.cities.map((c) => (
              <Chip key={c.id} label={c.name} selected={cityId === c.id} onPress={() => setCityId(c.id)} />
            ))}
          </View>
          <TextField label={t('admin.zones.areaNameLabel')} value={areaName} onChangeText={setAreaName} />
          <TextField label={t('admin.zones.latLabel')} value={latStr} onChangeText={setLatStr} keyboardType="numeric" />
          <TextField label={t('admin.zones.lngLabel')} value={lngStr} onChangeText={setLngStr} keyboardType="numeric" />
          <TextField label={t('admin.zones.radiusLabel')} value={radiusStr} onChangeText={setRadiusStr} keyboardType="numeric" />
          <Button title={t('common.save')} onPress={handleSaveArea} loading={savingArea} />
        </View>
      </Modal>

      <Toast visible={Boolean(toastState)} message={toastState?.msg || ''} type={toastState?.type || 'info'} onDismiss={() => setToastState(null)} />
    </ScrollView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    root: { flex: 1 },
    content: { gap: Spacing.md, paddingBottom: Spacing.xl },
    headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.sm, flexWrap: 'wrap' },
    flex1: { flex: 1, minWidth: 200 },
    title: { ...Typography.title, color: colors.textPrimary },
    subtitle: { ...Typography.caption, color: colors.textSecondary },
    infoCard: { padding: Spacing.sm },
    section: { gap: Spacing.sm },
    areaCard: { padding: Spacing.md, gap: Spacing.xs },
    areaName: { ...Typography.heading, color: colors.textPrimary },
    rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.xs, flexWrap: 'wrap' },
    badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    metaText: { ...Typography.caption, color: colors.textSecondary },
    pauseMsg: { ...Typography.bodySmall, color: colors.error },
    actionsRow: { flexDirection: 'row', gap: Spacing.xs, marginTop: Spacing.xs },
  });
