-- Migration: 20261211000009_restaurant_health_score_and_fair_actions.sql
-- Description:
--   Prompt 34: Restaurant Health Score with Warnings First, Fair 2-Window Boost Removal,
--   Admin Review Queue, Public Holiday Exclusion, and Swahili Guidance.
--   - Thresholds & public holidays stored in public.platform_operational_settings (not code).
--   - Snapshots stored nightly in public.restaurant_health_snapshots; warning/action timeline in
--     public.restaurant_health_events AND public.audit_logs.
--   - NO automatic permanent deactivation. Restaurants < 20 orders get 'INSUFFICIENT_DATA' (no action).
--   - First AT_RISK window: SMS + Push warning + red portal banner with 3 worst orders (boost kept).
--   - Second 7-day window still AT_RISK/REVIEW: discovery boost suppressed (still searchable/orderable).
--   - REVIEW (30%+): queued for human admin review; owner can reply with a note.

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. THRESHOLDS & PUBLIC HOLIDAYS IN PLATFORM OPERATIONAL SETTINGS
-- ----------------------------------------------------------------------------
ALTER TABLE public.platform_operational_settings
    ADD COLUMN IF NOT EXISTS health_min_orders INTEGER NOT NULL DEFAULT 20 CHECK (health_min_orders >= 1),
    ADD COLUMN IF NOT EXISTS health_watch_threshold_pct NUMERIC(5,2) NOT NULL DEFAULT 10.00,
    ADD COLUMN IF NOT EXISTS health_at_risk_threshold_pct NUMERIC(5,2) NOT NULL DEFAULT 20.00,
    ADD COLUMN IF NOT EXISTS health_review_threshold_pct NUMERIC(5,2) NOT NULL DEFAULT 30.00,
    ADD COLUMN IF NOT EXISTS health_window_days INTEGER NOT NULL DEFAULT 28 CHECK (health_window_days >= 7),
    ADD COLUMN IF NOT EXISTS health_escalation_window_days INTEGER NOT NULL DEFAULT 7 CHECK (health_escalation_window_days >= 1),
    ADD COLUMN IF NOT EXISTS health_public_holidays DATE[] NOT NULL DEFAULT ARRAY[
        '2026-01-01'::DATE, '2026-01-12'::DATE, '2026-04-07'::DATE, '2026-04-26'::DATE,
        '2026-05-01'::DATE, '2026-07-07'::DATE, '2026-08-08'::DATE, '2026-10-14'::DATE,
        '2026-12-09'::DATE, '2026-12-25'::DATE, '2026-12-26'::DATE
    ];

-- ----------------------------------------------------------------------------
-- 2. RESTAURANT HEALTH COLUMNS, SNAPSHOTS & EVENTS TABLES
-- ----------------------------------------------------------------------------
ALTER TABLE public.restaurants
    ADD COLUMN IF NOT EXISTS health_level VARCHAR(24) NOT NULL DEFAULT 'INSUFFICIENT_DATA',
    ADD COLUMN IF NOT EXISTS health_boost_suppressed BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS health_at_risk_since TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS health_first_warning_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS health_review_queued_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS health_owner_reply_note TEXT,
    ADD COLUMN IF NOT EXISTS health_owner_replied_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.restaurant_health_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id VARCHAR(80) NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
    snapshot_date DATE NOT NULL,
    window_days INTEGER NOT NULL DEFAULT 28,
    paid_orders_count INTEGER NOT NULL DEFAULT 0,
    avoidable_cancels_count INTEGER NOT NULL DEFAULT 0,
    sold_out_cancels_count INTEGER NOT NULL DEFAULT 0,
    avoidable_cancel_rate_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
    wrong_missing_count INTEGER NOT NULL DEFAULT 0,
    wrong_missing_rate_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
    operations_issue_rate_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
    late_ready_count INTEGER NOT NULL DEFAULT 0,
    ready_orders_count INTEGER NOT NULL DEFAULT 0,
    late_ready_rate_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
    downtime_minutes INTEGER NOT NULL DEFAULT 0,
    opening_minutes INTEGER NOT NULL DEFAULT 0,
    downtime_rate_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
    avg_rating NUMERIC(3,2),
    published_reviews_count INTEGER NOT NULL DEFAULT 0,
    kitchen_verified BOOLEAN NOT NULL DEFAULT FALSE,
    health_score INTEGER,
    level VARCHAR(24) NOT NULL,
    boost_suppressed BOOLEAN NOT NULL DEFAULT FALSE,
    worst_orders JSONB NOT NULL DEFAULT '[]'::jsonb,
    top_cause VARCHAR(40) NOT NULL DEFAULT 'NONE',
    action_taken VARCHAR(40) NOT NULL DEFAULT 'NONE',
    computed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (restaurant_id, snapshot_date)
);

CREATE INDEX IF NOT EXISTS idx_rest_health_snap_rest_date
    ON public.restaurant_health_snapshots (restaurant_id, snapshot_date DESC);

ALTER TABLE public.restaurant_health_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins and owners/managers read restaurant health snapshots" ON public.restaurant_health_snapshots;
CREATE POLICY "Admins and owners/managers read restaurant health snapshots"
    ON public.restaurant_health_snapshots
    FOR SELECT
    TO authenticated
    USING (
        public.is_admin(auth.uid())
        OR EXISTS (
            SELECT 1 FROM public.restaurant_members rm
            WHERE rm.restaurant_id = restaurant_health_snapshots.restaurant_id
              AND rm.user_id = auth.uid()
              AND rm.is_active = TRUE
              AND rm.role IN ('OWNER'::public.restaurant_member_role_enum, 'MANAGER'::public.restaurant_member_role_enum)
        )
    );

CREATE TABLE IF NOT EXISTS public.restaurant_health_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id VARCHAR(80) NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
    event_type VARCHAR(40) NOT NULL,
    level VARCHAR(24) NOT NULL,
    message_en TEXT NOT NULL,
    message_sw TEXT NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    actor_user_id UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_rest_health_events_rest
    ON public.restaurant_health_events (restaurant_id, created_at DESC);

