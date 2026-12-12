import { useState, useEffect, useMemo, useCallback } from 'react';
import { RestaurantEntity } from '../../db/types';
import {
  Order,
  MenuItem,
  MenuCategory,
  Reservation,
  RestaurantBranch,
  Payment,
  Review,
  MerchantSettlement,
  MerchantPayout,
  MerchantPayoutDestination,
  RefundRequest,
  FinancialDispute,
  RestaurantFinancialSummary,
  RestaurantDailyPerformance,
  ServerEarningsRow,
  RestaurantLaunchReadiness,
  RestaurantGrowthPlan,
} from '../../types/domain';
import { StaffMember } from '../../components/restaurant';
import { runtimeConfig } from '../../lib/runtimeConfig';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  RestaurantRepository,
  BranchRepository,
  MenuRepository,
  OrderRepository,
  ReservationRepository,
  PaymentRepository,
  ReviewRepository,
  RestaurantMemberRepository,
  CustomMealRepository,
  BranchOperationsRepository,
  SettlementsRepository,
  PayoutsRepository,
  RefundsRepository,
  DisputesRepository,
  FinancialLedgerRepository,
  GrowthRepository,
} from '../../repositories';
import {
  mapDomainRestaurantToEntity,
  buildPortalAlerts,
  buildDashboardMetrics,
  buildEarningsTransactions,
  buildDiscoveryAnalytics,
} from './portalDerivedMetrics';

