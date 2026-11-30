-- ============================================================================
-- MLOHUB: ORDER ISSUES, SAFE CANCEL, EVIDENCE PHOTOS & REFUND TRUTH
-- ============================================================================
-- 1. Hardened cancel_customer_order_secure: Fail-closed refund, returns status
-- 2. Restaurant payout truth: Filter refunds by responsibility = 'RESTAURANT'
-- 3. Dedicated storage bucket: order-issue-photos (2MB, private, RLS protected)
-- 4. order_issues table & authoritative lifecycle RPCs
-- 5. Outbox templates for ORDER_ISSUE_RESPONDED, REFUND_REQUESTED, REFUND_PROCESSED
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. HARDENED cancel_customer_order_secure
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
-- 2. FINANCIAL SUMMARY RPC: FILTER BY responsibility = 'RESTAURANT'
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

    -- 2. Aggregate from immutable order_financial_snapshots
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
    WHERE ofs.restaurant_id = p_restaurant_id
      AND ofs.created_at >= v_from
      AND ofs.created_at <= v_to;

    -- 3. Aggregate completed/approved restaurant refunds ONLY (Platform refunds never reduce restaurant payout)
    SELECT COALESCE(SUM(COALESCE(rr.approved_amount_tzs, rr.requested_amount_tzs)), 0)
    INTO v_refund_deductions
    FROM public.refund_requests rr
    WHERE rr.restaurant_id = p_restaurant_id
      AND rr.status IN ('REFUNDED', 'APPROVED', 'PROVIDER_PROCESSING', 'PARTIALLY_REFUNDED')
      AND rr.responsibility = 'RESTAURANT'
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
-- 3. STORAGE: PRIVATE order-issue-photos BUCKET & RLS POLICIES
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'order-issue-photos',
    'order-issue-photos',
    FALSE,
    2097152, -- 2 MB
    ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
    public = FALSE,
    file_size_limit = 2097152,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

-- Storage INSERT policy: Customers upload only under their own user_id directory
DROP POLICY IF EXISTS "Order issue photos upload by owner" ON storage.objects;
CREATE POLICY "Order issue photos upload by owner"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
    bucket_id = 'order-issue-photos'
    AND (storage.foldername(name))[1] = auth.uid()::text
);

