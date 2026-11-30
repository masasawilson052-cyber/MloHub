-- ============================================================================
-- MLOHUB NOTIFICATION SYSTEM: SMS, PUSH, CANCELLATION SOURCE & LIFECYCLE EVENTS
-- ============================================================================
-- 1. Orders cancellation_source tracking & write guards
-- 2. Authoritative RPCs (transition_restaurant_order, cancel_customer_order_secure)
-- 3. Trigger trg_emit_order_notification_event for OUT_FOR_DELIVERY & REJECTED
-- 4. Notification templates for new lifecycle events
-- 5. Push tokens storage, RLS, and secure registration RPCs
-- 6. SMS logs indexed order_id and dedupe_key
-- 7. Scheduled outbox cron job via pg_cron + pg_net + vault
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. ORDERS CANCELLATION_SOURCE COLUMN & COMPATIBILITY VIEWS
-- ----------------------------------------------------------------------------
ALTER TABLE public.orders 
ADD COLUMN IF NOT EXISTS cancellation_source VARCHAR(20) 
CHECK (cancellation_source IN ('CUSTOMER', 'RESTAURANT', 'ADMIN', 'SYSTEM'));

ALTER TABLE public.restaurants
ADD COLUMN IF NOT EXISTS owner_user_id UUID GENERATED ALWAYS AS (owner_id) STORED;

ALTER TABLE public.menu_items 
ADD COLUMN IF NOT EXISTS item_name TEXT GENERATED ALWAYS AS (name_en) STORED,
ADD COLUMN IF NOT EXISTS stock_status public.item_stock_status_enum DEFAULT 'IN_STOCK',
ADD COLUMN IF NOT EXISTS unavailable_until TIMESTAMPTZ DEFAULT NULL,
ADD COLUMN IF NOT EXISTS daypart_start TIME DEFAULT NULL,
ADD COLUMN IF NOT EXISTS daypart_end TIME DEFAULT NULL;

CREATE OR REPLACE VIEW public.branch_menu_item_overrides AS
SELECT
    id,
    branch_id,
    menu_item_id,
    price_tzs,
    NULL::TEXT AS item_name,
    is_available,
    NULL::BOOLEAN AS is_archived,
    stock_status::public.item_stock_status_enum AS stock_status,
    unavailable_until,
    updated_at
FROM public.branch_menu_items;

GRANT SELECT ON public.branch_menu_item_overrides TO authenticated, anon, service_role;

