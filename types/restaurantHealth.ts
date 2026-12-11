export type RestaurantHealthLevel =
  | 'INSUFFICIENT_DATA'
  | 'GOOD'
  | 'WATCH'
  | 'AT_RISK'
  | 'REVIEW';

export interface HealthWorstOrder {
  orderId: string;
  orderNumber: string;
  issueKind: string;
  reason: string;
  createdAt: string;
}

export interface RestaurantHealthEvent {
  id: string;
  eventType: string;
  level: RestaurantHealthLevel;
  messageEn: string;
  messageSw: string;
  createdAt: string;
}

export interface RestaurantHealthReport {
  restaurantId: string;
  restaurantName: string;
  asOf: string;
  windowDays: number;
  minOrdersRequired: number;
  enoughOrders: boolean;
  paidOrdersCount: number;
  avoidableCancelsCount: number;
  soldOutCancelsCount: number;
  avoidableCancelRatePct: number;
  wrongMissingCount: number;
  wrongMissingRatePct: number;
  operationsIssueRatePct: number;
  lateReadyCount: number;
  readyOrdersCount: number;
  lateReadyRatePct: number;
  downtimeMinutes: number;
  openingMinutes: number;
  downtimeRatePct: number;
  avgRating: number | null;
  publishedReviewsCount: number;
  kitchenVerified: boolean;
  healthScore: number | null;
  level: RestaurantHealthLevel;
  topCause: string;
  boostSuppressed: boolean;
  atRiskSince: string | null;
  firstWarningAt: string | null;
  reviewQueuedAt: string | null;
  ownerReplyNote: string | null;
  ownerRepliedAt: string | null;
  worstOrders: HealthWorstOrder[];
  thresholds: {
    watchPct: number;
    atRiskPct: number;
    reviewPct: number;
  };
  events: RestaurantHealthEvent[];
}

export interface AdminHealthBoardRow {
  restaurantId: string;
  restaurantName: string;
  verificationStatus: string;
  level: RestaurantHealthLevel;
  paidOrdersCount: number;
  avoidableCancelRatePct: number;
  wrongMissingRatePct: number;
  operationsIssueRatePct: number;
  lateReadyRatePct: number;
  downtimeRatePct: number;
  avgRating: number | null;
  kitchenVerified: boolean;
  healthScore: number | null;
  boostSuppressed: boolean;
  atRiskSince: string | null;
  reviewQueuedAt: string | null;
  ownerReplyNote: string | null;
  ownerRepliedAt: string | null;
  trend: 'IMPROVING' | 'WORSENING' | 'FLAT';
  events: RestaurantHealthEvent[];
}
