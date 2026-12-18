import { log } from '../../lib/log';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { Typography } from '../../theme/typography';
import React, { useState, useEffect } from 'react';
import {
  ScrollView,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Switch,
  useWindowDimensions,
  Platform,
  Linking,
} from 'react-native';
import * as Notifications from 'expo-notifications';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { useNotifications } from '../../context/NotificationContext';
import { useLanguage } from '../../context/LanguageContext';
import { Spacing, Radii, Shadows } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { WebPushAlertButton } from '../../components/common/WebPushAlertButton';
import { QuietHoursCard } from '../../components/notifications/QuietHoursCard';
import { translate } from '../../i18n/translate';
import { ROUTE_CATEGORY_SETTINGS } from '../../utils/notificationSettingsMapping';

export default function NotificationSettingsScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const { language } = useLanguage();
  const { preferences, updatePreference } = useNotifications();
  const { width } = useWindowDimensions();
  const isLargeScreen = width > 768;

  const [savedToast, setSavedToast] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    void Notifications.getPermissionsAsync().then(({ status }) => {
      setPermissionDenied(status === 'denied');
    }).catch(() => {});
  }, []);

  const handleToggle = async (key: any, val: boolean | string) => {
    try {
      await updatePreference(key, val);
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2500);
    } catch (err) {
      log.warn('[NotificationSettings] handleToggle error:', err);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      {/* Header */}
      <View style={styles.topHeader}>
        <TouchableOpacity accessibilityLabel="Back" style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <Ionicons name="arrow-back" size={20} color={colors.text} />
        </TouchableOpacity>
        <View style={styles.titleWrap}>
          <Text style={styles.headerTitle}>
            {translate("notifications.settings.notificationPreferences", language)}
          </Text>
          <Text style={styles.headerSub}>
            {translate("notifications.settings.chooseHowYouReceive", language)}
          </Text>
        </View>
      </View>

      {/* Toast */}
      {savedToast && (
        <View style={styles.toastBanner}>
          <Text style={styles.toastText}>
            {translate("notifications.settings.preferencesSaved", language)}
          </Text>
        </View>
      )}

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          isLargeScreen && styles.largeScreenContainer,
        ]}
        showsVerticalScrollIndicator={false}
      >
        {permissionDenied && (
          <View style={[styles.toastBanner, { marginBottom: 12 }]}>
            <Text style={styles.toastText}>
              {translate('notifications.settings.permissionDeniedTitle', language)}
            </Text>
            <Text style={[styles.headerSub, { marginTop: 4, marginBottom: 8 }]}>
              {translate('notifications.settings.permissionDeniedBody', language)}
            </Text>
            <TouchableOpacity onPress={() => void Linking.openSettings()}>
              <Text style={[styles.toastText, { textDecorationLine: 'underline' }]}>
                {translate('notifications.settings.openSettings', language)}
              </Text>
            </TouchableOpacity>
          </View>
        )}
        {/* SECTION 1: DELIVERY CHANNELS */}
        <Text style={styles.sectionHeader}>
          {translate("notifications.settings.notificationChannels", language)}
        </Text>
        <View style={{ marginBottom: 12, marginHorizontal: -16 }}>
          <WebPushAlertButton variant="customer" />
        </View>
        <View style={styles.groupCard}>
          <View style={styles.settingRow}>
            <View style={styles.settingTextWrap}>
              <Text style={styles.settingLabel}>
                {translate("notifications.settings.smsMessages", language)}
              </Text>
              <Text style={styles.settingSub}>
                {translate("notifications.settings.receiveSmsAlertsFor", language)}
              </Text>
            </View>
            <Switch
              value={preferences.smsEnabled}
              onValueChange={(val) => handleToggle('smsEnabled', val)}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.white}
            />
          </View>

          <View style={styles.settingRow}>
            <View style={styles.settingTextWrap}>
              <Text style={styles.settingLabel}>
                {translate("notifications.settings.pushNotifications", language)}
              </Text>
              <Text style={styles.settingSub}>
                {translate("notifications.settings.receiveInstantPushUpdates", language)}
              </Text>
            </View>
            <Switch
              value={preferences.pushEnabled}
              onValueChange={(val) => handleToggle('pushEnabled', val)}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.white}
            />
          </View>

          <View style={[styles.settingRow, { borderBottomWidth: 0 }]}>
            <View style={styles.settingTextWrap}>
              <Text style={styles.settingLabel}>
                {translate("notifications.settings.emailMessages", language)}
              </Text>
              <Text style={styles.settingSub}>
                {translate("notifications.settings.receiveEmailAlerts", language)}
              </Text>
            </View>
            <Switch
              value={preferences.emailEnabled}
              onValueChange={(val) => handleToggle('emailEnabled', val)}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.white}
            />
          </View>
        </View>

        {/* SECTION 2: NOTIFICATION CATEGORIES (1:1 WITH _notification_route) */}
        <Text style={styles.sectionHeader}>
          {translate("notifications.settings.notificationCategories", language)}
        </Text>
        <View style={styles.groupCard}>
          {ROUTE_CATEGORY_SETTINGS.map((item, idx) => {
            const isLast = idx === ROUTE_CATEGORY_SETTINGS.length - 1;
            const prefKey = item.preferenceKey as keyof typeof preferences;
            const currentVal = item.userCanMute ? Boolean(preferences[prefKey]) : true;
            return (
              <View key={item.category} style={[styles.settingRow, isLast && { borderBottomWidth: 0 }]}>
                <View style={styles.settingTextWrap}>
                  <View style={styles.labelRow}>
                    <Text style={styles.settingLabel}>{translate(item.titleKey, language)}</Text>
                    {!item.userCanMute && (
                      <View style={styles.lockedBadge}>
                        <Ionicons name="lock-closed" size={11} color={colors.textMuted} />
                        <Text style={styles.lockedBadgeText}>
                          {translate("notifications.settings.lockedBadge", language)}
                        </Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.settingSub}>{translate(item.subtitleKey, language)}</Text>
                  {item.storage === 'marketing_consents' && (
                    <Text style={[styles.settingSub, { color: colors.textSecondary, marginTop: 4 }]}>
                      {translate("notifications.settings.marketingConsentNote", language)}
                    </Text>
                  )}
                </View>
                <Switch
                  value={currentVal}
                  disabled={!item.userCanMute}
                  onValueChange={(val) => handleToggle(prefKey, val)}
                  trackColor={{ false: colors.border, true: colors.primary }}
                  thumbColor={colors.white}
                />
              </View>
            );
          })}
        </View>

        {/* SECTION 3: QUIET HOURS */}
        <QuietHoursCard
          language={language}
          enabled={preferences.quietHoursEnabled}
          start={preferences.quietHoursStart}
          end={preferences.quietHoursEnd}
          onToggleEnabled={(val) => handleToggle('quietHoursEnabled', val)}
          onChangeStart={(val) => handleToggle('quietHoursStart', val)}
          onChangeEnd={(val) => handleToggle('quietHoursEnd', val)}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.appBackground,
    },
    topHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Spacing.lg,
      paddingVertical: Spacing.md,
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderLight,
      gap: Spacing.md,
    },
    backBtn: {
      width: 36,
      height: 36,
      borderRadius: Radii.full,
      backgroundColor: colors.surfaceInteractive,
      justifyContent: 'center',
      alignItems: 'center',
    },
    titleWrap: {
      flex: 1,
    },
    headerTitle: {
      fontSize: Typography.heading.fontSize,
      fontWeight: '700',
      color: colors.text,
    },
    headerSub: {
      fontSize: Typography.caption.fontSize,
      color: colors.textMuted,
      marginTop: 2,
    },
    toastBanner: {
      backgroundColor: colors.successSoft,
      paddingVertical: Spacing.sm,
      paddingHorizontal: Spacing.lg,
      borderBottomWidth: 1,
      borderBottomColor: colors.success,
    },
    toastText: {
      color: colors.success,
      fontSize: Typography.bodySmall.fontSize,
      fontWeight: '600',
      textAlign: 'center',
    },
    scrollContent: {
      padding: Spacing.lg,
    },
    largeScreenContainer: {
      maxWidth: 720,
      alignSelf: 'center',
      width: '100%',
    },
    sectionHeader: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '700',
      color: colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.8,
      marginBottom: Spacing.sm,
      marginTop: Spacing.md,
    },
    groupCard: {
      backgroundColor: colors.surface,
      borderRadius: Radii.lg,
      borderWidth: 1,
      borderColor: colors.borderLight,
      paddingHorizontal: Spacing.md,
      marginBottom: Spacing.md,
      ...Shadows.sm,
    },
    settingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderLight,
    },
    settingTextWrap: {
      flex: 1,
      marginRight: Spacing.md,
    },
    settingLabel: {
      fontSize: Typography.body.fontSize,
      fontWeight: '600',
      color: colors.text,
    },
    settingSub: {
      fontSize: Typography.caption.fontSize,
      color: colors.textMuted,
      lineHeight: 16,
      marginTop: 2,
    },
    labelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flexWrap: 'wrap',
    },
    lockedBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: Radii.sm,
      backgroundColor: colors.surfaceInteractive,
    },
    lockedBadgeText: {
      fontSize: Typography.caption.fontSize,
      fontWeight: '600',
      color: colors.textMuted,
    },
  });
}
