-- ============================================================================
-- PROMPT P1-6: CODED DECLINE REASONS, ORDER REMINDERS & RESTAURANT QUICK REPLIES
-- ============================================================================
-- 1. orders.cancellation_reason_code with strict CHECK constraint.
-- 2. Recreate transition_restaurant_order from 20261202000005 (drop 5-arg overload,
--    create 6-arg with p_cancellation_reason_code DEFAULT NULL) requiring a code
--    on restaurant rejections (and a short note for OTHER), and enqueueing a
--    bilingual ORDER_REJECTED notification using the coded reason.
-- 3. order_reminders table + orders.reminder_count / orders.last_reminded_at.
-- 4. remind_restaurant_secure(p_order_id): customer-only, eligible after 5 min
--    waiting or past honest ready time, max 3 per order, >= 5 min apart.
-- 5. reply_to_order_reminder_secure(p_order_id, p_reply_code): restaurant staff
--    quick replies sent to customer as notification.
-- ============================================================================

-- 1. Orders columns & CHECK constraint
ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS cancellation_reason_code VARCHAR(40),
    ADD COLUMN IF NOT EXISTS reminder_count INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_reminded_at TIMESTAMPTZ;

ALTER TABLE public.orders
    DROP CONSTRAINT IF EXISTS orders_cancellation_reason_code_check;

ALTER TABLE public.orders
    ADD CONSTRAINT orders_cancellation_reason_code_check
    CHECK (
        cancellation_reason_code IS NULL OR cancellation_reason_code IN (
            'ITEM_SOLD_OUT',
            'KITCHEN_TOO_BUSY',
            'CLOSING_SOON',
            'OUTSIDE_DELIVERY_AREA',
            'CANNOT_FULFIL_NOTE',
            'CUSTOMER_REQUEST',
            'PAYMENT_TIMEOUT',
            'ACCEPT_TIMEOUT',
            'ADMIN',
            'OTHER'
        )
    );

