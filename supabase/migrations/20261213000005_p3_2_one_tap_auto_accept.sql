-- ============================================================================
-- Migration: 20261213000005_p3_2_one_tap_auto_accept.sql
-- Prompt P3-2: One-Tap Accept, Fewer Steps (PENDING -> PREPARING), Safe Auto-Accept,
--              Delay +30, Order Settings, and Branch Test Order
--   1. Branch columns: usual_prep_minutes, auto_accept_enabled, auto_accept_max_tzs,
--      auto_accept_max_items, kitchen_staff_can_accept
--   2. Order columns: auto_accepted, is_test_order
--   3. update_branch_order_settings_secure (OWNER/MANAGER/ADMIN)
--   4. create_branch_test_order_secure (non-paid branch-only test order for production)
--   5. maybe_auto_accept_order(p_order_id) called from confirm_payment_webhook_rpc in same tx
--   6. transition_restaurant_order recreated from 20261213000001:
--      - PENDING -> PREPARING directly (sets accepted_at + preparing_at together)
--      - CHEF may accept only when branch.kitchen_staff_can_accept = TRUE
--   7. delay_restaurant_order_secure recreated from 20261202000005: allows +30 min
--   8. _portal_order_card_json & get_portal_workspace updated with new fields
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. SCHEMA COLUMNS
-- ----------------------------------------------------------------------------
ALTER TABLE public.restaurant_branches
    ADD COLUMN IF NOT EXISTS usual_prep_minutes INTEGER NOT NULL DEFAULT 20
        CHECK (usual_prep_minutes BETWEEN 5 AND 120),
    ADD COLUMN IF NOT EXISTS auto_accept_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS auto_accept_max_tzs INTEGER NOT NULL DEFAULT 150000
        CHECK (auto_accept_max_tzs BETWEEN 10000 AND 2000000),
    ADD COLUMN IF NOT EXISTS auto_accept_max_items INTEGER NOT NULL DEFAULT 15
        CHECK (auto_accept_max_items BETWEEN 1 AND 100),
    ADD COLUMN IF NOT EXISTS kitchen_staff_can_accept BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS auto_accepted BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS is_test_order BOOLEAN NOT NULL DEFAULT FALSE;

