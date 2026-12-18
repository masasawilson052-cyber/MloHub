import { log } from '../lib/log';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  FinancialLedgerEntry,
  OrderFinancialSnapshot,
  FinancialPostingBatch,
  RestaurantFinancialSummary,
  RestaurantDailyPerformance,
  ServerEarningsRow,
} from '../types/domain';

export class FinancialLedgerRepository {
  private static mapRowToEntry(row: any): FinancialLedgerEntry {
    return {
      id: row.id,
      batchId: row.batch_id,
      entryType: row.entry_type,
      entityType: row.entity_type,
      entityId: row.entity_id,
      restaurantId: row.restaurant_id,
      customerUserId: row.customer_user_id,
      paymentId: row.payment_id,
      refundId: row.refund_id,
      disputeId: row.dispute_id,
      settlementId: row.settlement_id,
      payoutId: row.payout_id,
      currency: 'TZS',
      amountTzs: row.amount_tzs?.toString() || '0',
      direction: row.direction,
      accountType: row.account_type,
      referenceType: row.reference_type,
      referenceId: row.reference_id,
      description: row.description,
      occurredAt: row.occurred_at,
      createdAt: row.created_at,
      createdByType: row.created_by_type,
      idempotencyKey: row.idempotency_key,
      metadata: row.metadata || {},
    };
  }

  public static async getRestaurantLedgerEntries(
    restaurantId: string,
    limit: number = 100
  ): Promise<FinancialLedgerEntry[]> {
    if (!isSupabaseConfigured()) return [];

    const { data, error } = await supabase
      .from('financial_ledger_entries')
      .select('*')
      .eq('restaurant_id', restaurantId)
      .order('occurred_at', { ascending: false })
      .limit(limit);

    if (error) {
      log.error(`[FinancialLedgerRepository.getRestaurantLedgerEntries] Error:`, error.message);
      return [];
    }

    return (data || []).map(this.mapRowToEntry);
  }

