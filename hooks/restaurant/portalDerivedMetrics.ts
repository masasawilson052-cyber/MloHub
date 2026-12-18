import { formatDateOnly } from '../../utils/format';
import { RestaurantEntity } from '../../types/entities';
import {
  Order,
  MenuItem,
  Reservation,
  Review,
  RestaurantDailyPerformance,
  ServerEarningsRow,
} from '../../types/domain';
import {
  DashboardMetrics,
  AttentionAlert,
  EarningsRecord,
  DiscoveryAnalyticsData,
} from '../../components/restaurant';
import { translate } from '../../i18n/translate';
import { serverNow } from '../../utils/eatTime';

export function mapDomainRestaurantToEntity(rest: any): RestaurantEntity {
  return {
    id: rest.id,
    ownerId: rest.ownerId || '',
    sellerTier: rest.sellerTier || 'BASIC_SELLER',
    name: rest.name,
    slug: rest.slug || rest.name.toLowerCase().replace(/\s+/g, '-'),
    cuisine: rest.cuisine || 'Local',
    description: rest.description,
    rating: Number(rest.rating) || 0,
    reviewsCount: rest.reviewsCount || 0,
    minPrice: rest.minPriceTzs ?? rest.minPrice ?? 0,
    maxPrice: rest.maxPriceTzs ?? rest.maxPrice ?? 0,
    address: rest.address || '',
    neighborhood: rest.neighborhood || '',
    regionCity: rest.regionCity || '',
    distanceKm: Number(rest.distanceKm) || 0,
    estimatedPrepTimeMinutes: rest.estimatedPrepTimeMinutes || 20,
    isOpen: rest.isOpen ?? false,
    isVerified: rest.isVerified ?? false,
    isPublished: rest.isPublished ?? false,
    isActive: rest.isActive ?? true,
    launchedAt: rest.launchedAt || rest.launched_at,
    newRestaurantFreeDays: rest.newRestaurantFreeDays || rest.new_restaurant_free_days || 30,
    verificationStatus: rest.verificationStatus || 'PENDING_VERIFICATION',
    launchStatus: rest.launchStatus || 'SETUP_REQUIRED',
    phone: rest.phone || rest.payoutPhoneNumber || rest.ownerPhone || '',
    payoutPhoneNumber: rest.payoutPhoneNumber || rest.phone || '',
    payoutProvider: rest.payoutProvider || 'M-Pesa',
    tinNumber: rest.tinNumber || '',
    businessLicenseNumber: rest.businessLicenseNumber || '',
    foodSpotPhotos: Array.isArray(rest.foodSpotPhotos)
      ? rest.foodSpotPhotos
      : rest.foodSpotPhotos
      ? [rest.foodSpotPhotos]
      : [],
    logoUrl: rest.logoUrl,
    coverImageUrl: rest.coverImageUrl,
    emoji: rest.emoji || '',
    specialty: rest.specialty || rest.cuisine || '',
    tags: rest.tags || [],
    menu: [],
    createdAt: rest.createdAt || new Date().toISOString(),
    updatedAt: rest.updatedAt || new Date().toISOString(),
  };
}

