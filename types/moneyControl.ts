export interface StuckPendingPayment {
  id: string;
  orderId: string | null;
  orderNumber: string | null;
  restaurantId: string | null;
  restaurantName: string;
  amountTzs: number;
  status: string;
  provider: string;
  paymentMethod: string;
  merchantReference: string | null;
  providerReference: string | null;
  failureReason: string | null;
  gatewayResponse: Record<string, any>;
  createdAt: string;
  minutesPending: number;
}

export interface PaymentReviewCaseItem {
  id: string;
  paymentId: string;
  orderId: string | null;
  orderNumber: string | null;
  restaurantName: string;
  reason: string;
  amountTzs: number;
  status: string;
  createdAt: string;
  paymentStatus: string | null;
  provider: string;
  merchantReference: string | null;
  providerReference: string | null;
  duplicateOfPaymentId: string | null;
}

export interface AdminPaymentQueueSnapshot {
  generatedAt: string;
  pendingThresholdMinutes: number;
  pendingPayments: StuckPendingPayment[];
  reviewCases: PaymentReviewCaseItem[];
}

export type PaymentQueueDecision =
  | 'MARK_FAILED'
  | 'ATTACH_TO_ORDER'
  | 'REFUND_DUPLICATE'
  | 'DISMISS_CASE';

export interface AdminRefundQueueItem {
  id: string;
  paymentId: string;
  orderId: string | null;
  orderNumber: string | null;
  restaurantId: string | null;
  restaurantName: string;
  customerUserId: string;
  customerName: string;
  customerVerifiedPhone: string | null;
  paymentPhone: string | null;
  requestedAmountTzs: number;
  approvedAmountTzs: number | null;
  reasonCode: string;
  reasonDetail: string | null;
  responsibility: string;
  status: string;
  requestedAt: string;
  approvedAt: string | null;
  sentToProviderAt: string | null;
  confirmedByProviderAt: string | null;
  providerRefundReference: string | null;
  failureReason: string | null;
  retryCount: number;
  lastRetryAt: string | null;
  altPayoutPhone: string | null;
  altPayoutPhoneMatchesVerified: boolean;
  altPayoutRequestedBy: string | null;
  altPayoutSecondApproverId: string | null;
  needsSecondAdminApproval: boolean;
  hoursWaiting: number;
  isStuck24h: boolean;
}

export interface AdminRefundQueueSnapshot {
  generatedAt: string;
  stuckOver24hCount: number;
  refunds: AdminRefundQueueItem[];
}

export interface ReconciliationAffectedOrder {
  orderId: string | null;
  orderNumber: string | null;
  paymentId?: string | null;
  refundId?: string | null;
  batchId?: string | null;
  payoutId?: string | null;
  expectedTzs: number;
  actualTzs: number;
  differenceTzs: number;
}

export interface ReconciliationLine {
  key:
    | 'CAPTURE_VS_PROVIDER_RECEIVABLE'
    | 'LEDGER_DEBITS_VS_CREDITS'
    | 'REFUNDS_CONFIRMED_VS_LEDGER'
    | 'RESTAURANT_PAYABLE_CREATED_VS_PAID_OUT';
  labelEn: string;
  labelSw: string;
  expectedTzs: number;
  actualTzs: number;
  differenceTzs: number;
  status: 'OK' | 'MISMATCH';
  payableCreatedTzs?: number;
  paidOutTzs?: number;
  netUnpaidDeltaTzs?: number;
  affectedOrders: ReconciliationAffectedOrder[];
}

export interface DailyMoneyReconciliationReport {
  reconciliationDate: string;
  timezone: string;
  windowStart: string;
  windowEnd: string;
  status: 'OK' | 'MISMATCH';
  allBalanced: boolean;
  totalDiscrepancyTzs: number;
  lines: ReconciliationLine[];
  storedRun: {
    status: string;
    runCount: number;
    firstRunAt: string;
    lastRunAt: string;
    notifiedAdminsAt: string | null;
  } | null;
}

export interface CustomerOrderRefundTimeline {
  id?: string;
  status: string;
  amountTzs: number;
  requestedAt?: string;
  approvedAt?: string;
  sentToProviderAt?: string;
  confirmedAt?: string;
  providerRefundReference?: string;
  failureReason?: string;
  expectedArrivalHours: number;
  updatedAt?: string;
}
