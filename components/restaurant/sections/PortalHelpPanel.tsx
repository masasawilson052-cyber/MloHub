import React from 'react';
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

export interface PortalHelpPanelProps {
  language: 'en' | 'sw';
  onOpenHelpCenter: () => void;
}

export const PortalHelpPanel: React.FC<PortalHelpPanelProps> = ({ language, onOpenHelpCenter }) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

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
          <Button
            title={translate('portal.help.callSupport', language)}
            onPress={() => void Linking.openURL('tel:+255700000000')}
            variant="outline"
            size="md"
          />
        </View>
      </View>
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
