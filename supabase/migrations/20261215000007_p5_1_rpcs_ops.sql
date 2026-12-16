-- ============================================================================
-- P5-1: Operations Admin RPCs (ops.view, ops.act)
-- ============================================================================

-- Source: 20261214000008_p4_2_cash_portal_and_ops_visibility.sql -> permission: ops.view
CREATE OR REPLACE FUNCTION public.get_admin_live_ops()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_day_start TIMESTAMPTZ;
    v_day_end TIMESTAMPTZ;
    v_counts JSONB;
    v_problems JSONB;
    v_silent_branches JSONB;
    v_open_incidents JSONB;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT (auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin', 'service_role'))
       AND NOT public.has_admin_permission('ops.view')) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    v_day_start := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_day_end := v_day_start + INTERVAL '1 day';

    SELECT jsonb_build_object(
        'waiting_for_payment', COUNT(*) FILTER (
            WHERE o.status NOT IN ('CANCELLED'::public.order_status_enum, 'COMPLETED'::public.order_status_enum)
              AND o.payment_status = 'PENDING'::public.payment_status_enum
        ),
        'waiting_for_restaurant', COUNT(*) FILTER (
            WHERE o.status = 'PENDING'::public.order_status_enum
              AND o.payment_status IN ('SUCCESS'::public.payment_status_enum, 'PENDING_CASH'::public.payment_status_enum)
        ),
        'cooking', COUNT(*) FILTER (
            WHERE o.status IN ('ACCEPTED'::public.order_status_enum, 'PREPARING'::public.order_status_enum)
        ),
        'ready', COUNT(*) FILTER (
            WHERE o.status = 'READY'::public.order_status_enum
        ),
        'on_the_way', COUNT(*) FILTER (
            WHERE o.status = 'OUT_FOR_DELIVERY'::public.order_status_enum
        ),
        'completed_today', COUNT(*) FILTER (
            WHERE o.status = 'COMPLETED'::public.order_status_enum
              AND COALESCE(o.completed_at, o.updated_at) >= v_day_start
              AND COALESCE(o.completed_at, o.updated_at) < v_day_end
        ),
        'cancelled_today', COUNT(*) FILTER (
            WHERE o.status = 'CANCELLED'::public.order_status_enum
              AND COALESCE(o.cancelled_at, o.updated_at) >= v_day_start
              AND COALESCE(o.cancelled_at, o.updated_at) < v_day_end
        )
    )
    INTO v_counts
    FROM public.orders o;

    WITH raw_problems AS (
        SELECT
            'PAYMENT_STUCK:' || o.id AS problem_id,
            'PAYMENT_STUCK'::TEXT AS problem_type,
            CASE WHEN EXTRACT(EPOCH FROM (v_now - o.created_at)) / 60.0 >= 20 THEN 'RED' ELSE 'ORANGE' END AS severity,
            CASE WHEN EXTRACT(EPOCH FROM (v_now - o.created_at)) / 60.0 >= 20 THEN 2 ELSE 1 END AS severity_rank,
            GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - o.created_at)) / 60.0))::INTEGER AS minutes,
            o.id AS order_id, o.order_number, o.status::TEXT AS order_status, o.payment_status::TEXT AS payment_status,
            o.dining_option, o.total_tzs, o.restaurant_id, COALESCE(r.name, '')::TEXT AS restaurant_name,
            o.branch_id, COALESCE(rb.name, '')::TEXT AS branch_name,
            COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), ''))::TEXT AS branch_contact_phone,
            NULL::UUID AS issue_id, NULL::TEXT AS issue_type, NULL::UUID AS refund_id, o.created_at
        FROM public.orders o
        LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        WHERE o.status NOT IN ('CANCELLED'::public.order_status_enum, 'COMPLETED'::public.order_status_enum)
          AND o.payment_status = 'PENDING'::public.payment_status_enum
          AND o.created_at < (v_now - INTERVAL '10 minutes')

        UNION ALL

        SELECT
            'ACCEPT_OVERDUE:' || o.id, 'ACCEPT_OVERDUE'::TEXT, 'RED'::TEXT, 3,
            GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - o.accept_by_at)) / 60.0))::INTEGER,
            o.id, o.order_number, o.status::TEXT, o.payment_status::TEXT,
            o.dining_option, o.total_tzs, o.restaurant_id, COALESCE(r.name, '')::TEXT,
            o.branch_id, COALESCE(rb.name, '')::TEXT,
            COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), ''))::TEXT,
            NULL::UUID, NULL::TEXT, NULL::UUID, o.created_at
        FROM public.orders o
        LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        WHERE o.status = 'PENDING'::public.order_status_enum
          AND o.payment_status IN ('SUCCESS'::public.payment_status_enum, 'PENDING_CASH'::public.payment_status_enum)
          AND o.accept_by_at IS NOT NULL
          AND o.accept_by_at < v_now

        UNION ALL

        SELECT
            'READY_LATE:' || o.id, 'READY_LATE'::TEXT,
            CASE WHEN EXTRACT(EPOCH FROM (v_now - COALESCE(o.estimated_ready_at, o.accepted_at + make_interval(mins => COALESCE(o.estimated_prep_minutes, 30))))) / 60.0 >= 10 THEN 'RED' ELSE 'ORANGE' END,
            CASE WHEN EXTRACT(EPOCH FROM (v_now - COALESCE(o.estimated_ready_at, o.accepted_at + make_interval(mins => COALESCE(o.estimated_prep_minutes, 30))))) / 60.0 >= 10 THEN 3 ELSE 2 END,
            GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - COALESCE(o.estimated_ready_at, o.accepted_at + make_interval(mins => COALESCE(o.estimated_prep_minutes, 30))))) / 60.0))::INTEGER,
            o.id, o.order_number, o.status::TEXT, o.payment_status::TEXT,
            o.dining_option, o.total_tzs, o.restaurant_id, COALESCE(r.name, '')::TEXT,
            o.branch_id, COALESCE(rb.name, '')::TEXT,
            COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), ''))::TEXT,
            NULL::UUID, NULL::TEXT, NULL::UUID, o.created_at
        FROM public.orders o
        LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        WHERE o.status IN ('ACCEPTED'::public.order_status_enum, 'PREPARING'::public.order_status_enum)
          AND COALESCE(o.estimated_ready_at, o.accepted_at + make_interval(mins => COALESCE(o.estimated_prep_minutes, 30))) IS NOT NULL
          AND COALESCE(o.estimated_ready_at, o.accepted_at + make_interval(mins => COALESCE(o.estimated_prep_minutes, 30))) < v_now

        UNION ALL

        SELECT
            'PICKUP_WAITING:' || o.id, 'PICKUP_WAITING'::TEXT,
            CASE WHEN EXTRACT(EPOCH FROM (v_now - COALESCE(o.ready_at, o.updated_at))) / 60.0 >= 35 THEN 'RED' ELSE 'ORANGE' END,
            CASE WHEN EXTRACT(EPOCH FROM (v_now - COALESCE(o.ready_at, o.updated_at))) / 60.0 >= 35 THEN 3 ELSE 2 END,
            GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - COALESCE(o.ready_at, o.updated_at))) / 60.0))::INTEGER,
            o.id, o.order_number, o.status::TEXT, o.payment_status::TEXT,
            o.dining_option, o.total_tzs, o.restaurant_id, COALESCE(r.name, '')::TEXT,
            o.branch_id, COALESCE(rb.name, '')::TEXT,
            COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), ''))::TEXT,
            NULL::UUID, NULL::TEXT, NULL::UUID, o.created_at
        FROM public.orders o
        LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        WHERE o.status = 'READY'::public.order_status_enum
          AND lower(COALESCE(o.dining_option, 'delivery')) IN ('delivery', 'takeaway', 'pickup')
          AND COALESCE(o.ready_at, o.updated_at) < (v_now - INTERVAL '20 minutes')

        UNION ALL

        SELECT
            'ISSUE_OPEN:' || oi.id::TEXT, 'ISSUE_OPEN'::TEXT, 'RED'::TEXT, 3,
            GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - oi.created_at)) / 60.0))::INTEGER,
            o.id, o.order_number, o.status::TEXT, o.payment_status::TEXT,
            o.dining_option, o.total_tzs, o.restaurant_id, COALESCE(r.name, '')::TEXT,
            o.branch_id, COALESCE(rb.name, '')::TEXT,
            COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), ''))::TEXT,
            oi.id, oi.issue_type::TEXT, NULL::UUID, oi.created_at
        FROM public.order_issues oi
        JOIN public.orders o ON o.id = oi.order_id
        LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        WHERE oi.status IN ('OPEN', 'ESCALATED')
          AND oi.admin_resolved_at IS NULL
          AND o.status NOT IN ('CANCELLED'::public.order_status_enum, 'COMPLETED'::public.order_status_enum)

        UNION ALL

        SELECT
            'REFUND_STUCK:' || rr.id::TEXT, 'REFUND_STUCK'::TEXT, 'RED'::TEXT, 3,
            GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - rr.requested_at)) / 60.0))::INTEGER,
            o.id, o.order_number, o.status::TEXT, o.payment_status::TEXT,
            o.dining_option, COALESCE(rr.requested_amount_tzs::INTEGER, o.total_tzs),
            COALESCE(rr.restaurant_id, o.restaurant_id), COALESCE(r.name, '')::TEXT,
            o.branch_id, COALESCE(rb.name, '')::TEXT,
            COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), ''))::TEXT,
            NULL::UUID, rr.reason_code::TEXT, rr.id, rr.requested_at
        FROM public.refund_requests rr
        JOIN public.orders o ON o.id = rr.order_id
        LEFT JOIN public.restaurants r ON r.id = COALESCE(rr.restaurant_id, o.restaurant_id)
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        WHERE rr.status NOT IN (
            'REFUNDED'::public.refund_status_enum,
            'PARTIALLY_REFUNDED'::public.refund_status_enum,
            'REJECTED'::public.refund_status_enum,
            'CANCELLED'::public.refund_status_enum
        )
          AND rr.completed_at IS NULL
          AND rr.requested_at < (v_now - INTERVAL '24 hours')
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'problem_id', rp.problem_id,
                'problem_type', rp.problem_type,
                'severity', rp.severity,
                'minutes', rp.minutes,
                'order_id', rp.order_id,
                'order_number', rp.order_number,
                'order_status', rp.order_status,
                'payment_status', rp.payment_status,
                'dining_option', rp.dining_option,
                'total_tzs', rp.total_tzs,
                'restaurant_id', rp.restaurant_id,
                'restaurant_name', rp.restaurant_name,
                'branch_id', rp.branch_id,
                'branch_name', rp.branch_name,
                'branch_contact_phone', rp.branch_contact_phone,
                'issue_id', rp.issue_id,
                'issue_type', rp.issue_type,
                'refund_id', rp.refund_id,
                'created_at', rp.created_at
            )
            ORDER BY rp.severity_rank DESC, rp.minutes DESC, rp.created_at ASC
        ),
        '[]'::jsonb
    )
    INTO v_problems
    FROM raw_problems rp;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'branch_id', rb.id,
                'branch_name', rb.name,
                'restaurant_id', r.id,
                'restaurant_name', r.name,
                'contact_phone', COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), '')),
                'operational_mode', rb.operational_mode::TEXT,
                'portal_heartbeat_at', rb.portal_heartbeat_at,
                'minutes_silent', CASE
                    WHEN rb.portal_heartbeat_at IS NULL THEN NULL
                    ELSE GREATEST(3, FLOOR(EXTRACT(EPOCH FROM (v_now - rb.portal_heartbeat_at)) / 60.0))::INTEGER
                END
            )
            ORDER BY rb.portal_heartbeat_at ASC NULLS FIRST, r.name ASC
        ),
        '[]'::jsonb
    )
    INTO v_silent_branches
    FROM public.restaurant_branches rb
    JOIN public.restaurants r ON r.id = rb.restaurant_id
    WHERE rb.is_active = TRUE
      AND r.is_active = TRUE
      AND r.is_published = TRUE
      AND r.is_verified = TRUE
      AND r.archived_at IS NULL
      AND COALESCE(rb.operational_mode, 'OPEN'::public.branch_operational_mode_enum) = 'OPEN'::public.branch_operational_mode_enum
      AND (rb.paused_until IS NULL OR rb.paused_until <= v_now)
      AND public.is_branch_within_opening_hours(rb.id, 'Delivery', v_now)
      AND (rb.portal_heartbeat_at IS NULL OR rb.portal_heartbeat_at < (v_now - INTERVAL '3 minutes'));

    -- Open platform incidents shown on the Live board while open
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', pi.id,
                'switch_key', pi.switch_key,
                'scope_value', pi.scope_value,
                'status', pi.status,
                'opened_by_name', pi.opened_by_name,
                'opened_at', pi.opened_at,
                'open_reason', pi.open_reason,
                'metadata', pi.metadata
            )
            ORDER BY pi.opened_at DESC
        ),
        '[]'::jsonb
    )
    INTO v_open_incidents
    FROM public.platform_incidents pi
    WHERE pi.status = 'OPEN';

    RETURN jsonb_build_object(
        'generated_at', v_now,
        'counts', v_counts,
        'problems', v_problems,
        'unresponsive_branches', v_silent_branches,
        'open_incidents', v_open_incidents
    );
