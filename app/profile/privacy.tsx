import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { createRouteErrorBoundary } from '../../components/errors/AppErrorBoundary';

export const ErrorBoundary = createRouteErrorBoundary('profile');
import { ProfileGroup } from '../../components/profile/ProfileGroup';
import { Icon } from '../../components/ui/Icon';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { supabase } from '../../lib/supabase';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';

export default function ProfilePrivacyScreen() {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const router = useRouter();
  const [exporting, setExporting] = useState(false);

  const handleExport = async () => {
    setExporting(true);
    try {
      const { error } = await supabase.rpc('export_my_data_secure');
      if (error) throw new Error(error.message);
      showToast({ message: t('profilePrivacyExported'), type: 'success' });
    } catch (err: any) {
      showToast({ message: err?.message || t('discoveryLoadError'), type: 'error' });
    } finally {
      setExporting(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.appBackground }]} edges={['top']}>
      <View style={[styles.header, { borderBottomColor: colors.divider }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel={t('profileBackLabel')}
        >
          <Icon name="back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
          {t('profilePrivacyTitle')}
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.intro, { color: colors.textSecondary }]}>
          {t('profilePrivacyIntro')}
        </Text>

        <ProfileGroup
          rows={[
            {
              key: 'policy',
              icon: 'shield',
              title: t('profilePrivacyPolicyLink'),
              onPress: () => router.push('/legal/privacy'),
            },
            {
              key: 'terms',
              icon: 'orders',
              title: t('profilePrivacyTermsLink'),
              onPress: () => router.push('/legal/terms'),
            },
            {
              key: 'export',
              icon: 'share',
              title: t('profilePrivacyExportBtn'),
              subtitle: exporting ? '...' : undefined,
              onPress: () => void handleExport(),
            },
          ]}
        />

        <TouchableOpacity
          onPress={() => router.push('/account/delete' as any)}
          style={[
            styles.deleteBtn,
            { borderColor: colors.error, backgroundColor: colors.dangerSoft },
          ]}
          accessibilityRole="button"
        >
          <Icon name="trash" size={18} color={colors.error} />
          <Text style={[styles.deleteText, { color: colors.error }]}>
            {t('profilePrivacyDeleteBtn')}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
  },
  headerTitle: { ...Typography.heading },
  content: {
    padding: Spacing.md,
    gap: Spacing.lg,
    maxWidth: 680,
    width: '100%',
    alignSelf: 'center',
  },
  intro: { ...Typography.body },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    borderRadius: Radii.md,
    borderWidth: 1,
    paddingVertical: Spacing.md,
  },
  deleteText: { ...Typography.label },
});
