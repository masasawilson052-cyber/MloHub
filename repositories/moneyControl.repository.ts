import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type {
  AdminPaymentQueueSnapshot,
  AdminRefundQueueSnapshot,
  DailyMoneyReconciliationReport,
  PaymentQueueDecision,
} from '../types/moneyControl';

export class MoneyControlRepository {
  public static async getPaymentQueue(pendingMinutes = 10): Promise<AdminPaymentQueueSnapshot> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { data, error } = await supabase.rpc('get_admin_payment_queue', {
      p_pending_minutes: pendingMinutes,
    });
    if (error || !data) throw new Error(error?.message || 'Failed to load payment queue.');
    return {
      generatedAt: data.generated_at,
      pendingThresholdMinutes: Number(data.pending_threshold_minutes ?? 10),
      pendingPayments: (data.pending_payments || []).map((p: any) => ({
        id: p.id,
        orderId: p.order_id ?? null,
        orderNumber: p.order_number ?? null,
        restaurantId: p.restaurant_id ?? null,
        restaurantName: p.restaurant_name || '',
        amountTzs: Number(p.amount_tzs ?? 0),
        status: p.status,
        provider: p.provider || 'SELCOM',
        paymentMethod: p.payment_method || '',
        merchantReference: p.merchant_reference ?? null,
        providerReference: p.provider_reference ?? null,
        failureReason: p.failure_reason ?? null,
        gatewayResponse: p.gateway_response || {},
        createdAt: p.created_at,
        minutesPending: Number(p.minutes_pending ?? 0),
      })),
      reviewCases: (data.review_cases || []).map((c: any) => ({
        id: c.id,
        paymentId: c.payment_id,
        orderId: c.order_id ?? null,
        orderNumber: c.order_number ?? null,
        restaurantName: c.restaurant_name || '',
        reason: c.reason,
        amountTzs: Number(c.amount_tzs ?? 0),
        status: c.status,
        createdAt: c.created_at,
        paymentStatus: c.payment_status ?? null,
        provider: c.provider || 'SELCOM',
        merchantReference: c.merchant_reference ?? null,
        providerReference: c.provider_reference ?? null,
        duplicateOfPaymentId: c.duplicate_of_payment_id ?? null,
      })),
    };
  }

  public static async checkWithSelcomNow(
    paymentId: string
  ): Promise<{ outcome: string; reason: string }> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { data, error } = await supabase.functions.invoke('reconcile-payments', {
      body: { paymentId },
    });
    if (error) throw new Error(error.message || 'Selcom check failed.');
    if (!data?.success) throw new Error(data?.message || data?.error || 'Selcom check incomplete.');
    return {
      outcome: String(data.outcome || data.results?.[0]?.outcome || 'UNKNOWN'),
      reason: String(data.reason || data.results?.[0]?.reason || 'Provider check finished.'),
    };
  }

  public static async decidePayment(params: {
    paymentId: string;
    decision: PaymentQueueDecision;
    reason: string;
    targetOrderId?: string;
    reviewCaseId?: string;
  }): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { error } = await supabase.rpc('admin_decide_payment_queue_secure', {
      p_payment_id: params.paymentId,
      p_decision: params.decision,
      p_reason: params.reason.trim(),
      p_target_order_id: params.targetOrderId?.trim() || null,
      p_review_case_id: params.reviewCaseId || null,
    });
    if (error) throw new Error(error.message);
  }

  public static async getRefundQueue(
    status = 'ALL',
    stuckOnly = false
  ): Promise<AdminRefundQueueSnapshot> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { data, error } = await supabase.rpc('get_admin_refund_queue', {
      p_status: status,
      p_stuck_only: stuckOnly,
    });
    if (error || !data) throw new Error(error?.message || 'Failed to load refund queue.');
    return {
      generatedAt: data.generated_at,
      stuckOver24hCount: Number(data.stuck_over_24h_count ?? 0),
      refunds: (data.refunds || []).map((r: any) => ({
        id: r.id,
        paymentId: r.payment_id,
        orderId: r.order_id ?? null,
        orderNumber: r.order_number ?? null,
        restaurantId: r.restaurant_id ?? null,
        restaurantName: r.restaurant_name || '',
        customerUserId: r.customer_user_id,
        customerName: r.customer_name || '',
        customerVerifiedPhone: r.customer_verified_phone ?? null,
        paymentPhone: r.payment_phone ?? null,
        requestedAmountTzs: Number(r.requested_amount_tzs ?? 0),
        approvedAmountTzs: r.approved_amount_tzs != null ? Number(r.approved_amount_tzs) : null,
        reasonCode: r.reason_code,
        reasonDetail: r.reason_detail ?? null,
        responsibility: r.responsibility,
        status: r.status,
        requestedAt: r.requested_at,
        approvedAt: r.approved_at ?? null,
        sentToProviderAt: r.sent_to_provider_at ?? null,
        confirmedByProviderAt: r.confirmed_by_provider_at ?? null,
        providerRefundReference: r.provider_refund_reference ?? null,
        failureReason: r.failure_reason ?? null,
        retryCount: Number(r.retry_count ?? 0),
        lastRetryAt: r.last_retry_at ?? null,
        altPayoutPhone: r.alt_payout_phone ?? null,
        altPayoutPhoneMatchesVerified: Boolean(r.alt_payout_phone_matches_verified),
        altPayoutRequestedBy: r.alt_payout_requested_by ?? null,
        altPayoutSecondApproverId: r.alt_payout_second_approver_id ?? null,
        needsSecondAdminApproval: Boolean(r.needs_second_admin_approval),
        hoursWaiting: Number(r.hours_waiting ?? 0),
        isStuck24h: Boolean(r.is_stuck_24h),
      })),
    };
  }

  public static async markRefundSentToProvider(
    refundRequestId: string,
    providerReference: string,
    reason: string
  ): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { error } = await supabase.rpc('admin_mark_refund_sent_to_provider_secure', {
      p_refund_request_id: refundRequestId,
      p_provider_reference: providerReference.trim(),
      p_reason: reason.trim(),
    });
    if (error) throw new Error(error.message);
  }

  public static async retryFailedRefund(refundRequestId: string, reason: string): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { error } = await supabase.rpc('admin_retry_failed_refund_secure', {
      p_refund_request_id: refundRequestId,
      p_reason: reason.trim(),
    });
    if (error) throw new Error(error.message);
  }

  public static async routeFailedRefundAltPhone(params: {
    refundRequestId: string;
    altPhone: string;
    customerConfirmed: boolean;
    reason: string;
  }): Promise<{ needsSecondAdminApproval: boolean; matchesVerifiedPhone: boolean }> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { data, error } = await supabase.rpc('admin_route_failed_refund_alt_phone_secure', {
      p_refund_request_id: params.refundRequestId,
      p_alt_phone: params.altPhone.trim(),
      p_customer_confirmed: params.customerConfirmed,
      p_reason: params.reason.trim(),
    });
    if (error) throw new Error(error.message);
    return {
      needsSecondAdminApproval: Boolean(data?.needs_second_admin_approval),
      matchesVerifiedPhone: Boolean(data?.matches_verified_phone),
    };
  }

  public static async secondApproveAltPhoneRefund(
    refundRequestId: string,
    reason: string
  ): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { error } = await supabase.rpc('admin_second_approve_alt_phone_refund_secure', {
      p_refund_request_id: refundRequestId,
      p_reason: reason.trim(),
    });
    if (error) throw new Error(error.message);
  }

  public static async getDailyReconciliation(
    dateYmd?: string
  ): Promise<DailyMoneyReconciliationReport> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { data, error } = await supabase.rpc('get_admin_daily_reconciliation', {
      p_date: dateYmd || null,
    });
    if (error || !data) throw new Error(error?.message || 'Failed to load daily money check.');
    return {
      reconciliationDate: String(data.reconciliation_date),
      timezone: String(data.timezone || 'Africa/Dar_es_Salaam'),
      windowStart: String(data.window_start),
      windowEnd: String(data.window_end),
      status: data.status === 'OK' ? 'OK' : 'MISMATCH',
      allBalanced: Boolean(data.all_balanced),
      totalDiscrepancyTzs: Number(data.total_discrepancy_tzs ?? 0),
      lines: (data.lines || []).map((l: any) => ({
        key: l.key,
        labelEn: l.label_en,
        labelSw: l.label_sw,
        expectedTzs: Number(l.expected_tzs ?? 0),
        actualTzs: Number(l.actual_tzs ?? 0),
        differenceTzs: Number(l.difference_tzs ?? 0),
        status: l.status === 'OK' ? 'OK' : 'MISMATCH',
        payableCreatedTzs: l.payable_created_tzs != null ? Number(l.payable_created_tzs) : undefined,
        paidOutTzs: l.paid_out_tzs != null ? Number(l.paid_out_tzs) : undefined,
        netUnpaidDeltaTzs: l.net_unpaid_delta_tzs != null ? Number(l.net_unpaid_delta_tzs) : undefined,
        affectedOrders: (l.affected_orders || []).map((o: any) => ({
          orderId: o.order_id ?? null,
          orderNumber: o.order_number ?? null,
          paymentId: o.payment_id ?? null,
          refundId: o.refund_id ?? null,
          batchId: o.batch_id ?? null,
          payoutId: o.payout_id ?? null,
          expectedTzs: Number(o.expected_tzs ?? 0),
          actualTzs: Number(o.actual_tzs ?? 0),
          differenceTzs: Number(o.difference_tzs ?? 0),
        })),
      })),
      storedRun: data.stored_run
        ? {
            status: data.stored_run.status,
            runCount: Number(data.stored_run.run_count ?? 1),
            firstRunAt: data.stored_run.first_run_at,
            lastRunAt: data.stored_run.last_run_at,
            notifiedAdminsAt: data.stored_run.notified_admins_at ?? null,
          }
        : null,
    };
  }
}
