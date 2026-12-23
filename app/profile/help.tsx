import React, { useEffect, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { createRouteErrorBoundary } from '../../components/errors/AppErrorBoundary';

export const ErrorBoundary = createRouteErrorBoundary('profile');
import { SupportTicketForm } from '../../components/common/SupportTicketForm';
import { ProfileGroup, ProfileGroupRowItem } from '../../components/profile/ProfileGroup';
import { Icon } from '../../components/ui/Icon';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { PlatformSwitchesRepository } from '../../repositories/platformSwitches.repository';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { PublicPlatformSwitches } from '../../types/platformSwitches';

export default function ProfileHelpScreen() {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const router = useRouter();
  const [switches, setSwitches] = useState<PublicPlatformSwitches | null>(null);

  useEffect(() => {
    PlatformSwitchesRepository.getPublicSwitches()
      .then(setSwitches)
      .catch(() => {});
  }, []);

  const rows: ProfileGroupRowItem[] = [];
  const contact = switches?.supportContact;
  if (contact?.whatsapp) {
    const cleanWa = contact.whatsapp.replace(/\D/g, '');
    rows.push({
      key: 'wa',
      icon: 'phone',
      title: t('profileHelpWhatsApp'),
      subtitle: contact.whatsapp,
      onPress: () => void Linking.openURL(`https://wa.me/${cleanWa}`),
    });
  }
  if (contact?.phone) {
    rows.push({
      key: 'call',
      icon: 'phone',
      title: t('profileHelpCall'),
      subtitle: contact.phone,
      onPress: () => void Linking.openURL(`tel:${contact.phone}`),
    });
  }
  if (contact?.email) {
    rows.push({
      key: 'email',
      icon: 'mail',
      title: t('profileHelpEmail'),
      subtitle: contact.email,
      onPress: () => void Linking.openURL(`mailto:${contact.email}`),
    });
  }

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
          {t('profileHelpTitle')}
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.intro, { color: colors.textSecondary }]}>
          {t('profileHelpIntro')}
        </Text>

        <ProfileGroup rows={rows} />
        <SupportTicketForm onSubmitted={() => {}} />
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
});
