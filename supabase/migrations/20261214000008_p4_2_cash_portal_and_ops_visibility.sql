-- Migration: 20261214000008_p4_2_cash_portal_and_ops_visibility.sql
-- Purpose: Prompt P4-2 (Part 2 — Cash Order Visibility, Alerts, Auto-Cancel, Transitions)
--   Recreates from their latest definitions:
--   1. maybe_auto_accept_order (20261213000005): explicitly refuses CASH / PENDING_CASH.
--   2. transition_restaurant_order (20261213000005): allows accepting PENDING_CASH without
--      online payment row, blocks direct COMPLETED on PENDING_CASH, handles CUSTOMER_REFUSED
--      and CUSTOMER_NOT_REACHABLE with customer_cash_incidents + Help link notification.
--   3. auto_cancel_unaccepted_orders (20261202000003): cancels overdue PENDING_CASH orders
--      without creating an online refund while still counting missed orders.
--   4. _portal_order_card_json (20261213000011): exposes payment_method, cash_collected_tzs,
--      cash_confirmed_at, and cash_under_review.
--   5. get_admin_live_ops (20261211000004): includes PENDING_CASH in waiting & ACCEPT_OVERDUE.
--   6. _restaurant_daily_operations (20261202000007): includes PENDING_CASH as real orders.

CREATE OR REPLACE FUNCTION public.maybe_auto_accept_order(p_order_id VARCHAR(80))
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_order RECORD;
    v_branch RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_has_heartbeat BOOLEAN := FALSE;
    v_total_qty INTEGER := 0;
    v_has_sold_out BOOLEAN := FALSE;
    v_prep_minutes INTEGER := 20;
    v_delivery_minutes INTEGER := 20;
    v_is_delivery BOOLEAN := FALSE;
    v_ready_at TIMESTAMPTZ;
    v_promised_at TIMESTAMPTZ;
    v_customer_lang TEXT := 'sw';
