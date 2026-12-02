-- Migration: 20261202000007_daily_performance_earnings_rows_and_chef_soldout.sql
-- Description:
--   1. Align get_restaurant_financial_summary end-date comparison to half-open [v_from, v_to)
--      (< v_to instead of <= v_to) so day windows never double-count midnight.
--   2. Internal helper _restaurant_daily_operations(p_restaurant_id, p_date) (REVOKE from
--      PUBLIC/anon/authenticated): computes orders, missed paid timeouts, median accept
--      seconds (payments.confirmed_at -> orders.accepted_at), on-time ready rate against
--      original promise (delayed orders count as late + delayed_count), and PUBLISHED
--      reviews average in Africa/Dar_es_Salaam [v_from, v_to).
--   3. Public RPC get_restaurant_daily_performance(p_restaurant_id, p_date):
--      - Operational metrics for OWNER, MANAGER, admins (403 for CHEF/STAFF/customers).
--      - Money fields ONLY when caller passes exact get_restaurant_financial_summary check
--        (OWNER; MANAGER with ALL/FINANCE/MANAGE_FINANCE/VIEW_FINANCE; admin); NULL otherwise.
--   4. Public RPC get_restaurant_earnings_rows(p_restaurant_id, p_from, p_to):
--      - Same finance check & rules as get_restaurant_financial_summary (cancelled = 0,
--        RESTAURANT refunds deducted, PLATFORM refunds not deducted; [v_from, v_to)).
--   5. 21:00 EAT (18:00 UTC) pg_cron job dispatch_daily_owner_summaries():
--      - Calls _restaurant_daily_operations ONLY (never finance).
--      - Push + in-app ONLY (never SMS), counts only (no money), owner's profiles.language,
--        only active OWNERs of restaurants with >= 1 order today, dedupe_key =
--        'daily_summary:' || restaurant_id || ':' || date.
--   6. Tighten set_item_operational_availability_secure so CHEF may ONLY toggle
--      sold-out-today (SOLD_OUT_TEMPORARILY with unavailable_until, or back to IN_STOCK),
--      never ARCHIVED, UNAVAILABLE_UNTIL_MANUAL, prices, or daily limits.