-- Helper: localize decline reason code for customer notifications
CREATE OR REPLACE FUNCTION public._decline_reason_label(p_code TEXT, p_lang TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_sw BOOLEAN := (lower(COALESCE(p_lang, 'en')) = 'sw');
BEGIN
    CASE upper(COALESCE(p_code, 'OTHER'))
        WHEN 'ITEM_SOLD_OUT' THEN
            RETURN CASE WHEN v_sw THEN 'chakula kimeisha' ELSE 'a dish is sold out' END;
        WHEN 'KITCHEN_TOO_BUSY' THEN
            RETURN CASE WHEN v_sw THEN 'jiko lina shughuli nyingi sana' ELSE 'the kitchen is too busy right now' END;
        WHEN 'CLOSING_SOON' THEN
            RETURN CASE WHEN v_sw THEN 'wanakaribia kufunga' ELSE 'they are closing soon' END;
        WHEN 'OUTSIDE_DELIVERY_AREA' THEN
            RETURN CASE WHEN v_sw THEN 'eneo lako liko nje ya usafirishaji wao' ELSE 'your address is outside their delivery area' END;
        WHEN 'CANNOT_FULFIL_NOTE' THEN
            RETURN CASE WHEN v_sw THEN 'hawakuweza kutimiza maelezo maalum ya oda' ELSE 'they could not fulfil the special instructions' END;
        WHEN 'ACCEPT_TIMEOUT' THEN
            RETURN CASE WHEN v_sw THEN 'hawakuthibitisha oda kwa wakati' ELSE 'they did not confirm in time' END;
        WHEN 'CUSTOMER_REQUEST' THEN
            RETURN CASE WHEN v_sw THEN 'imeghairiwa kwa ombi la mteja' ELSE 'cancelled at customer request' END;
        WHEN 'PAYMENT_TIMEOUT' THEN
            RETURN CASE WHEN v_sw THEN 'muda wa malipo umeisha' ELSE 'payment timed out' END;
        WHEN 'ADMIN' THEN
            RETURN CASE WHEN v_sw THEN 'imeghairiwa na MloHub' ELSE 'cancelled by MloHub support' END;
        ELSE
            RETURN CASE WHEN v_sw THEN 'sababu nyingine' ELSE 'another reason' END;
    END CASE;
END;
$$;

-- 2. Drop old 5-arg overload and recreate transition_restaurant_order from 20261202000005
DROP FUNCTION IF EXISTS public.transition_restaurant_order(VARCHAR, VARCHAR, UUID, INTEGER, TEXT);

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
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;
    IF p_actor_user_id IS NOT NULL AND p_actor_user_id IS DISTINCT FROM v_actor THEN
        RAISE EXCEPTION '403 Forbidden: Actor identity must match the authenticated user.';
    END IF;

    SELECT o.*, r.owner_user_id, r.name AS restaurant_name_live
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

        v_reason_code := NULLIF(upper(trim(COALESCE(p_cancellation_reason_code, ''))), '');
        IF v_reason_code IS NULL AND v_cancellation_source = 'ADMIN' THEN
            v_reason_code := 'ADMIN';
        END IF;

        IF v_reason_code IS NULL THEN
            RAISE EXCEPTION '400 Bad Request: A cancellation_reason_code is required when rejecting or cancelling an order.';
        END IF;

        IF v_reason_code NOT IN (
            'ITEM_SOLD_OUT', 'KITCHEN_TOO_BUSY', 'CLOSING_SOON',
            'OUTSIDE_DELIVERY_AREA', 'CANNOT_FULFIL_NOTE', 'CUSTOMER_REQUEST',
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

    -- Enqueue coded ORDER_REJECTED customer notification in customer's language
    IF p_next_status IN ('CANCELLED', 'REJECTED') AND v_cancellation_source = 'RESTAURANT' AND v_order.customer_id IS NOT NULL THEN
        SELECT COALESCE(NULLIF(lower(language), ''), 'sw')
        INTO v_customer_lang
        FROM public.profiles
        WHERE id = v_order.customer_id;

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
            event_type, recipient_user_id, title, body, data, dedupe_key
        ) VALUES (
            'ORDER_REJECTED',
            v_order.customer_id,
            v_notif_title,
            v_notif_body,
            jsonb_build_object(
                'order_id', p_order_id,
                'restaurant_id', v_order.restaurant_id,
                'cancellation_reason_code', v_reason_code,
                'refund_request_id', v_refund_id
            ),
            'order_rejected:' || p_order_id
        ) ON CONFLICT (dedupe_key) DO NOTHING;
    END IF;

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
            'payment_verified',  (v_order.status = 'PENDING' AND p_next_status = 'ACCEPTED'),
            'refund_request_id', v_refund_id,
            'cancellation_reason_code', v_reason_code,
            'dining_option',     v_order.dining_option,
            'estimated_ready_at', COALESCE(v_new_estimated_ready_at, v_order.estimated_ready_at),
            'promised_at',       COALESCE(v_new_promised_at, v_order.promised_at)
        )
    );

    RETURN jsonb_build_object(
        'success',                  true,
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

REVOKE ALL ON FUNCTION public.transition_restaurant_order(VARCHAR, VARCHAR, UUID, INTEGER, TEXT, VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transition_restaurant_order(VARCHAR, VARCHAR, UUID, INTEGER, TEXT, VARCHAR) TO authenticated, service_role;

-- 3. Order Reminders table
CREATE TABLE IF NOT EXISTS public.order_reminders (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id        VARCHAR(80) NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    restaurant_id   VARCHAR(80) NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
    branch_id       VARCHAR(80),
    customer_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    reminder_number INTEGER NOT NULL CHECK (reminder_number BETWEEN 1 AND 3),
    stage           VARCHAR(20) NOT NULL CHECK (stage IN ('WAITING_ACCEPT', 'COOKING_LATE')),
    reply_code      VARCHAR(40) CHECK (reply_code IS NULL OR reply_code IN ('COOKING_5_MIN', 'READY_COMING_NOW', 'SORRY_SMALL_DELAY')),
    replied_by      UUID REFERENCES auth.users(id),
    replied_at      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_order_reminders_order ON public.order_reminders(order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_reminders_restaurant ON public.order_reminders(restaurant_id, created_at DESC);

ALTER TABLE public.order_reminders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Customers read own order reminders" ON public.order_reminders;
CREATE POLICY "Customers read own order reminders"
    ON public.order_reminders FOR SELECT
    USING (auth.uid() = customer_id);

DROP POLICY IF EXISTS "Restaurant staff and admins read order reminders" ON public.order_reminders;
CREATE POLICY "Restaurant staff and admins read order reminders"
    ON public.order_reminders FOR SELECT
    USING (
        public.is_admin(auth.uid())
        OR EXISTS (
            SELECT 1 FROM public.restaurant_members rm
            WHERE rm.restaurant_id = order_reminders.restaurant_id
              AND rm.user_id = auth.uid()
              AND rm.is_active = TRUE
        )
    );

REVOKE INSERT, UPDATE, DELETE ON public.order_reminders FROM anon, authenticated;
GRANT SELECT ON public.order_reminders TO authenticated;
GRANT ALL ON public.order_reminders TO service_role;

-- 4. RPC: remind_restaurant_secure(p_order_id)
CREATE OR REPLACE FUNCTION public.remind_restaurant_secure(p_order_id VARCHAR(80))
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_order RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_stage VARCHAR(20);
    v_count INTEGER := 0;
    v_last_at TIMESTAMPTZ := NULL;
    v_wait_since TIMESTAMPTZ;
    v_ready_target TIMESTAMPTZ;
    v_reminder_id UUID;
    v_staff RECORD;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT o.*, r.name AS restaurant_name_live
    INTO v_order
    FROM public.orders o
    JOIN public.restaurants r ON r.id = o.restaurant_id
    WHERE o.id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order % does not exist.', p_order_id;
    END IF;

    IF v_order.customer_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION '403 Forbidden: Only the customer who placed this order can remind the restaurant.';
    END IF;

    IF v_order.status = 'PENDING' THEN
        v_wait_since := COALESCE(v_order.created_at, v_now);
        IF (v_now - v_wait_since) < INTERVAL '5 minutes' THEN
            RAISE EXCEPTION 'REMIND_TOO_EARLY: You can remind the restaurant after 5 minutes of waiting.';
        END IF;
        v_stage := 'WAITING_ACCEPT';
    ELSIF v_order.status IN ('ACCEPTED', 'PREPARING') THEN
        v_ready_target := COALESCE(v_order.estimated_ready_at, v_order.promised_at);
        IF v_ready_target IS NULL OR v_now < v_ready_target THEN
            RAISE EXCEPTION 'REMIND_TOO_EARLY: You can remind the restaurant once the promised ready time has passed.';
        END IF;
        v_stage := 'COOKING_LATE';
    ELSE
        RAISE EXCEPTION 'REMIND_NOT_ELIGIBLE: Reminders are only available while waiting for acceptance or cooking.';
    END IF;

    SELECT COUNT(*)::INTEGER, MAX(created_at)
    INTO v_count, v_last_at
    FROM public.order_reminders
    WHERE order_id = p_order_id;

    IF v_count >= 3 THEN
        RAISE EXCEPTION 'REMIND_LIMIT_REACHED: Maximum of 3 reminders per order reached.';
    END IF;

    IF v_last_at IS NOT NULL AND (v_now - v_last_at) < INTERVAL '5 minutes' THEN
        RAISE EXCEPTION 'REMIND_COOLDOWN: Please wait at least 5 minutes between reminders (% seconds remaining).',
            CEIL(EXTRACT(EPOCH FROM (INTERVAL '5 minutes' - (v_now - v_last_at))))::INTEGER;
    END IF;

    v_count := v_count + 1;

    INSERT INTO public.order_reminders (
        order_id, restaurant_id, branch_id, customer_id, reminder_number, stage, created_at
    ) VALUES (
        p_order_id, v_order.restaurant_id, v_order.branch_id, v_uid, v_count, v_stage, v_now
    ) RETURNING id INTO v_reminder_id;

    UPDATE public.orders
    SET reminder_count = v_count,
        last_reminded_at = v_now,
        updated_at = v_now
    WHERE id = p_order_id;

    INSERT INTO public.order_operational_events (
        order_id, restaurant_id, branch_id, event_type,
        actor_user_id, actor_role, reason_code, event_details, created_at
    ) VALUES (
        p_order_id, v_order.restaurant_id, v_order.branch_id,
        'CUSTOMER_REMINDER', v_uid, 'CUSTOMER', v_stage,
        jsonb_build_object('reminder_id', v_reminder_id, 'reminder_number', v_count, 'stage', v_stage),
        v_now
    );

    -- Notify active restaurant staff (owner, manager, chef) via notification_event_outbox
    FOR v_staff IN
        SELECT DISTINCT rm.user_id, COALESCE(NULLIF(lower(p.language), ''), 'sw') AS lang
        FROM public.restaurant_members rm
        JOIN public.profiles p ON p.id = rm.user_id
        WHERE rm.restaurant_id = v_order.restaurant_id
          AND rm.is_active = TRUE
          AND rm.role IN ('OWNER', 'MANAGER', 'CHEF')
    LOOP
        INSERT INTO public.notification_event_outbox (
            event_type, recipient_user_id, title, body, data, dedupe_key
        ) VALUES (
            'ORDER_REMINDER',
            v_staff.user_id,
            CASE WHEN v_staff.lang = 'sw' THEN 'Mteja anakumbusha oda #' || v_order.order_number ELSE 'Customer reminded order #' || v_order.order_number END,
            CASE WHEN v_staff.lang = 'sw'
                THEN 'Mteja amekumbusha (mara ' || v_count || ') kuhusu oda #' || v_order.order_number || '. Tafadhali jibu au sasisha hali.'
                ELSE 'Customer reminded (x' || v_count || ') about order #' || v_order.order_number || '. Please reply or update status.'
            END,
            jsonb_build_object('order_id', p_order_id, 'reminder_count', v_count, 'stage', v_stage),
            'order_reminder:' || p_order_id || ':' || v_count || ':' || v_staff.user_id
        ) ON CONFLICT (dedupe_key) DO NOTHING;
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'reminder_id', v_reminder_id,
        'order_id', p_order_id,
        'reminder_count', v_count,
        'remaining_reminders', GREATEST(0, 3 - v_count),
        'stage', v_stage,
        'reminded_at', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION public.remind_restaurant_secure(VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.remind_restaurant_secure(VARCHAR) TO authenticated, service_role;

-- 5. RPC: reply_to_order_reminder_secure(p_order_id, p_reply_code)
CREATE OR REPLACE FUNCTION public.reply_to_order_reminder_secure(
    p_order_id   VARCHAR(80),
    p_reply_code VARCHAR(40)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_code VARCHAR(40) := upper(trim(COALESCE(p_reply_code, '')));
    v_order RECORD;
    v_is_staff BOOLEAN := FALSE;
    v_customer_lang TEXT := 'sw';
    v_reply_text TEXT;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_latest_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF v_code NOT IN ('COOKING_5_MIN', 'READY_COMING_NOW', 'SORRY_SMALL_DELAY') THEN
        RAISE EXCEPTION '400 Bad Request: Invalid reply code %.', p_reply_code;
    END IF;

    SELECT o.*, r.name AS restaurant_name_live, r.owner_user_id
    INTO v_order
    FROM public.orders o
    JOIN public.restaurants r ON r.id = o.restaurant_id
    WHERE o.id = p_order_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order % does not exist.', p_order_id;
    END IF;

    v_is_staff := public.is_admin(v_uid)
        OR v_order.owner_user_id = v_uid
        OR EXISTS (
            SELECT 1 FROM public.restaurant_members rm
            WHERE rm.restaurant_id = v_order.restaurant_id
              AND rm.user_id = v_uid
              AND rm.is_active = TRUE
              AND rm.role IN ('OWNER', 'MANAGER', 'CHEF')
        );

    IF NOT v_is_staff THEN
        RAISE EXCEPTION '403 Forbidden: Only restaurant staff can reply to customer reminders.';
    END IF;

    SELECT id INTO v_latest_id
    FROM public.order_reminders
    WHERE order_id = p_order_id
    ORDER BY created_at DESC
    LIMIT 1;

    IF v_latest_id IS NOT NULL THEN
        UPDATE public.order_reminders
        SET reply_code = v_code,
            replied_by = v_uid,
            replied_at = v_now
        WHERE id = v_latest_id;
    END IF;

    SELECT COALESCE(NULLIF(lower(language), ''), 'sw')
    INTO v_customer_lang
    FROM public.profiles
    WHERE id = v_order.customer_id;

    v_reply_text := CASE v_code
        WHEN 'COOKING_5_MIN' THEN
            CASE WHEN v_customer_lang = 'sw' THEN 'Inapikwa, kama dakika 5' ELSE 'Cooking, about 5 minutes' END
        WHEN 'READY_COMING_NOW' THEN
            CASE WHEN v_customer_lang = 'sw' THEN 'Tayari, inakuja sasa' ELSE 'Ready, coming now' END
        ELSE
            CASE WHEN v_customer_lang = 'sw' THEN 'Samahani, ucheleweshaji mdogo' ELSE 'Sorry, small delay' END
    END;

    IF v_order.customer_id IS NOT NULL THEN
        INSERT INTO public.notification_event_outbox (
            event_type, recipient_user_id, title, body, data, dedupe_key
        ) VALUES (
            'ORDER_REMINDER_REPLY',
            v_order.customer_id,
            COALESCE(v_order.restaurant_name_live, 'MloHub'),
            v_reply_text,
            jsonb_build_object('order_id', p_order_id, 'reply_code', v_code),
            'order_reminder_reply:' || p_order_id || ':' || COALESCE(v_latest_id::TEXT, 'direct') || ':' || v_code
        ) ON CONFLICT (dedupe_key) DO NOTHING;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'order_id', p_order_id,
        'reply_code', v_code,
        'replied_at', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION public.reply_to_order_reminder_secure(VARCHAR, VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reply_to_order_reminder_secure(VARCHAR, VARCHAR) TO authenticated, service_role;
