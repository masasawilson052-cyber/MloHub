-- =============================================================================
-- UI-15: Order Updates on the Server
--   1. restaurants.short_name, orders.late_notified_count, notification_preferences channels
--   2. transition_restaurant_order: honest eta_window on OUT_FOR_DELIVERY & pickup READY
--   3. delay_restaurant_order_secure: shifts eta_window_* with reason 'KITCHEN'
--   4. mlohub_mark_late_orders() + 2-minute cron job (max 2 notices; support case on 2nd)
--   5. update_my_notification_preferences(p_changes JSONB) (SECURITY INVOKER)
--   6. Bilingual notification_templates (PUSH, SMS, IN_APP) with <=40 char titles & zero handoff_code
-- =============================================================================

ALTER TABLE public.restaurants
    ADD COLUMN IF NOT EXISTS short_name VARCHAR(24);

ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS late_notified_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.notification_preferences
    ADD COLUMN IF NOT EXISTS order_updates_channel TEXT NOT NULL DEFAULT 'APP'
        CHECK (order_updates_channel IN ('APP', 'SMS'));

ALTER TABLE public.notification_preferences
    ADD COLUMN IF NOT EXISTS booking_updates_channel TEXT NOT NULL DEFAULT 'APP'
        CHECK (booking_updates_channel IN ('APP', 'SMS'));

