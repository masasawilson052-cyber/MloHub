-- ============================================================================
-- MLOHUB: HONEST ORDER LIVE TRACKING, PROMISED ARRIVAL & CONTACT PHONE
-- ============================================================================
-- 1. Adds tracking timestamps and promised arrival to public.orders:
--    - estimated_ready_at: target time when kitchen finishes prep
--    - preparing_at: exact timestamp kitchen started cooking
--    - out_for_delivery_at: exact timestamp courier departed
--    - promised_at: authoritative customer promise arrival / pickup time
-- 2. Adds customer-facing public contact_phone to public.restaurant_branches
-- 3. Recreates transition_restaurant_order to set timestamps & promised_at on ACCEPTED (only if null)
-- 4. Creates get_order_refund_status(p_order_id) SECURITY DEFINER RPC for customer OrderProgress
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. EXTEND ORDERS TABLE WITH TRACKING TIMESTAMPS
-- ----------------------------------------------------------------------------
ALTER TABLE public.orders
ADD COLUMN IF NOT EXISTS estimated_ready_at TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS preparing_at TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS out_for_delivery_at TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS promised_at TIMESTAMPTZ;

-- ----------------------------------------------------------------------------
-- 2. EXTEND RESTAURANT BRANCHES WITH PUBLIC CONTACT PHONE
-- ----------------------------------------------------------------------------
ALTER TABLE public.restaurant_branches
ADD COLUMN IF NOT EXISTS contact_phone VARCHAR(30);

-- ----------------------------------------------------------------------------
-- 3. FUNCTION: get_order_refund_status
-- Authoritative refund status reader for order customer, restaurant staff, or admin
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_order_refund_status(p_order_id VARCHAR(80))
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_order RECORD;
  v_refund RECORD;
  v_has_access BOOLEAN := FALSE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION '401 Unauthorized: Authentication required.';
  END IF;

  SELECT id, user_id, restaurant_id INTO v_order
  FROM public.orders
  WHERE id = p_order_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_order.user_id = v_user_id
     OR public.is_admin(v_user_id)
     OR public.has_restaurant_permission(v_user_id, v_order.restaurant_id, 'VIEW_ORDERS') THEN
    v_has_access := TRUE;
  END IF;

  IF NOT v_has_access THEN
    RAISE EXCEPTION '403 Forbidden: You do not have permission to view refund status for order %.', p_order_id;
  END IF;

  SELECT status, COALESCE(approved_amount_tzs, requested_amount_tzs) AS amount_tzs,
         COALESCE(completed_at, reviewed_at, requested_at) AS updated_at
  INTO v_refund
  FROM public.refund_requests
  WHERE order_id = p_order_id
  ORDER BY requested_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'status', v_refund.status,
    'amount_tzs', v_refund.amount_tzs,
    'updated_at', v_refund.updated_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_order_refund_status(VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_order_refund_status(VARCHAR) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. RECREATE transition_restaurant_order WITH HONEST ARRIVAL TIMESTAMPS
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
        -- Platform admins may perform all operational transitions
        NULL;
    ELSIF v_actor_role = 'OWNER' THEN
        -- Restaurant owners may perform all order transitions
        NULL;
    ELSIF v_actor_role = 'MANAGER' THEN
        -- Managers may perform all transitions
        NULL;
    ELSIF v_actor_role = 'CHEF' THEN
        -- Chefs may ONLY perform kitchen progression:
        -- ACCEPTED -> PREPARING
        -- PREPARING -> READY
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

    -- 11. Apply Order Status & Timestamp Updates
    UPDATE public.orders
    SET status = (CASE WHEN p_next_status = 'REJECTED' THEN 'CANCELLED' ELSE p_next_status END)::public.order_status_enum,
        estimated_prep_minutes = COALESCE(p_estimated_prep_minutes, estimated_prep_minutes),
        accepted_at   = CASE WHEN p_next_status = 'ACCEPTED' THEN COALESCE(accepted_at, clock_timestamp()) ELSE accepted_at END,
        preparing_at  = CASE WHEN p_next_status = 'PREPARING' THEN COALESCE(preparing_at, clock_timestamp()) ELSE preparing_at END,
        ready_at      = CASE WHEN p_next_status = 'READY' THEN COALESCE(ready_at, clock_timestamp()) ELSE ready_at END,
        out_for_delivery_at = CASE WHEN p_next_status = 'OUT_FOR_DELIVERY' THEN COALESCE(out_for_delivery_at, clock_timestamp()) ELSE out_for_delivery_at END,
        completed_at  = CASE WHEN p_next_status = 'COMPLETED' THEN COALESCE(completed_at, clock_timestamp()) ELSE completed_at END,
        cancelled_at  = CASE WHEN p_next_status IN ('CANCELLED', 'REJECTED') THEN COALESCE(cancelled_at, clock_timestamp()) ELSE cancelled_at END,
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
GRANT EXECUTE ON FUNCTION public.transition_restaurant_order(VARCHAR, VARCHAR, UUID, INTEGER, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transition_restaurant_order(VARCHAR, VARCHAR, UUID, INTEGER, TEXT) TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
