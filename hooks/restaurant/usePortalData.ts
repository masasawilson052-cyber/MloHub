import { log } from '../../lib/log';
import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { RestaurantEntity } from '../../types/entities';
import {
  Order,
  PortalRatingSummary,
  PortalVerificationSummary,
  RestaurantDailyPerformance,
  RestaurantLaunchReadiness,
} from '../../types/domain';
import { runtimeConfig } from '../../lib/runtimeConfig';
import { applyPendingOtaIfSafe, setKitchenOpenOrderCount } from '../../lib/otaUpdates';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  RestaurantRepository,
  PayoutsRepository,
  FinancialLedgerRepository,
} from '../../repositories';
import {
  PortalWorkspaceRepository,
  PortalBranchSummary,
  PortalWorkspaceCounts,
  mergeOrdersByUpdatedAt,
} from '../../repositories/portalWorkspace.repository';
import {
  buildPortalAlerts,
  buildDashboardMetrics,
  buildEarningsTransactions,
  buildDiscoveryAnalytics,
} from './portalDerivedMetrics';
import { usePortalLazyTabs, LazyPortalTab } from './usePortalLazyTabs';

const EMPTY_COUNTS: PortalWorkspaceCounts = {
  pendingOrders: 0,
  kitchenOrders: 0,
  activeOrders: 0,
  menuItems: 0,
  pendingReservations: 0,
  openCustomMeals: 0,
  reviewsCount: 0,
  staffCount: 0,
  openDisputesCount: 0,
  onlineDevicesCount: 0,
};