-- -----------------------------------------------------------------------------
-- 1. transition_restaurant_order (from 20261220000004 + UI-15 eta_window)
-- -----------------------------------------------------------------------------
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
    v_branch_require_handoff BOOLEAN := FALSE;
    v_refund_id UUID := NULL;
    v_is_delivery BOOLEAN := FALSE;
    v_prep_minutes INTEGER := 20;
    v_delivery_minutes INTEGER := 20;
    v_travel_minutes INTEGER := 15;
    v_new_estimated_ready_at TIMESTAMPTZ := NULL;
    v_new_promised_at TIMESTAMPTZ := NULL;
    v_new_eta_from TIMESTAMPTZ := NULL;
    v_new_eta_to TIMESTAMPTZ := NULL;
    v_cancellation_source VARCHAR(20) := NULL;
    v_reason_code VARCHAR(40) := NULL;
    v_customer_lang TEXT := 'sw';
    v_reason_text TEXT := NULL;
    v_notif_title TEXT := NULL;
    v_notif_body TEXT := NULL;
    v_canonical_target VARCHAR(30) := CASE WHEN p_next_status = 'REJECTED' THEN 'CANCELLED' ELSE p_next_status END;
    v_is_accept_transition BOOLEAN := FALSE;
    v_required_reason TEXT := NULL;
    v_handoff_code TEXT := NULL;
    v_never_arrived_count INTEGER := 0;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;
    IF p_actor_user_id IS NOT NULL AND p_actor_user_id IS DISTINCT FROM v_actor THEN
        RAISE EXCEPTION '403 Forbidden: Actor identity must match the authenticated user.';
    END IF;

    SELECT o.*, r.owner_user_id, r.name AS restaurant_name_live,
           COALESCE(b.kitchen_staff_can_accept, TRUE) AS branch_chef_can_accept,
           COALESCE(b.require_handoff_code_always, FALSE) AS branch_require_handoff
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
    v_branch_require_handoff := COALESCE(v_order.branch_require_handoff, FALSE);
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
            (v_order.status = 'READY' AND p_next_status = 'READY') OR
            (v_order.status = 'READY' AND v_is_delivery AND p_next_status = 'OUT_FOR_DELIVERY')
        ) THEN
            RAISE EXCEPTION '403 Forbidden: Chef role cannot transition % to % (kitchen_staff_can_accept=%).',
                v_order.status, p_next_status, v_chef_can_accept;
        END IF;
    ELSE
        RAISE EXCEPTION '403 Forbidden: You do not have authority to transition orders for restaurant %.', v_order.restaurant_id;
    END IF;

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
       AND auth.role() IS DISTINCT FROM 'service_role'
       AND EXISTS (
           SELECT 1 FROM public.order_handoff_codes h
           WHERE h.order_id = v_order.id AND h.verified_at IS NULL
       ) THEN
        RAISE EXCEPTION '409 Conflict: HANDOFF_CODE_REQUIRED: Order % needs the customer''s 4-digit code (complete it from Deliveries).', p_order_id;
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
            IF v_order.payment_method IS DISTINCT FROM 'CASH'::public.payment_method_enum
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

    -- UI-15: Arrival estimate on OUT_FOR_DELIVERY (delivery) & READY (pickup)
    IF p_next_status = 'OUT_FOR_DELIVERY' AND v_is_delivery THEN
        IF v_order.delivery_duration_seconds IS NOT NULL AND v_order.delivery_duration_seconds > 0 THEN
            v_travel_minutes := GREATEST(1, CEIL(v_order.delivery_duration_seconds / 60.0)::INTEGER);
        ELSIF v_order.delivery_distance_meters IS NOT NULL AND v_order.delivery_distance_meters > 0 THEN
            v_travel_minutes := GREATEST(1, CEIL(v_order.delivery_distance_meters / 300.0)::INTEGER);
        ELSE
            v_travel_minutes := 15;
        END IF;
        v_new_eta_from := clock_timestamp() + make_interval(mins => v_travel_minutes);
        v_new_eta_to := v_new_eta_from + INTERVAL '5 minutes';
    ELSIF p_next_status = 'READY' AND NOT v_is_delivery THEN
        v_new_eta_from := clock_timestamp();
        v_new_eta_to := v_new_eta_from;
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
        eta_window_from = COALESCE(v_new_eta_from, eta_window_from),
        eta_window_to   = COALESCE(v_new_eta_to, eta_window_to),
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

    IF p_next_status = 'OUT_FOR_DELIVERY' AND v_is_delivery THEN
        SELECT COUNT(*) INTO v_never_arrived_count
        FROM public.order_issues oi
        WHERE oi.customer_id = v_order.user_id
          AND oi.issue_type = 'NEVER_ARRIVED';

        v_required_reason := CASE
            WHEN v_order.payment_method = 'CASH'::public.payment_method_enum THEN 'CASH'
            WHEN COALESCE(v_order.total_tzs, 0) >= 30000 THEN 'HIGH_VALUE'
            WHEN v_never_arrived_count >= 2 THEN 'DISPUTE_HISTORY'
            WHEN v_branch_require_handoff THEN 'BRANCH_ALWAYS'
            ELSE NULL
        END;

        IF v_required_reason IS NOT NULL THEN
            v_handoff_code := lpad((1000 + floor(random() * 9000))::INTEGER::TEXT, 4, '0');
            INSERT INTO public.order_handoff_codes (order_id, code_hash, required_reason)
            VALUES (
                v_order.id,
                encode(sha256((v_order.id || ':' || v_handoff_code)::bytea), 'hex'),
                v_required_reason
            )
            ON CONFLICT (order_id) DO NOTHING;

            IF FOUND AND v_order.user_id IS NOT NULL THEN
                INSERT INTO public.notifications (
                    user_id, type, category,
                    title_en, title_sw, message_en, message_sw,
                    order_id, restaurant_id, action_type, dedupe_key, data
                ) VALUES (
                    v_order.user_id,
                    'ORDER_OUT_FOR_DELIVERY',
                    'ORDER',
                    'Your delivery code: ' || v_handoff_code,
                    'Msimbo wako wa kupokea: ' || v_handoff_code,
                    'Share code ' || v_handoff_code || ' with the rider when order #' || v_order.order_number || ' arrives.',
                    'Mpe mletaji msimbo ' || v_handoff_code || ' oda #' || v_order.order_number || ' ikifika.',
                    v_order.id,
                    v_order.restaurant_id,
                    'OPEN_ORDER',
                    'handoff_code:' || v_order.id,
                    jsonb_build_object(
                        'order_id', v_order.id,
                        'order_number', v_order.order_number,
                        'handoff_code', v_handoff_code,
                        'required_reason', v_required_reason
                    )
                ) ON CONFLICT (user_id, dedupe_key) DO NOTHING;

                -- UI-15: Never put handoff_code in outbox payload or push data
                INSERT INTO public.notification_event_outbox (
                    event_type, aggregate_type, aggregate_id, payload, idempotency_key
                ) VALUES (
                    'ORDER_OUT_FOR_DELIVERY'::public.notification_event_type_enum,
                    'ORDER',
                    v_order.id,
                    jsonb_build_object(
                        'recipient_user_id', v_order.user_id,
                        'order_id', v_order.id,
                        'order_number', v_order.order_number,
                        'restaurant_name', COALESCE(v_order.restaurant_name_live, 'MloHub'),
                        'eta_window_from', v_new_eta_from,
                        'eta_window_to', v_new_eta_to,
                        'send_sms', TRUE
                    ),
                    'handoff_outbox:' || v_order.id
                ) ON CONFLICT (idempotency_key) DO NOTHING;
            END IF;
        END IF;
    END IF;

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
        'promised_at',              COALESCE(v_new_promised_at, v_order.promised_at),
        'eta_window_from',          COALESCE(v_new_eta_from, v_order.eta_window_from),
        'eta_window_to',            COALESCE(v_new_eta_to, v_order.eta_window_to),
        'handoff_code_required',    (v_required_reason IS NOT NULL)
    );
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. delay_restaurant_order_secure (from 20261202000005 + UI-15 eta_window_* & reason='KITCHEN')
-- -----------------------------------------------------------------------------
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
    v_new_eta_from TIMESTAMPTZ;
    v_new_eta_to TIMESTAMPTZ;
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

    v_prev_ready := COALESCE(v_order.estimated_ready_at, v_now);
    v_base_ready := GREATEST(v_prev_ready, v_now);
    v_new_ready := v_base_ready + make_interval(mins => p_minutes);
    v_real_shift := v_new_ready - v_prev_ready;
    v_new_promised := CASE
        WHEN v_order.promised_at IS NOT NULL THEN GREATEST(v_order.promised_at + v_real_shift, v_new_ready)
        ELSE v_new_ready
    END;

    IF v_order.eta_window_from IS NOT NULL AND v_order.eta_window_to IS NOT NULL THEN
        v_new_eta_from := GREATEST(v_order.eta_window_from, v_now) + make_interval(mins => p_minutes);
        v_new_eta_to := GREATEST(v_order.eta_window_to, v_now) + make_interval(mins => p_minutes);
    ELSE
        v_new_eta_from := v_new_promised;
        v_new_eta_to := v_new_promised + INTERVAL '15 minutes';
    END IF;

    UPDATE public.orders
    SET estimated_ready_at = v_new_ready,
        promised_at = v_new_promised,
        eta_window_from = v_new_eta_from,
        eta_window_to = v_new_eta_to,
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
            'reason', 'KITCHEN',
            'delay_minutes', p_minutes,
            'previous_estimated_ready_at', v_order.estimated_ready_at,
            'new_estimated_ready_at', v_new_ready,
            'previous_promised_at', v_order.promised_at,
            'new_promised_at', v_new_promised,
            'eta_window_from', v_new_eta_from,
            'eta_window_to', v_new_eta_to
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
            'reason', 'KITCHEN',
            'delay_minutes', p_minutes,
            'estimated_ready_at', v_new_ready,
            'promised_at', v_new_promised,
            'eta_window_from', v_new_eta_from,
            'eta_window_to', v_new_eta_to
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
        'promised_at', v_new_promised,
        'eta_window_from', v_new_eta_from,
        'eta_window_to', v_new_eta_to
    );