-- ----------------------------------------------------------------------------
-- 1. RECREATE: public.get_restaurant_financial_summary (from 20261201000003)
--    ONLY change: half-open end-date comparison (< v_to instead of <= v_to) so
--    day windows [v_from, v_to) match _restaurant_daily_operations and
--    get_restaurant_earnings_rows cleanly without midnight overlap.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_restaurant_financial_summary(
    p_restaurant_id VARCHAR(80),
    p_from TIMESTAMPTZ DEFAULT NULL,
    p_to TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_is_authorized BOOLEAN := FALSE;
    v_from TIMESTAMPTZ;
    v_to TIMESTAMPTZ;
    v_gross_food BIGINT := 0;
    v_platform_comm BIGINT := 0;
    v_service_fee BIGINT := 0;
    v_delivery_share BIGINT := 0;
    v_restaurant_payable BIGINT := 0;
    v_refund_deductions BIGINT := 0;
    v_adjustments BIGINT := 0;
    v_settled_amount BIGINT := 0;
    v_pending_amount BIGINT := 0;
    v_paid_out_amount BIGINT := 0;
BEGIN
    IF auth.role() = 'service_role' THEN
        v_is_authorized := TRUE;
    ELSIF public.is_admin(auth.uid()) THEN
        v_is_authorized := TRUE;
    ELSE
        SELECT EXISTS (
            SELECT 1 FROM public.restaurant_members
            WHERE restaurant_id = p_restaurant_id
              AND user_id = auth.uid()
              AND is_active = TRUE
              AND (
                  role = 'OWNER'
                  OR (role = 'MANAGER' AND (
                      'ALL' = ANY(permissions)
                      OR 'FINANCE' = ANY(permissions)
                      OR 'MANAGE_FINANCE' = ANY(permissions)
                      OR 'VIEW_FINANCE' = ANY(permissions)
                  ))
              )
        ) INTO v_is_authorized;
    END IF;

    IF NOT v_is_authorized THEN
        RAISE EXCEPTION '403 Forbidden: Caller lacks finance permissions for restaurant "%"', p_restaurant_id;
    END IF;

    v_from := COALESCE(p_from, '1970-01-01 00:00:00+00'::TIMESTAMPTZ);
    v_to   := COALESCE(p_to,   '2100-01-01 00:00:00+00'::TIMESTAMPTZ);

    SELECT
        COALESCE(SUM(ofs.gross_food_sales_tzs), 0),
        COALESCE(SUM(ofs.platform_commission_tzs), 0),
        COALESCE(SUM(ofs.customer_service_fee_tzs), 0),
        COALESCE(SUM(ofs.restaurant_delivery_fee_tzs), 0),
        COALESCE(SUM(ofs.restaurant_net_payable_tzs), 0)
    INTO
        v_gross_food,
        v_platform_comm,
        v_service_fee,
        v_delivery_share,
        v_restaurant_payable
    FROM public.order_financial_snapshots ofs
    JOIN public.orders o ON o.id = ofs.order_id
    WHERE ofs.restaurant_id = p_restaurant_id
      AND o.status <> 'CANCELLED'
      AND ofs.created_at >= v_from
      AND ofs.created_at < v_to;

    SELECT COALESCE(SUM(COALESCE(rr.approved_amount_tzs, rr.requested_amount_tzs)), 0)
    INTO v_refund_deductions
    FROM public.refund_requests rr
    LEFT JOIN public.orders o ON o.id = rr.order_id
    WHERE rr.restaurant_id = p_restaurant_id
      AND rr.status IN ('REFUNDED', 'APPROVED', 'PROVIDER_PROCESSING', 'PARTIALLY_REFUNDED')
      AND rr.responsibility = 'RESTAURANT'
      AND (rr.order_id IS NULL OR o.status <> 'CANCELLED')
      AND rr.requested_at >= v_from
      AND rr.requested_at < v_to;

    SELECT COALESCE(SUM(fa.amount_tzs), 0)
    INTO v_adjustments
    FROM public.financial_adjustments fa
    WHERE fa.restaurant_id = p_restaurant_id
      AND fa.created_at >= v_from
      AND fa.created_at < v_to;

    SELECT
        COALESCE(SUM(ms.net_payable_tzs) FILTER (WHERE ms.status = 'PAID'), 0),
        COALESCE(SUM(ms.net_payable_tzs) FILTER (WHERE ms.status IN ('DRAFT', 'CALCULATED', 'UNDER_REVIEW', 'APPROVED', 'PAYOUT_PENDING')), 0)
    INTO
        v_settled_amount,
        v_pending_amount
    FROM public.merchant_settlements ms
    WHERE ms.restaurant_id = p_restaurant_id
      AND ms.created_at >= v_from
      AND ms.created_at < v_to;

    SELECT COALESCE(SUM(mp.amount_tzs) FILTER (WHERE mp.status = 'SUCCESS'), 0)
    INTO v_paid_out_amount
    FROM public.merchant_payouts mp
    WHERE mp.restaurant_id = p_restaurant_id
      AND mp.requested_at >= v_from
      AND mp.requested_at < v_to;

    RETURN jsonb_build_object(
        'restaurant_id', p_restaurant_id,
        'from', v_from,
        'to', v_to,
        'gross_food_sales', v_gross_food,
        'platform_commission', v_platform_comm,
        'service_fee_platform_revenue', v_service_fee,
        'refund_deductions', v_refund_deductions,
        'adjustments', v_adjustments,
        'delivery_restaurant_share', v_delivery_share,
        'restaurant_payable', GREATEST(0, v_restaurant_payable - v_refund_deductions - v_adjustments),
        'settled_amount', v_settled_amount,
        'pending_amount', v_pending_amount,
        'paid_out_amount', v_paid_out_amount
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_restaurant_financial_summary(VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_restaurant_financial_summary(VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. INTERNAL HELPER: public._restaurant_daily_operations
--    Revoked from PUBLIC, anon, and authenticated. Called by both
--    get_restaurant_daily_performance and the 21:00 owner summary cron job.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._restaurant_daily_operations(
    p_restaurant_id VARCHAR(80),
    p_date          DATE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_date DATE := COALESCE(p_date, (clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE);
    v_from TIMESTAMPTZ;
    v_to   TIMESTAMPTZ;
    v_orders_count INTEGER := 0;
    v_completed_count INTEGER := 0;
    v_cancelled_count INTEGER := 0;
    v_missed_count INTEGER := 0;
    v_delayed_count INTEGER := 0;
    v_median_accept_seconds INTEGER := NULL;
    v_ready_evaluated_count INTEGER := 0;
    v_ready_on_time_count INTEGER := 0;
    v_on_time_ready_rate_pct NUMERIC(5, 1) := NULL;
    v_avg_rating NUMERIC(3, 1) := NULL;
    v_reviews_count INTEGER := 0;
BEGIN
    v_from := (v_date::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_to   := ((v_date + 1)::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');

    -- Orders counts (real paid/active orders in Africa/Dar_es_Salaam [v_from, v_to))
    SELECT
        COUNT(*) FILTER (
            WHERE o.payment_status = 'SUCCESS'::public.payment_status_enum
               OR o.status IN ('ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED')
        )::INTEGER,
        COUNT(*) FILTER (WHERE o.status = 'COMPLETED')::INTEGER,
        COUNT(*) FILTER (
            WHERE o.status = 'CANCELLED'
              AND (o.payment_status = 'SUCCESS'::public.payment_status_enum OR o.accept_by_at IS NOT NULL)
        )::INTEGER,
        -- Missed: paid orders that timed out (not unpaid checkout timeouts)
        COUNT(*) FILTER (
            WHERE o.status = 'CANCELLED'
              AND o.cancellation_source = 'SYSTEM'
              AND o.accepted_at IS NULL
              AND o.accept_by_at IS NOT NULL
        )::INTEGER,
        COUNT(*) FILTER (
            WHERE o.delayed_at IS NOT NULL OR COALESCE(o.delay_minutes, 0) > 0
        )::INTEGER
    INTO
        v_orders_count,
        v_completed_count,
        v_cancelled_count,
        v_missed_count,
        v_delayed_count
    FROM public.orders o
    WHERE o.restaurant_id = p_restaurant_id
      AND o.created_at >= v_from
      AND o.created_at < v_to;

    -- Median accept time: strictly from SUCCESS payment's confirmed_at -> orders.accepted_at
    -- over orders accepted on p_date (never orders.created_at; NULL if none).
    WITH accepted_latencies AS (
        SELECT
            GREATEST(0, EXTRACT(EPOCH FROM (o.accepted_at - p_ok.confirmed_at))) AS accept_secs
        FROM public.orders o
        JOIN LATERAL (
            SELECT MIN(p.confirmed_at) AS confirmed_at
            FROM public.payments p
            WHERE p.order_id = o.id
              AND p.status = 'SUCCESS'::public.payment_status_enum
              AND p.duplicate_of_payment_id IS NULL
              AND p.confirmed_at IS NOT NULL
        ) p_ok ON p_ok.confirmed_at IS NOT NULL
        WHERE o.restaurant_id = p_restaurant_id
          AND o.accepted_at IS NOT NULL
          AND o.accepted_at >= v_from
          AND o.accepted_at < v_to
    )
    SELECT ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY accept_secs))::INTEGER
    INTO v_median_accept_seconds
    FROM accepted_latencies;

    -- On-time ready rate against the ORIGINAL promise:
    -- delay_restaurant_order_secure (20261202000005) moves estimated_ready_at forward
    -- and sets delayed_at + delay_minutes. Any delayed order counts as late.
    SELECT
        COUNT(*)::INTEGER,
        COUNT(*) FILTER (
            WHERE o.delayed_at IS NULL
              AND COALESCE(o.delay_minutes, 0) = 0
              AND o.ready_at <= (o.estimated_ready_at - make_interval(mins => COALESCE(o.delay_minutes, 0)))
        )::INTEGER
    INTO
        v_ready_evaluated_count,
        v_ready_on_time_count
    FROM public.orders o
    WHERE o.restaurant_id = p_restaurant_id
      AND o.ready_at IS NOT NULL
      AND o.estimated_ready_at IS NOT NULL
      AND o.ready_at >= v_from
      AND o.ready_at < v_to;

    IF v_ready_evaluated_count > 0 THEN
        v_on_time_ready_rate_pct := ROUND((v_ready_on_time_count::NUMERIC / v_ready_evaluated_count::NUMERIC) * 100.0, 1);
    ELSE
        v_on_time_ready_rate_pct := NULL;
    END IF;

    -- Published reviews created today in Africa/Dar_es_Salaam [v_from, v_to)
    SELECT
        ROUND(AVG(r.rating)::NUMERIC, 1),
        COUNT(*)::INTEGER
    INTO
        v_avg_rating,
        v_reviews_count
    FROM public.reviews r
    WHERE r.restaurant_id = p_restaurant_id
      AND r.visibility_status = 'PUBLISHED'::public.review_visibility_status_enum
      AND r.created_at >= v_from
      AND r.created_at < v_to;

    RETURN jsonb_build_object(
        'restaurant_id', p_restaurant_id,
        'date', v_date,
        'from', v_from,
        'to', v_to,
        'orders_count', COALESCE(v_orders_count, 0),
        'completed_orders_count', COALESCE(v_completed_count, 0),
        'cancelled_orders_count', COALESCE(v_cancelled_count, 0),
        'missed_orders_count', COALESCE(v_missed_count, 0),
        'delayed_count', COALESCE(v_delayed_count, 0),
        'median_accept_seconds', v_median_accept_seconds,
        'ready_evaluated_count', COALESCE(v_ready_evaluated_count, 0),
        'ready_on_time_count', COALESCE(v_ready_on_time_count, 0),
        'on_time_ready_rate_pct', v_on_time_ready_rate_pct,
        'average_rating_today', v_avg_rating,
        'reviews_count_today', COALESCE(v_reviews_count, 0)
    );
END;
$$;

REVOKE ALL ON FUNCTION public._restaurant_daily_operations(VARCHAR, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._restaurant_daily_operations(VARCHAR, DATE) TO service_role;

-- ----------------------------------------------------------------------------
-- 3. RPC: public.get_restaurant_daily_performance
--    - Operational numbers: OWNER, MANAGER, and admins (403 for CHEF/STAFF/customers).
--    - Money fields: ONLY when caller passes exact get_restaurant_financial_summary
--      check (OWNER; MANAGER with ALL/FINANCE/MANAGE_FINANCE/VIEW_FINANCE; admin).
--      Otherwise NULL and can_view_finance = FALSE.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_restaurant_daily_performance(
    p_restaurant_id VARCHAR(80),
    p_date          DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_role TEXT := auth.role();
    v_is_ops_allowed BOOLEAN := FALSE;
    v_is_finance_allowed BOOLEAN := FALSE;
    v_date DATE := COALESCE(p_date, (clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE);
    v_from TIMESTAMPTZ;
    v_to   TIMESTAMPTZ;
    v_ops  JSONB;
    v_fin  JSONB := NULL;
BEGIN
    IF v_role = 'service_role' THEN
        v_is_ops_allowed := TRUE;
        v_is_finance_allowed := TRUE;
    ELSE
        IF v_actor IS NULL THEN
            RAISE EXCEPTION '401 Unauthorized: Authentication required.';
        END IF;

        IF public.is_admin(v_actor) THEN
            v_is_ops_allowed := TRUE;
            v_is_finance_allowed := TRUE;
        ELSE
            SELECT EXISTS (
                SELECT 1 FROM public.restaurant_members
                WHERE restaurant_id = p_restaurant_id
                  AND user_id = v_actor
                  AND is_active = TRUE
                  AND COALESCE(status, 'ACTIVE') = 'ACTIVE'
                  AND role IN ('OWNER', 'MANAGER')
            ) INTO v_is_ops_allowed;

            SELECT EXISTS (
                SELECT 1 FROM public.restaurant_members
                WHERE restaurant_id = p_restaurant_id
                  AND user_id = v_actor
                  AND is_active = TRUE
                  AND (
                      role = 'OWNER'
                      OR (role = 'MANAGER' AND (
                          'ALL' = ANY(permissions)
                          OR 'FINANCE' = ANY(permissions)
                          OR 'MANAGE_FINANCE' = ANY(permissions)
                          OR 'VIEW_FINANCE' = ANY(permissions)
                      ))
                  )
            ) INTO v_is_finance_allowed;
        END IF;
    END IF;

    IF NOT v_is_ops_allowed THEN
        RAISE EXCEPTION '403 Forbidden: Caller lacks manager/owner access for restaurant "%"', p_restaurant_id;
    END IF;

    v_from := (v_date::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_to   := ((v_date + 1)::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');

    v_ops := public._restaurant_daily_operations(p_restaurant_id, v_date);

    IF v_is_finance_allowed THEN
        v_fin := public.get_restaurant_financial_summary(p_restaurant_id, v_from, v_to);
    END IF;

    RETURN v_ops || jsonb_build_object(
        'can_view_finance', v_is_finance_allowed,
        'food_sales_tzs', CASE WHEN v_is_finance_allowed THEN (v_fin->>'gross_food_sales')::BIGINT ELSE NULL END,
        'mlohub_commission_tzs', CASE WHEN v_is_finance_allowed THEN (v_fin->>'platform_commission')::BIGINT ELSE NULL END,
        'refund_deductions_tzs', CASE WHEN v_is_finance_allowed THEN (v_fin->>'refund_deductions')::BIGINT ELSE NULL END,
        'delivery_share_tzs', CASE WHEN v_is_finance_allowed THEN (v_fin->>'delivery_restaurant_share')::BIGINT ELSE NULL END,
        'adjustments_tzs', CASE WHEN v_is_finance_allowed THEN (v_fin->>'adjustments')::BIGINT ELSE NULL END,
        'net_earnings_tzs', CASE WHEN v_is_finance_allowed THEN (v_fin->>'restaurant_payable')::BIGINT ELSE NULL END
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_restaurant_daily_performance(VARCHAR, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_restaurant_daily_performance(VARCHAR, DATE) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. RPC: public.get_restaurant_earnings_rows
--    Server-side per-order earnings rows matching get_restaurant_financial_summary
--    rules: same finance authorization, [v_from, v_to) window, CANCELLED orders = 0,
--    RESTAURANT refunds deducted, PLATFORM refunds NOT deducted.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_restaurant_earnings_rows(
    p_restaurant_id VARCHAR(80),
    p_from          TIMESTAMPTZ DEFAULT NULL,
    p_to            TIMESTAMPTZ DEFAULT NULL
)
RETURNS TABLE (
    order_id                 VARCHAR(80),
    order_number             VARCHAR(50),
    created_at               TIMESTAMPTZ,
    order_status             public.order_status_enum,
    payment_status           public.payment_status_enum,
    payment_provider         TEXT,
    gross_amount_tzs         BIGINT,
    food_sales_tzs           BIGINT,
    delivery_share_tzs       BIGINT,
    commission_bps           INTEGER,
    commission_reason        TEXT,
    platform_commission_tzs  BIGINT,
    refund_deduction_tzs     BIGINT,
    net_payout_tzs           BIGINT,
    is_cancelled             BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_is_authorized BOOLEAN := FALSE;
    v_from TIMESTAMPTZ;
    v_to   TIMESTAMPTZ;
BEGIN
    IF auth.role() = 'service_role' THEN
        v_is_authorized := TRUE;
    ELSIF public.is_admin(auth.uid()) THEN
        v_is_authorized := TRUE;
    ELSE
        SELECT EXISTS (
            SELECT 1 FROM public.restaurant_members
            WHERE restaurant_id = p_restaurant_id
              AND user_id = auth.uid()
              AND is_active = TRUE
              AND (
                  role = 'OWNER'
                  OR (role = 'MANAGER' AND (
                      'ALL' = ANY(permissions)
                      OR 'FINANCE' = ANY(permissions)
                      OR 'MANAGE_FINANCE' = ANY(permissions)
                      OR 'VIEW_FINANCE' = ANY(permissions)
                  ))
              )
        ) INTO v_is_authorized;
    END IF;

    IF NOT v_is_authorized THEN
        RAISE EXCEPTION '403 Forbidden: Caller lacks finance permissions for restaurant "%"', p_restaurant_id;
    END IF;

    v_from := COALESCE(p_from, '1970-01-01 00:00:00+00'::TIMESTAMPTZ);
    v_to   := COALESCE(p_to,   '2100-01-01 00:00:00+00'::TIMESTAMPTZ);

    RETURN QUERY
    WITH rest_refunds AS (
        SELECT
            rr.order_id,
            COALESCE(SUM(COALESCE(rr.approved_amount_tzs, rr.requested_amount_tzs)), 0)::BIGINT AS refund_tzs
        FROM public.refund_requests rr
        JOIN public.orders o ON o.id = rr.order_id
        WHERE rr.restaurant_id = p_restaurant_id
          AND rr.status IN ('REFUNDED', 'APPROVED', 'PROVIDER_PROCESSING', 'PARTIALLY_REFUNDED')
          AND rr.responsibility = 'RESTAURANT'
          AND o.status <> 'CANCELLED'
          AND rr.requested_at >= v_from
          AND rr.requested_at < v_to
        GROUP BY rr.order_id
    )
    SELECT
        o.id AS order_id,
        o.order_number,
        ofs.created_at,
        o.status AS order_status,
        o.payment_status,
        COALESCE(p.provider::TEXT, 'Mobile Money') AS payment_provider,
        CASE WHEN o.status = 'CANCELLED' THEN 0::BIGINT ELSE COALESCE(p.amount_tzs::BIGINT, ofs.gross_food_sales_tzs + ofs.restaurant_delivery_fee_tzs + ofs.customer_service_fee_tzs) END AS gross_amount_tzs,
        CASE WHEN o.status = 'CANCELLED' THEN 0::BIGINT ELSE ofs.gross_food_sales_tzs END AS food_sales_tzs,
        CASE WHEN o.status = 'CANCELLED' THEN 0::BIGINT ELSE ofs.restaurant_delivery_fee_tzs END AS delivery_share_tzs,
        ofs.commission_basis_points_snapshot AS commission_bps,
        ofs.commission_reason,
        CASE WHEN o.status = 'CANCELLED' THEN 0::BIGINT ELSE ofs.platform_commission_tzs END AS platform_commission_tzs,
        CASE WHEN o.status = 'CANCELLED' THEN 0::BIGINT ELSE COALESCE(rr.refund_tzs, 0::BIGINT) END AS refund_deduction_tzs,
        CASE WHEN o.status = 'CANCELLED' THEN 0::BIGINT ELSE (ofs.restaurant_net_payable_tzs - COALESCE(rr.refund_tzs, 0::BIGINT)) END AS net_payout_tzs,
        (o.status = 'CANCELLED') AS is_cancelled
    FROM public.order_financial_snapshots ofs
    JOIN public.orders o ON o.id = ofs.order_id
    LEFT JOIN public.payments p ON p.id = ofs.payment_id
    LEFT JOIN rest_refunds rr ON rr.order_id = ofs.order_id
    WHERE ofs.restaurant_id = p_restaurant_id
      AND ofs.created_at >= v_from
      AND ofs.created_at < v_to
    ORDER BY ofs.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_restaurant_earnings_rows(VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_restaurant_earnings_rows(VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. 21:00 EAT OWNER SUMMARY DISPATCHER (PUSH + IN-APP ONLY, NEVER SMS, NO MONEY)
--    Calls _restaurant_daily_operations ONLY (never finance).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dispatch_daily_owner_summaries(
    p_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_date DATE := COALESCE(p_date, (clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE);
    v_rest RECORD;
    v_ops JSONB;
    v_orders_count INTEGER;
    v_missed_count INTEGER;
    v_avg_rating TEXT;
    v_owner RECORD;
    v_token RECORD;
    v_dedupe TEXT;
    v_lang TEXT;
    v_title_en TEXT;
    v_title_sw TEXT;
    v_body_en TEXT;
    v_body_sw TEXT;
    v_rendered_title TEXT;
    v_rendered_body TEXT;
    v_notif_id VARCHAR(80);
    v_restaurants_notified INTEGER := 0;
    v_notifications_created INTEGER := 0;
    v_pushes_queued INTEGER := 0;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' AND current_user NOT IN ('postgres', 'supabase_admin') THEN
        RAISE EXCEPTION '403 Forbidden: Service role required.';
    END IF;

    FOR v_rest IN
        SELECT r.id, r.name
        FROM public.restaurants r
        WHERE r.is_active = TRUE
          AND r.archived_at IS NULL
    LOOP
        v_ops := public._restaurant_daily_operations(v_rest.id, v_date);
        v_orders_count := COALESCE((v_ops->>'orders_count')::INTEGER, 0);

        -- Only send to restaurants with at least 1 order today
        IF v_orders_count < 1 THEN
            CONTINUE;
        END IF;

        v_missed_count := COALESCE((v_ops->>'missed_orders_count')::INTEGER, 0);
        v_avg_rating := v_ops->>'average_rating_today';
        v_dedupe := 'daily_summary:' || v_rest.id || ':' || v_date::TEXT;

        v_title_en := 'Today at ' || v_rest.name;
        v_title_sw := 'Leo katika ' || v_rest.name;

        -- Strictly counts only: NO money figures on lock screens
        v_body_en := 'Today: ' || v_orders_count || ' orders, ' || v_missed_count || ' missed'
            || CASE WHEN v_avg_rating IS NOT NULL THEN ', rating ' || v_avg_rating ELSE '' END
            || '. Open MloHub to see earnings.';
        v_body_sw := 'Leo: oda ' || v_orders_count || ', umekosa ' || v_missed_count
            || CASE WHEN v_avg_rating IS NOT NULL THEN ', tathmini ' || v_avg_rating ELSE '' END
            || '. Fungua MloHub uone mapato.';

        v_restaurants_notified := v_restaurants_notified + 1;

        FOR v_owner IN
            SELECT DISTINCT
                rm.user_id,
                COALESCE(pr.language, 'sw') AS language
            FROM public.restaurant_members rm
            LEFT JOIN public.profiles pr ON pr.id = rm.user_id
            WHERE rm.restaurant_id = v_rest.id
              AND rm.role = 'OWNER'
              AND rm.is_active = TRUE
              AND COALESCE(rm.status, 'ACTIVE') = 'ACTIVE'
        LOOP
            v_lang := CASE WHEN lower(v_owner.language) = 'en' THEN 'en' ELSE 'sw' END;
            v_rendered_title := CASE WHEN v_lang = 'en' THEN v_title_en ELSE v_title_sw END;
            v_rendered_body  := CASE WHEN v_lang = 'en' THEN v_body_en ELSE v_body_sw END;

            v_notif_id := NULL;
            INSERT INTO public.notifications (
                user_id,
                type,
                category,
                title_en,
                title_sw,
                message_en,
                message_sw,
                restaurant_id,
                action_type,
                data,
                communication_class,
                priority,
                locale,
                dedupe_key
            ) VALUES (
                v_owner.user_id,
                'DAILY_PERFORMANCE_SUMMARY',
                'SYSTEM'::public.notification_category_enum,
                v_title_en,
                v_title_sw,
                v_body_en,
                v_body_sw,
                v_rest.id,
                'OPEN_PORTAL_OVERVIEW',
                jsonb_build_object(
                    'date', v_date,
                    'orders_count', v_orders_count,
                    'missed_orders_count', v_missed_count,
                    'average_rating_today', v_avg_rating
                ),
                'TRANSACTIONAL'::public.communication_class_enum,
                'NORMAL'::public.notification_priority_enum,
                v_lang,
                v_dedupe
            )
            ON CONFLICT (user_id, dedupe_key) DO NOTHING
            RETURNING id INTO v_notif_id;

            IF v_notif_id IS NOT NULL THEN
                v_notifications_created := v_notifications_created + 1;

                -- Queue PUSH deliveries ONLY (never SMS)
                FOR v_token IN
                    SELECT id, expo_token
                    FROM public.push_tokens
                    WHERE user_id = v_owner.user_id
                      AND revoked_at IS NULL
                      AND expo_token IS NOT NULL
                      AND trim(expo_token) <> ''
                LOOP
                    INSERT INTO public.notification_deliveries (
                        notification_id,
                        user_id,
                        channel,
                        recipient_address,
                        provider,
                        status,
                        idempotency_key,
                        locale,
                        rendered_title,
                        rendered_body
                    ) VALUES (
                        v_notif_id,
                        v_owner.user_id,
                        'PUSH'::public.notification_channel_enum,
                        v_token.expo_token,
                        'EXPO_PUSH',
                        'PENDING'::public.notification_delivery_status_enum,
                        v_dedupe || ':push:' || v_owner.user_id::TEXT || ':' || v_token.id,
                        v_lang,
                        v_rendered_title,
                        v_rendered_body
                    )
                    ON CONFLICT (idempotency_key) DO NOTHING;

                    IF FOUND THEN
                        v_pushes_queued := v_pushes_queued + 1;
                    END IF;
                END LOOP;
            END IF;
        END LOOP;
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'date', v_date,
        'restaurants_notified', v_restaurants_notified,
        'notifications_created', v_notifications_created,
        'pushes_queued', v_pushes_queued
    );
END;
$$;

REVOKE ALL ON FUNCTION public.dispatch_daily_owner_summaries(DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_daily_owner_summaries(DATE) TO service_role;

-- Unschedule before scheduling at 18:00 UTC (21:00 Africa/Dar_es_Salaam)
DO $$
DECLARE
    v_job_id BIGINT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        FOR v_job_id IN
            SELECT jobid FROM cron.job WHERE jobname = 'mlohub-daily-owner-summary'
        LOOP
            PERFORM cron.unschedule(v_job_id);
        END LOOP;

        PERFORM cron.schedule(
            'mlohub-daily-owner-summary',
            '0 18 * * *',
            $cron$SELECT public.dispatch_daily_owner_summaries();$cron$
        );
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 6. RECREATE: public.set_item_operational_availability_secure (from 20260918000006)
--    CHEF (without MANAGE_MENU) may ONLY toggle sold-out-today
--    (SOLD_OUT_TEMPORARILY with p_unavailable_until IS NOT NULL, or IN_STOCK).
--    Never ARCHIVED, UNAVAILABLE_UNTIL_MANUAL, prices, or daily limits.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_item_operational_availability_secure(
    p_branch_id UUID,
    p_menu_item_id VARCHAR(80),
    p_status item_stock_status_enum,
    p_unavailable_until TIMESTAMPTZ DEFAULT NULL,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_branch RECORD;
    v_item RECORD;
    v_is_avail BOOLEAN;
    v_has_manage_menu BOOLEAN := FALSE;
    v_is_chef BOOLEAN := FALSE;
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required.';
    END IF;

    SELECT * INTO v_branch FROM public.restaurant_branches WHERE id = p_branch_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Branch % does not exist.', p_branch_id;
    END IF;

    SELECT * INTO v_item FROM public.menu_items WHERE id = p_menu_item_id AND restaurant_id = v_branch.restaurant_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Item % does not exist in branch restaurant.', p_menu_item_id;
    END IF;

    v_has_manage_menu := (
        public.is_admin(v_caller_id)
        OR public.has_restaurant_permission(v_caller_id, v_branch.restaurant_id, 'MANAGE_MENU')
    );

    IF NOT v_has_manage_menu THEN
        SELECT EXISTS (
            SELECT 1 FROM public.restaurant_members
            WHERE restaurant_id = v_branch.restaurant_id
              AND user_id = v_caller_id
              AND is_active = TRUE
              AND COALESCE(status, 'ACTIVE') = 'ACTIVE'
              AND role = 'CHEF'
        ) INTO v_is_chef;

        IF NOT v_is_chef THEN
            RAISE EXCEPTION '403 Forbidden: Caller % lacks MANAGE_MENU authority for this branch.', v_caller_id;
        END IF;

        -- CHEF may ONLY toggle sold-out-today (timed SOLD_OUT_TEMPORARILY or back to IN_STOCK)
        IF NOT (
            p_status = 'IN_STOCK'::public.item_stock_status_enum
            OR (p_status = 'SOLD_OUT_TEMPORARILY'::public.item_stock_status_enum AND p_unavailable_until IS NOT NULL)
        ) THEN
            RAISE EXCEPTION '403 Forbidden: Chef role may only toggle sold-out-today availability.';
        END IF;
    END IF;

    v_is_avail := (p_status = 'IN_STOCK');

    INSERT INTO public.branch_menu_items (
        branch_id, menu_item_id, price_tzs, is_available, stock_status,
        operational_status, unavailable_until, unavailable_reason,
        last_availability_verified_at, updated_at
    ) VALUES (
        p_branch_id, p_menu_item_id, v_item.price_tzs, v_is_avail,
        CASE WHEN v_is_avail THEN 'IN_STOCK' ELSE 'OUT_OF_STOCK' END,
        p_status, p_unavailable_until, p_reason,
        timezone('utc'::text, now()), timezone('utc'::text, now())
    ) ON CONFLICT (branch_id, menu_item_id) DO UPDATE SET
        is_available = v_is_avail,
        stock_status = CASE WHEN v_is_avail THEN 'IN_STOCK' ELSE 'OUT_OF_STOCK' END,
        operational_status = p_status,
        unavailable_until = p_unavailable_until,
        unavailable_reason = p_reason,
        last_availability_verified_at = timezone('utc'::text, now()),
        updated_at = timezone('utc'::text, now());

    RETURN jsonb_build_object(
        'success', true,
        'branch_id', p_branch_id,
        'menu_item_id', p_menu_item_id,
        'operational_status', p_status,
        'is_available', v_is_avail
    );
END;
$$;

REVOKE ALL ON FUNCTION public.set_item_operational_availability_secure(UUID, VARCHAR, item_stock_status_enum, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_item_operational_availability_secure(UUID, VARCHAR, item_stock_status_enum, TIMESTAMPTZ, TEXT) TO authenticated, service_role;
