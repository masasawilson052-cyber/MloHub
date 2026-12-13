import { useState, useCallback, useRef } from 'react';
import {
  MenuItem,
  MenuCategory,
  Reservation,
  Payment,
  Review,
  MerchantSettlement,
  MerchantPayout,
  MerchantPayoutDestination,
  RefundRequest,
  FinancialDispute,
  RestaurantFinancialSummary,
  ServerEarningsRow,
  RestaurantGrowthPlan,
} from '../../types/domain';
import { StaffMember } from '../../components/restaurant';
import {
  MenuRepository,
  ReservationRepository,
  PaymentRepository,
  ReviewRepository,
  RestaurantMemberRepository,
  CustomMealRepository,
  SettlementsRepository,
  PayoutsRepository,
  RefundsRepository,
  DisputesRepository,
  FinancialLedgerRepository,
  GrowthRepository,
} from '../../repositories';

export type LazyPortalTab =
  | 'menu'
  | 'reviews'
  | 'earnings'
  | 'staff'
  | 'reservations'
  | 'custom-meals'
  | 'analytics'
  | 'growth';

export const TAB_CACHE_STALE_MS = 5 * 60 * 1000; // 5 minutes

export function usePortalLazyTabs(restaurantId: string, getBranchId: () => string) {
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [branchPrices, setBranchPrices] = useState<{ branchId: string; menuItemId: string; priceTzs: number }[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [customMealInvitations, setCustomMealInvitations] = useState<any[]>([]);
  const [requestLoadError, setRequestLoadError] = useState<string | null>(null);
  const [financialSummary, setFinancialSummary] = useState<RestaurantFinancialSummary | undefined>(undefined);
  const [serverEarningsRows, setServerEarningsRows] = useState<ServerEarningsRow[]>([]);
  const [settlements, setSettlements] = useState<MerchantSettlement[]>([]);
  const [payouts, setPayouts] = useState<MerchantPayout[]>([]);
  const [payoutDestinations, setPayoutDestinations] = useState<MerchantPayoutDestination[]>([]);
  const [refundRequests, setRefundRequests] = useState<RefundRequest[]>([]);
  const [financialDisputes, setFinancialDisputes] = useState<FinancialDispute[]>([]);
  const [growthPlan, setGrowthPlan] = useState<RestaurantGrowthPlan | null>(null);
  const [loadingTab, setLoadingTab] = useState<LazyPortalTab | null>(null);

  const loadedAtRef = useRef<Partial<Record<LazyPortalTab, number>>>({});
  const inFlightRef = useRef<Set<LazyPortalTab>>(new Set());

  const isTabFresh = useCallback((tab: LazyPortalTab): boolean => {
    const ts = loadedAtRef.current[tab];
    return typeof ts === 'number' && Date.now() - ts < TAB_CACHE_STALE_MS;
  }, []);

  const invalidateTab = useCallback((tab: LazyPortalTab) => {
    delete loadedAtRef.current[tab];
  }, []);

  const loadTab = useCallback(
    async (tab: LazyPortalTab, force = false) => {
      if (!force && isTabFresh(tab)) return;
      if (inFlightRef.current.has(tab)) return;
      inFlightRef.current.add(tab);
      setLoadingTab(tab);

      try {
        if (tab === 'menu') {
          const [cats, items] = await Promise.all([
            MenuRepository.listCategories(restaurantId).catch(() => []),
            MenuRepository.listItems(restaurantId).catch(() => []),
          ]);
          setCategories(cats);
          setMenuItems(items);
          const bId = getBranchId();
          if (bId) {
            const prices = await MenuRepository.listBranchPrices(bId).catch(() => []);
            setBranchPrices(prices);
          }
        } else if (tab === 'reviews') {
          const rev = await ReviewRepository.listForRestaurant(restaurantId).catch(() => []);
          setReviews(rev);
        } else if (tab === 'earnings') {
          const [summary, setts, pays, dests, refs, disps, rows] = await Promise.all([
            PayoutsRepository.getFinancialSummary(restaurantId).catch(() => undefined),
            SettlementsRepository.listByRestaurant(restaurantId).catch(() => []),
            PayoutsRepository.listPayoutsByRestaurant(restaurantId).catch(() => []),
            PayoutsRepository.listDestinations(restaurantId).catch(() => []),
            RefundsRepository.listByRestaurant(restaurantId).catch(() => []),
            DisputesRepository.listByRestaurant(restaurantId).catch(() => []),
            FinancialLedgerRepository.getEarningsRows(restaurantId).catch(() => []),
          ]);
          if (summary) setFinancialSummary(summary);
          setSettlements(setts);
          setPayouts(pays);
          setPayoutDestinations(dests);
          setRefundRequests(refs);
          setFinancialDisputes(disps);
          setServerEarningsRows(rows || []);
        } else if (tab === 'staff') {
          const staff = await RestaurantMemberRepository.listByRestaurant(restaurantId).catch(() => []);
          setStaffList(staff);
        } else if (tab === 'reservations') {
          const res = await ReservationRepository.listByRestaurant(restaurantId).catch(() => []);
          setReservations(res);
        } else if (tab === 'custom-meals') {
          try {
            const items = await CustomMealRepository.listInvitedRequestsForRestaurant(restaurantId);
            setRequestLoadError(null);
            setCustomMealInvitations(items || []);
          } catch (err: any) {
            setRequestLoadError(err?.message || 'Could not load food requests. Refresh to retry.');
          }
        } else if (tab === 'analytics') {
          const [pays, summary, items] = await Promise.all([
            PaymentRepository.listByRestaurant(restaurantId).catch(() => []),
            PayoutsRepository.getFinancialSummary(restaurantId).catch(() => undefined),
            isTabFresh('menu') ? Promise.resolve(null) : MenuRepository.listItems(restaurantId).catch(() => []),
          ]);
          setPayments(pays);
          if (summary) setFinancialSummary(summary);
          if (items !== null) setMenuItems(items);
        } else if (tab === 'growth') {
          const plan = await GrowthRepository.getRestaurantGrowthTasks(restaurantId).catch(() => null);
          setGrowthPlan(plan);
        }
        loadedAtRef.current[tab] = Date.now();
      } finally {
        inFlightRef.current.delete(tab);
        setLoadingTab((prev) => (prev === tab ? null : prev));
      }
    },
    [restaurantId, getBranchId, isTabFresh]
  );

  return {
    menuItems,
    setMenuItems,
    categories,
    branchPrices,
    reservations,
    payments,
    reviews,
    staffList,
    customMealInvitations,
    requestLoadError,
    financialSummary,
    setFinancialSummary,
    serverEarningsRows,
    setServerEarningsRows,
    settlements,
    payouts,
    payoutDestinations,
    setPayoutDestinations,
    refundRequests,
    financialDisputes,
    growthPlan,
    loadingTab,
    loadTab,
    invalidateTab,
    isTabFresh,
  };
}