END;
$$;

REVOKE ALL ON FUNCTION public.delay_restaurant_order_secure(VARCHAR, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delay_restaurant_order_secure(VARCHAR, INTEGER) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. mlohub_mark_late_orders() (cron every 2 minutes)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mlohub_mark_late_orders()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now          TIMESTAMPTZ := clock_timestamp();
    v_ord          RECORD;
    v_new_from     TIMESTAMPTZ;
    v_new_to       TIMESTAMPTZ;
    v_prev_to      TIMESTAMPTZ;
    v_minutes_late INTEGER;
    v_new_count    INTEGER;
    v_marked       INTEGER := 0;
    v_cases_opened INTEGER := 0;
BEGIN
    IF auth.role() = 'anon' OR auth.role() = 'authenticated' THEN
        RAISE EXCEPTION '403 Forbidden: Cron/service execution only.';
    END IF;

    FOR v_ord IN
        SELECT o.*
        FROM public.orders o
        WHERE o.status IN ('ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY')
          AND o.eta_window_to IS NOT NULL
          AND v_now > o.eta_window_to
          AND COALESCE(o.late_notified_count, 0) < 2
          AND COALESCE(o.is_test_order, FALSE) = FALSE
        ORDER BY o.eta_window_to ASC
        LIMIT 100
        FOR UPDATE OF o SKIP LOCKED
    LOOP
        v_prev_to := v_ord.eta_window_to;
        v_minutes_late := GREATEST(5, (CEIL(EXTRACT(EPOCH FROM (v_now - v_prev_to)) / 300.0) * 5)::INTEGER);
        v_new_from := to_timestamp(CEIL(EXTRACT(EPOCH FROM (v_now + INTERVAL '5 minutes')) / 300.0) * 300.0);
        v_new_to := v_new_from + INTERVAL '15 minutes';
        v_new_count := COALESCE(v_ord.late_notified_count, 0) + 1;

        UPDATE public.orders
        SET eta_window_from = v_new_from,
            eta_window_to = v_new_to,
            late_notified_count = v_new_count,
            updated_at = v_now
        WHERE id = v_ord.id;

        PERFORM public.emit_notification_event(
            p_event_type := 'ORDER_DELAYED'::public.notification_event_type_enum,
            p_aggregate_type := 'ORDER',
            p_aggregate_id := v_ord.id,
            p_payload := jsonb_build_object(
                'order_id', v_ord.id,
                'order_number', v_ord.order_number,
                'user_id', v_ord.user_id,
                'restaurant_id', v_ord.restaurant_id,
                'reason', 'AUTO',
                'previous_to', v_prev_to,
                'eta_window_from', v_new_from,
                'eta_window_to', v_new_to,
                'delay_minutes', v_minutes_late
            ),
            p_priority := 'HIGH'::public.notification_priority_enum,
            p_communication_class := 'TRANSACTIONAL'::public.communication_class_enum
        );

        v_marked := v_marked + 1;

        IF v_new_count >= 2 AND v_ord.user_id IS NOT NULL THEN
            INSERT INTO public.support_cases (
                case_number, source, source_id, requester_type, requester_user_id,
                order_id, restaurant_id, category, subject, priority,
                first_response_due_at, resolution_due_at
            ) VALUES (
                'LATE-' || substr(md5(v_ord.id || ':' || v_now::TEXT), 1, 10),
                'ORDER_ISSUE',
                'auto_late:' || v_ord.id,
                'CUSTOMER',
                v_ord.user_id,
                v_ord.id,
                v_ord.restaurant_id,
                'LATE_ORDER',
                'Order #' || COALESCE(v_ord.order_number, v_ord.id) || ' running late (2nd notice)',
                'P2',
                v_now + INTERVAL '15 minutes',
                v_now + INTERVAL '2 hours'
            )
            ON CONFLICT (source, source_id) DO NOTHING;

            IF FOUND THEN
                v_cases_opened := v_cases_opened + 1;
            END IF;
        END IF;
    END LOOP;

    RETURN jsonb_build_object('marked', v_marked, 'cases_opened', v_cases_opened);
END;
$$;

REVOKE ALL ON FUNCTION public.mlohub_mark_late_orders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mlohub_mark_late_orders() TO postgres, service_role;

-- -----------------------------------------------------------------------------
-- 4. mlohub_cron_job_definitions (from 20261220000012 + mlohub_mark_late_orders)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mlohub_cron_job_definitions()
RETURNS TABLE (
    job_name         TEXT,
    schedule_utc     TEXT,
    command          TEXT,
    label_en         TEXT,
    label_sw         TEXT,
    eat_time_label   TEXT,
    interval_minutes INTEGER,
    needs_vault      BOOLEAN
)
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
    SELECT * FROM (VALUES
        ('auto-cancel-unaccepted-orders', '* * * * *', $cmd$SELECT public.auto_cancel_unaccepted_orders();$cmd$, 'Accept Timeout Auto-Cancel', 'Kufuta oda zisizokubaliwa', 'Every 1 min', 1, FALSE),
        ('check-order-accept-escalation', '* * * * *', $cmd$SELECT public.check_order_accept_escalation_job();$cmd$, 'Order Accept SMS Escalation', 'Tahadhari ya SMS ya kukubali oda', 'Every 1 min', 1, FALSE),
        ('expire-branch-busy-modes', '* * * * *', $cmd$SELECT public.expire_branch_busy_modes();$cmd$, 'Busy Mode Auto-Off', 'Kuzima hali ya shughuli', 'Every 1 min', 1, FALSE),
        ('check-notification-backlog', '* * * * *', $cmd$SELECT public.check_notification_backlog_alert_job();$cmd$, 'Notification Backlog Alert', 'Tahadhari ya mrundikano wa arifa', 'Every 1 min', 1, FALSE),
        ('mlohub_mark_late_orders', '*/2 * * * *', $cmd$SELECT public.mlohub_mark_late_orders();$cmd$, 'Mark Late Orders (Every 2 min)', 'Kagua oda zilizochelewa', 'Every 2 min', 2, FALSE),
        ('process-notification-outbox', '10 seconds', $cmd$
        SELECT net.http_post(
          url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'PROJECT_URL') || '/functions/v1/process-notification-outbox',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-worker-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
          ),
          body := '{}'::jsonb
        )
        WHERE EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
          AND EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'PROJECT_URL');
      $cmd$, 'Notification Outbox Worker', 'Kutuma arifa na SMS', 'Every 10 s', 1, TRUE),
        ('check-push-receipts', '*/5 * * * *', $cmd$
        SELECT net.http_post(
          url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'PROJECT_URL') || '/functions/v1/check-push-receipts',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-worker-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
          ),
          body := '{}'::jsonb
        )
        WHERE EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
          AND EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'PROJECT_URL');
      $cmd$, 'Expo Push Receipts Check', 'Uhakiki wa risiti za push', 'Every 5 min', 5, TRUE),
        ('mlohub-daily-owner-summary', '0 18 * * *', $cmd$SELECT public.dispatch_daily_owner_summaries();$cmd$, 'Daily Owner Summary (21:00 EAT)', 'Muhtasari wa siku (21:00 EAT)', '21:00 EAT', 1440, FALSE),
        ('mlohub-pilot-daily-digest', '0 18 * * *', $cmd$SELECT public.dispatch_pilot_daily_digest_job();$cmd$, 'Pilot Daily Digest (21:00 EAT)', 'Muhtasari wa Majaribio (21:00 EAT)', '21:00 EAT', 1440, FALSE),
        ('mlohub-new-restaurant-milestones', '0 6 * * *', $cmd$SELECT public.send_new_restaurant_milestone_pushes(NOW());$cmd$, 'New Restaurant Milestones (09:00 EAT)', 'Hatua za migahawa mipya (09:00 EAT)', '09:00 EAT', 1440, FALSE),
        ('mlohub_daily_money_reconciliation_0600_eat', '0 3 * * *', $cmd$SELECT public.run_daily_money_reconciliation_job();$cmd$, 'Daily Reconciliation (06:00 EAT)', 'Uhakiki wa fedha (06:00 EAT)', '06:00 EAT', 1440, FALSE),
        ('mlohub_daily_merchant_settlements_0700_eat', '0 4 * * *', $cmd$SELECT public.run_daily_merchant_settlements_job();$cmd$, 'Daily Settlements (07:00 EAT)', 'Malipo ya migahawa (07:00 EAT)', '07:00 EAT', 1440, FALSE),
        ('mlohub_nightly_restaurant_health', '30 0 * * *', $cmd$SELECT public.run_nightly_restaurant_health_job();$cmd$, 'Nightly Health Score (03:30 EAT)', 'Alama ya afya (03:30 EAT)', '03:30 EAT', 1440, FALSE),
        ('mlohub_nightly_data_retention', '30 23 * * *', $cmd$SELECT public.run_data_retention_cleanup();$cmd$, 'Nightly Data Retention (02:30 EAT)', 'Usafishaji wa data (02:30 EAT)', '02:30 EAT', 1440, FALSE),
        ('cleanup-notification-data', '30 0 * * *', $cmd$SELECT public.cleanup_notification_data_job();$cmd$, 'Notification PDPC Retention (03:30 EAT)', 'Usafishaji wa taarifa za PDPC (03:30 EAT)', '03:30 EAT', 1440, FALSE),
        ('mlohub_cron_history_cleanup', '15 0 * * *', $cmd$DELETE FROM cron.job_run_details WHERE end_time < now() - INTERVAL '14 days';$cmd$, 'Cron History Cleanup (03:15 EAT)', 'Usafishaji wa kumbukumbu za cron (03:15 EAT)', '03:15 EAT', 1440, FALSE),
        ('mlohub_monthly_commission_invoices', '0 0 1 * *', $cmd$SELECT public.generate_monthly_commission_invoices_job();$cmd$, 'Monthly Commission Invoices (1st 03:00 EAT)', 'Ankara za kamisheni za mwezi (tarehe 1)', '1st 03:00 EAT', 43200, FALSE),
        ('mlohub_daily_stamp_expiry', '45 0 * * *', $cmd$SELECT public.expire_inactive_stamp_cards_job();$cmd$, 'Loyalty Stamp 90d Expiry (03:45 EAT)', 'Kuisha kwa stempu za uaminifu (03:45 EAT)', '03:45 EAT', 1440, FALSE),
        ('mlohub_daily_promo_reconciliation_0615_eat', '15 3 * * *', $cmd$SELECT public.run_daily_promo_reconciliation_job();$cmd$, 'Daily Promo Reconciliation (06:15 EAT)', 'Uhakiki wa ofa za kila siku (06:15 EAT)', '06:15 EAT', 1440, FALSE),
        ('mlohub_process_referral_rewards', '*/15 * * * *', $cmd$SELECT public.process_referral_rewards_job();$cmd$, 'Referral Rewards (Every 15 min)', 'Zawadi za Rufaa (Kila dakika 15)', 'Every 15 min', 15, FALSE),
        ('mlohub_purge_analytics_events_180d', '0 1 * * *', $cmd$SELECT public.purge_old_analytics_events_job();$cmd$, 'Analytics 180d Retention (04:00 EAT)', 'Usafishaji wa takwimu (04:00 EAT)', '04:00 EAT', 1440, FALSE),
        ('mlohub_feature_flag_guardrails', '*/10 * * * *', $cmd$SELECT public.check_feature_flag_guardrails_job();$cmd$, 'Feature Flag Guardrails (Every 10 min)', 'Walinzi wa bendera (Kila dakika 10)', 'Every 10 min', 10, FALSE),
        ('mlohub_slo_burn_alerts', '*/5 * * * *', $cmd$SELECT public.check_slo_burn_alerts_job();$cmd$, 'SLO Burn Alerts (Every 5 min)', 'Tahadhari za SLO (Kila dakika 5)', 'Every 5 min', 5, FALSE),
        ('mlohub_p10_3_pdpc_retention', '15 1 * * *', $cmd$SELECT public.run_p10_3_pdpc_retention_job();$cmd$, 'PDPC Retention (OTP 30d / Guest 2y / Analytics 13m)', 'Uhifadhi wa PDPC (OTP 30d / Oda 2y / Takwimu 13m)', '04:15 EAT', 1440, FALSE)
    ) AS defs(job_name, schedule_utc, command, label_en, label_sw, eat_time_label, interval_minutes, needs_vault);