  public static async getRestaurantSummary(restaurantId: string): Promise<RestaurantFinancialSummary> {
    if (!isSupabaseConfigured()) {
      return {
        restaurantId,
        grossFoodSales: 0,
        platformCommission: 0,
        serviceFeePlatformRevenue: 0,
        refundDeductions: 0,
        adjustments: 0,
        deliveryRestaurantShare: 0,
        restaurantPayable: 0,
        settledAmount: 0,
        pendingAmount: 0,
        paidOutAmount: 0,
        totalGrossFoodSalesTzs: '0',
        totalPlatformCommissionTzs: '0',
        totalNetEntitlementTzs: '0',
        totalSettledPaidTzs: '0',
        unsettledPayableTzs: '0',
        heldDisputedTzs: '0',
        activeDisputesCount: 0,
      };
    }

    // Query entries for RESTAURANT_PAYABLE
    const { data: entries, error } = await supabase
      .from('financial_ledger_entries')
      .select('*')
      .eq('restaurant_id', restaurantId);

    if (error) {
      log.error(`[FinancialLedgerRepository.getRestaurantSummary] Error:`, error.message);
      return {
        restaurantId,
        grossFoodSales: 0,
        platformCommission: 0,
        serviceFeePlatformRevenue: 0,
        refundDeductions: 0,
        adjustments: 0,
        deliveryRestaurantShare: 0,
        restaurantPayable: 0,
        settledAmount: 0,
        pendingAmount: 0,
        paidOutAmount: 0,
        totalGrossFoodSalesTzs: '0',
        totalPlatformCommissionTzs: '0',
        totalNetEntitlementTzs: '0',
        totalSettledPaidTzs: '0',
        unsettledPayableTzs: '0',
        heldDisputedTzs: '0',
        activeDisputesCount: 0,
      };
    }

    // Query snapshots for gross sales & commissions
    const { data: snapshots } = await supabase
      .from('order_financial_snapshots')
      .select('*')
      .eq('restaurant_id', restaurantId);

    let grossFood = 0n;
    let platformComm = 0n;
    let netEntitlement = 0n;

    (snapshots || []).forEach((s) => {
      grossFood += BigInt(s.gross_food_sales_tzs || 0);
      platformComm += BigInt(s.platform_commission_tzs || 0);
      netEntitlement += BigInt(s.restaurant_net_payable_tzs || 0);
    });

    // Query settlements to find settled items
    const { data: settlementItems } = await supabase
      .from('merchant_settlement_items')
      .select('ledger_entry_id, merchant_settlements!inner(restaurant_id, status)')
      .eq('merchant_settlements.restaurant_id', restaurantId);

    const settledEntryIds = new Set((settlementItems || []).map((si: any) => si.ledger_entry_id));

    // Calculate unsettled payable and held reserves
    let unsettledPayable = 0n;
    let heldDisputed = 0n;
    let paidOut = 0n;

    (entries || []).forEach((e) => {
      const amt = BigInt(e.amount_tzs || 0);
      if (e.account_type === 'RESTAURANT_PAYABLE') {
        if (!settledEntryIds.has(e.id)) {
          if (e.direction === 'CREDIT') unsettledPayable += amt;
          if (e.direction === 'DEBIT') unsettledPayable -= amt;
        }
      }
      if (e.account_type === 'DISPUTE_RESERVE') {
        if (e.direction === 'CREDIT') heldDisputed += amt;
        if (e.direction === 'DEBIT') heldDisputed -= amt;
      }
      if (e.entry_type === 'SETTLEMENT_PAYOUT' && e.account_type === 'RESTAURANT_PAYABLE' && e.direction === 'DEBIT') {
        paidOut += amt;
      }
    });

    // Query active disputes count
    const { count: disputeCount } = await supabase
      .from('financial_disputes')
      .select('*', { count: 'exact', head: true })
      .eq('restaurant_id', restaurantId)
      .in('status', ['OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW']);

    // Query last settlement
    const { data: lastSettlement } = await supabase
      .from('merchant_settlements')
      .select('created_at')
      .eq('restaurant_id', restaurantId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    return {
      restaurantId,
      grossFoodSales: Number(grossFood),
      platformCommission: Number(platformComm),
      serviceFeePlatformRevenue: 0,
      refundDeductions: 0,
      adjustments: 0,
      deliveryRestaurantShare: 0,
      restaurantPayable: Number(netEntitlement),
      settledAmount: Number(paidOut),
      pendingAmount: Number(unsettledPayable > 0n ? unsettledPayable : 0n),
      paidOutAmount: Number(paidOut),
      totalGrossFoodSalesTzs: grossFood.toString(),
      totalPlatformCommissionTzs: platformComm.toString(),
      totalNetEntitlementTzs: netEntitlement.toString(),
      totalSettledPaidTzs: paidOut.toString(),
      unsettledPayableTzs: (unsettledPayable > 0n ? unsettledPayable : 0n).toString(),
      heldDisputedTzs: heldDisputed.toString(),
      activeDisputesCount: disputeCount || 0,
      lastSettlementAt: lastSettlement?.created_at,
    };
  }

  public static async getOrderFinancialSnapshot(orderId: string): Promise<OrderFinancialSnapshot | null> {
    if (!isSupabaseConfigured()) return null;

    const { data, error } = await supabase
      .from('order_financial_snapshots')
      .select('*')
      .eq('order_id', orderId)
      .maybeSingle();

    if (error || !data) return null;

    return {
      orderId: data.order_id,
      restaurantId: data.restaurant_id,
      paymentId: data.payment_id,
      grossFoodSalesTzs: data.gross_food_sales_tzs?.toString() || '0',
      customerServiceFeeTzs: data.customer_service_fee_tzs?.toString() || '0',
      restaurantDeliveryFeeTzs: data.restaurant_delivery_fee_tzs?.toString() || '0',
      discountTzs: data.discount_tzs?.toString() || '0',
      platformCommissionTzs: data.platform_commission_tzs?.toString() || '0',
      providerFeeTzs: data.provider_fee_tzs?.toString(),
      restaurantNetPayableTzs: data.restaurant_net_payable_tzs?.toString() || '0',
      commissionPolicyId: data.commission_policy_id,
      commissionBasisPointsSnapshot: data.commission_basis_points_snapshot,
      commissionReason: data.commission_reason,
      currency: 'TZS',
      createdAt: data.created_at,
    };
  }

  public static async getRestaurantOrderSnapshots(restaurantId: string): Promise<OrderFinancialSnapshot[]> {
    if (!isSupabaseConfigured()) return [];

    try {
      const { data: rpcData, error: rpcError } = await supabase.rpc('get_restaurant_order_snapshots', {
        p_restaurant_id: restaurantId,
      });

      const records = (!rpcError && rpcData) ? rpcData : (
        await supabase
          .from('order_financial_snapshots')
          .select('*')
          .eq('restaurant_id', restaurantId)
      ).data;

      if (!records) return [];

      return records.map((data: any) => ({
        orderId: data.order_id,
        restaurantId: data.restaurant_id,
        paymentId: data.payment_id,
        grossFoodSalesTzs: data.gross_food_sales_tzs?.toString() || '0',
        customerServiceFeeTzs: data.customer_service_fee_tzs?.toString() || '0',
        restaurantDeliveryFeeTzs: data.restaurant_delivery_fee_tzs?.toString() || '0',
        discountTzs: data.discount_tzs?.toString() || '0',
        platformCommissionTzs: data.platform_commission_tzs?.toString() || '0',
        providerFeeTzs: data.provider_fee_tzs?.toString(),
        restaurantNetPayableTzs: data.restaurant_net_payable_tzs?.toString() || '0',
        commissionPolicyId: data.commission_policy_id,
        commissionBasisPointsSnapshot: data.commission_basis_points_snapshot,
        commissionReason: data.commission_reason,
        currency: 'TZS',
        createdAt: data.created_at,
      }));
    } catch {
      return [];
    }
  }

  public static async getPostingBatch(batchId: string): Promise<FinancialPostingBatch | null> {
    if (!isSupabaseConfigured()) return null;

    const { data, error } = await supabase
      .from('financial_posting_batches')
      .select('*')
      .eq('id', batchId)
      .maybeSingle();

    if (error || !data) return null;

    return {
      id: data.id,
      batchType: data.batch_type,
      totalAmountTzs: data.total_amount_tzs?.toString() || '0',
      isBalanced: data.is_balanced,
      idempotencyKey: data.idempotency_key,
      createdAt: data.created_at,
    };
  }

  /**
   * Authoritative daily performance summary in Africa/Dar_es_Salaam.
   * Returns operational metrics for OWNER/MANAGER/admin; money fields are populated
   * ONLY when caller passes get_restaurant_financial_summary authorization.
   */
  public static async getDailyPerformance(
    restaurantId: string,
    date?: string
  ): Promise<RestaurantDailyPerformance | null> {
    if (!isSupabaseConfigured()) return null;

    const { data, error } = await supabase.rpc('get_restaurant_daily_performance', {
      p_restaurant_id: restaurantId,
      p_date: date ?? null,
    });

    if (error || !data) {
      if (error && !String(error.message).includes('403')) {
        log.warn('[FinancialLedgerRepository.getDailyPerformance] Warning:', error.message);
      }
      return null;
    }

    const toNumOrNull = (v: any): number | null =>
      v === null || v === undefined ? null : Number(v);

    return {
      restaurantId: data.restaurant_id ?? restaurantId,
      date: data.date ?? '',
      ordersCount: Number(data.orders_count ?? 0),
      completedOrdersCount: Number(data.completed_orders_count ?? 0),
      cancelledOrdersCount: Number(data.cancelled_orders_count ?? 0),
      missedOrdersCount: Number(data.missed_orders_count ?? 0),
      delayedCount: Number(data.delayed_count ?? 0),
      medianAcceptSeconds: toNumOrNull(data.median_accept_seconds),
      readyEvaluatedCount: Number(data.ready_evaluated_count ?? 0),
      readyOnTimeCount: Number(data.ready_on_time_count ?? 0),
      onTimeReadyRatePct: toNumOrNull(data.on_time_ready_rate_pct),
      averageRatingToday: toNumOrNull(data.average_rating_today),
      reviewsCountToday: Number(data.reviews_count_today ?? 0),
      canViewFinance: Boolean(data.can_view_finance),
      foodSalesTzs: toNumOrNull(data.food_sales_tzs),
      mlohubCommissionTzs: toNumOrNull(data.mlohub_commission_tzs),
      refundDeductionsTzs: toNumOrNull(data.refund_deductions_tzs),
      deliveryShareTzs: toNumOrNull(data.delivery_share_tzs),
      adjustmentsTzs: toNumOrNull(data.adjustments_tzs),
      netEarningsTzs: toNumOrNull(data.net_earnings_tzs),
    };
  }

  /**
   * Authoritative per-order earnings rows from the server (zero client money math).
   * Cancelled orders = 0, RESTAURANT refunds deducted, PLATFORM refunds not deducted.
   */
  public static async getEarningsRows(
    restaurantId: string,
    from?: string,
    to?: string
  ): Promise<ServerEarningsRow[]> {
    if (!isSupabaseConfigured()) return [];

    const { data, error } = await supabase.rpc('get_restaurant_earnings_rows', {
      p_restaurant_id: restaurantId,
      p_from: from ?? null,
      p_to: to ?? null,
    });

    if (error || !data) {
      if (error && !String(error.message).includes('403')) {
        log.warn('[FinancialLedgerRepository.getEarningsRows] Warning:', error.message);
      }
      return [];
    }

    return (data || []).map((row: any) => ({
      orderId: row.order_id,
      orderNumber: row.order_number || `MLO-${String(row.order_id).slice(-4)}`,
      createdAt: row.created_at,
      orderStatus: row.order_status,
      paymentStatus: row.payment_status,
      paymentProvider: row.payment_provider || 'Mobile Money',
      grossAmountTzs: Number(row.gross_amount_tzs ?? 0),
      foodSalesTzs: Number(row.food_sales_tzs ?? 0),
      deliveryShareTzs: Number(row.delivery_share_tzs ?? 0),
      commissionBps: row.commission_bps ?? undefined,
      commissionReason: row.commission_reason ?? undefined,
      platformCommissionTzs: Number(row.platform_commission_tzs ?? 0),
      refundDeductionTzs: Number(row.refund_deduction_tzs ?? 0),
      netPayoutTzs: Number(row.net_payout_tzs ?? 0),
      isCancelled: Boolean(row.is_cancelled),
    }));
  }
}
