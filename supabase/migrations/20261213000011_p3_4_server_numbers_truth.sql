-- ============================================================================
-- Prompt P3-4: Server-Authoritative Numbers Everywhere
-- 1. _portal_order_card_json (from 20261213000005): adds server earnings_breakdown
--    from order_financial_snapshots + confirmed refunds (zero client calculation).
-- 2. _compute_day_summary_internal + get_branch_day_summary(p_branch_id, p_date):
--    single authoritative definition for Orders, In-progress, Food sales,
--    You receive, Missed, and On-time ready.
-- 3. get_portal_workspace (from 20261213000009): adds canonical rating_summary
--    (from restaurant_rating_aggregates + review_aspect_ratings >= 3),
--    verification_summary (documents + photos + optional kitchen video),
--    and uses _compute_day_summary_internal for today_summary.
-- 4. get_restaurant_analytics(p_restaurant_id, p_branch_id, p_from, p_to):
--    server-side analytics (by day/hour, top/slow dishes, acceptance rate,
--    avg prep vs promised, cancellations by reason code, missed, new vs repeat).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. Internal finance-access helper matching get_restaurant_financial_summary
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._caller_can_view_restaurant_finance(
    p_restaurant_id VARCHAR(80),
    p_uid UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF p_uid IS NULL THEN
        RETURN FALSE;
    END IF;
    IF public.is_admin(p_uid) THEN
        RETURN TRUE;
    END IF;
    IF EXISTS (
        SELECT 1 FROM public.restaurants r
        WHERE r.id = p_restaurant_id AND r.owner_user_id = p_uid
    ) THEN
        RETURN TRUE;
    END IF;
    RETURN EXISTS (
        SELECT 1
        FROM public.restaurant_members rm
        WHERE rm.restaurant_id = p_restaurant_id
          AND rm.user_id = p_uid
          AND rm.is_active = TRUE
          AND (
              rm.role::TEXT = 'OWNER'
              OR (
                  rm.role::TEXT = 'MANAGER'
                  AND COALESCE(rm.permissions, ARRAY[]::TEXT[]) && ARRAY['ALL', 'FINANCE', 'MANAGE_FINANCE', 'VIEW_FINANCE']
              )
          )
    );
END;
$$;

REVOKE ALL ON FUNCTION public._caller_can_view_restaurant_finance(VARCHAR, UUID) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 1. Recreate _portal_order_card_json (from 20261213000005) with earnings_breakdown
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._portal_order_card_json(p_order_id VARCHAR(80))
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT jsonb_build_object(
        'id', o.id,
        'order_number', o.order_number,
        'restaurant_id', o.restaurant_id,
        'branch_id', o.branch_id,
        'user_id', o.user_id,
        'status', o.status,
        'dining_option', o.dining_option,
        'subtotal_tzs', COALESCE(o.subtotal_tzs, 0),
        'delivery_fee_tzs', COALESCE(o.delivery_fee_tzs, 0),
        'service_fee_tzs', COALESCE(o.service_fee_tzs, 0),
        'total_tzs', COALESCE(o.total_tzs, 0),
        'special_instructions', o.special_instructions,
        'delivery_address', o.delivery_address,
        'customer_name', COALESCE(
            (SELECT NULLIF(trim(p.full_name), '') FROM public.profiles p WHERE p.id = o.user_id),
            'Customer'
        ),
        'payment_status', COALESCE(
            (
                SELECT pay.status::TEXT
                FROM public.payments pay
                WHERE pay.order_id = o.id
                ORDER BY CASE WHEN pay.status = 'SUCCESS' THEN 0 ELSE 1 END, pay.created_at DESC
                LIMIT 1
            ),
            o.payment_status::TEXT,
            'PENDING'
        ),
        'auto_accepted', COALESCE(o.auto_accepted, FALSE),
        'is_test_order', COALESCE(o.is_test_order, FALSE),
        'estimated_prep_minutes', o.estimated_prep_minutes,
        'estimated_ready_at', o.estimated_ready_at,
        'promised_at', o.promised_at,
        'accept_by_at', o.accept_by_at,
        'accepted_at', o.accepted_at,
        'preparing_at', o.preparing_at,
        'ready_at', o.ready_at,
        'out_for_delivery_at', o.out_for_delivery_at,
        'completed_at', o.completed_at,
        'cancelled_at', o.cancelled_at,
        'delayed_at', o.delayed_at,
        'delay_minutes', o.delay_minutes,
        'cancellation_reason', o.cancellation_reason,
        'cancellation_reason_code', o.cancellation_reason_code,
        'cancellation_source', o.cancellation_source,
        'reminder_count', COALESCE((SELECT COUNT(*)::INTEGER FROM public.order_reminders rem WHERE rem.order_id = o.id), 0),
        'created_at', o.created_at,
        'updated_at', o.updated_at,
        'earnings_breakdown', (
            SELECT jsonb_build_object(
                'food_value_tzs', v_food,
                'delivery_fee_share_tzs', v_deliv,
                'commission_bps', v_comm_bps,
                'commission_pct', ROUND(v_comm_bps::NUMERIC / 100.0, 2),
                'commission_tzs', v_comm_tzs,
                'commission_reason', v_comm_reason,
                'refunds_tzs', v_refunds,
                'you_receive_tzs', CASE
                    WHEN o.status = 'CANCELLED' THEN 0
                    ELSE GREATEST(0, v_net_before_refund - v_refunds)
                END,
                'customer_service_fee_tzs', COALESCE(ofs.customer_service_fee_tzs, o.service_fee_tzs, 0),
                'customer_total_tzs', COALESCE(o.total_tzs, 0),
                'has_snapshot', (ofs.order_id IS NOT NULL)
            )
            FROM (
                SELECT
                    COALESCE(ofs.gross_food_sales_tzs, o.subtotal_tzs, 0)::BIGINT AS v_food,
                    COALESCE(
                        ofs.restaurant_delivery_fee_tzs,
                        CASE WHEN COALESCE(o.dining_option, 'Delivery') = 'Delivery' THEN COALESCE(o.delivery_fee_tzs, 0) ELSE 0 END
                    )::BIGINT AS v_deliv,
                    COALESCE(ofs.commission_basis_points_snapshot, 0)::INTEGER AS v_comm_bps,
                    COALESCE(ofs.platform_commission_tzs, 0)::BIGINT AS v_comm_tzs,
                    COALESCE(
                        ofs.restaurant_net_payable_tzs,
                        GREATEST(0, COALESCE(o.subtotal_tzs, 0) + CASE WHEN COALESCE(o.dining_option, 'Delivery') = 'Delivery' THEN COALESCE(o.delivery_fee_tzs, 0) ELSE 0 END - COALESCE(ofs.platform_commission_tzs, 0))
                    )::BIGINT AS v_net_before_refund,
                    COALESCE(
                        (
                            SELECT SUM(COALESCE(rr.requested_amount_tzs, 0))::BIGINT
                            FROM public.refund_requests rr
                            WHERE rr.order_id = o.id
                              AND rr.status::TEXT IN ('APPROVED', 'PROCESSING', 'COMPLETED', 'CONFIRMED', 'SETTLED')
                        ),
                        0
                    )::BIGINT AS v_refunds,
                    CASE
                        WHEN COALESCE(ofs.commission_basis_points_snapshot, 0) = 0
                             AND COALESCE(o.dining_option, 'Delivery') = 'Dine-In'
                            THEN 'Dine-in: 0%'
                        WHEN COALESCE(ofs.commission_basis_points_snapshot, 0) = 0
                             AND r.launched_at IS NOT NULL
                             AND o.created_at <= (r.launched_at + INTERVAL '30 days')
                            THEN 'First 30 days: 0%'
                        WHEN COALESCE(ofs.commission_basis_points_snapshot, 0) = 0
                            THEN '0% commission'
                        ELSE COALESCE(o.dining_option, 'Delivery') || ': ' || TRIM(TRAILING '.00' FROM TO_CHAR(COALESCE(ofs.commission_basis_points_snapshot, 0)::NUMERIC / 100.0, 'FM999990.00')) || '%'
                    END AS v_comm_reason
            ) calc
        ),
        'items', COALESCE(
            (
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'id', oi.id,
                        'menu_item_id', oi.menu_item_id,
                        'item_name_snapshot', oi.item_name_snapshot,
                        'quantity', oi.quantity,
                        'unit_price_tzs', oi.unit_price_tzs,
                        'total_price_tzs', oi.total_price_tzs,
                        'selected_modifiers', COALESCE(oi.selected_modifiers, '[]'::JSONB),
                        'special_notes', oi.special_notes
                    )
                    ORDER BY oi.created_at ASC
                )
                FROM public.order_items oi
                WHERE oi.order_id = o.id
            ),
            '[]'::JSONB
        )
    )
    FROM public.orders o
    JOIN public.restaurants r ON r.id = o.restaurant_id
    LEFT JOIN public.order_financial_snapshots ofs ON ofs.order_id = o.id
    WHERE o.id = p_order_id;