export function buildPortalAlerts(params: {
  pendingOrders: Order[];
  domainOrders: Order[];
  menuItems: MenuItem[];
  reservations: Reservation[];
  language: string;
}): AttentionAlert[] {
  const { pendingOrders, domainOrders, menuItems, reservations, language } = params;
  const list: AttentionAlert[] = [];

  const paidPendingOrders = pendingOrders.filter(
    (o) => o.paymentStatus === 'SUCCESS' || o.paymentStatus === 'PENDING_CASH'
  );
  if (paidPendingOrders.length > 0) {
    list.push({
      id: 'alert-paid-pending-orders',
      type: 'ORDER',
      severity: 'HIGH',
      priority: 1,
      title: translate("restaurant.portalDerivedMetrics.newPaidOrders", language),
      description:
        translate("restaurant.portalDerivedMetrics.youHavePaidOrder", language, { v0: paidPendingOrders.length }),
      actionLabel: translate("restaurant.portalDerivedMetrics.reviewOrders", language),
      targetTab: 'orders',
    });
  }

  const nowMs = serverNow();
  const lateKitchenOrders = domainOrders.filter((o) => {
    if (o.status !== 'ACCEPTED' && o.status !== 'PREPARING') return false;
    const createdMs = new Date(o.createdAt).getTime();
    return Math.floor((nowMs - createdMs) / (1000 * 60)) >= 30;
  });
  if (lateKitchenOrders.length > 0) {
    list.push({
      id: 'alert-late-kitchen',
      type: 'KITCHEN_LATE',
      severity: 'HIGH',
      priority: 2,
      title: translate("restaurant.portalDerivedMetrics.lateKitchenOrders30m", language),
      description:
        translate("restaurant.portalDerivedMetrics.activeOrderSHave", language, { v0: lateKitchenOrders.length }),
      actionLabel: translate("restaurant.portalDerivedMetrics.openKitchen", language),
      targetTab: 'kitchen',
    });
  }

  const unavailableItems = menuItems.filter((m) => !m.isAvailable);
  if (unavailableItems.length > 0) {
    list.push({
      id: 'alert-stock',
      type: 'STOCK',
      severity: 'MEDIUM',
      priority: 3,
      title: translate("restaurant.dashboardOver.soldOutItems", language),
      description:
        translate("restaurant.portalDerivedMetrics.menuItemsAreCurrently", language, { v0: unavailableItems.length }),
      actionLabel: translate("restaurant.portalDerivedMetrics.manageStock", language),
      targetTab: 'menu',
    });
  }

  const itemsNeedingVerification = menuItems.filter((item) => {
    const updatedMs = new Date(item.updatedAt).getTime();
    return (serverNow() - updatedMs) / (1000 * 60 * 60 * 24) > 7;
  });
  if (itemsNeedingVerification.length > 0) {
    list.push({
      id: 'alert-verify-menu',
      type: 'VERIFICATION',
      severity: 'MEDIUM',
      priority: 3,
      title: translate("restaurant.portalDerivedMetrics.priceVerificationOverdue", language),
      description:
        translate("restaurant.portalDerivedMetrics.dishEsHaveUnverified", language, { v0: itemsNeedingVerification.length }),
      actionLabel: translate("restaurant.portalDerivedMetrics.verifyMenu", language),
      targetTab: 'menu',
    });
  }

  const todayDateStr = new Date().toISOString().split('T')[0];
  const reservationsToday = reservations.filter(
    (r) => r.reservationDate === todayDateStr && r.status !== 'CANCELLED'
  );
  if (reservationsToday.length > 0) {
    list.push({
      id: 'alert-reservations-today',
      type: 'RESERVATION',
      severity: 'INFO',
      priority: 4,
      title: translate("restaurant.portalDerivedMetrics.todaySTableBookings", language),
      description:
        translate("restaurant.portalDerivedMetrics.confirmedTableReservationsScheduled", language, { v0: reservationsToday.length }),
      actionLabel: translate("restaurant.portalDerivedMetrics.viewBookings", language),
      targetTab: 'reservations',
    });
  }

  return list;
}

