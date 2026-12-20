-- ============================================================================
-- P9-4: Self-Delivery Role, Assignment, 4-Digit Handoff Code & RLS Hardening
-- ============================================================================

-- 1. Schema additions
ALTER TABLE public.restaurant_members
    ADD COLUMN IF NOT EXISTS branch_id UUID NULL REFERENCES public.restaurant_branches(id) ON DELETE SET NULL;

ALTER TABLE public.restaurant_branches
    ADD COLUMN IF NOT EXISTS require_handoff_code_always BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS delivery_member_id VARCHAR(80) NULL REFERENCES public.restaurant_members(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS delivery_arrived_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS handoff_verified BOOLEAN NULL,
    ADD COLUMN IF NOT EXISTS handoff_unverified_note TEXT NULL,
    ADD COLUMN IF NOT EXISTS handoff_unverified_photo_url TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_delivery_member
    ON public.orders(delivery_member_id, status)
    WHERE delivery_member_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.order_handoff_codes (
    order_id        VARCHAR(80) PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
    code_hash       TEXT NOT NULL,
    required_reason TEXT NOT NULL CHECK (required_reason IN ('CASH', 'HIGH_VALUE', 'DISPUTE_HISTORY', 'BRANCH_ALWAYS')),
    attempts        INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    locked_at       TIMESTAMPTZ NULL,
    verified_at     TIMESTAMPTZ NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.order_handoff_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_handoff_codes FROM PUBLIC, anon, authenticated;

-- 2. Tighten orders SELECT RLS so DELIVERY members see ONLY orders assigned to them
DROP POLICY IF EXISTS "Orders read policy" ON public.orders;
DROP POLICY IF EXISTS "Users and Restaurant Members can view orders" ON public.orders;

CREATE POLICY "Orders read policy" ON public.orders
    FOR SELECT
    TO authenticated
    USING (
        auth.uid() = user_id
        OR public.has_admin_permission('ops.view')
        OR (
            public.has_restaurant_permission(auth.uid(), restaurant_id, 'VIEW_ORDERS')
            AND NOT EXISTS (
                SELECT 1
                FROM public.restaurant_members rm
                WHERE rm.user_id = auth.uid()
                  AND rm.restaurant_id = orders.restaurant_id
                  AND rm.role = 'DELIVERY'::public.restaurant_member_role_enum
            )
        )
        OR EXISTS (
            SELECT 1
            FROM public.restaurant_members rm
            WHERE rm.id = orders.delivery_member_id
              AND rm.user_id = auth.uid()
              AND rm.restaurant_id = orders.restaurant_id
              AND rm.is_active = TRUE
              AND rm.status = 'ACTIVE'
        )
    );

-- 3. Notification routing & staff alert permissions (recreated from 20261219000005 + P9-4 events)
CREATE OR REPLACE FUNCTION public._staff_alert_permissions(p_event_type TEXT)
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE p_event_type
        WHEN 'ADMIN_NEW_APPLICATION'         THEN ARRAY['restaurants.approve']
        WHEN 'ADMIN_SLA_BREACH'              THEN ARRAY['support.view']
        WHEN 'ADMIN_PAYOUTS_PAUSED'          THEN ARRAY['finance.view']
        WHEN 'ADMIN_KITCHEN_OFFLINE'         THEN ARRAY['ops.view']
        WHEN 'ADMIN_CASH_LIMIT_REACHED'      THEN ARRAY['finance.view', 'ops.act']
        WHEN 'ADMIN_RECONCILIATION_MISMATCH' THEN ARRAY['finance.view']
        WHEN 'ADMIN_DAILY_DIGEST'            THEN ARRAY['ops.view']
        WHEN 'ADMIN_NOTIFICATION_BACKLOG'    THEN ARRAY['ops.view']
        WHEN 'ADMIN_PROMO_BUDGET_80'         THEN ARRAY['promotions.manage', 'finance.view']
        WHEN 'ADMIN_FLAG_PAUSED'             THEN ARRAY['ops.view', 'settings.edit']
        WHEN 'ADMIN_SLO_BURN'                THEN ARRAY['ops.view']
        WHEN 'ADMIN_HANDOFF_LOCKED'          THEN ARRAY['ops.view', 'support.view']
        ELSE '{}'::TEXT[]
    END;
$$;

CREATE OR REPLACE FUNCTION public._notification_route(p_event_type TEXT)
RETURNS TABLE (
    category TEXT,
    android_channel TEXT,
    url_template TEXT,
    user_can_mute BOOLEAN,
    always_deliver BOOLEAN,
    quiet_hours_apply BOOLEAN
)
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT v.category, v.android_channel, v.url_template, v.user_can_mute, v.always_deliver, v.quiet_hours_apply
    FROM (VALUES
        ('ORDER_CREATED',                  'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_ACCEPTED',                 'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_PREPARING',                'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_READY',                    'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_OUT_FOR_DELIVERY',         'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_DELIVERY_ARRIVED',         'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_COMPLETED',                'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_CANCELLED',                'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_REJECTED',                 'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_DELAYED',                  'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_ISSUE_RESPONDED',          'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_REMINDER',                 'RESTAURANT',  'kitchen',      '/restaurant-portal?order={{order_number}}', FALSE, TRUE,  FALSE),
        ('ORDER_REMINDER_REPLY',           'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('RESTAURANT_NEW_PAID_ORDER',      'RESTAURANT',  'kitchen',      '/restaurant-portal?order={{order_number}}', FALSE, TRUE,  FALSE),
        ('RESTAURANT_PAYMENT_CAPTURED',    'PAYMENT',     'payments',     '/restaurant-portal?tab=money',              FALSE, FALSE, FALSE),
        ('BRANCH_AUTO_PAUSED',             'RESTAURANT',  'kitchen',      '/restaurant-portal',                        FALSE, TRUE,  FALSE),
        ('KITCHEN_OFFLINE',                'RESTAURANT',  'kitchen',      '/restaurant-portal',                        FALSE, TRUE,  FALSE),
        ('FIRST_PAID_ORDER_RECEIVED',      'RESTAURANT',  'kitchen',      '/restaurant-portal',                        TRUE,  FALSE, TRUE),
        ('NEW_RESTAURANT_MILESTONE',       'RESTAURANT',  'kitchen',      '/restaurant-portal',                        TRUE,  FALSE, TRUE),
        ('APPLICATION_SUBMITTED',          'RESTAURANT',  'staff',        '/partner/application',                      FALSE, FALSE, FALSE),
        ('APPLICATION_APPROVED',           'RESTAURANT',  'staff',        '/restaurant-portal',                        FALSE, FALSE, FALSE),
        ('APPLICATION_CHANGES_REQUESTED',  'RESTAURANT',  'staff',        '/partner/application',                      FALSE, FALSE, FALSE),
        ('APPLICATION_REJECTED',           'RESTAURANT',  'staff',        '/partner/application',                      FALSE, FALSE, FALSE),
        ('RESERVATION_CREATED',            'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_APPROVAL_REQUIRED',  'RESTAURANT',  'reservations', '/restaurant-portal?tab=more',               FALSE, TRUE,  FALSE),
        ('RESERVATION_AWAITING_DEPOSIT',   'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_CONFIRMED',          'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_REMINDER',           'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_SEATED',             'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_COMPLETED',          'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_CANCELLED',          'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_REJECTED',           'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_NO_SHOW',            'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('CUSTOM_MEAL_CREATED',            'QUOTE',       'orders',       '/custom',                                   FALSE, FALSE, FALSE),
        ('CUSTOM_MEAL_INVITATION_SENT',    'QUOTE',       'orders',       '/restaurant-portal',                        FALSE, FALSE, FALSE),
        ('CUSTOM_MEAL_QUOTE_RECEIVED',     'QUOTE',       'orders',       '/custom',                                   FALSE, FALSE, FALSE),
        ('CUSTOM_MEAL_QUOTE_ACCEPTED',     'QUOTE',       'orders',       '/restaurant-portal',                        FALSE, FALSE, FALSE),
        ('CUSTOM_MEAL_READY',              'QUOTE',       'orders',       '/custom',                                   FALSE, FALSE, FALSE),
        ('PAYMENT_INITIATED',              'PAYMENT',     'payments',     '/payments',                                 FALSE, FALSE, FALSE),
        ('PAYMENT_CONFIRMED',              'PAYMENT',     'payments',     '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('PAYMENT_FAILED',                 'PAYMENT',     'payments',     '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('REFUND_REQUESTED',               'PAYMENT',     'payments',     '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('REFUND_PROCESSED',               'PAYMENT',     'payments',     '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('SETTLEMENT_GENERATED',           'PAYMENT',     'payments',     '/restaurant-portal?tab=money',              FALSE, FALSE, FALSE),
        ('DISPUTE_OPENED',                 'PAYMENT',     'payments',     '/restaurant-portal?tab=money',              FALSE, FALSE, FALSE),
        ('REVIEW_SUBMITTED',               'REVIEW',      'staff',        '/restaurant-portal?tab=more',               TRUE,  FALSE, TRUE),
        ('REVIEW_RESPONSE_PUBLISHED',      'REVIEW',      'orders',       '/orders',                                   TRUE,  FALSE, TRUE),
        ('REVIEW_MODERATED',               'REVIEW',      'staff',        '/notifications',                            FALSE, FALSE, FALSE),
        ('SECURITY_LOGIN_ALERT',           'SECURITY',    'staff',        '/profile',                                  FALSE, TRUE,  FALSE),
        ('SECURITY_PASSWORD_CHANGED',      'SECURITY',    'staff',        '/profile',                                  FALSE, TRUE,  FALSE),
        ('SECURITY_DEVICE_LINKED',         'SECURITY',    'staff',        '/profile',                                  FALSE, TRUE,  FALSE),
        ('PROMOTIONAL_CAMPAIGN',           'PROMOTION',   'promotions',   '/explore',                                  TRUE,  FALSE, TRUE),
        ('SYSTEM_ANNOUNCEMENT',            'SYSTEM',      'staff',        '/notifications',                            TRUE,  FALSE, TRUE),
        ('STAFF_INVITATION',               'STAFF',       'staff',        '/auth/staff-invite',                        FALSE, FALSE, FALSE),
        ('ADMIN_NEW_APPLICATION',          'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_SLA_BREACH',               'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_PAYOUTS_PAUSED',           'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_KITCHEN_OFFLINE',          'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_CASH_LIMIT_REACHED',       'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_RECONCILIATION_MISMATCH',  'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_DAILY_DIGEST',             'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_NOTIFICATION_BACKLOG',     'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_PROMO_BUDGET_80',          'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_FLAG_PAUSED',              'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_SLO_BURN',                 'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_HANDOFF_LOCKED',           'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE)
    ) AS v(event_type, category, android_channel, url_template, user_can_mute, always_deliver, quiet_hours_apply)
    WHERE v.event_type = p_event_type;
$$;

INSERT INTO public.notification_templates (event_type, channel, locale, title_template, body_template)
VALUES
    ('ORDER_DELIVERY_ARRIVED', 'IN_APP', 'en', 'Your food is at the gate', 'Your order #{{order_number}} has arrived at the gate. Please meet your rider.'),
    ('ORDER_DELIVERY_ARRIVED', 'IN_APP', 'sw', 'Chakula chako kiko getini', 'Oda yako #{{order_number}} imefika getini. Tafadhali mpokelee mletaji.'),
    ('ORDER_DELIVERY_ARRIVED', 'PUSH',   'en', 'Your food is at the gate', 'Order #{{order_number}} has arrived at the gate.'),
    ('ORDER_DELIVERY_ARRIVED', 'PUSH',   'sw', 'Chakula chako kiko getini', 'Oda #{{order_number}} imefika getini.')
ON CONFLICT (event_type, channel, locale) DO NOTHING;

-- 4. Assign delivery member RPC
CREATE OR REPLACE FUNCTION public.assign_delivery_member_secure(
    p_order_id           VARCHAR(80),
    p_delivery_member_id VARCHAR(80) DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor          UUID := auth.uid();
    v_order          RECORD;
    v_member         RECORD;
    v_assigned_id    VARCHAR(80) := NULL;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT o.*, r.owner_user_id
    INTO v_order
    FROM public.orders o
    JOIN public.restaurants r ON r.id = o.restaurant_id
    WHERE o.id = p_order_id
    FOR UPDATE OF o;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order % does not exist.', p_order_id;
    END IF;

    IF NOT (
        public.is_admin(v_actor)
        OR v_actor = v_order.owner_user_id
        OR public.has_restaurant_permission(v_actor, v_order.restaurant_id, 'MANAGE_ORDERS')
    ) THEN
        RAISE EXCEPTION '403 Forbidden: MANAGE_ORDERS authority required to assign delivery.';
    END IF;

    IF COALESCE(v_order.dining_option, 'Delivery') <> 'Delivery' THEN
        RAISE EXCEPTION '400 Bad Request: Order % is not a delivery order.', p_order_id;
    END IF;

    IF p_delivery_member_id IS NOT NULL THEN
        SELECT rm.*
        INTO v_member
        FROM public.restaurant_members rm
        WHERE rm.id = p_delivery_member_id
          AND rm.restaurant_id = v_order.restaurant_id
          AND rm.is_active = TRUE
          AND rm.status = 'ACTIVE'
          AND rm.role = 'DELIVERY'::public.restaurant_member_role_enum;

        IF NOT FOUND THEN
            RAISE EXCEPTION '400 Bad Request: Delivery member % must be an ACTIVE DELIVERY member of this restaurant.', p_delivery_member_id;
        END IF;

        IF v_member.branch_id IS NOT NULL AND v_order.branch_id IS NOT NULL AND v_member.branch_id IS DISTINCT FROM v_order.branch_id THEN
            RAISE EXCEPTION '400 Bad Request: Delivery member % belongs to a different branch.', p_delivery_member_id;
        END IF;

        v_assigned_id := v_member.id;
    ELSE
        -- "I deliver myself": record actor's active member row if one exists
        SELECT rm.id
        INTO v_assigned_id
        FROM public.restaurant_members rm
        WHERE rm.user_id = v_actor
          AND rm.restaurant_id = v_order.restaurant_id
          AND rm.is_active = TRUE
          AND rm.status = 'ACTIVE'
        LIMIT 1;
    END IF;

    UPDATE public.orders
    SET delivery_member_id = v_assigned_id,
        updated_at = clock_timestamp()
    WHERE id = p_order_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'order_id', p_order_id,
        'delivery_member_id', v_assigned_id
    );
END;
$$;

REVOKE ALL ON FUNCTION public.assign_delivery_member_secure(VARCHAR, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_delivery_member_secure(VARCHAR, VARCHAR) TO authenticated, service_role;

-- 5. Update confirm_cash_received_secure so assigned ACTIVE DELIVERY member can also confirm cash upon handoff
CREATE OR REPLACE FUNCTION public.confirm_cash_received_secure(
    p_order_id VARCHAR(80),
    p_amount_tzs BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_order RECORD;
    v_snap RECORD;
    v_dispute_id UUID;
    v_receivable_due BIGINT := 0;
    v_batch_id UUID := NULL;
    v_promo_batch_id UUID := NULL;
    v_receipt_no VARCHAR(30) := NULL;
    v_is_assigned_driver BOOLEAN := FALSE;
BEGIN
    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '404 Not Found: Order % does not exist.', p_order_id; END IF;

    IF auth.role() IS DISTINCT FROM 'service_role' THEN
        SELECT EXISTS (
            SELECT 1 FROM public.restaurant_members rm
            WHERE rm.id = v_order.delivery_member_id
              AND rm.user_id = v_uid
              AND rm.restaurant_id = v_order.restaurant_id
              AND rm.is_active = TRUE
              AND rm.status = 'ACTIVE'
        ) INTO v_is_assigned_driver;

        IF v_uid IS NULL OR (
            NOT public.is_admin(v_uid)
            AND NOT public.has_restaurant_permission(v_uid, v_order.restaurant_id, 'MANAGE_ORDERS')
            AND NOT v_is_assigned_driver
        ) THEN
            RAISE EXCEPTION '403 Forbidden: MANAGE_ORDERS, assigned delivery member, or admin access required.';
        END IF;
    END IF;

    IF v_order.payment_method IS DISTINCT FROM 'CASH'::public.payment_method_enum THEN
        RAISE EXCEPTION '400 Bad Request: Order % is not a cash order.', p_order_id;
    END IF;

    IF v_order.status = 'COMPLETED' AND v_order.cash_confirmed_at IS NOT NULL THEN
        SELECT receipt_number INTO v_receipt_no FROM public.payment_receipts WHERE order_id = v_order.id LIMIT 1;
        RETURN jsonb_build_object(
            'success', TRUE, 'idempotent', TRUE, 'order_id', v_order.id,
            'cash_collected_tzs', v_order.cash_collected_tzs, 'receipt_number', v_receipt_no
        );
    END IF;

    IF v_order.status NOT IN ('READY'::public.order_status_enum, 'OUT_FOR_DELIVERY'::public.order_status_enum) THEN
        RAISE EXCEPTION '409 Conflict: Order must be READY or OUT_FOR_DELIVERY before confirming cash (current: %).', v_order.status;
    END IF;

    -- P9-4: cash on a code-protected delivery is confirmed only by complete_delivery_secure,
    -- which marks this transaction with mlohub.handoff_completion = <order id>.
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND COALESCE(current_setting('mlohub.handoff_completion', TRUE), '') IS DISTINCT FROM v_order.id
       AND EXISTS (
           SELECT 1 FROM public.order_handoff_codes h
           WHERE h.order_id = v_order.id AND h.verified_at IS NULL
       ) THEN
        RAISE EXCEPTION '409 Conflict: HANDOFF_CODE_REQUIRED: Order % needs the customer''s 4-digit code (complete it from Deliveries).', p_order_id;
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.financial_disputes fd
        WHERE fd.entity_type = 'ORDER' AND fd.entity_id = p_order_id
          AND fd.reason_code = 'CASH_AMOUNT_MISMATCH'
          AND fd.status IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW')
    ) THEN
        RAISE EXCEPTION '409 Conflict: Cash confirmation for order % is already under admin review.', p_order_id;
    END IF;

    IF p_amount_tzs IS NULL OR p_amount_tzs < 0 THEN
        RAISE EXCEPTION '400 Bad Request: Cash amount must be non-negative.';
    END IF;

    IF p_amount_tzs <> v_order.total_tzs THEN
        INSERT INTO public.financial_disputes (
            dispute_type, entity_type, entity_id, customer_user_id, restaurant_id,
            disputed_amount_tzs, opened_by, reason_code, description, status
        ) VALUES (
            'PAYMENT_MISMATCH'::public.financial_dispute_type_enum, 'ORDER', v_order.id,
            v_order.user_id, v_order.restaurant_id, ABS(v_order.total_tzs - p_amount_tzs),
            COALESCE(v_uid, v_order.user_id), 'CASH_AMOUNT_MISMATCH',
            'Restaurant reported cash received TZS ' || p_amount_tzs::TEXT || ' vs order total TZS ' || v_order.total_tzs::TEXT,
            'UNDER_REVIEW'::public.financial_dispute_status_enum
        ) RETURNING id INTO v_dispute_id;

        RETURN jsonb_build_object(
            'success', TRUE, 'disputed', TRUE, 'dispute_id', v_dispute_id,
            'expected_total_tzs', v_order.total_tzs, 'reported_amount_tzs', p_amount_tzs
        );
    END IF;

    SELECT * INTO v_snap FROM public.order_financial_snapshots WHERE order_id = v_order.id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '500 Internal Error: Missing order_financial_snapshots for cash order %.', v_order.id;
    END IF;

    v_receivable_due := COALESCE(v_snap.platform_commission_tzs, 0) + COALESCE(v_snap.customer_service_fee_tzs, 0);
    IF v_receivable_due > 0 THEN
        v_batch_id := public.post_restaurant_ledger_movement_internal(
            v_order.restaurant_id, 'CASH_COMMISSION_DUE'::public.financial_entry_type_enum,
            'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum,
            'DEBIT'::public.financial_direction_enum, v_receivable_due,
            'cash_commission:' || v_order.id,
            'Cash order commission & service fee for ' || v_order.order_number,
            'ORDER', v_order.id,
            jsonb_build_object('order_number', v_order.order_number, 'cash_collected_tzs', p_amount_tzs)
        );
    END IF;

    IF COALESCE(v_order.platform_funded_discount_tzs, 0) > 0 THEN
        v_promo_batch_id := public.post_restaurant_ledger_movement_internal(
            v_order.restaurant_id, 'PROMOTION_PLATFORM_FUNDED'::public.financial_entry_type_enum,
            'RESTAURANT_PAYABLE'::public.financial_account_type_enum,
            'CREDIT'::public.financial_direction_enum, v_order.platform_funded_discount_tzs,
            'cash_promo_platform:' || v_order.id,
            'Platform-funded promotion reimbursement for cash order ' || v_order.order_number,
            'ORDER', v_order.id,
            jsonb_build_object('order_number', v_order.order_number, 'platform_funded_discount_tzs', v_order.platform_funded_discount_tzs)
        );
    END IF;

    UPDATE public.orders
    SET status = 'COMPLETED'::public.order_status_enum,
        payment_status = 'SUCCESS'::public.payment_status_enum,
        cash_collected_tzs = p_amount_tzs,
        cash_confirmed_at = clock_timestamp(),
        cash_confirmed_by = v_uid,
        completed_at = COALESCE(completed_at, clock_timestamp()),
        updated_at = clock_timestamp()
    WHERE id = v_order.id;

    PERFORM public._evaluate_restaurant_cash_debt_limit(v_order.restaurant_id);

    BEGIN
        v_receipt_no := public._issue_payment_receipt_internal(NULL, v_order.id);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO public.receipt_issue_failures (payment_id, order_id, error_message)
        VALUES (NULL, v_order.id, SQLERRM);
        v_receipt_no := NULL;
    END;

    RETURN jsonb_build_object(
        'success', TRUE, 'disputed', FALSE, 'order_id', v_order.id,
        'cash_collected_tzs', p_amount_tzs, 'receivable_posted_tzs', v_receivable_due,
        'batch_id', v_batch_id, 'promo_batch_id', v_promo_batch_id, 'receipt_number', v_receipt_no
    );
END;
$$;

-- 6. Recreate transition_restaurant_order from 20261214000009 + handoff code generation on OUT_FOR_DELIVERY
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

    -- P9-4: an order waiting for its 4-digit handoff code can only be completed through
    -- complete_delivery_secure (right code, or the photo + note fallback). No bypass here.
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

    -- P9-4: Generate 4-digit handoff code when moving OUT_FOR_DELIVERY under any required rule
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
                        'handoff_code', v_handoff_code,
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
        'handoff_code_required',    (v_required_reason IS NOT NULL)
    );
END;
$$;

-- 7. Driver "Arrived" notification RPC
CREATE OR REPLACE FUNCTION public.mark_delivery_arrived_secure(p_order_id VARCHAR(80))
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor              UUID := auth.uid();
    v_order              RECORD;
    v_is_assigned_driver BOOLEAN := FALSE;
    v_arrived_at         TIMESTAMPTZ;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order % does not exist.', p_order_id;
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.restaurant_members rm
        WHERE rm.id = v_order.delivery_member_id
          AND rm.user_id = v_actor
          AND rm.restaurant_id = v_order.restaurant_id
          AND rm.is_active = TRUE
          AND rm.status = 'ACTIVE'
    ) INTO v_is_assigned_driver;

    IF NOT (
        v_is_assigned_driver
        OR public.is_admin(v_actor)
        OR public.has_restaurant_permission(v_actor, v_order.restaurant_id, 'MANAGE_ORDERS')
    ) THEN
        RAISE EXCEPTION '403 Forbidden: Only the assigned delivery member or manager can mark arrived.';
    END IF;

    IF v_order.status IS DISTINCT FROM 'OUT_FOR_DELIVERY'::public.order_status_enum THEN
        RAISE EXCEPTION '409 Conflict: Order % must be OUT_FOR_DELIVERY (current: %).', p_order_id, v_order.status;
    END IF;

    v_arrived_at := COALESCE(v_order.delivery_arrived_at, clock_timestamp());

    UPDATE public.orders
    SET delivery_arrived_at = v_arrived_at,
        updated_at = clock_timestamp()
    WHERE id = p_order_id;

    IF v_order.user_id IS NOT NULL THEN
        INSERT INTO public.notification_event_outbox (
            event_type, aggregate_type, aggregate_id, payload, idempotency_key
        ) VALUES (
            'ORDER_DELIVERY_ARRIVED'::public.notification_event_type_enum,
            'ORDER',
            v_order.id,
            jsonb_build_object(
                'recipient_user_id', v_order.user_id,
                'order_id', v_order.id,
                'order_number', v_order.order_number
            ),
            'delivery_arrived:' || v_order.id
        ) ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'order_id', p_order_id,
        'delivery_arrived_at', v_arrived_at
    );
END;
$$;

REVOKE ALL ON FUNCTION public.mark_delivery_arrived_secure(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_delivery_arrived_secure(VARCHAR) TO authenticated, service_role;

-- 8. Complete delivery with 4-digit handoff code (or photo+note unverified fallback)
CREATE OR REPLACE FUNCTION public.complete_delivery_secure(
    p_order_id               VARCHAR(80),
    p_code                   TEXT   DEFAULT NULL,
    p_unverified_photo_url   TEXT   DEFAULT NULL,
    p_unverified_note        TEXT   DEFAULT NULL,
    p_cash_collected_tzs     BIGINT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor              UUID := auth.uid();
    v_order              RECORD;
    v_handoff            RECORD;
    v_is_assigned_driver BOOLEAN := FALSE;
    v_expected_hash      TEXT;
    v_new_attempts       INTEGER;
    v_is_locked          BOOLEAN := FALSE;
    v_support_case_id    UUID := NULL;
    v_mgr                RECORD;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT o.*, r.owner_user_id
    INTO v_order
    FROM public.orders o
    JOIN public.restaurants r ON r.id = o.restaurant_id
    WHERE o.id = p_order_id
    FOR UPDATE OF o;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order % does not exist.', p_order_id;
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.restaurant_members rm
        WHERE rm.id = v_order.delivery_member_id
          AND rm.user_id = v_actor
          AND rm.restaurant_id = v_order.restaurant_id
          AND rm.is_active = TRUE
          AND rm.status = 'ACTIVE'
    ) INTO v_is_assigned_driver;

    IF NOT (
        v_is_assigned_driver
        OR public.is_admin(v_actor)
        OR v_actor = v_order.owner_user_id
        OR public.has_restaurant_permission(v_actor, v_order.restaurant_id, 'MANAGE_ORDERS')
    ) THEN
        RAISE EXCEPTION '403 Forbidden: Only the assigned delivery member or manager can complete delivery.';
    END IF;

    IF v_order.status = 'COMPLETED'::public.order_status_enum THEN
        RETURN jsonb_build_object(
            'success', TRUE,
            'idempotent', TRUE,
            'order_id', v_order.id,
            'handoff_verified', COALESCE(v_order.handoff_verified, TRUE)
        );
    END IF;

    IF v_order.status IS DISTINCT FROM 'OUT_FOR_DELIVERY'::public.order_status_enum THEN
        RAISE EXCEPTION '409 Conflict: Order % must be OUT_FOR_DELIVERY (current: %).', p_order_id, v_order.status;
    END IF;

    SELECT * INTO v_handoff
    FROM public.order_handoff_codes
    WHERE order_id = p_order_id
    FOR UPDATE;

    -- Case A: Handoff code not required -> complete directly
    IF NOT FOUND THEN
        IF v_order.payment_method = 'CASH'::public.payment_method_enum
           AND v_order.payment_status = 'PENDING_CASH'::public.payment_status_enum THEN
            PERFORM set_config('mlohub.handoff_completion', v_order.id, TRUE);
            PERFORM public.confirm_cash_received_secure(
                v_order.id,
                COALESCE(p_cash_collected_tzs, v_order.total_tzs)
            );
        END IF;

        UPDATE public.orders
        SET status = 'COMPLETED'::public.order_status_enum,
            handoff_verified = TRUE,
            completed_at = COALESCE(completed_at, clock_timestamp()),
            updated_at = clock_timestamp()
        WHERE id = p_order_id;

        RETURN jsonb_build_object(
            'success', TRUE,
            'order_id', p_order_id,
            'handoff_verified', TRUE
        );
    END IF;

    -- Case B: Unverified fallback ("Can't get the code": photo + note)
    IF NULLIF(trim(COALESCE(p_unverified_photo_url, '')), '') IS NOT NULL
       AND length(trim(COALESCE(p_unverified_note, ''))) >= 3 THEN
        IF v_order.payment_method = 'CASH'::public.payment_method_enum
           AND v_order.payment_status = 'PENDING_CASH'::public.payment_status_enum THEN
            PERFORM set_config('mlohub.handoff_completion', v_order.id, TRUE);
            PERFORM public.confirm_cash_received_secure(
                v_order.id,
                COALESCE(p_cash_collected_tzs, v_order.total_tzs)
            );
        END IF;

        UPDATE public.orders
        SET status = 'COMPLETED'::public.order_status_enum,
            handoff_verified = FALSE,
            handoff_unverified_photo_url = trim(p_unverified_photo_url),
            handoff_unverified_note = trim(p_unverified_note),
            completed_at = COALESCE(completed_at, clock_timestamp()),
            updated_at = clock_timestamp()
        WHERE id = p_order_id;

        SELECT id INTO v_support_case_id
        FROM public.support_cases
        WHERE order_id = v_order.id
          AND category = 'UNVERIFIED_DELIVERY'
        LIMIT 1;

        IF v_support_case_id IS NULL THEN
            INSERT INTO public.support_cases (
                case_number, source, source_id, requester_type, requester_user_id,
                order_id, restaurant_id, category, subject, priority, status,
                first_response_due_at, resolution_due_at
            ) VALUES (
                'CASE-UD-' || upper(substr(md5(v_order.id || ':' || clock_timestamp()::TEXT), 1, 8)),
                'ORDER_ISSUE',
                v_order.id,
                'RESTAURANT',
                v_actor,
                v_order.id,
                v_order.restaurant_id,
                'UNVERIFIED_DELIVERY',
                'Unverified delivery handoff for order ' || v_order.order_number,
                'P2',
                'NEW',
                clock_timestamp() + INTERVAL '2 hours',
                clock_timestamp() + INTERVAL '24 hours'
            )
            RETURNING id INTO v_support_case_id;
        END IF;

        RETURN jsonb_build_object(
            'success', TRUE,
            'order_id', p_order_id,
            'handoff_verified', FALSE,
            'support_case_id', v_support_case_id
        );
    END IF;

    -- Case C: Code verification (5 wrong tries lock and alert manager + admin)
    IF v_handoff.locked_at IS NOT NULL OR v_handoff.attempts >= 5 THEN
        RETURN jsonb_build_object(
            'success', FALSE,
            'error_code', 'HANDOFF_LOCKED',
            'locked', TRUE,
            'attempts', v_handoff.attempts
        );
    END IF;

    v_expected_hash := encode(sha256((v_order.id || ':' || trim(COALESCE(p_code, '')))::bytea), 'hex');
    IF v_expected_hash IS DISTINCT FROM v_handoff.code_hash THEN
        v_new_attempts := v_handoff.attempts + 1;
        v_is_locked := (v_new_attempts >= 5);

        UPDATE public.order_handoff_codes
        SET attempts = v_new_attempts,
            locked_at = CASE WHEN v_is_locked THEN COALESCE(locked_at, clock_timestamp()) ELSE NULL END
        WHERE order_id = p_order_id;

        IF v_is_locked THEN
            PERFORM public._emit_staff_alert_internal(
                'ADMIN_HANDOFF_LOCKED',
                'handoff_locked:' || v_order.id,
                'Delivery handoff code locked',
                'Msimbo wa kupokea umefungwa',
                'Order #' || v_order.order_number || ' locked after 5 failed handoff code attempts.',
                'Oda #' || v_order.order_number || ' imefungwa baada ya majaribio 5 yasiyo sahihi.',
                jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number),
                NULL,
                v_order.restaurant_id
            );

            FOR v_mgr IN
                SELECT DISTINCT rm.user_id
                FROM public.restaurant_members rm
                WHERE rm.restaurant_id = v_order.restaurant_id
                  AND rm.is_active = TRUE
                  AND rm.status = 'ACTIVE'
                  AND rm.role IN ('OWNER'::public.restaurant_member_role_enum, 'MANAGER'::public.restaurant_member_role_enum)
            LOOP
                INSERT INTO public.notifications (
                    user_id, type, category,
                    title_en, title_sw, message_en, message_sw,
                    order_id, restaurant_id, dedupe_key, data
                ) VALUES (
                    v_mgr.user_id,
                    'ADMIN_HANDOFF_LOCKED',
                    'RESTAURANT',
                    'Handoff code locked: #' || v_order.order_number,
                    'Msimbo umefungwa: #' || v_order.order_number,
                    '5 wrong handoff code attempts were entered for order #' || v_order.order_number || '.',
                    'Majaribio 5 yasiyo sahihi yameingizwa kwa oda #' || v_order.order_number || '.',
                    v_order.id,
                    v_order.restaurant_id,
                    'mgr_handoff_locked:' || v_order.id,
                    jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number)
                ) ON CONFLICT (user_id, dedupe_key) DO NOTHING;
            END LOOP;
        END IF;

        RETURN jsonb_build_object(
            'success', FALSE,
            'error_code', 'INVALID_HANDOFF_CODE',
            'locked', v_is_locked,
            'attempts', v_new_attempts,
            'attempts_remaining', GREATEST(0, 5 - v_new_attempts)
        );
    END IF;

    -- Valid code!
    UPDATE public.order_handoff_codes
    SET verified_at = COALESCE(verified_at, clock_timestamp())
    WHERE order_id = p_order_id;

    IF v_order.payment_method = 'CASH'::public.payment_method_enum
       AND v_order.payment_status = 'PENDING_CASH'::public.payment_status_enum THEN
        PERFORM set_config('mlohub.handoff_completion', v_order.id, TRUE);
        PERFORM public.confirm_cash_received_secure(
            v_order.id,
            COALESCE(p_cash_collected_tzs, v_order.total_tzs)
        );
    END IF;

    UPDATE public.orders
    SET status = 'COMPLETED'::public.order_status_enum,
        handoff_verified = TRUE,
        completed_at = COALESCE(completed_at, clock_timestamp()),
        updated_at = clock_timestamp()
    WHERE id = p_order_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'order_id', p_order_id,
        'handoff_verified', TRUE
    );
END;
$$;

REVOKE ALL ON FUNCTION public.complete_delivery_secure(VARCHAR, TEXT, TEXT, TEXT, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_delivery_secure(VARCHAR, TEXT, TEXT, TEXT, BIGINT) TO authenticated, service_role;

-- 9. Minimal-field Delivery Member orders RPC (never exposes handoff code or full customer phone)
CREATE OR REPLACE FUNCTION public.get_delivery_member_orders_secure()
RETURNS TABLE (
    order_id              VARCHAR(80),
    order_number          VARCHAR(50),
    customer_first_name   TEXT,
    customer_phone_masked TEXT,
    delivery_address      VARCHAR(255),
    landmark              TEXT,
    delivery_lat          DOUBLE PRECISION,
    delivery_lng          DOUBLE PRECISION,
    items_count           INTEGER,
    payment_method        TEXT,
    amount_to_collect_tzs BIGINT,
    requires_handoff_code BOOLEAN,
    handoff_locked        BOOLEAN,
    delivery_arrived_at   TIMESTAMPTZ,
    status                TEXT,
    out_for_delivery_at   TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    RETURN QUERY
    SELECT
        o.id AS order_id,
        o.order_number,
        split_part(COALESCE(NULLIF(trim(p.full_name), ''), 'Customer'), ' ', 1) AS customer_first_name,
        public.mask_phone_number(COALESCE(NULLIF(trim(o.customer_phone), ''), p.phone)) AS customer_phone_masked,
        o.delivery_address,
        o.special_instructions AS landmark,
        dq.destination_latitude AS delivery_lat,
        dq.destination_longitude AS delivery_lng,
        COALESCE((SELECT SUM(oi.quantity)::INTEGER FROM public.order_items oi WHERE oi.order_id = o.id), 0) AS items_count,
        o.payment_method::TEXT AS payment_method,
        CASE
            WHEN o.payment_method = 'CASH'::public.payment_method_enum
                 AND o.payment_status = 'PENDING_CASH'::public.payment_status_enum
            THEN o.total_tzs::BIGINT
            ELSE 0::BIGINT
        END AS amount_to_collect_tzs,
        (ohc.order_id IS NOT NULL) AS requires_handoff_code,
        (ohc.locked_at IS NOT NULL OR COALESCE(ohc.attempts, 0) >= 5) AS handoff_locked,
        o.delivery_arrived_at,
        o.status::TEXT AS status,
        o.out_for_delivery_at
    FROM public.orders o
    JOIN public.restaurant_members rm
      ON rm.id = o.delivery_member_id
     AND rm.user_id = v_uid
     AND rm.restaurant_id = o.restaurant_id
     AND rm.is_active = TRUE
     AND rm.status = 'ACTIVE'
    LEFT JOIN public.profiles p ON p.id = o.user_id
    LEFT JOIN public.delivery_quotes dq ON dq.id = o.delivery_quote_id
    LEFT JOIN public.order_handoff_codes ohc ON ohc.order_id = o.id
    WHERE o.status IN ('READY'::public.order_status_enum, 'OUT_FOR_DELIVERY'::public.order_status_enum)
    ORDER BY o.out_for_delivery_at DESC NULLS LAST, o.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_delivery_member_orders_secure() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_delivery_member_orders_secure() TO authenticated, service_role;

-- 10. Customer delivery info RPC (shows driver first name, masked phone, arrived time, and customer's 4-digit code)
CREATE OR REPLACE FUNCTION public.get_customer_delivery_info_secure(p_order_id VARCHAR(80))
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid                 UUID := auth.uid();
    v_order               RECORD;
    v_driver_first_name   TEXT := NULL;
    v_driver_phone_masked TEXT := NULL;
    v_handoff              RECORD;
    v_code                TEXT := NULL;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order % does not exist.', p_order_id;
    END IF;

    IF v_order.user_id IS DISTINCT FROM v_uid AND NOT public.has_admin_permission('ops.view') THEN
        RAISE EXCEPTION '403 Forbidden: Only the order customer can view delivery handoff info.';
    END IF;

    IF v_order.delivery_member_id IS NOT NULL THEN
        SELECT
            split_part(COALESCE(NULLIF(trim(p.full_name), ''), 'Rider'), ' ', 1),
            public.mask_phone_number(p.phone)
        INTO v_driver_first_name, v_driver_phone_masked
        FROM public.restaurant_members rm
        JOIN public.profiles p ON p.id = rm.user_id
        WHERE rm.id = v_order.delivery_member_id;
    END IF;

    SELECT * INTO v_handoff FROM public.order_handoff_codes WHERE order_id = p_order_id;

    IF FOUND AND v_order.user_id = v_uid THEN
        SELECT n.data->>'handoff_code'
        INTO v_code
        FROM public.notifications n
        WHERE n.user_id = v_uid
          AND n.dedupe_key = 'handoff_code:' || v_order.id
        LIMIT 1;
    END IF;

    RETURN jsonb_build_object(
        'order_id', v_order.id,
        'driver_first_name', v_driver_first_name,
        'driver_phone_masked', v_driver_phone_masked,
        'delivery_arrived_at', v_order.delivery_arrived_at,
        'requires_handoff_code', (v_handoff.order_id IS NOT NULL),
        'handoff_locked', (v_handoff.locked_at IS NOT NULL OR COALESCE(v_handoff.attempts, 0) >= 5),
        'handoff_verified', v_order.handoff_verified,
        'handoff_code', v_code,
        'amount_to_collect_tzs', CASE
            WHEN v_order.payment_method = 'CASH'::public.payment_method_enum
                 AND v_order.payment_status = 'PENDING_CASH'::public.payment_status_enum
            THEN v_order.total_tzs
            ELSE 0
        END
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_customer_delivery_info_secure(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_customer_delivery_info_secure(VARCHAR) TO authenticated, service_role;
