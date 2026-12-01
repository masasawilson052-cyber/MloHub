-- Migration: 20261201000003_cancel_payout_and_ledger_reversal.sql
-- Description:
--   1. Set refund_requests.responsibility from orders.cancellation_source:
--        CUSTOMER / SYSTEM / ADMIN -> PLATFORM
--        RESTAURANT                -> RESTAURANT
--      in cancel_customer_order_secure, request_refund_restaurant_cancel_secure,
--      and transition_restaurant_order (sets orders.cancellation_source before refund call).
--   2. Update get_restaurant_financial_summary to exclude CANCELLED orders from
--      both order_financial_snapshots and refund_requests deductions.
--   3. Update finalize_refund_provider_result to reverse exact capture ledger rows
--      on CANCELLED orders ONLY when refund equals captured amount and no earlier
--      refund exists for that payment (otherwise keep existing logic and open
--      payment_review_cases with reason 'CANCELLED_ORDER_PARTIAL_REFUND').

-- ----------------------------------------------------------------------------
-- 1. RECREATE: public.request_refund_restaurant_cancel_secure (from 20260924000001)
--    Derives responsibility strictly from orders.cancellation_source:
--      RESTAURANT -> RESTAURANT; CUSTOMER / SYSTEM / ADMIN -> PLATFORM
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_refund_restaurant_cancel_secure(
    p_order_id            VARCHAR(80),
    p_actor_user_id       UUID,
    p_reason_detail       TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_payment RECORD;
    v_refund RECORD;
    v_refund_status TEXT;
    v_key TEXT := 'auto_refund_cancel_' || p_order_id;
    v_refund_id UUID;
    v_cancellation_source VARCHAR(20);
    v_responsibility public.refund_responsibility_enum;
    v_reason_code VARCHAR(50);
BEGIN
    IF (auth.role() IS DISTINCT FROM 'service_role')
       AND (auth.uid() IS NULL OR (p_actor_user_id IS NOT NULL AND p_actor_user_id IS DISTINCT FROM auth.uid())) THEN
        RAISE EXCEPTION '403 Forbidden: This refund helper requires authenticated execution.';
    END IF;

    -- Derive responsibility strictly from orders.cancellation_source
    SELECT cancellation_source
    INTO v_cancellation_source
    FROM public.orders
    WHERE id = p_order_id;

    v_responsibility := CASE
        WHEN v_cancellation_source = 'RESTAURANT' THEN 'RESTAURANT'::public.refund_responsibility_enum
        ELSE 'PLATFORM'::public.refund_responsibility_enum
    END;

    v_reason_code := CASE
        WHEN v_cancellation_source = 'RESTAURANT' THEN 'RESTAURANT_CANCELLED'
        WHEN v_cancellation_source = 'ADMIN' THEN 'ADMIN_CANCELLED'
        WHEN v_cancellation_source = 'SYSTEM' THEN 'SYSTEM_AUTO_CANCELLED'
        ELSE 'CUSTOMER_CANCELLED'
    END;

    -- Strict query: payments.status must be canonical SUCCESS only
    SELECT p.id, p.amount_tzs, p.user_id, p.restaurant_id
    INTO v_payment
    FROM public.payments p
    WHERE p.order_id = p_order_id
      AND p.status = 'SUCCESS'
    ORDER BY p.paid_at DESC NULLS LAST, p.created_at ASC
    LIMIT 1
    FOR SHARE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', true, 'refunded', false);
    END IF;

    -- Check if refund request already exists for this order
    SELECT id, status INTO v_refund
    FROM public.refund_requests
    WHERE idempotency_key = v_key
    FOR UPDATE;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'success', true,
            'refunded', true,
            'refund_request_id', v_refund.id,
            'status', v_refund.status,
            'idempotent', true
        );
    END IF;

    -- Insert canonical refund request with fail-closed semantics
    INSERT INTO public.refund_requests (
        payment_id, order_id, customer_user_id, restaurant_id,
        requested_amount_tzs, reason_code, reason_detail, responsibility, status,
        requested_by, idempotency_key, affected_items
    ) VALUES (
        v_payment.id, p_order_id, v_payment.user_id, v_payment.restaurant_id,
        v_payment.amount_tzs, v_reason_code,
        COALESCE(NULLIF(trim(p_reason_detail), ''), 'Order cancelled by restaurant'),
        v_responsibility,
        'REQUESTED', COALESCE(p_actor_user_id, v_payment.user_id), v_key, '[]'::jsonb
    )
    RETURNING id, status INTO v_refund_id, v_refund_status;

    RETURN jsonb_build_object(
        'success', true,
        'refunded', true,
        'refund_request_id', v_refund_id,
        'status', v_refund_status,
        'idempotent', false
    );
