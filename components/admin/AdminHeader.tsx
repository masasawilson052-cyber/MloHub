import { Typography } from '../../theme/typography';
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { UserRole } from '../../types/auth';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useAdminPreview } from '../../context/AdminPreviewContext';
import { isAdminOnlyApp } from '../../lib/appVariant';
import { isSupabaseConfigured } from '../../lib/supabase';
import { ThemeQuickSwitcher } from '../theme/ThemeQuickSwitcher';
import { translate } from '../../i18n/translate';
import { StaffNotificationsModal } from './notifications/StaffNotificationsModal';

interface AdminHeaderProps {
  userName?: string;
  userRole?: UserRole | string;
  activeSectionTitle?: string;
  isRefreshing?: boolean;
  actionCount?: number;
  onOpenActions?: () => void;
  onRefresh?: () => void;
  onLogout: () => void;
  onToggleSidebar?: () => void;
}

export const AdminHeader: React.FC<AdminHeaderProps> = ({
  userName = 'Operator',
  userRole = UserRole.ADMIN,
  isRefreshing = false,
  actionCount = 0,
  onOpenActions,
  onRefresh,
  onLogout,
}) => {
  const { colors } = useTheme();
  const { t, language, setLanguage } = useLanguage();
  const { enterPreview } = useAdminPreview();
  const { width } = useWindowDimensions();
  const isCompact = width < 760;
  const isSuperAdmin = userRole === UserRole.SUPER_ADMIN || userRole === 'SUPER_ADMIN';
  const isLive = isSupabaseConfigured();
  const [staffAlertsOpen, setStaffAlertsOpen] = React.useState(false);
  const [staffUnread, setStaffUnread] = React.useState(0);

  return (
    <View style={[styles.bar, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
      <View style={styles.brand}>
        <View style={[styles.logoBox, { backgroundColor: colors.primarySoft }]}>
          <Ionicons name="shield-checkmark" size={18} color={colors.primary} />
        </View>
        <View>
          <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={1}>
            {t('adminPortalTitle')}
          </Text>
          {!isCompact && (
            <Text style={[styles.sub, { color: colors.textSecondary }]} numberOfLines={1}>
              {t('adminPortalSubtitle')}
            </Text>
          )}
        </View>
      </View>

      <View style={styles.actions}>
        <View
          style={[
            styles.statusPill,
            { backgroundColor: isLive ? colors.successSoft : colors.warningSoft },
          ]}
        >
          <View
            style={[
              styles.dot,
              { backgroundColor: isLive ? colors.success : colors.warning },
            ]}
          />
          <Text
            style={[
              styles.statusText,
              { color: isLive ? colors.success : colors.warning },
            ]}
          >
            {isLive ? 'LIVE' : 'LOCAL'}
          </Text>
        </View>

        <TouchableOpacity
          style={[styles.iconBtn, { borderColor: colors.border }]}
          onPress={() => setLanguage(language === 'sw' ? 'en' : 'sw')}
          accessibilityLabel={t('changeLanguage')}
        >
          <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.textPrimary }}>
            {translate("admin.adminHeader.sw2", language)}
          </Text>
        </TouchableOpacity>

        <ThemeQuickSwitcher compact={isCompact} />

        <TouchableOpacity
          style={[styles.iconBtn, { borderColor: colors.border }]}
          onPress={() => setStaffAlertsOpen(true)}
          accessibilityLabel={t('admin.staffAlerts.bellLabel')}
        >
          <Ionicons name="mail-unread-outline" size={16} color={colors.textPrimary} />
          {staffUnread > 0 && (
            <View style={[styles.badge, { backgroundColor: colors.primary }]}>
              <Text style={styles.badgeText}>{staffUnread}</Text>
            </View>
          )}
        </TouchableOpacity>

        {onOpenActions && (
          <TouchableOpacity
            style={[styles.iconBtn, { borderColor: colors.border }]}
            onPress={onOpenActions}
          >
            <Ionicons name="notifications-outline" size={16} color={colors.textPrimary} />
            {actionCount > 0 && (
              <View style={[styles.badge, { backgroundColor: colors.danger }]}>
                <Text style={styles.badgeText}>{actionCount}</Text>
              </View>
            )}
          </TouchableOpacity>
        )}

        {onRefresh && (
          <TouchableOpacity accessibilityLabel="Action"
            disabled={isRefreshing}
            style={[styles.iconBtn, { borderColor: colors.border }]}
            onPress={onRefresh}
          >
            <Ionicons name="refresh" size={16} color={colors.textPrimary} />
          </TouchableOpacity>
        )}

        {!isAdminOnlyApp() && !isCompact && (
          <TouchableOpacity accessibilityLabel="Action"
            style={[styles.iconBtn, { borderColor: colors.border }]}
            onPress={() => void enterPreview()}
          >
            <Ionicons name="storefront-outline" size={16} color={colors.textPrimary} />
          </TouchableOpacity>
        )}

        {!isCompact && (
          <View style={styles.userBox}>
            <Text style={[styles.userName, { color: colors.textPrimary }]} numberOfLines={1}>
              {userName}
            </Text>
            <Text style={[styles.userRole, { color: isSuperAdmin ? colors.primary : colors.textSecondary }]}>
              {isSuperAdmin ? 'SUPER ADMIN' : 'ADMIN'}
            </Text>
          </View>
        )}

        <TouchableOpacity accessibilityLabel="Action"
          style={[styles.iconBtn, { borderColor: colors.danger }]}
          onPress={onLogout}
        >
          <Ionicons name="log-out-outline" size={16} color={colors.danger} />
        </TouchableOpacity>
      </View>
      <StaffNotificationsModal
        visible={staffAlertsOpen}
        onClose={() => setStaffAlertsOpen(false)}
        onUnreadCountChange={setStaffUnread}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
  logoBox: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: Typography.body.fontSize, fontWeight: '900' },
  sub: { fontSize: Typography.caption.fontSize },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 99 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { fontSize: Typography.caption.fontSize, fontWeight: '900' },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: { position: 'absolute', top: -4, right: -4, minWidth: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  badgeText: { fontSize: Typography.caption.fontSize, fontWeight: '900' },
  userBox: { paddingHorizontal: 4, maxWidth: 120 },
  userName: { fontSize: Typography.caption.fontSize, fontWeight: '800' },
  userRole: { fontSize: Typography.caption.fontSize, fontWeight: '700' },
});
