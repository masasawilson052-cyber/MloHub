import { Typography } from '../../../theme/typography';
import { serverNow } from '../../../utils/eatTime';
import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../../context/ToastContext';
import { PlatformSwitchesRepository } from '../../../repositories/platformSwitches.repository';
import {
  PlatformIncident,
  PlatformSwitchKey,
  PublicPlatformSwitches,
} from '../../../types/platformSwitches';
import { IncidentLogCard } from './IncidentLogCard';
import { translate } from '../../../i18n/translate';

const PAYMENT_METHOD_OPTIONS = [
  { code: 'MPESA', label: 'M-Pesa' },
  { code: 'MIXX_BY_YAS', label: 'Mixx by Yas' },
  { code: 'AIRTEL_MONEY', label: 'Airtel Money' },
  { code: 'HALOPESA', label: 'HaloPesa' },
  { code: 'CRDB', label: 'CRDB' },
  { code: 'NMB', label: 'NMB' },
  { code: 'CARD', label: 'Card' },
];

export const PlatformSwitchesPanel: React.FC = () => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const { showToast } = useToast();

  const [switches, setSwitches] = useState<PublicPlatformSwitches | null>(null);
  const [incidents, setIncidents] = useState<PlatformIncident[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [reason, setReason] = useState('');
  const [availableZones, setAvailableZones] = useState<string[]>([]);
  const [bannerEn, setBannerEn] = useState('');
  const [bannerSw, setBannerSw] = useState('');
  const [bannerHours, setBannerHours] = useState('2');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sw, incs, zonesList] = await Promise.all([
        PlatformSwitchesRepository.getPublicSwitches(true),
        PlatformSwitchesRepository.listIncidents('ALL', 30),
        PlatformSwitchesRepository.listDeliveryZones(),
      ]);
      setSwitches(sw);
      setIncidents(incs);
      setAvailableZones(zonesList);
      setBannerEn(sw.customerBanner.textEn || '');
      setBannerSw(sw.customerBanner.textSw || '');
    } catch (e: any) {
      showToast({ message: e?.message || t('adminActionFailed'), type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [showToast, t]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const applySwitch = async (
    key: PlatformSwitchKey,
    enabled: boolean,
    payload: Record<string, any> = {}
  ) => {
    if (reason.trim().length < 4) {
      showToast({ message: t('adminReasonRequired'), type: 'error' });
      return;
    }
    setBusy(true);
    try {
      const res = await PlatformSwitchesRepository.setSwitch(key, enabled, reason.trim(), payload);
      if (!res.success) {
        showToast({ message: res.error || t('adminActionFailed'), type: 'error' });
        return;
      }
      showToast({ message: t('adminActionSuccess'), type: 'success' });
      setReason('');
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  if (loading && !switches) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.heading, { color: colors.textPrimary }]}>
          {t('adminSwitchesTitle')}
        </Text>
        <Text style={[styles.sub, { color: colors.textSecondary }]}>
          {t('adminSwitchesSubtitle')}
        </Text>

        <Text style={[styles.label, { color: colors.textPrimary }]}>
          {t('adminSwitchReasonLabel')}
        </Text>
        <TextInput
          style={[
            styles.input,
            { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary },
          ]}
          value={reason}
          onChangeText={setReason}
          placeholder={t('adminSwitchReasonPlaceholder')}
          placeholderTextColor={colors.inputPlaceholder}
        />

        {/* Global Orders Pause */}
        <View style={[styles.switchRow, { borderColor: colors.border }]}>
          <View style={styles.flex}>
            <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>
              {t('adminSwitchOrdersPaused')}
            </Text>
            <Text style={[styles.rowSub, { color: colors.textSecondary }]}>
              {t('adminSwitchOrdersPausedDesc')}
            </Text>
          </View>
          <TouchableOpacity
            disabled={busy}
            style={[
              styles.btn,
              { backgroundColor: switches?.ordersPaused ? colors.success : colors.danger },
            ]}
            onPress={() => applySwitch('ORDERS_PAUSED', !switches?.ordersPaused)}
          >
            <Text style={styles.btnText}>
              {switches?.ordersPaused
                ? translate("admin.platformSwitches.resumeOrders", language)
                : translate("admin.platformSwitches.pauseAll", language)}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Restaurant Applications Toggle */}
        <View style={[styles.switchRow, { borderColor: colors.border }]}>
          <View style={styles.flex}>
            <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>
              {t('adminSwitchAppsEnabled')}
            </Text>
            <Text style={[styles.rowSub, { color: colors.textSecondary }]}>
              {t('adminSwitchAppsEnabledDesc')}
            </Text>
          </View>
          <TouchableOpacity
            disabled={busy}
            style={[
              styles.btn,
              {
                backgroundColor: switches?.restaurantApplicationsEnabled
                  ? colors.warning
                  : colors.success,
              },
            ]}
            onPress={() =>
              applySwitch('RESTAURANT_APPLICATIONS', !switches?.restaurantApplicationsEnabled)
            }
          >
            <Text style={styles.btnText}>
              {switches?.restaurantApplicationsEnabled
                ? t('adminSwitchDisable')
                : t('adminSwitchEnable')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Paused Neighbourhoods / Zones (Exact match from real delivery zones & wards) */}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>
          {t('adminSwitchPausedZones')}
        </Text>
        <Text style={[styles.rowSub, { color: colors.textSecondary }]}>
          {translate("admin.platformSwitches.selectAnExactDelivery", language)}
        </Text>
        <View style={styles.chipsWrap}>
          {availableZones.map((z) => {
            const isPaused = (switches?.pausedZones || []).some(
              (pz) => pz.toLowerCase() === z.toLowerCase()
            );
            return (
              <TouchableOpacity
                key={z}
                disabled={busy}
                style={[
                  styles.chip,
                  {
                    backgroundColor: isPaused ? colors.dangerSoft : colors.surfaceMuted,
                    borderColor: isPaused ? colors.danger : colors.border,
                  },
                ]}
                onPress={() => applySwitch('PAUSED_ZONES', !isPaused, { zone: z })}
              >
                <Ionicons
                  name={isPaused ? 'pause-circle' : 'location-outline'}
                  size={14}
                  color={isPaused ? colors.danger : colors.textSecondary}
                />
                <Text
                  style={[
                    styles.chipText,
                    { color: isPaused ? colors.danger : colors.textPrimary },
                  ]}
                >
                  {z} {isPaused ? `(${t('adminSwitchResumeZoneBtn')})` : ''}
                </Text>
              </TouchableOpacity>
            );
          })}
          {availableZones.length === 0 && (
            <Text style={[styles.rowSub, { color: colors.textSecondary }]}>
              {translate("admin.platformSwitches.noDeliveryZonesRegistered", language)}
            </Text>
          )}
        </View>
      </View>

      {/* Payment Method Switches */}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>
          {t('adminSwitchPaymentMethods')}
        </Text>
        <Text style={[styles.rowSub, { color: colors.textSecondary }]}>
          {t('adminSwitchPaymentMethodsDesc')}
        </Text>
        <View style={styles.chipsWrap}>
          {PAYMENT_METHOD_OPTIONS.map((pm) => {
            const isDisabled = (switches?.disabledPaymentMethods || []).includes(pm.code);
            return (
              <TouchableOpacity
                key={pm.code}
                disabled={busy}
                style={[
                  styles.chip,
                  {
                    backgroundColor: isDisabled ? colors.dangerSoft : colors.successSoft,
                    borderColor: isDisabled ? colors.danger : colors.success,
                  },
                ]}
                onPress={() => applySwitch('PAYMENT_METHOD', !isDisabled, { method: pm.code })}
              >
                <Ionicons
                  name={isDisabled ? 'close-circle' : 'checkmark-circle'}
                  size={14}
                  color={isDisabled ? colors.danger : colors.success}
                />
                <Text style={[styles.chipText, { color: isDisabled ? colors.danger : colors.success }]}>
                  {pm.label}: {isDisabled ? 'OFF' : 'ON'}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Customer Emergency Banner */}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>
          {t('adminSwitchBannerTitle')}
        </Text>
        <TextInput
          style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
          value={bannerEn}
          onChangeText={setBannerEn}
          placeholder={t('adminSwitchBannerEnPlaceholder')}
          placeholderTextColor={colors.inputPlaceholder}
        />
        <TextInput
          style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
          value={bannerSw}
          onChangeText={setBannerSw}
          placeholder={t('adminSwitchBannerSwPlaceholder')}
          placeholderTextColor={colors.inputPlaceholder}
        />
        <View style={styles.inlineRow}>
          <TextInput
            style={[styles.input, { width: 90, backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
            value={bannerHours}
            onChangeText={setBannerHours}
            keyboardType="numeric"
            placeholder="2"
          />
          <Text style={[styles.rowSub, styles.flex, { color: colors.textSecondary }]}>
            {t('adminSwitchBannerHours')}
          </Text>
          <TouchableOpacity
            disabled={busy}
            style={[styles.btn, { backgroundColor: colors.primary }]}
            onPress={() => {
              const hrs = Math.max(1, parseInt(bannerHours, 10) || 2);
              const endsAt = new Date(serverNow() + hrs * 3600 * 1000).toISOString();
              applySwitch('CUSTOMER_BANNER', true, {
                text_en: bannerEn.trim(),
                text_sw: bannerSw.trim(),
                ends_at: endsAt,
              });
            }}
          >
            <Text style={styles.btnText}>{t('adminSwitchBannerOn')}</Text>
          </TouchableOpacity>
          {switches?.customerBanner.enabled && (
            <TouchableOpacity
              disabled={busy}
              style={[styles.btn, { backgroundColor: colors.danger }]}
              onPress={() => applySwitch('CUSTOMER_BANNER', false, {})}
            >
              <Text style={styles.btnText}>{t('adminSwitchBannerOff')}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <IncidentLogCard incidents={incidents} />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { gap: 14 },
  center: { padding: 32, alignItems: 'center' },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  heading: { fontSize: Typography.body.fontSize, fontWeight: '900' },
  sub: { fontSize: Typography.bodySmall.fontSize, lineHeight: 18 },
  label: { fontSize: Typography.bodySmall.fontSize, fontWeight: '700', marginTop: 4 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: Typography.bodySmall.fontSize },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 10, borderTopWidth: 1 },
  flex: { flex: 1 },
  rowTitle: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
  rowSub: { fontSize: Typography.caption.fontSize, marginTop: 2 },
  inlineRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  btn: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 8 },
  btnText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 99, paddingHorizontal: 10, paddingVertical: 6 },
  chipText: { fontSize: Typography.caption.fontSize, fontWeight: '700' },
});