EXCEPTION WHEN unique_violation THEN
    SELECT id, status INTO v_refund
    FROM public.refund_requests
    WHERE idempotency_key = v_key;
    RETURN jsonb_build_object(
        'success', true,
        'refunded', true,
        'refund_request_id', v_refund.id,
        'status', v_refund.status,
        'idempotent', true
    );
END;
$$;

REVOKE ALL ON FUNCTION public.request_refund_restaurant_cancel_secure(VARCHAR, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_refund_restaurant_cancel_secure(VARCHAR, UUID, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. RECREATE: public.transition_restaurant_order (from 20261130000003)
--    Sets orders.cancellation_source right before calling
--    request_refund_restaurant_cancel_secure so responsibility uses
--    orders.cancellation_source (ADMIN/SYSTEM -> PLATFORM, RESTAURANT -> RESTAURANT).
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

    -- 9. CANCELLATION REFUND GATE: set cancellation_source first, then atomically ensure refund request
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
-- 3. RECREATE: public.cancel_customer_order_secure (from 20261130000005)
--    Sets cancellation_source (CUSTOMER / ADMIN) and responsibility = PLATFORM.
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
    v_refund_status TEXT := NULL;
    v_refund_key TEXT;
    v_cancellation_source VARCHAR(20);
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

    v_cancellation_source := CASE WHEN v_is_admin THEN 'ADMIN' ELSE 'CUSTOMER' END;

    -- 7. Look for successful payment ONLY
    SELECT * INTO v_payment
    FROM public.payments
    WHERE order_id = p_order_id
      AND status = 'SUCCESS'
    ORDER BY paid_at DESC NULLS LAST, created_at DESC
    LIMIT 1
    FOR UPDATE;

    -- 8. If successful payment exists, create canonical refund request FAIL-CLOSED
    --    Both CUSTOMER and ADMIN cancellations map to responsibility = 'PLATFORM'.
    IF FOUND THEN
        v_refund_key := 'customer_cancel_' || p_order_id || '_' || v_payment.id;

        SELECT id, status INTO v_refund
        FROM public.refund_requests
        WHERE idempotency_key = v_refund_key
        FOR UPDATE;

        IF FOUND THEN
            v_refund_id := v_refund.id;
            v_refund_status := v_refund.status::TEXT;
        ELSE
            INSERT INTO public.refund_requests (
                payment_id,
                order_id,
                customer_user_id,
                restaurant_id,
                requested_amount_tzs,
                reason_code,
                reason_detail,
                responsibility,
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
                'PLATFORM'::public.refund_responsibility_enum,
                'REQUESTED',
                v_actor,
                v_refund_key,
                '[]'::jsonb
            )
            RETURNING id, status::TEXT INTO v_refund_id, v_refund_status;

            IF v_refund_id IS NULL THEN
                RAISE EXCEPTION '500 Internal Error: Could not record cancellation refund';
            END IF;
        END IF;
    END IF;

    -- 9. Cancel the order atomically in the same transaction
    UPDATE public.orders
    SET status = 'CANCELLED',
        cancelled_at = clock_timestamp(),
        cancellation_source = v_cancellation_source,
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
            'refund_status', v_refund_status,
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
            'refund_status', v_refund_status,
            'cancelled_by', v_actor,
            'had_paid_payment', (v_payment.id IS NOT NULL)
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'order_id', p_order_id,
        'status', 'CANCELLED',
        'cancelled_at', clock_timestamp(),
        'refund_request_id', v_refund_id,
        'refund_status', v_refund_status
    );
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_customer_order_secure(VARCHAR, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_customer_order_secure(VARCHAR, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. RECREATE: public.get_restaurant_financial_summary (from 20261130000005)
--    Excludes CANCELLED orders from snapshots AND from refund deductions so a
--    cancelled order adds 0 and subtracts 0.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_restaurant_financial_summary(
    p_restaurant_id VARCHAR(80),
    p_from TIMESTAMPTZ DEFAULT NULL,
    p_to TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_is_authorized BOOLEAN := FALSE;
    v_from TIMESTAMPTZ;
    v_to TIMESTAMPTZ;
    v_gross_food BIGINT := 0;
    v_platform_comm BIGINT := 0;
    v_service_fee BIGINT := 0;
    v_delivery_share BIGINT := 0;
    v_restaurant_payable BIGINT := 0;
    v_refund_deductions BIGINT := 0;
    v_adjustments BIGINT := 0;
    v_settled_amount BIGINT := 0;
    v_pending_amount BIGINT := 0;
    v_paid_out_amount BIGINT := 0;
BEGIN
    -- 1. Authorization: service_role, platform admin, or restaurant member with finance permission
    IF auth.role() = 'service_role' THEN
        v_is_authorized := TRUE;
    ELSIF public.is_admin(auth.uid()) THEN
        v_is_authorized := TRUE;
    ELSE
        SELECT EXISTS (
            SELECT 1 FROM public.restaurant_members
            WHERE restaurant_id = p_restaurant_id
              AND user_id = auth.uid()
              AND is_active = TRUE
              AND (
                  role = 'OWNER'
                  OR (role = 'MANAGER' AND (
                      'ALL' = ANY(permissions)
                      OR 'FINANCE' = ANY(permissions)
                      OR 'MANAGE_FINANCE' = ANY(permissions)
                      OR 'VIEW_FINANCE' = ANY(permissions)
                  ))
              )
        ) INTO v_is_authorized;
    END IF;

    IF NOT v_is_authorized THEN
        RAISE EXCEPTION '403 Forbidden: Caller lacks finance permissions for restaurant "%"', p_restaurant_id;
    END IF;

    -- Defaults: from epoch (1970) to far future (2100) if unbounded
    v_from := COALESCE(p_from, '1970-01-01 00:00:00+00'::TIMESTAMPTZ);
    v_to := COALESCE(p_to, '2100-01-01 00:00:00+00'::TIMESTAMPTZ);

    -- 2. Aggregate from immutable order_financial_snapshots (exclude CANCELLED orders)
    SELECT
        COALESCE(SUM(ofs.gross_food_sales_tzs), 0),
        COALESCE(SUM(ofs.platform_commission_tzs), 0),
        COALESCE(SUM(ofs.customer_service_fee_tzs), 0),
        COALESCE(SUM(ofs.restaurant_delivery_fee_tzs), 0),
        COALESCE(SUM(ofs.restaurant_net_payable_tzs), 0)
    INTO
        v_gross_food,
        v_platform_comm,
        v_service_fee,
        v_delivery_share,
        v_restaurant_payable
    FROM public.order_financial_snapshots ofs
    JOIN public.orders o ON o.id = ofs.order_id
    WHERE ofs.restaurant_id = p_restaurant_id
      AND o.status <> 'CANCELLED'
      AND ofs.created_at >= v_from
      AND ofs.created_at <= v_to;

    -- 3. Aggregate completed/approved restaurant refunds ONLY for non-CANCELLED orders
    --    (Cancelled orders add 0 and subtract 0; Platform refunds never reduce restaurant payout)
    SELECT COALESCE(SUM(COALESCE(rr.approved_amount_tzs, rr.requested_amount_tzs)), 0)
    INTO v_refund_deductions
    FROM public.refund_requests rr
    LEFT JOIN public.orders o ON o.id = rr.order_id
    WHERE rr.restaurant_id = p_restaurant_id
      AND rr.status IN ('REFUNDED', 'APPROVED', 'PROVIDER_PROCESSING', 'PARTIALLY_REFUNDED')
      AND rr.responsibility = 'RESTAURANT'
      AND (rr.order_id IS NULL OR o.status <> 'CANCELLED')
      AND rr.requested_at >= v_from
      AND rr.requested_at <= v_to;

    -- 4. Aggregate financial adjustments
    SELECT COALESCE(SUM(fa.amount_tzs), 0)
    INTO v_adjustments
    FROM public.financial_adjustments fa
    WHERE fa.restaurant_id = p_restaurant_id
      AND fa.created_at >= v_from
      AND fa.created_at <= v_to;

    -- 5. Aggregate settlements
    SELECT
        COALESCE(SUM(ms.net_payable_tzs) FILTER (WHERE ms.status = 'PAID'), 0),
        COALESCE(SUM(ms.net_payable_tzs) FILTER (WHERE ms.status IN ('DRAFT', 'CALCULATED', 'UNDER_REVIEW', 'APPROVED', 'PAYOUT_PENDING')), 0)
    INTO
        v_settled_amount,
        v_pending_amount
    FROM public.merchant_settlements ms
    WHERE ms.restaurant_id = p_restaurant_id
      AND ms.created_at >= v_from
      AND ms.created_at <= v_to;

    -- 6. Aggregate payouts completed
    SELECT COALESCE(SUM(mp.amount_tzs) FILTER (WHERE mp.status = 'SUCCESS'), 0)
    INTO v_paid_out_amount
    FROM public.merchant_payouts mp
    WHERE mp.restaurant_id = p_restaurant_id
      AND mp.requested_at >= v_from
      AND mp.requested_at <= v_to;

    RETURN jsonb_build_object(
        'restaurant_id', p_restaurant_id,
        'from', v_from,
        'to', v_to,
        'gross_food_sales', v_gross_food,
        'platform_commission', v_platform_comm,
        'service_fee_platform_revenue', v_service_fee,
        'refund_deductions', v_refund_deductions,
        'adjustments', v_adjustments,
        'delivery_restaurant_share', v_delivery_share,
        'restaurant_payable', GREATEST(0, v_restaurant_payable - v_refund_deductions - v_adjustments),
        'settled_amount', v_settled_amount,
        'pending_amount', v_pending_amount,
        'paid_out_amount', v_paid_out_amount
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_restaurant_financial_summary(VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_restaurant_financial_summary(VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. RECREATE: public.finalize_refund_provider_result (from 20260918000003)
--    For a refund on a CANCELLED order:
--      - If refund equals captured amount AND no earlier refund exists for that
--        payment: reverse exact 3 capture rows (RESTAURANT_PAYABLE, PLATFORM_REVENUE,
--        PROVIDER_RECEIVABLE) so every account nets to 0 for that order.
--      - Otherwise: keep existing logic AND insert payment_review_cases with
--        reason 'CANCELLED_ORDER_PARTIAL_REFUND' (ON CONFLICT DO NOTHING).
--    For refunds on non-CANCELLED (e.g. COMPLETED) orders: unchanged.
--    Idempotent: running finalize twice posts nothing new.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finalize_refund_provider_result(
  p_refund_request_id UUID,
  p_provider_refund_ref TEXT,
  p_status public.refund_status_enum,
  p_failure_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_req RECORD;
  v_payment RECORD;
  v_order RECORD;
  v_snap RECORD;
  v_batch_id UUID;
  v_idem TEXT;
  v_new_total_refunded BIGINT;
  v_refund_amount BIGINT;
  v_captured_total BIGINT;
  v_platform_total BIGINT;
  v_has_earlier_refund BOOLEAN := FALSE;
  v_is_cancelled_order BOOLEAN := FALSE;
  v_has_snap BOOLEAN := FALSE;
  v_did_exact_reversal BOOLEAN := FALSE;
BEGIN
  SELECT * INTO v_req FROM public.refund_requests WHERE id = p_refund_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Refund request % not found', p_refund_request_id;
  END IF;

  IF v_req.status IN ('REFUNDED', 'PARTIALLY_REFUNDED') THEN
    RETURN jsonb_build_object('success', true, 'idempotent', true, 'message', 'Refund already completed (idempotent)');
  END IF;

  SELECT * INTO v_payment FROM public.payments WHERE id = v_req.payment_id FOR UPDATE;
  v_idem := 'refund:' || v_req.id || ':' || p_status;

  IF EXISTS (
    SELECT 1 FROM public.financial_posting_batches WHERE idempotency_key = v_idem
  ) THEN
    RETURN jsonb_build_object('success', true, 'idempotent', true, 'message', 'Refund posting batch already recorded (idempotent)');
  END IF;

  v_refund_amount := COALESCE(v_req.approved_amount_tzs, v_req.requested_amount_tzs);

  IF p_status IN ('REFUNDED', 'PARTIALLY_REFUNDED') THEN
    -- Inspect order & snapshot if linked to an order
    IF v_req.order_id IS NOT NULL THEN
      SELECT id, status, order_number INTO v_order
      FROM public.orders
      WHERE id = v_req.order_id;

      IF FOUND AND v_order.status = 'CANCELLED' THEN
        v_is_cancelled_order := TRUE;
        SELECT * INTO v_snap
        FROM public.order_financial_snapshots
        WHERE order_id = v_req.order_id;
        v_has_snap := FOUND;
      END IF;
    END IF;

    v_has_earlier_refund := (COALESCE(v_payment.refunded_amount_tzs, 0) > 0)
      OR EXISTS (
        SELECT 1 FROM public.refund_requests
        WHERE payment_id = v_payment.id
          AND id <> v_req.id
          AND status IN ('REFUNDED', 'PARTIALLY_REFUNDED')
      );

    INSERT INTO public.financial_posting_batches (
      batch_type, total_amount_tzs, is_balanced, idempotency_key
    ) VALUES (
      'REFUND_DISBURSEMENT', v_refund_amount, FALSE, v_idem
    ) RETURNING id INTO v_batch_id;

    -- Case 1: Exact full reversal for a CANCELLED order with snapshot and no earlier refunds
    IF v_is_cancelled_order AND v_has_snap THEN
      v_platform_total := COALESCE(v_snap.platform_commission_tzs, 0) + COALESCE(v_snap.customer_service_fee_tzs, 0);
      v_captured_total := COALESCE(v_snap.restaurant_net_payable_tzs, 0) + v_platform_total;

      IF v_refund_amount = v_captured_total AND NOT v_has_earlier_refund THEN
        -- Mirror finalize_payment_capture_rpc rows in exact reverse:
        --   CREDIT PROVIDER_RECEIVABLE : captured_total
        --   DEBIT  RESTAURANT_PAYABLE  : restaurant_net_payable_tzs
        --   DEBIT  PLATFORM_REVENUE    : platform_commission_tzs + customer_service_fee_tzs
        INSERT INTO public.financial_ledger_entries (
          batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
          payment_id, refund_id, amount_tzs, direction, account_type,
          reference_type, reference_id, description, idempotency_key
        ) VALUES (
          v_batch_id, 'REFUND_REVERSAL', 'ORDER', v_order.id, v_req.restaurant_id, v_req.customer_user_id,
          v_payment.id, v_req.id, v_captured_total, 'CREDIT', 'PROVIDER_RECEIVABLE',
          'PROVIDER_REFUND', p_provider_refund_ref, 'Cancelled order full refund reversal to provider', v_idem || '_credit_prov'
        );

        IF COALESCE(v_snap.restaurant_net_payable_tzs, 0) > 0 THEN
          INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
            payment_id, refund_id, amount_tzs, direction, account_type,
            reference_type, reference_id, description, idempotency_key
          ) VALUES (
            v_batch_id, 'REFUND_REVERSAL', 'ORDER', v_order.id, v_req.restaurant_id, v_req.customer_user_id,
            v_payment.id, v_req.id, v_snap.restaurant_net_payable_tzs, 'DEBIT', 'RESTAURANT_PAYABLE',
            'PROVIDER_REFUND', p_provider_refund_ref, 'Cancelled order reversal of merchant payable entitlement', v_idem || '_debit_rest'
          );
        END IF;

        IF v_platform_total > 0 THEN
          INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
            payment_id, refund_id, amount_tzs, direction, account_type,
            reference_type, reference_id, description, idempotency_key
          ) VALUES (
            v_batch_id, 'REFUND_REVERSAL', 'ORDER', v_order.id, v_req.restaurant_id, v_req.customer_user_id,
            v_payment.id, v_req.id, v_platform_total, 'DEBIT', 'PLATFORM_REVENUE',
            'PROVIDER_REFUND', p_provider_refund_ref, 'Cancelled order reversal of platform commission and service fee', v_idem || '_debit_plat'
          );
        END IF;

        v_did_exact_reversal := TRUE;
      END IF;
    END IF;

    -- Case 2: Standard refund posting (completed orders unchanged; partial/non-exact cancelled orders also flag review case)
    IF NOT v_did_exact_reversal THEN
      IF v_req.responsibility = 'PLATFORM' THEN
        INSERT INTO public.financial_ledger_entries (
          batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
          payment_id, refund_id, amount_tzs, direction, account_type,
          reference_type, reference_id, description, idempotency_key
        ) VALUES (
          v_batch_id, 'REFUND_REVERSAL', 'REFUND', v_req.id::text, v_req.restaurant_id, v_req.customer_user_id,
          v_payment.id, v_req.id, v_refund_amount, 'DEBIT', 'PLATFORM_REVENUE',
          'PROVIDER_REFUND', p_provider_refund_ref, 'Platform-funded refund reversal', v_idem || '_debit_plat'
        ), (
          v_batch_id, 'REFUND_REVERSAL', 'REFUND', v_req.id::text, v_req.restaurant_id, v_req.customer_user_id,
          v_payment.id, v_req.id, v_refund_amount, 'CREDIT', 'PROVIDER_RECEIVABLE',
          'PROVIDER_REFUND', p_provider_refund_ref, 'Provider refund disbursement to customer', v_idem || '_credit_prov'
        );
      ELSE
        -- Default: Restaurant responsibility
        INSERT INTO public.financial_ledger_entries (
          batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
          payment_id, refund_id, amount_tzs, direction, account_type,
          reference_type, reference_id, description, idempotency_key
        ) VALUES (
          v_batch_id, 'REFUND_REVERSAL', 'REFUND', v_req.id::text, v_req.restaurant_id, v_req.customer_user_id,
          v_payment.id, v_req.id, v_refund_amount, 'DEBIT', 'RESTAURANT_PAYABLE',
          'PROVIDER_REFUND', p_provider_refund_ref, 'Merchant-funded refund reversal', v_idem || '_debit_rest'
        ), (
          v_batch_id, 'REFUND_REVERSAL', 'REFUND', v_req.id::text, v_req.restaurant_id, v_req.customer_user_id,
          v_payment.id, v_req.id, v_refund_amount, 'CREDIT', 'PROVIDER_RECEIVABLE',
          'PROVIDER_REFUND', p_provider_refund_ref, 'Provider refund disbursement to customer', v_idem || '_credit_prov'
        );
      END IF;

      IF v_is_cancelled_order THEN
        INSERT INTO public.payment_review_cases (
          payment_id, order_id, reason, amount_tzs, status
        ) VALUES (
          v_payment.id, v_req.order_id, 'CANCELLED_ORDER_PARTIAL_REFUND', v_refund_amount, 'OPEN'
        )
        ON CONFLICT DO NOTHING;
      END IF;
    END IF;

    PERFORM public.close_and_verify_posting_batch(v_batch_id);

    -- Update payment refunded amount
    v_new_total_refunded := v_payment.refunded_amount_tzs + v_refund_amount;
    UPDATE public.payments
    SET refunded_amount_tzs = v_new_total_refunded,
        status = CASE WHEN v_new_total_refunded >= v_payment.amount_tzs THEN 'REFUNDED'::public.payment_status_enum ELSE status END,
        refunded_at = clock_timestamp()
    WHERE id = v_payment.id;

    UPDATE public.refund_requests
    SET status = p_status,
        approved_amount_tzs = COALESCE(approved_amount_tzs, v_refund_amount),
        provider_refund_reference = p_provider_refund_ref,
        completed_at = clock_timestamp()
    WHERE id = v_req.id;

  ELSE
    UPDATE public.refund_requests
    SET status = p_status,
        failure_reason = p_failure_reason
    WHERE id = v_req.id;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'refund_request_id', p_refund_request_id,
    'status', p_status,
    'exact_cancelled_order_reversal', v_did_exact_reversal
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.finalize_refund_provider_result(UUID, TEXT, public.refund_status_enum, TEXT) FROM public, authenticated, anon;
GRANT EXECUTE ON FUNCTION public.finalize_refund_provider_result(UUID, TEXT, public.refund_status_enum, TEXT) TO service_role;