export function buildDashboardMetrics(params: {
  domainOrders: Order[];
  pendingCount: number;
  menuItems: MenuItem[];
  reservations: Reservation[];
  reviews: Review[];
  activeRestaurant: RestaurantEntity;
  dailyPerformance: RestaurantDailyPerformance | null;
}): DashboardMetrics {
  const { domainOrders, pendingCount, menuItems, reservations, reviews, activeRestaurant, dailyPerformance } = params;
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const ordersToday = domainOrders.filter((o) => new Date(o.createdAt).getTime() >= todayStart);
  const cookingCount = domainOrders.filter((o) => o.status === 'PREPARING').length;
  const unavailableCount = menuItems.filter((m) => !m.isAvailable).length;
  const needingVerifyCount = menuItems.filter(
    (item) => (serverNow() - new Date(item.updatedAt).getTime()) / (1000 * 60 * 60 * 24) > 7
  ).length;
  const todayDateStr = now.toISOString().split('T')[0];
  const reservationsToday = reservations.filter(
    (r) => r.reservationDate === todayDateStr && r.status !== 'CANCELLED'
  ).length;
  const prepMinutesList = ordersToday
    .map((o) => o.estimatedPrepMinutes)
    .filter((m): m is number => typeof m === 'number' && m > 0);
  const avgPrep =
    prepMinutesList.length > 0
      ? Math.round(prepMinutesList.reduce((sum, m) => sum + m, 0) / prepMinutesList.length)
      : 25;

  return {
    ordersTodayCount: dailyPerformance?.ordersCount ?? ordersToday.length,
    foodSalesTzs: dailyPerformance?.foodSalesTzs ?? 0,
    restaurantNetTzs: dailyPerformance?.netEarningsTzs ?? 0,
    averagePrepTimeMinutes: avgPrep,
    openOrdersCount: pendingCount,
    cookingOrdersCount: cookingCount,
    reservationsTodayCount: reservationsToday,
    itemsNeedingVerificationCount: needingVerifyCount,
    unavailableItemsCount: unavailableCount,
    todaySalesTzs: dailyPerformance?.foodSalesTzs ?? 0,
    averageRating: dailyPerformance?.averageRatingToday ?? activeRestaurant.rating ?? 0,
    totalReviewsCount: reviews.length || activeRestaurant.reviewsCount || 0,
  };
}

export function buildEarningsTransactions(
  serverEarningsRows: ServerEarningsRow[],
  activeRestaurant: RestaurantEntity
): EarningsRecord[] {
  const freeMonthEnd = activeRestaurant?.launchedAt
    ? formatDateOnly(new Date(activeRestaurant.launchedAt).getTime() +
          (activeRestaurant.newRestaurantFreeDays || 30) * 24 * 60 * 60 * 1000, 'en')
    : undefined;

  return serverEarningsRows.map((row) => ({
    orderId: row.orderId,
    orderNumber: row.orderNumber,
    createdAt: row.createdAt,
    grossAmountTzs: row.grossAmountTzs,
    foodTotalTzs: row.foodSalesTzs,
    deliveryFeeTzs: row.deliveryShareTzs,
    commissionBps: row.commissionBps,
    commissionReason: row.commissionReason,
    freeMonthEndDate: freeMonthEnd,
    platformFeeTzs: row.platformCommissionTzs,
    refundTzs: row.refundDeductionTzs,
    netPayoutTzs: row.netPayoutTzs,
    paymentStatus: row.isCancelled ? 'CANCELLED' : row.paymentStatus,
    paymentProvider: row.paymentProvider,
  }));
}

export function buildDiscoveryAnalytics(menuItems: MenuItem[], domainOrders: Order[]): DiscoveryAnalyticsData {
  const verifiedRatio =
    menuItems.length > 0
      ? Math.round(
          (menuItems.filter((m) => (serverNow() - new Date(m.updatedAt).getTime()) / (1000 * 60 * 60 * 24) <= 7)
            .length /
            menuItems.length) *
            100
        )
      : 100;
  const completedOrders = domainOrders.filter((o) => o.status === 'COMPLETED');
  const aov =
    completedOrders.length > 0
      ? Math.round(completedOrders.reduce((s, o) => s + o.totalTzs, 0) / completedOrders.length)
      : 0;
  const dishCounts = new Map<string, number>();
  domainOrders.forEach((o) => {
    (o.items || []).forEach((item) => {
      dishCounts.set(item.itemNameSnapshot, (dishCounts.get(item.itemNameSnapshot) || 0) + (item.quantity || 1));
    });
  });
  const topDishes = Array.from(dishCounts.entries())
    .map(([name, ordersCount]) => ({ name, ordersCount }))
    .sort((a, b) => b.ordersCount - a.ordersCount)
    .slice(0, 5);
  const lostOpp = menuItems
    .filter((m) => !m.isAvailable)
    .slice(0, 3)
    .map((m) => ({ dishName: m.name, reason: 'Marked unavailable / out of stock' }));

  return {
    menuFreshnessPercentage: verifiedRatio,
    averageOrderValueTzs: aov,
    topOrderedDishes: topDishes,
    lostOpportunities: lostOpp,
  };
}