-- ----------------------------------------------------------------------------
-- 2. UPDATE BRANCH ORDER SETTINGS (OWNER / MANAGER / ADMIN ONLY)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_branch_order_settings_secure(
    p_branch_id UUID,
    p_usual_prep_minutes INTEGER DEFAULT NULL,
    p_auto_accept_enabled BOOLEAN DEFAULT NULL,
    p_auto_accept_max_tzs INTEGER DEFAULT NULL,
    p_auto_accept_max_items INTEGER DEFAULT NULL,
    p_kitchen_staff_can_accept BOOLEAN DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_branch RECORD;
    v_is_admin BOOLEAN := FALSE;
    v_role TEXT := NULL;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT b.*, r.owner_user_id
    INTO v_branch
    FROM public.restaurant_branches b
    JOIN public.restaurants r ON r.id = b.restaurant_id
    WHERE b.id = p_branch_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Branch % not found.', p_branch_id;
    END IF;

    v_is_admin := public.is_admin(v_uid);
    SELECT rm.role::TEXT INTO v_role
    FROM public.restaurant_members rm
    WHERE rm.restaurant_id = v_branch.restaurant_id
      AND rm.user_id = v_uid
      AND rm.is_active = TRUE;
    IF v_uid = v_branch.owner_user_id THEN
        v_role := 'OWNER';
    END IF;

    IF NOT (v_is_admin OR v_role IN ('OWNER', 'MANAGER')) THEN
        RAISE EXCEPTION '403 Forbidden: Only OWNER or MANAGER may update branch order settings.';
    END IF;

    IF p_usual_prep_minutes IS NOT NULL AND (p_usual_prep_minutes < 5 OR p_usual_prep_minutes > 120) THEN
        RAISE EXCEPTION '400 Bad Request: usual_prep_minutes must be between 5 and 120.';
    END IF;
    IF p_auto_accept_max_tzs IS NOT NULL AND (p_auto_accept_max_tzs < 10000 OR p_auto_accept_max_tzs > 2000000) THEN
        RAISE EXCEPTION '400 Bad Request: auto_accept_max_tzs must be between 10,000 and 2,000,000.';
    END IF;
    IF p_auto_accept_max_items IS NOT NULL AND (p_auto_accept_max_items < 1 OR p_auto_accept_max_items > 100) THEN
        RAISE EXCEPTION '400 Bad Request: auto_accept_max_items must be between 1 and 100.';
    END IF;

    UPDATE public.restaurant_branches
    SET usual_prep_minutes = COALESCE(p_usual_prep_minutes, usual_prep_minutes),
        base_prep_minutes = COALESCE(p_usual_prep_minutes, base_prep_minutes),
        auto_accept_enabled = COALESCE(p_auto_accept_enabled, auto_accept_enabled),
        auto_accept_max_tzs = COALESCE(p_auto_accept_max_tzs, auto_accept_max_tzs),
        auto_accept_max_items = COALESCE(p_auto_accept_max_items, auto_accept_max_items),
        kitchen_staff_can_accept = COALESCE(p_kitchen_staff_can_accept, kitchen_staff_can_accept),
        updated_at = clock_timestamp()
    WHERE id = p_branch_id;

    INSERT INTO public.restaurant_operational_audit_logs (
        restaurant_id, branch_id, action, actor_user_id, actor_role, reason,
        before_state, after_state
    ) VALUES (
        v_branch.restaurant_id,
        p_branch_id,
        'UPDATE_ORDER_SETTINGS',
        v_uid,
        COALESCE(v_role, 'ADMIN'),
        'Updated branch order settings',
        jsonb_build_object(
            'usual_prep_minutes', v_branch.usual_prep_minutes,
            'auto_accept_enabled', v_branch.auto_accept_enabled,
            'auto_accept_max_tzs', v_branch.auto_accept_max_tzs,
            'auto_accept_max_items', v_branch.auto_accept_max_items,
            'kitchen_staff_can_accept', v_branch.kitchen_staff_can_accept
        ),
        jsonb_build_object(
            'usual_prep_minutes', COALESCE(p_usual_prep_minutes, v_branch.usual_prep_minutes),
            'auto_accept_enabled', COALESCE(p_auto_accept_enabled, v_branch.auto_accept_enabled),
            'auto_accept_max_tzs', COALESCE(p_auto_accept_max_tzs, v_branch.auto_accept_max_tzs),
            'auto_accept_max_items', COALESCE(p_auto_accept_max_items, v_branch.auto_accept_max_items),
            'kitchen_staff_can_accept', COALESCE(p_kitchen_staff_can_accept, v_branch.kitchen_staff_can_accept)
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'branch_id', p_branch_id,
        'usual_prep_minutes', COALESCE(p_usual_prep_minutes, v_branch.usual_prep_minutes),
        'auto_accept_enabled', COALESCE(p_auto_accept_enabled, v_branch.auto_accept_enabled),
        'auto_accept_max_tzs', COALESCE(p_auto_accept_max_tzs, v_branch.auto_accept_max_tzs),
        'auto_accept_max_items', COALESCE(p_auto_accept_max_items, v_branch.auto_accept_max_items),
        'kitchen_staff_can_accept', COALESCE(p_kitchen_staff_can_accept, v_branch.kitchen_staff_can_accept)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.update_branch_order_settings_secure(UUID, INTEGER, BOOLEAN, INTEGER, INTEGER, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_branch_order_settings_secure(UUID, INTEGER, BOOLEAN, INTEGER, INTEGER, BOOLEAN) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. NON-PAID BRANCH TEST ORDER (SAFE FOR PRODUCTION — CANNOT BE CHARGED)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_branch_test_order_secure(p_branch_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_branch RECORD;
    v_order_id VARCHAR(80);
    v_order_num VARCHAR(40);
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT b.* INTO v_branch
    FROM public.restaurant_branches b
    WHERE b.id = p_branch_id AND b.is_active = TRUE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Active branch % not found.', p_branch_id;
    END IF;

    IF NOT public.is_admin(v_uid) AND NOT public.is_restaurant_member(v_branch.restaurant_id) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
    END IF;

    v_order_id := 'test_' || replace(gen_random_uuid()::TEXT, '-', '');
    v_order_num := 'TEST-' || upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 6));

    INSERT INTO public.orders (
        id, order_number, restaurant_id, branch_id, user_id,
        status, dining_option, payment_status,
        subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs,
        special_instructions, is_test_order, created_at, updated_at
    ) VALUES (
        v_order_id, v_order_num, v_branch.restaurant_id, p_branch_id, v_uid,
        'PENDING', 'Takeaway', 'PENDING',
        0, 0, 0, 0,
        'Test order (not charged) — verify kitchen sound & flow', TRUE, v_now, v_now
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'order_id', v_order_id,
        'order_number', v_order_num,
        'is_test_order', TRUE
    );
END;
$$;

REVOKE ALL ON FUNCTION public.create_branch_test_order_secure(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_branch_test_order_secure(UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. SERVER AUTO-ACCEPT ENGINE: maybe_auto_accept_order(p_order_id)
--    Called from confirm_payment_webhook_rpc in the SAME transaction.
-- ----------------------------------------------------------------------------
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

REVOKE ALL ON FUNCTION public.maybe_auto_accept_order(VARCHAR) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maybe_auto_accept_order(VARCHAR) TO service_role;

-- ----------------------------------------------------------------------------
-- 5. RECREATE confirm_payment_webhook_rpc FROM 20261202000003
--    ONLY change: calls public.maybe_auto_accept_order(v_payment.order_id)
--    in the same transaction right after marking payment SUCCESS on the order.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.confirm_payment_webhook_rpc(
  p_merchant_reference TEXT,
  p_gateway_reference TEXT,
  p_provider TEXT,
  p_collected_amount NUMERIC(12, 2),
  p_event_id TEXT,
  p_raw_payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $func$
DECLARE
  v_payment RECORD;
  v_existing_success_payment_id VARCHAR(80);
  v_custom_meal_req_id VARCHAR(80);
  v_accept_timeout_minutes INTEGER := 10;
  v_auto_accept_result JSONB := NULL;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;

  SELECT COALESCE(accept_timeout_minutes, 10)
  INTO v_accept_timeout_minutes
  FROM public.platform_operational_settings
  WHERE id = TRUE;
  v_accept_timeout_minutes := COALESCE(v_accept_timeout_minutes, 10);

  SELECT * INTO v_payment FROM public.payments
  WHERE merchant_reference = p_merchant_reference
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'PAYMENT_NOT_FOUND',
      'message', 'No transaction found for merchant reference: ' || p_merchant_reference
    );
  END IF;

  v_custom_meal_req_id := COALESCE(
    v_payment.custom_meal_request_id,
    v_payment.metadata->>'custom_meal_request_id'
  );

  IF upper(v_payment.provider) <> upper(p_provider)
     OR lower(p_provider) NOT IN ('clickpesa', 'selcom', 'sandbox')
     OR (v_payment.provider_reference IS NOT NULL AND v_payment.provider_reference <> p_gateway_reference) THEN
    RAISE EXCEPTION 'Payment provider/reference mismatch';
  END IF;

  IF COALESCE(
    p_raw_payload #>> '{data,collectedCurrency}',
    p_raw_payload ->> 'currency',
    p_raw_payload #>> '{data,currency}',
    'TZS'
  ) <> 'TZS' THEN
    RAISE EXCEPTION 'Payment currency mismatch';
  END IF;

  IF v_payment.status = 'REFUNDED' THEN
    RAISE EXCEPTION 'Refunded payment cannot be captured again';
  END IF;

  IF v_payment.order_id IS NOT NULL THEN
    PERFORM 1 FROM public.orders WHERE id = v_payment.order_id FOR UPDATE;
  END IF;

  IF v_payment.reservation_id IS NOT NULL THEN
    PERFORM 1 FROM public.reservations WHERE id = v_payment.reservation_id FOR UPDATE;
  END IF;

  IF v_custom_meal_req_id IS NOT NULL THEN
    PERFORM 1 FROM public.custom_meal_requests WHERE id = v_custom_meal_req_id FOR UPDATE;
  END IF;

  IF v_payment.status = 'SUCCESS' AND EXISTS (
    SELECT 1 FROM public.financial_posting_batches WHERE idempotency_key = 'payment:' || v_payment.id || ':capture'
  ) THEN
    RETURN jsonb_build_object(
      'success', true,
      'idempotent', true,
      'payment_id', v_payment.id,
      'order_id', v_payment.order_id,
      'message', 'Payment already confirmed and processed'
    );
  END IF;

  IF v_payment.status = 'SUCCESS' AND v_payment.duplicate_of_payment_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', true,
      'idempotent', true,
      'duplicate', true,
      'payment_id', v_payment.id,
      'duplicate_of_payment_id', v_payment.duplicate_of_payment_id,
      'message', 'Payment already recorded as duplicate'
    );
  END IF;

  v_existing_success_payment_id := NULL;
  IF v_payment.order_id IS NOT NULL THEN
    SELECT id INTO v_existing_success_payment_id
    FROM public.payments
    WHERE order_id = v_payment.order_id
      AND status = 'SUCCESS'
      AND id <> v_payment.id
      AND duplicate_of_payment_id IS NULL
    LIMIT 1;
  ELSIF v_payment.reservation_id IS NOT NULL THEN
    SELECT id INTO v_existing_success_payment_id
    FROM public.payments
    WHERE reservation_id = v_payment.reservation_id
      AND status = 'SUCCESS'
      AND id <> v_payment.id
      AND duplicate_of_payment_id IS NULL
    LIMIT 1;
  ELSIF v_custom_meal_req_id IS NOT NULL THEN
    SELECT id INTO v_existing_success_payment_id
    FROM public.payments
    WHERE (custom_meal_request_id = v_custom_meal_req_id OR metadata->>'custom_meal_request_id' = v_custom_meal_req_id)
      AND status = 'SUCCESS'
      AND id <> v_payment.id
      AND duplicate_of_payment_id IS NULL
    LIMIT 1;
  END IF;

  IF v_existing_success_payment_id IS NOT NULL THEN
    UPDATE public.payments
    SET status = 'SUCCESS',
        duplicate_of_payment_id = v_existing_success_payment_id,
        provider_transaction_id = COALESCE(p_gateway_reference, provider_transaction_id),
        confirmed_at = clock_timestamp(),
        paid_at = clock_timestamp(),
        webhook_verified = TRUE,
        gateway_response = p_raw_payload
    WHERE id = v_payment.id;

    INSERT INTO public.payment_events (
      payment_id, event_id, event_type, provider, status, amount_tzs,
      merchant_reference, provider_reference, raw_payload, actor_type
    ) VALUES (
      v_payment.id, p_event_id, 'PAYMENT_CONFIRMED_DUPLICATE', p_provider, 'SUCCESS', p_collected_amount,
      p_merchant_reference, p_gateway_reference, p_raw_payload, 'GATEWAY_WEBHOOK'
    );

    INSERT INTO public.payment_review_cases (
      payment_id, order_id, reason, amount_tzs, status
    ) VALUES (
      v_payment.id, v_payment.order_id, 'DUPLICATE_PAYMENT_FOR_ORDER', p_collected_amount, 'OPEN'
    )
    ON CONFLICT DO NOTHING;

    RETURN jsonb_build_object(
      'success', true,
      'duplicate', true,
      'payment_id', v_payment.id,
      'original_payment_id', v_existing_success_payment_id,
      'message', 'DUPLICATE_PAYMENT'
    );
  END IF;

  IF p_collected_amount IS NULL OR p_collected_amount <> v_payment.amount_tzs THEN
    UPDATE public.payments
    SET status = 'FAILED',
        failed_at = clock_timestamp(),
        failure_reason = 'Amount mismatch: expected ' || v_payment.amount_tzs || ' TZS, received ' || COALESCE(p_collected_amount::text, 'NULL') || ' TZS'
    WHERE id = v_payment.id;

    INSERT INTO public.payment_review_cases (
      payment_id, order_id, reason, amount_tzs, status
    ) VALUES (
      v_payment.id, v_payment.order_id, 'AMOUNT_MISMATCH', COALESCE(p_collected_amount, v_payment.amount_tzs), 'OPEN'
    )
    ON CONFLICT DO NOTHING;

    RETURN jsonb_build_object(
      'success', false,
      'error', 'AMOUNT_MISMATCH',
      'message', 'Collected amount does not match expected authoritative amount'
    );
  END IF;

  UPDATE public.payments
  SET status = 'SUCCESS',
      provider_transaction_id = COALESCE(p_gateway_reference, provider_transaction_id),
      confirmed_at = clock_timestamp(),
      paid_at = clock_timestamp(),
      webhook_verified = TRUE,
      gateway_response = p_raw_payload
  WHERE id = v_payment.id;

  INSERT INTO public.payment_events (
    payment_id, event_id, event_type, provider, status, amount_tzs,
    merchant_reference, provider_reference, raw_payload, actor_type
  ) VALUES (
    v_payment.id, p_event_id, 'PAYMENT_CONFIRMED', p_provider, 'SUCCESS', p_collected_amount,
    p_merchant_reference, p_gateway_reference, p_raw_payload, 'GATEWAY_WEBHOOK'
  );

  IF v_payment.order_id IS NOT NULL THEN
    UPDATE public.orders
    SET payment_status = 'SUCCESS',
        accept_by_at = COALESCE(accept_by_at, clock_timestamp() + make_interval(mins => v_accept_timeout_minutes)),
        updated_at = clock_timestamp()
    WHERE id = v_payment.order_id;
  END IF;

  IF v_payment.reservation_id IS NOT NULL THEN
    UPDATE public.reservations
    SET status = 'CONFIRMED',
        is_deposit_paid = true,
        deposit_amount_tzs = v_payment.amount_tzs,
        updated_at = clock_timestamp()
    WHERE id = v_payment.reservation_id;
  END IF;

  IF v_custom_meal_req_id IS NOT NULL THEN
    BEGIN
      PERFORM public.convert_custom_meal_to_order(v_custom_meal_req_id, v_payment.id);
      SELECT order_id INTO v_payment.order_id FROM public.payments WHERE id = v_payment.id;
      IF v_payment.order_id IS NOT NULL THEN
        UPDATE public.orders
        SET accept_by_at = COALESCE(accept_by_at, clock_timestamp() + make_interval(mins => v_accept_timeout_minutes)),
            updated_at = clock_timestamp()
        WHERE id = v_payment.order_id;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING '[confirm_payment_webhook_rpc] Custom meal conversion failed for payment % (request %): %',
        v_payment.id, v_custom_meal_req_id, SQLERRM;

      INSERT INTO public.payment_review_cases (
        payment_id, order_id, reason, amount_tzs, status
      ) VALUES (
        v_payment.id, v_payment.order_id, 'CUSTOM_MEAL_CONVERSION_FAILED', v_payment.amount_tzs, 'OPEN'
      )
      ON CONFLICT DO NOTHING;
    END;
  END IF;

  PERFORM public.finalize_payment_capture_rpc(
    v_payment.id,
    p_merchant_reference,
    p_gateway_reference,
    v_payment.amount_tzs,
    'payment:' || v_payment.id || ':capture'
  );

  -- Prompt P3-2: Safe auto-accept in the same transaction (never fails payment capture)
  IF v_payment.order_id IS NOT NULL THEN
    BEGIN
      v_auto_accept_result := public.maybe_auto_accept_order(v_payment.order_id);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING '[confirm_payment_webhook_rpc] maybe_auto_accept_order failed for order %: %',
        v_payment.order_id, SQLERRM;
    END;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'payment_id', v_payment.id,
    'order_id', v_payment.order_id,
    'reservation_id', v_payment.reservation_id,
    'custom_meal_request_id', v_custom_meal_req_id,
    'amount', v_payment.amount_tzs,
    'status', 'SUCCESS',
    'auto_accept', v_auto_accept_result
  );
END;
$func$;

REVOKE ALL ON FUNCTION public.confirm_payment_webhook_rpc(TEXT,TEXT,TEXT,NUMERIC,TEXT,JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_payment_webhook_rpc(TEXT,TEXT,TEXT,NUMERIC,TEXT,JSONB) TO service_role;

-- ----------------------------------------------------------------------------
-- 6. RECREATE transition_restaurant_order FROM 20261213000001
--    - Allows PENDING -> PREPARING directly (accept starts cooking; sets accepted_at + preparing_at)
--    - Keeps PENDING -> ACCEPTED and ACCEPTED -> PREPARING valid
--    - CHEF role may accept only when branch.kitchen_staff_can_accept = TRUE
-- ----------------------------------------------------------------------------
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
    IF v_is_accept_transition AND COALESCE(v_order.is_test_order, FALSE) = FALSE THEN
        PERFORM 1
        FROM public.payments
        WHERE order_id = p_order_id
          AND status = 'SUCCESS'
        LIMIT 1;

        IF NOT FOUND THEN
            RAISE EXCEPTION '402 Payment Required: Order % cannot be accepted -- no successful payment found.', p_order_id;
        END IF;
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

-- ----------------------------------------------------------------------------
-- 7. RECREATE delay_restaurant_order_secure FROM 20261202000005
--    ONLY change: allow +30 minutes (5, 10, 15, 30) and also enqueue P1-6 outbox row.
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

    IF p_minutes IS NULL OR p_minutes NOT IN (5, 10, 15, 30) THEN
        RAISE EXCEPTION '400 Bad Request: INVALID_DELAY_MINUTES: Delay must be 5, 10, 15, or 30 minutes.';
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

-- ----------------------------------------------------------------------------
-- 8. UPDATE _portal_order_card_json & get_portal_workspace WITH P3-2 FIELDS
-- ----------------------------------------------------------------------------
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
        'reminder_count', COALESCE((SELECT COUNT(*)::INTEGER FROM public.order_reminders r WHERE r.order_id = o.id), 0),
        'created_at', o.created_at,
        'updated_at', o.updated_at,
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
    WHERE o.id = p_order_id;
$$;

CREATE OR REPLACE FUNCTION public.get_portal_workspace(
    p_restaurant_id VARCHAR(80),
    p_branch_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_now TIMESTAMPTZ := clock_timestamp();
    v_today_start TIMESTAMPTZ := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_today_date DATE := (v_now AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE;
    v_restaurant JSONB;
    v_branches JSONB;
    v_active_orders JSONB;
    v_counts JSONB;
    v_today_summary JSONB := NULL;
    v_last_updated_at TIMESTAMPTZ;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF NOT public.is_admin(v_uid) AND NOT public.is_restaurant_member(p_restaurant_id) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
    END IF;

    IF p_branch_id IS NOT NULL THEN
        PERFORM 1
        FROM public.restaurant_branches
        WHERE id = p_branch_id AND restaurant_id = p_restaurant_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION '404 Not Found: Branch % does not belong to restaurant %.', p_branch_id, p_restaurant_id;
        END IF;
    END IF;

    SELECT jsonb_build_object(
        'id', r.id,
        'name', r.name,
        'slug', r.slug,
        'cuisine_type', r.cuisine,
        'is_open', COALESCE(r.is_open, FALSE),
        'is_published', COALESCE(r.is_published, FALSE),
        'is_verified', COALESCE(r.is_verified, FALSE),
        'launch_status', r.launch_status,
        'verification_status', r.verification_status,
        'rating', r.rating,
        'reviews_count', COALESCE(r.reviews_count, 0),
        'neighborhood', r.neighborhood,
        'cover_image_url', r.cover_image_url,
        'logo_url', r.logo_url,
        'launched_at', r.launched_at
    )
    INTO v_restaurant
    FROM public.restaurants r
    WHERE r.id = p_restaurant_id;

    IF v_restaurant IS NULL THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % not found.', p_restaurant_id;
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', b.id,
                'restaurant_id', b.restaurant_id,
                'name', b.name,
                'address', b.address,
                'ward', b.ward,
                'district', b.district,
                'region', b.region,
                'phone', b.phone,
                'operational_mode', COALESCE(b.operational_mode, 'OPEN'),
                'paused_until', b.paused_until,
                'pause_reason', b.pause_reason,
                'busy_delay_minutes', COALESCE(b.busy_delay_minutes, 0),
                'base_prep_minutes', COALESCE(b.base_prep_minutes, 20),
                'usual_prep_minutes', COALESCE(b.usual_prep_minutes, b.base_prep_minutes, 20),
                'min_prep_minutes', COALESCE(b.min_prep_minutes, 10),
                'max_prep_minutes', COALESCE(b.max_prep_minutes, 60),
                'auto_accept_enabled', COALESCE(b.auto_accept_enabled, FALSE),
                'auto_accept_max_tzs', COALESCE(b.auto_accept_max_tzs, 150000),
                'auto_accept_max_items', COALESCE(b.auto_accept_max_items, 15),
                'kitchen_staff_can_accept', COALESCE(b.kitchen_staff_can_accept, TRUE),
                'prices_confirmed_at', b.prices_confirmed_at,
                'portal_heartbeat_at', b.portal_heartbeat_at,
                'kitchen_online', (
                    (b.portal_heartbeat_at IS NOT NULL AND b.portal_heartbeat_at >= (v_now - INTERVAL '3 minutes'))
                    OR EXISTS (
                        SELECT 1 FROM public.branch_device_sessions s
                        WHERE s.branch_id = b.id
                          AND s.last_seen_at >= (v_now - INTERVAL '3 minutes')
                    )
                ),
                'is_active', COALESCE(b.is_active, TRUE),
                'latitude', b.latitude,
                'longitude', b.longitude,
                'opening_hours', b.opening_hours,
                'created_at', b.created_at,
                'updated_at', b.updated_at
            )
            ORDER BY b.created_at ASC
        ),
        '[]'::JSONB
    )
    INTO v_branches
    FROM public.restaurant_branches b
    WHERE b.restaurant_id = p_restaurant_id;

    SELECT
        COALESCE(jsonb_agg(public._portal_order_card_json(o.id) ORDER BY o.created_at DESC), '[]'::JSONB),
        MAX(o.updated_at)
    INTO v_active_orders, v_last_updated_at
    FROM public.orders o
    WHERE o.restaurant_id = p_restaurant_id
      AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
      AND (
          o.status IN ('PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY')
          OR (o.status IN ('COMPLETED', 'CANCELLED') AND o.created_at >= v_today_start)
      );

    SELECT jsonb_build_object(
        'pending_orders', (
            SELECT COUNT(*)::INTEGER FROM public.orders o
            WHERE o.restaurant_id = p_restaurant_id
              AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
              AND o.status = 'PENDING'
        ),
        'kitchen_orders', (
            SELECT COUNT(*)::INTEGER FROM public.orders o
            WHERE o.restaurant_id = p_restaurant_id
              AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
              AND o.status IN ('ACCEPTED', 'PREPARING', 'READY')
        ),
        'active_orders', (
            SELECT COUNT(*)::INTEGER FROM public.orders o
            WHERE o.restaurant_id = p_restaurant_id
              AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
              AND o.status IN ('PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY')
        ),
        'menu_items', (
            SELECT COUNT(*)::INTEGER FROM public.menu_items m
            WHERE m.restaurant_id = p_restaurant_id
        ),
        'pending_reservations', (
            SELECT COUNT(*)::INTEGER FROM public.reservations res
            WHERE res.restaurant_id = p_restaurant_id AND res.status::TEXT = 'PENDING'
        ),
        'open_custom_meals', (
            SELECT COUNT(*)::INTEGER FROM public.custom_meal_invitations inv
            WHERE inv.restaurant_id = p_restaurant_id AND inv.status::TEXT IN ('INVITED', 'PENDING', 'OPEN')
        ),
        'reviews_count', (
            SELECT COUNT(*)::INTEGER FROM public.reviews rev
            WHERE rev.restaurant_id = p_restaurant_id
        ),
        'staff_count', (
            SELECT COUNT(*)::INTEGER FROM public.restaurant_members rm
            WHERE rm.restaurant_id = p_restaurant_id AND rm.is_active = TRUE
        )
    )
    INTO v_counts;

    BEGIN
        v_today_summary := public.get_restaurant_daily_performance(p_restaurant_id, v_today_date);
    EXCEPTION WHEN OTHERS THEN
        v_today_summary := NULL;
    END;

    RETURN jsonb_build_object(
        'restaurant', v_restaurant,
        'branches', v_branches,
        'counts', v_counts,
        'active_orders', v_active_orders,
        'today_summary', v_today_summary,
        'last_updated_at', COALESCE(v_last_updated_at, v_now),
        'server_now', v_now
    );
END;
$$;

COMMIT;