END;
$$;

-- Source: 20261211000013_security_privacy_pdpc_retention_hardening.sql -> permission: ops.view
CREATE OR REPLACE FUNCTION public.get_admin_orders(
    p_filter JSONB DEFAULT '{}'::jsonb,
    p_cursor TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_search TEXT := lower(trim(COALESCE(p_filter->>'search', '')));
    v_status TEXT := upper(trim(COALESCE(p_filter->>'status', '')));
    v_pay_status TEXT := upper(trim(COALESCE(p_filter->>'payment_status', '')));
    v_limit INTEGER := GREATEST(1, LEAST(50, COALESCE((p_filter->>'limit')::INTEGER, 25)));
    v_rows JSONB;
    v_next_cursor TIMESTAMPTZ := NULL;
    v_has_more BOOLEAN := FALSE;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.has_admin_permission('ops.view')) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    WITH matched AS (
        SELECT
            o.id,
            o.order_number,
            o.restaurant_id,
            COALESCE(r.name, '')::TEXT AS restaurant_name,
            o.branch_id,
            COALESCE(rb.name, '')::TEXT AS branch_name,
            public.mask_phone_number(COALESCE(NULLIF(trim(o.customer_phone), ''), p.phone)) AS customer_phone_masked,
            o.status::TEXT AS status,
            o.payment_status::TEXT AS payment_status,
            o.dining_option,
            o.subtotal_tzs,
            o.delivery_fee_tzs,
            o.service_fee_tzs,
            o.total_tzs,
            o.cancellation_source,
            o.cancellation_reason,
            o.accept_by_at,
            o.estimated_ready_at,
            o.created_at,
            o.updated_at
        FROM public.orders o
        LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        LEFT JOIN public.profiles p ON p.id = o.user_id
        WHERE (p_cursor IS NULL OR o.created_at < p_cursor)
          AND (v_status = '' OR v_status = 'ALL' OR o.status::TEXT = v_status)
          AND (v_pay_status = '' OR v_pay_status = 'ALL' OR o.payment_status::TEXT = v_pay_status)
          AND (
              v_search = ''
              OR lower(COALESCE(o.order_number, '')) LIKE '%' || v_search || '%'
              OR lower(o.id) LIKE '%' || v_search || '%'
              OR lower(COALESCE(r.name, '')) LIKE '%' || v_search || '%'
              OR lower(COALESCE(o.customer_phone, '')) LIKE '%' || v_search || '%'
              OR lower(COALESCE(p.phone, '')) LIKE '%' || v_search || '%'
              OR (
                  length(regexp_replace(v_search, '\D', '', 'g')) >= 7
                  AND (
                      regexp_replace(COALESCE(o.customer_phone, ''), '\D', '', 'g') LIKE '%' || right(regexp_replace(v_search, '\D', '', 'g'), 9) || '%'
                      OR regexp_replace(COALESCE(p.phone, ''), '\D', '', 'g') LIKE '%' || right(regexp_replace(v_search, '\D', '', 'g'), 9) || '%'
                  )
              )
          )
        ORDER BY o.created_at DESC
        LIMIT v_limit + 1
    ),
    page AS (
        SELECT * FROM matched LIMIT v_limit
    )
    SELECT
        COALESCE(jsonb_agg(to_jsonb(pg) ORDER BY pg.created_at DESC), '[]'::jsonb),
        (SELECT COUNT(*) > v_limit FROM matched),
        (SELECT MIN(pg2.created_at) FROM page pg2)
    INTO v_rows, v_has_more, v_next_cursor
    FROM page pg;

    RETURN jsonb_build_object(
        'orders', v_rows,
        'has_more', COALESCE(v_has_more, FALSE),
        'next_cursor', CASE WHEN COALESCE(v_has_more, FALSE) THEN v_next_cursor ELSE NULL END
    );
END;
$$;

-- Source: 20261122000001_payment_safety_duplicate_prevention.sql -> permission: ops.view
CREATE OR REPLACE FUNCTION public.get_admin_operations_dashboard()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result JSONB;
BEGIN
  PERFORM public.require_admin_permission_aal2('ops.view');

  IF NOT public.has_admin_permission('ops.view')) THEN
    RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
  END IF;

  SELECT jsonb_build_object(
    'total_restaurants',
    (SELECT COUNT(*) FROM public.restaurants),

    'active_restaurants',
    (SELECT COUNT(*) FROM public.restaurants WHERE verification_status = 'VERIFIED' AND is_active = TRUE),

    'pending_verification_restaurants',
    (SELECT COUNT(*) FROM public.restaurants WHERE verification_status = 'UNDER_REVIEW'),

    'suspended_restaurants',
    (SELECT COUNT(*) FROM public.restaurants WHERE is_suspended = TRUE OR verification_status::text = 'SUSPENDED'),

    'pending_applications',
    (SELECT COUNT(*) FROM public.restaurant_applications WHERE status = 'PENDING'),

    'open_reports',
    (SELECT COUNT(*) FROM public.data_reports WHERE status = 'OPEN'),

    'total_orders',
    (SELECT COUNT(*) FROM public.orders),

    'completed_orders',
    (SELECT COUNT(*) FROM public.orders WHERE status = 'COMPLETED'),

    'captured_volume_tzs',
    COALESCE((
      SELECT SUM(amount_tzs)
      FROM public.payments
      WHERE status::text IN ('SUCCESS', 'CAPTURED', 'PAID')
        AND duplicate_of_payment_id IS NULL
    ), 0),

    'platform_revenue_tzs',
    COALESCE((
      SELECT SUM(platform_commission_tzs)
      FROM public.payments
      WHERE status::text IN ('SUCCESS', 'CAPTURED', 'PAID')
        AND duplicate_of_payment_id IS NULL
    ), 0),

    'pending_refunds',
    (SELECT COUNT(*) FROM public.refund_requests WHERE status::text = 'REQUESTED'),

    'pending_settlements',
    (SELECT COUNT(*) FROM public.merchant_settlements WHERE status::text IN ('CALCULATED', 'UNDER_REVIEW')),

    'stale_payments',
    (SELECT COUNT(*) FROM public.payments WHERE status::text = 'PENDING' AND duplicate_of_payment_id IS NULL AND created_at < clock_timestamp() - interval '15 minutes'),

    'failed_outbox',
    (SELECT COUNT(*) FROM public.notification_event_outbox WHERE processing_status IN ('FAILED', 'DEAD_LETTER'))
  )
  INTO v_result;

  RETURN v_result;
END;
$$;

-- Source: 20260923000004_admin_final_truth_security_closure.sql -> permission: ops.view
CREATE OR REPLACE FUNCTION public.get_admin_attention_summary()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_pending_apps INTEGER := 0;
    v_open_reports INTEGER := 0;
    v_suspended_rests INTEGER := 0;
    v_unverified_rests INTEGER := 0;
    v_stuck_orders INTEGER := 0;
    v_stuck_payments INTEGER := 0;
    v_pending_refunds INTEGER := 0;
    v_dead_letter_notifs INTEGER := 0;
    v_degraded_workers INTEGER := 0;

    v_critical JSONB := '[]'::jsonb;
    v_warning JSONB := '[]'::jsonb;
    v_info JSONB := '[]'::jsonb;
    v_is_optimal BOOLEAN := TRUE;
