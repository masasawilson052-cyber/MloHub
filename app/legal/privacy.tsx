import { Typography } from '../../theme/typography';
import React from 'react';
import { ScrollView, View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { PRIVACY_DRAFT_NOTICE, PRIVACY_SECTIONS, PRIVACY_POLICY_VERSION } from '../../constants/legalDocs';
import { translate } from '../../i18n/translate';
import { Spacing } from '../../theme/spacing';

export default function PrivacyPolicyScreen() {
  const { colors } = useTheme();
  const { language } = useLanguage();
  const router = useRouter();
  const isSw = language === 'sw';

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.appBackground }]} edges={['top']}>
      <View style={[styles.header, { borderBottomColor: colors.border, backgroundColor: colors.card }]}>
        <TouchableOpacity accessibilityLabel="Back" onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {translate("customer.privacy.privacyPolicy", isSw ? 'sw' : 'en')}
        </Text>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.draftBanner, { backgroundColor: colors.warningSoft, borderColor: colors.warning }]}>
          <Text style={[styles.draftText, { color: colors.warning }]}>
            {isSw ? PRIVACY_DRAFT_NOTICE.sw : PRIVACY_DRAFT_NOTICE.en}
          </Text>
          <Text style={[styles.verText, { color: colors.textSecondary }]}>{translate("common.ui.version")}{' '}{PRIVACY_POLICY_VERSION}
          </Text>
        </View>
        {PRIVACY_SECTIONS.map((s) => (
          <View key={s.headingEn} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.h2, { color: colors.textPrimary }]}>
              {isSw ? s.headingSw : s.headingEn}
            </Text>
            <Text style={[styles.body, { color: colors.textSecondary }]}>
              {isSw ? s.bodySw : s.bodyEn}
            </Text>
          </View>
        ))}

        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => router.push('/account/delete' as any)}
          style={[styles.card, { backgroundColor: colors.card, borderColor: colors.danger, marginTop: Spacing.xs }]}
        >
          <Text style={[styles.h2, { color: colors.danger }]}>
            {translate('accountDelete.title', isSw ? 'sw' : 'en')}
          </Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            {translate('accountDelete.privacyLinkSub', isSw ? 'sw' : 'en')}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderBottomWidth: 1 },
  backBtn: { padding: 4 },
  title: { fontSize: Typography.heading.fontSize, fontWeight: '800' },
  content: { padding: 16, gap: 12, paddingBottom: 40, maxWidth: 720, width: '100%', alignSelf: 'center' },
  draftBanner: { borderWidth: 1, borderRadius: 10, padding: 12, gap: 4 },
  draftText: { fontSize: Typography.bodySmall.fontSize, fontWeight: '800' },
  verText: { fontSize: Typography.caption.fontSize },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 6 },
  h2: { fontSize: Typography.body.fontSize, fontWeight: '800' },
  body: { fontSize: Typography.bodySmall.fontSize, lineHeight: 20 },
});
