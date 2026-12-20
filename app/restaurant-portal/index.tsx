import { Typography } from '../../theme/typography';
import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { RealtimeService } from '../../services/RealtimeService';
import { RestaurantEntity } from '../../types/entities';
import { MenuItem } from '../../types/domain';
import { BranchOperationsRepository } from '../../repositories';
import { PlatformAnnouncementBanner } from '../../components/announcements/PlatformAnnouncementBanner';
import {
  RestaurantPortalHeader,
  RestaurantSidebar,
  RestaurantMobileNav,
  MenuItemEditor,
  BranchPriceOverride,
  CategoryManager,
} from '../../components/restaurant';
import { PortalAlertsLayer } from '../../components/restaurant/alerts/PortalAlertsLayer';
import { createPortalStyles } from '../../components/restaurant/sections/portalStyles';
import { PortalAccessGate } from '../../components/restaurant/sections/PortalAccessGate';
import { PortalLaunchBanner } from '../../components/restaurant/sections/PortalLaunchBanner';
import { PortalSectionRouter } from '../../components/restaurant/sections/PortalSectionRouter';
import { SetupWizardModal } from '../../components/restaurant/setup-wizard/SetupWizardModal';
import { MerchantAgreementHost } from '../../components/legal/MerchantAgreementHost';
import { WebStaffMfaGate } from '../../components/auth/WebStaffMfaGate';
import { useShiftSession } from '../../hooks/useShiftSession';
import { useNewOrderAlert } from '../../hooks/useNewOrderAlert';
import { usePortalConnectionSafety } from '../../hooks/usePortalConnectionSafety';
import { useOpenShopChecklist } from '../../hooks/useOpenShopChecklist';
import { usePortalAccess } from '../../hooks/restaurant/usePortalAccess';
import { usePortalData } from '../../hooks/restaurant/usePortalData';
import { usePortalRealtime } from '../../hooks/restaurant/usePortalRealtime';
import { usePortalNavigation } from '../../hooks/restaurant/usePortalNavigation';
import { usePortalOrderMenuActions } from '../../hooks/restaurant/usePortalOrderMenuActions';
import { usePortalOrgActions } from '../../hooks/restaurant/usePortalOrgActions';
import { translate } from '../../i18n/translate';

export default function RestaurantPortalScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createPortalStyles(colors), [colors]);
  const router = useRouter();
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const {
    user: authUser,
    isAuthLoading,
    memberships,
    activeRestaurant: authActiveRestaurant,
    activeWorkspace,
    switchWorkspace,
    refreshProfile,
    logout,
  } = useAuth();

  const {
    access,
    checkingApp,
    userApp,
    setUserApp,
    portalDocs,
    isUploadingDocType,
    handleUploadPortalDoc,
  } = usePortalAccess({
    authUser,
    isAuthLoading,
    memberships,
    authActiveRestaurant,
    activeWorkspace,
    switchWorkspace,
    refreshProfile,
    showToast,
    t,
  });

  if (access.status !== 'AUTHORIZED' || !access.restaurant || checkingApp) {
    return (
      <PortalAccessGate
        access={access}
        checkingApp={checkingApp}
        userApp={userApp}
        setUserApp={setUserApp}
        portalDocs={portalDocs}
        isUploadingDocType={isUploadingDocType}
        onUploadPortalDoc={handleUploadPortalDoc}
        authUser={authUser}
        refreshProfile={refreshProfile}
        switchWorkspace={switchWorkspace}
        logout={logout}
        router={router}
        language={language}
        t={t}
        showToast={showToast}
        colors={colors}
        styles={styles}
      />
    );
  }

  return <RestaurantPortalContent key={access.restaurant.id} initialRestaurant={access.restaurant} />;
}