BEGIN
    IF v_actor IS NULL OR NOT public.has_admin_permission('ops.view') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    -- 1. Pending Applications
    BEGIN
        SELECT COUNT(*) INTO v_pending_apps
        FROM public.restaurant_applications
        WHERE status = 'PENDING';
    EXCEPTION WHEN undefined_table THEN v_pending_apps := 0;
    END;

    -- 2. Open Customer Reports
    BEGIN
        SELECT COUNT(*) INTO v_open_reports
        FROM public.data_reports
        WHERE status = 'OPEN';
    EXCEPTION WHEN undefined_table THEN
        BEGIN
            SELECT COUNT(*) INTO v_open_reports
            FROM public.customer_discrepancy_reports
            WHERE status = 'OPEN';
        EXCEPTION WHEN undefined_table THEN v_open_reports := 0;
        END;
    END;

    -- 3. Suspended & Unverified Restaurants
    BEGIN
        SELECT
            COUNT(*) FILTER (WHERE verification_status = 'SUSPENDED' OR archived_at IS NOT NULL),
            COUNT(*) FILTER (WHERE verification_status = 'PENDING_VERIFICATION' AND archived_at IS NULL)
        INTO v_suspended_rests, v_unverified_rests
        FROM public.restaurants;
    EXCEPTION WHEN undefined_table THEN
        v_suspended_rests := 0;
        v_unverified_rests := 0;
    END;

    -- 4. Stuck Orders (PENDING > 15m or PREPARING > 60m)
    BEGIN
        SELECT COUNT(*) INTO v_stuck_orders
        FROM public.orders
        WHERE (status = 'PENDING' AND created_at < clock_timestamp() - INTERVAL '15 minutes')
           OR (status = 'PREPARING' AND updated_at < clock_timestamp() - INTERVAL '60 minutes');
    EXCEPTION WHEN undefined_table THEN v_stuck_orders := 0;
    END;

    -- 5. Stuck Payments (Canonical status = PENDING > 15m)
    BEGIN
        SELECT COUNT(*) INTO v_stuck_payments
        FROM public.payments
        WHERE status = 'PENDING'
          AND created_at < clock_timestamp() - INTERVAL '15 minutes';
    EXCEPTION WHEN undefined_table THEN v_stuck_payments := 0;
    END;

    -- 6. Pending Refund Requests (Canonical statuses: REQUESTED, UNDER_REVIEW, MANUAL_ACTION_REQUIRED)
    BEGIN
        SELECT COUNT(*) INTO v_pending_refunds
        FROM public.refund_requests
        WHERE status IN ('REQUESTED', 'UNDER_REVIEW', 'MANUAL_ACTION_REQUIRED');
    EXCEPTION WHEN undefined_table THEN v_pending_refunds := 0;
    END;

    -- 7. Dead Letter Notifications (Using processing_status)
    BEGIN
        SELECT COUNT(*) INTO v_dead_letter_notifs
        FROM public.notification_event_outbox
        WHERE processing_status = 'DEAD_LETTER'
           OR (processing_status = 'FAILED' AND retry_count >= 5);
    EXCEPTION WHEN undefined_table THEN v_dead_letter_notifs := 0;
    END;

    -- 8. Degraded / Stale Worker Heartbeats
    BEGIN
        SELECT COUNT(*) INTO v_degraded_workers
        FROM public.system_worker_heartbeats
        WHERE status <> 'HEALTHY'
           OR last_heartbeat < clock_timestamp() - INTERVAL '15 minutes';
    EXCEPTION WHEN undefined_table THEN v_degraded_workers := 0;
    END;

    -- Assemble Critical Queue Items
    IF v_dead_letter_notifs > 0 THEN
        v_critical := v_critical || jsonb_build_object(
            'id', 'crit_notif_dead_letter',
            'severity', 'CRITICAL',
            'title', v_dead_letter_notifs || ' Dead-Letter Notification(s)',
            'description', 'Events exceeded retry ceiling in notification outbox. Requires inspection.',
            'targetTab', 'NOTIFICATIONS',
            'count', v_dead_letter_notifs
        );
        v_is_optimal := FALSE;
    END IF;

    IF v_degraded_workers > 0 THEN
        v_critical := v_critical || jsonb_build_object(
            'id', 'crit_worker_degraded',
            'severity', 'CRITICAL',
            'title', v_degraded_workers || ' Worker Service(s) Degraded',
            'description', 'One or more background jobs missed scheduled heartbeat (>15m).',
            'targetTab', 'HEALTH',
            'count', v_degraded_workers
        );
        v_is_optimal := FALSE;
    END IF;

    IF v_stuck_payments > 0 THEN
        v_critical := v_critical || jsonb_build_object(
            'id', 'crit_stuck_payments',
            'severity', 'CRITICAL',
            'title', v_stuck_payments || ' Stalled Payment(s)',
            'description', 'Payments pending > 15 minutes without carrier or gateway webhook confirmation.',
            'targetTab', 'PAYMENTS',
            'count', v_stuck_payments
        );
        v_is_optimal := FALSE;
    END IF;

    -- Assemble Warning Queue Items
    IF v_pending_refunds > 0 THEN
        v_warning := v_warning || jsonb_build_object(
            'id', 'warn_refunds_action',
            'severity', 'WARNING',
            'title', v_pending_refunds || ' Refund Request(s) Pending',
            'description', 'Customer refund requests awaiting authoritative Super Admin review.',
            'targetTab', 'REFUNDS',
            'count', v_pending_refunds
        );
        v_is_optimal := FALSE;
    END IF;

    IF v_pending_apps > 0 THEN
        v_warning := v_warning || jsonb_build_object(
            'id', 'warn_pending_applications',
            'severity', 'WARNING',
            'title', v_pending_apps || ' Vendor Application(s)',
            'description', 'New restaurant applications awaiting compliance review and onboarding.',
            'targetTab', 'APPLICATIONS',
            'count', v_pending_apps
        );
        v_is_optimal := FALSE;
    END IF;

    IF v_stuck_orders > 0 THEN
        v_warning := v_warning || jsonb_build_object(
            'id', 'warn_stuck_orders',
            'severity', 'WARNING',
            'title', v_stuck_orders || ' Stalled Kitchen Order(s)',
            'description', 'Orders pending acceptance or delayed in kitchen preparation queue.',
            'targetTab', 'ORDERS',
            'count', v_stuck_orders
        );
        v_is_optimal := FALSE;
    END IF;

    -- Assemble Info Queue Items
    IF v_open_reports > 0 THEN
        v_info := v_info || jsonb_build_object(
            'id', 'info_open_reports',
            'severity', 'INFO',
            'title', v_open_reports || ' Open Customer Data Report(s)',
            'description', 'Customer reports on incorrect prices or out-of-stock items requiring follow-up.',
            'targetTab', 'REPORTS',
            'count', v_open_reports
        );
    END IF;

    IF v_suspended_rests > 0 THEN
        v_info := v_info || jsonb_build_object(
            'id', 'info_suspended_rests',
            'severity', 'INFO',
            'title', v_suspended_rests || ' Inactive / Suspended Restaurant(s)',
            'description', 'Delisted or suspended vendor profiles excluded from marketplace discovery.',
            'targetTab', 'RESTAURANTS',
            'count', v_suspended_rests
        );
    END IF;

    IF v_unverified_rests > 0 THEN
        v_info := v_info || jsonb_build_object(
            'id', 'info_unverified_rests',
            'severity', 'INFO',
            'title', v_unverified_rests || ' Restaurant(s) Pending Document Verification',
            'description', 'Vendors operating without verified TIN or business license credentials.',
            'targetTab', 'VERIFICATION',
            'count', v_unverified_rests
        );
    END IF;

    RETURN jsonb_build_object(
        'critical', v_critical,
        'warning', v_warning,
        'info', v_info,
        'is_optimal', v_is_optimal,
        'checked_at', clock_timestamp()
    );
END;
$$;

-- Source: 20260929000200_admin_operations_experience_closure.sql -> permission: ops.view
CREATE OR REPLACE FUNCTION public.get_admin_action_inbox(
  p_limit INTEGER DEFAULT 50
)
RETURNS TABLE (
  id TEXT,
  kind TEXT,
  severity TEXT,
  title TEXT,
  detail TEXT,
  target_tab TEXT,
  entity_id TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.require_admin_permission_aal2('ops.view');

  IF NOT public.has_admin_permission('ops.view')) THEN
    RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
  END IF;

  RETURN QUERY
  SELECT *
  FROM (
    -- 1. Restaurant applications requiring review
    SELECT
      'application:' || ra.id::text AS id,
      'RESTAURANT_APPLICATION' AS kind,
      'HIGH' AS severity,
      'Restaurant application requires review' AS title,
      COALESCE(ra.business_name::text, 'Unnamed Merchant') AS detail,
      'APPLICATIONS' AS target_tab,
      ra.id::text AS entity_id,
      ra.created_at AS created_at
    FROM public.restaurant_applications ra
    WHERE ra.status IN ('PENDING', 'SUBMITTED', 'UNDER_REVIEW')

    UNION ALL

    -- 2. Merchant verification documents requiring verification
    SELECT
      'verification_doc:' || rvd.id::text AS id,
      'MERCHANT_VERIFICATION_DOC' AS kind,
      'HIGH' AS severity,
      'Merchant verification document requires review' AS title,
      COALESCE(rvd.document_type || ' (' || COALESCE(rvd.restaurant_id, rvd.application_id, 'No ref') || ')', 'Verification Doc') AS detail,
      'VERIFICATION' AS target_tab,
      rvd.id::text AS entity_id,
      rvd.created_at AS created_at
    FROM public.restaurant_verification_documents rvd
    WHERE rvd.verification_status = 'PENDING'

    -- 3. Merchant payout destinations awaiting verification
    UNION ALL
    SELECT
      'payout_dest:' || mpd.id::text AS id,
      'PAYOUT_DESTINATION_VERIFICATION' AS kind,
      'HIGH' AS severity,
      'Payout destination requires administrator verification' AS title,
      COALESCE(mpd.account_name || ' (' || mpd.masked_account_identifier || ')', 'Payout Destination') AS detail,
      'SETTLEMENTS' AS target_tab,
      mpd.id::text AS entity_id,
      mpd.created_at AS created_at
    FROM public.merchant_payout_destinations mpd
    WHERE mpd.verification_status::text = 'PENDING_VERIFICATION'

    -- 4. Refund requests requiring approval
    UNION ALL
    SELECT
      'refund:' || rr.id::text AS id,
      'REFUND_REQUEST' AS kind,
      'HIGH' AS severity,
      'Refund requires approval' AS title,
      COALESCE(rr.reason_detail, rr.reason_code, 'Refund requested') AS detail,
      'REFUNDS' AS target_tab,
      rr.id::text AS entity_id,
      rr.requested_at AS created_at
    FROM public.refund_requests rr
    WHERE rr.status::text = 'REQUESTED'

    -- 5. Financial disputes requiring attention
    UNION ALL
    SELECT
      'dispute:' || fd.id::text AS id,
      'FINANCIAL_DISPUTE' AS kind,
      'HIGH' AS severity,
      'Financial dispute requires review' AS title,
      COALESCE(fd.description, 'Dispute pending review') AS detail,
      'REFUNDS' AS target_tab,
      fd.id::text AS entity_id,
      fd.opened_at AS created_at
    FROM public.financial_disputes fd
    WHERE fd.status::text IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW')

    -- 6. Merchant settlements requiring approval
    UNION ALL
    SELECT
      'settlement:' || ms.id::text AS id,
      'MERCHANT_SETTLEMENT' AS kind,
      'MEDIUM' AS severity,
      'Settlement requires review' AS title,
      COALESCE(ms.reference, ms.id::text) AS detail,
      'SETTLEMENTS' AS target_tab,
      ms.id::text AS entity_id,
      ms.created_at AS created_at
    FROM public.merchant_settlements ms
    WHERE ms.status::text IN ('CALCULATED', 'UNDER_REVIEW')

    -- 7. Failed or reversed merchant payouts
    UNION ALL
    SELECT
      'payout:' || mp.id::text AS id,
      'PAYOUT_FAILURE' AS kind,
      'CRITICAL' AS severity,
      'Merchant payout requires attention' AS title,
      COALESCE(mp.failure_reason, mp.status::text) AS detail,
      'SETTLEMENTS' AS target_tab,
      mp.id::text AS entity_id,
      mp.requested_at AS created_at
    FROM public.merchant_payouts mp
    WHERE mp.status::text IN ('FAILED', 'MANUAL_REVIEW', 'REVERSED')

    -- 8. Stale payments pending gateway capture (> 15 minutes)
    UNION ALL
    SELECT
      'payment:' || p.id AS id,
      'STALE_PAYMENT' AS kind,
      'HIGH' AS severity,
      'Payment requires reconciliation' AS title,
      COALESCE(p.provider_reference, p.id) AS detail,
      'PAYMENTS' AS target_tab,
      p.id AS entity_id,
      p.created_at AS created_at
    FROM public.payments p
    WHERE p.status::text = 'PENDING'
      AND p.created_at < clock_timestamp() - interval '15 minutes'

    -- 9. Notification delivery failures
    UNION ALL
    SELECT
      'outbox:' || o.id::text AS id,
      'NOTIFICATION_FAILURE' AS kind,
      CASE
        WHEN o.processing_status = 'DEAD_LETTER' THEN 'CRITICAL'
        ELSE 'HIGH'
      END AS severity,
      'Notification delivery requires attention' AS title,
      COALESCE(o.last_error, o.processing_status) AS detail,
      'HEALTH' AS target_tab,
      o.id::text AS entity_id,
      o.created_at AS created_at
    FROM public.notification_event_outbox o
    WHERE o.processing_status IN ('FAILED', 'DEAD_LETTER')

    -- 10. Security events in last 24h
    UNION ALL
    SELECT
      'security:' || se.id::text AS id,
      'SECURITY_EVENT' AS kind,
      'CRITICAL' AS severity,
      'Security event requires administrator review' AS title,
      se.event_type AS detail,
      'HEALTH' AS target_tab,
      se.id::text AS entity_id,
      se.created_at AS created_at
    FROM public.security_events se
    WHERE se.severity IN ('HIGH', 'CRITICAL')
      AND se.created_at >= clock_timestamp() - interval '24 hours'

    -- 11. System worker heartbeats unhealthy or stale (> 15 minutes)
    UNION ALL
    SELECT
      'worker:' || swh.worker_name AS id,
      'WORKER_HEARTBEAT_ALERT' AS kind,
      'CRITICAL' AS severity,
      'Background worker unhealthy or stale' AS title,
      swh.worker_name || ' (status: ' || swh.status || ')' AS detail,
      'HEALTH' AS target_tab,
      swh.worker_name AS entity_id,
      swh.last_heartbeat AS created_at
    FROM public.system_worker_heartbeats swh
    WHERE swh.status <> 'HEALTHY'
       OR swh.last_heartbeat < clock_timestamp() - interval '15 minutes'
  ) inbox
  ORDER BY
    CASE severity
      WHEN 'CRITICAL' THEN 1
      WHEN 'HIGH' THEN 2
      WHEN 'MEDIUM' THEN 3
      ELSE 4
    END,
    created_at DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 100);
END;
$$;

