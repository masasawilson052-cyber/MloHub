import React, { useMemo, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, BellOff, CheckCheck, Sparkles } from 'lucide-react-native';
import { Notification, useNotifications } from '../../context/NotificationContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { DESKTOP_MIN_WIDTH } from '../../constants/layout';
import { sanitizeNotificationUrl } from '../../utils/notificationRouting';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { ThemeColors } from '../../theme/palettes';
import { Button } from '../../components/ui/Button';
import { ConnectionNotice } from '../../components/ConnectionNotice';
import { SavedFirstStatusBar } from '../../components/ui/SavedFirstStatusBar';
import { NotificationCard } from '../../components/notifications/NotificationCard';
import { OrderGroupCard } from '../../components/notifications/OrderGroupCard';
import { OfferInboxCard } from '../../components/notifications/OfferInboxCard';
import {
  NotificationOrderGroup,
  groupNotificationsByOrder,
} from '../../components/notifications/groupNotificationsByOrder';

type InboxTab = 'all' | 'orders' | 'offers';

export default function NotificationsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_MIN_WIDTH;
  const styles = useMemo(() => createStyles(colors), [colors]);

  const {
    notifications,
    unreadCount,
    isLoading,
    preferences,
    refreshNotifications,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    updatePreference,
  } = useNotifications();

  const [tab, setTab] = useState<InboxTab>('all');
  const [refreshing, setRefreshing] = useState(false);

  const nowMs = Date.now();
  const offerNotifications = useMemo(() => {
    return notifications.filter((n) => {
      if (n.category !== 'offer') return false;
      const endsIso = n.data?.endsAt ?? n.data?.ends_at;
      if (endsIso) {
        const endMs = new Date(String(endsIso)).getTime();
        if (Number.isFinite(endMs) && endMs < nowMs) return false;
      }
      return true;
    });
  }, [notifications, nowMs]);

  const nonOfferOrAll = useMemo(() => {
    if (tab === 'orders') {
      return notifications.filter((n) => n.category === 'order');
    }
    return notifications.filter((n) => n.category !== 'offer');
  }, [notifications, tab]);

  const daySections = useMemo(
    () => groupNotificationsByOrder(nonOfferOrAll, { nowMs, t }),
    [nonOfferOrAll, nowMs, t]
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshNotifications();
    } finally {
      setRefreshing(false);
    }
  };

  const handleOpenGroup = (group: NotificationOrderGroup) => {
    if (!group.latest.isRead) void markAsRead(group.latest.id);
    for (const oldItem of group.older) {
      if (!oldItem.isRead) void markAsRead(oldItem.id);
    }
    router.push(`/o/${encodeURIComponent(group.orderNumber)}` as any);
  };

  const handleOpenSingle = (n: Notification) => {
    if (!n.isRead) void markAsRead(n.id);
    if (n.data?.orderNumber) {
      router.push(`/o/${encodeURIComponent(String(n.data.orderNumber))}` as any);
      return;
    }
    if (n.actionRoute) {
      router.push(sanitizeNotificationUrl(n.actionRoute) as any);
      return;
    }
    if (n.restaurantId) {
      router.push(`/restaurant/${encodeURIComponent(n.restaurantId)}` as any);
    }
  };

  const handleUseOffer = (n: Notification) => {
    if (!n.isRead) void markAsRead(n.id);
    if (n.restaurantId) {
      router.push(`/restaurant/${encodeURIComponent(n.restaurantId)}` as any);
      return;
    }
    const target = sanitizeNotificationUrl(n.data?.url ?? n.actionRoute);
    router.push(target as any);
  };

  const handleTurnOnOffers = async () => {
    try {
      await updatePreference('offersPromotions', true);
    } catch {
      showToast(t('notifSettingsSaveError'), 'error');
    }
  };

  const pills: { id: InboxTab; label: string }[] = [
    { id: 'all', label: t('notifTabAllCount').replace('{count}', String(nonOfferOrAll.length)) },
    { id: 'orders', label: t('notifTabOrdersOnly') },
    { id: 'offers', label: t('notifTabOffersCount').replace('{count}', String(offerNotifications.length)) },
  ];

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ConnectionNotice scope="browsing" onRetry={() => { void refreshNotifications(); }} />
      <SavedFirstStatusBar
        isRefreshing={(isLoading || refreshing) && notifications.length > 0}
        savedAt={notifications.length > 0 ? Date.now() : null}
      />
      <View style={[styles.topBar, isDesktop && styles.desktopContainer]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
          accessibilityRole="button"
          accessibilityLabel={t('commonGoBack')}
        >
          <ArrowLeft size={20} color={colors.textPrimary} />
        </TouchableOpacity>

        <Text style={styles.headerTitle}>{t('notifInboxTitle')}</Text>

        {unreadCount > 0 ? (
          <TouchableOpacity
            style={styles.markAllBtn}
            onPress={() => void markAllAsRead()}
            accessibilityRole="button"
          >
            <CheckCheck size={16} color={colors.primary} />
            <Text style={styles.markAllText}>{t('notifInboxMarkAllRead')}</Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.spacer} />
        )}
      </View>

      <View style={[styles.pillsRow, isDesktop && styles.desktopContainer]}>
        {pills.map((p) => {
          const active = tab === p.id;
          return (
            <TouchableOpacity
              key={p.id}
              style={[styles.pill, active && styles.pillActive]}
              onPress={() => setTab(p.id)}
              accessibilityRole="button"
            >
              <Text style={[styles.pillText, active && styles.pillTextActive]}>{p.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          isDesktop && styles.desktopContainer,
        ]}
        refreshControl={
          <RefreshControl refreshing={refreshing || isLoading} onRefresh={() => void handleRefresh()} />
        }
      >
        {tab === 'offers' ? (
          !preferences.offersPromotions ? (
            <View style={styles.offersOffCard}>
              <BellOff size={28} color={colors.textSecondary} />
              <Text style={styles.offersOffTitle}>{t('notifOffersOffTitle')}</Text>
              <Text style={styles.offersOffBody}>{t('notifOffersOffBody')}</Text>
              <Button title={t('notifOffersTurnOnBtn')} onPress={() => void handleTurnOnOffers()} />
            </View>
          ) : offerNotifications.length === 0 ? (
            <View style={styles.emptyBox}>
              <View style={styles.emptyTile}>
                <Sparkles size={28} color={colors.primary} />
              </View>
              <Text style={styles.emptyTitle}>{t('notifEmptyTitle')}</Text>
            </View>
          ) : (
            <View style={styles.listGap}>
              <Text style={styles.noteText}>
                {t('notifOffersHeaderNote').replace('{area}', t('notifOffersHeaderDefaultArea'))}
              </Text>
              {offerNotifications.map((n) => (
                <OfferInboxCard key={n.id} notification={n} onUseOffer={handleUseOffer} />
              ))}
              <Text style={styles.noteText}>{t('notifOffersFooterNote')}</Text>
            </View>
          )
        ) : daySections.length === 0 ? (
          <View style={styles.emptyBox}>
            <View style={styles.emptyTile}>
              <Sparkles size={28} color={colors.primary} />
            </View>
            <Text style={styles.emptyTitle}>{t('notifEmptyTitle')}</Text>
          </View>
        ) : (
          daySections.map((sec) => (
            <View key={sec.key} style={styles.daySection}>
              <Text style={styles.dayTitle}>{sec.title}</Text>
              <View style={styles.listGap}>
                {sec.entries.map((entry) =>
                  entry.kind === 'ORDER_GROUP' ? (
                    <OrderGroupCard
                      key={entry.key}
                      group={entry}
                      onPress={handleOpenGroup}
                    />
                  ) : (
                    <NotificationCard
                      key={entry.key}
                      notification={entry.notification}
                      onPress={handleOpenSingle}
                      onDelete={deleteNotification}
                    />
                  )
                )}
              </View>
            </View>
          ))
        )}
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
    markAllBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: Spacing.sm,
      paddingVertical: Spacing.xs,
    },
    markAllText: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.primary,
    },
    spacer: {
      width: 40,
    },
    pillsRow: {
      flexDirection: 'row',
      gap: Spacing.xs,
      paddingHorizontal: Spacing.md,
      paddingBottom: Spacing.sm,
    },
    pill: {
      paddingHorizontal: Spacing.md,
      paddingVertical: 7,
      borderRadius: Radii.pill,
      backgroundColor: colors.surfaceMuted,
    },
    pillActive: {
      backgroundColor: colors.primary,
    },
    pillText: {
      ...Typography.caption,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    pillTextActive: {
      color: colors.onPrimary,
    },
    scrollContent: {
      padding: Spacing.md,
      gap: Spacing.lg,
      paddingBottom: Spacing.xxl,
    },
    daySection: {
      gap: Spacing.sm,
    },
    dayTitle: {
      ...Typography.caption,
      fontWeight: '800',
      color: colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.6,
    },
    listGap: {
      gap: Spacing.sm,
    },
    noteText: {
      ...Typography.caption,
      color: colors.textMuted,
    },
    offersOffCard: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.lg,
      padding: Spacing.lg,
      alignItems: 'center',
      gap: Spacing.sm,
    },
    offersOffTitle: {
      ...Typography.heading,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    offersOffBody: {
      ...Typography.bodySmall,
      color: colors.textSecondary,
      textAlign: 'center',
    },
    emptyBox: {
      alignItems: 'center',
      paddingVertical: Spacing.xxl,
      gap: Spacing.md,
    },
    emptyTile: {
      width: 64,
      height: 64,
      borderRadius: Radii.xl,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    emptyTitle: {
      ...Typography.heading,
      fontWeight: '800',
      color: colors.textPrimary,
    },
  });
