export type LiveOpsProblemType =
  | 'PAYMENT_STUCK'
  | 'ACCEPT_OVERDUE'
  | 'READY_LATE'
  | 'PICKUP_WAITING'
  | 'ISSUE_OPEN'
  | 'REFUND_STUCK';

export interface LiveOpsCounts {
  waitingForPayment: number;
  waitingForRestaurant: number;
  cooking: number;
  ready: number;
  onTheWay: number;
  completedToday: number;
  cancelledToday: number;
}

export interface LiveOpsProblem {
  problemId: string;
  problemType: LiveOpsProblemType;
  severity: 'RED' | 'ORANGE';
  minutes: number;
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  paymentStatus: string;
  diningOption: string;
  totalTzs: number;
  restaurantId: string;
  restaurantName: string;
  branchId: string | null;
  branchName: string;
  branchContactPhone: string | null;
  issueId: string | null;
  issueType: string | null;
  refundId: string | null;
  createdAt: string;
}

export interface UnresponsiveBranch {
  branchId: string;
  branchName: string;
  restaurantId: string;
  restaurantName: string;
  contactPhone: string | null;
  operationalMode: string;
  portalHeartbeatAt: string | null;
  minutesSilent: number | null;
}

import type { PlatformIncident } from './platformSwitches';

export interface AutoPausedBranchRow {
  branchId: string;
  branchName: string;
  restaurantId: string;
  restaurantName: string;
  pausedUntil: string | null;
  pauseReason: string | null;
}

export interface P1SupportCaseRow {
  id: string;
  caseNumber: string;
  source: string;
  subject: string;
  status: string;
  orderId: string | null;
  createdAt: string;
}

export interface KitchenOfflineAlertRow {
  id: string;
  branchId: string;
  restaurantId: string;
  branchName: string;
  restaurantName: string;
  waitingOrdersCount: number;
  lastHeartbeatAt: string | null;
  openedAt: string;
}

export interface KitchenStatusRow {
  branchId: string;
  branchName: string;
  restaurantId: string;
  restaurantName: string;
  ward: string | null;
  operationalMode: string;
  pausedUntil: string | null;
  busyUntil: string | null;
  lastSeenAt: string | null;
  isOnline: boolean;
  openOrdersCount: number;
}

export interface AdminLiveOpsSnapshot {
  generatedAt: string;
  counts: LiveOpsCounts;
  problems: LiveOpsProblem[];
  unresponsiveBranches: UnresponsiveBranch[];
  openIncidents: PlatformIncident[];
  autoPausedBranches?: AutoPausedBranchRow[];
  p1Cases?: P1SupportCaseRow[];
  offlineAlerts?: KitchenOfflineAlertRow[];
  kitchens?: KitchenStatusRow[];
}

export interface AdminOrderPiiDetail {
  orderId: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  diningOption: string;
  subtotalTzs: number;
  deliveryFeeTzs: number;
  serviceFeeTzs: number;
  totalTzs: number;
  restaurantId: string;
  restaurantName: string;
  branchId: string | null;
  branchName: string;
  branchContactPhone: string | null;
  customerName: string | null;
  customerPhone: string | null;
  deliveryAddress: string | null;
  specialInstructions: string | null;
  cancellationSource: string | null;
  cancellationReason: string | null;
  acceptByAt: string | null;
  estimatedReadyAt: string | null;
  createdAt: string;
  items: { id: string; name: string; quantity: number; unitPriceTzs: number; totalPriceTzs: number }[];
  issues: { id: string; issueType: string; status: string; description: string; createdAt: string }[];
  refunds: { id: string; status: string; requestedAmountTzs: number; reasonCode: string; requestedAt: string }[];
}

export interface AdminOrderSummaryRow {
  id: string;
  orderNumber: string;
  restaurantId: string;
  restaurantName: string;
  branchId: string | null;
  branchName: string;
  zoneName?: string | null;
  status: string;
  paymentStatus: string;
  paymentMethod?: string | null;
  diningOption: string;
  subtotalTzs: number;
  deliveryFeeTzs: number;
  serviceFeeTzs: number;
  totalTzs: number;
  cancellationSource: string | null;
  cancellationReason: string | null;
  acceptByAt: string | null;
  estimatedReadyAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminOrdersPage {
  orders: AdminOrderSummaryRow[];
  hasMore: boolean;
  nextCursor: string | null;
}