-- Source: 20261211000010_platform_switches_incidents_and_system_health.sql -> permission: ops.view
CREATE OR REPLACE FUNCTION public.get_admin_overview_metrics()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_now TIMESTAMPTZ := clock_timestamp();
    v_fresh_days INTEGER := 7;
    v_total_rests INTEGER := 0;
    v_fresh_rests INTEGER := 0;
    v_metrics JSONB;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT (v_actor IS NULL AND session_user IN ('postgres', 'supabase_admin', 'service_role')) THEN
        PERFORM public.require_admin_permission_aal2('ops.view');
        IF NOT public.has_admin_permission('ops.view') THEN
            RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
        END IF;
    END IF;

    SELECT COALESCE(fresh_days, 7) INTO v_fresh_days
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    SELECT
        COUNT(*)::INTEGER,
        COUNT(*) FILTER (WHERE last_menu_verified_at >= (v_now - make_interval(days => v_fresh_days)))::INTEGER
    INTO v_total_rests, v_fresh_rests
    FROM public.restaurants;

    SELECT jsonb_build_object(
        'total_restaurants', v_total_rests,
        'basic_sellers',
            (SELECT COUNT(*)::INTEGER FROM public.restaurants WHERE seller_tier::TEXT = 'BASIC_SELLER' AND COALESCE(verification_status::TEXT, '') <> 'SUSPENDED' AND is_active = TRUE),
        'verified_sellers',
            (SELECT COUNT(*)::INTEGER FROM public.restaurants WHERE seller_tier::TEXT IN ('VERIFIED_RESTAURANT', 'VERIFIED_SELLER') AND COALESCE(verification_status::TEXT, '') <> 'SUSPENDED' AND is_active = TRUE),
        'suspended_restaurants',
            (SELECT COUNT(*)::INTEGER FROM public.restaurants WHERE COALESCE(verification_status::TEXT, '') = 'SUSPENDED' OR is_active = FALSE),
        'pending_applications',
            (SELECT COUNT(*)::INTEGER FROM public.restaurant_applications WHERE status::TEXT IN ('PENDING', 'SUBMITTED', 'UNDER_REVIEW')),
        'open_reports',
            (SELECT COUNT(*)::INTEGER FROM public.data_reports WHERE status::TEXT = 'OPEN'),
        'total_orders',
            (SELECT COUNT(*)::INTEGER FROM public.orders),
        'completed_orders',
            (SELECT COUNT(*)::INTEGER FROM public.orders WHERE status::TEXT = 'COMPLETED'),
        'gross_volume_tzs',
            COALESCE((SELECT SUM(amount_tzs)::BIGINT FROM public.payments WHERE status::TEXT = 'SUCCESS'), 0),
        'captured_volume_tzs',
            COALESCE((SELECT SUM(amount_tzs)::BIGINT FROM public.payments WHERE status::TEXT = 'SUCCESS'), 0),
        'platform_revenue_tzs',
            COALESCE((SELECT SUM(platform_commission_tzs)::BIGINT FROM public.payments WHERE status::TEXT = 'SUCCESS'), 0),
        'pending_refunds',
            (SELECT COUNT(*)::INTEGER FROM public.refund_requests WHERE status::TEXT IN ('REQUESTED', 'APPROVED')),
        'pending_settlements',
            (SELECT COUNT(*)::INTEGER FROM public.merchant_settlements WHERE status::TEXT IN ('CALCULATED', 'UNDER_REVIEW', 'PENDING_APPROVAL')),
        'stale_payments',
            (SELECT COUNT(*)::INTEGER FROM public.payments WHERE status::TEXT = 'PENDING' AND created_at < (v_now - INTERVAL '15 minutes')),
        'failed_outbox',
            (SELECT COUNT(*)::INTEGER FROM public.notification_event_outbox WHERE processing_status IN ('FAILED', 'DEAD_LETTER')),
        'freshness_score_pct',
            CASE WHEN v_total_rests > 0 THEN ROUND((v_fresh_rests::NUMERIC / v_total_rests::NUMERIC) * 100.0)::INTEGER ELSE 100 END,
        'open_incidents_count',
            (SELECT COUNT(*)::INTEGER FROM public.platform_incidents WHERE status = 'OPEN'),
        'generated_at', v_now
    )
    INTO v_metrics;

    RETURN v_metrics;
END;
$$;

-- Source: 20261211000009_restaurant_health_score_and_fair_actions.sql -> permission: ops.view
CREATE OR REPLACE FUNCTION public.get_admin_restaurant_health_board()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rows JSONB;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.has_admin_permission('ops.view')) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    WITH latest_two AS (
        SELECT
            s.*,
            ROW_NUMBER() OVER (PARTITION BY s.restaurant_id ORDER BY s.snapshot_date DESC) AS rn
        FROM public.restaurant_health_snapshots s
    ),
    joined AS (
        SELECT
            r.id AS restaurant_id,
            r.name AS restaurant_name,
            r.verification_status::TEXT AS verification_status,
            COALESCE(l1.level, r.health_level, 'INSUFFICIENT_DATA') AS level,
            CASE COALESCE(l1.level, r.health_level, 'INSUFFICIENT_DATA')
                WHEN 'REVIEW' THEN 4
                WHEN 'AT_RISK' THEN 3
                WHEN 'WATCH' THEN 2
                WHEN 'GOOD' THEN 1
                ELSE 0
            END AS severity_rank,
            COALESCE(l1.paid_orders_count, 0) AS paid_orders_count,
            COALESCE(l1.avoidable_cancel_rate_pct, 0) AS avoidable_cancel_rate_pct,
            COALESCE(l1.wrong_missing_rate_pct, 0) AS wrong_missing_rate_pct,
            COALESCE(l1.operations_issue_rate_pct, 0) AS operations_issue_rate_pct,
            COALESCE(l1.late_ready_rate_pct, 0) AS late_ready_rate_pct,
            COALESCE(l1.downtime_rate_pct, 0) AS downtime_rate_pct,
            l1.avg_rating,
            COALESCE(l1.kitchen_verified, r.kitchen_verified, FALSE) AS kitchen_verified,
            l1.health_score,
            COALESCE(r.health_boost_suppressed, FALSE) AS boost_suppressed,
            r.health_at_risk_since AS at_risk_since,
            r.health_review_queued_at AS review_queued_at,
            r.health_owner_reply_note AS owner_reply_note,
            r.health_owner_replied_at AS owner_replied_at,
            CASE
                WHEN l2.operations_issue_rate_pct IS NULL THEN 'FLAT'
                WHEN l1.operations_issue_rate_pct > l2.operations_issue_rate_pct + 0.5 THEN 'WORSENING'
                WHEN l1.operations_issue_rate_pct < l2.operations_issue_rate_pct - 0.5 THEN 'IMPROVING'
                ELSE 'FLAT'
            END AS trend,
            COALESCE((
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'id', e.id,
                        'event_type', e.event_type,
                        'level', e.level,
                        'message_en', e.message_en,
                        'message_sw', e.message_sw,
                        'created_at', e.created_at
                    ) ORDER BY e.created_at DESC
                )
                FROM (
                    SELECT * FROM public.restaurant_health_events
                    WHERE restaurant_id = r.id
                    ORDER BY created_at DESC LIMIT 10
                ) e
            ), '[]'::jsonb) AS events
        FROM public.restaurants r
        LEFT JOIN latest_two l1 ON l1.restaurant_id = r.id AND l1.rn = 1
        LEFT JOIN latest_two l2 ON l2.restaurant_id = r.id AND l2.rn = 2
        WHERE r.is_active = TRUE
          AND r.archived_at IS NULL
    )
    SELECT COALESCE(jsonb_agg(to_jsonb(j) ORDER BY j.severity_rank DESC, j.operations_issue_rate_pct DESC, j.restaurant_name ASC), '[]'::jsonb)
    INTO v_rows
    FROM joined j;

    RETURN jsonb_build_object('generated_at', clock_timestamp(), 'restaurants', v_rows);
END;
$$;

-- Source: 20261211000003_new_on_mlohub_30_day_growth_plan.sql -> permission: ops.view
CREATE OR REPLACE FUNCTION public.get_admin_new_restaurants_cohort(
    p_max_days INTEGER DEFAULT 35
)
RETURNS TABLE (
    restaurant_id VARCHAR(80),
    restaurant_name TEXT,
    owner_name TEXT,
    owner_phone TEXT,
    neighborhood TEXT,
    launched_at TIMESTAMPTZ,
    days_since_launch INTEGER,
    is_new BOOLEAN,
    boost_eligible BOOLEAN,
    orders_count INTEGER,
    rating NUMERIC,
    reviews_count INTEGER,
    missed_orders_count INTEGER,
    tasks_done INTEGER,
    tasks_total INTEGER,
    needs_outreach BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := NOW();
    v_max_days INTEGER := GREATEST(1, LEAST(90, COALESCE(p_max_days, 35)));
    v_rest RECORD;
    v_summary JSONB;
    v_days INTEGER;
    v_orders INTEGER;
    v_missed INTEGER;
    v_done INTEGER;
    v_rev_cnt INTEGER;
    v_avg_rat NUMERIC;
    v_boost BOOLEAN;
    v_is_new BOOLEAN;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.has_admin_permission('ops.view')) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    FOR v_rest IN
        SELECT
            r.id,
            r.name,
            r.neighborhood,
            r.launched_at,
            COALESCE(p.full_name, '')::TEXT AS owner_name,
            COALESCE(p.phone, r.payout_phone_number, '')::TEXT AS owner_phone
        FROM public.restaurants r
        LEFT JOIN public.profiles p ON p.id = r.owner_id
        WHERE r.is_active = TRUE
          AND r.is_published = TRUE
          AND r.archived_at IS NULL
          AND r.launched_at IS NOT NULL
          AND r.launched_at >= (v_now - make_interval(days => v_max_days))
        ORDER BY r.launched_at DESC
    LOOP
        v_summary := public._compute_restaurant_growth_tasks_internal(v_rest.id, v_now);
        v_days := COALESCE((v_summary->>'days_since_launch')::INTEGER, 0);
        v_orders := COALESCE((v_summary->>'paid_orders_count')::INTEGER, 0);
        v_rev_cnt := COALESCE((v_summary->>'reviews_count')::INTEGER, 0);
        v_avg_rat := COALESCE((v_summary->>'average_rating')::NUMERIC, 0);
        v_done := COALESCE((v_summary->>'completed_count')::INTEGER, 0);
        v_boost := COALESCE((v_summary->>'boost_eligible')::BOOLEAN, FALSE);
        v_is_new := COALESCE((v_summary->>'is_new')::BOOLEAN, FALSE);

        SELECT COUNT(*)::INTEGER
        INTO v_missed
        FROM public.orders o
        WHERE o.restaurant_id = v_rest.id
          AND o.status = 'CANCELLED'::public.order_status_enum
          AND o.cancellation_source = 'SYSTEM'
          AND o.accepted_at IS NULL
          AND o.accept_by_at IS NOT NULL;

        restaurant_id := v_rest.id;
        restaurant_name := v_rest.name;
        owner_name := v_rest.owner_name;
        owner_phone := v_rest.owner_phone;
        neighborhood := COALESCE(v_rest.neighborhood, '');
        launched_at := v_rest.launched_at;
        days_since_launch := v_days;
        is_new := v_is_new;
        boost_eligible := v_boost;
        orders_count := v_orders;
        rating := v_avg_rat;
        reviews_count := v_rev_cnt;
        missed_orders_count := v_missed;
        tasks_done := v_done;
        tasks_total := 7;
        needs_outreach := (
            (v_days >= 3 AND v_orders = 0)
            OR v_missed >= 2
            OR (v_days >= 7 AND v_done <= 2)
            OR (v_rev_cnt >= 5 AND v_avg_rat < 3.8)
        );
        RETURN NEXT;
    END LOOP;
END;
$$;

