import React, { useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Device from 'expo-device';
import { useLanguage } from '../../../context/LanguageContext';
import { useTheme } from '../../../context/ThemeContext';
import { useToast } from '../../../context/ToastContext';
import { authStorage } from '../../../lib/authStorage';
import { supabase } from '../../../lib/supabase';
import { playChime } from '../../../services/orderAlertAudio';
import {
  BATTERY_GUIDE_SEEN_KEY,
  detectDeviceMaker,
  getDeviceMakerLabel,
  getDeviceMakerSteps,
  LAST_ALERT_TEST_KEY,
} from '../../../lib/batteryGuideLogic';
import { Spacing } from '../../../theme/spacing';
import { Typography } from '../../../theme/typography';

export interface BatteryGuideModalProps {
  visible: boolean;
  restaurantId?: string;
  onClose: () => void;
  onAlertTested?: (_iso: string) => void;
}

export const BatteryGuideModal: React.FC<BatteryGuideModalProps> = ({
  visible,
  restaurantId,
  onClose,
  onAlertTested,
}) => {
  const { colors } = useTheme();
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const [testing, setTesting] = useState(false);

  const maker = detectDeviceMaker(Device.brand, Device.manufacturer);
  const makerLabel = getDeviceMakerLabel(maker);
  const lang: 'en' | 'sw' = language === 'sw' ? 'sw' : 'en';
  const steps = getDeviceMakerSteps(maker, lang);

  const handleOpenSettings = async () => {
    try {
      await Linking.openSettings();
    } catch {
      showToast({ type: 'error', message: t('portal.batteryGuide.settingsError') });
    }
  };

  const handleTestAlert = async () => {
    setTesting(true);
    try {
      await playChime('new-order');
      const { error } = await supabase.rpc('send_test_kitchen_alert_secure', {
        p_restaurant_id: restaurantId ?? null,
      });
      if (error) throw new Error(error.message);
      const nowIso = new Date().toISOString();
      await authStorage.setItem(LAST_ALERT_TEST_KEY, nowIso);
      await authStorage.setItem(BATTERY_GUIDE_SEEN_KEY, '1');
      onAlertTested?.(nowIso);
      showToast({ type: 'success', message: t('portal.batteryGuide.testSent') });
    } catch (err: any) {
      showToast({ type: 'error', message: err?.message || t('portal.batteryGuide.testFailed') });
    } finally {
      setTesting(false);
    }
  };

  const handleDone = async () => {
    await authStorage.setItem(BATTERY_GUIDE_SEEN_KEY, '1').catch(() => {});
    onClose();
  };

  if (!visible) return null;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={() => void handleDone()}>
      <View style={styles.overlay}>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.header}>
            <View style={[styles.iconBadge, { backgroundColor: colors.primarySoft }]}>
              <Ionicons name="notifications-outline" size={24} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.textPrimary }]}>
                {t('portal.batteryGuide.title')}
              </Text>
              <Text style={[styles.sub, { color: colors.textSecondary }]}>
                {t('portal.batteryGuide.deviceDetected', { maker: makerLabel })}
              </Text>
            </View>
          </View>

          <ScrollView style={styles.stepsList} contentContainerStyle={{ gap: 10 }}>
            {steps.map((step, idx) => (
              <View
                key={idx}
                style={[styles.stepBox, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <Text style={[styles.stepText, { color: colors.textPrimary }]}>{step}</Text>
              </View>
            ))}
          </ScrollView>

          <View style={styles.actions}>
            {Platform.OS !== 'web' && (
              <TouchableOpacity
                accessibilityRole="button"
                style={[styles.btn, { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 }]}
                onPress={() => void handleOpenSettings()}
              >
                <Ionicons name="settings-outline" size={18} color={colors.primary} />
                <Text style={[styles.btnText, { color: colors.textPrimary }]}>
                  {t('portal.batteryGuide.openSettings')}
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              accessibilityRole="button"
              disabled={testing}
              style={[styles.btn, { backgroundColor: colors.primary }]}
              onPress={() => void handleTestAlert()}
            >
              {testing ? (
                <ActivityIndicator size="small" color={colors.onPrimary} />
              ) : (
                <Ionicons name="volume-high-outline" size={18} color={colors.onPrimary} />
              )}
              <Text style={[styles.btnText, { color: colors.onPrimary }]}>
                {t('portal.batteryGuide.testAlert')}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityRole="button"
              style={styles.doneBtn}
              onPress={() => void handleDone()}
            >
              <Text style={[styles.doneText, { color: colors.textSecondary }]}>
                {t('portal.batteryGuide.done')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: Spacing.md },
  card: { borderRadius: 18, borderWidth: 1, padding: Spacing.lg, maxHeight: '85%', gap: 14 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBadge: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  title: { ...Typography.heading3, fontWeight: '700' },
  sub: { ...Typography.caption },
  stepsList: { maxHeight: 260 },
  stepBox: { padding: 12, borderRadius: 10, borderWidth: 1 },
  stepText: { ...Typography.bodySmall, lineHeight: 20 },
  actions: { gap: 10 },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48, borderRadius: 12, paddingHorizontal: 14 },
  btnText: { ...Typography.bodySmall, fontWeight: '700' },
  doneBtn: { alignItems: 'center', paddingVertical: 8 },
  doneText: { ...Typography.bodySmall, fontWeight: '600' },
});
