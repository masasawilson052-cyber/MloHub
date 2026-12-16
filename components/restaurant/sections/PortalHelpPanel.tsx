import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../hooks/useThemedStyles';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { translate } from '../../../i18n/translate';
import { Button } from '../../ui/Button';
import { PlatformSwitchesRepository } from '../../../repositories/platformSwitches.repository';
import { SupportContactInfo } from '../../../types/platformSwitches';
import { SupportSelfHelpSection } from '../../support/SupportSelfHelpSection';

export interface PortalHelpPanelProps {
  language: 'en' | 'sw';
  onOpenHelpCenter: () => void;
  restaurantId?: string | null;
}

export const PortalHelpPanel: React.FC<PortalHelpPanelProps> = ({ language, onOpenHelpCenter, restaurantId = null }) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [contact, setContact] = useState<SupportContactInfo>({
    phone: '',
    whatsapp: '',
    email: '',
    hours: '',
  });

  useEffect(() => {
    let mounted = true;
    PlatformSwitchesRepository.getPublicSwitches()
      .then((sw) => {
        if (mounted && sw?.supportContact) setContact(sw.supportContact);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const phone = (contact.phone || '').trim();
  const whatsapp = (contact.whatsapp || '').trim();
  const email = (contact.email || '').trim();

  return (
    <View style={styles.container}>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={[styles.iconWrap, { backgroundColor: colors.primarySoft }]}>
          <Ionicons name="headset-outline" size={28} color={colors.primary} />
        </View>
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {translate('portal.help.title', language)}
        </Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          {translate('portal.help.subtitle', language)}
        </Text>
        <View style={styles.actions}>
          <Button
            title={translate('portal.help.openCustomerHelp', language)}
            onPress={onOpenHelpCenter}
            variant="primary"
            size="md"
          />
          {phone ? (
            <Button
              title={translate('portal.help.callSupport', language)}
              onPress={() => void Linking.openURL(`tel:${phone}`)}
              variant="outline"
              size="md"
            />
          ) : null}
          {whatsapp ? (
            <Button
              title={translate('support.whatsappSupport', language)}
              onPress={() => void Linking.openURL(`https://wa.me/${whatsapp.replace(/[^0-9]/g, '')}`)}
              variant="outline"
              size="md"
            />
          ) : null}
          {email ? (
            <Button
              title={translate('support.emailSupport', language)}
              onPress={() => void Linking.openURL(`mailto:${email}`)}
              variant="outline"
              size="md"
            />
          ) : null}
        </View>
        {!phone && !whatsapp && !email ? (
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            {translate('support.inAppOnlyNote', language)}
          </Text>
        ) : null}
      </View>
      <SupportSelfHelpSection source="RESTAURANT_HELP" restaurantId={restaurantId} />
    </View>
  );
};

const createStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    container: { flex: 1, padding: Spacing.md, maxWidth: 640, width: '100%', alignSelf: 'center' },
    card: {
      padding: Spacing.lg,
      borderRadius: Radii.lg,
      borderWidth: 1,
      alignItems: 'center',
      gap: Spacing.sm,
    },
    iconWrap: {
      width: 56,
      height: 56,
      borderRadius: Radii.full,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 4,
    },
    title: { fontSize: Typography.H2.fontSize, fontWeight: '800', textAlign: 'center' },
    subtitle: { fontSize: Typography.bodySmall.fontSize, textAlign: 'center', lineHeight: 20 },
    actions: { width: '100%', gap: Spacing.sm, marginTop: Spacing.sm },
  });