-- Source: 20260923000002_admin_announcements_and_intelligence.sql -> permission: ops.view
CREATE OR REPLACE FUNCTION public.get_admin_search_demand_metrics(
    p_from TIMESTAMPTZ DEFAULT (clock_timestamp() - INTERVAL '30 days'),
    p_to TIMESTAMPTZ DEFAULT clock_timestamp()
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_total_searches BIGINT := 0;
    v_zero_result_searches BIGINT := 0;
    v_success_rate NUMERIC;
    v_zero_result_rate NUMERIC;
    v_top_queries JSONB := '[]'::jsonb;
    v_supply_gaps JSONB := '[]'::jsonb;
BEGIN
    IF v_actor IS NULL OR NOT public.has_admin_permission('ops.view') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    -- Count total searches
    BEGIN
        SELECT COUNT(*) INTO v_total_searches
        FROM public.search_analytics_events
        WHERE created_at >= p_from AND created_at <= p_to;
    EXCEPTION WHEN undefined_table THEN
        v_total_searches := 0;
    END;

    -- Count zero result searches
    BEGIN
        SELECT COUNT(*) INTO v_zero_result_searches
        FROM public.zero_result_events
        WHERE created_at >= p_from AND created_at <= p_to;
    EXCEPTION WHEN undefined_table THEN
        BEGIN
            SELECT COUNT(*) INTO v_zero_result_searches
            FROM public.search_analytics_events
            WHERE created_at >= p_from AND created_at <= p_to AND is_zero_result = TRUE;
        EXCEPTION WHEN undefined_table THEN
            v_zero_result_searches := 0;
        END;
    END;

    -- Truthful calculation: if 0 searches, return NULL (not 100%)
    IF v_total_searches = 0 THEN
        v_success_rate := NULL;
        v_zero_result_rate := NULL;
    ELSE
        v_zero_result_rate := ROUND((v_zero_result_searches::numeric / v_total_searches::numeric) * 100, 1);
        v_success_rate := 100.0 - v_zero_result_rate;
    END IF;

    -- Top 8 Queries
    BEGIN
        SELECT jsonb_agg(q_row) INTO v_top_queries
        FROM (
            SELECT
                LOWER(TRIM(query)) AS query,
                COUNT(*) AS count
            FROM public.search_analytics_events
            WHERE created_at >= p_from AND created_at <= p_to
              AND query IS NOT NULL AND TRIM(query) <> ''
            GROUP BY LOWER(TRIM(query))
            ORDER BY count DESC
            LIMIT 8
        ) q_row;
    EXCEPTION WHEN OTHERS THEN
        v_top_queries := '[]'::jsonb;
    END;

    -- Top 6 Supply Gaps by Ward
    BEGIN
        SELECT jsonb_agg(g_row) INTO v_supply_gaps
        FROM (
            SELECT
                COALESCE(ward_name, 'Unknown Area') AS ward_name,
                LOWER(TRIM(query)) AS query,
                COUNT(*) AS count
            FROM public.zero_result_events
            WHERE created_at >= p_from AND created_at <= p_to
              AND query IS NOT NULL AND TRIM(query) <> ''
            GROUP BY COALESCE(ward_name, 'Unknown Area'), LOWER(TRIM(query))
            ORDER BY count DESC
            LIMIT 6
        ) g_row;
    EXCEPTION WHEN OTHERS THEN
        v_supply_gaps := '[]'::jsonb;
    END;

    RETURN jsonb_build_object(
        'total_searches', v_total_searches,
        'zero_result_searches', v_zero_result_searches,
        'success_rate', v_success_rate,
        'zero_result_rate', v_zero_result_rate,
        'top_queries', COALESCE(v_top_queries, '[]'::jsonb),
        'supply_gaps', COALESCE(v_supply_gaps, '[]'::jsonb),
        'period_from', p_from,
        'period_to', p_to
    );
END;
$$;

-- Source: 20260923000004_admin_final_truth_security_closure.sql -> permission: ops.view
CREATE OR REPLACE FUNCTION public.get_admin_announcements_history()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_result JSONB;
BEGIN
    IF v_actor IS NULL OR NOT public.has_admin_permission('ops.view') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    SELECT jsonb_agg(ann_row) INTO v_result
    FROM (
        SELECT
            pa.id,
            pa.title_en,
            pa.title_sw,
            pa.body_en,
            pa.body_sw,
            pa.target_audience,
            pa.priority,
            pa.starts_at,
            pa.expires_at,
            pa.sent_at,
            pa.is_active,
            pa.cta_label,
            pa.cta_url,
            pa.created_at,
            pa.created_by,
            p.full_name AS created_by_name,
            CASE
                WHEN pa.is_active = FALSE THEN 'DISABLED'
                WHEN pa.expires_at IS NOT NULL AND pa.expires_at < clock_timestamp() THEN 'EXPIRED'
                WHEN pa.starts_at > clock_timestamp() THEN 'SCHEDULED'
                ELSE 'LIVE'
            END AS calculated_status,
            COALESCE(r.read_count, 0) AS read_count,
            COALESCE(r.dismissed_count, 0) AS dismissed_count,
            COALESCE(o.outbox_status, 'COMPLETED') AS outbox_status,
            COALESCE(o.retry_count, 0) AS retry_count,
            o.last_error
        FROM public.platform_announcements pa
        LEFT JOIN public.profiles p ON p.id = pa.created_by
        LEFT JOIN (
            SELECT
                announcement_id,
                COUNT(read_at) AS read_count,
                COUNT(dismissed_at) AS dismissed_count
            FROM public.platform_announcement_receipts
            GROUP BY announcement_id
        ) r ON r.announcement_id = pa.id
        LEFT JOIN (
            SELECT
                aggregate_id,
                processing_status AS outbox_status,
                retry_count,
                last_error
            FROM public.notification_event_outbox
            WHERE aggregate_type = 'ANNOUNCEMENT'
        ) o ON o.aggregate_id = pa.id::text
        ORDER BY pa.created_at DESC
        LIMIT 50
    ) ann_row;

    RETURN COALESCE(v_result, '[]'::jsonb);
END;
$$;

-- Source: 20261211000010_platform_switches_incidents_and_system_health.sql -> permission: ops.view
CREATE OR REPLACE FUNCTION public.get_admin_incidents(
    p_status TEXT DEFAULT 'ALL',
    p_limit  INTEGER DEFAULT 50
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_items JSONB;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT (v_actor IS NULL AND session_user IN ('postgres', 'supabase_admin', 'service_role'))
       AND NOT public.has_admin_permission('ops.view') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', i.id,
                'switch_key', i.switch_key,
                'scope_value', i.scope_value,
                'status', i.status,
                'opened_by', i.opened_by,
                'opened_by_name', i.opened_by_name,
                'opened_at', i.opened_at,
                'open_reason', i.open_reason,
                'closed_by', i.closed_by,
                'closed_by_name', i.closed_by_name,
                'closed_at', i.closed_at,
                'close_note', i.close_note,
                'metadata', i.metadata
            )
            ORDER BY CASE WHEN i.status = 'OPEN' THEN 0 ELSE 1 END, i.opened_at DESC
        ),
        '[]'::jsonb
    )
    INTO v_items
    FROM (
        SELECT *
        FROM public.platform_incidents
        WHERE UPPER(COALESCE(p_status, 'ALL')) = 'ALL'
           OR status = UPPER(p_status)
        ORDER BY CASE WHEN status = 'OPEN' THEN 0 ELSE 1 END, opened_at DESC
        LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200)
    ) i;

    RETURN jsonb_build_object('incidents', v_items);
END;
$$;