$$;

-- ----------------------------------------------------------------------------
-- 2. Single Authoritative Day Summary: _compute_day_summary_internal + get_branch_day_summary
--    Definitions:
--      Orders       = paid orders placed today (EAT), not cancelled
--      In progress  = paid orders placed today still active (not completed/cancelled)
--      Food sales   = food value of paid non-cancelled orders placed today
--      You receive  = net after commission and confirmed refunds (NULL if no finance access)
--      Missed       = auto-cancelled not accepted in time
--      On time      = ready_at <= COALESCE(promised_at, estimated_ready_at)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._compute_day_summary_internal(
    p_restaurant_id VARCHAR(80),
    p_branch_id     UUID,
    p_date          DATE,
    p_include_finance BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_date DATE := COALESCE(p_date, (clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE);
    v_day_start TIMESTAMPTZ := (v_date::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_day_end TIMESTAMPTZ := ((v_date + 1)::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_orders_count INTEGER := 0;
    v_in_progress_count INTEGER := 0;
    v_unpaid_pending_count INTEGER := 0;
    v_missed_count INTEGER := 0;
    v_food_sales_tzs BIGINT := 0;
    v_commission_tzs BIGINT := 0;
    v_refunds_tzs BIGINT := 0;
    v_you_receive_tzs BIGINT := 0;
    v_ready_evaluated INTEGER := 0;
    v_on_time_ready INTEGER := 0;
    v_median_accept_seconds NUMERIC := NULL;
    v_reviews_today_count INTEGER := 0;
    v_avg_rating_today NUMERIC := NULL;
BEGIN
    WITH day_orders AS (
        SELECT
            o.id,
            o.status,
            o.dining_option,
            o.subtotal_tzs,
            o.delivery_fee_tzs,
            o.accepted_at,
            o.ready_at,
            o.promised_at,
            o.estimated_ready_at,
            o.cancellation_source,
            o.cancellation_reason,
            o.cancellation_reason_code,
            COALESCE(
                (
                    SELECT pay.status::TEXT
                    FROM public.payments pay
                    WHERE pay.order_id = o.id
                    ORDER BY CASE WHEN pay.status = 'SUCCESS' THEN 0 ELSE 1 END, pay.created_at DESC
                    LIMIT 1
                ),
                o.payment_status::TEXT,
                'PENDING'
            ) AS eff_payment_status,
            (
                SELECT pay.confirmed_at
                FROM public.payments pay
                WHERE pay.order_id = o.id AND pay.status = 'SUCCESS'
                ORDER BY pay.confirmed_at ASC NULLS LAST
                LIMIT 1
            ) AS payment_confirmed_at,
            ofs.gross_food_sales_tzs,
            ofs.restaurant_delivery_fee_tzs,
            ofs.platform_commission_tzs,
            ofs.restaurant_net_payable_tzs,
            COALESCE(
                (
                    SELECT SUM(COALESCE(rr.requested_amount_tzs, 0))::BIGINT
                    FROM public.refund_requests rr
                    WHERE rr.order_id = o.id
                      AND rr.status::TEXT IN ('APPROVED', 'PROCESSING', 'COMPLETED', 'CONFIRMED', 'SETTLED')
                ),
                0
            ) AS order_refunds_tzs
        FROM public.orders o
        LEFT JOIN public.order_financial_snapshots ofs ON ofs.order_id = o.id
        WHERE o.restaurant_id = p_restaurant_id
          AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
          AND COALESCE(o.is_test_order, FALSE) = FALSE
          AND o.created_at >= v_day_start
          AND o.created_at < v_day_end
    )
    SELECT
        COUNT(*) FILTER (WHERE eff_payment_status = 'SUCCESS' AND status <> 'CANCELLED')::INTEGER,
        COUNT(*) FILTER (
            WHERE eff_payment_status = 'SUCCESS'
              AND status IN ('PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY')
        )::INTEGER,
        COUNT(*) FILTER (WHERE eff_payment_status <> 'SUCCESS' AND status = 'PENDING')::INTEGER,
        COUNT(*) FILTER (
            WHERE status = 'CANCELLED'
              AND cancellation_source = 'SYSTEM'
              AND (
                  cancellation_reason_code IN ('NOT_ACCEPTED_IN_TIME', 'ACCEPT_TIMEOUT')
                  OR cancellation_reason = 'NOT_ACCEPTED_IN_TIME'
              )
        )::INTEGER,
        COALESCE(
            SUM(COALESCE(gross_food_sales_tzs, subtotal_tzs, 0))
                FILTER (WHERE eff_payment_status = 'SUCCESS' AND status <> 'CANCELLED'),
            0
        )::BIGINT,
        COALESCE(
            SUM(COALESCE(platform_commission_tzs, 0))
                FILTER (WHERE eff_payment_status = 'SUCCESS' AND status <> 'CANCELLED'),
            0
        )::BIGINT,
        COALESCE(
            SUM(order_refunds_tzs)
                FILTER (WHERE eff_payment_status = 'SUCCESS' AND status <> 'CANCELLED'),
            0
        )::BIGINT,
        COALESCE(
            SUM(
                GREATEST(
                    0,
                    COALESCE(
                        restaurant_net_payable_tzs,
                        COALESCE(subtotal_tzs, 0) + CASE WHEN COALESCE(dining_option, 'Delivery') = 'Delivery' THEN COALESCE(delivery_fee_tzs, 0) ELSE 0 END - COALESCE(platform_commission_tzs, 0)
                    ) - order_refunds_tzs
                )
            ) FILTER (WHERE eff_payment_status = 'SUCCESS' AND status <> 'CANCELLED'),
            0
        )::BIGINT,
        COUNT(*) FILTER (
            WHERE eff_payment_status = 'SUCCESS'
              AND status <> 'CANCELLED'
              AND ready_at IS NOT NULL
              AND COALESCE(promised_at, estimated_ready_at) IS NOT NULL
        )::INTEGER,
        COUNT(*) FILTER (
            WHERE eff_payment_status = 'SUCCESS'
              AND status <> 'CANCELLED'
              AND ready_at IS NOT NULL
              AND COALESCE(promised_at, estimated_ready_at) IS NOT NULL
              AND ready_at <= COALESCE(promised_at, estimated_ready_at)
        )::INTEGER,
        percentile_cont(0.5) WITHIN GROUP (
            ORDER BY EXTRACT(EPOCH FROM (accepted_at - payment_confirmed_at))
        ) FILTER (
            WHERE accepted_at IS NOT NULL
              AND payment_confirmed_at IS NOT NULL
              AND accepted_at >= payment_confirmed_at
        )
    INTO
        v_orders_count,
        v_in_progress_count,
        v_unpaid_pending_count,
        v_missed_count,
        v_food_sales_tzs,
        v_commission_tzs,
        v_refunds_tzs,
        v_you_receive_tzs,
        v_ready_evaluated,
        v_on_time_ready,
        v_median_accept_seconds
    FROM day_orders;

    SELECT
        COUNT(*)::INTEGER,
        CASE WHEN COUNT(*) > 0 THEN ROUND(AVG(rev.rating)::NUMERIC, 2) ELSE NULL END
    INTO v_reviews_today_count, v_avg_rating_today
    FROM public.reviews rev
    WHERE rev.restaurant_id = p_restaurant_id
      AND rev.rating IS NOT NULL
      AND rev.rating BETWEEN 1 AND 5
      AND COALESCE(rev.moderation_status::TEXT, 'PUBLISHED') = 'PUBLISHED'
      AND rev.created_at >= v_day_start
      AND rev.created_at < v_day_end;

    RETURN jsonb_build_object(
        'date', v_date,
        'restaurant_id', p_restaurant_id,
        'branch_id', p_branch_id,
        'can_view_finance', p_include_finance,
        'orders_count', v_orders_count,
        'in_progress_orders_count', v_in_progress_count,
        'unpaid_pending_count', v_unpaid_pending_count,
        'missed_orders_count', v_missed_count,
        'food_sales_tzs', CASE WHEN p_include_finance THEN v_food_sales_tzs ELSE NULL END,
        'mlohub_commission_tzs', CASE WHEN p_include_finance THEN v_commission_tzs ELSE NULL END,
        'refunds_tzs', CASE WHEN p_include_finance THEN v_refunds_tzs ELSE NULL END,
        'net_earnings_tzs', CASE WHEN p_include_finance THEN v_you_receive_tzs ELSE NULL END,
        'you_receive_tzs', CASE WHEN p_include_finance THEN v_you_receive_tzs ELSE NULL END,
        'median_accept_seconds', CASE WHEN v_median_accept_seconds IS NOT NULL THEN ROUND(v_median_accept_seconds)::INTEGER ELSE NULL END,
        'on_time_ready_count', v_on_time_ready,
        'ready_evaluated_count', v_ready_evaluated,
        'on_time_ready_rate_pct', CASE WHEN v_ready_evaluated > 0 THEN ROUND((v_on_time_ready::NUMERIC / v_ready_evaluated::NUMERIC) * 100.0, 1) ELSE NULL END,
        'average_rating_today', v_avg_rating_today,
        'reviews_count_today', v_reviews_today_count
    );
END;
$$;

REVOKE ALL ON FUNCTION public._compute_day_summary_internal(VARCHAR, UUID, DATE, BOOLEAN) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_branch_day_summary(
    p_branch_id UUID,
    p_date      DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_restaurant_id VARCHAR(80);
    v_can_view_finance BOOLEAN := FALSE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT b.restaurant_id INTO v_restaurant_id
    FROM public.restaurant_branches b
    WHERE b.id = p_branch_id;

    IF v_restaurant_id IS NULL THEN
        RAISE EXCEPTION '404 Not Found: Branch % not found.', p_branch_id;
    END IF;

    IF NOT public.is_admin(v_uid) AND NOT public.is_restaurant_member(v_restaurant_id) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
    END IF;

    v_can_view_finance := public._caller_can_view_restaurant_finance(v_restaurant_id, v_uid);
    RETURN public._compute_day_summary_internal(v_restaurant_id, p_branch_id, p_date, v_can_view_finance);
END;
$$;

REVOKE ALL ON FUNCTION public.get_branch_day_summary(UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_branch_day_summary(UUID, DATE) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. Recreate get_portal_workspace (from 20261213000009) adding:
--    - rating_summary (canonical restaurant_rating_aggregates + aspects >= 3)
--    - verification_summary (documents + photos + optional kitchen video)
--    - today_summary powered by _compute_day_summary_internal
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_portal_workspace(
    p_restaurant_id VARCHAR(80),
    p_branch_id     UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_now TIMESTAMPTZ := clock_timestamp();
    v_today_start TIMESTAMPTZ := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_today_date DATE := (v_now AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE;
    v_restaurant JSONB;
    v_branches JSONB;
    v_active_orders JSONB;
    v_counts JSONB;
    v_today_summary JSONB := NULL;
    v_rating_summary JSONB := NULL;
    v_verification_summary JSONB := NULL;
    v_last_updated_at TIMESTAMPTZ;
    v_active_branch_count INTEGER := 0;
    v_non_owner_staff_count INTEGER := 0;
    v_online_devices_count INTEGER := 0;
    v_open_disputes_count INTEGER := 0;
    v_can_view_finance BOOLEAN := FALSE;
    v_docs_approved BOOLEAN := FALSE;
    v_photos_approved BOOLEAN := FALSE;
    v_video_status TEXT := 'NONE';
    v_rest_is_verified BOOLEAN := FALSE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF NOT public.is_admin(v_uid) AND NOT public.is_restaurant_member(p_restaurant_id) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
    END IF;

    IF p_branch_id IS NOT NULL THEN
        PERFORM 1
        FROM public.restaurant_branches
        WHERE id = p_branch_id AND restaurant_id = p_restaurant_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION '404 Not Found: Branch % does not belong to restaurant %.', p_branch_id, p_restaurant_id;
        END IF;
    END IF;

    v_can_view_finance := public._caller_can_view_restaurant_finance(p_restaurant_id, v_uid);

    SELECT COUNT(*)::INTEGER INTO v_active_branch_count
    FROM public.restaurant_branches b
    WHERE b.restaurant_id = p_restaurant_id AND COALESCE(b.is_active, TRUE) = TRUE;

    SELECT COUNT(*)::INTEGER INTO v_non_owner_staff_count
    FROM public.restaurant_members rm
    WHERE rm.restaurant_id = p_restaurant_id
      AND rm.is_active = TRUE
      AND rm.role::TEXT <> 'OWNER';

    SELECT COUNT(*)::INTEGER INTO v_online_devices_count
    FROM public.branch_device_sessions s
    JOIN public.restaurant_branches b ON b.id = s.branch_id
    WHERE b.restaurant_id = p_restaurant_id
      AND (p_branch_id IS NULL OR s.branch_id = p_branch_id)
      AND s.last_seen_at >= (v_now - INTERVAL '3 minutes');

    SELECT (
        (
            SELECT COUNT(*)::INTEGER FROM public.refund_requests rr
            WHERE rr.restaurant_id = p_restaurant_id
              AND rr.status::TEXT IN ('PENDING', 'REQUESTED', 'UNDER_REVIEW', 'FAILED')
        ) + (
            SELECT COUNT(*)::INTEGER FROM public.financial_disputes fd
            WHERE fd.restaurant_id = p_restaurant_id
              AND fd.status::TEXT IN ('OPEN', 'UNDER_REVIEW', 'PENDING')
        )
    ) INTO v_open_disputes_count;

    -- Canonical verification summary (documents + photos + optional kitchen video)
    SELECT COALESCE(r.is_verified, FALSE) INTO v_rest_is_verified
    FROM public.restaurants r WHERE r.id = p_restaurant_id;

    SELECT (
        COUNT(DISTINCT d.document_type) FILTER (
            WHERE d.document_type::TEXT IN ('BUSINESS_LICENSE', 'TIN_DOCUMENT', 'FOOD_OPERATION_DOCUMENT')
              AND d.verification_status::TEXT = 'APPROVED'
        ) >= 3
    ) INTO v_docs_approved
    FROM public.restaurant_verification_documents d
    WHERE d.restaurant_id = p_restaurant_id;

    BEGIN
        SELECT
            (
                COUNT(DISTINCT e.kind) FILTER (
                    WHERE e.kind IN ('STOREFRONT', 'KITCHEN') AND e.status = 'ACCEPTED'
                ) >= 2
            ),
            COALESCE(
                (
                    SELECT CASE
                        WHEN e2.status = 'ACCEPTED' THEN 'APPROVED'
                        WHEN e2.status = 'PENDING' THEN 'PENDING'
                        ELSE 'NONE'
                    END
                    FROM public.restaurant_store_evidence e2
                    JOIN public.restaurant_applications ra2 ON ra2.id = e2.application_id
                    WHERE ra2.restaurant_id = p_restaurant_id AND e2.kind = 'VIDEO'
                    ORDER BY e2.created_at DESC
                    LIMIT 1
                ),
                'NONE'
            )
        INTO v_photos_approved, v_video_status
        FROM public.restaurant_store_evidence e
        JOIN public.restaurant_applications ra ON ra.id = e.application_id
        WHERE ra.restaurant_id = p_restaurant_id;
    EXCEPTION WHEN OTHERS THEN
        v_photos_approved := v_rest_is_verified;
        v_video_status := 'NONE';
    END;

    v_verification_summary := jsonb_build_object(
        'documents_approved', COALESCE(v_docs_approved, FALSE) OR v_rest_is_verified,
        'photos_approved', COALESCE(v_photos_approved, FALSE) OR v_rest_is_verified,
        'is_verified', v_rest_is_verified OR (COALESCE(v_docs_approved, FALSE) AND COALESCE(v_photos_approved, FALSE)),
        'kitchen_video_status', COALESCE(v_video_status, 'NONE')
    );

    -- Canonical rating summary from restaurant_rating_aggregates + real review_aspect_ratings (>= 3 only)
    SELECT jsonb_build_object(
        'average', CASE
            WHEN COALESCE(agg.verified_review_count, 0) >= 3 THEN ROUND(agg.average_rating::NUMERIC, 1)
            ELSE NULL
        END,
        'raw_average', CASE
            WHEN COALESCE(agg.verified_review_count, 0) > 0 THEN ROUND(agg.average_rating::NUMERIC, 2)
            ELSE NULL
        END,
        'count', COALESCE(agg.verified_review_count, 0),
        'is_new', COALESCE(agg.verified_review_count, 0) < 3,
        'star_counts', jsonb_build_object(
            '1', COALESCE(agg.rating_1_count, 0),
            '2', COALESCE(agg.rating_2_count, 0),
            '3', COALESCE(agg.rating_3_count, 0),
            '4', COALESCE(agg.rating_4_count, 0),
            '5', COALESCE(agg.rating_5_count, 0)
        ),
        'aspects', COALESCE(
            (
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'aspect_type', a.aspect_type::TEXT,
                        'average', ROUND(AVG(a.rating_value)::NUMERIC, 1),
                        'count', COUNT(*)::INTEGER
                    )
                    ORDER BY a.aspect_type::TEXT
                )
                FROM public.review_aspect_ratings a
                JOIN public.reviews rev ON rev.id = a.review_id
                WHERE rev.restaurant_id = p_restaurant_id
                  AND COALESCE(rev.moderation_status::TEXT, 'PUBLISHED') = 'PUBLISHED'
                GROUP BY a.aspect_type
                HAVING COUNT(*) >= 3
            ),
            '[]'::JSONB
        )
    )
    INTO v_rating_summary
    FROM public.restaurants r
    LEFT JOIN public.restaurant_rating_aggregates agg ON agg.restaurant_id = r.id
    WHERE r.id = p_restaurant_id;

    SELECT jsonb_build_object(
        'id', r.id,
        'name', r.name,
        'slug', r.slug,
        'cuisine_type', r.cuisine,
        'business_type', r.business_type,
        'portal_simple_mode_override', r.portal_simple_mode,
        'portal_simple_mode', COALESCE(
            r.portal_simple_mode,
            (
                upper(COALESCE(r.business_type, '')) = 'MAMA_LISHE'
                OR (v_active_branch_count <= 1 AND v_non_owner_staff_count = 0)
            )
        ),
        'simple_mode_default_reason', CASE
            WHEN r.portal_simple_mode IS NOT NULL THEN 'MANUAL'
            WHEN upper(COALESCE(r.business_type, '')) = 'MAMA_LISHE' THEN 'MAMA_LISHE'
            WHEN v_active_branch_count <= 1 AND v_non_owner_staff_count = 0 THEN 'SOLO_SINGLE_BRANCH'
            ELSE NULL
        END,
        'is_open', COALESCE(r.is_open, FALSE),
        'is_published', COALESCE(r.is_published, FALSE),
        'is_verified', (v_verification_summary->>'is_verified')::BOOLEAN,
        'launch_status', r.launch_status,
        'verification_status', r.verification_status,
        'rating', (v_rating_summary->>'average')::NUMERIC,
        'reviews_count', COALESCE((v_rating_summary->>'count')::INTEGER, 0),
        'neighborhood', r.neighborhood,
        'cover_image_url', r.cover_image_url,
        'logo_url', r.logo_url,
        'launched_at', r.launched_at
    )
    INTO v_restaurant
    FROM public.restaurants r
    WHERE r.id = p_restaurant_id;

    IF v_restaurant IS NULL THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % not found.', p_restaurant_id;
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', b.id,
                'restaurant_id', b.restaurant_id,
                'name', b.name,
                'address', b.address,
                'ward', b.ward,
                'district', b.district,
                'region', b.region,
                'phone', b.phone,
                'operational_mode', COALESCE(b.operational_mode, 'OPEN'),
                'paused_until', b.paused_until,
                'pause_reason', b.pause_reason,
                'busy_delay_minutes', COALESCE(b.busy_delay_minutes, 0),
                'base_prep_minutes', COALESCE(b.base_prep_minutes, 20),
                'usual_prep_minutes', COALESCE(b.usual_prep_minutes, b.base_prep_minutes, 20),
                'min_prep_minutes', COALESCE(b.min_prep_minutes, 10),
                'max_prep_minutes', COALESCE(b.max_prep_minutes, 60),
                'auto_accept_enabled', COALESCE(b.auto_accept_enabled, FALSE),
                'auto_accept_max_tzs', COALESCE(b.auto_accept_max_tzs, 150000),
                'auto_accept_max_items', COALESCE(b.auto_accept_max_items, 15),
                'kitchen_staff_can_accept', COALESCE(b.kitchen_staff_can_accept, TRUE),
                'prices_confirmed_at', b.prices_confirmed_at,
                'portal_heartbeat_at', b.portal_heartbeat_at,
                'kitchen_online', (
                    (b.portal_heartbeat_at IS NOT NULL AND b.portal_heartbeat_at >= (v_now - INTERVAL '3 minutes'))
                    OR EXISTS (
                        SELECT 1 FROM public.branch_device_sessions s
                        WHERE s.branch_id = b.id
                          AND s.last_seen_at >= (v_now - INTERVAL '3 minutes')
                    )
                ),
                'is_active', COALESCE(b.is_active, TRUE),
                'latitude', b.latitude,
                'longitude', b.longitude,
                'opening_hours', b.opening_hours,
                'created_at', b.created_at,
                'updated_at', b.updated_at
            )
            ORDER BY b.created_at ASC
        ),
        '[]'::JSONB
    )
    INTO v_branches
    FROM public.restaurant_branches b
    WHERE b.restaurant_id = p_restaurant_id;

    SELECT
        COALESCE(jsonb_agg(public._portal_order_card_json(o.id) ORDER BY o.created_at DESC), '[]'::JSONB),
        MAX(o.updated_at)
    INTO v_active_orders, v_last_updated_at
    FROM public.orders o
    WHERE o.restaurant_id = p_restaurant_id
      AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
      AND (
          o.status IN ('PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY')
          OR (o.status IN ('COMPLETED', 'CANCELLED') AND o.created_at >= v_today_start)
      );

    SELECT jsonb_build_object(
        'pending_orders', (
            SELECT COUNT(*)::INTEGER FROM public.orders o
            WHERE o.restaurant_id = p_restaurant_id
              AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
              AND o.status = 'PENDING'
        ),
        'kitchen_orders', (
            SELECT COUNT(*)::INTEGER FROM public.orders o
            WHERE o.restaurant_id = p_restaurant_id
              AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
              AND o.status IN ('ACCEPTED', 'PREPARING', 'READY')
        ),
        'active_orders', (
            SELECT COUNT(*)::INTEGER FROM public.orders o
            WHERE o.restaurant_id = p_restaurant_id
              AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
              AND o.status IN ('PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY')
        ),
        'menu_items', (
            SELECT COUNT(*)::INTEGER FROM public.menu_items m
            WHERE m.restaurant_id = p_restaurant_id
        ),
        'pending_reservations', (
            SELECT COUNT(*)::INTEGER FROM public.reservations res
            WHERE res.restaurant_id = p_restaurant_id AND res.status::TEXT = 'PENDING'
        ),
        'open_custom_meals', (
            SELECT COUNT(*)::INTEGER FROM public.custom_meal_invitations inv
            WHERE inv.restaurant_id = p_restaurant_id AND inv.status::TEXT IN ('INVITED', 'PENDING', 'OPEN')
        ),
        'reviews_count', COALESCE((v_rating_summary->>'count')::INTEGER, 0),
        'staff_count', (
            SELECT COUNT(*)::INTEGER FROM public.restaurant_members rm
            WHERE rm.restaurant_id = p_restaurant_id AND rm.is_active = TRUE
        ),
        'open_disputes_count', v_open_disputes_count,
        'online_devices_count', v_online_devices_count
    )
    INTO v_counts;

    v_today_summary := public._compute_day_summary_internal(p_restaurant_id, p_branch_id, v_today_date, v_can_view_finance);

    RETURN jsonb_build_object(
        'restaurant', v_restaurant,
        'branches', v_branches,
        'counts', v_counts,
        'active_orders', v_active_orders,
        'today_summary', v_today_summary,
        'rating_summary', v_rating_summary,
        'verification_summary', v_verification_summary,
        'last_updated_at', COALESCE(v_last_updated_at, v_now),
        'server_now', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_portal_workspace(VARCHAR, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_portal_workspace(VARCHAR, UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. Server-Side Restaurant Analytics: get_restaurant_analytics
--    Orders by day & hour, top/slow dishes, acceptance rate, avg prep vs promised,
--    cancellations by reason code, missed orders, new vs repeat customers (counts only).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_restaurant_analytics(
    p_restaurant_id VARCHAR(80),
    p_branch_id     UUID DEFAULT NULL,
    p_from          DATE DEFAULT NULL,
    p_to            DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_is_admin BOOLEAN := FALSE;
    v_role TEXT := NULL;
    v_can_view_finance BOOLEAN := FALSE;
    v_to_date DATE := COALESCE(p_to, (clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE);
    v_from_date DATE := COALESCE(p_from, v_to_date - 29);
    v_start TIMESTAMPTZ := (v_from_date::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_end TIMESTAMPTZ := ((v_to_date + 1)::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_totals JSONB;
    v_by_day JSONB;
    v_by_hour JSONB;
    v_top_dishes JSONB;
    v_slow_dishes JSONB;
    v_cancellations JSONB;
    v_customers JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    v_is_admin := public.is_admin(v_uid);

    SELECT rm.role::TEXT INTO v_role
    FROM public.restaurant_members rm
    WHERE rm.restaurant_id = p_restaurant_id
      AND rm.user_id = v_uid
      AND rm.is_active = TRUE
    LIMIT 1;

    IF NOT v_is_admin AND v_role IS NULL THEN
        IF EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id = p_restaurant_id AND r.owner_user_id = v_uid) THEN
            v_role := 'OWNER';
        END IF;
    END IF;

    IF NOT v_is_admin AND COALESCE(v_role, '') NOT IN ('OWNER', 'MANAGER') THEN
        RAISE EXCEPTION '403 Forbidden: Analytics are restricted to restaurant owners and managers.';
    END IF;

    v_can_view_finance := public._caller_can_view_restaurant_finance(p_restaurant_id, v_uid);

    -- Totals
    WITH scoped AS (
        SELECT
            o.id,
            o.status,
            o.dining_option,
            o.subtotal_tzs,
            o.delivery_fee_tzs,
            o.accepted_at,
            o.ready_at,
            o.promised_at,
            o.estimated_ready_at,
            o.estimated_prep_minutes,
            o.cancellation_source,
            o.cancellation_reason,
            o.cancellation_reason_code,
            o.created_at,
            COALESCE(
                (
                    SELECT pay.status::TEXT FROM public.payments pay
                    WHERE pay.order_id = o.id
                    ORDER BY CASE WHEN pay.status = 'SUCCESS' THEN 0 ELSE 1 END, pay.created_at DESC
                    LIMIT 1
                ),
                o.payment_status::TEXT,
                'PENDING'
            ) AS eff_payment_status,
            ofs.gross_food_sales_tzs,
            ofs.platform_commission_tzs,
            ofs.restaurant_net_payable_tzs,
            COALESCE(
                (
                    SELECT SUM(COALESCE(rr.requested_amount_tzs, 0))::BIGINT
                    FROM public.refund_requests rr
                    WHERE rr.order_id = o.id
                      AND rr.status::TEXT IN ('APPROVED', 'PROCESSING', 'COMPLETED', 'CONFIRMED', 'SETTLED')
                ),
                0
            ) AS order_refunds_tzs
        FROM public.orders o
        LEFT JOIN public.order_financial_snapshots ofs ON ofs.order_id = o.id
        WHERE o.restaurant_id = p_restaurant_id
          AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
          AND COALESCE(o.is_test_order, FALSE) = FALSE
          AND o.created_at >= v_start
          AND o.created_at < v_end
    )
    SELECT jsonb_build_object(
        'orders_count', COUNT(*) FILTER (WHERE eff_payment_status = 'SUCCESS' AND status <> 'CANCELLED')::INTEGER,
        'paid_attempts_count', COUNT(*) FILTER (WHERE eff_payment_status = 'SUCCESS')::INTEGER,
        'missed_orders_count', COUNT(*) FILTER (
            WHERE status = 'CANCELLED'
              AND cancellation_source = 'SYSTEM'
              AND (cancellation_reason_code IN ('NOT_ACCEPTED_IN_TIME', 'ACCEPT_TIMEOUT') OR cancellation_reason = 'NOT_ACCEPTED_IN_TIME')
        )::INTEGER,
        'acceptance_rate_pct', CASE
            WHEN COUNT(*) FILTER (WHERE eff_payment_status = 'SUCCESS') > 0 THEN
                ROUND(
                    (COUNT(*) FILTER (WHERE eff_payment_status = 'SUCCESS' AND accepted_at IS NOT NULL)::NUMERIC
                     / COUNT(*) FILTER (WHERE eff_payment_status = 'SUCCESS')::NUMERIC) * 100.0,
                    1
                )
            ELSE NULL
        END,
        'avg_prep_minutes', ROUND(
            AVG(EXTRACT(EPOCH FROM (ready_at - accepted_at)) / 60.0)
                FILTER (WHERE accepted_at IS NOT NULL AND ready_at IS NOT NULL AND ready_at >= accepted_at),
            1
        ),
        'avg_promised_minutes', ROUND(
            AVG(estimated_prep_minutes::NUMERIC) FILTER (WHERE estimated_prep_minutes IS NOT NULL),
            1
        ),
        'on_time_ready_rate_pct', CASE
            WHEN COUNT(*) FILTER (WHERE eff_payment_status = 'SUCCESS' AND status <> 'CANCELLED' AND ready_at IS NOT NULL AND COALESCE(promised_at, estimated_ready_at) IS NOT NULL) > 0 THEN
                ROUND(
                    (COUNT(*) FILTER (WHERE eff_payment_status = 'SUCCESS' AND status <> 'CANCELLED' AND ready_at IS NOT NULL AND COALESCE(promised_at, estimated_ready_at) IS NOT NULL AND ready_at <= COALESCE(promised_at, estimated_ready_at))::NUMERIC
                     / COUNT(*) FILTER (WHERE eff_payment_status = 'SUCCESS' AND status <> 'CANCELLED' AND ready_at IS NOT NULL AND COALESCE(promised_at, estimated_ready_at) IS NOT NULL)::NUMERIC) * 100.0,
                    1
                )
            ELSE NULL
        END,
        'food_sales_tzs', CASE WHEN v_can_view_finance THEN
            COALESCE(SUM(COALESCE(gross_food_sales_tzs, subtotal_tzs, 0)) FILTER (WHERE eff_payment_status = 'SUCCESS' AND status <> 'CANCELLED'), 0)::BIGINT
            ELSE NULL END,
        'you_receive_tzs', CASE WHEN v_can_view_finance THEN
            COALESCE(SUM(GREATEST(0, COALESCE(restaurant_net_payable_tzs, COALESCE(subtotal_tzs, 0) + CASE WHEN COALESCE(dining_option, 'Delivery') = 'Delivery' THEN COALESCE(delivery_fee_tzs, 0) ELSE 0 END - COALESCE(platform_commission_tzs, 0)) - order_refunds_tzs)) FILTER (WHERE eff_payment_status = 'SUCCESS' AND status <> 'CANCELLED'), 0)::BIGINT
            ELSE NULL END,
        'can_view_finance', v_can_view_finance
    )
    INTO v_totals
    FROM scoped;

    -- Orders by day (EAT)
    SELECT COALESCE(jsonb_agg(row_json ORDER BY day_date ASC), '[]'::JSONB)
    INTO v_by_day
    FROM (
        SELECT
            (o.created_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE AS day_date,
            jsonb_build_object(
                'date', (o.created_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE,
                'orders', COUNT(*)::INTEGER,
                'food_sales_tzs', CASE WHEN v_can_view_finance THEN COALESCE(SUM(COALESCE(ofs.gross_food_sales_tzs, o.subtotal_tzs, 0)), 0)::BIGINT ELSE NULL END
            ) AS row_json
        FROM public.orders o
        LEFT JOIN public.order_financial_snapshots ofs ON ofs.order_id = o.id
        WHERE o.restaurant_id = p_restaurant_id
          AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
          AND COALESCE(o.is_test_order, FALSE) = FALSE
          AND o.status <> 'CANCELLED'
          AND o.payment_status = 'SUCCESS'
          AND o.created_at >= v_start AND o.created_at < v_end
        GROUP BY 1
    ) d;

    -- Orders by hour (0..23 EAT)
    SELECT COALESCE(jsonb_agg(row_json ORDER BY hr ASC), '[]'::JSONB)
    INTO v_by_hour
    FROM (
        SELECT
            EXTRACT(HOUR FROM (o.created_at AT TIME ZONE 'Africa/Dar_es_Salaam'))::INTEGER AS hr,
            jsonb_build_object(
                'hour', EXTRACT(HOUR FROM (o.created_at AT TIME ZONE 'Africa/Dar_es_Salaam'))::INTEGER,
                'orders', COUNT(*)::INTEGER
            ) AS row_json
        FROM public.orders o
        WHERE o.restaurant_id = p_restaurant_id
          AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
          AND COALESCE(o.is_test_order, FALSE) = FALSE
          AND o.status <> 'CANCELLED'
          AND o.payment_status = 'SUCCESS'
          AND o.created_at >= v_start AND o.created_at < v_end
        GROUP BY 1
    ) h;

    -- Top dishes
    SELECT COALESCE(jsonb_agg(row_json ORDER BY qty DESC, revenue_tzs DESC), '[]'::JSONB)
    INTO v_top_dishes
    FROM (
        SELECT
            oi.menu_item_id,
            MAX(oi.item_name_snapshot) AS dish_name,
            SUM(oi.quantity)::INTEGER AS qty,
            SUM(COALESCE(oi.total_price_tzs, oi.unit_price_tzs * oi.quantity))::BIGINT AS revenue_tzs,
            jsonb_build_object(
                'menu_item_id', oi.menu_item_id,
                'name', MAX(oi.item_name_snapshot),
                'qty', SUM(oi.quantity)::INTEGER,
                'revenue_tzs', CASE WHEN v_can_view_finance THEN SUM(COALESCE(oi.total_price_tzs, oi.unit_price_tzs * oi.quantity))::BIGINT ELSE NULL END
            ) AS row_json
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        WHERE o.restaurant_id = p_restaurant_id
          AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
          AND COALESCE(o.is_test_order, FALSE) = FALSE
          AND o.status <> 'CANCELLED'
          AND o.payment_status = 'SUCCESS'
          AND o.created_at >= v_start AND o.created_at < v_end
        GROUP BY oi.menu_item_id
        ORDER BY SUM(oi.quantity) DESC
        LIMIT 8
    ) td;

    -- Slow-selling active dishes (lowest sold qty in range)
    SELECT COALESCE(jsonb_agg(row_json ORDER BY qty ASC, dish_name ASC), '[]'::JSONB)
    INTO v_slow_dishes
    FROM (
        SELECT
            mi.id,
            mi.name AS dish_name,
            COALESCE(sold.qty, 0)::INTEGER AS qty,
            jsonb_build_object(
                'menu_item_id', mi.id,
                'name', mi.name,
                'qty', COALESCE(sold.qty, 0)::INTEGER
            ) AS row_json
        FROM public.menu_items mi
        LEFT JOIN (
            SELECT oi.menu_item_id, SUM(oi.quantity)::INTEGER AS qty
            FROM public.order_items oi
            JOIN public.orders o ON o.id = oi.order_id
            WHERE o.restaurant_id = p_restaurant_id
              AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
              AND COALESCE(o.is_test_order, FALSE) = FALSE
              AND o.status <> 'CANCELLED'
              AND o.payment_status = 'SUCCESS'
              AND o.created_at >= v_start AND o.created_at < v_end
            GROUP BY oi.menu_item_id
        ) sold ON sold.menu_item_id = mi.id
        WHERE mi.restaurant_id = p_restaurant_id
          AND COALESCE(mi.is_available, TRUE) = TRUE
        ORDER BY COALESCE(sold.qty, 0) ASC, mi.name ASC
        LIMIT 5
    ) sd;

    -- Cancellations by reason code
    SELECT COALESCE(jsonb_agg(row_json ORDER BY cnt DESC), '[]'::JSONB)
    INTO v_cancellations
    FROM (
        SELECT
            COALESCE(NULLIF(o.cancellation_reason_code, ''), NULLIF(o.cancellation_reason, ''), 'OTHER') AS reason_code,
            COUNT(*)::INTEGER AS cnt,
            jsonb_build_object(
                'reason_code', COALESCE(NULLIF(o.cancellation_reason_code, ''), NULLIF(o.cancellation_reason, ''), 'OTHER'),
                'count', COUNT(*)::INTEGER
            ) AS row_json
        FROM public.orders o
        WHERE o.restaurant_id = p_restaurant_id
          AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
          AND COALESCE(o.is_test_order, FALSE) = FALSE
          AND o.status = 'CANCELLED'
          AND o.created_at >= v_start AND o.created_at < v_end
        GROUP BY 1
    ) c;

    -- New vs repeat customers (counts only, zero customer PII)
    WITH period_customers AS (
        SELECT DISTINCT o.user_id
        FROM public.orders o
        WHERE o.restaurant_id = p_restaurant_id
          AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
          AND COALESCE(o.is_test_order, FALSE) = FALSE
          AND o.status <> 'CANCELLED'
          AND o.payment_status = 'SUCCESS'
          AND o.user_id IS NOT NULL
          AND o.created_at >= v_start AND o.created_at < v_end
    ),
    prior_orders AS (
        SELECT
            pc.user_id,
            EXISTS (
                SELECT 1 FROM public.orders prev
                WHERE prev.restaurant_id = p_restaurant_id
                  AND prev.user_id = pc.user_id
                  AND prev.status <> 'CANCELLED'
                  AND prev.payment_status = 'SUCCESS'
                  AND prev.created_at < v_start
            ) AS had_prior
        FROM period_customers pc
    )
    SELECT jsonb_build_object(
        'new_customers', COUNT(*) FILTER (WHERE NOT had_prior)::INTEGER,
        'repeat_customers', COUNT(*) FILTER (WHERE had_prior)::INTEGER
    )
    INTO v_customers
    FROM prior_orders;

    RETURN jsonb_build_object(
        'restaurant_id', p_restaurant_id,
        'branch_id', p_branch_id,
        'from_date', v_from_date,
        'to_date', v_to_date,
        'totals', v_totals,
        'orders_by_day', v_by_day,
        'orders_by_hour', v_by_hour,
        'top_dishes', v_top_dishes,
        'slow_dishes', v_slow_dishes,
        'cancellations_by_reason', v_cancellations,
        'customers', v_customers
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_restaurant_analytics(VARCHAR, UUID, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_restaurant_analytics(VARCHAR, UUID, DATE, DATE) TO authenticated, service_role;

COMMIT;