export function usePortalData(initialRestaurant: RestaurantEntity, language: string) {
  const [activeRestaurant, setActiveRestaurant] = useState<RestaurantEntity>(initialRestaurant);
  const [branches, setBranches] = useState<PortalBranchSummary[]>([]);
  const [selectedBranchId, setSelectedBranchIdState] = useState<string>('');
  const [domainOrders, setDomainOrders] = useState<Order[]>([]);
  const [dailyPerformance, setDailyPerformance] = useState<RestaurantDailyPerformance | null>(null);
  const [ratingSummary, setRatingSummary] = useState<PortalRatingSummary | null>(null);
  const [verificationSummary, setVerificationSummary] = useState<PortalVerificationSummary | null>(null);
  const [tabCounts, setTabCounts] = useState<PortalWorkspaceCounts>(EMPTY_COUNTS);
  const [workspaceLoadError, setWorkspaceLoadError] = useState<string | null>(null);
  const [isWorkspaceLoading, setIsWorkspaceLoading] = useState<boolean>(true);
  const [hasConfiguredHoursState, setHasConfiguredHoursState] = useState(false);
  const [launchReadiness, setLaunchReadiness] = useState<RestaurantLaunchReadiness | null>(null);
  const [launchReadinessLoading, setLaunchReadinessLoading] = useState(false);
  const [portalSimpleMode, setPortalSimpleModeState] = useState<boolean>(false);
  const [simpleModeDefaultReason, setSimpleModeDefaultReason] = useState<string | null>(null);
  const simpleModeUserToggledRef = useRef<boolean>(false);

  const selectedBranchIdRef = useRef<string>('');
  const lastUpdatedAtRef = useRef<string | null>(null);
  const initializedRef = useRef<boolean>(false);

  const getBranchId = useCallback(() => selectedBranchIdRef.current, []);
  const lazy = usePortalLazyTabs(activeRestaurant.id, getBranchId);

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

  /**
   * Single-RPC workspace load (Prompt P3-1): fetches restaurant & branch basics,
   * today's summary, tab counts, and active orders only — zero lazy-tab queries on open.
   */
  const loadRestaurantWorkspace = useCallback(
    async (branchOverride?: string) => {
      const targetBranch = branchOverride !== undefined ? branchOverride : selectedBranchIdRef.current;
      try {
        setWorkspaceLoadError(null);
        if ((process.env.EXPO_PUBLIC_APP_ENV === 'demo' || process.env.EXPO_PUBLIC_APP_ENV === 'test') && runtimeConfig.allowLocalDataFallbacks && !isSupabaseConfigured()) {
          const { DemoAuthAdapter } = require('../../services/demo/DemoAuthAdapter');
          const dbRest = DemoAuthAdapter.resolveActiveRestaurant(activeRestaurant.id);
          if (dbRest) setActiveRestaurant(dbRest);
          const restBranches = (dbRest as any)?.branches || [];
          setBranches(restBranches);
          if (restBranches.length > 0 && !selectedBranchIdRef.current) {
            selectedBranchIdRef.current = restBranches[0].id;
            setSelectedBranchIdState(restBranches[0].id);
          }
          lazy.setMenuItems((dbRest?.menu || []) as any);
          const [localSummary, localDests] = await Promise.all([
            PayoutsRepository.getFinancialSummary(activeRestaurant.id).catch(() => undefined),
            PayoutsRepository.listDestinations(activeRestaurant.id).catch(() => []),
          ]);
          if (localSummary) lazy.setFinancialSummary(localSummary);
          lazy.setPayoutDestinations(localDests);
          return;
        }

        const ws = await PortalWorkspaceRepository.getWorkspace(
          activeRestaurant.id,
          targetBranch || null
        );

        const primaryPhone = ws.branches[0]?.phone || activeRestaurant.phone || '';
        setActiveRestaurant((prev) => ({
          ...prev,
          id: ws.restaurant.id,
          name: ws.restaurant.name || prev.name,
          cuisine: ws.restaurant.cuisineType || prev.cuisine,
          isOpen: ws.restaurant.isOpen,
          isPublished: ws.restaurant.isPublished,
          isVerified: ws.restaurant.isVerified,
          launchStatus: (ws.restaurant.launchStatus as any) || prev.launchStatus,
          rating: ws.restaurant.rating ?? prev.rating,
          reviewsCount: ws.restaurant.reviewsCount,
          neighborhood: ws.restaurant.neighborhood || prev.neighborhood,
          coverImageUrl: ws.restaurant.coverImageUrl || prev.coverImageUrl,
          logoUrl: ws.restaurant.logoUrl || prev.logoUrl,
          phone: primaryPhone,
        }));
        setBranches(ws.branches);
        setTabCounts(ws.counts);
        setDomainOrders(ws.activeOrders);
        const openCount = (ws.counts?.pendingOrders || 0) + (ws.counts?.kitchenOrders || 0);
        setKitchenOpenOrderCount(openCount);
        if (openCount === 0) {
          void applyPendingOtaIfSafe();
        }
        setDailyPerformance(ws.todaySummary);
        setRatingSummary(ws.ratingSummary);
        setVerificationSummary(ws.verificationSummary);
        lastUpdatedAtRef.current = ws.lastUpdatedAt;
        if (!simpleModeUserToggledRef.current) {
          setPortalSimpleModeState(Boolean(ws.restaurant.portalSimpleMode));
          setSimpleModeDefaultReason(ws.restaurant.simpleModeDefaultReason ?? null);
        }

        // Pick default branch on first open WITHOUT triggering a second workspace load
        if (ws.branches.length > 0 && branchOverride === undefined && !selectedBranchIdRef.current) {
          const firstId = ws.branches[0].id;
          selectedBranchIdRef.current = firstId;
          setSelectedBranchIdState(firstId);
        }

        const hoursConfigured = ws.branches.some(
          (b) => b.openingHours && Object.keys(b.openingHours).length > 0
        );
        setHasConfiguredHoursState(hoursConfigured);
      } catch (err: any) {
        log.warn('[RestaurantPortal] Error loading workspace:', err);
        setWorkspaceLoadError(err?.message || 'Unable to sync workspace data. Tap Retry to reload.');
      } finally {
        setIsWorkspaceLoading(false);
      }
    },
    [activeRestaurant.id]
  );

  // Opening load: runs exactly once per restaurant (no double load when default branch resolves)
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    void loadRestaurantWorkspace();
    if (!activeRestaurant.isPublished) {
      void refreshLaunchReadiness();
    }
  }, [loadRestaurantWorkspace, refreshLaunchReadiness, activeRestaurant.isPublished]);

  // Explicit branch switch ('' = All branches for OWNER)
  const setSelectedBranchId = useCallback(
    (nextBranchId: string) => {
      if (nextBranchId === selectedBranchIdRef.current) return;
      selectedBranchIdRef.current = nextBranchId;
      setSelectedBranchIdState(nextBranchId);
      void loadRestaurantWorkspace(nextBranchId);
    },
    [loadRestaurantWorkspace]
  );

  /**
   * Live single-order delta update (< 10 KB): fetches only the changed order via
   * get_portal_order(p_order_id) and merges it in place, ignoring stale updated_at.
   */
  const applySingleOrderDelta = useCallback(async (orderId: string) => {
    if (!orderId) return;
    try {
      const fresh = await PortalWorkspaceRepository.getOrder(orderId);
      if (!fresh) return;
      const scopedBranch = selectedBranchIdRef.current;
      if (scopedBranch && fresh.branchId && fresh.branchId !== scopedBranch) {
        return;
      }
      setDomainOrders((prev) => mergeOrdersByUpdatedAt(prev, [fresh]));
      if (fresh.updatedAt && (!lastUpdatedAtRef.current || fresh.updatedAt > lastUpdatedAtRef.current)) {
        lastUpdatedAtRef.current = fresh.updatedAt;
      }
    } catch {
      // Keep current list intact; fallback poller / reconnect sync will catch up
    }
  }, []);

  /**
   * Reconnect & fallback delta sync: fetches only active orders updated since lastUpdatedAt.
   */
  const syncActiveOrdersSince = useCallback(async () => {
    if (!isSupabaseConfigured()) return;
    const { orders, lastUpdatedAt } = await PortalWorkspaceRepository.getOrdersSince(
      activeRestaurant.id,
      lastUpdatedAtRef.current,
      selectedBranchIdRef.current || null
    );
    if (orders.length > 0) {
      setDomainOrders((prev) => mergeOrdersByUpdatedAt(prev, orders));
    }
    if (lastUpdatedAt) {
      lastUpdatedAtRef.current = lastUpdatedAt;
    }
  }, [activeRestaurant.id]);

  const handleFinanceDateFilterChange = useCallback(
    async (_preset: any, from?: string, to?: string) => {
      try {
        const [updatedSummary, updatedRows] = await Promise.all([
          PayoutsRepository.getFinancialSummary(activeRestaurant.id, from, to),
          FinancialLedgerRepository.getEarningsRows(activeRestaurant.id, from, to),
        ]);
        lazy.setFinancialSummary(updatedSummary);
        lazy.setServerEarningsRows(updatedRows || []);
      } catch (e) {
        log.warn('[RestaurantPortal] Financial date filter warning:', e);
      }
    },
    [activeRestaurant.id, lazy]
  );

  const activeBranchObj = useMemo(
    () => branches.find((b) => b.id === selectedBranchId) || branches[0] || null,
    [branches, selectedBranchId]
  );
  const kitchenOnline = useMemo(
    () => Boolean(activeBranchObj?.kitchenOnline || branches.some((b) => b.kitchenOnline)),
    [activeBranchObj, branches]
  );

  const pendingOrders = useMemo(() => domainOrders.filter((o) => o.status === 'PENDING'), [domainOrders]);
  const kitchenOrders = useMemo(
    () => domainOrders.filter((o) => o.status === 'ACCEPTED' || o.status === 'PREPARING' || o.status === 'READY'),
    [domainOrders]
  );

  const alerts = useMemo(
    () =>
      buildPortalAlerts({
        pendingOrders,
        domainOrders,
        menuItems: lazy.menuItems,
        reservations: lazy.reservations,
        language,
      }),
    [pendingOrders, domainOrders, lazy.menuItems, lazy.reservations, language]
  );
  const metrics = useMemo(
    () =>
      buildDashboardMetrics({
        domainOrders,
        pendingCount: pendingOrders.length,
        menuItems: lazy.menuItems,
        reservations: lazy.reservations,
        reviews: lazy.reviews,
        activeRestaurant,
        dailyPerformance,
      }),
    [domainOrders, pendingOrders.length, lazy.menuItems, lazy.reservations, lazy.reviews, activeRestaurant, dailyPerformance]
  );
  const earningsTransactions = useMemo(
    () => buildEarningsTransactions(lazy.serverEarningsRows, activeRestaurant),
    [lazy.serverEarningsRows, activeRestaurant]
  );
  const discoveryAnalytics = useMemo(
    () => buildDiscoveryAnalytics(lazy.menuItems, domainOrders),
    [lazy.menuItems, domainOrders]
  );

  const hasActiveBranch = branches.some((b) => b.isActive);
  const hasValidMenuItem = tabCounts.menuItems > 0 || lazy.menuItems.some(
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
    kitchenOnline,
    tabCounts,
    isWorkspaceLoading,
    menuItems: lazy.menuItems,
    categories: lazy.categories,
    domainOrders,
    pendingOrders,
    kitchenOrders,
    reservations: lazy.reservations,
    payments: lazy.payments,
    reviews: lazy.reviews,
    staffList: lazy.staffList,
    customMealInvitations: lazy.customMealInvitations,
    branchPrices: lazy.branchPrices,
    financialSummary: lazy.financialSummary,
    dailyPerformance,
    ratingSummary,
    verificationSummary,
    settlements: lazy.settlements,
    payouts: lazy.payouts,
    payoutDestinations: lazy.payoutDestinations,
    refundRequests: lazy.refundRequests,
    financialDisputes: lazy.financialDisputes,
    workspaceLoadError,
    requestLoadError: lazy.requestLoadError,
    launchReadiness,
    setLaunchReadiness,
    launchReadinessLoading,
    growthPlan: lazy.growthPlan,
    loadingTab: lazy.loadingTab,
    loadTab: lazy.loadTab as (tab: LazyPortalTab, force?: boolean) => Promise<void>,
    invalidateTab: lazy.invalidateTab as (tab: LazyPortalTab) => void,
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
    applySingleOrderDelta,
    syncActiveOrdersSince,
    refreshLaunchReadiness,
    handleFinanceDateFilterChange,
    portalSimpleMode,
    simpleModeDefaultReason,
    togglePortalSimpleMode: async (enabled: boolean) => {
      simpleModeUserToggledRef.current = true;
      setPortalSimpleModeState(enabled);
      try {
        await PortalWorkspaceRepository.setPortalSimpleMode(activeRestaurant.id, enabled);
      } catch (err) {
        log.warn('[RestaurantPortal] Failed to persist portal simple mode:', err);
      }
    },
  };
}
