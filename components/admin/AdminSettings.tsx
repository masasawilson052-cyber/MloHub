import { Typography } from '../../theme/typography';
import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { FeeRulesForm } from './settings/FeeRulesForm';
import { PlatformSwitchesPanel } from './settings/PlatformSwitchesPanel';
import { OperationalPolicyForm } from './settings/OperationalPolicyForm';
import { AdminFeatureFlagsPanel } from './AdminFeatureFlagsPanel';
import { AppVersionsPanel } from './settings/AppVersionsPanel';
import { translate, pickLocalized } from '../../i18n/translate';

interface AdminSettingsProps {
  language?: 'en' | 'sw';
}

type SettingsTab = 'SWITCHES' | 'FINANCE' | 'POLICY' | 'FLAGS' | 'VERSIONS';

export const AdminSettings: React.FC<AdminSettingsProps> = () => {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const isSw = language === 'sw';
  const [activeTab, setActiveTab] = useState<SettingsTab>('SWITCHES');

  const tabs: { key: SettingsTab; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { key: 'SWITCHES', label: t('adminSwitchesTitle'), icon: 'flash-outline' },
    { key: 'FINANCE', label: translate("admin.adminSettings.feeRules", isSw ? 'sw' : 'en'), icon: 'cash-outline' },
    { key: 'POLICY', label: translate("admin.adminSettings.policySupport", isSw ? 'sw' : 'en'), icon: 'shield-checkmark-outline' },
    { key: 'FLAGS', label: pickLocalized(language, 'Feature Flags', 'Bendera'), icon: 'flag-outline' },
    { key: 'VERSIONS', label: pickLocalized(language, 'App Versions', 'Matoleo ya App'), icon: 'phone-portrait-outline' },
  ];

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.appBackground }]}
      contentContainerStyle={styles.content}
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {t('adminTabSettings')}
        </Text>
      </View>

      <View style={styles.tabRow}>
        {tabs.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              style={[
                styles.tabBtn,
                {
                  backgroundColor: active ? colors.primary : colors.card,
                  borderColor: active ? colors.primary : colors.border,
                },
              ]}
              onPress={() => setActiveTab(tab.key)}
            >
              <Ionicons
                name={tab.icon}
                size={15}
                color={active ? colors.onPrimary : colors.textSecondary}
              />
              <Text style={[styles.tabText, { color: active ? colors.onPrimary : colors.textPrimary }]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {activeTab === 'SWITCHES' && <PlatformSwitchesPanel />}
      {activeTab === 'FINANCE' && <FeeRulesForm language={language} />}
      {activeTab === 'POLICY' && <OperationalPolicyForm />}
      {activeTab === 'FLAGS' && <AdminFeatureFlagsPanel />}
      {activeTab === 'VERSIONS' && <AppVersionsPanel />}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  header: { gap: 4 },
  title: { fontSize: Typography.heading.fontSize, fontWeight: '900' },
  tabRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 99,
    borderWidth: 1,
  },
  tabText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '700' },
});
