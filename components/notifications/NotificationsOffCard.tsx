import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import { BellOff } from 'lucide-react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { PushNotificationService } from '../../services/pushNotifications.service';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';
import { Button } from '../ui/Button';

export interface NotificationsOffCardProps {
  maskedPhone?: string | null;
  isDeliberateSms?: boolean;
  compact?: boolean;
}

export const NotificationsOffCard: React.FC<NotificationsOffCardProps> = ({
  maskedPhone,
  isDeliberateSms = false,
  compact = false,
}) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const [isDenied, setIsDenied] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const checkStatus = useCallback(async (fromResume: boolean) => {
    if (Platform.OS === 'web') return;
    try {
      const { status } = await Notifications.getPermissionsAsync();
      if (status === 'granted') {
        if (fromResume && isDenied) {
          await PushNotificationService.registerIfGrantedOnStartOrSignIn();
          showToast(t('notifAskTurnedOnToast'), 'success');
        }
        setIsDenied(false);
      } else if (status === 'denied') {
        setIsDenied(true);
      }
    } catch {
      // ignore
    }
  }, [isDenied, showToast, t]);

  useEffect(() => {
    void checkStatus(false);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void checkStatus(true);
      }
    });
    return () => sub.remove();
  }, [checkStatus]);

  if (Platform.OS === 'web' || !isDenied || dismissed) return null;

  if (isDeliberateSms && !compact) {
    return (
      <View style={styles.compactSmsCard}>
        <Text style={styles.compactSmsText}>{t('notifOffCompactSmsNote')}</Text>
        <TouchableOpacity onPress={() => void Linking.openSettings()} accessibilityRole="button">
          <Text style={styles.linkText}>{t('notifOffOpenSettings')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const bodyText = maskedPhone
    ? t('notifOffBody').replace('{phone}', maskedPhone)
    : t('notifOffBodyNoPhone');

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <BellOff size={18} color={colors.warning} />
        <Text style={styles.title}>{t('notifOffTitle')}</Text>
      </View>

      <Text style={styles.body}>{bodyText}</Text>

      {!compact ? (
        <View style={styles.stepsBox}>
          <Text style={styles.stepText}>{t('notifOffStep1')}</Text>
          <Text style={styles.stepText}>{t('notifOffStep2')}</Text>
          <Text style={styles.stepText}>{t('notifOffStep3')}</Text>
        </View>
      ) : null}

      <View style={styles.actionsRow}>
        <View style={styles.primaryWrap}>
          <Button
            title={t('notifOffOpenSettings')}
            onPress={() => void Linking.openSettings()}
            fullWidth
          />
        </View>
        {!compact ? (
          <TouchableOpacity
            style={styles.keepSmsBtn}
            onPress={() => {
              setDismissed(true);
              void PushNotificationService.setOrderUpdatesSmsFallback();
            }}
            accessibilityRole="button"
          >
            <Text style={styles.keepSmsText}>{t('notifOffKeepSms')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.warningSoft,
      borderWidth: 1,
      borderColor: colors.warning,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      gap: Spacing.sm,
    },
    compactSmsCard: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.md,
      padding: Spacing.sm,
      gap: Spacing.sm,
    },
    compactSmsText: {
      ...Typography.caption,
      color: colors.textSecondary,
      flex: 1,
    },
    linkText: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.primary,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
    },
    title: {
      ...Typography.body,
      fontWeight: '800',
      color: colors.textPrimary,
      flex: 1,
    },
    body: {
      ...Typography.bodySmall,
      color: colors.textPrimary,
    },
    stepsBox: {
      backgroundColor: colors.card,
      borderRadius: Radii.md,
      padding: Spacing.sm,
      gap: 2,
    },
    stepText: {
      ...Typography.caption,
      color: colors.textSecondary,
    },
    actionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    primaryWrap: {
      flex: 1,
    },
    keepSmsBtn: {
      paddingHorizontal: Spacing.sm,
      paddingVertical: Spacing.sm,
    },
    keepSmsText: {
      ...Typography.bodySmall,
      fontWeight: '700',
      color: colors.textSecondary,
    },
  });
