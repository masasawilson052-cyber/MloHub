import React, { useState } from 'react';
import { Modal, View, Text, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { translate } from '../../i18n/translate';
import { Spacing, Radii, Typography } from '../../constants/theme';
import { Button } from '../ui/Button';
import {
  MERCHANT_AGREEMENT_SECTIONS,
  PRIVACY_SECTIONS,
  TERMS_SECTIONS,
} from '../../constants/legalDocs';

interface LegalReacceptModalProps {
  visible: boolean;
  mode: 'customer' | 'merchant';
  version?: string | null;
  dismissible?: boolean;
  onAccept: () => Promise<void>;
  onDismiss?: () => void;
}

export const LegalReacceptModal: React.FC<LegalReacceptModalProps> = ({
  visible,
  mode,
  version,
  dismissible = false,
  onAccept,
  onDismiss,
}) => {
  const { colors } = useTheme();
  const { language } = useLanguage();
  const lang: 'en' | 'sw' = language === 'sw' ? 'sw' : 'en';
  const [submitting, setSubmitting] = useState(false);

  if (!visible) return null;

  const isMerchant = mode === 'merchant';
  const sections = isMerchant
    ? MERCHANT_AGREEMENT_SECTIONS
    : [...TERMS_SECTIONS, ...PRIVACY_SECTIONS];

  const handlePress = async () => {
    setSubmitting(true);
    try {
      await onAccept();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={dismissible ? onDismiss : undefined}>
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.text }]}>
                {translate(isMerchant ? 'legal.merchant.title' : 'legal.notice.title', lang)}
                {version ? ` (${version})` : ''}
              </Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                {translate(isMerchant ? 'legal.merchant.subtitle' : 'legal.notice.body', lang)}
              </Text>
            </View>
            {dismissible && onDismiss ? (
              <TouchableOpacity onPress={onDismiss} accessibilityLabel="Close">
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            ) : null}
          </View>

          <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
            {sections.map((s) => (
              <View key={s.headingEn} style={styles.section}>
                <Text style={[styles.secHead, { color: colors.text }]}>
                  {lang === 'sw' ? s.headingSw : s.headingEn}
                </Text>
                <Text style={[styles.secBody, { color: colors.textSecondary }]}>
                  {lang === 'sw' ? s.bodySw : s.bodyEn}
                </Text>
              </View>
            ))}
          </ScrollView>

          <Button
            title={translate(isMerchant ? 'legal.merchant.acceptBtn' : 'legal.notice.acceptBtn', lang)}
            onPress={handlePress}
            loading={submitting}
            disabled={submitting}
            fullWidth
          />
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.md,
  },
  card: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '85%',
    borderRadius: Radii.xl,
    borderWidth: 1,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  title: {
    fontSize: Typography.H3.fontSize,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: Typography.bodySmall.fontSize,
    marginTop: 4,
  },
  scroll: {
    maxHeight: 320,
  },
  section: {
    marginBottom: Spacing.md,
  },
  secHead: {
    fontSize: Typography.body.fontSize,
    fontWeight: '700',
    marginBottom: 2,
  },
  secBody: {
    fontSize: Typography.bodySmall.fontSize,
    lineHeight: 20,
  },
});
