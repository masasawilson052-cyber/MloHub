import React from 'react';
import { View, Text, ScrollView, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RestaurantRole } from '../../../types/auth';
import { MenuItem } from '../../../types/domain';
import { ThemeColors } from '../../../theme/palettes';
import { Spacing } from '../../../theme/spacing';
import { Typography } from '../../../theme/typography';
import { translate } from '../../../i18n/translate';
import { MORE_HUB_TABS, RestaurantTab } from '../../../constants/restaurantPortal';
import {
  DashboardOverview,
  CustomMealQuotesPanel,
  MenuManager,
  ReservationManager,
  EarningsOverview,
  ReviewsPanel,
  AnalyticsPanel,
  StaffManager,
  RestaurantSettings,
} from '../index';
import { PortalSetupProgressCard } from './PortalSetupProgressCard';
import { GrowthPlanCard } from '../growth/GrowthPlanCard';
import { RestaurantHealthCard } from '../health/RestaurantHealthCard';
import { FirstOrderMomentBanner } from '../growth/FirstOrderMomentBanner';
import { KitchenOnlineCard } from '../overview/KitchenOnlineCard';
import { PortalOrdersWorkspace } from './PortalOrdersWorkspace';
import { PortalMoreHub } from './PortalMoreHub';
import { RestaurantOffersPanel } from '../offers/RestaurantOffersPanel';
import { PortalHelpPanel } from './PortalHelpPanel';
import { SimpleModeScreen } from '../simple/SimpleModeScreen';
import { DeliveriesScreen } from '../delivery/DeliveriesScreen';
import { BranchOperationsRepository } from '../../../repositories';
import { PortalStyles } from './portalStyles';

interface Props {
  activeTab: RestaurantTab;
  allowedTabs: RestaurantTab[];
  userRole: RestaurantRole;
  authUserId: string;
  isSimpleModeActive?: boolean;
  portalLang: 'en' | 'sw';
  language: string;
  colors: ThemeColors;
  styles: PortalStyles;
  data: any;
  orderMenu: any;
  org: any;
  acknowledgeOrder: (orderId: string) => void;
  onSelectTab: (tab: RestaurantTab) => void;
  onAddNewDish: () => void;
  onEditDish: (item: MenuItem) => void;
  onOpenCategoriesManager: () => void;
  onOpenStorefront: () => void;
  onOpenHelpCenter: () => void;
  onToggleSimpleMode: (enabled: boolean) => void;
}

