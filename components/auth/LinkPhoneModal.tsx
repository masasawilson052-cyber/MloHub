import { useThemedStyles } from '../../hooks/useThemedStyles';
import React from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing, Radii, Shadows, Typography } from '../../constants/theme';
import { PhoneAuthFlow } from './PhoneAuthFlow';

export interface LinkPhoneModalProps {
  visible: boolean;
  onSuccess: () => void;
  onDismiss?: () => void;
  allowSkip?: boolean;
  noticeText?: string;
}

export const LinkPhoneModal: React.FC<LinkPhoneModalProps> = ({
  visible,
  onSuccess,
  onDismiss,
  allowSkip = true,
  noticeText,
}) => {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={allowSkip ? onDismiss : undefined}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.topRow}>
            <View style={{ flex: 1 }} />
            {allowSkip && onDismiss && (
              <TouchableOpacity
                onPress={onDismiss}
                style={styles.closeBtn}
                accessibilityRole="button"
                accessibilityLabel={t('phoneLinkSkipForNow')}
              >
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            )}
          </View>

          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {noticeText && (
              <View style={styles.noticeBox}>
                <Ionicons name="shield-checkmark-outline" size={18} color={colors.primary} />
                <Text style={styles.noticeText}>{noticeText}</Text>
              </View>
            )}

            <PhoneAuthFlow
              mode="link"
              onSuccess={onSuccess}
              showEmailFallback={false}
              step1Title={t('phoneLinkTitle')}
              step1Subtitle={t('phoneLinkSubtitle')}
            />

            {allowSkip && onDismiss && (
              <TouchableOpacity
                onPress={onDismiss}
                style={styles.skipBtn}
                accessibilityRole="button"
              >
                <Text style={styles.skipText}>{t('phoneLinkSkipForNow')}</Text>
              </TouchableOpacity>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(15, 23, 42, 0.55)',
      justifyContent: 'center',
      alignItems: 'center',
      padding: Spacing.md,
    },
    sheet: {
      width: '100%',
      maxWidth: 440,
      maxHeight: '90%',
      backgroundColor: colors.surface,
      borderRadius: Radii.xl,
      padding: Spacing.lg,
      ...Shadows.lg,
    },
    topRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: Spacing.xs,
    },
    closeBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
    },
    noticeBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Spacing.xs,
      backgroundColor: colors.primarySoft,
      padding: Spacing.sm,
      borderRadius: Radii.md,
      marginBottom: Spacing.md,
    },
    noticeText: {
      ...Typography.caption,
      color: colors.text,
      flex: 1,
      lineHeight: 18,
    },
    skipBtn: {
      marginTop: Spacing.md,
      paddingVertical: Spacing.sm,
      alignItems: 'center',
    },
    skipText: {
      ...Typography.body,
      fontWeight: '600',
      color: colors.textMuted,
    },
  });
