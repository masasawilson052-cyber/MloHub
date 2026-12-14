-- Migration: 20261214000009_p4_2_fix_transition_cash_incident.sql
-- Purpose: Fix transition_restaurant_order (recreated from 20261214000008):
--   1. Move CUSTOMER_REFUSED / CUSTOMER_NOT_REACHABLE note check, customer_cash_incidents
--      insert (ON CONFLICT DO NOTHING), and plain-language EN/SW Help notification out of
--      the idempotent repeat guard and into the normal CANCELLED path.
--   2. Restrict CUSTOMER_REFUSED / CUSTOMER_NOT_REACHABLE to PENDING_CASH orders in
--      READY or OUT_FOR_DELIVERY (400 Bad Request otherwise).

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

        IF v_reason_code IN ('CUSTOMER_REFUSED', 'CUSTOMER_NOT_REACHABLE') THEN
            IF v_order.payment_status IS DISTINCT FROM 'PENDING_CASH'::public.payment_status_enum
               OR v_order.status NOT IN ('READY'::public.order_status_enum, 'OUT_FOR_DELIVERY'::public.order_status_enum) THEN
                RAISE EXCEPTION '400 Bad Request: % is only allowed for READY or OUT_FOR_DELIVERY cash orders.', v_reason_code;
            END IF;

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
                CASE WHEN v_reason_code = 'CUSTOMER_REFUSED'
                    THEN 'The restaurant reported that you refused delivery of your cash order ' || v_order.order_number || '. Repeated incidents may pause cash on delivery. Open Help if you want to contest this.'
                    ELSE 'The restaurant reported they could not reach you for your cash order ' || v_order.order_number || '. Repeated incidents may pause cash on delivery. Open Help if you want to contest this.'
                END,
                CASE WHEN v_reason_code = 'CUSTOMER_REFUSED'
                    THEN 'Mgahawa umeripoti kuwa ulikataa kupokea oda yako ya taslimu ' || v_order.order_number || '. Matukio ya mara kwa mara yanaweza kusitisha malipo ya taslimu. Fungua Msaada kama unataka kupinga.'
                    ELSE 'Mgahawa umeripoti kuwa hawakuweza kukupata kwa oda yako ya taslimu ' || v_order.order_number || '. Matukio ya mara kwa mara yanaweza kusitisha malipo ya taslimu. Fungua Msaada kama unataka kupinga.'
                END,
                v_order.id, v_order.restaurant_id, 'OPEN_HELP',
                jsonb_build_object('order_id', v_order.id, 'reason_code', v_reason_code, 'help_path', '/help')
            );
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