function RestaurantPortalContent({ initialRestaurant }: { initialRestaurant: RestaurantEntity }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createPortalStyles(colors), [colors]);
  const router = useRouter();
  const { language, t } = useLanguage();
  const { showToast } = useToast();
  const { user: authUser, memberships, logout } = useAuth();
  const { width } = useWindowDimensions();
  const isTabletRail = width >= 768 && width < 1024;
  const isLargeScreen = width >= 768;
  const portalLang: 'en' | 'sw' = language === 'sw' ? 'sw' : 'en';

  const data = usePortalData(initialRestaurant, language);
  const { userRole, allowedTabs, activeTab, setActiveTab } = usePortalNavigation({ activeRestaurant: data.activeRestaurant, authUserId: authUser?.id, memberships });
  const realtime = usePortalRealtime({
    restaurantId: data.activeRestaurant.id, branchId: data.selectedBranchId || undefined, activeTab,
    loadRestaurantWorkspace: data.loadRestaurantWorkspace, applySingleOrderDelta: data.applySingleOrderDelta,
    syncActiveOrdersSince: data.syncActiveOrdersSince, invalidateTab: data.invalidateTab, loadTab: data.loadTab,
    refreshLaunchReadiness: data.refreshLaunchReadiness, showToast, t,
  });

  useEffect(() => {
    const lazyTabs = ['menu', 'reviews', 'earnings', 'staff', 'reservations', 'custom-meals', 'analytics'] as const;
    if ((lazyTabs as readonly string[]).includes(activeTab)) void data.loadTab(activeTab as any);
  }, [activeTab, data.loadTab]);

  // Simple mode also displays the Sold Out menu toggles — load menu lazily once when Simple mode is active
  useEffect(() => {
    if (data.portalSimpleMode && userRole !== 'CHEF') {
      void data.loadTab('menu');
    }
  }, [data.portalSimpleMode, userRole, data.loadTab]);

  const [isEditorVisible, setIsEditorVisible] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [isCategoryManagerVisible, setIsCategoryManagerVisible] = useState(false);
  const [isSetupWizardVisible, setIsSetupWizardVisible] = useState(false);
  const wizardAutoOpenedRef = useRef(false);

  const canRunSetupWizard =
    (userRole === 'OWNER' || userRole === 'MANAGER') &&
    !data.activeRestaurant.isPublished &&
    data.activeRestaurant.launchStatus !== 'GO_LIVE_REVIEW';

  useEffect(() => {
    if (canRunSetupWizard && data.launchReadiness && !wizardAutoOpenedRef.current) {
      wizardAutoOpenedRef.current = true;
      setIsSetupWizardVisible(true);
    }
  }, [canRunSetupWizard, data.launchReadiness]);

  const shiftSession = useShiftSession(data.activeRestaurant.id, portalLang, data.selectedBranchId || data.branches[0]?.id);
  const orderAlerts = useNewOrderAlert({
    orders: data.domainOrders,
    selectedBranchId: data.selectedBranchId || undefined,
    isShiftActive: shiftSession.isShiftActive,
    language: portalLang,
  });
  const connectionSafety = usePortalConnectionSafety({
    realtimeStatus: realtime.realtimeStatus,
    isShiftActive: shiftSession.isShiftActive,
    onSyncOrders: data.syncActiveOrdersSince,
    onReconnectRealtime: () => RealtimeService.reconnect(),
  });
  const openShopChecklist = useOpenShopChecklist({
    branchId: data.activeBranchObj?.id,
    pricesConfirmedAt: data.activeBranchObj?.pricesConfirmedAt,
    isShiftReady: shiftSession.isHydrated && shiftSession.isShiftActive && !shiftSession.isConfirmingSound,
    hasMenuItems: data.menuItems.length > 0,
    canManageMenu: userRole === 'OWNER' || userRole === 'MANAGER',
  });

  const closeEditor = useCallback(() => {
    setIsEditorVisible(false);
    setEditingItem(null);
  }, []);

  const orderMenu = usePortalOrderMenuActions({
    restaurantId: data.activeRestaurant.id, selectedBranchId: data.selectedBranchId, branches: data.branches,
    menuItems: data.menuItems, editingItem, customMealInvitations: data.customMealInvitations,
    authUserId: authUser?.id, language: portalLang, acknowledgeOrder: orderAlerts.acknowledgeOrder,
    loadRestaurantWorkspace: data.loadRestaurantWorkspace, applySingleOrderDelta: data.applySingleOrderDelta,
    invalidateTab: data.invalidateTab, loadTab: data.loadTab, onCloseEditor: closeEditor, showToast, t,
  });

  const org = usePortalOrgActions({
    activeRestaurant: data.activeRestaurant,
    setActiveRestaurant: data.setActiveRestaurant,
    selectedBranchId: data.selectedBranchId,
    staffList: data.staffList,
    hasActiveBranch: data.hasActiveBranch,
    hasValidMenuItem: data.hasValidMenuItem,
    hasConfiguredHours: data.hasConfiguredHours,
    setLaunchReadiness: data.setLaunchReadiness,
    loadRestaurantWorkspace: data.loadRestaurantWorkspace,
    refreshLaunchReadiness: data.refreshLaunchReadiness,
    endShift: shiftSession.endShift,
    logout,
    onNavigateHome: () => router.replace('/'),
    language,
    showToast,
    t,
  });

  const branchOverrides: BranchPriceOverride[] = useMemo(
    () =>
      data.branches.map((b) => {
        const override = data.branchPrices.find((bp) => bp.branchId === b.id && bp.menuItemId === editingItem?.id);
        return { branchId: b.id, branchName: b.name, customPriceTzs: override?.priceTzs };
      }),
    [data.branches, data.branchPrices, editingItem?.id]
  );

  const isSimpleModeActive = Boolean(data.portalSimpleMode && userRole !== 'CHEF' && activeTab === 'overview');
  const moneyBadgeCount = Number(data.tabCounts?.openDisputesCount ?? 0);
  const moreBadgeCount = Number(data.tabCounts?.pendingReservations ?? 0) + Number(data.tabCounts?.openCustomMeals ?? 0);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <RestaurantPortalHeader
        restaurant={data.activeRestaurant}
        userRoleLabel={userRole}
        realtimeStatus={realtime.realtimeStatus}
        onRefresh={realtime.handleRefresh}
        onLogout={org.handleLogout}
        branches={data.branches}
        activeBranchId={data.selectedBranchId}
        onSelectBranch={data.setSelectedBranchId}
        isShiftActive={shiftSession.isShiftActive}
        kitchenOnline={data.kitchenOnline}
        onEndShift={() => {
          void shiftSession.endShift();
        }}
        language={portalLang}
      />

      <PortalAlertsLayer
        restaurantName={data.activeRestaurant.name}
        branchName={data.activeBranchObj?.name}
        activeBranch={data.activeBranchObj}
        menuItems={data.menuItems as any}
        language={portalLang}
        shift={shiftSession}
        alerts={orderAlerts}
        connection={connectionSafety}
        openShop={openShopChecklist}
        onOpenOrder={(order) => {
          orderAlerts.acknowledgeOrder(order.id);
          if (allowedTabs.includes('orders')) setActiveTab('orders');
        }}
        onResumeAutoPausedBranch={async () => {
          const targetBranchId = data.selectedBranchId || data.branches[0]?.id;
          if (!targetBranchId) return;
          await BranchOperationsRepository.setBranchOperationalMode(targetBranchId, 'OPEN');
          await data.loadRestaurantWorkspace();
        }}
        onWorkspaceRefresh={data.loadRestaurantWorkspace}
      />

      <PlatformAnnouncementBanner audience="RESTAURANTS" language={portalLang} />

      <PortalLaunchBanner
        activeRestaurant={data.activeRestaurant}
        isPublishPrerequisitesMet={data.isPublishPrerequisitesMet}
        launchReadiness={data.launchReadiness}
        launchReadinessLoading={data.launchReadinessLoading}
        onPublishRestaurant={org.handlePublishRestaurant}
        onOpenSetupWizard={canRunSetupWizard ? () => setIsSetupWizardVisible(true) : undefined}
        language={language}
        colors={colors}
        styles={styles}
      />

      <View style={styles.workspaceRow}>
        {!isSimpleModeActive && isLargeScreen && (
          <View style={[styles.sidebarWrapper, isTabletRail && { width: 76 }]}>
            <RestaurantSidebar
              activeTab={activeTab}
              onSelectTab={setActiveTab}
              userRole={userRole}
              orderBadgeCount={data.pendingOrders.length}
              kitchenBadgeCount={data.kitchenOrders.length}
              moneyBadgeCount={moneyBadgeCount}
              moreBadgeCount={moreBadgeCount}
              language={language as any}
              compact={isTabletRail}
            />
          </View>
        )}

        <View style={styles.viewport}>
          {data.workspaceLoadError ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.dangerSoft, borderBottomWidth: 1, borderBottomColor: colors.danger, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, gap: Spacing.sm }}>
              <Text style={{ flex: 1, fontSize: Typography.bodySmall.fontSize, fontWeight: '600', color: colors.danger }}>{data.workspaceLoadError}</Text>
              <TouchableOpacity onPress={() => void data.loadRestaurantWorkspace()} style={{ backgroundColor: colors.danger, paddingHorizontal: 12, paddingVertical: 6, borderRadius: Radii.sm }} accessibilityRole="button" accessibilityLabel="Retry loading workspace">
                <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.onPrimary }}>{translate("restaurant.index.retry", language)}</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          <PortalSectionRouter
            activeTab={activeTab}
            allowedTabs={allowedTabs}
            userRole={userRole}
            authUserId={authUser?.id || ''}
            isSimpleModeActive={isSimpleModeActive}
            portalLang={portalLang}
            language={language}
            colors={colors}
            styles={styles}
            data={data}
            orderMenu={orderMenu}
            org={org}
            acknowledgeOrder={orderAlerts.acknowledgeOrder}
            onSelectTab={setActiveTab}
            onAddNewDish={() => { setEditingItem(null); setIsEditorVisible(true); }}
            onEditDish={(item) => { setEditingItem(item); setIsEditorVisible(true); }}
            onOpenCategoriesManager={() => setIsCategoryManagerVisible(true)}
            onOpenStorefront={() => router.push(`/restaurant/${data.activeRestaurant.id}` as any)}
            onOpenHelpCenter={() => router.push('/(tabs)/profile' as any)}
            onToggleSimpleMode={(enabled) => {
              void data.togglePortalSimpleMode(enabled);
              if (enabled) setActiveTab('overview');
            }}
          />

          {!isSimpleModeActive && !isLargeScreen && (
            <RestaurantMobileNav
              activeTab={activeTab}
              onSelectTab={setActiveTab}
              userRole={userRole}
              orderBadgeCount={data.pendingOrders.length}
              kitchenBadgeCount={data.kitchenOrders.length}
              moneyBadgeCount={moneyBadgeCount}
              moreBadgeCount={moreBadgeCount}
              language={language as any}
            />
          )}
        </View>
      </View>

      <MenuItemEditor
        key={`${editingItem?.id || 'new'}-${isEditorVisible}`}
        visible={isEditorVisible}
        item={editingItem}
        restaurantId={data.activeRestaurant.id}
        categories={data.categories}
        branches={data.branches}
        branchOverrides={branchOverrides}
        onSave={orderMenu.handleSaveMenuItem}
        onClose={closeEditor}
        language={language as any}
      />

      <CategoryManager
        visible={isCategoryManagerVisible}
        categories={data.categories}
        onAddCategory={orderMenu.handleAddCategory}
        onArchiveCategory={orderMenu.handleArchiveCategory}
        onClose={() => setIsCategoryManagerVisible(false)}
        language={language as any}
      />

      <SetupWizardModal
        visible={isSetupWizardVisible}
        restaurant={data.activeRestaurant}
        branchId={data.selectedBranchId || data.branches[0]?.id || null}
        menuItems={data.menuItems}
        readiness={data.launchReadiness}
        language={portalLang}
        onSaveProfile={org.handleSaveProfile}
        onRefreshAll={async () => {
          await data.loadRestaurantWorkspace();
          await data.refreshLaunchReadiness();
        }}
        onSubmitToGoLive={org.handlePublishRestaurant}
        onClose={() => setIsSetupWizardVisible(false)}
      />
      <MerchantAgreementHost restaurantId={data.activeRestaurant.id} />
      <WebStaffMfaGate role={userRole} />
    </SafeAreaView>
  );
}
