import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { AdminHealthBoardRow, RestaurantHealthReport } from '../types/restaurantHealth';

export class RestaurantHealthRepository {
  public static async getRestaurantHealth(
    restaurantId: string,
    days = 28
  ): Promise<RestaurantHealthReport> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { data, error } = await supabase.rpc('compute_restaurant_health', {
      p_restaurant_id: restaurantId,
      p_days: days,
    });
    if (error || !data) throw new Error(error?.message || 'Failed to compute restaurant health.');
    return {
      restaurantId: data.restaurant_id,
      restaurantName: data.restaurant_name || '',
      asOf: data.as_of,
      windowDays: Number(data.window_days ?? 28),
      minOrdersRequired: Number(data.min_orders_required ?? 20),
      enoughOrders: Boolean(data.enough_orders),
      paidOrdersCount: Number(data.paid_orders_count ?? 0),
      avoidableCancelsCount: Number(data.avoidable_cancels_count ?? 0),
      soldOutCancelsCount: Number(data.sold_out_cancels_count ?? 0),
      avoidableCancelRatePct: Number(data.avoidable_cancel_rate_pct ?? 0),
      wrongMissingCount: Number(data.wrong_missing_count ?? 0),
      wrongMissingRatePct: Number(data.wrong_missing_rate_pct ?? 0),
      operationsIssueRatePct: Number(data.operations_issue_rate_pct ?? 0),
      lateReadyCount: Number(data.late_ready_count ?? 0),
      readyOrdersCount: Number(data.ready_orders_count ?? 0),
      lateReadyRatePct: Number(data.late_ready_rate_pct ?? 0),
      downtimeMinutes: Number(data.downtime_minutes ?? 0),
      openingMinutes: Number(data.opening_minutes ?? 0),
      downtimeRatePct: Number(data.downtime_rate_pct ?? 0),
      avgRating: data.avg_rating != null ? Number(data.avg_rating) : null,
      publishedReviewsCount: Number(data.published_reviews_count ?? 0),
      kitchenVerified: Boolean(data.kitchen_verified),
      healthScore: data.health_score != null ? Number(data.health_score) : null,
      level: data.level,
      topCause: data.top_cause || 'NONE',
      boostSuppressed: Boolean(data.boost_suppressed),
      atRiskSince: data.at_risk_since ?? null,
      firstWarningAt: data.first_warning_at ?? null,
      reviewQueuedAt: data.review_queued_at ?? null,
      ownerReplyNote: data.owner_reply_note ?? null,
      ownerRepliedAt: data.owner_replied_at ?? null,
      worstOrders: (data.worst_orders || []).map((w: any) => ({
        orderId: w.order_id,
        orderNumber: w.order_number || w.order_id,
        issueKind: w.issue_kind,
        reason: w.reason,
        createdAt: w.created_at,
      })),
      thresholds: {
        watchPct: Number(data.thresholds?.watch_pct ?? 10),
        atRiskPct: Number(data.thresholds?.at_risk_pct ?? 20),
        reviewPct: Number(data.thresholds?.review_pct ?? 30),
      },
      events: (data.events || []).map((e: any) => ({
        id: e.id,
        eventType: e.event_type,
        level: e.level,
        messageEn: e.message_en,
        messageSw: e.message_sw,
        createdAt: e.created_at,
      })),
    };
  }

  public static async replyToHealthReview(restaurantId: string, note: string): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { error } = await supabase.rpc('owner_reply_restaurant_health_secure', {
      p_restaurant_id: restaurantId,
      p_note: note.trim(),
    });
    if (error) throw new Error(error.message);
  }

  public static async getAdminHealthBoard(): Promise<AdminHealthBoardRow[]> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { data, error } = await supabase.rpc('get_admin_restaurant_health_board');
    if (error || !data) throw new Error(error?.message || 'Failed to load restaurant health board.');
    return (data.restaurants || []).map((r: any) => ({
      restaurantId: r.restaurant_id,
      restaurantName: r.restaurant_name || '',
      verificationStatus: r.verification_status || '',
      level: r.level || 'INSUFFICIENT_DATA',
      paidOrdersCount: Number(r.paid_orders_count ?? 0),
      avoidableCancelRatePct: Number(r.avoidable_cancel_rate_pct ?? 0),
      wrongMissingRatePct: Number(r.wrong_missing_rate_pct ?? 0),
      operationsIssueRatePct: Number(r.operations_issue_rate_pct ?? 0),
      lateReadyRatePct: Number(r.late_ready_rate_pct ?? 0),
      downtimeRatePct: Number(r.downtime_rate_pct ?? 0),
      avgRating: r.avg_rating != null ? Number(r.avg_rating) : null,
      kitchenVerified: Boolean(r.kitchen_verified),
      healthScore: r.health_score != null ? Number(r.health_score) : null,
      boostSuppressed: Boolean(r.boost_suppressed),
      atRiskSince: r.at_risk_since ?? null,
      reviewQueuedAt: r.review_queued_at ?? null,
      ownerReplyNote: r.owner_reply_note ?? null,
      ownerRepliedAt: r.owner_replied_at ?? null,
      trend: r.trend === 'IMPROVING' || r.trend === 'WORSENING' ? r.trend : 'FLAT',
      events: (r.events || []).map((e: any) => ({
        id: e.id,
        eventType: e.event_type,
        level: e.level,
        messageEn: e.message_en,
        messageSw: e.message_sw,
        createdAt: e.created_at,
      })),
    }));
  }
}