export function usePortalData(initialRestaurant: RestaurantEntity, language: string) {
  const [activeRestaurant, setActiveRestaurant] = useState<RestaurantEntity>(initialRestaurant);
  const [branches, setBranches] = useState<RestaurantBranch[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [domainOrders, setDomainOrders] = useState<Order[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [customMealInvitations, setCustomMealInvitations] = useState<any[]>([]);
  const [branchPrices, setBranchPrices] = useState<{ branchId: string; menuItemId: string; priceTzs: number }[]>([]);
  const [financialSummary, setFinancialSummary] = useState<RestaurantFinancialSummary | undefined>(undefined);
  const [dailyPerformance, setDailyPerformance] = useState<RestaurantDailyPerformance | null>(null);
  const [serverEarningsRows, setServerEarningsRows] = useState<ServerEarningsRow[]>([]);
  const [settlements, setSettlements] = useState<MerchantSettlement[]>([]);
  const [payouts, setPayouts] = useState<MerchantPayout[]>([]);
  const [payoutDestinations, setPayoutDestinations] = useState<MerchantPayoutDestination[]>([]);
  const [refundRequests, setRefundRequests] = useState<RefundRequest[]>([]);
  const [financialDisputes, setFinancialDisputes] = useState<FinancialDispute[]>([]);
  const [workspaceLoadError, setWorkspaceLoadError] = useState<string | null>(null);
  const [requestLoadError, setRequestLoadError] = useState<string | null>(null);
  const [hasConfiguredHoursState, setHasConfiguredHoursState] = useState(false);
  const [launchReadiness, setLaunchReadiness] = useState<RestaurantLaunchReadiness | null>(null);
  const [launchReadinessLoading, setLaunchReadinessLoading] = useState(false);
  const [growthPlan, setGrowthPlan] = useState<RestaurantGrowthPlan | null>(null);

  const refreshLaunchReadiness = useCallback(async () => {
    setLaunchReadinessLoading(true);
    try {
      const readiness = await RestaurantRepository.getLaunchReadiness(activeRestaurant.id);
      setLaunchReadiness(readiness);
    } catch {
      setLaunchReadiness(null);
    } finally {
      setLaunchReadinessLoading(false);
    }
  }, [activeRestaurant.id]);

  const loadRestaurantWorkspace = useCallback(async () => {
    try {
      setWorkspaceLoadError(null);
      if (runtimeConfig.allowLocalDataFallbacks && !isSupabaseConfigured()) {
        const { DemoAuthAdapter } = require('../../services/demo/DemoAuthAdapter');
        const dbRest = DemoAuthAdapter.resolveActiveRestaurant(activeRestaurant.id);
        if (dbRest) setActiveRestaurant(dbRest);
        const restBranches = (dbRest as any)?.branches || [];
        setBranches(restBranches);
        if (restBranches.length > 0 && !selectedBranchId) setSelectedBranchId(restBranches[0].id);
        setMenuItems((dbRest?.menu || []) as any);
        const [localSummary, localDests] = await Promise.all([
          PayoutsRepository.getFinancialSummary(activeRestaurant.id).catch(() => undefined),
          PayoutsRepository.listDestinations(activeRestaurant.id).catch(() => []),
        ]);
        if (localSummary) setFinancialSummary(localSummary);
        setPayoutDestinations(localDests);
        return;
      }

      const [
        fetchedRest,
        fetchedBranches,
        fetchedCategories,
        fetchedItems,
        fetchedOrders,
        fetchedReservations,
        fetchedPayments,
        fetchedReviews,
        fetchedStaff,
        fetchedCustomMeals,
        fetchedSummary,
        fetchedSettlements,
        fetchedPayouts,
        fetchedDestinations,
        fetchedRefunds,
        fetchedDisputes,
        fetchedDailyPerf,
        fetchedEarningsRows,
        fetchedGrowthPlan,
      ] = await Promise.all([
        RestaurantRepository.getById(activeRestaurant.id).catch(() => null),
        BranchRepository.listByRestaurant(activeRestaurant.id).catch(() => []),
        MenuRepository.listCategories(activeRestaurant.id).catch(() => []),
        MenuRepository.listItems(activeRestaurant.id).catch(() => []),
        OrderRepository.listOrdersForRestaurant(activeRestaurant.id).catch(() => null),
        ReservationRepository.listByRestaurant(activeRestaurant.id).catch(() => []),
        PaymentRepository.listByRestaurant(activeRestaurant.id).catch(() => []),
        ReviewRepository.listForRestaurant(activeRestaurant.id).catch(() => []),
        RestaurantMemberRepository.listByRestaurant(activeRestaurant.id).catch(() => []),
        CustomMealRepository.listInvitedRequestsForRestaurant(activeRestaurant.id)
          .then((items) => {
            setRequestLoadError(null);
            return items;
          })
          .catch((error) => {
            setRequestLoadError(error.message || 'Could not load food requests. Refresh to retry.');
            return null;
          }),
        PayoutsRepository.getFinancialSummary(activeRestaurant.id).catch(() => undefined),
        SettlementsRepository.listByRestaurant(activeRestaurant.id).catch(() => []),
        PayoutsRepository.listPayoutsByRestaurant(activeRestaurant.id).catch(() => []),
        PayoutsRepository.listDestinations(activeRestaurant.id).catch(() => []),
        RefundsRepository.listByRestaurant(activeRestaurant.id).catch(() => []),
        DisputesRepository.listByRestaurant(activeRestaurant.id).catch(() => []),
        FinancialLedgerRepository.getDailyPerformance(activeRestaurant.id).catch(() => null),
        FinancialLedgerRepository.getEarningsRows(activeRestaurant.id).catch(() => []),
        GrowthRepository.getRestaurantGrowthTasks(activeRestaurant.id).catch(() => null),
      ]);

      if (fetchedRest) {
        const fallbackPhone = fetchedRest.phone || fetchedRest.payoutPhoneNumber || fetchedBranches[0]?.phone || '';
        setActiveRestaurant(mapDomainRestaurantToEntity({ ...fetchedRest, phone: fallbackPhone }));
      }
      setBranches(fetchedBranches);
      if (fetchedBranches.length > 0 && !selectedBranchId) setSelectedBranchId(fetchedBranches[0].id);
      setCategories(fetchedCategories);
      setMenuItems(fetchedItems);
      if (fetchedOrders !== null) setDomainOrders(fetchedOrders);
      setReservations(fetchedReservations);
      setPayments(fetchedPayments);
      setReviews(fetchedReviews);
      setStaffList(fetchedStaff);
      if (fetchedCustomMeals) setCustomMealInvitations(fetchedCustomMeals);
      if (fetchedSummary) setFinancialSummary(fetchedSummary);
      setSettlements(fetchedSettlements);
      setPayouts(fetchedPayouts);
      setPayoutDestinations(fetchedDestinations);
      setRefundRequests(fetchedRefunds);
      setFinancialDisputes(fetchedDisputes);
      setDailyPerformance(fetchedDailyPerf ?? null);
      setServerEarningsRows(fetchedEarningsRows || []);
      setGrowthPlan(fetchedGrowthPlan ?? null);

      if (selectedBranchId || fetchedBranches.length > 0) {
        const branchToQuery = selectedBranchId || fetchedBranches[0].id;
        const prices = await MenuRepository.listBranchPrices(branchToQuery).catch(() => []);
        setBranchPrices(prices);
      }

      let branchHoursConfigured = fetchedBranches.some(
        (b: any) => b.openingHours && Object.keys(b.openingHours).length > 0
      );
      if (!branchHoursConfigured && fetchedBranches.length > 0) {
        try {
          const hoursResults = await Promise.all(
            fetchedBranches.map((b) => BranchOperationsRepository.getOperatingHours(b.id).catch(() => []))
          );
          branchHoursConfigured = hoursResults.some((h) => h && h.length > 0);
        } catch {
          // ignore
        }
      }
      setHasConfiguredHoursState(branchHoursConfigured);
      refreshLaunchReadiness().catch(() => {});
    } catch (err: any) {
      console.warn('[RestaurantPortal] Error loading workspace:', err);
      setWorkspaceLoadError(err?.message || 'Unable to sync workspace data. Tap Retry to reload.');
    }
  }, [activeRestaurant.id, selectedBranchId, refreshLaunchReadiness]);

  useEffect(() => {
    loadRestaurantWorkspace();
    refreshLaunchReadiness();
  }, [loadRestaurantWorkspace, refreshLaunchReadiness]);

  const handleFinanceDateFilterChange = useCallback(
    async (_preset: any, from?: string, to?: string) => {
      try {
        const [updatedSummary, updatedRows] = await Promise.all([
          PayoutsRepository.getFinancialSummary(activeRestaurant.id, from, to),
          FinancialLedgerRepository.getEarningsRows(activeRestaurant.id, from, to),
        ]);
        setFinancialSummary(updatedSummary);
        setServerEarningsRows(updatedRows || []);
      } catch (e) {
        console.warn('[RestaurantPortal] Financial date filter warning:', e);
      }
    },
    [activeRestaurant.id]
  );

  const activeBranchObj = useMemo(
    () => branches.find((b) => b.id === selectedBranchId) || branches[0] || null,
    [branches, selectedBranchId]
  );
  const pendingOrders = useMemo(() => domainOrders.filter((o) => o.status === 'PENDING'), [domainOrders]);
  const kitchenOrders = useMemo(
    () => domainOrders.filter((o) => o.status === 'ACCEPTED' || o.status === 'PREPARING' || o.status === 'READY'),
    [domainOrders]
  );

  const alerts = useMemo(
    () => buildPortalAlerts({ pendingOrders, domainOrders, menuItems, reservations, language }),
    [pendingOrders, domainOrders, menuItems, reservations, language]
  );
  const metrics = useMemo(
    () =>
      buildDashboardMetrics({
        domainOrders,
        pendingCount: pendingOrders.length,
        menuItems,
        reservations,
        reviews,
        activeRestaurant,
        dailyPerformance,
      }),
    [domainOrders, pendingOrders.length, menuItems, reservations, reviews, activeRestaurant, dailyPerformance]
  );
  const earningsTransactions = useMemo(
    () => buildEarningsTransactions(serverEarningsRows, activeRestaurant),
    [serverEarningsRows, activeRestaurant]
  );
  const discoveryAnalytics = useMemo(
    () => buildDiscoveryAnalytics(menuItems, domainOrders),
    [menuItems, domainOrders]
  );

  const hasActiveBranch = branches.some((b) => b.isActive);
  const hasValidMenuItem = menuItems.some(
    (m: any) => ((m.basePrice && m.basePrice > 0) || (m.priceTzs && m.priceTzs > 0)) && (m.isAvailable ?? true)
  );
  const hasConfiguredHours =
    hasConfiguredHoursState ||
    branches.some((b: any) => b.openingHours && Object.keys(b.openingHours).length > 0);
  const isPublishPrerequisitesMet =
    launchReadiness?.canSubmitForReview === true || (hasActiveBranch && hasValidMenuItem && hasConfiguredHours);
  const isAllSetupCompleted =
    activeRestaurant.isPublished === true ||
    [true, hasActiveBranch, hasConfiguredHours, hasValidMenuItem, activeRestaurant.isPublished].every(Boolean);

  return {
    activeRestaurant,
    setActiveRestaurant,
    branches,
    selectedBranchId,
    setSelectedBranchId,
    activeBranchObj,
    menuItems,
    categories,
    domainOrders,
    pendingOrders,
    kitchenOrders,
    reservations,
    payments,
    reviews,
    staffList,
    customMealInvitations,
    branchPrices,
    financialSummary,
    dailyPerformance,
    settlements,
    payouts,
    payoutDestinations,
    refundRequests,
    financialDisputes,
    workspaceLoadError,
    requestLoadError,
    launchReadiness,
    setLaunchReadiness,
    launchReadinessLoading,
    growthPlan,
    hasActiveBranch,
    hasValidMenuItem,
    hasConfiguredHours,
    isPublishPrerequisitesMet,
    isAllSetupCompleted,
    alerts,
    metrics,
    earningsTransactions,
    discoveryAnalytics,
    loadRestaurantWorkspace,
    refreshLaunchReadiness,
    handleFinanceDateFilterChange,
  };
}
