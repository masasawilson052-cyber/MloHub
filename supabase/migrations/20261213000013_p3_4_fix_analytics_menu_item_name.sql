-- ============================================================================
-- P3-4 Follow-up: Fix menu_items name column in get_restaurant_analytics
-- Recreated from 20261213000011_p3_4_server_numbers_truth.sql
-- Diff: replaces mi.name with COALESCE(mi.name_en, mi.name_sw, 'Dish').
-- ============================================================================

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

    WITH scoped AS (
        SELECT
            o.id, o.status, o.dining_option, o.subtotal_tzs, o.delivery_fee_tzs,
            o.accepted_at, o.ready_at, o.promised_at, o.estimated_ready_at,
            o.estimated_prep_minutes, o.cancellation_source, o.cancellation_reason,
            o.cancellation_reason_code, o.created_at,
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

    SELECT COALESCE(jsonb_agg(row_json ORDER BY qty ASC, dish_name ASC), '[]'::JSONB)
    INTO v_slow_dishes
    FROM (
        SELECT
            mi.id,
            COALESCE(mi.name_en, mi.name_sw, 'Dish') AS dish_name,
            COALESCE(sold.qty, 0)::INTEGER AS qty,
            jsonb_build_object(
                'menu_item_id', mi.id,
                'name', COALESCE(mi.name_en, mi.name_sw, 'Dish'),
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
        ORDER BY COALESCE(sold.qty, 0) ASC, COALESCE(mi.name_en, mi.name_sw, 'Dish') ASC
        LIMIT 5
    ) sd;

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