export const PortalSectionRouter: React.FC<Props> = ({
  activeTab,
  allowedTabs,
  userRole,
  authUserId,
  isSimpleModeActive = false,
  portalLang,
  language,
  colors,
  styles,
  data,
  orderMenu,
  org,
  acknowledgeOrder,
  onSelectTab,
  onAddNewDish,
  onEditDish,
  onOpenCategoriesManager,
  onOpenStorefront,
  onOpenHelpCenter,
  onToggleSimpleMode,
}) => {
  const isMoreSubTab = MORE_HUB_TABS.includes(activeTab);

  if (isSimpleModeActive) {
    const targetBranchId = data.selectedBranchId || data.branches[0]?.id;
    return (
      <SimpleModeScreen
        orders={data.domainOrders}
        menuItems={data.menuItems}
        activeBranch={data.activeBranchObj}
        dailyPerformance={data.dailyPerformance}
        pendingOrderIds={orderMenu.pendingOrderIds}
        failedOrderErrors={orderMenu.failedOrderErrors}
        userRole={userRole}
        language={portalLang}
        onAcceptOrder={orderMenu.handleAcceptOrder}
        onRejectOrder={orderMenu.handleRejectOrder}
        onUpdateStatus={orderMenu.handleAdvanceKitchenStatus}
        onDelayOrder={orderMenu.handleDelayOrder}
        onToggleAvailability={orderMenu.handleToggleAvailability}
        onPauseBranch={async (reason, durationMinutes) => {
          if (!targetBranchId) return;
          await BranchOperationsRepository.setBranchOperationalMode(targetBranchId, 'PAUSED', durationMinutes, reason);
          await data.loadRestaurantWorkspace();
        }}
        onResumeBranch={async () => {
          if (!targetBranchId) return;
          await BranchOperationsRepository.setBranchOperationalMode(targetBranchId, 'OPEN');
          await data.loadRestaurantWorkspace();
        }}
        onOpenMore={() => onSelectTab('more')}
        onSwitchToFull={() => onToggleSimpleMode(false)}
      />
    );
  }

  return (
    <View style={styles.tabContentArea}>
      {isMoreSubTab && allowedTabs.includes('more') && (
        <TouchableOpacity
          onPress={() => onSelectTab('more')}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: Spacing.md,
            paddingVertical: Spacing.sm,
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
            backgroundColor: colors.card,
          }}
          accessibilityRole="button"
        >
          <Ionicons name="arrow-back" size={18} color={colors.primary} />
          <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.primary }}>
            {translate('portal.nav.backToMore', portalLang)}
          </Text>
        </TouchableOpacity>
      )}

      {activeTab === 'overview' && (
        <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
          <PortalSetupProgressCard
            activeRestaurant={data.activeRestaurant}
            isAllSetupCompleted={data.isAllSetupCompleted}
            hasActiveBranch={data.hasActiveBranch}
            hasConfiguredHours={data.hasConfiguredHours}
            hasValidMenuItem={data.hasValidMenuItem}
            isPublishPrerequisitesMet={data.isPublishPrerequisitesMet}
            onSelectTab={onSelectTab}
            onPublishRestaurant={org.handlePublishRestaurant}
            onOpenStorefront={onOpenStorefront}
            language={language}
            colors={colors}
            styles={styles}
          />

          <FirstOrderMomentBanner
            growthPlan={data.growthPlan}
            language={portalLang}
            colors={colors}
            onOpenKitchen={() => onSelectTab(allowedTabs.includes('kitchen') ? 'kitchen' : 'orders')}
          />

          {/* Kitchen online presence indicator (P3-1 + P3-3) */}
          <KitchenOnlineCard
            kitchenOnline={Boolean(data.kitchenOnline)}
            onlineDevicesCount={Number(data.tabCounts?.onlineDevicesCount ?? 0)}
            language={portalLang}
          />

          {/* (a) Orders needing action now -> (b) Today summary -> (c) Quick actions */}
          <DashboardOverview
            restaurantName={data.activeRestaurant.name}
            metrics={data.metrics}
            dailyPerformance={data.dailyPerformance}
            ratingSummary={data.ratingSummary}
            canViewEarnings={allowedTabs.includes('earnings')}
            alerts={data.alerts}
            onNavigateTab={onSelectTab}
            onQuickVerifyMenu={orderMenu.handleVerifyFullMenu}
            onPauseOrders={org.handleToggleStoreStatus}
            onAddDish={onAddNewDish}
            isOrdersPaused={!data.activeRestaurant.isOpen}
            language={language as any}
          />

          {/* (d) Health card */}
          {(userRole === 'OWNER' || userRole === 'MANAGER') && (
            <RestaurantHealthCard
              restaurantId={data.activeRestaurant.id}
              ratingSummary={data.ratingSummary}
              verificationSummary={data.verificationSummary}
              language={portalLang}
              colors={colors}
            />
          )}

          {/* (e) 30-day growth checklist (collapsed to one progress row by default) */}
          <GrowthPlanCard
            restaurantName={data.activeRestaurant.name}
            growthPlan={data.growthPlan}
            language={portalLang}
            colors={colors}
            onRefresh={data.loadRestaurantWorkspace}
          />
        </ScrollView>
      )}

      {activeTab === 'deliveries' && <DeliveriesScreen />}

      {(activeTab === 'orders' || activeTab === 'kitchen') && (
        <PortalOrdersWorkspace
          initialSubView={activeTab === 'kitchen' ? 'kitchen' : 'incoming'}
          orders={data.domainOrders}
          restaurantId={data.activeRestaurant.id}
          restaurantName={data.activeRestaurant.name}
          branchId={data.selectedBranchId}
          activeBranch={data.activeBranchObj}
          menuItems={data.menuItems as any}
          pendingOrderIds={orderMenu.pendingOrderIds}
          failedOrderErrors={orderMenu.failedOrderErrors}
          userRole={userRole}
          language={portalLang}
          onAcceptOrder={orderMenu.handleAcceptOrder}
          onRejectOrder={orderMenu.handleRejectOrder}
          onUpdateStatus={orderMenu.handleAdvanceKitchenStatus}
          onDelayOrder={orderMenu.handleDelayOrder}
          onOpenOrder={acknowledgeOrder}
          onSetBusyMode={orderMenu.handleSetBusyMode}
          onMenuUpdated={data.loadRestaurantWorkspace}
        />
      )}

      {activeTab === 'menu' && (
        <MenuManager
          items={data.menuItems}
          categories={data.categories}
          branchId={data.selectedBranchId || data.branches[0]?.id}
          pricesConfirmedAt={data.activeBranchObj?.pricesConfirmedAt}
          onMenuReload={() => data.loadTab('menu', true)}
          onAddNewDish={onAddNewDish}
          onEditDish={onEditDish}
          onArchiveDish={orderMenu.handleArchiveDish}
          onToggleAvailability={orderMenu.handleToggleAvailability}
          onBulkSetAvailability={orderMenu.handleBulkSetAvailability}
          onVerifyFullMenu={orderMenu.handleVerifyFullMenu}
          onVerifySingleDish={orderMenu.handleVerifySingleDish}
          onOpenCategoriesManager={onOpenCategoriesManager}
          availabilityOnly={userRole === 'CHEF'}
          language={language as any}
        />
      )}

      {activeTab === 'earnings' && allowedTabs.includes('earnings') && (
        <EarningsOverview
          restaurantId={data.activeRestaurant.id}
          summary={data.financialSummary}
          transactions={data.earningsTransactions}
          settlements={data.settlements}
          payouts={data.payouts}
          destinations={data.payoutDestinations}
          refunds={data.refundRequests}
          disputes={data.financialDisputes}
          userRole={userRole}
          onRefresh={data.loadRestaurantWorkspace}
          onDateFilterChange={data.handleFinanceDateFilterChange}
          language={language as any}
        />
      )}

      {activeTab === 'more' && (
        <PortalMoreHub
          allowedTabs={allowedTabs}
          userRole={userRole}
          portalSimpleMode={Boolean(data.portalSimpleMode)}
          onToggleSimpleMode={onToggleSimpleMode}
          onSelectTab={onSelectTab}
          reservationsBadge={Number(data.tabCounts?.pendingReservations ?? 0)}
          customMealsBadge={Number(data.tabCounts?.openCustomMeals ?? 0)}
          reviewsCount={Number(data.tabCounts?.reviewsCount ?? 0)}
          language={portalLang}
        />
      )}

      {activeTab === 'custom-meals' && (
        <View style={{ flex: 1 }}>
          {data.requestLoadError && (
            <Text accessibilityRole="alert" style={{ color: colors.danger, padding: 12 }}>
              {data.requestLoadError}
            </Text>
          )}
          <CustomMealQuotesPanel
            requests={data.customMealInvitations.map((inv: any) => ({
              ...inv.request,
              status: inv.invitation.status === 'QUOTED' ? 'QUOTE_SUBMITTED' : inv.request.status,
            }))}
            onSubmitQuote={orderMenu.handleSubmitCustomQuote}
            onWithdrawQuote={orderMenu.handleWithdrawCustomQuote}
            language={language as any}
          />
        </View>
      )}

      {activeTab === 'reservations' && (
        <ReservationManager
          reservations={data.reservations}
          onUpdateStatus={org.handleUpdateReservationStatus}
          language={language as any}
        />
      )}

      {activeTab === 'offers' && allowedTabs.includes('offers') && (
        <RestaurantOffersPanel
          restaurantId={data.activeRestaurant.id}
          branches={data.branches}
          menuItems={data.menuItems as any}
        />
      )}

      {activeTab === 'reviews' && (
        <ReviewsPanel
          reviews={data.reviews}
          averageRating={data.ratingSummary?.average ?? data.activeRestaurant.rating ?? 0}
          ratingSummary={data.ratingSummary}
          onRespondToReview={org.handleRespondToReview}
          language={language as any}
        />
      )}

      {activeTab === 'analytics' && (
        <AnalyticsPanel
          data={data.discoveryAnalytics}
          restaurantId={data.activeRestaurant.id}
          branchId={data.selectedBranchId}
          orders={data.domainOrders}
          payments={data.payments}
          menuItems={data.menuItems}
          branches={data.branches}
          financialSummary={data.financialSummary}
          language={language as any}
        />
      )}

      {activeTab === 'staff' && allowedTabs.includes('staff') && (
        <StaffManager
          staffList={data.staffList}
          currentUserId={authUserId}
          userRole={userRole}
          onInviteStaff={org.handleInviteStaff}
          onChangeRole={org.handleChangeStaffRole}
          onDeactivateStaff={org.handleDeactivateStaff}
          language={language as any}
        />
      )}

      {activeTab === 'settings' && (
        <RestaurantSettings
          restaurant={data.activeRestaurant}
          branches={data.branches}
          selectedBranchId={data.selectedBranchId}
          onSaveProfile={org.handleSaveProfile}
          onUpdateOperatingStatus={org.handleUpdateOperatingStatus}
          onBranchUpdated={data.loadRestaurantWorkspace}
          language={language as any}
        />
      )}

      {activeTab === 'help' && (
        <PortalHelpPanel language={portalLang} onOpenHelpCenter={onOpenHelpCenter} />
      )}
    </View>
  );
};
