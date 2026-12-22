import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Bell, Bike, Clock } from 'lucide-react-native';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { formatTzs } from '../../utils/format';
import { PushNotificationService } from '../../services/pushNotifications.service';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import {
  SoftAskPayload,
  closeSoftAskSheet,
  subscribeSoftAsk,
} from './softAskStore';

export const SoftAskSheet: React.FC = () => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const [payload, setPayload] = useState<SoftAskPayload | null>(null);
  const [requesting, setRequesting] = useState(false);

  useEffect(() => {
    return subscribeSoftAsk((next) => setPayload(next));
  }, []);

  if (Platform.OS === 'web' || !payload) return null;

  const handleTurnOn = async () => {
    if (requesting) return;
    setRequesting(true);
    try {
      const token = await PushNotificationService.registerForPushNotificationsAsync();
      closeSoftAskSheet();
      if (token) {
        showToast(t('notifAskTurnedOnToast'), 'success');
      } else {
        await PushNotificationService.setOrderUpdatesSmsFallback();
        showToast(t('notifAskDeniedToast'), 'info');
      }
    } finally {
      setRequesting(false);
    }
  };

  const handleSmsFallback = async () => {
    closeSoftAskSheet();
    await PushNotificationService.setOrderUpdatesSmsFallback();
    showToast(t('notifAskDeniedToast'), 'info');
  };

  return (
    <BottomSheet
      visible={Boolean(payload)}
      onClose={() => void handleSmsFallback()}
      snapPoints={[0.88]}
    >
      <View style={styles.wrap}>
        {(payload.amountTzs || payload.etaWindowText || payload.restaurantName) ? (
          <View style={styles.contextBanner}>
            {payload.amountTzs ? (
              <Text style={styles.paidText}>
                {t('notifAskPaidLine').replace('{amount}', formatTzs(payload.amountTzs))}
              </Text>
            ) : null}
            {payload.etaWindowText ? (
              <Text style={styles.windowText}>{payload.etaWindowText}</Text>
            ) : null}
            {payload.restaurantName ? (
              <Text style={styles.acceptingText}>
                {t('notifAskAcceptingLine').replace('{restaurant}', payload.restaurantName)}
              </Text>
            ) : null}
          </View>
        ) : null}

        <Text style={styles.title}>{t('notifAskTitle')}</Text>

        <View style={styles.rows}>
          <View style={styles.row}>
            <View style={styles.iconBox}>
              <Bike size={20} color={colors.primary} />
            </View>
            <View style={styles.rowBody}>
              <Text style={styles.rowTitle}>{t('notifAskRow1Title')}</Text>
              <Text style={styles.rowSub}>{t('notifAskRow1Sub')}</Text>
            </View>
          </View>

          <View style={styles.row}>
            <View style={styles.iconBox}>
              <Clock size={20} color={colors.primary} />
            </View>
            <View style={styles.rowBody}>
              <Text style={styles.rowTitle}>{t('notifAskRow2Title')}</Text>
              <Text style={styles.rowSub}>{t('notifAskRow2Sub')}</Text>
            </View>
          </View>

          <View style={styles.row}>
            <View style={styles.iconBox}>
              <Bell size={20} color={colors.primary} />
            </View>
            <View style={styles.rowBody}>
              <Text style={styles.rowTitle}>{t('notifAskRow3Title')}</Text>
              <Text style={styles.rowSub}>{t('notifAskRow3Sub')}</Text>
            </View>
          </View>
        </View>

        <View style={styles.actions}>
          <Button
            title={t('notifAskPrimaryBtn')}
            onPress={() => void handleTurnOn()}
            loading={requesting}
            fullWidth
          />
          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={() => void handleSmsFallback()}
            accessibilityRole="button"
          >
            <Text style={styles.secondaryText}>{t('notifAskSecondaryBtn')}</Text>
          </TouchableOpacity>
          <Text style={styles.footnote}>{t('notifAskFootnote')}</Text>
        </View>
      </View>
    </BottomSheet>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrap: {
      gap: Spacing.lg,
    },
    contextBanner: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      gap: 2,
    },
    paidText: {
      ...Typography.caption,
      fontWeight: '800',
      color: colors.success,
    },
    windowText: {
      ...Typography.heading,
      fontWeight: '800',
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    acceptingText: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    title: {
      ...Typography.heading,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    rows: {
      gap: Spacing.md,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Spacing.md,
    },
    iconBox: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowBody: {
      flex: 1,
      gap: 2,
    },
    rowTitle: {
      ...Typography.body,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    rowSub: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
    },
    actions: {
      gap: Spacing.sm,
    },
    secondaryBtn: {
      paddingVertical: Spacing.sm,
      alignItems: 'center',
    },
    secondaryText: {
      ...Typography.body,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    footnote: {
      ...Typography.caption,
      color: colors.textMuted,
      textAlign: 'center',
    },
  });