$$;

SELECT public.ensure_mlohub_cron_jobs();

-- -----------------------------------------------------------------------------
-- 5. update_my_notification_preferences(p_changes JSONB) (SECURITY INVOKER)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_my_notification_preferences(
    p_changes JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid  UUID := auth.uid();
    v_key  TEXT;
    v_row  public.notification_preferences%ROWTYPE;
    v_order_ch TEXT;
    v_booking_ch TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF p_changes IS NULL OR jsonb_typeof(p_changes) <> 'object' THEN
        RAISE EXCEPTION '400 Bad Request: INVALID_PREFERENCES_PAYLOAD';
    END IF;

    FOR v_key IN SELECT jsonb_object_keys(p_changes) LOOP
        IF v_key NOT IN (
            'order_updates_channel', 'booking_updates_channel',
            'push_enabled', 'sms_enabled', 'email_enabled',
            'quiet_hours_enabled', 'quiet_hours_start', 'quiet_hours_end'
        ) THEN
            RAISE EXCEPTION '400 Bad Request: UNKNOWN_PREFERENCE_KEY:%', v_key;
        END IF;
    END LOOP;

    v_order_ch := p_changes->>'order_updates_channel';
    IF v_order_ch IS NOT NULL AND v_order_ch NOT IN ('APP', 'SMS') THEN
        RAISE EXCEPTION '400 Bad Request: INVALID_CHANNEL:%', v_order_ch;
    END IF;

    v_booking_ch := p_changes->>'booking_updates_channel';
    IF v_booking_ch IS NOT NULL AND v_booking_ch NOT IN ('APP', 'SMS') THEN
        RAISE EXCEPTION '400 Bad Request: INVALID_CHANNEL:%', v_booking_ch;
    END IF;

    INSERT INTO public.notification_preferences (user_id, channel, category, enabled)
    VALUES (v_uid, 'PUSH'::public.notification_channel_enum, 'ALL', TRUE)
    ON CONFLICT (user_id, channel, category) DO NOTHING;

    UPDATE public.notification_preferences
    SET order_updates_channel = COALESCE(v_order_ch, order_updates_channel),
        booking_updates_channel = COALESCE(v_booking_ch, booking_updates_channel),
        enabled = COALESCE((p_changes->>'push_enabled')::BOOLEAN, enabled),
        quiet_hours_enabled = COALESCE((p_changes->>'quiet_hours_enabled')::BOOLEAN, quiet_hours_enabled),
        quiet_hours_start = COALESCE((p_changes->>'quiet_hours_start')::TIME, quiet_hours_start),
        quiet_hours_end = COALESCE((p_changes->>'quiet_hours_end')::TIME, quiet_hours_end),
        updated_at = clock_timestamp()
    WHERE user_id = v_uid
      AND channel = 'PUSH'::public.notification_channel_enum
      AND category = 'ALL'
    RETURNING * INTO v_row;

    RETURN to_jsonb(v_row);
END;
$$;

REVOKE ALL ON FUNCTION public.update_my_notification_preferences(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_notification_preferences(JSONB) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 6. Bilingual notification_templates (UI-15 wording, titles <= 40 chars, no handoff_code)
-- -----------------------------------------------------------------------------
INSERT INTO public.notification_templates (event_type, channel, locale, title_template, body_template, allowlisted_keys)
VALUES
  ('ORDER_ACCEPTED', 'PUSH', 'en', '{{restaurant_name}} accepted your order', 'Arrives {{eta_window}}.', ARRAY['restaurant_name','eta_window','order_number']),
  ('ORDER_ACCEPTED', 'PUSH', 'sw', '{{restaurant_name}} amepokea oda yako', 'Itafika {{eta_window}}.', ARRAY['restaurant_name','eta_window','order_number']),
  ('ORDER_PREPARING', 'PUSH', 'en', 'Cooking now · arrives {{eta_window}}', '{{restaurant_name}} is preparing your food.', ARRAY['restaurant_name','eta_window','order_number']),
  ('ORDER_PREPARING', 'PUSH', 'sw', 'Inapikwa sasa · itafika {{eta_window}}', '{{restaurant_name}} anaandaa chakula chako.', ARRAY['restaurant_name','eta_window','order_number']),
  ('ORDER_OUT_FOR_DELIVERY', 'PUSH', 'en', 'On the way · arrives {{eta_to}}', '{{rider_name}} is bringing it. Have your code ready.', ARRAY['rider_name','eta_to','order_number']),
  ('ORDER_OUT_FOR_DELIVERY', 'PUSH', 'sw', 'Iko njiani · itafika {{eta_to}}', '{{rider_name}} anaileta. Andaa namba yako.', ARRAY['rider_name','eta_to','order_number']),
  ('ORDER_DELAYED', 'PUSH', 'en', 'About {{delay_minutes}} min late · {{eta_window}}', 'Taking longer than expected. We''re on it.', ARRAY['delay_minutes','eta_window','order_number']),
  ('ORDER_DELAYED', 'PUSH', 'sw', 'Imechelewa dakika {{delay_minutes}} · {{eta_window}}', 'Inachukua muda zaidi. Tunafuatilia.', ARRAY['delay_minutes','eta_window','order_number']),
  ('ORDER_DELIVERY_ARRIVED', 'PUSH', 'en', '{{rider_name}} is outside', 'Meet them at the gate with your 4-digit code.', ARRAY['rider_name','order_number']),
  ('ORDER_DELIVERY_ARRIVED', 'PUSH', 'sw', '{{rider_name}} yuko nje', 'Mkute getini ukiwa na namba yako ya tarakimu 4.', ARRAY['rider_name','order_number']),
  ('ORDER_COMPLETED', 'PUSH', 'en', 'Delivered · enjoy your meal', 'How was {{restaurant_name}}? Rate in 2 taps.', ARRAY['restaurant_name','order_number']),
  ('ORDER_COMPLETED', 'PUSH', 'sw', 'Imefika · furahia chakula', '{{restaurant_name}} alikuwaje? Toa nyota kwa mguso 2.', ARRAY['restaurant_name','order_number']),
  ('ORDER_CANCELLED', 'PUSH', 'en', 'Cancelled · refund started', 'Your refund is being processed.', ARRAY['order_number','total_tzs']),
  ('ORDER_CANCELLED', 'PUSH', 'sw', 'Oda imeghairiwa · pesa inarudishwa', 'Marejesho yako yanashughulikiwa.', ARRAY['order_number','total_tzs']),
  ('ORDER_REJECTED', 'PUSH', 'en', 'Cancelled · refund started', 'Your refund is being processed.', ARRAY['order_number','total_tzs']),
  ('ORDER_REJECTED', 'PUSH', 'sw', 'Oda imeghairiwa · pesa inarudishwa', 'Marejesho yako yanashughulikiwa.', ARRAY['order_number','total_tzs']),
  ('ORDER_READY', 'PUSH', 'en', 'Ready for pickup', 'Show order #{{order_number}} at {{restaurant_name}}.', ARRAY['order_number','restaurant_name']),
  ('ORDER_READY', 'PUSH', 'sw', 'Iko tayari kuchukuliwa', 'Onyesha oda #{{order_number}} kwa {{restaurant_name}}.', ARRAY['order_number','restaurant_name']),
  ('PAYMENT_INITIATED', 'PUSH', 'en', 'Approve TZS {{amount_tzs}} on your phone', 'Check the {{method_name}} prompt. Expires in 2 min.', ARRAY['amount_tzs','method_name']),
  ('PAYMENT_INITIATED', 'PUSH', 'sw', 'Thibitisha TZS {{amount_tzs}} kwenye simu', 'Angalia ujumbe wa {{method_name}}. Unaisha baada ya dakika 2.', ARRAY['amount_tzs','method_name'])
ON CONFLICT (event_type, channel, locale) DO UPDATE
SET title_template = EXCLUDED.title_template,
    body_template = EXCLUDED.body_template,
    allowlisted_keys = EXCLUDED.allowlisted_keys,
    is_active = TRUE;
