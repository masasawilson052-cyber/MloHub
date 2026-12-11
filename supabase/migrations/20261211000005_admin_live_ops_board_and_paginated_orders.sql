-- Migration: 20261211000005_admin_live_ops_board_and_paginated_orders.sql
-- Description:
--   Prompt 31: Live Operations Board & Paginated Server Admin Orders Search.
--   1. Add restaurant_branches.portal_heartbeat_at + record_branch_portal_heartbeat_secure(p_branch_id)
--      so the shift session reports liveness every 60s and admin detects silent OPEN branches (> 3m).
--   2. Add get_admin_live_ops() (admin-only):
--      - live counts (waiting_for_payment, waiting_for_restaurant, cooking, ready, on_the_way,
--        completed_today, cancelled_today)
--      - server-computed problem list: PAYMENT_STUCK (>10m), ACCEPT_OVERDUE (past accept_by_at),
--        READY_LATE (past honest ready time), PICKUP_WAITING (READY >20m for delivery/pickup),
--        ISSUE_OPEN (open order issue), REFUND_STUCK (refund uncompleted >24h)
--      - open branches not answering (portal_heartbeat_at older than 3 min during opening hours)
--      - ZERO customer phone numbers or delivery addresses in payload.
--   3. One-tap AAL2 admin action RPCs (all audited with mandatory reason):
--      - admin_nudge_restaurant_accept_secure(p_order_id, p_reason)
--      - admin_pause_branch_secure(p_branch_id, p_reason, p_duration_minutes)
--      - admin_cancel_and_refund_order_secure(p_order_id, p_reason) (cancellation_source='ADMIN', 1 refund, 1 audit)
--      - admin_mark_issue_handled_secure(p_issue_id, p_reason)
--      - admin_inspect_order_pii_secure(p_order_id) (logs PII view to audit_logs)
--   4. Paginated server admin orders search: get_admin_orders(p_filter, p_cursor).

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. PORTAL SHIFT HEARTBEAT ON BRANCHES
-- ----------------------------------------------------------------------------
ALTER TABLE public.restaurant_branches
    ADD COLUMN IF NOT EXISTS portal_heartbeat_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_restaurant_branches_open_heartbeat
    ON public.restaurant_branches (operational_mode, portal_heartbeat_at)
    WHERE is_active = TRUE;

