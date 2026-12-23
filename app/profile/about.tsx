import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { createRouteErrorBoundary } from '../../components/errors/AppErrorBoundary';

export const ErrorBoundary = createRouteErrorBoundary('profile');
import { TellUsFeedbackModal } from '../../components/common/TellUsFeedbackModal';
import { ProfileGroup } from '../../components/profile/ProfileGroup';
import { Icon } from '../../components/ui/Icon';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';

export default function ProfileAboutScreen() {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const router = useRouter();
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  const version = Constants.expoConfig?.version || '2.0.0';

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
          {t('profileAboutTitle')}
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.version, { color: colors.textSecondary }]}>
          {t('profileAboutVersion', { version })}
        </Text>

        <ProfileGroup
          rows={[
            {
              key: 'terms',
              icon: 'orders',
              title: t('profileAboutTerms'),
              onPress: () => router.push('/legal/terms'),
            },
            {
              key: 'privacy',
              icon: 'shield',
              title: t('profileAboutPrivacy'),
              onPress: () => router.push('/legal/privacy'),
            },
            {
              key: 'feedback',
              icon: 'sparkles',
              title: t('profileAboutFeedbackBtn'),
              onPress: () => setFeedbackOpen(true),
            },
          ]}
        />
      </ScrollView>

      <TellUsFeedbackModal visible={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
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
  version: { ...Typography.body },
});