-- ----------------------------------------------------------------------------
-- 2. AUTHORITATIVE RPC: transition_restaurant_order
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
BEGIN
    -- 1. Authentication check
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;
    IF p_actor_user_id IS NOT NULL AND p_actor_user_id IS DISTINCT FROM v_actor THEN
        RAISE EXCEPTION '403 Forbidden: Actor identity must match the authenticated user.';
    END IF;

    -- 2. Lock target order & resolve restaurant owner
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

    -- 3. Check Platform Administrator status
    SELECT EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = v_actor
          AND (role IN ('ADMIN', 'SUPER_ADMIN') OR roles && ARRAY['ADMIN'::public.user_role_enum, 'SUPER_ADMIN'::public.user_role_enum])
    ) INTO v_is_admin;

    -- 4. Check Restaurant Membership Role
    SELECT rm.role::TEXT INTO v_actor_role
    FROM public.restaurant_members rm
    WHERE rm.restaurant_id = v_order.restaurant_id
      AND rm.user_id = v_actor
      AND rm.is_active = TRUE;

    IF v_actor = v_order.owner_user_id THEN
        v_actor_role := 'OWNER';
    END IF;

    -- 5. Role-Aware Authorization Enforcement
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

    -- 6. Terminal State Guards
    IF v_order.status = 'COMPLETED' THEN
        RAISE EXCEPTION '400 Bad Request: Order % is already COMPLETED.', p_order_id;
    END IF;
    IF v_order.status = 'CANCELLED' THEN
        RAISE EXCEPTION '400 Bad Request: Order % is already CANCELLED.', p_order_id;
    END IF;

    -- 7. Legal State Machine Transitions (Fulfillment-Aware)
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

    -- 8. PAYMENT GATE: PENDING -> ACCEPTED requires payment status = 'SUCCESS'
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

    -- 9. CANCELLATION REFUND GATE: if paid, atomically ensure refund request
    IF p_next_status IN ('CANCELLED', 'REJECTED') THEN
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

    -- 10. Compute ETA and Promised Times (FIRST TIME ACCEPTED ONLY)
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
            -- Takeaway and Dine-In promised time equals ready time
            v_new_promised_at := v_new_estimated_ready_at;
        END IF;
    END IF;

    -- 11. Apply Order Status, Timestamp & Cancellation Source Updates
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
            THEN (CASE WHEN v_actor IS NULL THEN 'SYSTEM' WHEN v_is_admin THEN 'ADMIN' ELSE 'RESTAURANT' END)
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

    -- 12. Record Operational Timeline Event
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

    -- 13. Record Authoritative Audit Log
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
-- 3. AUTHORITATIVE RPC: cancel_customer_order_secure
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_customer_order_secure(
    p_order_id VARCHAR(80),
    p_cancellation_reason TEXT DEFAULT 'Cancelled by customer'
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
    v_payment RECORD;
    v_refund RECORD;
    v_refund_id UUID := NULL;
    v_refund_key TEXT;
    v_refund_status TEXT;
BEGIN
    -- 1. Authentication check
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required to cancel order.';
    END IF;

    -- 2. Reject suspended or inactive customers
    IF NOT public.is_active_profile(v_actor) THEN
        RAISE EXCEPTION '403 Forbidden: Customer profile is inactive or suspended.';
    END IF;

    -- 3. Check admin role
    SELECT EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = v_actor
          AND (role IN ('ADMIN', 'SUPER_ADMIN') OR roles && ARRAY['ADMIN'::public.user_role_enum, 'SUPER_ADMIN'::public.user_role_enum])
    ) INTO v_is_admin;

    -- 4. Lock order row
    SELECT * INTO v_order
    FROM public.orders
    WHERE id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order % does not exist.', p_order_id;
    END IF;

    -- 5. Customer authorization check
    IF NOT v_is_admin AND v_order.user_id != v_actor THEN
        RAISE EXCEPTION '403 Forbidden: You can only cancel your own orders.';
    END IF;

    -- 6. Self-service cancellation is strictly allowed only when order is PENDING
    IF v_order.status != 'PENDING' AND NOT v_is_admin THEN
        IF v_order.status = 'CANCELLED' THEN
            RETURN jsonb_build_object(
                'success', TRUE,
                'status', 'CANCELLED',
                'order_id', p_order_id,
                'message', 'Order is already cancelled.'
            );
        ELSIF v_order.status IN ('ACCEPTED', 'PREPARING') THEN
            RAISE EXCEPTION '400 Bad Request: Order has already been accepted by the kitchen. Please contact the restaurant or customer support.';
        ELSE
            RAISE EXCEPTION '400 Bad Request: Order is currently % and cannot be cancelled automatically.', v_order.status;
        END IF;
    END IF;

    -- 7. Look for successful payment ONLY
    SELECT * INTO v_payment
    FROM public.payments
    WHERE order_id = p_order_id
      AND status = 'SUCCESS'
    ORDER BY paid_at DESC NULLS LAST, created_at DESC
    LIMIT 1
    FOR UPDATE;

    -- 8. If successful payment exists, create canonical refund request FAIL-CLOSED
    IF FOUND THEN
        v_refund_key := 'customer_cancel_' || p_order_id || '_' || v_payment.id;

        SELECT id, status INTO v_refund
        FROM public.refund_requests
        WHERE idempotency_key = v_refund_key
        FOR UPDATE;

        IF FOUND THEN
            v_refund_id := v_refund.id;
        ELSE
            INSERT INTO public.refund_requests (
                payment_id,
                order_id,
                customer_user_id,
                restaurant_id,
                requested_amount_tzs,
                reason_code,
                reason_detail,
                status,
                requested_by,
                idempotency_key,
                affected_items
            ) VALUES (
                v_payment.id,
                p_order_id,
                v_order.user_id,
                v_order.restaurant_id,
                v_payment.amount_tzs,
                'CUSTOMER_CANCELLED',
                COALESCE(NULLIF(trim(p_cancellation_reason), ''), 'Customer cancelled pending order'),
                'REQUESTED',
                v_actor,
                v_refund_key,
                '[]'::jsonb
            )
            RETURNING id INTO v_refund_id;

            IF v_refund_id IS NULL THEN
                RAISE EXCEPTION '500 Internal Error: Failed to generate refund request for paid order %. Cancellation aborted.', p_order_id;
            END IF;
        END IF;
    END IF;

    -- 9. Cancel the order atomically in the same transaction
    UPDATE public.orders
    SET status = 'CANCELLED',
        cancelled_at = clock_timestamp(),
        cancellation_source = 'CUSTOMER',
        cancellation_reason = COALESCE(p_cancellation_reason, 'Cancelled by customer'),
        updated_at = clock_timestamp()
    WHERE id = p_order_id;

    -- 10. Write append-only operational timeline event
    INSERT INTO public.order_operational_events (
        order_id, restaurant_id, branch_id, event_type,
        actor_user_id, actor_role, reason_code, event_details, created_at
    ) VALUES (
        p_order_id, v_order.restaurant_id, v_order.branch_id,
        'ORDER_CANCELLED', v_actor,
        CASE WHEN v_is_admin THEN 'ADMIN' ELSE 'CUSTOMER' END,
        'CUSTOMER_REQUESTED',
        jsonb_build_object(
            'cancellation_reason', p_cancellation_reason,
            'refund_request_id', v_refund_id,
            'payment_refunded', (v_refund_id IS NOT NULL)
        ),
        clock_timestamp()
    );

    -- 11. Authoritative Audit log
    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_actor,
        'CUSTOMER_CANCEL_ORDER',
        'ORDER',
        p_order_id,
        jsonb_build_object(
            'reason', p_cancellation_reason,
            'refund_request_id', v_refund_id,
            'cancelled_by', v_actor,
            'had_paid_payment', (v_payment.id IS NOT NULL)
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'order_id', p_order_id,
        'status', 'CANCELLED',
        'cancelled_at', clock_timestamp(),
        'refund_request_id', v_refund_id
    );
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_customer_order_secure(VARCHAR, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_customer_order_secure(VARCHAR, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. UPDATE DIRECT WRITE IMMUTABILITY GUARD ON ORDERS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_guard_orders_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF CURRENT_USER IN ('postgres', 'supabase_admin', 'service_role') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION '403 Forbidden: Direct insertion into orders is strictly prohibited. Orders must be placed via create_order_secure RPC.';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF (NEW.total_tzs IS DISTINCT FROM OLD.total_tzs OR
        NEW.subtotal_tzs IS DISTINCT FROM OLD.subtotal_tzs OR
        NEW.service_fee_tzs IS DISTINCT FROM OLD.service_fee_tzs OR
        NEW.delivery_fee_tzs IS DISTINCT FROM OLD.delivery_fee_tzs OR
        NEW.payment_status IS DISTINCT FROM OLD.payment_status OR
        NEW.status IS DISTINCT FROM OLD.status OR
        NEW.cancellation_source IS DISTINCT FROM OLD.cancellation_source OR
        NEW.dining_option IS DISTINCT FROM OLD.dining_option OR
        NEW.branch_id IS DISTINCT FROM OLD.branch_id OR
        NEW.user_id IS DISTINCT FROM OLD.user_id OR
        NEW.restaurant_id IS DISTINCT FROM OLD.restaurant_id) THEN
      RAISE EXCEPTION '403 Forbidden: Direct updates to order core fields (pricing, status, fulfillment, ownership, cancellation) are strictly prohibited.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. RECREATE trg_emit_order_notification_event
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_emit_order_notification_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_evt notification_event_type_enum;
    v_is_new_paid BOOLEAN := FALSE;
BEGIN
    -- Check if payment just became SUCCESS
    IF NEW.payment_status = 'SUCCESS' AND (TG_OP = 'INSERT' OR OLD.payment_status IS DISTINCT FROM 'SUCCESS') THEN
        v_is_new_paid := TRUE;
    END IF;

    IF TG_OP = 'INSERT' THEN
        v_evt := 'ORDER_CREATED';
    ELSIF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status THEN
        CASE NEW.status
            WHEN 'ACCEPTED' THEN v_evt := 'ORDER_ACCEPTED';
            WHEN 'PREPARING' THEN v_evt := 'ORDER_PREPARING';
            WHEN 'READY' THEN v_evt := 'ORDER_READY';
            WHEN 'OUT_FOR_DELIVERY' THEN v_evt := 'ORDER_OUT_FOR_DELIVERY';
            WHEN 'COMPLETED' THEN v_evt := 'ORDER_COMPLETED';
            WHEN 'CANCELLED' THEN
                IF NEW.cancellation_source = 'RESTAURANT' AND OLD.status = 'PENDING' THEN
                    v_evt := 'ORDER_REJECTED';
                ELSE
                    v_evt := 'ORDER_CANCELLED';
                END IF;
            ELSE v_evt := NULL;
        END CASE;
    END IF;

    -- Standard lifecycle event
    IF v_evt IS NOT NULL THEN
        PERFORM public.emit_notification_event(
            p_event_type := v_evt,
            p_aggregate_type := 'ORDER',
            p_aggregate_id := NEW.id,
            p_payload := jsonb_build_object(
                'order_id', NEW.id,
                'order_number', NEW.order_number,
                'user_id', NEW.user_id,
                'restaurant_id', NEW.restaurant_id,
                'status', NEW.status,
                'cancellation_source', NEW.cancellation_source,
                'cancellation_reason', NEW.cancellation_reason,
                'total_tzs', NEW.total_tzs
            ),
            p_priority := CASE WHEN v_evt IN ('ORDER_CREATED', 'ORDER_READY', 'ORDER_CANCELLED', 'ORDER_OUT_FOR_DELIVERY', 'ORDER_REJECTED') THEN 'HIGH'::notification_priority_enum ELSE 'NORMAL'::notification_priority_enum END,
            p_communication_class := 'TRANSACTIONAL'::communication_class_enum
        );
    END IF;

    -- Canonical Restaurant New Paid Order Event
    IF v_is_new_paid THEN
        PERFORM public.emit_notification_event(
            p_event_type := 'RESTAURANT_NEW_PAID_ORDER'::notification_event_type_enum,
            p_aggregate_type := 'ORDER',
            p_aggregate_id := NEW.id,
            p_payload := jsonb_build_object(
                'order_id', NEW.id,
                'order_number', NEW.order_number,
                'restaurant_id', NEW.restaurant_id,
                'branch_id', NEW.branch_id,
                'total_tzs', NEW.total_tzs
            ),
            p_priority := 'HIGH'::notification_priority_enum,
            p_communication_class := 'TRANSACTIONAL'::communication_class_enum
        );
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_notification_event ON public.orders;
CREATE TRIGGER trg_orders_notification_event
    AFTER INSERT OR UPDATE OF status, payment_status ON public.orders
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_emit_order_notification_event();

-- ----------------------------------------------------------------------------
-- 6. NOTIFICATION TEMPLATES SEED (ORDER_OUT_FOR_DELIVERY & ORDER_REJECTED)
-- ----------------------------------------------------------------------------
INSERT INTO public.notification_templates (event_type, channel, locale, title_template, body_template, allowlisted_keys, is_active)
VALUES
-- In-App (English)
('ORDER_OUT_FOR_DELIVERY', 'IN_APP', 'en', 'Order on the way: #{{order_number}}', 'Your order #{{order_number}} is on the way!', ARRAY['order_number'], TRUE),
('ORDER_REJECTED', 'IN_APP', 'en', 'Order not accepted: #{{order_number}}', 'The restaurant was unable to accept order #{{order_number}}. Please check app for refund details.', ARRAY['order_number'], TRUE),

-- In-App (Swahili)
('ORDER_OUT_FOR_DELIVERY', 'IN_APP', 'sw', 'Oda iko njiani: #{{order_number}}', 'Oda yako #{{order_number}} iko njiani kuelekea kwako!', ARRAY['order_number'], TRUE),
('ORDER_REJECTED', 'IN_APP', 'sw', 'Oda haikukubaliwa: #{{order_number}}', 'Mgahawa haukuweza kupokea oda #{{order_number}}. Tafadhali angalia marejesho kwenye programu.', ARRAY['order_number'], TRUE),

-- Push (English)
('ORDER_OUT_FOR_DELIVERY', 'PUSH', 'en', 'Order on the way! #{{order_number}}', 'Your order #{{order_number}} is on the way!', ARRAY['order_number'], TRUE),
('ORDER_REJECTED', 'PUSH', 'en', 'Order update: #{{order_number}}', 'The restaurant was unable to accept your order. Tap for details.', ARRAY['order_number'], TRUE),

-- Push (Swahili)
('ORDER_OUT_FOR_DELIVERY', 'PUSH', 'sw', 'Oda iko njiani! #{{order_number}}', 'Oda yako #{{order_number}} iko njiani kuelekea kwako!', ARRAY['order_number'], TRUE),
('ORDER_REJECTED', 'PUSH', 'sw', 'Taarifa ya oda: #{{order_number}}', 'Mgahawa haukuweza kupokea oda yako. Gusa kuona maelezo.', ARRAY['order_number'], TRUE),

-- SMS (English)
('ORDER_OUT_FOR_DELIVERY', 'SMS', 'en', 'MloHub: Order #{{order_number}} is on the way to you! Track: {{tracking_link}}', 'MloHub: Order #{{order_number}} is on the way to you! Track: {{tracking_link}}', ARRAY['order_number', 'tracking_link'], TRUE),
('ORDER_REJECTED', 'SMS', 'en', 'MloHub: Order #{{order_number}} could not be accepted. Track: {{tracking_link}}', 'MloHub: Order #{{order_number}} could not be accepted. Track: {{tracking_link}}', ARRAY['order_number', 'tracking_link'], TRUE),

-- SMS (Swahili)
('ORDER_OUT_FOR_DELIVERY', 'SMS', 'sw', 'MloHub: Agizo #{{order_number}} liko njiani kuelekea kwako! Fuatilia: {{tracking_link}}', 'MloHub: Agizo #{{order_number}} liko njiani kuelekea kwako! Fuatilia: {{tracking_link}}', ARRAY['order_number', 'tracking_link'], TRUE),
('ORDER_REJECTED', 'SMS', 'sw', 'MloHub: Agizo #{{order_number}} halikukubaliwa na mgahawa. Fuatilia: {{tracking_link}}', 'MloHub: Agizo #{{order_number}} halikukubaliwa na mgahawa. Fuatilia: {{tracking_link}}', ARRAY['order_number', 'tracking_link'], TRUE)
ON CONFLICT (event_type, channel, locale) DO UPDATE
SET title_template = EXCLUDED.title_template,
    body_template = EXCLUDED.body_template,
    allowlisted_keys = EXCLUDED.allowlisted_keys,
    is_active = TRUE;

-- ----------------------------------------------------------------------------
-- 7. PUSH TOKENS TABLE & SECURITY DEFINER REGISTRATION
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.push_tokens (
    id VARCHAR(80) PRIMARY KEY DEFAULT 'ptok_' || substr(md5(random()::text), 1, 16),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    expo_token VARCHAR(255) UNIQUE NOT NULL,
    platform VARCHAR(20) NOT NULL CHECK (platform IN ('android', 'ios')),
    device_name VARCHAR(120),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_push_tokens_user_active 
    ON public.push_tokens(user_id) WHERE revoked_at IS NULL;

ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own push tokens" ON public.push_tokens;
CREATE POLICY "Users can view own push tokens" ON public.push_tokens
    FOR SELECT TO authenticated
    USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.register_push_token(
    p_token VARCHAR(255),
    p_platform VARCHAR(20),
    p_device_name VARCHAR(120) DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID := auth.uid();
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required to register push token.';
    END IF;

    IF p_platform NOT IN ('android', 'ios') THEN
        RAISE EXCEPTION '400 Bad Request: Platform must be android or ios.';
    END IF;

    IF p_token IS NULL OR length(trim(p_token)) < 10 THEN
        RAISE EXCEPTION '400 Bad Request: Invalid push token.';
    END IF;

    INSERT INTO public.push_tokens (
        user_id,
        expo_token,
        platform,
        device_name,
        last_seen_at,
        revoked_at
    ) VALUES (
        v_user_id,
        p_token,
        p_platform,
        p_device_name,
        clock_timestamp(),
        NULL
    )
    ON CONFLICT (expo_token) DO UPDATE
    SET user_id = v_user_id,
        platform = EXCLUDED.platform,
        device_name = COALESCE(EXCLUDED.device_name, push_tokens.device_name),
        last_seen_at = clock_timestamp(),
        revoked_at = NULL;

    RETURN jsonb_build_object('success', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_push_token(
    p_token VARCHAR(255)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID := auth.uid();
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required to revoke push token.';
    END IF;

    UPDATE public.push_tokens
    SET revoked_at = clock_timestamp()
    WHERE expo_token = p_token
      AND user_id = v_user_id;

    RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE ALL ON FUNCTION public.register_push_token(VARCHAR, VARCHAR, VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_push_token(VARCHAR, VARCHAR, VARCHAR) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.revoke_push_token(VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.revoke_push_token(VARCHAR) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 8. SMS LOGS & NOTIFICATIONS INDEXED KEYS & DEDUPE CONSTRAINTS
-- ----------------------------------------------------------------------------
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS uq_notifications_user_dedupe;
ALTER TABLE public.notifications ADD CONSTRAINT uq_notifications_user_dedupe UNIQUE (user_id, dedupe_key);

ALTER TABLE public.sms_logs ADD COLUMN IF NOT EXISTS order_id VARCHAR(80);
CREATE INDEX IF NOT EXISTS idx_sms_logs_order_id ON public.sms_logs(order_id);

ALTER TABLE public.sms_logs ADD COLUMN IF NOT EXISTS dedupe_key VARCHAR(180);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sms_logs_dedupe_key ON public.sms_logs(dedupe_key) WHERE dedupe_key IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 9. OUTBOX CRON RUNNER VIA PG_CRON + PG_NET + VAULT SECRETS
-- ----------------------------------------------------------------------------
-- Note: Secrets are read at RUNTIME when the cron job fires, never stored in migration text.
-- If the vault secret is not yet created, the job cleanly no-ops.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule('process-notification-outbox') 
    WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-notification-outbox');

    PERFORM cron.schedule(
      'process-notification-outbox',
      '* * * * *',
      $job$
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
      $job$
    );
  END IF;
END $$;
