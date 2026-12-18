import { Typography } from '../../theme/typography';
import { pickLocalized } from '../../i18n/translate';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  useWindowDimensions,
  ActivityIndicator,
  TouchableOpacity,
  Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { UserRole, hasAdminAccess } from '../../types/auth';
import { isAdminOnlyApp } from '../../lib/appVariant';
import {
  AdminHeader,
  AdminSidebar,
  AdminMobileNav,
  AdminTabId,
  AdminActionInbox,
} from '../../components/admin';
import { AdminTabRouter } from '../../components/admin/AdminTabRouter';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { ADMIN_NAV_SECTIONS } from '../../components/admin/AdminSidebar';
import { translate } from '../../i18n/translate';
import { AdminMfaGate } from '../../components/admin/security/AdminMfaGate';
import { useAdminTabData } from '../../hooks/admin/useAdminTabData';
import { useAdminPermissions } from '../../hooks/admin/useAdminPermissions';
import { createAdminActions } from '../../hooks/admin/useAdminActions';
import { resolvePermittedAdminTab, VALID_ADMIN_TABS as VALID_TABS } from '../../components/admin/adminNavConfig';

export default function AdminPortalScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const { language, t } = useLanguage();
  const { user: activeUser, logout, loading: isAuthLoading } = useAuth();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const { width } = useWindowDimensions();
  const isLargeScreen = width > 840;
  const isAuthorized = hasAdminAccess(activeUser);

  const [activeTab, setActiveTab] = useState<AdminTabId>(() => {
    const normalized = params.tab?.toUpperCase() as AdminTabId | undefined;
    return normalized && VALID_TABS.includes(normalized) ? normalized : 'OPERATIONS';
  });
  const [liveRedCount, setLiveRedCount] = useState(0);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isInboxOpen, setIsInboxOpen] = useState(false);
  const [createdVendorModal, setCreatedVendorModal] = useState<{
    businessName: string;
    ownerName: string;
    ownerPhone: string;
    ownerEmail?: string;
    restaurantId: string;
  } | null>(null);

  useEffect(() => {
    const normalized = params.tab?.toUpperCase() as AdminTabId | undefined;
    if (normalized && VALID_TABS.includes(normalized) && normalized !== activeTab) {
      setActiveTab(normalized);
    }
  }, [params.tab, activeTab]);

  const selectAdminTab = useCallback(
    (tab: AdminTabId) => {
      setActiveTab(tab);
      router.setParams({ tab: tab.toLowerCase() });
    },
    [router]
  );

  const perms = useAdminPermissions(isAuthorized);
  useEffect(() => {
    if (!perms.loading && perms.is_staff) {
      const target = resolvePermittedAdminTab(activeTab, perms.hasPermission);
      if (target !== activeTab) setActiveTab(target);
    }
  }, [perms.loading, perms.is_staff, activeTab, perms]);

  const data = useAdminTabData(activeTab, isAuthorized);

  const actions = useMemo(
    () =>
      createAdminActions({
        activeUserId: activeUser?.id,
        restaurants: data.restaurants,
        allUsers: data.allUsers,
        setRestaurants: data.setRestaurants,
        refreshActiveTab: data.refreshActiveTab,
        showToast,
        onApprovedVendor: setCreatedVendorModal,
      }),
    [activeUser?.id, data.restaurants, data.allUsers, data.setRestaurants, data.refreshActiveTab, showToast]
  );

  const handleOpenInbox = () => {
    setIsInboxOpen(true);
    void data.refreshActionInbox();
  };

  if (isAuthLoading) {
    return (
      <SafeAreaView style={[styles.center, { backgroundColor: colors.appBackground }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </SafeAreaView>
    );
  }

  if (!isAuthorized || !activeUser) {
    return (
      <SafeAreaView style={[styles.center, { backgroundColor: colors.appBackground }]}>
        <View style={[styles.unauthCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Ionicons name="shield-outline" size={44} color={colors.danger} />
          <Text style={[styles.unauthTitle, { color: colors.textPrimary }]}>
            {t('adminAccessRequired')}
          </Text>
          <Text style={[styles.unauthSub, { color: colors.textSecondary }]}>
            {t('adminAccessRequiredDesc')}
          </Text>
          <TouchableOpacity
            style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
            onPress={() => router.push('/auth/login?type=admin')}
          >
            <Text style={styles.primaryBtnText}>{t('adminLoginBtn')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.secondaryBtn, { borderColor: colors.border }]}
            onPress={async () => {
              if (isAdminOnlyApp()) {
                await logout();
                router.replace('/auth/login?type=admin');
                return;
              }
              router.replace('/');
            }}
          >
            <Text style={{ color: colors.textPrimary, fontWeight: '700' }}>
              {t('adminBackCustomer')}
            </Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const badges = { liveProblems: liveRedCount };
  const activeNavMeta = useMemo(() => {
    for (const sec of ADMIN_NAV_SECTIONS) {
      const found = sec.items.find((i) => i.id === activeTab);
      if (found) {
        return {
          section: pickLocalized(language, sec.titleEn, sec.titleSw),
          label: pickLocalized(language, found.labelEn, found.labelSw),
        };
      }
    }
    return { section: 'Admin', label: activeTab };
  }, [activeTab, language]);

  return (
    <AdminMfaGate>
      <SafeAreaView
        style={[styles.screen, { backgroundColor: colors.appBackground }]}
        edges={['top', 'left', 'right']}
      >
        <AdminHeader
          userName={activeUser.fullName || 'Operator'}
          userRole={activeUser.role || UserRole.ADMIN}
          isRefreshing={data.isRefreshing}
          actionCount={data.actionInbox.length}
          onOpenActions={handleOpenInbox}
          onRefresh={() => void data.refreshActiveTab()}
          onLogout={async () => {
            await logout();
            router.replace(isAdminOnlyApp() ? '/auth/login?type=admin' : '/auth/login');
          }}
        />

        <View style={styles.body}>
          {isLargeScreen && (
            <AdminSidebar
              activeTab={activeTab}
              onSelectTab={selectAdminTab}
              userRole={activeUser.role}
              hasPermission={perms.is_staff ? perms.hasPermission : undefined}
              language={language}
              compact={sidebarCollapsed || width < 1100}
              onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
              badges={badges}
            />
          )}

          <View style={[styles.content, { backgroundColor: colors.appBackground }]}>
            <AdminPageHeader
              title={activeNavMeta.label}
              breadcrumbs={['Admin', activeNavMeta.section, activeNavMeta.label]}
            />
            {data.loadError && (
              <View style={[styles.errBanner, { backgroundColor: colors.dangerSoft, borderColor: colors.danger }]}>
                <Text style={{ color: colors.danger, flex: 1, fontSize: Typography.bodySmall.fontSize }}>{data.loadError}</Text>
                <TouchableOpacity onPress={() => void data.refreshActiveTab()}>
                  <Text style={{ color: colors.danger, fontWeight: '800' }}>{t('adminRetry')}</Text>
                </TouchableOpacity>
              </View>
            )}

            <AdminTabRouter
              activeTab={activeTab}
              language={language}
              activeUser={activeUser}
              applications={data.applications}
              restaurants={data.restaurants}
              reports={data.reports}
              allUsers={data.allUsers}
              adminUsersList={data.adminUsersList}
              auditLogs={data.auditLogs}
              actions={actions}
              hasPermission={perms.is_staff ? perms.hasPermission : undefined}
              onSelectTab={selectAdminTab}
              onLiveRedCountChange={setLiveRedCount}
            />
          </View>
        </View>

        {!isLargeScreen && (
          <AdminMobileNav
            activeTab={activeTab}
            onSelectTab={selectAdminTab}
            userRole={activeUser.role}
            hasPermission={perms.is_staff ? perms.hasPermission : undefined}
            language={language}
            badges={badges}
          />
        )}

        <AdminActionInbox
          visible={isInboxOpen}
          items={data.actionInbox}
          loading={data.isLoadingInbox}
          error={data.actionInboxError}
          onClose={() => setIsInboxOpen(false)}
          onRefresh={data.refreshActionInbox}
          onSelectItem={(item) => {
            setIsInboxOpen(false);
            selectAdminTab(item.targetTab);
          }}
        />

        <Modal visible={Boolean(createdVendorModal)} transparent animationType="fade" onRequestClose={() => setCreatedVendorModal(null)}>
          <View style={styles.modalBackdrop}>
            <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.unauthTitle, { color: colors.textPrimary }]}>
                {createdVendorModal?.businessName}
              </Text>
              <Text style={{ color: colors.textSecondary, fontSize: Typography.bodySmall.fontSize }}>
                {createdVendorModal?.ownerName} • {createdVendorModal?.ownerPhone}
              </Text>
              <Text style={{ color: colors.textSecondary, fontSize: Typography.caption.fontSize }}>{translate("admin.ui.id")}{' '}{createdVendorModal?.restaurantId}
              </Text>
              <Text style={{ color: colors.textSecondary, fontSize: Typography.caption.fontSize }}>{translate("admin.ui.smsDispatchNoticeActivationSms")}{' '}{createdVendorModal?.ownerPhone}.
              </Text>
              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
                onPress={() => setCreatedVendorModal(null)}
              >
                <Text style={[styles.primaryBtnText, { color: colors.onPrimary }]}>{t('adminConfirm')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    </AdminMfaGate>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { flex: 1, flexDirection: 'row' },
  content: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  unauthCard: { width: '100%', maxWidth: 400, borderWidth: 1, borderRadius: 16, padding: 24, alignItems: 'center', gap: 12 },
  unauthTitle: { fontSize: Typography.heading.fontSize, fontWeight: '900', textAlign: 'center' },
  unauthSub: { fontSize: Typography.bodySmall.fontSize, textAlign: 'center', lineHeight: 19 },
  primaryBtn: { width: '100%', paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
  primaryBtnText: { fontWeight: '800', fontSize: Typography.bodySmall.fontSize },
  secondaryBtn: { width: '100%', paddingVertical: 11, borderRadius: 10, borderWidth: 1, alignItems: 'center' },
  errBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, margin: 12, padding: 10, borderWidth: 1, borderRadius: 8 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 },
  modalCard: { borderWidth: 1, borderRadius: 14, padding: 18, gap: 10 },
});