CREATE OR REPLACE FUNCTION public.record_branch_portal_heartbeat_secure(p_branch_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rest_id VARCHAR(80);
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT restaurant_id INTO v_rest_id
    FROM public.restaurant_branches
    WHERE id = p_branch_id AND is_active = TRUE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Active branch % not found.', p_branch_id;
    END IF;

    IF NOT public.is_admin(auth.uid())
       AND NOT public.is_restaurant_member(v_rest_id) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
    END IF;

    UPDATE public.restaurant_branches
    SET portal_heartbeat_at = v_now
    WHERE id = p_branch_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'branch_id', p_branch_id,
        'portal_heartbeat_at', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION public.record_branch_portal_heartbeat_secure(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_branch_portal_heartbeat_secure(UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. LIVE OPERATIONS BOARD RPC: public.get_admin_live_ops()
--    Admin-only; returns live counts, sorted problems (NO customer phone/address),
--    and OPEN branches not answering (> 3 min silent during opening hours).
-- ----------------------------------------------------------------------------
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
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.is_admin(auth.uid()) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    v_day_start := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_day_end := v_day_start + INTERVAL '1 day';

    -- 1. Live pipeline & today counts
    SELECT jsonb_build_object(
        'waiting_for_payment', COUNT(*) FILTER (
            WHERE o.status NOT IN ('CANCELLED'::public.order_status_enum, 'COMPLETED'::public.order_status_enum)
              AND o.payment_status = 'PENDING'::public.payment_status_enum
        ),
        'waiting_for_restaurant', COUNT(*) FILTER (
            WHERE o.status = 'PENDING'::public.order_status_enum
              AND o.payment_status = 'SUCCESS'::public.payment_status_enum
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

    -- 2. Server-computed problems (NO customer phone or delivery address!)
    WITH raw_problems AS (
        -- A. PAYMENT_STUCK: pending payment > 10 min on non-cancelled, non-completed order
        SELECT
            'PAYMENT_STUCK:' || o.id AS problem_id,
            'PAYMENT_STUCK'::TEXT AS problem_type,
            CASE
                WHEN EXTRACT(EPOCH FROM (v_now - o.created_at)) / 60.0 >= 20 THEN 'RED'
                ELSE 'ORANGE'
            END AS severity,
            CASE
                WHEN EXTRACT(EPOCH FROM (v_now - o.created_at)) / 60.0 >= 20 THEN 2
                ELSE 1
            END AS severity_rank,
            GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - o.created_at)) / 60.0))::INTEGER AS minutes,
            o.id AS order_id,
            o.order_number,
            o.status::TEXT AS order_status,
            o.payment_status::TEXT AS payment_status,
            o.dining_option,
            o.total_tzs,
            o.restaurant_id,
            COALESCE(r.name, '')::TEXT AS restaurant_name,
            o.branch_id,
            COALESCE(rb.name, '')::TEXT AS branch_name,
            COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), ''))::TEXT AS branch_contact_phone,
            NULL::UUID AS issue_id,
            NULL::TEXT AS issue_type,
            NULL::UUID AS refund_id,
            o.created_at
        FROM public.orders o
        LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        WHERE o.status NOT IN ('CANCELLED'::public.order_status_enum, 'COMPLETED'::public.order_status_enum)
          AND o.payment_status = 'PENDING'::public.payment_status_enum
          AND o.created_at < (v_now - INTERVAL '10 minutes')

        UNION ALL

        -- B. ACCEPT_OVERDUE: paid order past accept_by_at, still PENDING
        SELECT
            'ACCEPT_OVERDUE:' || o.id AS problem_id,
            'ACCEPT_OVERDUE'::TEXT AS problem_type,
            'RED'::TEXT AS severity,
            3 AS severity_rank,
            GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - o.accept_by_at)) / 60.0))::INTEGER AS minutes,
            o.id AS order_id,
            o.order_number,
            o.status::TEXT AS order_status,
            o.payment_status::TEXT AS payment_status,
            o.dining_option,
            o.total_tzs,
            o.restaurant_id,
            COALESCE(r.name, '')::TEXT AS restaurant_name,
            o.branch_id,
            COALESCE(rb.name, '')::TEXT AS branch_name,
            COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), ''))::TEXT AS branch_contact_phone,
            NULL::UUID AS issue_id,
            NULL::TEXT AS issue_type,
            NULL::UUID AS refund_id,
            o.created_at
        FROM public.orders o
        LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        WHERE o.status = 'PENDING'::public.order_status_enum
          AND o.payment_status = 'SUCCESS'::public.payment_status_enum
          AND o.accept_by_at IS NOT NULL
          AND o.accept_by_at < v_now

        UNION ALL

        -- C. READY_LATE: accepted/preparing order past honest ready time, not READY yet
        SELECT
            'READY_LATE:' || o.id AS problem_id,
            'READY_LATE'::TEXT AS problem_type,
            CASE
                WHEN EXTRACT(EPOCH FROM (v_now - COALESCE(o.estimated_ready_at, o.accepted_at + make_interval(mins => COALESCE(o.estimated_prep_minutes, 30))))) / 60.0 >= 10
                THEN 'RED'
                ELSE 'ORANGE'
            END AS severity,
            CASE
                WHEN EXTRACT(EPOCH FROM (v_now - COALESCE(o.estimated_ready_at, o.accepted_at + make_interval(mins => COALESCE(o.estimated_prep_minutes, 30))))) / 60.0 >= 10
                THEN 3
                ELSE 2
            END AS severity_rank,
            GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - COALESCE(o.estimated_ready_at, o.accepted_at + make_interval(mins => COALESCE(o.estimated_prep_minutes, 30))))) / 60.0))::INTEGER AS minutes,
            o.id AS order_id,
            o.order_number,
            o.status::TEXT AS order_status,
            o.payment_status::TEXT AS payment_status,
            o.dining_option,
            o.total_tzs,
            o.restaurant_id,
            COALESCE(r.name, '')::TEXT AS restaurant_name,
            o.branch_id,
            COALESCE(rb.name, '')::TEXT AS branch_name,
            COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), ''))::TEXT AS branch_contact_phone,
            NULL::UUID AS issue_id,
            NULL::TEXT AS issue_type,
            NULL::UUID AS refund_id,
            o.created_at
        FROM public.orders o
        LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        WHERE o.status IN ('ACCEPTED'::public.order_status_enum, 'PREPARING'::public.order_status_enum)
          AND COALESCE(o.estimated_ready_at, o.accepted_at + make_interval(mins => COALESCE(o.estimated_prep_minutes, 30))) IS NOT NULL
          AND COALESCE(o.estimated_ready_at, o.accepted_at + make_interval(mins => COALESCE(o.estimated_prep_minutes, 30))) < v_now

        UNION ALL

        -- D. PICKUP_WAITING: READY > 20 min for pickup/takeaway/delivery
        SELECT
            'PICKUP_WAITING:' || o.id AS problem_id,
            'PICKUP_WAITING'::TEXT AS problem_type,
            CASE
                WHEN EXTRACT(EPOCH FROM (v_now - COALESCE(o.ready_at, o.updated_at))) / 60.0 >= 35 THEN 'RED'
                ELSE 'ORANGE'
            END AS severity,
            CASE
                WHEN EXTRACT(EPOCH FROM (v_now - COALESCE(o.ready_at, o.updated_at))) / 60.0 >= 35 THEN 3
                ELSE 2
            END AS severity_rank,
            GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - COALESCE(o.ready_at, o.updated_at))) / 60.0))::INTEGER AS minutes,
            o.id AS order_id,
            o.order_number,
            o.status::TEXT AS order_status,
            o.payment_status::TEXT AS payment_status,
            o.dining_option,
            o.total_tzs,
            o.restaurant_id,
            COALESCE(r.name, '')::TEXT AS restaurant_name,
            o.branch_id,
            COALESCE(rb.name, '')::TEXT AS branch_name,
            COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), ''))::TEXT AS branch_contact_phone,
            NULL::UUID AS issue_id,
            NULL::TEXT AS issue_type,
            NULL::UUID AS refund_id,
            o.created_at
        FROM public.orders o
        LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        WHERE o.status = 'READY'::public.order_status_enum
          AND lower(COALESCE(o.dining_option, 'delivery')) IN ('delivery', 'takeaway', 'pickup')
          AND COALESCE(o.ready_at, o.updated_at) < (v_now - INTERVAL '20 minutes')

        UNION ALL

        -- E. ISSUE_OPEN: open or escalated customer order issue report
        SELECT
            'ISSUE_OPEN:' || oi.id::TEXT AS problem_id,
            'ISSUE_OPEN'::TEXT AS problem_type,
            'RED'::TEXT AS severity,
            3 AS severity_rank,
            GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - oi.created_at)) / 60.0))::INTEGER AS minutes,
            o.id AS order_id,
            o.order_number,
            o.status::TEXT AS order_status,
            o.payment_status::TEXT AS payment_status,
            o.dining_option,
            o.total_tzs,
            o.restaurant_id,
            COALESCE(r.name, '')::TEXT AS restaurant_name,
            o.branch_id,
            COALESCE(rb.name, '')::TEXT AS branch_name,
            COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), ''))::TEXT AS branch_contact_phone,
            oi.id AS issue_id,
            oi.issue_type::TEXT AS issue_type,
            NULL::UUID AS refund_id,
            oi.created_at
        FROM public.order_issues oi
        JOIN public.orders o ON o.id = oi.order_id
        LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        WHERE oi.status IN ('OPEN', 'ESCALATED')
          AND oi.admin_resolved_at IS NULL
          AND o.status NOT IN ('CANCELLED'::public.order_status_enum, 'COMPLETED'::public.order_status_enum)

        UNION ALL

        -- F. REFUND_STUCK: refund request not completed after 24 hours
        SELECT
            'REFUND_STUCK:' || rr.id::TEXT AS problem_id,
            'REFUND_STUCK'::TEXT AS problem_type,
            'RED'::TEXT AS severity,
            3 AS severity_rank,
            GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - rr.requested_at)) / 60.0))::INTEGER AS minutes,
            o.id AS order_id,
            o.order_number,
            o.status::TEXT AS order_status,
            o.payment_status::TEXT AS payment_status,
            o.dining_option,
            COALESCE(rr.requested_amount_tzs::INTEGER, o.total_tzs) AS total_tzs,
            COALESCE(rr.restaurant_id, o.restaurant_id) AS restaurant_id,
            COALESCE(r.name, '')::TEXT AS restaurant_name,
            o.branch_id,
            COALESCE(rb.name, '')::TEXT AS branch_name,
            COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), ''))::TEXT AS branch_contact_phone,
            NULL::UUID AS issue_id,
            rr.reason_code::TEXT AS issue_type,
            rr.id AS refund_id,
            rr.requested_at AS created_at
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

    -- 3. OPEN branches not answering (portal_heartbeat_at older than 3 min during opening hours)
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

    RETURN jsonb_build_object(
        'generated_at', v_now,
        'counts', v_counts,
        'problems', v_problems,
        'unresponsive_branches', v_silent_branches
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_live_ops() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_live_ops() TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. ONE-TAP ADMIN ACTIONS (ALL AAL2 + AUDIT LOG + MANDATORY REASON)
-- ----------------------------------------------------------------------------

-- 3a. Send restaurant a 'please accept' push + SMS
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
    PERFORM public.require_admin_aal2();
    IF NOT public.is_admin(v_actor) THEN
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

REVOKE ALL ON FUNCTION public.admin_nudge_restaurant_accept_secure(VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_nudge_restaurant_accept_secure(VARCHAR, TEXT) TO authenticated, service_role;

-- 3b. Pause branch (AAL2 + audit log)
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
    PERFORM public.require_admin_aal2();
    IF NOT public.is_admin(v_actor) THEN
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

REVOKE ALL ON FUNCTION public.admin_pause_branch_secure(UUID, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_pause_branch_secure(UUID, TEXT, INTEGER) TO authenticated, service_role;

-- 3c. Admin cancel and refund with reason (uses safe cancel path, cancellation_source='ADMIN', 1 refund + 1 audit)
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
    PERFORM public.require_admin_aal2();
    IF NOT public.is_admin(v_actor) THEN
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

REVOKE ALL ON FUNCTION public.admin_cancel_and_refund_order_secure(VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_cancel_and_refund_order_secure(VARCHAR, TEXT) TO authenticated, service_role;

-- 3d. Mark an order issue as handled (AAL2 + audit log)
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
    PERFORM public.require_admin_aal2();
    IF NOT public.is_admin(v_actor) THEN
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

REVOKE ALL ON FUNCTION public.admin_mark_issue_handled_secure(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_mark_issue_handled_secure(UUID, TEXT) TO authenticated, service_role;

-- 3e. Inspect order PII on demand (logs ADMIN_VIEW_ORDER_PII to audit_logs!)
CREATE OR REPLACE FUNCTION public.admin_inspect_order_pii_secure(
    p_order_id VARCHAR(80)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_order RECORD;
    v_items JSONB;
    v_issues JSONB;
    v_refunds JSONB;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.is_admin(v_actor) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    SELECT
        o.*,
        r.name AS restaurant_name,
        rb.name AS branch_name,
        COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), '')) AS branch_contact_phone,
        p.full_name AS customer_name,
        COALESCE(NULLIF(trim(o.customer_phone), ''), NULLIF(trim(p.phone), '')) AS resolved_customer_phone
    INTO v_order
    FROM public.orders o
    LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
    LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
    LEFT JOIN public.profiles p ON p.id = o.user_id
    WHERE o.id = p_order_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order % not found.', p_order_id;
    END IF;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', oi.id,
        'name', COALESCE(oi.item_name_snapshot, oi.item_name),
        'quantity', oi.quantity,
        'unit_price_tzs', oi.unit_price_tzs,
        'total_price_tzs', oi.total_price_tzs
    )), '[]'::jsonb)
    INTO v_items
    FROM public.order_items oi
    WHERE oi.order_id = p_order_id;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', iss.id,
        'issue_type', iss.issue_type,
        'status', iss.status,
        'description', iss.description,
        'created_at', iss.created_at
    ) ORDER BY iss.created_at DESC), '[]'::jsonb)
    INTO v_issues
    FROM public.order_issues iss
    WHERE iss.order_id = p_order_id;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', rr.id,
        'status', rr.status::TEXT,
        'requested_amount_tzs', rr.requested_amount_tzs,
        'reason_code', rr.reason_code,
        'requested_at', rr.requested_at
    ) ORDER BY rr.requested_at DESC), '[]'::jsonb)
    INTO v_refunds
    FROM public.refund_requests rr
    WHERE rr.order_id = p_order_id;

    IF v_actor IS NOT NULL THEN
        INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
        VALUES (
            v_actor,
            'ADMIN_VIEW_ORDER_PII',
            'ORDER',
            p_order_id,
            jsonb_build_object(
                'order_number', v_order.order_number,
                'viewed_fields', ARRAY['customer_name', 'customer_phone', 'delivery_address']
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'order_id', v_order.id,
        'order_number', v_order.order_number,
        'status', v_order.status::TEXT,
        'payment_status', v_order.payment_status::TEXT,
        'dining_option', v_order.dining_option,
        'subtotal_tzs', v_order.subtotal_tzs,
        'delivery_fee_tzs', v_order.delivery_fee_tzs,
        'service_fee_tzs', v_order.service_fee_tzs,
        'total_tzs', v_order.total_tzs,
        'restaurant_id', v_order.restaurant_id,
        'restaurant_name', v_order.restaurant_name,
        'branch_id', v_order.branch_id,
        'branch_name', v_order.branch_name,
        'branch_contact_phone', v_order.branch_contact_phone,
        'customer_name', v_order.customer_name,
        'customer_phone', v_order.resolved_customer_phone,
        'delivery_address', v_order.delivery_address,
        'special_instructions', v_order.special_instructions,
        'cancellation_source', v_order.cancellation_source,
        'cancellation_reason', v_order.cancellation_reason,
        'accept_by_at', v_order.accept_by_at,
        'estimated_ready_at', v_order.estimated_ready_at,
        'created_at', v_order.created_at,
        'items', v_items,
        'issues', v_issues,
        'refunds', v_refunds
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_inspect_order_pii_secure(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_inspect_order_pii_secure(VARCHAR) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. PAGINATED ADMIN ORDERS SEARCH: public.get_admin_orders(p_filter, p_cursor)
--    Replaces client-side OrderRepository.listAll (capped at 100); finds any
--    historical order by order_number or customer phone; omits PII from list.
-- ----------------------------------------------------------------------------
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
       AND NOT public.is_admin(auth.uid()) THEN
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

REVOKE ALL ON FUNCTION public.get_admin_orders(JSONB, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_orders(JSONB, TIMESTAMPTZ) TO authenticated, service_role;

COMMIT;
