import { Typography } from '../../../theme/typography';
import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  Switch,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../../context/ToastContext';
import { PlatformSettingsRepository } from '../../../repositories/platformSettings.repository';
import { PlatformSwitchesRepository } from '../../../repositories/platformSwitches.repository';
import { translate } from '../../../i18n/translate';

export const OperationalPolicyForm: React.FC = () => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const { showToast } = useToast();
  const isSw = language === 'sw';

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [freshDays, setFreshDays] = useState('7');
  const [recentDays, setRecentDays] = useState('14');
  const [staleDays, setStaleDays] = useState('30');
  const [supportPhone, setSupportPhone] = useState('');
  const [supportWhatsapp, setSupportWhatsapp] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportHours, setSupportHours] = useState('');
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [restAppsEnabled, setRestAppsEnabled] = useState(true);
  const [custRegEnabled, setCustRegEnabled] = useState(true);
  const [reason, setReason] = useState('');

  useEffect(() => {
    let mounted = true;
    Promise.all([
      PlatformSettingsRepository.getOperationalSettings(),
      PlatformSwitchesRepository.getPublicSwitches(true),
    ])
      .then(([op, sw]) => {
        if (!mounted) return;
        setFreshDays(String(op.freshDays));
        setRecentDays(String(op.recentDays));
        setStaleDays(String(op.staleDays));
        setSupportPhone(sw.supportContact.phone || op.supportPhone);
        setSupportWhatsapp(sw.supportContact.whatsapp || '');
        setSupportEmail(op.supportEmail);
        setSupportHours(op.supportHours);
        setMaintenanceMode(op.maintenanceMode);
        setRestAppsEnabled(op.restaurantApplicationsEnabled);
        setCustRegEnabled(op.customerRegistrationEnabled);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const handleSave = async () => {
    const f = parseInt(freshDays, 10);
    const r = parseInt(recentDays, 10);
    const s = parseInt(staleDays, 10);
    if (!(f > 0 && r > f && s > r)) {
      showToast({
        message: translate("admin.operationalPolicyForm.thresholdsMustSatisfy0", isSw ? 'sw' : 'en'),
        type: 'error',
      });
      return;
    }
    if (reason.trim().length < 4) {
      showToast({ message: t('adminReasonRequired'), type: 'error' });
      return;
    }
    setSaving(true);
    try {
      const res = await PlatformSettingsRepository.updateOperationalSettings({
        freshDays: f,
        recentDays: r,
        staleDays: s,
        supportPhone: supportPhone.trim(),
        supportEmail: supportEmail.trim(),
        supportHours: supportHours.trim(),
        maintenanceMode,
        restaurantApplicationsEnabled: restAppsEnabled,
        customerRegistrationEnabled: custRegEnabled,
        reason: reason.trim(),
      });
      if (!res.success) {
        showToast({ message: res.error || t('adminActionFailed'), type: 'error' });
        return;
      }
      const contactRes = await PlatformSwitchesRepository.updateSupportContact(
        supportPhone.trim(),
        supportWhatsapp.trim(),
        reason.trim()
      );
      if (!contactRes.success) {
        showToast({ message: contactRes.error || t('adminActionFailed'), type: 'error' });
        return;
      }
      showToast({ message: t('adminActionSuccess'), type: 'success' });
      setReason('');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.title, { color: colors.textPrimary }]}>
        {translate("admin.operationalPolicyForm.catalogFreshnessSupportPolicy", isSw ? 'sw' : 'en')}
      </Text>

      <View style={styles.row3}>
        <View style={styles.col}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>
            {translate("admin.operationalPolicyForm.freshDays", isSw ? 'sw' : 'en')}
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
            value={freshDays}
            onChangeText={setFreshDays}
            keyboardType="numeric"
          />
        </View>
        <View style={styles.col}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>
            {translate("admin.operationalPolicyForm.recentDays", isSw ? 'sw' : 'en')}
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
            value={recentDays}
            onChangeText={setRecentDays}
            keyboardType="numeric"
          />
        </View>
        <View style={styles.col}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>
            {translate("admin.operationalPolicyForm.staleDays", isSw ? 'sw' : 'en')}
          </Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
            value={staleDays}
            onChangeText={setStaleDays}
            keyboardType="numeric"
          />
        </View>
      </View>

      <Text style={[styles.label, { color: colors.textSecondary }]}>
        {translate("admin.operationalPolicyForm.supportPhone", isSw ? 'sw' : 'en')}
      </Text>
      <TextInput
        style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
        value={supportPhone}
        onChangeText={setSupportPhone}
        placeholder={translate("admin.operationalPolicyForm.leaveBlankToUse", isSw ? 'sw' : 'en')}
        placeholderTextColor={colors.inputPlaceholder}
      />

      <Text style={[styles.label, { color: colors.textSecondary }]}>
        {translate("admin.operationalPolicyForm.supportWhatsapp", isSw ? 'sw' : 'en')}
      </Text>
      <TextInput
        style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
        value={supportWhatsapp}
        onChangeText={setSupportWhatsapp}
        placeholder="+255 7XX XXX XXX"
        placeholderTextColor={colors.inputPlaceholder}
      />

      <Text style={[styles.label, { color: colors.textSecondary }]}>
        {translate("admin.operationalPolicyForm.supportEmail", isSw ? 'sw' : 'en')}
      </Text>
      <TextInput
        style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
        value={supportEmail}
        onChangeText={setSupportEmail}
      />

      <Text style={[styles.label, { color: colors.textSecondary }]}>
        {translate("admin.operationalPolicyForm.supportHours", isSw ? 'sw' : 'en')}
      </Text>
      <TextInput
        style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
        value={supportHours}
        onChangeText={setSupportHours}
      />

      <View style={styles.toggleRow}>
        <Text style={[styles.toggleLabel, { color: colors.textPrimary }]}>
          {translate("admin.operationalPolicyForm.customerRegistrationOpen", isSw ? 'sw' : 'en')}
        </Text>
        <Switch value={custRegEnabled} onValueChange={setCustRegEnabled} />
      </View>

      <Text style={[styles.label, { color: colors.textSecondary }]}>
        {t('adminSwitchReasonLabel')}
      </Text>
      <TextInput
        style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.textPrimary }]}
        value={reason}
        onChangeText={setReason}
        placeholder={t('adminSwitchReasonPlaceholder')}
        placeholderTextColor={colors.inputPlaceholder}
      />

      <TouchableOpacity
        disabled={saving}
        style={[styles.saveBtn, { backgroundColor: colors.primary }]}
        onPress={handleSave}
      >
        <Text style={[styles.saveText, { color: colors.onPrimary }]}>{saving ? '...' : t('adminSave')}</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  center: { padding: 32, alignItems: 'center' },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  title: { fontSize: Typography.body.fontSize, fontWeight: '800' },
  row3: { flexDirection: 'row', gap: 8 },
  col: { flex: 1, gap: 4 },
  label: { fontSize: Typography.caption.fontSize, fontWeight: '700' },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: Typography.bodySmall.fontSize },
  toggleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  toggleLabel: { fontSize: Typography.bodySmall.fontSize, fontWeight: '700' },
  saveBtn: { paddingVertical: 11, borderRadius: 8, alignItems: 'center', marginTop: 4 },
  saveText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
});