-- Source: 20261212000002_p0_2_cron_jobs_and_health.sql -> permission: ops.view
CREATE OR REPLACE FUNCTION public.get_admin_system_health_telemetry()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_now TIMESTAMPTZ := clock_timestamp();
    v_crons JSONB := '[]'::jsonb;
    v_cron_rec RECORD;
    v_pg_cron_installed BOOLEAN := FALSE;
    v_pg_net_installed BOOLEAN := FALSE;
    v_has_project_url BOOLEAN := FALSE;
    v_has_worker_secret BOOLEAN := FALSE;
    v_vault_ready BOOLEAN := FALSE;
    v_scheduled_count INTEGER := 0;
    v_expected_count INTEGER := 0;
    v_is_scheduled BOOLEAN := FALSE;
    v_last_cron_success TIMESTAMPTZ;
    v_last_hb TIMESTAMPTZ;
    v_last_success TIMESTAMPTZ;
    v_last_error TEXT;
    v_missed_runs INTEGER;
    v_cron_status TEXT;
    v_outbox JSONB;
    v_outbox_http JSONB;
    v_http_last_status INTEGER := NULL;
    v_http_last_error TEXT := NULL;
    v_http_failures_1h INTEGER := 0;
    v_payments_30m JSONB;
    v_open_incidents JSONB;
    v_top_errors_24h JSONB;
    v_errors_24h_total INTEGER := 0;
    v_has_cron_red BOOLEAN := FALSE;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT (v_actor IS NULL AND session_user IN ('postgres', 'supabase_admin', 'service_role'))
       AND NOT public.has_admin_permission('ops.view') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
    END IF;

    SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
           AND to_regclass('cron.job') IS NOT NULL
    INTO v_pg_cron_installed;

    SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net')
    INTO v_pg_net_installed;

    BEGIN
        IF to_regclass('vault.secrets') IS NOT NULL THEN
            SELECT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'PROJECT_URL')
            INTO v_has_project_url;

            SELECT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
            INTO v_has_worker_secret;
        END IF;
    EXCEPTION WHEN OTHERS THEN
        v_has_project_url := FALSE;
        v_has_worker_secret := FALSE;
    END;

    v_vault_ready := (v_has_project_url AND v_has_worker_secret);

    FOR v_cron_rec IN
        SELECT * FROM public.mlohub_cron_job_definitions()
    LOOP
        v_expected_count := v_expected_count + 1;
        v_is_scheduled := FALSE;
        v_last_cron_success := NULL;
        v_last_hb := NULL;
        v_last_error := NULL;

        IF v_pg_cron_installed THEN
            BEGIN
                SELECT EXISTS (
                    SELECT 1 FROM cron.job j WHERE j.jobname = v_cron_rec.job_name
                ) INTO v_is_scheduled;

                IF v_is_scheduled THEN
                    v_scheduled_count := v_scheduled_count + 1;
                END IF;

                SELECT MAX(d.end_time)
                INTO v_last_cron_success
                FROM cron.job j
                JOIN cron.job_run_details d ON d.jobid = j.jobid
                WHERE j.jobname = v_cron_rec.job_name
                  AND d.status = 'succeeded';

                SELECT d.return_message
                INTO v_last_error
                FROM cron.job j
                JOIN cron.job_run_details d ON d.jobid = j.jobid
                WHERE j.jobname = v_cron_rec.job_name
                  AND d.status <> 'succeeded'
                ORDER BY d.start_time DESC
                LIMIT 1;
            EXCEPTION WHEN OTHERS THEN
                v_is_scheduled := FALSE;
                v_last_cron_success := NULL;
            END;
        END IF;

        SELECT
            CASE WHEN swh.status IN ('HEALTHY', 'OK') THEN swh.last_heartbeat ELSE NULL END,
            COALESCE(v_last_error, swh.details->>'last_error')
        INTO v_last_hb, v_last_error
        FROM public.system_worker_heartbeats swh
        WHERE swh.worker_name = v_cron_rec.job_name;

        v_last_success := GREATEST(v_last_cron_success, v_last_hb);
        IF v_last_success IS NULL THEN
            v_last_success := COALESCE(v_last_cron_success, v_last_hb);
        END IF;

        IF NOT v_is_scheduled THEN
            v_missed_runs := 0;
            v_cron_status := 'NOT_SCHEDULED';
            v_has_cron_red := TRUE;
        ELSIF v_last_success IS NULL THEN
            v_missed_runs := 2;
            v_cron_status := 'RED';
            v_has_cron_red := TRUE;
        ELSE
            v_missed_runs := GREATEST(
                0,
                FLOOR(EXTRACT(EPOCH FROM (v_now - v_last_success)) / 60.0 / v_cron_rec.interval_minutes)::INTEGER
            );
            IF v_missed_runs >= 2 THEN
                v_cron_status := 'RED';
                v_has_cron_red := TRUE;
            ELSIF v_missed_runs = 1 THEN
                v_cron_status := 'AMBER';
            ELSE
                v_cron_status := 'GREEN';
            END IF;
        END IF;

        v_crons := v_crons || jsonb_build_array(
            jsonb_build_object(
                'job_name', v_cron_rec.job_name,
                'label_en', v_cron_rec.label_en,
                'label_sw', v_cron_rec.label_sw,
                'schedule_utc', v_cron_rec.schedule_utc,
                'eat_time_label', v_cron_rec.eat_time_label,
                'expected_interval_minutes', v_cron_rec.interval_minutes,
                'needs_vault', v_cron_rec.needs_vault,
                'is_scheduled', v_is_scheduled,
                'last_success_at', v_last_success,
                'missed_runs', v_missed_runs,
                'status', v_cron_status,
                'last_error', v_last_error
            )
        );
    END LOOP;

    -- Inspect last pg_net outbox HTTP response when pg_net is installed
    IF v_pg_net_installed THEN
        BEGIN
            IF to_regclass('net._http_response') IS NOT NULL THEN
                SELECT r.status_code, COALESCE(r.error_msg, CASE WHEN r.status_code >= 400 THEN left(COALESCE(r.content, ''), 200) ELSE NULL END)
                INTO v_http_last_status, v_http_last_error
                FROM net._http_response r
                ORDER BY r.created DESC
                LIMIT 1;

                SELECT COUNT(*)::INTEGER
                INTO v_http_failures_1h
                FROM net._http_response r
                WHERE r.created >= (v_now - INTERVAL '1 hour')
                  AND (r.status_code IS NULL OR r.status_code >= 400 OR r.error_msg IS NOT NULL);
            END IF;
        EXCEPTION WHEN OTHERS THEN
            v_http_last_status := NULL;
            v_http_last_error := NULL;
            v_http_failures_1h := 0;
        END;
    END IF;

    v_outbox_http := jsonb_build_object(
        'last_status_code', v_http_last_status,
        'last_error', v_http_last_error,
        'failures_1h', v_http_failures_1h
    );

    SELECT jsonb_build_object(
        'pending_count', (SELECT COUNT(*)::INTEGER FROM public.notification_event_outbox WHERE processing_status = 'PENDING'),
        'processing_count', (SELECT COUNT(*)::INTEGER FROM public.notification_event_outbox WHERE processing_status = 'PROCESSING'),
        'failed_last_hour', (SELECT COUNT(*)::INTEGER FROM public.notification_event_outbox WHERE processing_status IN ('FAILED', 'DEAD_LETTER') AND created_at >= (v_now - INTERVAL '1 hour')),
        'dead_letter_count', (SELECT COUNT(*)::INTEGER FROM public.notification_event_outbox WHERE processing_status = 'DEAD_LETTER'),
        'sms_failures_last_hour', (
            (SELECT COUNT(*)::INTEGER FROM public.sms_logs WHERE UPPER(COALESCE(status, '')) IN ('FAILED', 'ERROR', 'UNDELIVERED') AND created_at >= (v_now - INTERVAL '1 hour'))
            +
            (SELECT COUNT(*)::INTEGER FROM public.notification_deliveries WHERE channel::TEXT = 'SMS' AND status::TEXT IN ('FAILED', 'PERMANENTLY_FAILED') AND created_at >= (v_now - INTERVAL '1 hour'))
        )
    ) INTO v_outbox;

    WITH recent_payments AS (
        SELECT
            COALESCE(NULLIF(trim(method_code), ''), payment_method::TEXT, 'UNKNOWN') AS method_key,
            status::TEXT AS pay_status
        FROM public.payments
        WHERE created_at >= (v_now - INTERVAL '30 minutes')
    ),
    by_method AS (
        SELECT
            method_key,
            COUNT(*)::INTEGER AS total_attempts,
            COUNT(*) FILTER (WHERE pay_status IN ('FAILED', 'CANCELLED', 'EXPIRED'))::INTEGER AS failed_count
        FROM recent_payments
        GROUP BY method_key
    )
    SELECT jsonb_build_object(
        'total_attempts', COALESCE((SELECT COUNT(*)::INTEGER FROM recent_payments), 0),
        'failed_count', COALESCE((SELECT COUNT(*)::INTEGER FROM recent_payments WHERE pay_status IN ('FAILED', 'CANCELLED', 'EXPIRED')), 0),
        'error_rate_pct', CASE
            WHEN (SELECT COUNT(*) FROM recent_payments) = 0 THEN 0
            ELSE ROUND(((SELECT COUNT(*) FROM recent_payments WHERE pay_status IN ('FAILED', 'CANCELLED', 'EXPIRED'))::NUMERIC / (SELECT COUNT(*) FROM recent_payments)::NUMERIC) * 100.0, 1)
        END,
        'by_method', COALESCE(
            (SELECT jsonb_agg(
                jsonb_build_object(
                    'method', bm.method_key,
                    'total_attempts', bm.total_attempts,
                    'failed_count', bm.failed_count,
                    'error_rate_pct', CASE WHEN bm.total_attempts = 0 THEN 0 ELSE ROUND((bm.failed_count::NUMERIC / bm.total_attempts::NUMERIC) * 100.0, 1) END
                ) ORDER BY bm.failed_count DESC, bm.method_key ASC
            ) FROM by_method bm),
            '[]'::jsonb
        )
    ) INTO v_payments_30m;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', pi.id,
                'switch_key', pi.switch_key,
                'scope_value', pi.scope_value,
                'opened_by_name', pi.opened_by_name,
                'opened_at', pi.opened_at,
                'open_reason', pi.open_reason
            ) ORDER BY pi.opened_at DESC
        ),
        '[]'::jsonb
    )
    INTO v_open_incidents
    FROM public.platform_incidents pi
    WHERE pi.status = 'OPEN';

    -- Top client errors in the last 24h (grouped by fingerprint)
    SELECT COUNT(*)::INTEGER
    INTO v_errors_24h_total
    FROM public.client_error_events
    WHERE created_at >= (v_now - INTERVAL '24 hours');

    WITH grouped AS (
        SELECT
            fingerprint,
            MAX(message) AS message,
            MAX(route) AS route,
            MAX(platform) AS platform,
            COUNT(*)::INTEGER AS occurrences,
            COUNT(DISTINCT device_hash)::INTEGER AS affected_devices,
            MAX(created_at) AS last_seen_at
        FROM public.client_error_events
        WHERE created_at >= (v_now - INTERVAL '24 hours')
        GROUP BY fingerprint
        ORDER BY COUNT(*) DESC, MAX(created_at) DESC
        LIMIT 10
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'fingerprint', g.fingerprint,
                'message', g.message,
                'route', g.route,
                'platform', g.platform,
                'occurrences', g.occurrences,
                'affected_devices', g.affected_devices,
                'last_seen_at', g.last_seen_at
            )
            ORDER BY g.occurrences DESC, g.last_seen_at DESC
        ),
        '[]'::jsonb
    )
    INTO v_top_errors_24h
    FROM grouped g;

    RETURN jsonb_build_object(
        'checked_at', v_now,
        'has_cron_red', v_has_cron_red,
        'cron_summary', jsonb_build_object(
            'scheduled', v_scheduled_count,
            'expected', v_expected_count,
            'pg_cron_installed', v_pg_cron_installed,
            'pg_net_installed', v_pg_net_installed,
            'vault_ready', v_vault_ready,
            'vault', jsonb_build_object(
                'PROJECT_URL', v_has_project_url,
                'NOTIFICATION_WORKER_SECRET', v_has_worker_secret
            )
        ),
        'outbox_http', v_outbox_http,
        'crons', v_crons,
        'outbox', v_outbox,
        'payments_30m', v_payments_30m,
        'open_incidents', v_open_incidents,
        'client_errors_24h_total', v_errors_24h_total,
        'top_client_errors_24h', v_top_errors_24h
    );
END;
$$;

