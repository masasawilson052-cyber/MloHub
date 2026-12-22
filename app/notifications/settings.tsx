import React, { useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { useNotifications } from '../../context/NotificationContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { DESKTOP_MIN_WIDTH } from '../../constants/layout';
import { NotificationPreferencesRepository } from '../../repositories/notificationPreferences.repository';
import { QuietHoursCard } from '../../components/notifications/QuietHoursCard';
import { WaitingForList } from '../../components/notifications/WaitingForList';
import { NotificationsOffCard } from '../../components/notifications/NotificationsOffCard';
import { WebPushAlertButton } from '../../components/common/WebPushAlertButton';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';

type ChannelChoice = 'APP' | 'SMS';

export default function NotificationSettingsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const { showToast } = useToast();
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_MIN_WIDTH;
  const styles = useMemo(() => createStyles(colors), [colors]);

  const { preferences, updatePreference } = useNotifications();
  const [orderChannel, setOrderChannel] = useState<ChannelChoice>('APP');
  const [bookingChannel, setBookingChannel] = useState<ChannelChoice>('APP');

  const handleChannelChange = async (
    field: 'order_updates_channel' | 'booking_updates_channel',
    next: ChannelChoice
  ) => {
    const prev = field === 'order_updates_channel' ? orderChannel : bookingChannel;
    if (field === 'order_updates_channel') setOrderChannel(next);
    else setBookingChannel(next);

    try {
      await NotificationPreferencesRepository.updateMyPreferences({ [field]: next });
    } catch {
      if (field === 'order_updates_channel') setOrderChannel(prev);
      else setBookingChannel(prev);
      showToast(t('notifSettingsSaveError'), 'error');
    }
  };

  const handleToggle = async (
    key: 'offersPromotions' | 'nearbySuggestions' | 'ratingReminders' | 'quietHoursEnabled' | 'quietHoursStart' | 'quietHoursEnd',
    val: boolean | string
  ) => {
    try {
      await updatePreference(key, val);
    } catch {
      showToast(t('notifSettingsSaveError'), 'error');
    }
  };

  const renderChannelToggle = (
    current: ChannelChoice,
    onSelect: (_next: ChannelChoice) => void
  ) => (
    <View style={styles.segWrap}>
      {(['APP', 'SMS'] as const).map((opt) => {
        const active = current === opt;
        return (
          <TouchableOpacity
            key={opt}
            style={[styles.segBtn, active && styles.segBtnActive]}
            onPress={() => onSelect(opt)}
            accessibilityRole="button"
          >
            <Text style={[styles.segText, active && styles.segTextActive]}>
              {t(opt === 'APP' ? 'notifSettingsChannelApp' : 'notifSettingsChannelSms')}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={[styles.topBar, isDesktop && styles.desktopContainer]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/profile'))}
          accessibilityRole="button"
          accessibilityLabel={t('commonGoBack')}
        >
          <ArrowLeft size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('notifInboxTitle')}</Text>
        <View style={styles.spacer} />
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          isDesktop && styles.desktopContainer,
        ]}
      >
        <NotificationsOffCard compact={true} />
        <WebPushAlertButton />

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t('notifSettingsSectionOrders')}</Text>
          <View style={styles.card}>
            <View style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{t('notifSettingsOrderUpdatesTitle')}</Text>
                <Text style={styles.rowSub}>{t('notifSettingsOrderUpdatesSub')}</Text>
              </View>
              {renderChannelToggle(orderChannel, (next) =>
                void handleChannelChange('order_updates_channel', next)
              )}
            </View>

            <View style={styles.divider} />

            <View style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{t('notifSettingsPaymentsTitle')}</Text>
                <Text style={styles.rowSub}>{t('notifSettingsPaymentsSub')}</Text>
              </View>
              <View style={styles.alwaysOnPill}>
                <Text style={styles.alwaysOnText}>{t('notifSettingsAlwaysOn')}</Text>
              </View>
            </View>

            <View style={styles.divider} />

            <View style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{t('notifSettingsBookingsTitle')}</Text>
                <Text style={styles.rowSub}>{t('notifSettingsBookingsSub')}</Text>
              </View>
              {renderChannelToggle(bookingChannel, (next) =>
                void handleChannelChange('booking_updates_channel', next)
              )}
            </View>
          </View>
          <Text style={styles.noteText}>{t('notifSettingsSmsFallbackNote')}</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t('notifSettingsSectionMloHub')}</Text>
          <View style={styles.card}>
            <View style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{t('notifSettingsOffersTitle')}</Text>
                <Text style={styles.rowSub}>{t('notifSettingsOffersSub')}</Text>
              </View>
              <Switch
                value={preferences.offersPromotions}
                onValueChange={(v) => void handleToggle('offersPromotions', v)}
                trackColor={{ false: colors.borderStrong, true: colors.primary }}
              />
            </View>

            <View style={styles.divider} />

            <View style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{t('notifSettingsNewRestTitle')}</Text>
                <Text style={styles.rowSub}>
                  {t('notifSettingsNewRestSub').replace('{area}', t('notifOffersHeaderDefaultArea'))}
                </Text>
              </View>
              <Switch
                value={preferences.nearbySuggestions}
                onValueChange={(v) => void handleToggle('nearbySuggestions', v)}
                trackColor={{ false: colors.borderStrong, true: colors.primary }}
              />
            </View>

            <View style={styles.divider} />

            <View style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{t('notifSettingsRatingsTitle')}</Text>
                <Text style={styles.rowSub}>{t('notifSettingsRatingsSub')}</Text>
              </View>
              <Switch
                value={preferences.ratingReminders}
                onValueChange={(v) => void handleToggle('ratingReminders', v)}
                trackColor={{ false: colors.borderStrong, true: colors.primary }}
              />
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <View style={styles.card}>
            <View style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>
                  {t('notifSettingsQuietRow')
                    .replace('{start}', preferences.quietHoursStart.slice(0, 5))
                    .replace('{end}', preferences.quietHoursEnd.slice(0, 5))}
                </Text>
                <Text style={styles.rowSub}>{t('notifSettingsQuietNote')}</Text>
              </View>
              <Switch
                value={preferences.quietHoursEnabled}
                onValueChange={(v) => void handleToggle('quietHoursEnabled', v)}
                trackColor={{ false: colors.borderStrong, true: colors.primary }}
              />
            </View>
          </View>
          {preferences.quietHoursEnabled ? (
            <QuietHoursCard
              enabled={preferences.quietHoursEnabled}
              start={preferences.quietHoursStart}
              end={preferences.quietHoursEnd}
              language={language}
              onToggleEnabled={(val: boolean) => void handleToggle('quietHoursEnabled', val)}
              onChangeStart={(val: string) => void handleToggle('quietHoursStart', val)}
              onChangeEnd={(val: string) => void handleToggle('quietHoursEnd', val)}
            />
          ) : null}
        </View>

        <WaitingForList />
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.background,
    },
    desktopContainer: {
      maxWidth: 760,
      width: '100%',
      alignSelf: 'center',
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      gap: Spacing.sm,
    },
    backBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerTitle: {
      ...Typography.title,
      fontWeight: '800',
      color: colors.textPrimary,
      flex: 1,
    },
    spacer: {
      width: 40,
    },
    scrollContent: {
      padding: Spacing.md,
      gap: Spacing.lg,
      paddingBottom: Spacing.xxl,
    },
    section: {
      gap: Spacing.xs,
    },
    sectionTitle: {
      ...Typography.caption,
      fontWeight: '800',
      color: colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.6,
    },
    card: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.lg,
      padding: Spacing.md,
      gap: Spacing.sm,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Spacing.sm,
    },
    rowText: {
      flex: 1,
      gap: 2,
    },
    rowTitle: {
      ...Typography.body,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    rowSub: {
      ...Typography.caption,
      color: colors.textSecondary,
    },
    divider: {
      height: 1,
      backgroundColor: colors.border,
    },
    segWrap: {
      flexDirection: 'row',
      backgroundColor: colors.surfaceMuted,
      borderRadius: Radii.pill,
      padding: 2,
    },
    segBtn: {
      paddingHorizontal: Spacing.sm,
      paddingVertical: 5,
      borderRadius: Radii.pill,
    },
    segBtnActive: {
      backgroundColor: colors.primary,
    },
    segText: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    segTextActive: {
      color: colors.onPrimary,
    },
    alwaysOnPill: {
      backgroundColor: colors.successSoft,
      paddingHorizontal: Spacing.sm,
      paddingVertical: 4,
      borderRadius: Radii.pill,
    },
    alwaysOnText: {
      ...Typography.labelSmall,
      fontWeight: '700',
      color: colors.success,
    },
    noteText: {
      ...Typography.caption,
      color: colors.textMuted,
    },
  });