ALTER TABLE public.restaurant_health_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins and owners/managers read restaurant health events" ON public.restaurant_health_events;
CREATE POLICY "Admins and owners/managers read restaurant health events"
    ON public.restaurant_health_events
    FOR SELECT
    TO authenticated
    USING (
        public.is_admin(auth.uid())
        OR EXISTS (
            SELECT 1 FROM public.restaurant_members rm
            WHERE rm.restaurant_id = restaurant_health_events.restaurant_id
              AND rm.user_id = auth.uid()
              AND rm.is_active = TRUE
              AND rm.role IN ('OWNER'::public.restaurant_member_role_enum, 'MANAGER'::public.restaurant_member_role_enum)
        )
    );

-- ----------------------------------------------------------------------------
-- 3. CORE HEALTH COMPUTATION: public.compute_restaurant_health
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_restaurant_health(
    p_restaurant_id VARCHAR(80),
    p_days INTEGER DEFAULT 28,
    p_as_of TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_is_allowed BOOLEAN := FALSE;
    v_now TIMESTAMPTZ := COALESCE(p_as_of, clock_timestamp());
    v_days INTEGER := GREATEST(1, COALESCE(p_days, 28));
    v_window_start TIMESTAMPTZ := v_now - make_interval(days => v_days);
    v_settings RECORD;
    v_rest RECORD;

    v_min_orders INTEGER := 20;
    v_watch_pct NUMERIC(5,2) := 10.00;
    v_at_risk_pct NUMERIC(5,2) := 20.00;
    v_review_pct NUMERIC(5,2) := 30.00;
    v_holidays DATE[] := ARRAY[]::DATE[];

    v_paid_orders INTEGER := 0;
    v_avoidable_cancels INTEGER := 0;
    v_sold_out_cancels INTEGER := 0;
    v_missed_accept_cancels INTEGER := 0;
    v_wrong_missing INTEGER := 0;
    v_ops_issue_orders INTEGER := 0;
    v_avoidable_rate NUMERIC(5,2) := 0;
    v_wrong_missing_rate NUMERIC(5,2) := 0;
    v_ops_rate NUMERIC(5,2) := 0;

    v_ready_orders INTEGER := 0;
    v_late_ready INTEGER := 0;
    v_late_ready_rate NUMERIC(5,2) := 0;

    v_opening_minutes INTEGER := 0;
    v_downtime_minutes INTEGER := 0;
    v_downtime_rate NUMERIC(5,2) := 0;

    v_avg_rating NUMERIC(3,2) := NULL;
    v_reviews_count INTEGER := 0;
    v_kitchen_verified BOOLEAN := FALSE;

    v_level VARCHAR(24) := 'INSUFFICIENT_DATA';
    v_top_cause VARCHAR(40) := 'NONE';
    v_score INTEGER := NULL;
    v_worst_orders JSONB := '[]'::jsonb;
    v_events JSONB := '[]'::jsonb;
BEGIN
    IF auth.role() = 'service_role'
       OR (v_actor IS NULL AND session_user IN ('postgres', 'supabase_admin', 'service_role'))
       OR public.is_admin(v_actor) THEN
        v_is_allowed := TRUE;
    ELSIF v_actor IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.restaurant_members rm
            WHERE rm.restaurant_id = p_restaurant_id
              AND rm.user_id = v_actor
              AND rm.is_active = TRUE
              AND rm.role IN ('OWNER'::public.restaurant_member_role_enum, 'MANAGER'::public.restaurant_member_role_enum)
        ) INTO v_is_allowed;
    END IF;

    IF NOT v_is_allowed THEN
        RAISE EXCEPTION '403 Forbidden: Owner, Manager, or Admin access required for restaurant health.';
    END IF;

    SELECT * INTO v_rest FROM public.restaurants WHERE id = p_restaurant_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % not found.', p_restaurant_id;
    END IF;
    v_kitchen_verified := COALESCE(v_rest.kitchen_verified, FALSE);

    SELECT
        COALESCE(health_min_orders, 20) AS min_orders,
        COALESCE(health_watch_threshold_pct, 10.00) AS watch_pct,
        COALESCE(health_at_risk_threshold_pct, 20.00) AS at_risk_pct,
        COALESCE(health_review_threshold_pct, 30.00) AS review_pct,
        COALESCE(health_public_holidays, ARRAY[]::DATE[]) AS holidays
    INTO v_settings
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    IF FOUND THEN
        v_min_orders := v_settings.min_orders;
        v_watch_pct := v_settings.watch_pct;
        v_at_risk_pct := v_settings.at_risk_pct;
        v_review_pct := v_settings.review_pct;
        v_holidays := v_settings.holidays;
    END IF;

    -- 1. Paid orders & avoidable cancellations (excluding public holidays in Africa/Dar_es_Salaam)
    WITH eligible_orders AS (
        SELECT
            o.id,
            o.order_number,
            o.status,
            o.payment_status,
            o.cancellation_source,
            o.cancellation_reason,
            o.accepted_at,
            o.accept_by_at,
            o.ready_at,
            o.estimated_ready_at,
            o.delay_minutes,
            o.created_at,
            (
                o.status = 'CANCELLED'::public.order_status_enum
                AND (
                    o.cancellation_source = 'RESTAURANT'
                    OR (o.cancellation_source = 'SYSTEM' AND o.accepted_at IS NULL AND o.accept_by_at IS NOT NULL)
                    OR lower(COALESCE(o.cancellation_reason, '')) LIKE '%sold out%'
                    OR lower(COALESCE(o.cancellation_reason, '')) LIKE '%out of stock%'
                    OR lower(COALESCE(o.cancellation_reason, '')) LIKE '%imeisha%'
                )
            ) AS is_avoidable_cancel,
            (
                o.status = 'CANCELLED'::public.order_status_enum
                AND (
                    lower(COALESCE(o.cancellation_reason, '')) LIKE '%sold out%'
                    OR lower(COALESCE(o.cancellation_reason, '')) LIKE '%out of stock%'
                    OR lower(COALESCE(o.cancellation_reason, '')) LIKE '%imeisha%'
                )
            ) AS is_sold_out_cancel,
            (
                o.status = 'CANCELLED'::public.order_status_enum
                AND o.cancellation_source = 'SYSTEM'
                AND o.accepted_at IS NULL
                AND o.accept_by_at IS NOT NULL
            ) AS is_missed_accept
        FROM public.orders o
        WHERE o.restaurant_id = p_restaurant_id
          AND o.payment_status IN ('SUCCESS'::public.payment_status_enum, 'REFUNDED'::public.payment_status_enum)
          AND o.created_at >= v_window_start
          AND o.created_at <= v_now
          AND NOT ((o.created_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE = ANY(v_holidays))
    ),
    confirmed_issues AS (
        SELECT DISTINCT oi.order_id, oi.issue_type, oi.description, oi.created_at
        FROM public.order_issues oi
        JOIN eligible_orders eo ON eo.id = oi.order_id
        WHERE oi.issue_type IN ('WRONG_ITEMS', 'MISSING_ITEMS')
          AND oi.status <> 'DECLINED'
          AND (
              oi.admin_resolution_responsibility = 'RESTAURANT'
              OR oi.restaurant_response_action IN ('REFUND_ITEMS', 'REFUND_FULL')
          )
    )
    SELECT
        COUNT(*)::INTEGER,
        COUNT(*) FILTER (WHERE eo.is_avoidable_cancel)::INTEGER,
        COUNT(*) FILTER (WHERE eo.is_sold_out_cancel)::INTEGER,
        COUNT(*) FILTER (WHERE eo.is_missed_accept)::INTEGER,
        COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM confirmed_issues ci WHERE ci.order_id = eo.id))::INTEGER,
        COUNT(*) FILTER (
            WHERE eo.is_avoidable_cancel
               OR EXISTS (SELECT 1 FROM confirmed_issues ci WHERE ci.order_id = eo.id)
        )::INTEGER,
        COUNT(*) FILTER (WHERE eo.ready_at IS NOT NULL AND eo.estimated_ready_at IS NOT NULL)::INTEGER,
        COUNT(*) FILTER (
            WHERE eo.ready_at IS NOT NULL
              AND eo.estimated_ready_at IS NOT NULL
              AND eo.ready_at > (eo.estimated_ready_at - make_interval(mins => COALESCE(eo.delay_minutes, 0)))
        )::INTEGER
    INTO
        v_paid_orders,
        v_avoidable_cancels,
        v_sold_out_cancels,
        v_missed_accept_cancels,
        v_wrong_missing,
        v_ops_issue_orders,
        v_ready_orders,
        v_late_ready
    FROM eligible_orders eo;

    IF v_paid_orders > 0 THEN
        v_avoidable_rate := ROUND((100.0 * v_avoidable_cancels) / v_paid_orders, 2);
        v_wrong_missing_rate := ROUND((100.0 * v_wrong_missing) / v_paid_orders, 2);
        v_ops_rate := ROUND((100.0 * v_ops_issue_orders) / v_paid_orders, 2);
    END IF;

    IF v_ready_orders > 0 THEN
        v_late_ready_rate := ROUND((100.0 * v_late_ready) / v_ready_orders, 2);
    END IF;

    -- 2. Top 3 worst orders for portal red banner
    WITH worst_raw AS (
        SELECT
            o.id AS order_id,
            o.order_number,
            CASE
                WHEN o.cancellation_source = 'SYSTEM' AND o.accepted_at IS NULL THEN 'MISSED_ACCEPT'
                WHEN lower(COALESCE(o.cancellation_reason, '')) ~ '(sold out|out of stock|imeisha)' THEN 'SOLD_OUT'
                ELSE 'RESTAURANT_CANCEL'
            END AS issue_kind,
            COALESCE(NULLIF(trim(o.cancellation_reason), ''), 'Order cancelled') AS reason,
            o.created_at
        FROM public.orders o
        WHERE o.restaurant_id = p_restaurant_id
          AND o.payment_status IN ('SUCCESS'::public.payment_status_enum, 'REFUNDED'::public.payment_status_enum)
          AND o.status = 'CANCELLED'::public.order_status_enum
          AND o.created_at >= v_window_start
          AND o.created_at <= v_now
          AND NOT ((o.created_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE = ANY(v_holidays))
          AND (
              o.cancellation_source = 'RESTAURANT'
              OR (o.cancellation_source = 'SYSTEM' AND o.accepted_at IS NULL AND o.accept_by_at IS NOT NULL)
              OR lower(COALESCE(o.cancellation_reason, '')) ~ '(sold out|out of stock|imeisha)'
          )
        UNION ALL
        SELECT
            o.id AS order_id,
            o.order_number,
            oi.issue_type::TEXT AS issue_kind,
            COALESCE(NULLIF(trim(oi.description), ''), oi.issue_type::TEXT) AS reason,
            oi.created_at
        FROM public.order_issues oi
        JOIN public.orders o ON o.id = oi.order_id
        WHERE o.restaurant_id = p_restaurant_id
          AND o.created_at >= v_window_start
          AND o.created_at <= v_now
          AND NOT ((o.created_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE = ANY(v_holidays))
          AND oi.issue_type IN ('WRONG_ITEMS', 'MISSING_ITEMS')
          AND oi.status <> 'DECLINED'
          AND (
              oi.admin_resolution_responsibility = 'RESTAURANT'
              OR oi.restaurant_response_action IN ('REFUND_ITEMS', 'REFUND_FULL')
          )
    )
    SELECT COALESCE(jsonb_agg(to_jsonb(w) ORDER BY w.created_at DESC), '[]'::jsonb)
    INTO v_worst_orders
    FROM (SELECT * FROM worst_raw ORDER BY created_at DESC LIMIT 3) w;

    -- 3. Downtime vs branch opening minutes (non-holiday days in window)
    SELECT
        GREATEST(1, COUNT(*)) * 720 * GREATEST(1, v_days - (
            SELECT COUNT(*)::INTEGER FROM unnest(v_holidays) hd
            WHERE hd >= (v_window_start AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE
              AND hd <= (v_now AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE
        ))
    INTO v_opening_minutes
    FROM public.restaurant_branches rb
    WHERE rb.restaurant_id = p_restaurant_id AND rb.is_active = TRUE;

    SELECT
        COALESCE(SUM(
            CASE
                WHEN al.action IN ('ADMIN_PAUSE_BRANCH', 'BRANCH_AUTO_PAUSED')
                THEN GREATEST(15, LEAST(480, COALESCE((al.details->>'duration_minutes')::INTEGER, 30)))
                ELSE 0
            END
        ), 0)::INTEGER
    INTO v_downtime_minutes
    FROM public.audit_logs al
    WHERE al.created_at >= v_window_start
      AND al.created_at <= v_now
      AND NOT ((al.created_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE = ANY(v_holidays))
      AND (
          al.details->>'restaurant_id' = p_restaurant_id
          OR al.target_id IN (SELECT id::TEXT FROM public.restaurant_branches WHERE restaurant_id = p_restaurant_id)
      );

    -- Add current silent/paused minutes if currently paused or unresponsive during opening hours
    SELECT v_downtime_minutes + COALESCE(SUM(
        CASE
            WHEN rb.operational_mode = 'PAUSED'::public.branch_operational_mode_enum THEN 30
            WHEN rb.operational_mode = 'OPEN'::public.branch_operational_mode_enum
                 AND public.is_branch_within_opening_hours(rb.id, 'Delivery', v_now)
                 AND rb.portal_heartbeat_at IS NOT NULL
                 AND rb.portal_heartbeat_at < (v_now - INTERVAL '3 minutes')
            THEN LEAST(120, GREATEST(3, FLOOR(EXTRACT(EPOCH FROM (v_now - rb.portal_heartbeat_at)) / 60.0))::INTEGER)
            ELSE 0
        END
    ), 0)::INTEGER
    INTO v_downtime_minutes
    FROM public.restaurant_branches rb
    WHERE rb.restaurant_id = p_restaurant_id AND rb.is_active = TRUE;

    IF v_opening_minutes > 0 THEN
        v_downtime_rate := LEAST(100.00, ROUND((100.0 * v_downtime_minutes) / v_opening_minutes, 2));
    END IF;

    -- 4. Published reviews rating
    SELECT COUNT(*)::INTEGER, ROUND(AVG(rating)::NUMERIC, 2)
    INTO v_reviews_count, v_avg_rating
    FROM public.reviews
    WHERE restaurant_id = p_restaurant_id
      AND visibility_status = 'PUBLISHED';

    -- 5. Determine primary cause & health level from platform settings thresholds
    IF v_sold_out_cancels > 0 AND v_sold_out_cancels >= GREATEST(v_missed_accept_cancels, v_wrong_missing) THEN
        v_top_cause := 'SOLD_OUT';
    ELSIF v_missed_accept_cancels > 0 AND v_missed_accept_cancels >= v_wrong_missing THEN
        v_top_cause := 'MISSED_ACCEPT';
    ELSIF v_wrong_missing > 0 AND v_wrong_missing >= v_avoidable_cancels THEN
        v_top_cause := 'WRONG_MISSING';
    ELSIF v_avoidable_cancels > 0 THEN
        v_top_cause := 'RESTAURANT_REJECT';
    ELSIF v_late_ready_rate >= 25 THEN
        v_top_cause := 'LATE_READY';
    ELSE
        v_top_cause := 'NONE';
    END IF;

    IF v_paid_orders < v_min_orders THEN
        v_level := 'INSUFFICIENT_DATA';
        v_score := NULL;
    ELSE
        IF v_ops_rate >= v_review_pct THEN
            v_level := 'REVIEW';
        ELSIF v_ops_rate >= v_at_risk_pct THEN
            v_level := 'AT_RISK';
        ELSIF v_ops_rate >= v_watch_pct THEN
            v_level := 'WATCH';
        ELSE
            v_level := 'GOOD';
        END IF;

        -- Composite 0-100 score: 60% ops reliability, 20% verified kitchen (Meituan research), 20% rating/punctuality
        v_score := GREATEST(0, LEAST(100, ROUND(
            GREATEST(0, 60.0 - (v_ops_rate * 2.0))
            + (CASE WHEN v_kitchen_verified THEN 20.0 ELSE 0.0 END)
            + GREATEST(0, 10.0 - (v_late_ready_rate * 0.25))
            + (COALESCE(v_avg_rating, 4.5) / 5.0) * 10.0
        )::INTEGER));
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', e.id,
            'event_type', e.event_type,
            'level', e.level,
            'message_en', e.message_en,
            'message_sw', e.message_sw,
            'details', e.details,
            'created_at', e.created_at
        ) ORDER BY e.created_at DESC
    ), '[]'::jsonb)
    INTO v_events
    FROM (
        SELECT * FROM public.restaurant_health_events
        WHERE restaurant_id = p_restaurant_id
        ORDER BY created_at DESC
        LIMIT 20
    ) e;

    RETURN jsonb_build_object(
        'restaurant_id', p_restaurant_id,
        'restaurant_name', v_rest.name,
        'as_of', v_now,
        'window_days', v_days,
        'min_orders_required', v_min_orders,
        'enough_orders', (v_paid_orders >= v_min_orders),
        'paid_orders_count', v_paid_orders,
        'avoidable_cancels_count', v_avoidable_cancels,
        'sold_out_cancels_count', v_sold_out_cancels,
        'avoidable_cancel_rate_pct', v_avoidable_rate,
        'wrong_missing_count', v_wrong_missing,
        'wrong_missing_rate_pct', v_wrong_missing_rate,
        'operations_issue_rate_pct', v_ops_rate,
        'late_ready_count', v_late_ready,
        'ready_orders_count', v_ready_orders,
        'late_ready_rate_pct', v_late_ready_rate,
        'downtime_minutes', v_downtime_minutes,
        'opening_minutes', v_opening_minutes,
        'downtime_rate_pct', v_downtime_rate,
        'avg_rating', v_avg_rating,
        'published_reviews_count', v_reviews_count,
        'kitchen_verified', v_kitchen_verified,
        'health_score', v_score,
        'level', v_level,
        'top_cause', v_top_cause,
        'boost_suppressed', COALESCE(v_rest.health_boost_suppressed, FALSE),
        'at_risk_since', v_rest.health_at_risk_since,
        'first_warning_at', v_rest.health_first_warning_at,
        'review_queued_at', v_rest.health_review_queued_at,
        'owner_reply_note', v_rest.health_owner_reply_note,
        'owner_replied_at', v_rest.health_owner_replied_at,
        'worst_orders', v_worst_orders,
        'thresholds', jsonb_build_object(
            'watch_pct', v_watch_pct,
            'at_risk_pct', v_at_risk_pct,
            'review_pct', v_review_pct
        ),
        'events', v_events
    );
END;
$$;

REVOKE ALL ON FUNCTION public.compute_restaurant_health(VARCHAR, INTEGER, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_restaurant_health(VARCHAR, INTEGER, TIMESTAMPTZ) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. NIGHTLY HEALTH SNAPSHOT & FAIR 2-WINDOW ESCALATION JOB
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.run_nightly_restaurant_health_job(
    p_as_of TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := COALESCE(p_as_of, clock_timestamp());
    v_snap_date DATE := (v_now AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE;
    v_window_days INTEGER := 28;
    v_escalation_days INTEGER := 7;
    v_rest RECORD;
    v_health JSONB;
    v_level VARCHAR(24);
    v_ops_rate NUMERIC(5,2);
    v_boost_suppressed BOOLEAN;
    v_action VARCHAR(40);
    v_owner RECORD;
    v_dedupe TEXT;
    v_notif_id VARCHAR(80);
    v_token RECORD;
    v_processed INTEGER := 0;
    v_warned INTEGER := 0;
    v_boost_removed INTEGER := 0;
    v_review_queued INTEGER := 0;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT (auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin', 'service_role')) THEN
        RAISE EXCEPTION '403 Forbidden: Service role required for nightly health job.';
    END IF;

    SELECT COALESCE(health_window_days, 28), COALESCE(health_escalation_window_days, 7)
    INTO v_window_days, v_escalation_days
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    FOR v_rest IN
        SELECT *
        FROM public.restaurants
        WHERE is_active = TRUE
          AND is_published = TRUE
          AND archived_at IS NULL
    LOOP
        v_health := public.compute_restaurant_health(v_rest.id, v_window_days, v_now);
        v_level := v_health->>'level';
        v_ops_rate := COALESCE((v_health->>'operations_issue_rate_pct')::NUMERIC, 0);
        v_boost_suppressed := COALESCE(v_rest.health_boost_suppressed, FALSE);
        v_action := 'NONE';

        IF v_level = 'INSUFFICIENT_DATA' THEN
            -- < 20 orders: no action at all
            UPDATE public.restaurants
            SET health_level = 'INSUFFICIENT_DATA',
                health_boost_suppressed = FALSE
            WHERE id = v_rest.id;
            v_boost_suppressed := FALSE;

        ELSIF v_level = 'GOOD' THEN
            IF v_rest.health_boost_suppressed = TRUE THEN
                INSERT INTO public.restaurant_health_events (restaurant_id, event_type, level, message_en, message_sw, details)
                VALUES (
                    v_rest.id, 'BOOST_RESTORED', 'GOOD',
                    'Your operations score recovered to GOOD. Discovery boosting is restored.',
                    'Afya ya mgahawa wako imerudi kuwa NZURI. Kupaumbele kwenye utafutaji kumerudishwa.',
                    jsonb_build_object('ops_rate_pct', v_ops_rate)
                );
                INSERT INTO public.audit_logs (admin_user_id, admin_name, action, target_type, target_id, details)
                VALUES ('SYSTEM', 'MloHub Health System', 'RESTAURANT_HEALTH_BOOST_RESTORED', 'RESTAURANT', v_rest.id, jsonb_build_object('ops_rate_pct', v_ops_rate));
            END IF;
            UPDATE public.restaurants
            SET health_level = 'GOOD',
                health_boost_suppressed = FALSE,
                health_at_risk_since = NULL,
                health_review_queued_at = NULL
            WHERE id = v_rest.id;
            v_boost_suppressed := FALSE;

        ELSIF v_level = 'WATCH' THEN
            v_action := 'WATCH_TIP';
            UPDATE public.restaurants
            SET health_level = 'WATCH',
                health_at_risk_since = NULL,
                health_boost_suppressed = FALSE
            WHERE id = v_rest.id;
            v_boost_suppressed := FALSE;

        ELSE
            -- AT_RISK or REVIEW (fair two-window escalation; NEVER automatic permanent deactivation!)
            IF v_rest.health_at_risk_since IS NULL THEN
                -- First window: send 1 warning SMS + Push + audit log; DO NOT remove boost yet!
                v_action := 'AT_RISK_WARNING';
                v_warned := v_warned + 1;
                v_boost_suppressed := FALSE;

                UPDATE public.restaurants
                SET health_level = v_level,
                    health_at_risk_since = v_now,
                    health_first_warning_at = v_now,
                    health_boost_suppressed = FALSE,
                    health_review_queued_at = CASE WHEN v_level = 'REVIEW' THEN COALESCE(health_review_queued_at, v_now) ELSE health_review_queued_at END
                WHERE id = v_rest.id;

                INSERT INTO public.restaurant_health_events (restaurant_id, event_type, level, message_en, message_sw, details)
                VALUES (
                    v_rest.id, 'AT_RISK_WARNING', v_level,
                    'Warning: Your issue rate reached ' || v_ops_rate::TEXT || '%. Fix within ' || v_escalation_days::TEXT || ' days to keep discovery boost.',
                    'Onyo: Kiwango cha matatizo ya oda kimefikia ' || v_ops_rate::TEXT || '%. Rekebisha ndani ya siku ' || v_escalation_days::TEXT || ' ili usipoteze kipaumbele.',
                    jsonb_build_object('ops_rate_pct', v_ops_rate, 'worst_orders', v_health->'worst_orders')
                );

                INSERT INTO public.audit_logs (admin_user_id, admin_name, action, target_type, target_id, details)
                VALUES (
                    'SYSTEM', 'MloHub Health System', 'RESTAURANT_HEALTH_WARNING', 'RESTAURANT', v_rest.id,
                    jsonb_build_object('level', v_level, 'ops_rate_pct', v_ops_rate, 'window_start', v_now)
                );

                -- Send owner SMS + Push warning
                v_dedupe := 'health_warning:' || v_rest.id || ':' || v_snap_date::TEXT;
                FOR v_owner IN
                    SELECT DISTINCT
                        rm.user_id,
                        CASE WHEN lower(COALESCE(p.language, 'sw')) = 'en' THEN 'en' ELSE 'sw' END AS lang,
                        COALESCE(public.normalize_tz_phone(p.phone), p.phone) AS phone
                    FROM public.restaurant_members rm
                    JOIN public.profiles p ON p.id = rm.user_id
                    WHERE rm.restaurant_id = v_rest.id AND rm.is_active = TRUE
                      AND rm.role = 'OWNER'::public.restaurant_member_role_enum
                LOOP
                    INSERT INTO public.notifications (
                        user_id, type, category, title_en, title_sw, message_en, message_sw,
                        action_type, data, communication_class, priority, locale, dedupe_key
                    ) VALUES (
                        v_owner.user_id, 'SYSTEM_ANNOUNCEMENT', 'RESTAURANT'::public.notification_category_enum,
                        'Restaurant Health Warning', 'Onyo la Afya ya Mgahawa',
                        'Your cancellation/issue rate is ' || v_ops_rate::TEXT || '%. Open MloHub Portal to fix within ' || v_escalation_days::TEXT || ' days.',
                        'Kiwango cha kufutwa/matatizo ya oda ni ' || v_ops_rate::TEXT || '%. Fungua Portal ya MloHub kurekebisha ndani ya siku ' || v_escalation_days::TEXT || '.',
                        'OPEN_RESTAURANT_HEALTH', jsonb_build_object('restaurant_id', v_rest.id, 'level', v_level, 'ops_rate_pct', v_ops_rate),
                        'TRANSACTIONAL'::public.communication_class_enum, 'HIGH'::public.notification_priority_enum,
                        v_owner.lang, v_dedupe
                    )
                    ON CONFLICT (user_id, dedupe_key) DO NOTHING
                    RETURNING id INTO v_notif_id;

                    IF v_notif_id IS NOT NULL THEN
                        IF v_owner.phone IS NOT NULL AND trim(v_owner.phone) <> '' THEN
                            INSERT INTO public.notification_deliveries (
                                notification_id, user_id, channel, recipient_address, provider, status,
                                idempotency_key, locale, rendered_title, rendered_body
                            ) VALUES (
                                v_notif_id, v_owner.user_id, 'SMS'::public.notification_channel_enum,
                                v_owner.phone, 'BEEM_NEXTSMS', 'PENDING'::public.notification_delivery_status_enum,
                                v_dedupe || ':sms:' || v_owner.user_id, v_owner.lang,
                                CASE WHEN v_owner.lang = 'en' THEN 'Restaurant Health Warning' ELSE 'Onyo la Afya ya Mgahawa' END,
                                CASE WHEN v_owner.lang = 'en'
                                    THEN 'MloHub warning: Your issue rate is ' || v_ops_rate::TEXT || '%. Fix within ' || v_escalation_days::TEXT || ' days to keep discovery boost.'
                                    ELSE 'Onyo MloHub: Matatizo ya oda yamefikia ' || v_ops_rate::TEXT || '%. Rekebisha ndani ya siku ' || v_escalation_days::TEXT || ' kwenye portal.'
                                END
                            )
                            ON CONFLICT (idempotency_key) DO NOTHING;
                        END IF;
                        FOR v_token IN
                            SELECT id, expo_token FROM public.push_tokens
                            WHERE user_id = v_owner.user_id AND revoked_at IS NULL AND expo_token IS NOT NULL AND trim(expo_token) <> ''
                        LOOP
                            INSERT INTO public.notification_deliveries (
                                notification_id, user_id, channel, recipient_address, provider, status,
                                idempotency_key, locale, rendered_title, rendered_body
                            ) VALUES (
                                v_notif_id, v_owner.user_id, 'PUSH'::public.notification_channel_enum,
                                v_token.expo_token, 'EXPO_PUSH', 'PENDING'::public.notification_delivery_status_enum,
                                v_dedupe || ':push:' || v_token.id, v_owner.lang,
                                CASE WHEN v_owner.lang = 'en' THEN 'Restaurant Health Warning' ELSE 'Onyo la Afya ya Mgahawa' END,
                                CASE WHEN v_owner.lang = 'en'
                                    THEN 'Issue rate is ' || v_ops_rate::TEXT || '%. Fix within ' || v_escalation_days::TEXT || ' days.'
                                    ELSE 'Matatizo ya oda yamefikia ' || v_ops_rate::TEXT || '%. Rekebisha ndani ya siku ' || v_escalation_days::TEXT || '.'
                                END
                            )
                            ON CONFLICT (idempotency_key) DO NOTHING;
                        END LOOP;
                    END IF;
                END LOOP;

            ELSIF v_now >= (v_rest.health_at_risk_since + make_interval(days => v_escalation_days)) THEN
                -- Second 7-day window still AT_RISK or REVIEW -> remove discovery boost (still searchable & orderable!)
                IF NOT COALESCE(v_rest.health_boost_suppressed, FALSE) THEN
                    v_action := 'AT_RISK_BOOST_REMOVED';
                    v_boost_removed := v_boost_removed + 1;
                    v_boost_suppressed := TRUE;

                    INSERT INTO public.restaurant_health_events (restaurant_id, event_type, level, message_en, message_sw, details)
                    VALUES (
                        v_rest.id, 'BOOST_REMOVED', v_level,
                        'Discovery boost paused after a second 7-day window at ' || v_ops_rate::TEXT || '%. Customers can still find and order from you.',
                        'Kipaumbele cha utafutaji kimesimamishwa baada ya wiki ya pili kwenye ' || v_ops_rate::TEXT || '%. Wateja bado wanaweza kukupata na kuagiza.',
                        jsonb_build_object('ops_rate_pct', v_ops_rate, 'at_risk_since', v_rest.health_at_risk_since)
                    );

                    INSERT INTO public.audit_logs (admin_user_id, admin_name, action, target_type, target_id, details)
                    VALUES (
                        'SYSTEM', 'MloHub Health System', 'RESTAURANT_HEALTH_BOOST_REMOVED', 'RESTAURANT', v_rest.id,
                        jsonb_build_object('level', v_level, 'ops_rate_pct', v_ops_rate, 'at_risk_since', v_rest.health_at_risk_since)
                    );
                END IF;

                UPDATE public.restaurants
                SET health_level = v_level,
                    health_boost_suppressed = TRUE,
                    health_review_queued_at = CASE WHEN v_level = 'REVIEW' THEN COALESCE(health_review_queued_at, v_now) ELSE health_review_queued_at END
                WHERE id = v_rest.id;
            ELSE
                -- Still inside first 7-day grace window after warning: keep boost, do NOT re-warn
                UPDATE public.restaurants
                SET health_level = v_level,
                    health_review_queued_at = CASE WHEN v_level = 'REVIEW' THEN COALESCE(health_review_queued_at, v_now) ELSE health_review_queued_at END
                WHERE id = v_rest.id;
            END IF;

            IF v_level = 'REVIEW' AND v_rest.health_review_queued_at IS NULL THEN
                v_review_queued := v_review_queued + 1;
                INSERT INTO public.restaurant_health_events (restaurant_id, event_type, level, message_en, message_sw, details)
                VALUES (
                    v_rest.id, 'REVIEW_QUEUED', 'REVIEW',
                    'Queued for MloHub admin review (' || v_ops_rate::TEXT || '% issue rate). You can reply with an explanation.',
                    'Imewekwa kwenye ukaguzi wa MloHub (' || v_ops_rate::TEXT || '%). Unaweza kuandika maelezo yako.',
                    jsonb_build_object('ops_rate_pct', v_ops_rate)
                );
                INSERT INTO public.audit_logs (admin_user_id, admin_name, action, target_type, target_id, details)
                VALUES ('SYSTEM', 'MloHub Health System', 'RESTAURANT_HEALTH_REVIEW_QUEUED', 'RESTAURANT', v_rest.id, jsonb_build_object('ops_rate_pct', v_ops_rate));
            END IF;
        END IF;

        INSERT INTO public.restaurant_health_snapshots (
            restaurant_id, snapshot_date, window_days, paid_orders_count,
            avoidable_cancels_count, sold_out_cancels_count, avoidable_cancel_rate_pct,
            wrong_missing_count, wrong_missing_rate_pct, operations_issue_rate_pct,
            late_ready_count, ready_orders_count, late_ready_rate_pct,
            downtime_minutes, opening_minutes, downtime_rate_pct,
            avg_rating, published_reviews_count, kitchen_verified,
            health_score, level, boost_suppressed, worst_orders, top_cause, action_taken, computed_at
        ) VALUES (
            v_rest.id, v_snap_date, v_window_days, (v_health->>'paid_orders_count')::INTEGER,
            (v_health->>'avoidable_cancels_count')::INTEGER, (v_health->>'sold_out_cancels_count')::INTEGER, (v_health->>'avoidable_cancel_rate_pct')::NUMERIC,
            (v_health->>'wrong_missing_count')::INTEGER, (v_health->>'wrong_missing_rate_pct')::NUMERIC, v_ops_rate,
            (v_health->>'late_ready_count')::INTEGER, (v_health->>'ready_orders_count')::INTEGER, (v_health->>'late_ready_rate_pct')::NUMERIC,
            (v_health->>'downtime_minutes')::INTEGER, (v_health->>'opening_minutes')::INTEGER, (v_health->>'downtime_rate_pct')::NUMERIC,
            (v_health->>'avg_rating')::NUMERIC, (v_health->>'published_reviews_count')::INTEGER, (v_health->>'kitchen_verified')::BOOLEAN,
            (v_health->>'health_score')::INTEGER, v_level, v_boost_suppressed, v_health->'worst_orders', v_health->>'top_cause', v_action, v_now
        )
        ON CONFLICT (restaurant_id, snapshot_date) DO UPDATE SET
            paid_orders_count = EXCLUDED.paid_orders_count,
            avoidable_cancels_count = EXCLUDED.avoidable_cancels_count,
            sold_out_cancels_count = EXCLUDED.sold_out_cancels_count,
            avoidable_cancel_rate_pct = EXCLUDED.avoidable_cancel_rate_pct,
            wrong_missing_count = EXCLUDED.wrong_missing_count,
            wrong_missing_rate_pct = EXCLUDED.wrong_missing_rate_pct,
            operations_issue_rate_pct = EXCLUDED.operations_issue_rate_pct,
            late_ready_count = EXCLUDED.late_ready_count,
            ready_orders_count = EXCLUDED.ready_orders_count,
            late_ready_rate_pct = EXCLUDED.late_ready_rate_pct,
            downtime_minutes = EXCLUDED.downtime_minutes,
            opening_minutes = EXCLUDED.opening_minutes,
            downtime_rate_pct = EXCLUDED.downtime_rate_pct,
            avg_rating = EXCLUDED.avg_rating,
            published_reviews_count = EXCLUDED.published_reviews_count,
            kitchen_verified = EXCLUDED.kitchen_verified,
            health_score = EXCLUDED.health_score,
            level = EXCLUDED.level,
            boost_suppressed = EXCLUDED.boost_suppressed,
            worst_orders = EXCLUDED.worst_orders,
            top_cause = EXCLUDED.top_cause,
            action_taken = EXCLUDED.action_taken,
            computed_at = EXCLUDED.computed_at;

        v_processed := v_processed + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'snapshot_date', v_snap_date,
        'processed', v_processed,
        'warned', v_warned,
        'boost_removed', v_boost_removed,
        'review_queued', v_review_queued
    );
END;
$$;

REVOKE ALL ON FUNCTION public.run_nightly_restaurant_health_job(TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_nightly_restaurant_health_job(TIMESTAMPTZ) TO service_role;

-- ----------------------------------------------------------------------------
-- 5. INTEGRATE HEALTH BOOST SUPPRESSION INTO DISCOVERY BOOST (from 20261211000003)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_restaurant_eligible_for_new_boost(
    p_restaurant_id VARCHAR(80),
    p_now TIMESTAMPTZ DEFAULT NOW()
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_launched_at TIMESTAMPTZ;
    v_boost_suppressed BOOLEAN := FALSE;
    v_review_count INTEGER := 0;
    v_avg_rating NUMERIC := 5.0;
    v_missed_today INTEGER := 0;
    v_day_start TIMESTAMPTZ;
    v_day_end TIMESTAMPTZ;
BEGIN
    SELECT launched_at, COALESCE(health_boost_suppressed, FALSE)
    INTO v_launched_at, v_boost_suppressed
    FROM public.restaurants
    WHERE id = p_restaurant_id
      AND is_active = TRUE
      AND is_published = TRUE
      AND is_verified = TRUE
      AND verification_status = 'VERIFIED'
      AND archived_at IS NULL;

    IF NOT FOUND OR v_boost_suppressed OR NOT public.is_restaurant_new_on_mlohub(v_launched_at, p_now) THEN
        RETURN FALSE;
    END IF;

    SELECT COUNT(*)::INTEGER, COALESCE(AVG(rating)::NUMERIC, 5.0)
    INTO v_review_count, v_avg_rating
    FROM public.reviews
    WHERE restaurant_id = p_restaurant_id
      AND visibility_status = 'PUBLISHED';

    IF v_review_count >= 5 AND v_avg_rating < 3.8 THEN
        RETURN FALSE;
    END IF;

    v_day_start := date_trunc('day', p_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_day_end := v_day_start + INTERVAL '1 day';

    SELECT COUNT(*)::INTEGER
    INTO v_missed_today
    FROM public.orders o
    WHERE o.restaurant_id = p_restaurant_id
      AND o.status = 'CANCELLED'::public.order_status_enum
      AND o.cancellation_source = 'SYSTEM'
      AND o.accepted_at IS NULL
      AND o.accept_by_at IS NOT NULL
      AND o.created_at >= v_day_start
      AND o.created_at < v_day_end;

    IF v_missed_today >= 2 THEN
        RETURN FALSE;
    END IF;

    RETURN TRUE;
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_restaurant_eligible_for_new_boost(VARCHAR, TIMESTAMPTZ) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 6. OWNER REPLY & ADMIN HEALTH BOARD RPCs
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_reply_restaurant_health_secure(
    p_restaurant_id VARCHAR(80),
    p_note TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_note TEXT := trim(COALESCE(p_note, ''));
    v_is_allowed BOOLEAN := FALSE;
    v_level VARCHAR(24);
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;
    IF length(v_note) < 5 THEN
        RAISE EXCEPTION '400 Bad Request: Please enter a reply note of at least 5 characters.';
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.restaurant_members rm
        WHERE rm.restaurant_id = p_restaurant_id
          AND rm.user_id = v_actor
          AND rm.is_active = TRUE
          AND rm.role IN ('OWNER'::public.restaurant_member_role_enum, 'MANAGER'::public.restaurant_member_role_enum)
    ) INTO v_is_allowed;

    IF NOT v_is_allowed THEN
        RAISE EXCEPTION '403 Forbidden: Only the restaurant OWNER or MANAGER may reply to a health review.';
    END IF;

    SELECT health_level INTO v_level FROM public.restaurants WHERE id = p_restaurant_id FOR UPDATE;

    UPDATE public.restaurants
    SET health_owner_reply_note = v_note,
        health_owner_replied_at = v_now
    WHERE id = p_restaurant_id;

    INSERT INTO public.restaurant_health_events (restaurant_id, event_type, level, message_en, message_sw, details, actor_user_id)
    VALUES (
        p_restaurant_id, 'OWNER_REPLY', COALESCE(v_level, 'REVIEW'),
        'Owner reply: ' || v_note,
        'Jibu la mmiliki: ' || v_note,
        jsonb_build_object('note', v_note),
        v_actor
    );

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (v_actor, 'RESTAURANT_HEALTH_OWNER_REPLY', 'RESTAURANT', p_restaurant_id, jsonb_build_object('note', v_note));

    RETURN jsonb_build_object('success', TRUE, 'restaurant_id', p_restaurant_id, 'owner_reply_note', v_note, 'replied_at', v_now);
END;
$$;

REVOKE ALL ON FUNCTION public.owner_reply_restaurant_health_secure(VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_reply_restaurant_health_secure(VARCHAR, TEXT) TO authenticated, service_role;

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
       AND NOT public.is_admin(auth.uid()) THEN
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

REVOKE ALL ON FUNCTION public.get_admin_restaurant_health_board() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_restaurant_health_board() TO authenticated, service_role;

-- Schedule nightly health job at 03:30 EAT ('30 0 * * *' UTC) safely
DO $$
DECLARE
    v_job_id BIGINT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        SELECT jobid INTO v_job_id FROM cron.job WHERE jobname = 'mlohub_nightly_restaurant_health';
        IF v_job_id IS NOT NULL THEN
            PERFORM cron.unschedule(v_job_id);
        END IF;
        PERFORM cron.schedule(
            'mlohub_nightly_restaurant_health',
            '30 0 * * *',
            $cron$SELECT public.run_nightly_restaurant_health_job();$cron$
        );
    END IF;
END;
$$;

COMMIT;