BEGIN
    SELECT o.*, r.name AS restaurant_name_live
    INTO v_order
    FROM public.orders o
    JOIN public.restaurants r ON r.id = o.restaurant_id
    WHERE o.id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('auto_accepted', FALSE, 'reason', 'ORDER_NOT_FOUND');
    END IF;

    IF v_order.payment_method = 'CASH'::public.payment_method_enum OR v_order.payment_status = 'PENDING_CASH'::public.payment_status_enum THEN
        RETURN jsonb_build_object('auto_accepted', FALSE, 'reason', 'CASH_MANUAL_ACCEPT_ONLY');
    END IF;

    IF v_order.status <> 'PENDING' OR v_order.payment_status <> 'SUCCESS' THEN
        RETURN jsonb_build_object('auto_accepted', FALSE, 'reason', 'NOT_PAID_PENDING');
    END IF;

    IF v_order.branch_id IS NULL THEN
        RETURN jsonb_build_object('auto_accepted', FALSE, 'reason', 'NO_BRANCH');
    END IF;

    SELECT * INTO v_branch
    FROM public.restaurant_branches
    WHERE id = v_order.branch_id;

    IF NOT FOUND OR COALESCE(v_branch.auto_accept_enabled, FALSE) = FALSE THEN
        RETURN jsonb_build_object('auto_accepted', FALSE, 'reason', 'AUTO_ACCEPT_OFF');
    END IF;

    -- Condition 1: Branch open and not paused
    IF COALESCE(v_branch.is_active, FALSE) = FALSE
       OR COALESCE(v_branch.operational_mode::TEXT, 'OPEN') NOT IN ('OPEN', 'BUSY')
       OR (v_branch.paused_until IS NOT NULL AND v_branch.paused_until > v_now)
       OR NOT public.is_branch_within_opening_hours(v_branch.id, COALESCE(v_order.dining_option, 'Delivery'), v_now)
    THEN
        RETURN jsonb_build_object('auto_accepted', FALSE, 'reason', 'BRANCH_NOT_OPEN');
    END IF;

    -- Condition 2: Active device heartbeat in the last 2 minutes
    SELECT (
        (v_branch.portal_heartbeat_at IS NOT NULL AND v_branch.portal_heartbeat_at >= (v_now - INTERVAL '2 minutes'))
        OR EXISTS (
            SELECT 1 FROM public.branch_device_sessions s
            WHERE s.branch_id = v_branch.id
              AND s.last_seen_at >= (v_now - INTERVAL '2 minutes')
        )
    ) INTO v_has_heartbeat;

    IF NOT v_has_heartbeat THEN
        RETURN jsonb_build_object('auto_accepted', FALSE, 'reason', 'NO_RECENT_HEARTBEAT');
    END IF;

    -- Condition 3: Order not larger than branch's TZS or item-count limit
    SELECT COALESCE(SUM(oi.quantity), 0)::INTEGER INTO v_total_qty
    FROM public.order_items oi
    WHERE oi.order_id = p_order_id;

    IF COALESCE(v_order.total_tzs, 0) > COALESCE(v_branch.auto_accept_max_tzs, 150000)
       OR v_total_qty > COALESCE(v_branch.auto_accept_max_items, 15)
    THEN
        RETURN jsonb_build_object('auto_accepted', FALSE, 'reason', 'EXCEEDS_LARGE_ORDER_LIMIT');
    END IF;

    -- Condition 4: No item sold out
    SELECT EXISTS (
        SELECT 1
        FROM public.order_items oi
        JOIN public.menu_items mi ON mi.id = oi.menu_item_id
        LEFT JOIN public.branch_menu_items bmi
               ON bmi.branch_id = v_branch.id AND bmi.menu_item_id = oi.menu_item_id
        WHERE oi.order_id = p_order_id
          AND (
              COALESCE(mi.is_available, TRUE) = FALSE
              OR (bmi.id IS NOT NULL AND (
                  COALESCE(bmi.is_available, TRUE) = FALSE
                  OR (bmi.unavailable_until IS NOT NULL AND bmi.unavailable_until > v_now)
              ))
          )
    ) INTO v_has_sold_out;

    IF v_has_sold_out THEN
        RETURN jsonb_build_object('auto_accepted', FALSE, 'reason', 'ITEM_SOLD_OUT');
    END IF;

    -- ALL CONDITIONS HOLD: Auto-accept directly into PREPARING
    v_prep_minutes := LEAST(
        COALESCE(v_branch.max_prep_minutes, 90),
        GREATEST(
            COALESCE(v_branch.min_prep_minutes, 10),
            COALESCE(v_branch.usual_prep_minutes, v_branch.base_prep_minutes, 20) + COALESCE(v_branch.busy_delay_minutes, 0)
        )
    );
    v_is_delivery := (COALESCE(v_order.dining_option, 'Delivery') = 'Delivery');
    v_ready_at := v_now + make_interval(mins => v_prep_minutes);

    IF v_is_delivery THEN
        IF v_order.delivery_duration_seconds IS NOT NULL AND v_order.delivery_duration_seconds > 0 THEN
            v_delivery_minutes := CEIL(v_order.delivery_duration_seconds / 60.0)::INTEGER;
        ELSE
            v_delivery_minutes := 20;
        END IF;
        v_promised_at := v_ready_at + make_interval(mins => v_delivery_minutes);
    ELSE
        v_promised_at := v_ready_at;
    END IF;

    UPDATE public.orders
    SET status = 'PREPARING'::public.order_status_enum,
        auto_accepted = TRUE,
        estimated_prep_minutes = v_prep_minutes,
        accepted_at = COALESCE(accepted_at, v_now),
        preparing_at = COALESCE(preparing_at, v_now),
        estimated_ready_at = COALESCE(estimated_ready_at, v_ready_at),
        promised_at = COALESCE(promised_at, v_promised_at),
        updated_at = v_now
    WHERE id = p_order_id;

    UPDATE public.restaurant_branches
    SET consecutive_missed_orders = 0
    WHERE id = v_branch.id
      AND consecutive_missed_orders > 0;

    INSERT INTO public.order_operational_events (
        order_id, restaurant_id, branch_id, event_type,
        actor_user_id, actor_role, reason_code, event_details, created_at
    ) VALUES (
        p_order_id, v_order.restaurant_id, v_branch.id,
        'ORDER_STATUS_PREPARING', NULL, 'SYSTEM_AUTO_ACCEPT', 'AUTO_ACCEPTED',
        jsonb_build_object(
            'from_status', 'PENDING',
            'to_status', 'PREPARING',
            'auto_accepted', TRUE,
            'estimated_prep_minutes', v_prep_minutes,
            'estimated_ready_at', v_ready_at,
            'promised_at', v_promised_at
        ),
        v_now
    );

    -- Notify customer with the same accepted message
    IF v_order.user_id IS NOT NULL THEN
        SELECT COALESCE(NULLIF(lower(language), ''), 'sw')
        INTO v_customer_lang
        FROM public.profiles
        WHERE id = v_order.user_id;

        INSERT INTO public.notification_event_outbox (
            event_type, aggregate_type, aggregate_id, payload, idempotency_key
        ) VALUES (
            'ORDER_ACCEPTED'::public.notification_event_type_enum,
            'ORDER',
            p_order_id,
            jsonb_build_object(
                'recipient_user_id', v_order.user_id,
                'title', CASE WHEN v_customer_lang = 'sw' THEN 'Oda yako imekubaliwa' ELSE 'Order accepted' END,
                'body', CASE WHEN v_customer_lang = 'sw'
                    THEN COALESCE(v_order.restaurant_name_live, 'Mgahawa') || ' wameanza kuandaa oda yako (takriban dakika ' || v_prep_minutes || ').'
                    ELSE COALESCE(v_order.restaurant_name_live, 'The restaurant') || ' started preparing your order (about ' || v_prep_minutes || ' min).'
                END,
                'language', v_customer_lang,
                'order_id', p_order_id,
                'restaurant_id', v_order.restaurant_id,
                'estimated_prep_minutes', v_prep_minutes,
                'estimated_ready_at', v_ready_at
            ),
            'order_accepted:' || p_order_id
        ) ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;

    RETURN jsonb_build_object(
        'auto_accepted', TRUE,
        'order_id', p_order_id,
        'estimated_prep_minutes', v_prep_minutes,
        'estimated_ready_at', v_ready_at
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.transition_restaurant_order(
    p_order_id                 VARCHAR(80),
    p_next_status              VARCHAR(30),
    p_actor_user_id            UUID        DEFAULT NULL,
    p_estimated_prep_minutes   INTEGER     DEFAULT NULL,
    p_cancellation_reason      TEXT        DEFAULT NULL,
    p_cancellation_reason_code VARCHAR(40) DEFAULT NULL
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
    v_chef_can_accept BOOLEAN := TRUE;
    v_refund_id UUID := NULL;
    v_is_delivery BOOLEAN := FALSE;
    v_prep_minutes INTEGER := 20;
    v_delivery_minutes INTEGER := 20;
    v_new_estimated_ready_at TIMESTAMPTZ := NULL;
    v_new_promised_at TIMESTAMPTZ := NULL;
    v_cancellation_source VARCHAR(20) := NULL;
    v_reason_code VARCHAR(40) := NULL;
    v_customer_lang TEXT := 'sw';
    v_reason_text TEXT := NULL;
    v_notif_title TEXT := NULL;
    v_notif_body TEXT := NULL;
    v_canonical_target VARCHAR(30) := CASE WHEN p_next_status = 'REJECTED' THEN 'CANCELLED' ELSE p_next_status END;
    v_is_accept_transition BOOLEAN := FALSE;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;
    IF p_actor_user_id IS NOT NULL AND p_actor_user_id IS DISTINCT FROM v_actor THEN
        RAISE EXCEPTION '403 Forbidden: Actor identity must match the authenticated user.';
    END IF;

    SELECT o.*, r.owner_user_id, r.name AS restaurant_name_live,
           COALESCE(b.kitchen_staff_can_accept, TRUE) AS branch_chef_can_accept
    INTO v_order
    FROM public.orders o
    JOIN public.restaurants r ON r.id = o.restaurant_id
    LEFT JOIN public.restaurant_branches b ON b.id = o.branch_id
    WHERE o.id = p_order_id
    FOR UPDATE OF o;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order % does not exist.', p_order_id;
    END IF;

    v_is_delivery := (COALESCE(v_order.dining_option, 'Delivery') = 'Delivery');
    v_chef_can_accept := COALESCE(v_order.branch_chef_can_accept, TRUE);
    v_is_accept_transition := (v_order.status = 'PENDING' AND p_next_status IN ('ACCEPTED', 'PREPARING'));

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
            (v_chef_can_accept AND v_order.status = 'PENDING' AND p_next_status IN ('ACCEPTED', 'PREPARING')) OR
            (v_order.status = 'ACCEPTED' AND p_next_status = 'PREPARING') OR
            (v_order.status = 'PREPARING' AND p_next_status = 'READY') OR
            (v_order.status = 'PREPARING' AND p_next_status = 'PREPARING') OR
            (v_order.status = 'READY' AND p_next_status = 'READY')
        ) THEN
            RAISE EXCEPTION '403 Forbidden: Chef role cannot transition % to % (kitchen_staff_can_accept=%).',
                v_order.status, p_next_status, v_chef_can_accept;
        END IF;
    ELSE
        RAISE EXCEPTION '403 Forbidden: You do not have authority to transition orders for restaurant %.', v_order.restaurant_id;
    END IF;

    -- Idempotent repeat guard
    IF v_order.status::TEXT = v_canonical_target THEN
        
        IF v_reason_code IN ('CUSTOMER_REFUSED', 'CUSTOMER_NOT_REACHABLE') THEN
            IF length(trim(COALESCE(p_cancellation_reason, ''))) < 5 THEN
                RAISE EXCEPTION '400 Bad Request: A short note (min 5 characters) is required for %.', v_reason_code;
            END IF;

            INSERT INTO public.customer_cash_incidents (
                order_id, customer_user_id, restaurant_id, reason_code, note, reported_by
            ) VALUES (
                v_order.id, v_order.user_id, v_order.restaurant_id,
                v_reason_code, trim(p_cancellation_reason), COALESCE(v_actor, v_order.user_id)
            ) ON CONFLICT (order_id) DO NOTHING;

            INSERT INTO public.notifications (
                user_id, type, category,
                title_en, title_sw, message_en, message_sw,
                order_id, restaurant_id, action_type, data
            ) VALUES (
                v_order.user_id,
                'CASH_ORDER_INCIDENT',
                'ORDER',
                'Cash order could not be completed',
                'Oda ya taslimu haikuweza kukamilika',
                'Your cash order ' || v_order.order_number || ' was marked ' || v_reason_code || '. Repeated incidents may pause cash on delivery. Open Help if you want to contest this.',
                'Oda yako ya taslimu ' || v_order.order_number || ' imeripotiwa (' || v_reason_code || '). Matukio ya mara kwa mara yanaweza kusitisha malipo ya taslimu. Fungua Msaada kupinga.',
                v_order.id, v_order.restaurant_id, 'OPEN_HELP',
                jsonb_build_object('order_id', v_order.id, 'reason_code', v_reason_code, 'help_path', '/help')
            );
        END IF;

        RETURN jsonb_build_object(
            'success',                  true,
            'idempotent',               true,
            'order_id',                 p_order_id,
            'from_status',              v_order.status,
            'to_status',                v_order.status,
            'actor_role',               COALESCE(v_actor_role, CASE WHEN v_is_admin THEN 'ADMIN' ELSE 'UNKNOWN' END),
            'transitioned_at',          COALESCE(v_order.updated_at, clock_timestamp()),
            'refund_request_id',        NULL,
            'cancellation_reason_code', v_order.cancellation_reason_code,
            'estimated_ready_at',       v_order.estimated_ready_at,
            'promised_at',              v_order.promised_at
        );
    END IF;

    IF v_order.status = 'COMPLETED' THEN
        RAISE EXCEPTION '400 Bad Request: Order % is already COMPLETED.', p_order_id;
    END IF;
    IF v_order.status = 'CANCELLED' THEN
        RAISE EXCEPTION '400 Bad Request: Order % is already CANCELLED.', p_order_id;
    END IF;

    IF v_order.status = 'PENDING' AND p_next_status NOT IN ('ACCEPTED', 'PREPARING', 'CANCELLED', 'REJECTED') THEN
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

    -- Payment verification when accepting (both PENDING -> ACCEPTED and PENDING -> PREPARING)
    IF v_is_accept_transition
       AND COALESCE(v_order.is_test_order, FALSE) = FALSE
       AND v_order.payment_method IS DISTINCT FROM 'CASH'::public.payment_method_enum
       AND v_order.payment_status IS DISTINCT FROM 'PENDING_CASH'::public.payment_status_enum THEN
        PERFORM 1
        FROM public.payments
        WHERE order_id = p_order_id
          AND status = 'SUCCESS'
        LIMIT 1;

        IF NOT FOUND THEN
            RAISE EXCEPTION '402 Payment Required: Order % cannot be accepted -- no successful payment found.', p_order_id;
        END IF;
    END IF;

    IF v_canonical_target = 'COMPLETED'
       AND v_order.payment_method = 'CASH'::public.payment_method_enum
       AND v_order.payment_status = 'PENDING_CASH'::public.payment_status_enum THEN
        RAISE EXCEPTION '409 Conflict: Cash orders must be completed via confirm_cash_received_secure.';
    END IF;

    IF p_next_status = 'READY' THEN
        IF v_order.accepted_at IS NULL THEN
            RAISE EXCEPTION 'READY_TOO_EARLY: Order % must be accepted before it can be marked ready.', p_order_id;
        END IF;
        IF COALESCE(v_order.is_test_order, FALSE) = FALSE
           AND (clock_timestamp() - v_order.accepted_at) < INTERVAL '3 minutes' THEN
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

        v_reason_code := NULLIF(upper(trim(COALESCE(p_cancellation_reason_code, ''))), '');
        IF v_reason_code IS NULL AND v_cancellation_source = 'ADMIN' THEN
            v_reason_code := 'ADMIN';
        END IF;

        IF v_reason_code IS NULL THEN
            RAISE EXCEPTION '400 Bad Request: A cancellation_reason_code is required when rejecting or cancelling an order.';
        END IF;

        IF v_reason_code NOT IN (
            'ITEM_SOLD_OUT', 'KITCHEN_TOO_BUSY', 'CLOSING_SOON',
            'OUTSIDE_DELIVERY_AREA', 'CANNOT_FULFIL_NOTE', 'CUSTOMER_REFUSED', 'CUSTOMER_NOT_REACHABLE', 'CUSTOMER_REQUEST',
            'PAYMENT_TIMEOUT', 'ACCEPT_TIMEOUT', 'ADMIN', 'OTHER'
        ) THEN
            RAISE EXCEPTION '400 Bad Request: Invalid cancellation_reason_code %.', v_reason_code;
        END IF;

        IF v_reason_code = 'OTHER' AND length(trim(COALESCE(p_cancellation_reason, ''))) < 3 THEN
            RAISE EXCEPTION '400 Bad Request: A short note (at least 3 characters) is required when cancellation_reason_code is OTHER.';
        END IF;

        UPDATE public.orders
        SET cancellation_source = v_cancellation_source,
            cancellation_reason_code = v_reason_code
        WHERE id = p_order_id;

        SELECT (public.request_refund_restaurant_cancel_secure(
            p_order_id, v_actor, COALESCE(NULLIF(trim(p_cancellation_reason), ''), v_reason_code)
        )->>'refund_request_id')::UUID INTO v_refund_id;

        IF EXISTS (
            SELECT 1 FROM public.payments
            WHERE order_id = p_order_id
              AND status = 'SUCCESS'
        ) AND v_refund_id IS NULL THEN
            RAISE EXCEPTION '500 Internal Error: Could not record cancellation refund for paid order %.', p_order_id;
        END IF;
    END IF;

    IF v_is_accept_transition AND v_order.estimated_ready_at IS NULL THEN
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
    SET status = v_canonical_target::public.order_status_enum,
        estimated_prep_minutes = COALESCE(p_estimated_prep_minutes, estimated_prep_minutes),
        accepted_at   = CASE WHEN v_is_accept_transition THEN COALESCE(accepted_at, clock_timestamp()) ELSE accepted_at END,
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
        cancellation_reason_code = CASE
            WHEN p_next_status IN ('CANCELLED', 'REJECTED')
            THEN v_reason_code
            ELSE cancellation_reason_code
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

    IF p_next_status IN ('CANCELLED', 'REJECTED') AND v_cancellation_source = 'RESTAURANT' AND v_order.user_id IS NOT NULL THEN
        SELECT COALESCE(NULLIF(lower(language), ''), 'sw')
        INTO v_customer_lang
        FROM public.profiles
        WHERE id = v_order.user_id;

        v_reason_text := CASE
            WHEN v_reason_code = 'OTHER' AND NULLIF(trim(COALESCE(p_cancellation_reason, '')), '') IS NOT NULL
            THEN trim(p_cancellation_reason)
            ELSE public._decline_reason_label(v_reason_code, v_customer_lang)
        END;

        IF v_customer_lang = 'sw' THEN
            v_notif_title := 'Oda haijakubaliwa';
            v_notif_body := COALESCE(v_order.restaurant_name_live, 'Mgahawa') || ' hawakuweza kupokea oda yako: ' || v_reason_text || '.';
        ELSE
            v_notif_title := 'Order declined';
            v_notif_body := COALESCE(v_order.restaurant_name_live, 'The restaurant') || ' couldn''t take your order: ' || v_reason_text || '.';
        END IF;

        INSERT INTO public.notification_event_outbox (
            event_type, aggregate_type, aggregate_id, payload, idempotency_key
        ) VALUES (
            'ORDER_REJECTED'::public.notification_event_type_enum,
            'ORDER',
            p_order_id,
            jsonb_build_object(
                'recipient_user_id', v_order.user_id,
                'title', v_notif_title,
                'body', v_notif_body,
                'language', v_customer_lang,
                'order_id', p_order_id,
                'restaurant_id', v_order.restaurant_id,
                'cancellation_reason_code', v_reason_code,
                'refund_request_id', v_refund_id
            ),
            'order_rejected:' || p_order_id
        ) ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;

    IF v_is_accept_transition AND v_order.branch_id IS NOT NULL THEN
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
        COALESCE(v_reason_code, LEFT(p_cancellation_reason, 50)),
        jsonb_build_object(
            'from_status', v_order.status,
            'to_status', p_next_status,
            'cancellation_reason', p_cancellation_reason,
            'cancellation_reason_code', v_reason_code,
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
            'payment_verified',  v_is_accept_transition,
            'refund_request_id', v_refund_id,
            'cancellation_reason_code', v_reason_code,
            'dining_option',     v_order.dining_option,
            'estimated_ready_at', COALESCE(v_new_estimated_ready_at, v_order.estimated_ready_at),
            'promised_at',       COALESCE(v_new_promised_at, v_order.promised_at)
        )
    );

    RETURN jsonb_build_object(
        'success',                  true,
        'idempotent',               false,
        'order_id',                 p_order_id,
        'from_status',              v_order.status,
        'to_status',                p_next_status,
        'actor_role',               COALESCE(v_actor_role, CASE WHEN v_is_admin THEN 'ADMIN' ELSE 'UNKNOWN' END),
        'transitioned_at',          clock_timestamp(),
        'refund_request_id',        v_refund_id,
        'cancellation_reason_code', v_reason_code,
        'estimated_ready_at',       COALESCE(v_new_estimated_ready_at, v_order.estimated_ready_at),
        'promised_at',              COALESCE(v_new_promised_at, v_order.promised_at)
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.auto_cancel_unaccepted_orders()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_auto_pause_threshold INTEGER := 2;
    v_cand RECORD;
    v_order RECORD;
    v_branch RECORD;
    v_refund_id UUID;
    v_new_missed INTEGER;
    v_cancelled_count INTEGER := 0;
    v_paused_count INTEGER := 0;
    v_error_count INTEGER := 0;
    v_cancelled_ids TEXT[] := ARRAY[]::TEXT[];
    v_paused_branches TEXT[] := ARRAY[]::TEXT[];
    v_branch_was_open_at_deadline BOOLEAN;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' AND CURRENT_USER NOT IN ('postgres', 'supabase_admin') THEN
        RAISE EXCEPTION '403 Forbidden: service_role required.';
    END IF;

    SELECT COALESCE(auto_pause_after_missed, 2)
    INTO v_auto_pause_threshold
    FROM public.platform_operational_settings
    WHERE id = TRUE;
    v_auto_pause_threshold := GREATEST(1, COALESCE(v_auto_pause_threshold, 2));

    FOR v_cand IN
        SELECT id
        FROM public.orders
        WHERE status = 'PENDING'
          AND payment_status IN ('SUCCESS'::public.payment_status_enum, 'PENDING_CASH'::public.payment_status_enum)
          AND accept_by_at IS NOT NULL
          AND accept_by_at <= v_now
        ORDER BY accept_by_at ASC
        LIMIT 50
    LOOP
        -- Atomic per-order sub-transaction: never cancel without refund or vice versa
        BEGIN
            SELECT * INTO v_order
            FROM public.orders
            WHERE id = v_cand.id
            FOR UPDATE SKIP LOCKED;

            IF NOT FOUND THEN
                CONTINUE;
            END IF;

            -- Re-verify under lock (protects against race with transition_restaurant_order)
            IF v_order.status <> 'PENDING'
               OR v_order.payment_status NOT IN ('SUCCESS'::public.payment_status_enum, 'PENDING_CASH'::public.payment_status_enum)
               OR v_order.accept_by_at IS NULL
               OR v_order.accept_by_at > v_now THEN
                CONTINUE;
            END IF;

            -- Set SYSTEM cancellation_source first so refund helper derives PLATFORM responsibility
            UPDATE public.orders
            SET cancellation_source = 'SYSTEM'
            WHERE id = v_order.id;

            IF v_order.payment_status = 'SUCCESS'::public.payment_status_enum THEN
                SELECT (public.request_refund_restaurant_cancel_secure(
                    v_order.id, NULL, 'NOT_ACCEPTED_IN_TIME'
                )->>'refund_request_id')::UUID
                INTO v_refund_id;

                IF v_refund_id IS NULL THEN
                    RAISE EXCEPTION 'Could not record SYSTEM cancellation refund for paid order %', v_order.id;
                END IF;
            END IF;

            UPDATE public.orders
            SET status = 'CANCELLED',
                cancelled_at = clock_timestamp(),
                cancellation_source = 'SYSTEM',
                cancellation_reason = 'NOT_ACCEPTED_IN_TIME',
                updated_at = clock_timestamp()
            WHERE id = v_order.id;

            INSERT INTO public.order_operational_events (
                order_id, restaurant_id, branch_id, event_type,
                actor_user_id, actor_role, reason_code, event_details, created_at
            ) VALUES (
                v_order.id, v_order.restaurant_id, v_order.branch_id,
                'ORDER_STATUS_CANCELLED', NULL, 'SYSTEM', 'NOT_ACCEPTED_IN_TIME',
                jsonb_build_object(
                    'from_status', 'PENDING',
                    'to_status', 'CANCELLED',
                    'cancellation_source', 'SYSTEM',
                    'cancellation_reason', 'NOT_ACCEPTED_IN_TIME',
                    'refund_request_id', v_refund_id,
                    'accept_by_at', v_order.accept_by_at
                ),
                clock_timestamp()
            );

            INSERT INTO public.restaurant_operational_audit_logs (
                restaurant_id, branch_id, action, actor_user_id, actor_role, reason,
                before_state, after_state
            ) VALUES (
                v_order.restaurant_id,
                v_order.branch_id,
                'SYSTEM_AUTO_CANCEL_UNACCEPTED',
                NULL,
                'SYSTEM',
                'NOT_ACCEPTED_IN_TIME',
                jsonb_build_object('order_id', v_order.id, 'status', 'PENDING'),
                jsonb_build_object(
                    'order_id', v_order.id,
                    'status', 'CANCELLED',
                    'cancellation_source', 'SYSTEM',
                    'refund_request_id', v_refund_id,
                    'accept_by_at', v_order.accept_by_at
                )
            );

            -- Count miss ONLY if branch was OPEN or BUSY at accept_by_at
            IF v_order.branch_id IS NOT NULL THEN
                SELECT * INTO v_branch
                FROM public.restaurant_branches
                WHERE id = v_order.branch_id
                FOR UPDATE;

                IF FOUND THEN
                    v_branch_was_open_at_deadline := (v_branch.operational_mode IN ('OPEN', 'BUSY'));

                    IF v_branch_was_open_at_deadline THEN
                        v_new_missed := COALESCE(v_branch.consecutive_missed_orders, 0) + 1;

                        IF v_new_missed >= v_auto_pause_threshold THEN
                            UPDATE public.restaurant_branches
                            SET operational_mode = 'PAUSED',
                                pause_reason = 'MISSED_ORDERS',
                                paused_until = NULL,
                                consecutive_missed_orders = v_new_missed,
                                updated_at = clock_timestamp()
                            WHERE id = v_branch.id;

                            INSERT INTO public.restaurant_operational_audit_logs (
                                restaurant_id, branch_id, action, actor_user_id, reason,
                                before_state, after_state
                            ) VALUES (
                                v_branch.restaurant_id,
                                v_branch.id,
                                'AUTO_PAUSE_MISSED_ORDERS',
                                NULL,
                                'MISSED_ORDERS',
                                jsonb_build_object('operational_mode', v_branch.operational_mode, 'consecutive_missed_orders', v_branch.consecutive_missed_orders),
                                jsonb_build_object('operational_mode', 'PAUSED', 'pause_reason', 'MISSED_ORDERS', 'consecutive_missed_orders', v_new_missed)
                            );

                            PERFORM public.emit_notification_event(
                                p_event_type := 'BRANCH_AUTO_PAUSED'::public.notification_event_type_enum,
                                p_aggregate_type := 'BRANCH',
                                p_aggregate_id := v_branch.id::TEXT,
                                p_payload := jsonb_build_object(
                                    'restaurant_id', v_branch.restaurant_id,
                                    'branch_id', v_branch.id,
                                    'branch_name', v_branch.name,
                                    'missed_count', v_new_missed,
                                    'order_id', v_order.id,
                                    'order_number', v_order.order_number
                                ),
                                p_priority := 'HIGH'::public.notification_priority_enum,
                                p_communication_class := 'TRANSACTIONAL'::public.communication_class_enum
                            );

                            v_paused_count := v_paused_count + 1;
                            v_paused_branches := array_append(v_paused_branches, v_branch.id::TEXT);
                        ELSE
                            UPDATE public.restaurant_branches
                            SET consecutive_missed_orders = v_new_missed,
                                updated_at = clock_timestamp()
                            WHERE id = v_branch.id;
                        END IF;
                    END IF;
                END IF;
            END IF;

            v_cancelled_count := v_cancelled_count + 1;
            v_cancelled_ids := array_append(v_cancelled_ids, v_order.id);
        EXCEPTION WHEN OTHERS THEN
            v_error_count := v_error_count + 1;
            RAISE WARNING '[auto_cancel_unaccepted_orders] Failed processing order %: %', v_cand.id, SQLERRM;
        END;
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'cancelled_count', v_cancelled_count,
        'paused_count', v_paused_count,
        'error_count', v_error_count,
        'cancelled_order_ids', v_cancelled_ids,
        'paused_branch_ids', v_paused_branches
    );
END;
$$;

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
        'payment_method', o.payment_method::TEXT,
        'cash_collected_tzs', o.cash_collected_tzs,
        'cash_confirmed_at', o.cash_confirmed_at,
        'cash_under_review', EXISTS (
            SELECT 1 FROM public.financial_disputes fd
            WHERE fd.entity_type = 'ORDER'
              AND fd.entity_id = o.id
              AND fd.reason_code = 'CASH_AMOUNT_MISMATCH'
              AND fd.status IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW')
        ),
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
       AND NOT public.is_admin(auth.uid()) THEN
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
            WHERE o.payment_status IN ('SUCCESS'::public.payment_status_enum, 'PENDING_CASH'::public.payment_status_enum)
               OR o.status IN ('ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED')
        )::INTEGER,
        COUNT(*) FILTER (WHERE o.status = 'COMPLETED')::INTEGER,
        COUNT(*) FILTER (
            WHERE o.status = 'CANCELLED'
              AND (o.payment_status IN ('SUCCESS'::public.payment_status_enum, 'PENDING_CASH'::public.payment_status_enum) OR o.accept_by_at IS NOT NULL)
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
