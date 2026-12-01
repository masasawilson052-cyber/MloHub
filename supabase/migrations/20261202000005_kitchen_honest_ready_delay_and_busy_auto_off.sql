-- Migration: 20261202000005_kitchen_honest_ready_delay_and_busy_auto_off.sql
-- Description:
--   1. Recreate transition_restaurant_order (from 20261202000003) changing ONLY:
--      refuse READY when accepted_at IS NULL or within the first 3 minutes after accepting.
--   2. Add delay_restaurant_order_secure(p_order_id, p_minutes):
--      authorized via has_restaurant_permission(..., 'MANAGE_ORDERS') OR is_admin,
--      once per order (+5/+10/+15 min) before READY, shifts from GREATEST(estimated_ready_at, now),
--      shifts promised_at by the same real amount, logs audit event, notifies customer.
--   3. DROP old 5-arg set_branch_operational_mode_secure overload and recreate with
--      p_busy_duration_minutes INTEGER DEFAULT 60 + re-apply GRANT/REVOKE.
--   4. Add expire_branch_busy_modes() + pg_cron schedule to auto-turn-off expired BUSY mode.

-- ----------------------------------------------------------------------------
-- 1. RECREATE: public.transition_restaurant_order (from 20261202000003)
--    ONLY change: refuse READY when accepted_at IS NULL or < 3 min after accepting.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.transition_restaurant_order(
    p_order_id               VARCHAR(80),
    p_next_status            VARCHAR(30),
    p_actor_user_id          UUID    DEFAULT NULL,
    p_estimated_prep_minutes INTEGER DEFAULT NULL,
    p_cancellation_reason    TEXT    DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_order RECORD;
    v_is_admin BOOLEAN := FALSE;
    v_actor_role VARCHAR(30) := NULL;
    v_refund_id UUID := NULL;
    v_is_delivery BOOLEAN := FALSE;
    v_prep_minutes INTEGER := 20;
    v_delivery_minutes INTEGER := 20;
    v_new_estimated_ready_at TIMESTAMPTZ := NULL;
    v_new_promised_at TIMESTAMPTZ := NULL;
    v_cancellation_source VARCHAR(20) := NULL;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;
    IF p_actor_user_id IS NOT NULL AND p_actor_user_id IS DISTINCT FROM v_actor THEN
        RAISE EXCEPTION '403 Forbidden: Actor identity must match the authenticated user.';
    END IF;

    SELECT o.*, r.owner_user_id
    INTO v_order
    FROM public.orders o
    JOIN public.restaurants r ON r.id = o.restaurant_id
    WHERE o.id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order % does not exist.', p_order_id;
    END IF;

    v_is_delivery := (COALESCE(v_order.dining_option, 'Delivery') = 'Delivery');

    SELECT EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = v_actor
          AND (role IN ('ADMIN', 'SUPER_ADMIN') OR roles && ARRAY['ADMIN'::public.user_role_enum, 'SUPER_ADMIN'::public.user_role_enum])
    ) INTO v_is_admin;

    SELECT rm.role::TEXT INTO v_actor_role
    FROM public.restaurant_members rm
    WHERE rm.restaurant_id = v_order.restaurant_id
      AND rm.user_id = v_actor
      AND rm.is_active = TRUE;

    IF v_actor = v_order.owner_user_id THEN
        v_actor_role := 'OWNER';
    END IF;

    IF v_is_admin THEN
        NULL;
    ELSIF v_actor_role = 'OWNER' THEN
        NULL;
    ELSIF v_actor_role = 'MANAGER' THEN
        NULL;
    ELSIF v_actor_role = 'CHEF' THEN
        IF NOT (
            (v_order.status = 'ACCEPTED' AND p_next_status = 'PREPARING') OR
            (v_order.status = 'PREPARING' AND p_next_status = 'READY')
        ) THEN
            RAISE EXCEPTION '403 Forbidden: Chef role may only transition orders from ACCEPTED to PREPARING and PREPARING to READY. Cannot transition % to %.',
                v_order.status, p_next_status;
        END IF;
    ELSE
        RAISE EXCEPTION '403 Forbidden: You do not have authority to transition orders for restaurant %.', v_order.restaurant_id;
    END IF;

    IF v_order.status = 'COMPLETED' THEN
        RAISE EXCEPTION '400 Bad Request: Order % is already COMPLETED.', p_order_id;
    END IF;
    IF v_order.status = 'CANCELLED' THEN
        RAISE EXCEPTION '400 Bad Request: Order % is already CANCELLED.', p_order_id;
    END IF;

    IF v_order.status = 'PENDING' AND p_next_status NOT IN ('ACCEPTED', 'CANCELLED', 'REJECTED') THEN
        RAISE EXCEPTION '400 Bad Request: Invalid transition PENDING to %.', p_next_status;
    END IF;

    IF v_order.status = 'ACCEPTED' AND p_next_status NOT IN ('PREPARING', 'CANCELLED') THEN
        RAISE EXCEPTION '400 Bad Request: Invalid transition ACCEPTED to %.', p_next_status;
    END IF;

    IF v_order.status = 'PREPARING' AND p_next_status NOT IN ('READY', 'CANCELLED') THEN
        RAISE EXCEPTION '400 Bad Request: Invalid transition PREPARING to %.', p_next_status;
    END IF;

    IF v_order.status = 'READY' THEN
        IF v_is_delivery THEN
            IF p_next_status NOT IN ('OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED') THEN
                RAISE EXCEPTION '400 Bad Request: Invalid transition READY to % for Delivery order.', p_next_status;
            END IF;
        ELSE
            IF p_next_status NOT IN ('COMPLETED', 'CANCELLED') THEN
                RAISE EXCEPTION '400 Bad Request: Invalid transition READY to % for % order.', p_next_status, v_order.dining_option;
            END IF;
        END IF;
    END IF;

    IF v_order.status = 'OUT_FOR_DELIVERY' AND p_next_status NOT IN ('COMPLETED', 'CANCELLED') THEN
        RAISE EXCEPTION '400 Bad Request: Invalid transition OUT_FOR_DELIVERY to %.', p_next_status;
    END IF;

    IF v_order.status = 'PENDING' AND p_next_status = 'ACCEPTED' THEN
        PERFORM 1
        FROM public.payments
        WHERE order_id = p_order_id
          AND status = 'SUCCESS'
        LIMIT 1;

        IF NOT FOUND THEN
            RAISE EXCEPTION '402 Payment Required: Order % cannot be accepted -- no successful payment found.', p_order_id;
        END IF;
    END IF;

    -- Honest "Ready" guard: order must have been accepted at least 3 minutes ago
    IF p_next_status = 'READY' THEN
        IF v_order.accepted_at IS NULL THEN
            RAISE EXCEPTION 'READY_TOO_EARLY: Order % must be accepted before it can be marked ready.', p_order_id;
        END IF;
        IF (clock_timestamp() - v_order.accepted_at) < INTERVAL '3 minutes' THEN
            RAISE EXCEPTION 'READY_TOO_EARLY: Order % cannot be marked ready in the first 3 minutes after accepting (% seconds remaining).',
                p_order_id,
                CEIL(EXTRACT(EPOCH FROM (INTERVAL '3 minutes' - (clock_timestamp() - v_order.accepted_at))))::INTEGER;
        END IF;
    END IF;

    IF p_next_status IN ('CANCELLED', 'REJECTED') THEN
        v_cancellation_source := CASE
            WHEN v_actor IS NULL THEN 'SYSTEM'
            WHEN v_is_admin THEN 'ADMIN'
            ELSE 'RESTAURANT'
        END;

        UPDATE public.orders
        SET cancellation_source = v_cancellation_source
        WHERE id = p_order_id;

        SELECT (public.request_refund_restaurant_cancel_secure(
            p_order_id, v_actor, p_cancellation_reason
        )->>'refund_request_id')::UUID INTO v_refund_id;

        IF EXISTS (
            SELECT 1 FROM public.payments
            WHERE order_id = p_order_id
              AND status = 'SUCCESS'
        ) AND v_refund_id IS NULL THEN
            RAISE EXCEPTION '500 Internal Error: Could not record cancellation refund for paid order %.', p_order_id;
        END IF;
    END IF;

    IF p_next_status = 'ACCEPTED' AND v_order.estimated_ready_at IS NULL THEN
        v_prep_minutes := COALESCE(p_estimated_prep_minutes, v_order.estimated_prep_minutes, 20);
        v_new_estimated_ready_at := clock_timestamp() + (v_prep_minutes || ' minutes')::INTERVAL;

        IF v_is_delivery THEN
            IF v_order.delivery_duration_seconds IS NOT NULL AND v_order.delivery_duration_seconds > 0 THEN
                v_delivery_minutes := CEIL(v_order.delivery_duration_seconds / 60.0)::INTEGER;
            ELSE
                v_delivery_minutes := 20;
            END IF;
            v_new_promised_at := v_new_estimated_ready_at + (v_delivery_minutes || ' minutes')::INTERVAL;
        ELSE
            v_new_promised_at := v_new_estimated_ready_at;
        END IF;
    END IF;

    UPDATE public.orders
    SET status = (CASE WHEN p_next_status = 'REJECTED' THEN 'CANCELLED' ELSE p_next_status END)::public.order_status_enum,
        estimated_prep_minutes = COALESCE(p_estimated_prep_minutes, estimated_prep_minutes),
        accepted_at   = CASE WHEN p_next_status = 'ACCEPTED' THEN COALESCE(accepted_at, clock_timestamp()) ELSE accepted_at END,
        preparing_at  = CASE WHEN p_next_status = 'PREPARING' THEN COALESCE(preparing_at, clock_timestamp()) ELSE preparing_at END,
        ready_at      = CASE WHEN p_next_status = 'READY' THEN COALESCE(ready_at, clock_timestamp()) ELSE ready_at END,
        out_for_delivery_at = CASE WHEN p_next_status = 'OUT_FOR_DELIVERY' THEN COALESCE(out_for_delivery_at, clock_timestamp()) ELSE out_for_delivery_at END,
        completed_at  = CASE WHEN p_next_status = 'COMPLETED' THEN COALESCE(completed_at, clock_timestamp()) ELSE completed_at END,
        cancelled_at  = CASE WHEN p_next_status IN ('CANCELLED', 'REJECTED') THEN COALESCE(cancelled_at, clock_timestamp()) ELSE cancelled_at END,
        cancellation_source = CASE
            WHEN p_next_status IN ('CANCELLED', 'REJECTED')
            THEN v_cancellation_source
            ELSE cancellation_source
        END,
        estimated_ready_at = COALESCE(v_new_estimated_ready_at, estimated_ready_at),
        promised_at        = COALESCE(v_new_promised_at, promised_at),
        cancellation_reason = CASE
            WHEN p_next_status IN ('CANCELLED', 'REJECTED') AND p_cancellation_reason IS NOT NULL
            THEN p_cancellation_reason
            ELSE cancellation_reason
        END,
        updated_at = clock_timestamp()
    WHERE id = p_order_id;

    -- Accepting an order resets the branch's consecutive missed-order streak
    IF p_next_status = 'ACCEPTED' AND v_order.branch_id IS NOT NULL THEN
        UPDATE public.restaurant_branches
        SET consecutive_missed_orders = 0
        WHERE id = v_order.branch_id
          AND consecutive_missed_orders > 0;
    END IF;

    INSERT INTO public.order_operational_events (
        order_id, restaurant_id, branch_id, event_type,
        actor_user_id, actor_role, reason_code, event_details, created_at
    ) VALUES (
        p_order_id, v_order.restaurant_id, v_order.branch_id,
        'ORDER_STATUS_' || p_next_status, v_actor,
        COALESCE(v_actor_role, CASE WHEN v_is_admin THEN 'ADMIN' ELSE 'UNKNOWN' END),
        LEFT(p_cancellation_reason, 50),
        jsonb_build_object(
            'from_status', v_order.status,
            'to_status', p_next_status,
            'cancellation_reason', p_cancellation_reason,
            'refund_request_id', v_refund_id,
            'dining_option', v_order.dining_option,
            'estimated_ready_at', COALESCE(v_new_estimated_ready_at, v_order.estimated_ready_at),
            'promised_at', COALESCE(v_new_promised_at, v_order.promised_at)
        ),
        clock_timestamp()
    );

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_actor, 'ORDER_STATUS_TRANSITION', 'ORDER', p_order_id,
        jsonb_build_object(
            'from_status',       v_order.status,
            'to_status',         p_next_status,
            'actor_role',        COALESCE(v_actor_role, CASE WHEN v_is_admin THEN 'ADMIN' ELSE 'UNKNOWN' END),
            'restaurant_id',     v_order.restaurant_id,
            'payment_verified',  (v_order.status = 'PENDING' AND p_next_status = 'ACCEPTED'),
            'refund_request_id', v_refund_id,
            'dining_option',     v_order.dining_option,
            'estimated_ready_at', COALESCE(v_new_estimated_ready_at, v_order.estimated_ready_at),
            'promised_at',       COALESCE(v_new_promised_at, v_order.promised_at)
        )
    );

    RETURN jsonb_build_object(
        'success',            true,
        'order_id',           p_order_id,
        'from_status',        v_order.status,
        'to_status',          p_next_status,
        'actor_role',         COALESCE(v_actor_role, CASE WHEN v_is_admin THEN 'ADMIN' ELSE 'UNKNOWN' END),
        'transitioned_at',    clock_timestamp(),
        'refund_request_id',  v_refund_id,
        'estimated_ready_at', COALESCE(v_new_estimated_ready_at, v_order.estimated_ready_at),
        'promised_at',        COALESCE(v_new_promised_at, v_order.promised_at)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.transition_restaurant_order(VARCHAR, VARCHAR, UUID, INTEGER, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transition_restaurant_order(VARCHAR, VARCHAR, UUID, INTEGER, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. DELAY ONE ORDER ONCE (+5 / +10 / +15 MIN BEFORE READY)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.delay_restaurant_order_secure(
    p_order_id VARCHAR(80),
    p_minutes  INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_order RECORD;
    v_is_admin BOOLEAN := FALSE;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_prev_ready TIMESTAMPTZ;
    v_base_ready TIMESTAMPTZ;
    v_new_ready TIMESTAMPTZ;
    v_real_shift INTERVAL;
    v_new_promised TIMESTAMPTZ;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF p_minutes IS NULL OR p_minutes NOT IN (5, 10, 15) THEN
        RAISE EXCEPTION '400 Bad Request: INVALID_DELAY_MINUTES: Delay must be 5, 10, or 15 minutes.';
    END IF;

    SELECT o.*, r.owner_user_id
    INTO v_order
    FROM public.orders o
    JOIN public.restaurants r ON r.id = o.restaurant_id
    WHERE o.id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order % does not exist.', p_order_id;
    END IF;

    v_is_admin := public.is_admin(v_actor);
    IF NOT (
        v_is_admin
        OR v_actor = v_order.owner_user_id
        OR public.has_restaurant_permission(v_actor, v_order.restaurant_id, 'MANAGE_ORDERS')
    ) THEN
        RAISE EXCEPTION '403 Forbidden: Caller lacks MANAGE_ORDERS permission for restaurant %.', v_order.restaurant_id;
    END IF;

    IF v_order.status NOT IN ('ACCEPTED', 'PREPARING') THEN
        RAISE EXCEPTION '400 Bad Request: Order % cannot be delayed in status %.', p_order_id, v_order.status;
    END IF;

    IF v_order.delayed_at IS NOT NULL THEN
        RAISE EXCEPTION 'ORDER_ALREADY_DELAYED: Order % has already been delayed once.', p_order_id;
    END IF;

    -- Delay from now if already late; shift promised_at by the same real amount
    v_prev_ready := COALESCE(v_order.estimated_ready_at, v_now);
    v_base_ready := GREATEST(v_prev_ready, v_now);
    v_new_ready := v_base_ready + make_interval(mins => p_minutes);
    v_real_shift := v_new_ready - v_prev_ready;
    v_new_promised := CASE
        WHEN v_order.promised_at IS NOT NULL THEN GREATEST(v_order.promised_at + v_real_shift, v_new_ready)
        ELSE v_new_ready
    END;

    UPDATE public.orders
    SET estimated_ready_at = v_new_ready,
        promised_at = v_new_promised,
        delayed_at = v_now,
        delay_minutes = p_minutes,
        updated_at = v_now
    WHERE id = p_order_id;

    INSERT INTO public.order_operational_events (
        order_id, restaurant_id, branch_id, event_type,
        actor_user_id, actor_role, reason_code, event_details, created_at
    ) VALUES (
        p_order_id, v_order.restaurant_id, v_order.branch_id,
        'ORDER_DELAYED', v_actor,
        CASE WHEN v_is_admin THEN 'ADMIN' ELSE 'RESTAURANT' END,
        'KITCHEN_DELAY_' || p_minutes || 'M',
        jsonb_build_object(
            'delay_minutes', p_minutes,
            'previous_estimated_ready_at', v_order.estimated_ready_at,
            'new_estimated_ready_at', v_new_ready,
            'previous_promised_at', v_order.promised_at,
            'new_promised_at', v_new_promised
        ),
        v_now
    );

    INSERT INTO public.restaurant_operational_audit_logs (
        restaurant_id, branch_id, action, actor_user_id, actor_role, reason,
        before_state, after_state
    ) VALUES (
        v_order.restaurant_id,
        v_order.branch_id,
        'DELAY_ORDER',
        v_actor,
        CASE WHEN v_is_admin THEN 'ADMIN' ELSE 'RESTAURANT' END,
        'Delayed by ' || p_minutes || ' minutes',
        jsonb_build_object('order_id', p_order_id, 'estimated_ready_at', v_order.estimated_ready_at, 'promised_at', v_order.promised_at),
        jsonb_build_object('order_id', p_order_id, 'estimated_ready_at', v_new_ready, 'promised_at', v_new_promised, 'delay_minutes', p_minutes)
    );

    PERFORM public.emit_notification_event(
        p_event_type := 'ORDER_DELAYED'::public.notification_event_type_enum,
        p_aggregate_type := 'ORDER',
        p_aggregate_id := p_order_id,
        p_payload := jsonb_build_object(
            'order_id', p_order_id,
            'order_number', v_order.order_number,
            'user_id', v_order.user_id,
            'restaurant_id', v_order.restaurant_id,
            'delay_minutes', p_minutes,
            'estimated_ready_at', v_new_ready,
            'promised_at', v_new_promised
        ),
        p_priority := 'HIGH'::public.notification_priority_enum,
        p_communication_class := 'TRANSACTIONAL'::public.communication_class_enum
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'order_id', p_order_id,
        'delay_minutes', p_minutes,
        'delayed_at', v_now,
        'estimated_ready_at', v_new_ready,
        'promised_at', v_new_promised
    );
END;
$$;

REVOKE ALL ON FUNCTION public.delay_restaurant_order_secure(VARCHAR, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delay_restaurant_order_secure(VARCHAR, INTEGER) TO authenticated, service_role;

-- Seed bilingual templates for ORDER_DELAYED
INSERT INTO public.notification_templates (event_type, channel, locale, title_template, body_template, allowlisted_keys, is_active)
VALUES
('ORDER_DELAYED', 'IN_APP', 'en',
 'Order #{{order_number}} updated',
 'Your order needs {{delay_minutes}} more minutes',
 ARRAY['order_number', 'delay_minutes'], TRUE),
('ORDER_DELAYED', 'IN_APP', 'sw',
 'Muda wa oda #{{order_number}} umesasishwa',
 'Agizo lako linahitaji dakika {{delay_minutes}} zaidi',
 ARRAY['order_number', 'delay_minutes'], TRUE),
('ORDER_DELAYED', 'PUSH', 'en',
 'Order #{{order_number}} needs {{delay_minutes}} more minutes',
 'Your order needs {{delay_minutes}} more minutes',
 ARRAY['order_number', 'delay_minutes'], TRUE),
('ORDER_DELAYED', 'PUSH', 'sw',
 'Oda #{{order_number}} inahitaji dakika {{delay_minutes}} zaidi',
 'Agizo lako linahitaji dakika {{delay_minutes}} zaidi',
 ARRAY['order_number', 'delay_minutes'], TRUE)
ON CONFLICT (event_type, channel, locale) DO UPDATE
SET title_template = EXCLUDED.title_template,
    body_template = EXCLUDED.body_template,
    allowlisted_keys = EXCLUDED.allowlisted_keys,
    is_active = TRUE;

-- ----------------------------------------------------------------------------
-- 3. DROP OLD 5-ARG OVERLOAD & RECREATE set_branch_operational_mode_secure
--    WITH p_busy_duration_minutes INTEGER DEFAULT 60 (no overload ambiguity!)
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.set_branch_operational_mode_secure(
    UUID,
    public.branch_operational_mode_enum,
    INTEGER,
    TEXT,
    INTEGER
);

CREATE OR REPLACE FUNCTION public.set_branch_operational_mode_secure(
    p_branch_id UUID,
    p_mode public.branch_operational_mode_enum,
    p_pause_duration_minutes INTEGER DEFAULT NULL,
    p_pause_reason TEXT DEFAULT NULL,
    p_busy_delay_minutes INTEGER DEFAULT NULL,
    p_busy_duration_minutes INTEGER DEFAULT 60
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_branch RECORD;
    v_old_mode public.branch_operational_mode_enum;
    v_pause_until TIMESTAMPTZ := NULL;
    v_busy_until TIMESTAMPTZ := NULL;
    v_effective_busy_delay INTEGER := 0;
    v_now TIMESTAMPTZ := timezone('utc'::text, now());
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required.';
    END IF;

    SELECT * INTO v_branch FROM public.restaurant_branches WHERE id = p_branch_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Branch % does not exist.', p_branch_id;
    END IF;

    -- RBAC permission check: OWNER, MANAGER or MANAGE_OPERATIONS
    IF NOT (
        public.is_admin(v_caller_id) OR
        EXISTS (
            SELECT 1 FROM public.restaurant_members
            WHERE restaurant_id = v_branch.restaurant_id
              AND user_id = v_caller_id
              AND is_active = true
              AND (role IN ('OWNER', 'MANAGER') OR 'MANAGE_OPERATIONS' = ANY(permissions))
        )
    ) THEN
        RAISE EXCEPTION '403 Forbidden: Caller % lacks MANAGE_OPERATIONS authority for this branch.', v_caller_id;
    END IF;

    v_old_mode := v_branch.operational_mode;

    IF p_mode = 'PAUSED' AND p_pause_duration_minutes IS NOT NULL AND p_pause_duration_minutes > 0 THEN
        v_pause_until := v_now + (p_pause_duration_minutes || ' minutes')::INTERVAL;
    END IF;

    IF p_mode = 'BUSY' THEN
        v_effective_busy_delay := GREATEST(0, COALESCE(p_busy_delay_minutes, NULLIF(v_branch.busy_delay_minutes, 0), 10));
        v_busy_until := v_now + make_interval(mins => GREATEST(5, COALESCE(p_busy_duration_minutes, 60)));
    ELSE
        v_effective_busy_delay := 0;
        v_busy_until := NULL;
    END IF;

    UPDATE public.restaurant_branches
    SET operational_mode = p_mode,
        paused_until = v_pause_until,
        pause_reason = CASE WHEN p_mode = 'PAUSED' THEN COALESCE(p_pause_reason, 'Temporary kitchen pause') ELSE NULL END,
        busy_delay_minutes = v_effective_busy_delay,
        busy_until = v_busy_until,
        consecutive_missed_orders = CASE WHEN p_mode IN ('OPEN', 'BUSY') THEN 0 ELSE consecutive_missed_orders END,
        updated_at = v_now
    WHERE id = p_branch_id;

    INSERT INTO public.restaurant_operational_audit_logs (
        restaurant_id, branch_id, action, actor_user_id, reason,
        before_state, after_state
    ) VALUES (
        v_branch.restaurant_id,
        p_branch_id,
        'SET_OPERATIONAL_MODE',
        v_caller_id,
        p_pause_reason,
        jsonb_build_object(
            'operational_mode', v_old_mode,
            'busy_delay_minutes', v_branch.busy_delay_minutes,
            'busy_until', v_branch.busy_until,
            'consecutive_missed_orders', v_branch.consecutive_missed_orders
        ),
        jsonb_build_object(
            'operational_mode', p_mode,
            'paused_until', v_pause_until,
            'busy_delay_minutes', v_effective_busy_delay,
            'busy_until', v_busy_until
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'branch_id', p_branch_id,
        'operational_mode', p_mode,
        'paused_until', v_pause_until,
        'busy_delay_minutes', v_effective_busy_delay,
        'busy_until', v_busy_until
    );
END;
$$;

REVOKE ALL ON FUNCTION public.set_branch_operational_mode_secure(UUID, public.branch_operational_mode_enum, INTEGER, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_branch_operational_mode_secure(UUID, public.branch_operational_mode_enum, INTEGER, TEXT, INTEGER, INTEGER) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. AUTO-OFF FOR EXPIRED BUSY MODE + PG_CRON SCHEDULE
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.expire_branch_busy_modes()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_branch RECORD;
    v_expired_count INTEGER := 0;
    v_expired_ids TEXT[] := ARRAY[]::TEXT[];
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' AND CURRENT_USER NOT IN ('postgres', 'supabase_admin') THEN
        RAISE EXCEPTION '403 Forbidden: service_role required.';
    END IF;

    FOR v_branch IN
        SELECT *
        FROM public.restaurant_branches
        WHERE operational_mode = 'BUSY'
          AND busy_until IS NOT NULL
          AND busy_until <= v_now
        FOR UPDATE SKIP LOCKED
    LOOP
        UPDATE public.restaurant_branches
        SET operational_mode = 'OPEN',
            busy_delay_minutes = 0,
            busy_until = NULL,
            updated_at = v_now
        WHERE id = v_branch.id;

        INSERT INTO public.restaurant_operational_audit_logs (
            restaurant_id, branch_id, action, actor_user_id, actor_role, reason,
            before_state, after_state
        ) VALUES (
            v_branch.restaurant_id,
            v_branch.id,
            'AUTO_EXPIRE_BUSY_MODE',
            NULL,
            'SYSTEM',
            'Busy duration elapsed',
            jsonb_build_object('operational_mode', 'BUSY', 'busy_delay_minutes', v_branch.busy_delay_minutes, 'busy_until', v_branch.busy_until),
            jsonb_build_object('operational_mode', 'OPEN', 'busy_delay_minutes', 0, 'busy_until', NULL)
        );

        v_expired_count := v_expired_count + 1;
        v_expired_ids := array_append(v_expired_ids, v_branch.id::TEXT);
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'expired_count', v_expired_count,
        'expired_branch_ids', v_expired_ids
    );
END;
$$;

REVOKE ALL ON FUNCTION public.expire_branch_busy_modes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_branch_busy_modes() TO service_role;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        PERFORM cron.unschedule('expire-branch-busy-modes')
        WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'expire-branch-busy-modes');

        PERFORM cron.schedule(
            'expire-branch-busy-modes',
            '* * * * *',
            $job$
                SELECT public.expire_branch_busy_modes();
            $job$
        );
    END IF;
END $$;
