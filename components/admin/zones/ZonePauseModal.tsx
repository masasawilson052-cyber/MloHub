import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { serverNow } from '../../../utils/eatTime';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Typography } from '../../../theme/typography';
import { useLanguage } from '../../../context/LanguageContext';
import { Button } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { Modal } from '../../ui/Modal';
import { TextField } from '../../ui/TextField';
import { AdminZonesRepository, ServiceAreaOverviewRow, ZonePauseScope } from '../../../repositories/adminZones.repository';

interface ZonePauseModalProps {
  area: ServiceAreaOverviewRow | null;
  onClose: () => void;
  onPaused: () => Promise<void>;
  onError: (msg: string) => void;
}

const SCOPES: ZonePauseScope[] = ['DELIVERY_INTO_AREA', 'RESTAURANTS_IN_AREA', 'BOTH'];

export function ZonePauseModal({ area, onClose, onPaused, onError }: ZonePauseModalProps) {
  const { t } = useLanguage();
  const styles = useThemedStyles(createStyles);

  const [scope, setScope] = useState<ZonePauseScope>('DELIVERY_INTO_AREA');
  const [reason, setReason] = useState('');
  const [msgEn, setMsgEn] = useState('');
  const [msgSw, setMsgSw] = useState('');
  const [durationMins, setDurationMins] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    if (!area || reason.trim().length < 3) return;
    setSaving(true);
    try {
      const mins = Number(durationMins);
      const pausedUntil =
        Number.isFinite(mins) && mins > 0
          ? new Date(serverNow() + mins * 60 * 1000).toISOString()
          : null;
      await AdminZonesRepository.pauseZone({
        serviceAreaId: area.id,
        scope,
        reason,
        customerMessageEn: msgEn,
        customerMessageSw: msgSw,
        pausedUntil,
      });
      setReason('');
      setMsgEn('');
      setMsgSw('');
      setDurationMins('');
      await onPaused();
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={Boolean(area)} onClose={onClose} title={t('admin.zones.pauseZone')}>
      <View style={styles.body}>
        <Text style={styles.areaTitle}>{area ? `${area.city_name} · ${area.name}` : ''}</Text>
        <Text style={styles.label}>{t('admin.zones.pauseScopeLabel')}</Text>
        <View style={styles.chipsRow}>
          {SCOPES.map((sc) => (
            <Chip key={sc} label={t(`admin.zones.scope.${sc}`)} selected={scope === sc} onPress={() => setScope(sc)} />
          ))}
        </View>
        <TextField label={t('admin.zones.reasonLabel')} value={reason} onChangeText={setReason} />
        <TextField label={t('admin.zones.messageEnLabel')} value={msgEn} onChangeText={setMsgEn} />
        <TextField label={t('admin.zones.messageSwLabel')} value={msgSw} onChangeText={setMsgSw} />
        <TextField label={t('admin.zones.durationMinutesLabel')} value={durationMins} onChangeText={setDurationMins} keyboardType="numeric" />
        <Button title={t('admin.zones.pauseZone')} onPress={handleSubmit} loading={saving} disabled={reason.trim().length < 3} />
      </View>
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    body: { gap: Spacing.sm },
    areaTitle: { ...Typography.heading, color: colors.textPrimary },
    label: { ...Typography.label, color: colors.textSecondary },
    chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  });
