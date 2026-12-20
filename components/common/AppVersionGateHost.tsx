import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { translate } from '../../i18n/translate';
import { getAppPlatformVariant } from '../../lib/appVariant';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import {
  dismissSoftUpdateBanner,
  EvaluatedGateState,
  evaluateVersionGate,
  VersionPolicyResult,
} from '../../lib/appVersionGate';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';

export const AppVersionGateHost: React.FC = () => {
  const { colors } = useTheme();
  const { language } = useLanguage();
  const lang = language === 'sw' ? 'sw' : 'en';
  const [gate, setGate] = useState<EvaluatedGateState | null>(null);

  const runCheck = useCallback(async () => {
    if (Platform.OS === 'web' || !isSupabaseConfigured()) return;
    const variant = getAppPlatformVariant() === 'partner' ? 'partner' : 'customer';
    const currentVersion = String(Constants.expoConfig?.version || '1.0.0');
    const result = await evaluateVersionGate({
      variant,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      currentVersion,
      storage: AsyncStorage,
      fetchPolicy: async (v, p, ver) => {
        const { data, error } = await supabase.rpc('get_app_version_policy', {
          p_variant: v,
          p_platform: p,
          p_version: ver,
        });
        if (error || !data) throw new Error(error?.message || 'Version check failed');
        return data as VersionPolicyResult;
      },
    });
    setGate(result);
  }, []);

  useEffect(() => {
    void runCheck();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void runCheck();
    });
    return () => sub.remove();
  }, [runCheck]);

  if (!gate || gate.status === 'OK') return null;

  const policy = gate.policy;
  const msg =
    lang === 'sw'
      ? policy?.message_sw || translate('versionGate.softTitle', 'sw')
      : policy?.message_en || translate('versionGate.softTitle', 'en');
  const storeUrl = policy?.store_url || 'https://play.google.com/store/apps/details?id=com.mlohub.app';

  if (gate.status === 'BLOCK') {
    return (
      <Modal visible animationType="fade" onRequestClose={() => {}}>
        <View style={[styles.blockRoot, { backgroundColor: colors.appBackground }]}>
          <View style={[styles.blockCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Ionicons name="cloud-download-outline" size={48} color={colors.primary} />
            <Text style={[styles.blockTitle, { color: colors.textPrimary }]}>
              {translate('versionGate.blockTitle', lang)}
            </Text>
            <Text style={[styles.blockMsg, { color: colors.textSecondary }]}>{msg}</Text>
            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.blockBtn, { backgroundColor: colors.primary }]}
              onPress={() => void Linking.openURL(storeUrl)}
            >
              <Text style={[styles.blockBtnText, { color: colors.onPrimary }]}>
                {translate('versionGate.updateCta', lang)}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    );
  }

  if (gate.status === 'SOFT' && gate.showBanner) {
    return (
      <View style={[styles.softBanner, { backgroundColor: colors.warningSoft, borderColor: colors.warning }]}>
        <View style={styles.softTextCol}>
          <Text style={[styles.softTitle, { color: colors.textPrimary }]}>
            {translate('versionGate.softTitle', lang)}
          </Text>
          <Text style={[styles.softMsg, { color: colors.textSecondary }]}>{msg}</Text>
        </View>
        <View style={styles.softActions}>
          <TouchableOpacity
            accessibilityRole="button"
            style={[styles.softBtn, { backgroundColor: colors.primary }]}
            onPress={() => void Linking.openURL(storeUrl)}
          >
            <Text style={[styles.softBtnText, { color: colors.onPrimary }]}>
              {translate('versionGate.updateCta', lang)}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => {
              void dismissSoftUpdateBanner(AsyncStorage);
              setGate((prev) => (prev ? { ...prev, showBanner: false } : prev));
            }}
          >
            <Text style={[styles.laterText, { color: colors.textSecondary }]}>
              {translate('versionGate.later', lang)}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return null;
};

const styles = StyleSheet.create({
  blockRoot: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: Spacing.lg },
  blockCard: {
    width: '100%',
    maxWidth: 400,
    borderWidth: 1,
    borderRadius: Radii.lg,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.md,
  },
  blockTitle: { fontSize: Typography.heading.fontSize, fontWeight: '800', textAlign: 'center' },
  blockMsg: { fontSize: Typography.body.fontSize, textAlign: 'center', lineHeight: 22 },
  blockBtn: {
    marginTop: Spacing.sm,
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.md,
    borderRadius: Radii.md,
  },
  blockBtnText: { fontSize: Typography.body.fontSize, fontWeight: '800' },
  softBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
  },
  softTextCol: { flex: 1 },
  softTitle: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
  softMsg: { fontSize: Typography.caption.fontSize },
  softActions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  softBtn: { paddingHorizontal: Spacing.md, paddingVertical: 6, borderRadius: Radii.sm },
  softBtnText: { fontSize: Typography.caption.fontSize, fontWeight: '800' },
  laterText: { fontSize: Typography.caption.fontSize, fontWeight: '700' },
});