-- ----------------------------------------------------------------------------
-- 4. TABLE: order_issues
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_issues (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id VARCHAR(80) NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES auth.users(id),
    restaurant_id VARCHAR(80) NOT NULL REFERENCES public.restaurants(id),
    issue_type VARCHAR(30) NOT NULL CHECK (issue_type IN ('MISSING_ITEMS','WRONG_ITEMS','QUALITY','LATE','NEVER_ARRIVED','PAID_NOT_CONFIRMED','OTHER')),
    items JSONB DEFAULT '[]'::jsonb,
    description TEXT,
    photo_path TEXT,
    claim_amount_tzs INTEGER NOT NULL DEFAULT 0,
    status VARCHAR(30) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','RESTAURANT_RESPONDED','REFUND_REQUESTED','RESOLVED','DECLINED','ESCALATED')),
    restaurant_response_action VARCHAR(30) CHECK (restaurant_response_action IN ('REFUND_ITEMS','REFUND_FULL','DECLINE')),
    restaurant_note TEXT,
    restaurant_responded_at TIMESTAMPTZ,
    restaurant_responded_by UUID REFERENCES auth.users(id),
    admin_resolution_action VARCHAR(30) CHECK (admin_resolution_action IN ('REFUND_FULL','REFUND_PARTIAL','REJECT')),
    admin_resolution_amount_tzs BIGINT,
    admin_resolution_responsibility VARCHAR(20) CHECK (admin_resolution_responsibility IN ('PLATFORM','RESTAURANT')),
    admin_note TEXT,
    admin_resolved_at TIMESTAMPTZ,
    admin_resolved_by UUID REFERENCES auth.users(id),
    refund_request_id UUID REFERENCES public.refund_requests(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

-- Partial index: strictly 1 active open/responded/escalated issue per order
CREATE UNIQUE INDEX IF NOT EXISTS uq_order_issues_active_order
ON public.order_issues (order_id)
WHERE status IN ('OPEN', 'RESTAURANT_RESPONDED', 'ESCALATED');

CREATE INDEX IF NOT EXISTS idx_order_issues_customer ON public.order_issues(customer_id);
CREATE INDEX IF NOT EXISTS idx_order_issues_restaurant ON public.order_issues(restaurant_id, status);
CREATE INDEX IF NOT EXISTS idx_order_issues_order ON public.order_issues(order_id);

ALTER TABLE public.order_issues ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Customers can read own order issues" ON public.order_issues;
CREATE POLICY "Customers can read own order issues"
ON public.order_issues FOR SELECT TO authenticated
USING (customer_id = auth.uid());

DROP POLICY IF EXISTS "Restaurant staff can read their issues" ON public.order_issues;
CREATE POLICY "Restaurant staff can read their issues"
ON public.order_issues FOR SELECT TO authenticated
USING (public.has_restaurant_permission(auth.uid(), restaurant_id, 'VIEW_ORDERS'));

DROP POLICY IF EXISTS "Admins can read all order issues" ON public.order_issues;
CREATE POLICY "Admins can read all order issues"
ON public.order_issues FOR SELECT TO authenticated
USING (public.is_admin(auth.uid()));

-- Storage SELECT policy: photos readable only by customer, restaurant staff with VIEW_ORDERS, or admins
DROP POLICY IF EXISTS "Order issue photos readable by authorized parties" ON storage.objects;
CREATE POLICY "Order issue photos readable by authorized parties"
ON storage.objects FOR SELECT TO authenticated
USING (
    bucket_id = 'order-issue-photos' AND (
        public.is_admin(auth.uid()) OR
        (storage.foldername(name))[1] = auth.uid()::text OR
        EXISTS (
            SELECT 1 FROM public.order_issues oi
            WHERE oi.photo_path = name
              AND (
                  oi.customer_id = auth.uid() OR
                  public.has_restaurant_permission(auth.uid(), oi.restaurant_id, 'VIEW_ORDERS')
              )
        )
    )
);

-- ----------------------------------------------------------------------------
-- 5. INTERNAL HELPER: _create_approved_refund_request
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._create_approved_refund_request(
    p_payment_id VARCHAR(80),
    p_order_id VARCHAR(80),
    p_customer_user_id UUID,
    p_restaurant_id VARCHAR(80),
    p_amount_tzs BIGINT,
    p_responsibility public.refund_responsibility_enum,
    p_reason_code VARCHAR(50),
    p_reason_detail TEXT,
    p_idempotency_key TEXT,
    p_affected_items JSONB,
    p_actor UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_payment RECORD;
    v_prior_refunded BIGINT := 0;
    v_existing RECORD;
    v_refund_id UUID := gen_random_uuid();
BEGIN
    -- 1. Idempotency
    SELECT id INTO v_existing
    FROM public.refund_requests
    WHERE idempotency_key = p_idempotency_key;

    IF FOUND THEN
        RETURN v_existing.id;
    END IF;

    -- 2. Validate Payment
    SELECT * INTO v_payment
    FROM public.payments
    WHERE id = p_payment_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Payment % not found', p_payment_id;
    END IF;

    IF v_payment.status <> 'SUCCESS' THEN
        RAISE EXCEPTION '400 Bad Request: Cannot refund non-successful payment (current status: %)', v_payment.status;
    END IF;

    -- 3. Check cumulative refund limits against captured payment
    SELECT COALESCE(SUM(COALESCE(approved_amount_tzs, requested_amount_tzs)), 0)
    INTO v_prior_refunded
    FROM public.refund_requests
    WHERE payment_id = p_payment_id
      AND status IN ('APPROVED', 'PROVIDER_PROCESSING', 'REFUNDED', 'PARTIALLY_REFUNDED', 'REQUESTED');

    IF (v_prior_refunded + p_amount_tzs) > v_payment.amount_tzs THEN
        RAISE EXCEPTION '400 Bad Request: Total refunds (% TZS) exceed captured payment amount (% TZS)',
            (v_prior_refunded + p_amount_tzs), v_payment.amount_tzs;
    END IF;

    -- 4. Insert canonical approved refund request
    INSERT INTO public.refund_requests (
        id,
        payment_id,
        order_id,
        customer_user_id,
        restaurant_id,
        requested_amount_tzs,
        approved_amount_tzs,
        responsibility,
        reason_code,
        reason_detail,
        status,
        requested_by,
        reviewed_by,
        reviewed_at,
        idempotency_key,
        affected_items
    ) VALUES (
        v_refund_id,
        v_payment.id,
        p_order_id,
        p_customer_user_id,
        p_restaurant_id,
        p_amount_tzs,
        p_amount_tzs,
        p_responsibility,
        p_reason_code,
        p_reason_detail,
        'APPROVED',
        COALESCE(p_actor, p_customer_user_id),
        p_actor,
        clock_timestamp(),
        p_idempotency_key,
        p_affected_items
    );

    -- 5. Emit outbox notification event for customer refund tracking
    INSERT INTO public.notification_event_outbox (
        event_type,
        aggregate_type,
        aggregate_id,
        priority,
        communication_class,
        idempotency_key,
        payload
    ) VALUES (
        'REFUND_REQUESTED',
        'ORDER',
        p_order_id,
        'HIGH',
        'TRANSACTIONAL',
        'notif_refund_' || v_refund_id,
        jsonb_build_object(
            'order_id', p_order_id,
            'refund_id', v_refund_id,
            'amount_tzs', p_amount_tzs,
            'responsibility', p_responsibility::TEXT
        )
    ) ON CONFLICT (idempotency_key) DO NOTHING;

    RETURN v_refund_id;
END;
$$;

REVOKE ALL ON FUNCTION public._create_approved_refund_request FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._create_approved_refund_request TO service_role;

-- ----------------------------------------------------------------------------
-- 6. AUTHORITATIVE RPC: create_order_issue_secure
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_order_issue_secure(
    p_order_id VARCHAR(80),
    p_issue_type VARCHAR(30),
    p_items JSONB DEFAULT '[]'::jsonb,
    p_description TEXT DEFAULT NULL,
    p_photo_path TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_order RECORD;
    v_item RECORD;
    v_item_elem JSONB;
    v_line_id VARCHAR(80);
    v_line_qty INTEGER;
    v_unit_price INTEGER;
    v_line_total INTEGER;
    v_total_claim INTEGER := 0;
    v_issue_id UUID := gen_random_uuid();
    v_normalized_items JSONB := '[]'::jsonb;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF NOT public.is_active_profile(v_actor) THEN
        RAISE EXCEPTION '403 Forbidden: Account is inactive or suspended.';
    END IF;

    -- Validate issue type
    IF p_issue_type NOT IN ('MISSING_ITEMS','WRONG_ITEMS','QUALITY','LATE','NEVER_ARRIVED','PAID_NOT_CONFIRMED','OTHER') THEN
        RAISE EXCEPTION '400 Bad Request: Invalid issue type %', p_issue_type;
    END IF;

    -- Lock and validate order
    SELECT * INTO v_order
    FROM public.orders
    WHERE id = p_order_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order % does not exist.', p_order_id;
    END IF;

    IF v_order.user_id != v_actor AND NOT public.is_admin(v_actor) THEN
        RAISE EXCEPTION '403 Forbidden: You can only report issues for your own orders.';
    END IF;

    -- Check if active issue exists
    IF EXISTS (
        SELECT 1 FROM public.order_issues
        WHERE order_id = p_order_id
          AND status IN ('OPEN', 'RESTAURANT_RESPONDED', 'ESCALATED')
    ) THEN
        RAISE EXCEPTION '409 Conflict: An active issue already exists for this order.';
    END IF;

    -- Validate photo path if provided
    IF p_photo_path IS NOT NULL AND length(trim(p_photo_path)) > 0 THEN
        IF NOT p_photo_path LIKE (v_actor::text || '/%') THEN
            RAISE EXCEPTION '403 Forbidden: Photo must be uploaded to your own user directory.';
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM storage.objects
            WHERE bucket_id = 'order-issue-photos'
              AND name = p_photo_path
        ) THEN
            RAISE EXCEPTION '400 Bad Request: Uploaded photo does not exist.';
        END IF;
    END IF;

    -- Validate items and calculate claim amount
    IF p_items IS NOT NULL AND jsonb_array_length(p_items) > 0 THEN
        FOR v_item_elem IN SELECT * FROM jsonb_array_elements(p_items)
        LOOP
            v_line_id := v_item_elem->>'order_item_id';
            v_line_qty := COALESCE((v_item_elem->>'quantity')::INTEGER, 1);

            IF v_line_qty <= 0 THEN
                RAISE EXCEPTION '400 Bad Request: Item quantity must be positive.';
            END IF;

            SELECT * INTO v_item
            FROM public.order_items
            WHERE id = v_line_id AND order_id = p_order_id;

            IF NOT FOUND THEN
                RAISE EXCEPTION '404 Not Found: Item % does not belong to order %.', v_line_id, p_order_id;
            END IF;

            IF v_line_qty > v_item.quantity THEN
                RAISE EXCEPTION '400 Bad Request: Claimed quantity % exceeds purchased quantity % for item %.',
                    v_line_qty, v_item.quantity, v_item.item_name;
            END IF;

            -- Unit price includes proportional modifiers/options from total_price_tzs
            v_unit_price := ROUND(v_item.total_price_tzs::NUMERIC / v_item.quantity::NUMERIC);
            v_line_total := v_unit_price * v_line_qty;
            v_total_claim := v_total_claim + v_line_total;

            v_normalized_items := v_normalized_items || jsonb_build_object(
                'order_item_id', v_line_id,
                'item_name', v_item.item_name,
                'quantity', v_line_qty,
                'unit_price_tzs', v_unit_price,
                'line_total_tzs', v_line_total
            );
        END LOOP;
    END IF;

    -- Cap claim at order subtotal
    IF v_total_claim > v_order.subtotal_tzs THEN
        RAISE EXCEPTION '400 Bad Request: Claim amount (% TZS) exceeds food subtotal (% TZS).',
            v_total_claim, v_order.subtotal_tzs;
    END IF;

    -- Insert order issue
    INSERT INTO public.order_issues (
        id,
        order_id,
        customer_id,
        restaurant_id,
        issue_type,
        items,
        description,
        photo_path,
        claim_amount_tzs,
        status
    ) VALUES (
        v_issue_id,
        p_order_id,
        v_order.user_id,
        v_order.restaurant_id,
        p_issue_type,
        v_normalized_items,
        p_description,
        p_photo_path,
        v_total_claim,
        'OPEN'
    );

    -- Log operational event
    INSERT INTO public.order_operational_events (
        order_id, restaurant_id, branch_id, event_type,
        actor_user_id, actor_role, reason_code, event_details, created_at
    ) VALUES (
        p_order_id, v_order.restaurant_id, v_order.branch_id,
        'ORDER_ISSUE_REPORTED', v_actor, 'CUSTOMER',
        p_issue_type,
        jsonb_build_object(
            'issue_id', v_issue_id,
            'issue_type', p_issue_type,
            'claim_amount_tzs', v_total_claim,
            'has_photo', (p_photo_path IS NOT NULL)
        ),
        clock_timestamp()
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'issue_id', v_issue_id,
        'status', 'OPEN',
        'claim_amount_tzs', v_total_claim
    );
END;
$$;

REVOKE ALL ON FUNCTION public.create_order_issue_secure(VARCHAR, VARCHAR, JSONB, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_order_issue_secure(VARCHAR, VARCHAR, JSONB, TEXT, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 7. AUTHORITATIVE RPC: respond_order_issue_secure (Restaurant Portal)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.respond_order_issue_secure(
    p_issue_id UUID,
    p_action VARCHAR(30),
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_issue RECORD;
    v_order RECORD;
    v_payment RECORD;
    v_snapshot RECORD;
    v_prior_refunds BIGINT := 0;
    v_delivery_share BIGINT := 0;
    v_max_restaurant_refund BIGINT := 0;
    v_refund_amount BIGINT := 0;
    v_refund_id UUID := NULL;
    v_idempotency_key TEXT;
    v_new_status VARCHAR(30);
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    -- 1. Fetch issue
    SELECT * INTO v_issue
    FROM public.order_issues
    WHERE id = p_issue_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order issue % does not exist.', p_issue_id;
    END IF;

    -- 2. Validate Restaurant Permissions (requires MANAGE_ORDERS)
    IF NOT public.has_restaurant_permission(v_actor, v_issue.restaurant_id, 'MANAGE_ORDERS') THEN
        RAISE EXCEPTION '403 Forbidden: Caller lacks MANAGE_ORDERS permission for restaurant.';
    END IF;

    -- 3. Restaurants can ONLY respond to MISSING_ITEMS, WRONG_ITEMS, and QUALITY issues
    IF v_issue.issue_type NOT IN ('MISSING_ITEMS', 'WRONG_ITEMS', 'QUALITY') THEN
        RAISE EXCEPTION '403 Forbidden: Issue type % is handled strictly by Platform Admins.', v_issue.issue_type;
    END IF;

    -- 4. Status check
    IF v_issue.status NOT IN ('OPEN') THEN
        RAISE EXCEPTION '400 Bad Request: Issue is already in status %.', v_issue.status;
    END IF;

    -- 5. Validate Action
    IF p_action NOT IN ('REFUND_ITEMS', 'REFUND_FULL', 'DECLINE') THEN
        RAISE EXCEPTION '400 Bad Request: Invalid restaurant action %.', p_action;
    END IF;

    SELECT * INTO v_order FROM public.orders WHERE id = v_issue.order_id;

    -- 6. Handling DECLINE
    IF p_action = 'DECLINE' THEN
        IF NULLIF(trim(COALESCE(p_note, '')), '') IS NULL THEN
            RAISE EXCEPTION '400 Bad Request: Decline requires an explanatory note for customer and admin review.';
        END IF;

        UPDATE public.order_issues
        SET status = 'DECLINED',
            restaurant_response_action = 'DECLINE',
            restaurant_note = p_note,
            restaurant_responded_at = clock_timestamp(),
            restaurant_responded_by = v_actor,
            updated_at = clock_timestamp()
        WHERE id = p_issue_id;

        v_new_status := 'DECLINED';
    ELSE
        -- 7. Handling REFUND_ITEMS or REFUND_FULL
        SELECT * INTO v_payment
        FROM public.payments
        WHERE order_id = v_issue.order_id
          AND status = 'SUCCESS'
        ORDER BY paid_at DESC NULLS LAST, created_at DESC
        LIMIT 1;

        IF NOT FOUND THEN
            RAISE EXCEPTION '400 Bad Request: Order has no successful payment to refund.';
        END IF;

        -- Fetch prior approved/completed refunds on this order
        SELECT COALESCE(SUM(COALESCE(approved_amount_tzs, requested_amount_tzs)), 0)
        INTO v_prior_refunds
        FROM public.refund_requests
        WHERE order_id = v_issue.order_id
          AND status IN ('APPROVED', 'PROVIDER_PROCESSING', 'REFUNDED', 'PARTIALLY_REFUNDED');

        -- Delivery fee belongs to restaurant only if restaurant fulfilled delivery
        SELECT * INTO v_snapshot
        FROM public.order_financial_snapshots
        WHERE order_id = v_issue.order_id;

        IF FOUND THEN
            v_delivery_share := COALESCE(v_snapshot.restaurant_delivery_fee_tzs, 0);
        END IF;

        -- Invariant: Food subtotal (+ delivery if restaurant delivered) minus earlier refunds
        -- Service fee is NEVER refunded out of restaurant payout!
        v_max_restaurant_refund := GREATEST(0, (v_order.subtotal_tzs + v_delivery_share) - v_prior_refunds);

        IF p_action = 'REFUND_FULL' THEN
            v_refund_amount := v_max_restaurant_refund;
        ELSIF p_action = 'REFUND_ITEMS' THEN
            v_refund_amount := LEAST(v_issue.claim_amount_tzs::BIGINT, v_max_restaurant_refund);
        END IF;

        IF v_refund_amount <= 0 THEN
            RAISE EXCEPTION '400 Bad Request: Maximum available restaurant refund balance is 0 TZS.';
        END IF;

        -- Create refund request with responsibility = 'RESTAURANT'
        v_idempotency_key := 'issue_resp_' || p_issue_id || '_' || p_action;
        v_refund_id := public._create_approved_refund_request(
            v_payment.id,
            v_issue.order_id,
            v_issue.customer_id,
            v_issue.restaurant_id,
            v_refund_amount,
            'RESTAURANT'::public.refund_responsibility_enum,
            'RESTAURANT_' || p_action,
            COALESCE(p_note, 'Restaurant accepted issue resolution: ' || p_action),
            v_idempotency_key,
            v_issue.items,
            v_actor
        );

        UPDATE public.order_issues
        SET status = 'RESOLVED',
            restaurant_response_action = p_action,
            restaurant_note = p_note,
            refund_request_id = v_refund_id,
            restaurant_responded_at = clock_timestamp(),
            restaurant_responded_by = v_actor,
            updated_at = clock_timestamp()
        WHERE id = p_issue_id;

        v_new_status := 'RESOLVED';
    END IF;

    -- Emit notification outbox event for customer
    INSERT INTO public.notification_event_outbox (
        event_type,
        aggregate_type,
        aggregate_id,
        priority,
        communication_class,
        idempotency_key,
        payload
    ) VALUES (
        'ORDER_ISSUE_RESPONDED',
        'ORDER',
        v_issue.order_id,
        'HIGH',
        'TRANSACTIONAL',
        'notif_issue_resp_' || p_issue_id || '_' || v_new_status,
        jsonb_build_object(
            'order_id', v_issue.order_id,
            'issue_id', p_issue_id,
            'action', p_action,
            'note', p_note,
            'status', v_new_status,
            'refund_id', v_refund_id,
            'refund_amount_tzs', v_refund_amount
        )
    ) ON CONFLICT (idempotency_key) DO NOTHING;

    RETURN jsonb_build_object(
        'success', TRUE,
        'issue_id', p_issue_id,
        'status', v_new_status,
        'action', p_action,
        'refund_request_id', v_refund_id,
        'refund_amount_tzs', v_refund_amount
    );
END;
$$;

REVOKE ALL ON FUNCTION public.respond_order_issue_secure(UUID, VARCHAR, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.respond_order_issue_secure(UUID, VARCHAR, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 8. AUTHORITATIVE RPC: request_issue_review_secure (Customer Escalation)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_issue_review_secure(
    p_issue_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_issue RECORD;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT * INTO v_issue
    FROM public.order_issues
    WHERE id = p_issue_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Issue % not found.', p_issue_id;
    END IF;

    IF v_issue.customer_id != v_actor AND NOT public.is_admin(v_actor) THEN
        RAISE EXCEPTION '403 Forbidden: Only the order owner can escalate an issue.';
    END IF;

    -- Can only escalate after DECLINE
    IF v_issue.status != 'DECLINED' THEN
        RAISE EXCEPTION '400 Bad Request: Only declined issues can be escalated to admin review (current status: %).', v_issue.status;
    END IF;

    UPDATE public.order_issues
    SET status = 'ESCALATED',
        updated_at = clock_timestamp()
    WHERE id = p_issue_id;

    -- Operational event
    INSERT INTO public.order_operational_events (
        order_id, restaurant_id, branch_id, event_type,
        actor_user_id, actor_role, reason_code, event_details, created_at
    ) VALUES (
        v_issue.order_id, v_issue.restaurant_id, NULL,
        'ORDER_ISSUE_ESCALATED', v_actor, 'CUSTOMER',
        'ADMIN_REVIEW_REQUESTED',
        jsonb_build_object('issue_id', p_issue_id),
        clock_timestamp()
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'issue_id', p_issue_id,
        'status', 'ESCALATED'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.request_issue_review_secure(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_issue_review_secure(UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 9. AUTHORITATIVE RPC: resolve_issue_admin_secure (Admin Resolution)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolve_issue_admin_secure(
    p_issue_id UUID,
    p_action VARCHAR(30),
    p_amount_tzs BIGINT DEFAULT NULL,
    p_responsibility VARCHAR(20) DEFAULT 'PLATFORM',
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_issue RECORD;
    v_order RECORD;
    v_payment RECORD;
    v_snapshot RECORD;
    v_prior_refunds BIGINT := 0;
    v_delivery_share BIGINT := 0;
    v_max_allowed BIGINT := 0;
    v_refund_amount BIGINT := 0;
    v_refund_id UUID := NULL;
    v_idempotency_key TEXT;
    v_new_status VARCHAR(30);
    v_resp_enum public.refund_responsibility_enum;
BEGIN
    IF v_actor IS NULL AND auth.role() <> 'service_role' THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF auth.role() <> 'service_role' AND NOT public.is_admin(v_actor) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator role required.';
    END IF;

    SELECT * INTO v_issue
    FROM public.order_issues
    WHERE id = p_issue_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Issue % not found.', p_issue_id;
    END IF;

    IF v_issue.status NOT IN ('OPEN', 'ESCALATED') THEN
        RAISE EXCEPTION '400 Bad Request: Cannot resolve issue in status %.', v_issue.status;
    END IF;

    IF p_action NOT IN ('REFUND_FULL', 'REFUND_PARTIAL', 'REJECT') THEN
        RAISE EXCEPTION '400 Bad Request: Invalid admin action %.', p_action;
    END IF;

    -- Responsibility strictly PLATFORM or RESTAURANT (SHARED dropped for pilot)
    IF p_action IN ('REFUND_FULL', 'REFUND_PARTIAL') THEN
        IF p_responsibility NOT IN ('PLATFORM', 'RESTAURANT') THEN
            RAISE EXCEPTION '400 Bad Request: Responsibility must be PLATFORM or RESTAURANT.';
        END IF;
        v_resp_enum := p_responsibility::public.refund_responsibility_enum;
    END IF;

    IF p_action = 'REJECT' THEN
        UPDATE public.order_issues
        SET status = 'DECLINED',
            admin_resolution_action = 'REJECT',
            admin_note = p_note,
            admin_resolved_at = clock_timestamp(),
            admin_resolved_by = v_actor,
            updated_at = clock_timestamp()
        WHERE id = p_issue_id;

        v_new_status := 'DECLINED';
    ELSE
        SELECT * INTO v_order FROM public.orders WHERE id = v_issue.order_id;

        SELECT * INTO v_payment
        FROM public.payments
        WHERE order_id = v_issue.order_id
          AND status = 'SUCCESS'
        ORDER BY paid_at DESC NULLS LAST, created_at DESC
        LIMIT 1;

        IF NOT FOUND THEN
            RAISE EXCEPTION '400 Bad Request: Order has no successful payment to refund.';
        END IF;

        SELECT COALESCE(SUM(COALESCE(approved_amount_tzs, requested_amount_tzs)), 0)
        INTO v_prior_refunds
        FROM public.refund_requests
        WHERE order_id = v_issue.order_id
          AND status IN ('APPROVED', 'PROVIDER_PROCESSING', 'REFUNDED', 'PARTIALLY_REFUNDED');

        IF p_responsibility = 'RESTAURANT' THEN
            SELECT * INTO v_snapshot
            FROM public.order_financial_snapshots
            WHERE order_id = v_issue.order_id;

            IF FOUND THEN
                v_delivery_share := COALESCE(v_snapshot.restaurant_delivery_fee_tzs, 0);
            END IF;

            v_max_allowed := GREATEST(0, (v_order.subtotal_tzs + v_delivery_share) - v_prior_refunds);
        ELSE
            -- PLATFORM can refund up to total captured payment minus earlier refunds (including service fee)
            v_max_allowed := GREATEST(0, v_payment.amount_tzs - v_prior_refunds);
        END IF;

        IF p_action = 'REFUND_FULL' THEN
            v_refund_amount := v_max_allowed;
        ELSE
            v_refund_amount := COALESCE(p_amount_tzs, v_issue.claim_amount_tzs);
            IF v_refund_amount > v_max_allowed THEN
                RAISE EXCEPTION '400 Bad Request: Requested refund % TZS exceeds allowable max % TZS for responsibility %.',
                    v_refund_amount, v_max_allowed, p_responsibility;
            END IF;
        END IF;

        IF v_refund_amount <= 0 THEN
            RAISE EXCEPTION '400 Bad Request: Maximum available refund is 0 TZS.';
        END IF;

        v_idempotency_key := 'admin_resolve_' || p_issue_id || '_' || p_action;
        v_refund_id := public._create_approved_refund_request(
            v_payment.id,
            v_issue.order_id,
            v_issue.customer_id,
            v_issue.restaurant_id,
            v_refund_amount,
            v_resp_enum,
            'ADMIN_' || p_action,
            COALESCE(p_note, 'Admin resolved issue: ' || p_action),
            v_idempotency_key,
            v_issue.items,
            v_actor
        );

        UPDATE public.order_issues
        SET status = 'RESOLVED',
            admin_resolution_action = p_action,
            admin_resolution_amount_tzs = v_refund_amount,
            admin_resolution_responsibility = p_responsibility,
            admin_note = p_note,
            refund_request_id = v_refund_id,
            admin_resolved_at = clock_timestamp(),
            admin_resolved_by = v_actor,
            updated_at = clock_timestamp()
        WHERE id = p_issue_id;

        v_new_status := 'RESOLVED';
    END IF;

    -- Emit notification outbox event for customer
    INSERT INTO public.notification_event_outbox (
        event_type,
        aggregate_type,
        aggregate_id,
        priority,
        communication_class,
        idempotency_key,
        payload
    ) VALUES (
        'ORDER_ISSUE_RESPONDED',
        'ORDER',
        v_issue.order_id,
        'HIGH',
        'TRANSACTIONAL',
        'notif_admin_resolve_' || p_issue_id || '_' || v_new_status,
        jsonb_build_object(
            'order_id', v_issue.order_id,
            'issue_id', p_issue_id,
            'action', p_action,
            'responsibility', p_responsibility,
            'note', p_note,
            'status', v_new_status,
            'refund_id', v_refund_id,
            'refund_amount_tzs', v_refund_amount
        )
    ) ON CONFLICT (idempotency_key) DO NOTHING;

    RETURN jsonb_build_object(
        'success', TRUE,
        'issue_id', p_issue_id,
        'status', v_new_status,
        'action', p_action,
        'refund_request_id', v_refund_id,
        'refund_amount_tzs', v_refund_amount
    );
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_issue_admin_secure(UUID, VARCHAR, BIGINT, VARCHAR, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_issue_admin_secure(UUID, VARCHAR, BIGINT, VARCHAR, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 10. NOTIFICATION TEMPLATES FOR NEW EVENTS
-- ----------------------------------------------------------------------------
INSERT INTO public.notification_templates (
    event_type, channel, locale, title_template, body_template, allowlisted_keys, is_active
) VALUES
('ORDER_ISSUE_RESPONDED', 'IN_APP', 'en', 'Update on your reported issue', 'Your issue for order {{order_id}} has an update: {{status}}.', ARRAY['order_id', 'status', 'action', 'note'], TRUE),
('ORDER_ISSUE_RESPONDED', 'IN_APP', 'sw', 'Majibu ya tatizo uliloripoti', 'Tatizo lako la oda {{order_id}} lina jibu: {{status}}.', ARRAY['order_id', 'status', 'action', 'note'], TRUE),
('REFUND_REQUESTED', 'IN_APP', 'en', 'Refund processing for order', 'A refund of TZS {{amount_tzs}} is being processed to your phone.', ARRAY['order_id', 'amount_tzs', 'refund_id'], TRUE),
('REFUND_REQUESTED', 'IN_APP', 'sw', 'Marejesho ya fedha yanashughulikiwa', 'Marejesho ya TZS {{amount_tzs}} yanashughulikiwa kurudishwa kwenye simu yako.', ARRAY['order_id', 'amount_tzs', 'refund_id'], TRUE),
('REFUND_PROCESSED', 'IN_APP', 'en', 'Refund completed', 'TZS {{amount_tzs}} has been refunded to your account.', ARRAY['order_id', 'amount_tzs'], TRUE),
('REFUND_PROCESSED', 'IN_APP', 'sw', 'Marejesho yamekamilika', 'TZS {{amount_tzs}} imerudishwa kwenye akaunti yako.', ARRAY['order_id', 'amount_tzs'], TRUE)
ON CONFLICT (event_type, channel, locale) DO UPDATE SET
    title_template = EXCLUDED.title_template,
    body_template = EXCLUDED.body_template,
    is_active = TRUE;
