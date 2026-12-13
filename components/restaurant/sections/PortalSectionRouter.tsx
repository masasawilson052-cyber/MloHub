import React from 'react';
import { View, Text, ScrollView } from 'react-native';
import { RestaurantRole } from '../../../types/auth';
import { MenuItem } from '../../../types/domain';
import { ThemeColors } from '../../../theme/palettes';
import {
  RestaurantTab,
  DashboardOverview,
  IncomingOrdersPanel,
  KitchenBoard,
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
import { PortalStyles } from './portalStyles';

interface Props {
  activeTab: RestaurantTab;
  allowedTabs: RestaurantTab[];
  userRole: RestaurantRole;
  authUserId: string;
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
}

export const PortalSectionRouter: React.FC<Props> = ({
  activeTab,
  allowedTabs,
  userRole,
  authUserId,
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
}) => (
  <View style={styles.tabContentArea}>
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

        {/* (a) Orders needing action now -> (b) Today summary -> (c) Quick actions */}
        <DashboardOverview
          restaurantName={data.activeRestaurant.name}
          metrics={data.metrics}
          dailyPerformance={data.dailyPerformance}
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

    {activeTab === 'orders' && (
      <IncomingOrdersPanel
        orders={data.domainOrders}
        restaurantId={data.activeRestaurant.id}
        branchId={data.selectedBranchId}
        usualPrepMinutes={data.activeBranchObj?.usualPrepMinutes ?? data.activeBranchObj?.basePrepMinutes ?? 20}
        busyDelayMinutes={data.activeBranchObj?.busyDelayMinutes ?? 0}
        kitchenStaffCanAccept={data.activeBranchObj?.kitchenStaffCanAccept !== false}
        pendingOrderIds={orderMenu.pendingOrderIds}
        failedOrderErrors={orderMenu.failedOrderErrors}
        onAcceptOrder={orderMenu.handleAcceptOrder}
        onRejectOrder={orderMenu.handleRejectOrder}
        onUpdateStatus={orderMenu.handleAdvanceKitchenStatus}
        onDelayOrder={orderMenu.handleDelayOrder}
        onOpenOrder={acknowledgeOrder}
        language={language as any}
        userRole={userRole}
      />
    )}

    {activeTab === 'kitchen' && (
      <KitchenBoard
        orders={data.domainOrders}
        restaurantName={data.activeRestaurant.name}
        activeBranch={data.activeBranchObj}
        pendingOrderIds={orderMenu.pendingOrderIds}
        failedOrderErrors={orderMenu.failedOrderErrors}
        userRole={userRole}
        onAdvanceStatus={orderMenu.handleAdvanceKitchenStatus}
        onAcceptOrder={orderMenu.handleAcceptOrder}
        onRejectOrder={orderMenu.handleRejectOrder}
        onDelayOrder={orderMenu.handleDelayOrder}
        onSetBusyMode={orderMenu.handleSetBusyMode}
        menuItems={data.menuItems as any}
        onMenuUpdated={data.loadRestaurantWorkspace}
        language={portalLang}
      />
    )}

    {activeTab === 'custom-meals' && (
      <View>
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

    {activeTab === 'menu' && (
      <MenuManager
        items={data.menuItems}
        categories={data.categories}
        onAddNewDish={onAddNewDish}
        onEditDish={onEditDish}
        onArchiveDish={orderMenu.handleArchiveDish}
        onToggleAvailability={orderMenu.handleToggleAvailability}
        onBulkSetAvailability={orderMenu.handleBulkSetAvailability}
        onVerifyFullMenu={orderMenu.handleVerifyFullMenu}
        onVerifySingleDish={orderMenu.handleVerifySingleDish}
        onOpenCategoriesManager={onOpenCategoriesManager}
        language={language as any}
      />
    )}

    {activeTab === 'reservations' && (
      <ReservationManager
        reservations={data.reservations}
        onUpdateStatus={org.handleUpdateReservationStatus}
        language={language as any}
      />
    )}

    {activeTab === 'reviews' && (
      <ReviewsPanel
        reviews={data.reviews}
        averageRating={data.activeRestaurant.rating || 0}
        onRespondToReview={org.handleRespondToReview}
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

    {activeTab === 'analytics' && (
      <AnalyticsPanel
        data={data.discoveryAnalytics}
        restaurantId={data.activeRestaurant.id}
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
  </View>
);