-- Source: 20261211000005_admin_live_ops_board_and_paginated_orders.sql -> permission: ops.act
CREATE OR REPLACE FUNCTION public.admin_nudge_restaurant_accept_secure(
    p_order_id VARCHAR(80),
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_order RECORD;
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_bucket BIGINT := floor(extract(epoch FROM clock_timestamp()) / 60)::BIGINT;
    v_dedupe TEXT;
    v_member RECORD;
    v_notif_id VARCHAR(80);
    v_token RECORD;
    v_title_en TEXT := 'Urgent: Please accept order now';
    v_title_sw TEXT := 'Haraka: Tafadhali kubali oda sasa';
    v_body_en TEXT;
    v_body_sw TEXT;
    v_notified INTEGER := 0;
BEGIN
    PERFORM public.require_admin_permission_aal2('ops.act');
    IF NOT public.has_admin_permission('ops.act') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;
    IF length(v_reason) < 3 THEN
        RAISE EXCEPTION '400 Bad Request: A reason is required.';
    END IF;

    SELECT o.*, r.name AS restaurant_name
    INTO v_order
    FROM public.orders o
    LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
    WHERE o.id = p_order_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order % not found.', p_order_id;
    END IF;

    v_dedupe := 'admin_nudge_accept:' || p_order_id || ':' || v_bucket::TEXT;
    v_body_en := 'MloHub Ops: Paid order ' || COALESCE(v_order.order_number, p_order_id) || ' is waiting. Please accept now.';
    v_body_sw := 'MloHub Ops: Oda iliyolipwa ' || COALESCE(v_order.order_number, p_order_id) || ' inasubiri. Tafadhali kubali sasa.';

    PERFORM public.emit_notification_event(
        p_event_type := 'RESTAURANT_NEW_PAID_ORDER'::public.notification_event_type_enum,
        p_aggregate_type := 'ORDER',
        p_aggregate_id := p_order_id,
        p_payload := jsonb_build_object(
            'order_id', p_order_id,
            'order_number', v_order.order_number,
            'restaurant_id', v_order.restaurant_id,
            'admin_nudge', TRUE,
            'reason', v_reason,
            'body_en', v_body_en,
            'body_sw', v_body_sw,
            'dedupe_key', v_dedupe
        ),
        p_idempotency_key := v_dedupe,
        p_priority := 'HIGH'::public.notification_priority_enum,
        p_communication_class := 'TRANSACTIONAL'::public.communication_class_enum
    );

    FOR v_member IN
        SELECT DISTINCT
            rm.user_id,
            CASE WHEN lower(COALESCE(p.language, 'sw')) = 'en' THEN 'en' ELSE 'sw' END AS lang,
            COALESCE(public.normalize_tz_phone(p.phone), p.phone) AS phone
        FROM public.restaurant_members rm
        JOIN public.profiles p ON p.id = rm.user_id
        WHERE rm.restaurant_id = v_order.restaurant_id
          AND rm.is_active = TRUE
          AND rm.role IN ('OWNER', 'MANAGER')
    LOOP
        INSERT INTO public.notifications (
            user_id, type, category, title_en, title_sw, message_en, message_sw,
            action_type, data, communication_class, priority, locale, dedupe_key
        ) VALUES (
            v_member.user_id, 'RESTAURANT_NEW_PAID_ORDER', 'ORDER'::public.notification_category_enum,
            v_title_en, v_title_sw, v_body_en, v_body_sw,
            'OPEN_ORDER', jsonb_build_object('order_id', p_order_id, 'admin_nudge', TRUE),
            'TRANSACTIONAL'::public.communication_class_enum, 'HIGH'::public.notification_priority_enum,
            v_member.lang, v_dedupe
        )
        ON CONFLICT (user_id, dedupe_key) DO NOTHING
        RETURNING id INTO v_notif_id;

        IF v_notif_id IS NOT NULL THEN
            v_notified := v_notified + 1;
            IF v_member.phone IS NOT NULL AND trim(v_member.phone) <> '' THEN
                INSERT INTO public.notification_deliveries (
                    notification_id, user_id, channel, recipient_address, provider, status,
                    idempotency_key, locale, rendered_title, rendered_body
                ) VALUES (
                    v_notif_id, v_member.user_id, 'SMS'::public.notification_channel_enum,
                    v_member.phone, 'BEEM_NEXTSMS', 'PENDING'::public.notification_delivery_status_enum,
                    v_dedupe || ':sms:' || v_member.user_id, v_member.lang,
                    CASE WHEN v_member.lang = 'en' THEN v_title_en ELSE v_title_sw END,
                    CASE WHEN v_member.lang = 'en' THEN v_body_en ELSE v_body_sw END
                )
                ON CONFLICT (idempotency_key) DO NOTHING;
            END IF;

            FOR v_token IN
                SELECT id, expo_token FROM public.push_tokens
                WHERE user_id = v_member.user_id AND revoked_at IS NULL AND expo_token IS NOT NULL AND trim(expo_token) <> ''
            LOOP
                INSERT INTO public.notification_deliveries (
                    notification_id, user_id, channel, recipient_address, provider, status,
                    idempotency_key, locale, rendered_title, rendered_body
                ) VALUES (
                    v_notif_id, v_member.user_id, 'PUSH'::public.notification_channel_enum,
                    v_token.expo_token, 'EXPO_PUSH', 'PENDING'::public.notification_delivery_status_enum,
                    v_dedupe || ':push:' || v_token.id, v_member.lang,
                    CASE WHEN v_member.lang = 'en' THEN v_title_en ELSE v_title_sw END,
                    CASE WHEN v_member.lang = 'en' THEN v_body_en ELSE v_body_sw END
                )
                ON CONFLICT (idempotency_key) DO NOTHING;
            END LOOP;
        END IF;
    END LOOP;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_actor,
        'ADMIN_NUDGE_RESTAURANT_ACCEPT',
        'ORDER',
        p_order_id,
        jsonb_build_object(
            'reason', v_reason,
            'restaurant_id', v_order.restaurant_id,
            'members_notified', v_notified,
            'dedupe_key', v_dedupe
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'order_id', p_order_id,
        'members_notified', v_notified,
        'dedupe_key', v_dedupe
    );
END;
$$;

-- Source: 20261211000005_admin_live_ops_board_and_paginated_orders.sql -> permission: ops.act
CREATE OR REPLACE FUNCTION public.admin_pause_branch_secure(
    p_branch_id UUID,
    p_reason TEXT,
    p_duration_minutes INTEGER DEFAULT 30
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_duration INTEGER := GREATEST(5, LEAST(480, COALESCE(p_duration_minutes, 30)));
    v_branch RECORD;
    v_paused_until TIMESTAMPTZ := clock_timestamp() + make_interval(mins => v_duration);
BEGIN
    PERFORM public.require_admin_permission_aal2('ops.act');
    IF NOT public.has_admin_permission('ops.act') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;
    IF length(v_reason) < 3 THEN
        RAISE EXCEPTION '400 Bad Request: A pause reason is required.';
    END IF;

    SELECT * INTO v_branch FROM public.restaurant_branches WHERE id = p_branch_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Branch % not found.', p_branch_id;
    END IF;

    UPDATE public.restaurant_branches
    SET operational_mode = 'PAUSED'::public.branch_operational_mode_enum,
        pause_reason = v_reason,
        paused_until = v_paused_until,
        updated_at = clock_timestamp()
    WHERE id = p_branch_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_actor,
        'ADMIN_PAUSE_BRANCH',
        'BRANCH',
        p_branch_id::TEXT,
        jsonb_build_object(
            'restaurant_id', v_branch.restaurant_id,
            'previous_mode', v_branch.operational_mode::TEXT,
            'new_mode', 'PAUSED',
            'duration_minutes', v_duration,
            'paused_until', v_paused_until,
            'reason', v_reason
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'branch_id', p_branch_id,
        'operational_mode', 'PAUSED',
        'paused_until', v_paused_until
    );
END;
$$;

-- Source: 20261211000005_admin_live_ops_board_and_paginated_orders.sql -> permission: ops.act
CREATE OR REPLACE FUNCTION public.admin_cancel_and_refund_order_secure(
    p_order_id VARCHAR(80),
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_order RECORD;
    v_refund_res JSONB := '{}'::jsonb;
    v_refund_id UUID := NULL;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.require_admin_permission_aal2('ops.act');
    IF NOT public.has_admin_permission('ops.act') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;
    IF length(v_reason) < 3 THEN
        RAISE EXCEPTION '400 Bad Request: A cancellation reason is required.';
    END IF;

    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order % not found.', p_order_id;
    END IF;

    IF v_order.status = 'COMPLETED'::public.order_status_enum THEN
        RAISE EXCEPTION '400 Bad Request: Completed orders cannot be cancelled.';
    END IF;

    IF v_order.status = 'CANCELLED'::public.order_status_enum THEN
        RETURN jsonb_build_object(
            'success', TRUE,
            'idempotent', TRUE,
            'order_id', p_order_id,
            'status', 'CANCELLED'
        );
    END IF;

    -- Cancel atomically with cancellation_source = 'ADMIN'
    UPDATE public.orders
    SET status = 'CANCELLED'::public.order_status_enum,
        cancelled_at = v_now,
        cancellation_source = 'ADMIN',
        cancellation_reason = v_reason,
        updated_at = v_now
    WHERE id = p_order_id;

    -- Reuse existing safe refund request path (derives ADMIN_CANCELLED & PLATFORM responsibility)
    v_refund_res := public.request_refund_restaurant_cancel_secure(p_order_id, v_actor, v_reason);
    IF (v_refund_res->>'refund_request_id') IS NOT NULL THEN
        v_refund_id := (v_refund_res->>'refund_request_id')::UUID;
    END IF;

    INSERT INTO public.order_operational_events (
        order_id, restaurant_id, branch_id, event_type,
        actor_user_id, actor_role, reason_code, event_details, created_at
    ) VALUES (
        p_order_id, v_order.restaurant_id, v_order.branch_id,
        'ORDER_CANCELLED', v_actor, 'ADMIN', 'ADMIN_LIVE_OPS_CANCEL',
        jsonb_build_object(
            'reason', v_reason,
            'previous_status', v_order.status::TEXT,
            'refund_request_id', v_refund_id
        ),
        v_now
    );

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_actor,
        'ADMIN_CANCEL_AND_REFUND_ORDER',
        'ORDER',
        p_order_id,
        jsonb_build_object(
            'order_number', v_order.order_number,
            'previous_status', v_order.status::TEXT,
            'cancellation_source', 'ADMIN',
            'reason', v_reason,
            'refund_request_id', v_refund_id,
            'refunded', COALESCE((v_refund_res->>'refunded')::BOOLEAN, FALSE)
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'order_id', p_order_id,
        'status', 'CANCELLED',
        'cancellation_source', 'ADMIN',
        'refund_request_id', v_refund_id,
        'refunded', COALESCE((v_refund_res->>'refunded')::BOOLEAN, FALSE)
    );
END;
$$;

-- Source: 20261211000005_admin_live_ops_board_and_paginated_orders.sql -> permission: ops.act
CREATE OR REPLACE FUNCTION public.admin_mark_issue_handled_secure(
    p_issue_id UUID,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_issue RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.require_admin_permission_aal2('ops.act');
    IF NOT public.has_admin_permission('ops.act') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;
    IF length(v_reason) < 3 THEN
        RAISE EXCEPTION '400 Bad Request: A handling note is required.';
    END IF;

    SELECT * INTO v_issue FROM public.order_issues WHERE id = p_issue_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order issue % not found.', p_issue_id;
    END IF;

    UPDATE public.order_issues
    SET status = 'RESOLVED',
        admin_note = v_reason,
        admin_resolved_at = v_now,
        admin_resolved_by = v_actor,
        updated_at = v_now
    WHERE id = p_issue_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_actor,
        'ADMIN_MARK_ISSUE_HANDLED',
        'ORDER_ISSUE',
        p_issue_id::TEXT,
        jsonb_build_object(
            'order_id', v_issue.order_id,
            'issue_type', v_issue.issue_type,
            'previous_status', v_issue.status,
            'reason', v_reason
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'issue_id', p_issue_id,
        'order_id', v_issue.order_id,
        'status', 'RESOLVED'
    );
END;
$$;

-- Source: 20261211000010_platform_switches_incidents_and_system_health.sql -> permission: ops.act
CREATE OR REPLACE FUNCTION public.set_platform_switch_secure(
    p_switch_key TEXT,
    p_enabled    BOOLEAN,
    p_reason     TEXT,
    p_payload    JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT := 'Admin';
    v_now TIMESTAMPTZ := clock_timestamp();
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_key TEXT := upper(trim(COALESCE(p_switch_key, '')));
    v_row RECORD;
    v_scope TEXT := NULL;
    v_incident_key TEXT;
    v_incident_opens BOOLEAN := FALSE;
    v_incident_id UUID := NULL;
    v_incident_status TEXT := NULL;
    v_zones TEXT[];
    v_methods TEXT[];
    v_zone_name TEXT;
    v_method_code TEXT;
    v_banner_en TEXT;
    v_banner_sw TEXT;
    v_banner_ends TIMESTAMPTZ;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    PERFORM public.require_admin_permission_aal2('ops.act');

    IF NOT public.has_admin_permission('ops.act') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
    END IF;

    IF length(v_reason) < 4 THEN
        RAISE EXCEPTION '400 Bad Request: Reason required (minimum 4 characters).';
    END IF;

    IF v_key NOT IN (
        'ORDERS_PAUSED',
        'PAUSED_ZONES',
        'PAYMENT_METHOD',
        'CUSTOMER_BANNER',
        'RESTAURANT_APPLICATIONS',
        'MAINTENANCE_MODE'
    ) THEN
        RAISE EXCEPTION '400 Bad Request: Unsupported platform switch %.', p_switch_key;
    END IF;

    SELECT COALESCE(NULLIF(trim(full_name), ''), NULLIF(trim(email), ''), 'Admin')
    INTO v_actor_name
    FROM public.profiles
    WHERE id = v_actor;

    SELECT * INTO v_row
    FROM public.platform_operational_settings
    WHERE id = TRUE
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '500 Internal Error: Platform operational settings row missing.';
    END IF;

    IF v_key = 'ORDERS_PAUSED' THEN
        v_incident_key := 'ORDERS_PAUSED';
        v_incident_opens := COALESCE(p_enabled, FALSE);

        UPDATE public.platform_operational_settings
        SET orders_paused = COALESCE(p_enabled, FALSE),
            updated_by = v_actor,
            updated_at = v_now,
            change_reason = v_reason
        WHERE id = TRUE;

    ELSIF v_key = 'MAINTENANCE_MODE' THEN
        v_incident_key := 'MAINTENANCE_MODE';
        v_incident_opens := COALESCE(p_enabled, FALSE);

        UPDATE public.platform_operational_settings
        SET maintenance_mode = COALESCE(p_enabled, FALSE),
            updated_by = v_actor,
            updated_at = v_now,
            change_reason = v_reason
        WHERE id = TRUE;

    ELSIF v_key = 'RESTAURANT_APPLICATIONS' THEN
        -- p_enabled = TRUE means applications ON (normal); FALSE means turned OFF (incident OPEN)
        v_incident_key := 'RESTAURANT_APPLICATIONS_OFF';
        v_incident_opens := NOT COALESCE(p_enabled, TRUE);

        UPDATE public.platform_operational_settings
        SET restaurant_applications_enabled = COALESCE(p_enabled, TRUE),
            updated_by = v_actor,
            updated_at = v_now,
            change_reason = v_reason
        WHERE id = TRUE;

    ELSIF v_key = 'PAUSED_ZONES' THEN
        v_zone_name := trim(COALESCE(p_payload->>'zone', ''));
        IF length(v_zone_name) < 2 THEN
            RAISE EXCEPTION '400 Bad Request: A delivery zone or neighbourhood name is required.';
        END IF;

        v_scope := v_zone_name;
        v_incident_key := 'PAUSED_ZONE:' || upper(v_zone_name);
        v_incident_opens := COALESCE(p_enabled, FALSE);

        -- Remove case-insensitive existing entry first
        SELECT COALESCE(array_agg(z), '{}'::TEXT[])
        INTO v_zones
        FROM unnest(COALESCE(v_row.paused_zones, '{}'::TEXT[])) AS z
        WHERE lower(trim(z)) <> lower(v_zone_name);

        IF v_incident_opens THEN
            v_zones := array_append(v_zones, v_zone_name);
        END IF;

        UPDATE public.platform_operational_settings
        SET paused_zones = v_zones,
            updated_by = v_actor,
            updated_at = v_now,
            change_reason = v_reason
        WHERE id = TRUE;

    ELSIF v_key = 'PAYMENT_METHOD' THEN
        v_method_code := upper(trim(COALESCE(p_payload->>'method', '')));
        IF v_method_code NOT IN ('MPESA', 'MIXX_BY_YAS', 'AIRTEL_MONEY', 'HALOPESA', 'CARD', 'CRDB', 'NMB') THEN
            RAISE EXCEPTION '400 Bad Request: Invalid payment method code %.', v_method_code;
        END IF;

        v_scope := v_method_code;
        v_incident_key := 'PAYMENT_METHOD:' || v_method_code;
        -- p_enabled = TRUE means DISABLE/PAUSE the payment method (switch ON = disruption)
        v_incident_opens := COALESCE(p_enabled, FALSE);

        SELECT COALESCE(array_agg(m), '{}'::TEXT[])
        INTO v_methods
        FROM unnest(COALESCE(v_row.disabled_payment_methods, '{}'::TEXT[])) AS m
        WHERE upper(trim(m)) <> v_method_code;

        IF v_incident_opens THEN
            v_methods := array_append(v_methods, v_method_code);
        END IF;

        UPDATE public.platform_operational_settings
        SET disabled_payment_methods = v_methods,
            updated_by = v_actor,
            updated_at = v_now,
            change_reason = v_reason
        WHERE id = TRUE;

    ELSIF v_key = 'CUSTOMER_BANNER' THEN
        v_incident_key := 'CUSTOMER_BANNER';
        v_incident_opens := COALESCE(p_enabled, FALSE);
        v_banner_en := trim(COALESCE(p_payload->>'text_en', v_row.customer_banner_en, ''));
        v_banner_sw := trim(COALESCE(p_payload->>'text_sw', v_row.customer_banner_sw, ''));

        IF p_payload ? 'ends_at' AND NULLIF(trim(COALESCE(p_payload->>'ends_at', '')), '') IS NOT NULL THEN
            v_banner_ends := (p_payload->>'ends_at')::TIMESTAMPTZ;
        ELSIF v_incident_opens THEN
            v_banner_ends := COALESCE(v_row.customer_banner_ends_at, v_now + INTERVAL '2 hours');
        ELSE
            v_banner_ends := NULL;
        END IF;

        IF v_incident_opens AND (length(v_banner_en) < 3 OR length(v_banner_sw) < 3) THEN
            RAISE EXCEPTION '400 Bad Request: Customer banner requires both English and Swahili text.';
        END IF;

        UPDATE public.platform_operational_settings
        SET customer_banner_enabled = v_incident_opens,
            customer_banner_en = CASE WHEN v_incident_opens THEN v_banner_en ELSE '' END,
            customer_banner_sw = CASE WHEN v_incident_opens THEN v_banner_sw ELSE '' END,
            customer_banner_ends_at = CASE WHEN v_incident_opens THEN v_banner_ends ELSE NULL END,
            updated_by = v_actor,
            updated_at = v_now,
            change_reason = v_reason
        WHERE id = TRUE;
    END IF;

    -- Open or close incident log entry
    IF v_incident_opens THEN
        SELECT id INTO v_incident_id
        FROM public.platform_incidents
        WHERE switch_key = v_incident_key
          AND status = 'OPEN'
        ORDER BY opened_at DESC
        LIMIT 1;

        IF v_incident_id IS NULL THEN
            INSERT INTO public.platform_incidents (
                switch_key,
                scope_value,
                status,
                opened_by,
                opened_by_name,
                opened_at,
                open_reason,
                metadata
            ) VALUES (
                v_incident_key,
                v_scope,
                'OPEN',
                v_actor,
                v_actor_name,
                v_now,
                v_reason,
                COALESCE(p_payload, '{}'::jsonb)
            )
            RETURNING id INTO v_incident_id;
        ELSE
            UPDATE public.platform_incidents
            SET open_reason = v_reason,
                metadata = COALESCE(p_payload, '{}'::jsonb)
            WHERE id = v_incident_id;
        END IF;
        v_incident_status := 'OPEN';
    ELSE
        UPDATE public.platform_incidents
        SET status = 'CLOSED',
            closed_by = v_actor,
            closed_by_name = v_actor_name,
            closed_at = v_now,
            close_note = v_reason
        WHERE switch_key = v_incident_key
          AND status = 'OPEN'
        RETURNING id INTO v_incident_id;

        v_incident_status := CASE WHEN v_incident_id IS NOT NULL THEN 'CLOSED' ELSE 'NONE' END;
    END IF;

    -- Immutable audit log entry
    INSERT INTO public.audit_logs (
        admin_user_id,
        admin_name,
        action,
        target_type,
        target_id,
        details,
        created_at
    ) VALUES (
        v_actor::TEXT,
        v_actor_name,
        'PLATFORM_SWITCH_UPDATED',
        'PLATFORM_SWITCH',
        v_incident_key,
        jsonb_build_object(
            'switch_key', v_key,
            'incident_key', v_incident_key,
            'scope_value', v_scope,
            'enabled', p_enabled,
            'incident_id', v_incident_id,
            'incident_status', v_incident_status,
            'reason', v_reason,
            'payload', COALESCE(p_payload, '{}'::jsonb)
        ),
        v_now
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'switch_key', v_key,
        'incident_key', v_incident_key,
        'incident_id', v_incident_id,
        'incident_status', v_incident_status,
        'switches', public.get_public_platform_switches()
    );
END;
$$;

-- Source: 20260927000400_admin_aal2_complete_hardening.sql -> permission: ops.act
CREATE OR REPLACE FUNCTION public.publish_platform_announcement_secure(
    p_title_en TEXT,
    p_title_sw TEXT DEFAULT NULL,
    p_body_en TEXT DEFAULT NULL,
    p_body_sw TEXT DEFAULT NULL,
    p_target_audience VARCHAR(30) DEFAULT 'ALL',
    p_priority VARCHAR(20) DEFAULT 'NORMAL',
    p_starts_at TIMESTAMPTZ DEFAULT clock_timestamp(),
    p_expires_at TIMESTAMPTZ DEFAULT NULL,
    p_cta_label VARCHAR(100) DEFAULT NULL,
    p_cta_url VARCHAR(255) DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_announcement_id UUID;
    v_actor_name TEXT;
    v_title_en TEXT;
    v_title_sw TEXT;
    v_body_en TEXT;
    v_body_sw TEXT;
BEGIN
    PERFORM public.require_admin_permission_aal2('ops.act');

    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF NOT public.has_admin_permission('ops.act') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required to publish announcements.';
    END IF;

    v_title_en := trim(COALESCE(p_title_en, ''));
    v_body_en  := trim(COALESCE(p_body_en, ''));

    IF length(v_title_en) < 3 THEN
        RAISE EXCEPTION '400 Bad Request: Announcement title must be at least 3 characters.';
    END IF;

    IF length(v_body_en) < 5 THEN
        RAISE EXCEPTION '400 Bad Request: Announcement body must be at least 5 characters.';
    END IF;

    -- Fallback Swahili text if blank
    v_title_sw := CASE WHEN length(trim(COALESCE(p_title_sw, ''))) > 0 THEN trim(p_title_sw) ELSE v_title_en END;
    v_body_sw  := CASE WHEN length(trim(COALESCE(p_body_sw, ''))) > 0 THEN trim(p_body_sw) ELSE v_body_en END;

    IF p_target_audience NOT IN ('ALL', 'CUSTOMERS', 'RESTAURANTS', 'ADMINS') THEN
        RAISE EXCEPTION '400 Bad Request: Invalid target audience %.', p_target_audience;
    END IF;

    IF p_priority NOT IN ('LOW', 'NORMAL', 'HIGH', 'URGENT') THEN
        RAISE EXCEPTION '400 Bad Request: Invalid priority %.', p_priority;
    END IF;

    IF p_expires_at IS NOT NULL AND p_expires_at <= COALESCE(p_starts_at, clock_timestamp()) THEN
        RAISE EXCEPTION '400 Bad Request: Expiration time must be after the start time.';
    END IF;

    SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor;

    -- Insert announcement row
    INSERT INTO public.platform_announcements (
        title_en, title_sw, body_en, body_sw,
        target_audience, priority, starts_at, expires_at,
        cta_label, cta_url, sent_at, is_active, created_by
    ) VALUES (
        v_title_en, v_title_sw, v_body_en, v_body_sw,
        p_target_audience, p_priority, COALESCE(p_starts_at, clock_timestamp()), p_expires_at,
        trim(p_cta_label), trim(p_cta_url), clock_timestamp(), TRUE, v_actor
    ) RETURNING id INTO v_announcement_id;

    -- Correctly insert into notification_event_outbox with processing_status
    INSERT INTO public.notification_event_outbox (
        event_type,
        aggregate_type,
        aggregate_id,
        payload,
        priority,
        communication_class,
        processing_status,
        idempotency_key
    )
    VALUES (
        'SYSTEM_ANNOUNCEMENT',
        'ANNOUNCEMENT',
        v_announcement_id::text,
        jsonb_build_object(
            'announcement_id', v_announcement_id,
            'title_en', v_title_en,
            'title_sw', v_title_sw,
            'target_audience', p_target_audience,
            'priority', p_priority
        ),
        CASE WHEN p_priority IN ('HIGH', 'URGENT') THEN 'HIGH' ELSE 'MEDIUM' END,
        'MARKETING',
        'PENDING',
        'outbox:announcement:' || v_announcement_id::text
    );

    -- Audit log
    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::text,
        COALESCE(v_actor_name, 'Admin'),
        'PUBLISH_ANNOUNCEMENT',
        'ANNOUNCEMENT',
        v_announcement_id::text,
        jsonb_build_object(
            'title_en', v_title_en,
            'target_audience', p_target_audience,
            'priority', p_priority
        ),
        clock_timestamp()
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'announcement_id', v_announcement_id,
        'title_en', v_title_en,
        'target_audience', p_target_audience
    );
END;
$$;

-- Source: 20260923000002_admin_announcements_and_intelligence.sql -> permission: ops.act
CREATE OR REPLACE FUNCTION public.deactivate_platform_announcement_secure(
    p_announcement_id UUID,
    p_reason TEXT DEFAULT 'Administrative deactivation'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF NOT public.has_admin_permission('ops.act') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    UPDATE public.platform_announcements
    SET
        is_active = FALSE,
        updated_at = clock_timestamp()
    WHERE id = p_announcement_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Announcement % not found.', p_announcement_id;
    END IF;

    SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor;

    -- Atomic audit log insertion
    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::text,
        COALESCE(v_actor_name, 'Admin'),
        'DEACTIVATE_PLATFORM_ANNOUNCEMENT',
        'ANNOUNCEMENT',
        p_announcement_id::text,
        jsonb_build_object('reason', p_reason),
        clock_timestamp()
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'announcement_id', p_announcement_id,
        'is_active', FALSE
    );
END;
$$;

-- Source: 20260924000002_customer_location_search_runtime_closure.sql -> permission: ops.act
CREATE OR REPLACE FUNCTION public.update_service_city_market_status_secure(
    p_city_id UUID,
    p_status TEXT,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_is_admin BOOLEAN := FALSE;
    v_city RECORD;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    -- Require Administrator privileges
    SELECT EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = v_actor
          AND (role IN ('ADMIN', 'SUPER_ADMIN') OR roles && ARRAY['ADMIN'::public.user_role_enum, 'SUPER_ADMIN'::public.user_role_enum])
    ) INTO v_is_admin;

    IF NOT v_is_admin THEN
        RAISE EXCEPTION '403 Forbidden: Only platform administrators can modify market availability.';
    END IF;

    IF p_status NOT IN ('LIVE', 'COMING_SOON', 'DISABLED') THEN
        RAISE EXCEPTION '400 Bad Request: Invalid market status %. Must be LIVE, COMING_SOON, or DISABLED.', p_status;
    END IF;

    SELECT * INTO v_city
    FROM public.service_cities
    WHERE id = p_city_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Service city % not found.', p_city_id;
    END IF;

    UPDATE public.service_cities
    SET market_status = p_status
    WHERE id = p_city_id;

    -- Audit log
    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_actor,
        'UPDATE_MARKET_STATUS',
        'SERVICE_CITY',
        p_city_id::text,
        jsonb_build_object(
            'city_name', v_city.name,
            'previous_status', v_city.market_status,
            'new_status', p_status,
            'reason', p_reason
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'city_id', p_city_id,
        'city_name', v_city.name,
        'market_status', p_status
    );
END;
$$;
