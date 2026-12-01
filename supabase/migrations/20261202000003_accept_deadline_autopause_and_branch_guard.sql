-- Migration: 20261202000003_accept_deadline_autopause_and_branch_guard.sql
-- Description:
--   1. Recreate confirm_payment_webhook_rpc (from 20261201000002) to set orders.accept_by_at
--      once when payment becomes SUCCESS (never reset).
--   2. Add is_branch_within_opening_hours(UUID, TEXT, TIMESTAMPTZ) matching utils/openingStatus.ts
--      in Africa/Dar_es_Salaam (overnight shifts, Delivery->RESTAURANT_DELIVERY, Takeaway->PICKUP,
--      Dine-In->DINE_IN, fallback to PICKUP -> opening_hours JSONB -> TRUE if unconfigured).
--   3. Recreate create_order_secure (from 20261121000004) to reject CLOSED/PAUSED branches
--      ('BRANCH_NOT_ACCEPTING_ORDERS') and outside-hours branches ('BRANCH_CLOSED_NOW'); BUSY allowed.
--   4. Recreate transition_restaurant_order (from 20261201000003) and set_branch_operational_mode_secure
--      (from 20260918000006) to reset consecutive_missed_orders on accept and resume.
--   5. Add auto_cancel_unaccepted_orders() (SECURITY DEFINER, service_role only, atomic per-order
--      sub-transaction with FOR UPDATE SKIP LOCKED, SYSTEM cancel + refund + auto-pause when OPEN/BUSY)
--      and schedule it every minute via pg_cron.
--   6. Update resolve_event_recipients (from 20261202000001) & seed BRANCH_AUTO_PAUSED templates.

-- ----------------------------------------------------------------------------
-- 1. RECREATE: public.confirm_payment_webhook_rpc (from 20261201000002)
--    Sets orders.accept_by_at = COALESCE(accept_by_at, now + accept_timeout_minutes)
--    when payment becomes SUCCESS. Never resets an existing accept_by_at.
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
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;

  -- Load accept timeout minutes from operational settings (default 10)
  SELECT COALESCE(accept_timeout_minutes, 10)
  INTO v_accept_timeout_minutes
  FROM public.platform_operational_settings
  WHERE id = TRUE;
  v_accept_timeout_minutes := COALESCE(v_accept_timeout_minutes, 10);

  -- 1. Locate payment by merchant reference and lock row FOR UPDATE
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

  -- Extract linked custom meal request ID from column or metadata fallback
  v_custom_meal_req_id := COALESCE(
    v_payment.custom_meal_request_id,
    v_payment.metadata->>'custom_meal_request_id'
  );

  -- Provider check: Selcom, Sandbox, and ClickPesa supported; match provider
  IF upper(v_payment.provider) <> upper(p_provider)
     OR lower(p_provider) NOT IN ('clickpesa', 'selcom', 'sandbox')
     OR (v_payment.provider_reference IS NOT NULL AND v_payment.provider_reference <> p_gateway_reference) THEN
    RAISE EXCEPTION 'Payment provider/reference mismatch';
  END IF;

  -- Currency check: COALESCE handles missing currency in stuck recovery calls, rejects non-TZS (e.g. USD)
  IF COALESCE(
    p_raw_payload #>> '{data,collectedCurrency}',
    p_raw_payload ->> 'currency',
    p_raw_payload #>> '{data,currency}',
    'TZS'
  ) <> 'TZS' THEN
    RAISE EXCEPTION 'Payment currency mismatch';
  END IF;

  -- Refunded check
  IF v_payment.status = 'REFUNDED' THEN
    RAISE EXCEPTION 'Refunded payment cannot be captured again';
  END IF;

  -- 2. Race condition guard: Lock linked order, reservation, or custom meal request FOR UPDATE BEFORE duplicate check
  IF v_payment.order_id IS NOT NULL THEN
    PERFORM 1 FROM public.orders WHERE id = v_payment.order_id FOR UPDATE;
  END IF;

  IF v_payment.reservation_id IS NOT NULL THEN
    PERFORM 1 FROM public.reservations WHERE id = v_payment.reservation_id FOR UPDATE;
  END IF;

  IF v_custom_meal_req_id IS NOT NULL THEN
    PERFORM 1 FROM public.custom_meal_requests WHERE id = v_custom_meal_req_id FOR UPDATE;
  END IF;

  -- 3. Idempotency Check: Already captured or recorded as duplicate?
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

  -- 4. Duplicate Check: Has another payment for this order/reservation/custom meal already succeeded?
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

  -- 5. Verify Authoritative Amount Match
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

  -- 6. Authoritative Capture (accepts EXPIRED as late approval)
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

  -- 7. Lock and confirm order if linked; set accept_by_at once (never reset)
  IF v_payment.order_id IS NOT NULL THEN
    UPDATE public.orders
    SET payment_status = 'SUCCESS',
        accept_by_at = COALESCE(accept_by_at, clock_timestamp() + make_interval(mins => v_accept_timeout_minutes)),
        updated_at = clock_timestamp()
    WHERE id = v_payment.order_id;
  END IF;

  -- 8. Confirm reservation if linked
  IF v_payment.reservation_id IS NOT NULL THEN
    UPDATE public.reservations
    SET status = 'CONFIRMED',
        is_deposit_paid = true,
        deposit_amount_tzs = v_payment.amount_tzs,
        updated_at = clock_timestamp()
    WHERE id = v_payment.reservation_id;
  END IF;

  -- 8.5. Convert custom meal to canonical order on server if linked (safe: never rolls back captured payment)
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

  -- 9. Post Canonical Financial Snapshot & Balanced Double-Entry Subledger Batch
  PERFORM public.finalize_payment_capture_rpc(
    v_payment.id,
    p_merchant_reference,
    p_gateway_reference,
    v_payment.amount_tzs,
    'payment:' || v_payment.id || ':capture'
  );

  RETURN jsonb_build_object(
    'success', true,
    'payment_id', v_payment.id,
    'order_id', v_payment.order_id,
    'reservation_id', v_payment.reservation_id,
    'custom_meal_request_id', v_custom_meal_req_id,
    'amount', v_payment.amount_tzs,
    'status', 'SUCCESS'
  );
END;
$func$;

REVOKE ALL ON FUNCTION public.confirm_payment_webhook_rpc(TEXT,TEXT,TEXT,NUMERIC,TEXT,JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_payment_webhook_rpc(TEXT,TEXT,TEXT,NUMERIC,TEXT,JSONB) TO service_role;

-- ----------------------------------------------------------------------------
-- 2. SERVER OPENING HOURS EVALUATOR: public.is_branch_within_opening_hours
--    Mirrors utils/openingStatus.ts in Africa/Dar_es_Salaam (overnight shifts):
--      Delivery -> RESTAURANT_DELIVERY, Takeaway -> PICKUP, Dine-In -> DINE_IN
--      Fallback: mapped service rows -> PICKUP rows -> legacy opening_hours JSONB -> TRUE (open)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_branch_within_opening_hours(
    p_branch_id UUID,
    p_fulfillment_type TEXT DEFAULT 'Delivery',
    p_at TIMESTAMPTZ DEFAULT clock_timestamp()
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_service_type public.branch_service_type_enum;
    v_effective_service public.branch_service_type_enum := NULL;
    v_local_ts TIMESTAMP;
    v_dow SMALLINT;
    v_yesterday_dow SMALLINT;
    v_clock TIME;
    v_row RECORD;
    v_hours JSONB;
    v_y_range TEXT;
    v_t_range TEXT;
    v_open_t TIME;
    v_close_t TIME;
BEGIN
    v_service_type := CASE lower(trim(COALESCE(p_fulfillment_type, 'delivery')))
        WHEN 'delivery' THEN 'RESTAURANT_DELIVERY'::public.branch_service_type_enum
        WHEN 'takeaway' THEN 'PICKUP'::public.branch_service_type_enum
        WHEN 'pickup'   THEN 'PICKUP'::public.branch_service_type_enum
        WHEN 'dine-in'  THEN 'DINE_IN'::public.branch_service_type_enum
        WHEN 'dine_in'  THEN 'DINE_IN'::public.branch_service_type_enum
        ELSE 'PICKUP'::public.branch_service_type_enum
    END;

    v_local_ts := COALESCE(p_at, clock_timestamp()) AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_dow := EXTRACT(DOW FROM v_local_ts)::SMALLINT;
    v_yesterday_dow := ((v_dow + 6) % 7)::SMALLINT;
    v_clock := v_local_ts::TIME;

    -- 1. Check branch_operating_hours for mapped service_type, then fall back to PICKUP
    IF EXISTS (
        SELECT 1 FROM public.branch_operating_hours
        WHERE branch_id = p_branch_id AND service_type = v_service_type
    ) THEN
        v_effective_service := v_service_type;
    ELSIF v_service_type <> 'PICKUP'::public.branch_service_type_enum AND EXISTS (
        SELECT 1 FROM public.branch_operating_hours
        WHERE branch_id = p_branch_id AND service_type = 'PICKUP'::public.branch_service_type_enum
    ) THEN
        v_effective_service := 'PICKUP'::public.branch_service_type_enum;
    END IF;

    IF v_effective_service IS NOT NULL THEN
        -- Check yesterday's overnight shift spilling into today's early morning
        SELECT opens_at, closes_at, is_closed INTO v_row
        FROM public.branch_operating_hours
        WHERE branch_id = p_branch_id
          AND service_type = v_effective_service
          AND day_of_week = v_yesterday_dow
        LIMIT 1;

        IF FOUND AND NOT v_row.is_closed AND v_row.closes_at < v_row.opens_at AND v_clock < v_row.closes_at THEN
            RETURN TRUE;
        END IF;

        -- Check today's shift
        SELECT opens_at, closes_at, is_closed INTO v_row
        FROM public.branch_operating_hours
        WHERE branch_id = p_branch_id
          AND service_type = v_effective_service
          AND day_of_week = v_dow
        LIMIT 1;

        IF NOT FOUND OR v_row.is_closed THEN
            RETURN FALSE;
        END IF;

        IF v_row.closes_at < v_row.opens_at THEN
            -- Overnight shift starting today
            RETURN (v_clock >= v_row.opens_at);
        ELSE
            RETURN (v_clock >= v_row.opens_at AND v_clock < v_row.closes_at);
        END IF;
    END IF;

    -- 2. Fall back to legacy restaurant_branches.opening_hours JSONB
    SELECT opening_hours INTO v_hours
    FROM public.restaurant_branches
    WHERE id = p_branch_id;

    -- No hours configured anywhere = open
    IF v_hours IS NULL OR v_hours = '{}'::jsonb THEN
        RETURN TRUE;
    END IF;

    v_y_range := CASE WHEN v_yesterday_dow BETWEEN 1 AND 5 THEN v_hours->>'mon_fri' ELSE v_hours->>'sat_sun' END;
    v_t_range := CASE WHEN v_dow BETWEEN 1 AND 5 THEN v_hours->>'mon_fri' ELSE v_hours->>'sat_sun' END;

    -- If neither legacy key is configured at all, treat as unconfigured = open
    IF (v_y_range IS NULL OR trim(v_y_range) = '') AND (v_t_range IS NULL OR trim(v_t_range) = '') THEN
        RETURN TRUE;
    END IF;

    -- Check yesterday's legacy overnight shift
    IF v_y_range IS NOT NULL AND lower(trim(v_y_range)) <> 'closed' AND position('-' IN v_y_range) > 0 THEN
        BEGIN
            v_open_t := split_part(v_y_range, '-', 1)::TIME;
            v_close_t := split_part(v_y_range, '-', 2)::TIME;
            IF v_close_t < v_open_t AND v_clock < v_close_t THEN
                RETURN TRUE;
            END IF;
        EXCEPTION WHEN OTHERS THEN
            NULL;
        END;
    END IF;

    IF v_t_range IS NULL OR trim(v_t_range) = '' THEN
        RETURN TRUE;
    END IF;
    IF lower(trim(v_t_range)) = 'closed' THEN
        RETURN FALSE;
    END IF;

    IF position('-' IN v_t_range) > 0 THEN
        BEGIN
            v_open_t := split_part(v_t_range, '-', 1)::TIME;
            v_close_t := split_part(v_t_range, '-', 2)::TIME;
            IF v_close_t < v_open_t THEN
                RETURN (v_clock >= v_open_t);
            ELSE
                RETURN (v_clock >= v_open_t AND v_clock < v_close_t);
            END IF;
        EXCEPTION WHEN OTHERS THEN
            RETURN TRUE;
        END;
    END IF;

    RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.is_branch_within_opening_hours(UUID, TEXT, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_branch_within_opening_hours(UUID, TEXT, TIMESTAMPTZ) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. RECREATE: public.create_order_secure (from 20261121000004)
--    ONLY change: guard against CLOSED/PAUSED branches ('BRANCH_NOT_ACCEPTING_ORDERS')
--    and branches outside opening hours in Africa/Dar_es_Salaam ('BRANCH_CLOSED_NOW').
--    BUSY branches still accept orders.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_order_secure(
    p_branch_id             UUID,
    p_items                 JSONB,
    p_fulfillment_type      VARCHAR(30)  DEFAULT 'Delivery',
    p_delivery_address      TEXT         DEFAULT NULL,
    p_special_instructions  TEXT         DEFAULT NULL,
    p_delivery_zone_id      UUID         DEFAULT NULL,
    p_delivery_quote_id     UUID         DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_restaurant_id VARCHAR(80);
    v_branch RECORD;
    v_order_id VARCHAR(80);
    v_order_number VARCHAR(50);
    v_subtotal INTEGER := 0;
    v_service_fee INTEGER := 0;
    v_delivery_min_order_tzs INTEGER := 5000;
    v_min_order_subtotal INTEGER := 2000;
    v_effective_min_order INTEGER := 2000;
    v_delivery_fee INTEGER := 0;
    v_total INTEGER := 0;
    v_item RECORD;
    v_base_trusted_price INTEGER;
    v_item_name TEXT;
    v_is_available BOOLEAN;
    v_is_archived BOOLEAN;
    v_line_subtotal INTEGER;
    v_items_count INTEGER := 0;
    v_total_units INTEGER := 0;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_zone RECORD;
    v_zone_min_order INTEGER := 0;
    v_quote RECORD;
    v_prep_quote INTEGER;
    v_item_stock_status item_stock_status_enum;
    v_item_unavail_until TIMESTAMPTZ;
    v_item_daypart_start TIME;
    v_item_daypart_end TIME;
    v_local_time TIMESTAMPTZ;
    v_local_clock TIME;
    v_maintenance BOOLEAN := FALSE;
    v_mod_result JSONB;
    v_mod_delta INTEGER;
    v_mod_snapshot JSONB;
    v_trusted_unit_price INTEGER;
    v_quote_distance INTEGER := NULL;
    v_quote_duration INTEGER := NULL;
    v_quote_dest_lat DOUBLE PRECISION := NULL;
    v_quote_dest_lng DOUBLE PRECISION := NULL;
    v_pricing_mode VARCHAR(30) := 'ROUTE_DISTANCE';
BEGIN
    -- Validate exact fulfillment type at very top before any other work
    IF p_fulfillment_type IS NULL OR p_fulfillment_type NOT IN ('Delivery', 'Takeaway', 'Dine-In') THEN
        RAISE EXCEPTION '400 Bad Request: INVALID_FULFILLMENT_TYPE: %', p_fulfillment_type;
    END IF;

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required to place an order.';
    END IF;

    -- Block suspended users authoritatively
    IF NOT public.is_active_profile(v_user_id) THEN
        RAISE EXCEPTION '403 Forbidden: User account is suspended or inactive.';
    END IF;

    -- Check maintenance mode
    SELECT maintenance_mode INTO v_maintenance
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    IF v_maintenance IS TRUE THEN
        RAISE EXCEPTION '503 Service Unavailable: Platform is currently undergoing maintenance. New orders are temporarily paused.';
    END IF;

    -- Load authoritative financial settings from database singleton
    SELECT
        delivery_min_order_tzs,
        minimum_order_value_tzs
    INTO
        v_delivery_min_order_tzs,
        v_min_order_subtotal
    FROM public.platform_financial_settings
    WHERE id = TRUE;

    v_delivery_min_order_tzs := COALESCE(v_delivery_min_order_tzs, 5000);
    v_min_order_subtotal     := COALESCE(v_min_order_subtotal, 2000);

    SELECT * INTO v_branch
    FROM public.restaurant_branches
    WHERE id = p_branch_id AND is_active = TRUE
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Branch % is inactive or does not exist.', p_branch_id;
    END IF;

    -- Enforce branch operational mode (CLOSED or active PAUSED rejected; BUSY still accepts)
    IF v_branch.operational_mode = 'CLOSED'
       OR (v_branch.operational_mode = 'PAUSED' AND (v_branch.paused_until IS NULL OR v_branch.paused_until > v_now)) THEN
        RAISE EXCEPTION 'BRANCH_NOT_ACCEPTING_ORDERS: Branch % is not accepting orders right now.', p_branch_id;
    END IF;

    -- Enforce branch opening hours in Africa/Dar_es_Salaam (unconfigured hours = open)
    IF NOT public.is_branch_within_opening_hours(p_branch_id, p_fulfillment_type, v_now) THEN
        RAISE EXCEPTION 'BRANCH_CLOSED_NOW: Branch % is outside its opening hours.', p_branch_id;
    END IF;

    v_restaurant_id := v_branch.restaurant_id;

    -- DELIVERY PRICING & ROUTE QUOTE VALIDATION
    IF p_fulfillment_type = 'Delivery' THEN
        SELECT pricing_mode INTO v_pricing_mode
        FROM public.branch_delivery_pricing
        WHERE branch_id = p_branch_id;

        v_pricing_mode := COALESCE(v_pricing_mode, 'ROUTE_DISTANCE');

        IF v_pricing_mode = 'ROUTE_DISTANCE' THEN
            IF p_delivery_quote_id IS NULL THEN
                RAISE EXCEPTION 'DELIVERY_QUOTE_REQUIRED: Route-distance delivery requires a valid route delivery quote.';
            END IF;

            -- Authoritative Route-Based Quote
            SELECT * INTO v_quote
            FROM public.delivery_quotes
            WHERE id = p_delivery_quote_id
            FOR UPDATE;

            IF NOT FOUND THEN
                RAISE EXCEPTION '404 Not Found: Delivery quote % not found.', p_delivery_quote_id;
            END IF;

            IF v_quote.user_id != v_user_id THEN
                RAISE EXCEPTION '403 Forbidden: Delivery quote does not belong to this customer.';
            END IF;

            IF v_quote.branch_id != p_branch_id THEN
                RAISE EXCEPTION '400 Bad Request: Delivery quote branch does not match order branch.';
            END IF;

            IF v_quote.consumed_at IS NOT NULL THEN
                RAISE EXCEPTION '409 Conflict: Delivery quote has already been consumed by order %.', v_quote.consumed_by_order_id;
            END IF;

            IF v_quote.expires_at <= v_now THEN
                RAISE EXCEPTION '410 Gone: Delivery quote has expired. Please refresh your quote.';
            END IF;

            v_delivery_fee := v_quote.delivery_fee_tzs;
            v_quote_distance := v_quote.distance_meters;
            v_quote_duration := v_quote.duration_seconds;
            v_quote_dest_lat := v_quote.destination_latitude;
            v_quote_dest_lng := v_quote.destination_longitude;
        ELSIF v_pricing_mode = 'FIXED_ZONE' THEN
            IF p_delivery_zone_id IS NULL THEN
                RAISE EXCEPTION 'DELIVERY_ZONE_REQUIRED: Fixed-zone delivery requires a valid delivery zone.';
            END IF;

            SELECT * INTO v_zone
            FROM public.branch_delivery_zones
            WHERE id = p_delivery_zone_id
              AND branch_id = p_branch_id
              AND is_active = TRUE;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'DELIVERY_ZONE_UNSUPPORTED: Delivery zone % does not serve branch % or is inactive.',
                    p_delivery_zone_id, p_branch_id;
            END IF;

            v_delivery_fee := v_zone.fee_tzs;
            v_zone_min_order := COALESCE(v_zone.minimum_order_tzs, 0);
        ELSE
            RAISE EXCEPTION 'DELIVERY_PRICING_INVALID: Unsupported branch delivery pricing mode %.', v_pricing_mode;
        END IF;
    ELSE
        -- Takeaway / Dine-In has ZERO delivery fee
        v_delivery_fee := 0;
        p_delivery_quote_id := NULL;
    END IF;

    v_order_id     := 'ord_' || substr(md5(random()::text || clock_timestamp()::text), 1, 16);
    v_order_number := 'MLO-' || to_char(NOW(), 'YYMMDD') || '-' || substr(md5(random()::text), 1, 4);

    v_local_time  := timezone(COALESCE(v_branch.timezone, 'Africa/Dar_es_Salaam'), v_now);
    v_local_clock := v_local_time::time;

    -- Loop over items and calculate authoritative subtotal including validated modifiers
    FOR v_item IN
        SELECT * FROM jsonb_to_recordset(p_items)
            AS (menu_item_id VARCHAR(80), quantity INTEGER, special_notes TEXT, selected_modifiers JSONB)
    LOOP
        IF v_item.quantity <= 0 THEN
            RAISE EXCEPTION '400 Bad Request: Quantity must be at least 1.';
        END IF;

        SELECT
            COALESCE(bmi.price_tzs, mi.price_tzs),
            COALESCE(bmi.item_name, mi.item_name),
            COALESCE(bmi.is_available, mi.is_available),
            COALESCE(bmi.is_archived, mi.is_archived, false),
            COALESCE(bmi.stock_status, mi.stock_status, 'IN_STOCK'::item_stock_status_enum),
            COALESCE(bmi.unavailable_until, mi.unavailable_until),
            mi.daypart_start,
            mi.daypart_end
        INTO
            v_base_trusted_price, v_item_name, v_is_available, v_is_archived,
            v_item_stock_status, v_item_unavail_until,
            v_item_daypart_start, v_item_daypart_end
        FROM public.menu_items mi
        LEFT JOIN public.branch_menu_item_overrides bmi
            ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
        WHERE mi.id = v_item.menu_item_id
          AND mi.restaurant_id = v_restaurant_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION '404 Not Found: Menu item % not found in this restaurant.', v_item.menu_item_id;
        END IF;

        IF v_is_archived = TRUE THEN
            RAISE EXCEPTION '410 Gone: Menu item "%" has been removed from the menu.', v_item_name;
        END IF;

        IF v_is_available = FALSE THEN
            RAISE EXCEPTION '409 Conflict: Menu item "%" is currently unavailable.', v_item_name;
        END IF;

        IF v_item_stock_status = 'OUT_OF_STOCK' THEN
            RAISE EXCEPTION '409 Conflict: Menu item "%" is out of stock.', v_item_name;
        END IF;

        IF v_item_stock_status = 'TEMPORARILY_UNAVAILABLE'
           AND v_item_unavail_until IS NOT NULL
           AND v_item_unavail_until > v_now
        THEN
            RAISE EXCEPTION '409 Conflict: Menu item "%" is temporarily unavailable until %.', v_item_name, v_item_unavail_until;
        END IF;

        IF v_item_daypart_start IS NOT NULL AND v_item_daypart_end IS NOT NULL THEN
            IF v_local_clock < v_item_daypart_start OR v_local_clock > v_item_daypart_end THEN
                RAISE EXCEPTION '409 Conflict: Menu item "%" is only served between % and %.',
                    v_item_name, v_item_daypart_start, v_item_daypart_end;
            END IF;
        END IF;

        -- Validate modifiers server-side
        v_mod_result := public.validate_menu_item_modifiers(v_item.menu_item_id, v_item.selected_modifiers);
        v_mod_delta  := (v_mod_result->>'price_delta_tzs')::integer;
        v_trusted_unit_price := v_base_trusted_price + v_mod_delta;

        v_line_subtotal := v_trusted_unit_price * v_item.quantity;
        v_subtotal      := v_subtotal + v_line_subtotal;
        v_items_count   := v_items_count + 1;
        v_total_units   := v_total_units + v_item.quantity;
    END LOOP;

    IF v_items_count = 0 THEN
        RAISE EXCEPTION '400 Bad Request: Order must contain at least one item.';
    END IF;

    -- Enforce authoritative minimum order limits
    IF p_fulfillment_type = 'Delivery' THEN
        v_effective_min_order := GREATEST(v_delivery_min_order_tzs, v_zone_min_order);
        IF v_subtotal < v_effective_min_order THEN
            RAISE EXCEPTION '400 Bad Request: MIN_ORDER_DELIVERY:% Minimum for delivery is % TZS (current: % TZS).',
                v_effective_min_order, v_effective_min_order, v_subtotal;
        END IF;
    ELSE
        -- Takeaway / Dine-In global minimum
        IF v_subtotal < v_min_order_subtotal THEN
            RAISE EXCEPTION '400 Bad Request: MIN_ORDER_GLOBAL:% Minimum order subtotal is % TZS (current: % TZS).',
                v_min_order_subtotal, v_min_order_subtotal, v_subtotal;
        END IF;
    END IF;

    -- Compute authoritative customer service fee via exact integer engine
    v_service_fee := public.compute_service_fee_tzs(v_subtotal, p_fulfillment_type);

    v_total := v_subtotal + v_service_fee + v_delivery_fee;

    -- Insert authoritative public.orders record
    INSERT INTO public.orders (
        id,
        order_number,
        user_id,
        restaurant_id,
        branch_id,
        status,
        payment_status,
        subtotal_tzs,
        service_fee_tzs,
        total_tzs,
        delivery_fee_tzs,
        dining_option,
        delivery_address,
        special_instructions,
        delivery_quote_id,
        delivery_distance_meters,
        delivery_duration_seconds,
        delivery_destination_latitude,
        delivery_destination_longitude,
        estimated_prep_minutes,
        created_at,
        updated_at
    )
    VALUES (
        v_order_id,
        v_order_number,
        v_user_id,
        v_restaurant_id,
        p_branch_id,
        'PENDING',
        'PENDING',
        v_subtotal,
        v_service_fee,
        v_total,
        v_delivery_fee,
        p_fulfillment_type,
        p_delivery_address,
        p_special_instructions,
        p_delivery_quote_id,
        v_quote_distance,
        v_quote_duration,
        v_quote_dest_lat,
        v_quote_dest_lng,
        v_prep_quote,
        v_now,
        v_now
    );

    -- Atomically consume quote if applicable
    IF p_delivery_quote_id IS NOT NULL THEN
        UPDATE public.delivery_quotes
        SET consumed_at = v_now,
            consumed_by_order_id = v_order_id
        WHERE id = p_delivery_quote_id;
    END IF;

    -- Insert order items with validated modifier snapshots
    FOR v_item IN
        SELECT * FROM jsonb_to_recordset(p_items)
            AS (menu_item_id VARCHAR(80), quantity INTEGER, special_notes TEXT, selected_modifiers JSONB)
    LOOP
        SELECT
            COALESCE(bmi.price_tzs, mi.price_tzs),
            COALESCE(bmi.item_name, mi.item_name)
        INTO v_base_trusted_price, v_item_name
        FROM public.menu_items mi
        LEFT JOIN public.branch_menu_item_overrides bmi
            ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
        WHERE mi.id = v_item.menu_item_id;

        v_mod_result := public.validate_menu_item_modifiers(v_item.menu_item_id, v_item.selected_modifiers);
        v_mod_delta  := (v_mod_result->>'price_delta_tzs')::integer;
        v_mod_snapshot := v_mod_result->'snapshot';
        v_trusted_unit_price := v_base_trusted_price + v_mod_delta;

        INSERT INTO public.order_items (
            id,
            order_id,
            menu_item_id,
            item_name,
            item_name_snapshot,
            unit_price_tzs,
            price_snapshot,
            quantity,
            total_price_tzs,
            special_notes,
            selected_modifiers
        )
        VALUES (
            'item_ord_' || substr(md5(random()::text || clock_timestamp()::text), 1, 16),
            v_order_id,
            v_item.menu_item_id,
            v_item_name,
            v_item_name,
            v_trusted_unit_price,
            v_trusted_unit_price,
            v_item.quantity,
            v_trusted_unit_price * v_item.quantity,
            v_item.special_notes,
            v_mod_snapshot
        );
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'order_id', v_order_id,
        'order_number', v_order_number,
        'subtotal_tzs', v_subtotal,
        'service_fee_tzs', v_service_fee,
        'delivery_fee_tzs', v_delivery_fee,
        'total_tzs', v_total,
        'fulfillment_type', p_fulfillment_type
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.create_order_secure(UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_order_secure(UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. RECREATE: public.set_branch_operational_mode_secure (from 20260918000006)
--    Resets consecutive_missed_orders = 0 when branch resumes to OPEN or BUSY.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_branch_operational_mode_secure(
    p_branch_id UUID,
    p_mode branch_operational_mode_enum,
    p_pause_duration_minutes INTEGER DEFAULT NULL,
    p_pause_reason TEXT DEFAULT NULL,
    p_busy_delay_minutes INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_branch RECORD;
    v_old_mode branch_operational_mode_enum;
    v_pause_until TIMESTAMPTZ := NULL;
    v_now TIMESTAMPTZ := timezone('utc'::text, now());
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required.';
    END IF;

    SELECT * INTO v_branch FROM public.restaurant_branches WHERE id = p_branch_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Branch % does not exist.', p_branch_id;
    END IF;

    -- RBAC permission check: OWNER, MANAGER or MANAGE_OPERATIONS
    IF NOT (
        public.is_admin(v_caller_id) OR
        EXISTS (
            SELECT 1 FROM public.restaurant_members
            WHERE restaurant_id = v_branch.restaurant_id
              AND user_id = v_caller_id
              AND is_active = true
              AND (role IN ('OWNER', 'MANAGER') OR 'MANAGE_OPERATIONS' = ANY(permissions))
        )
    ) THEN
        RAISE EXCEPTION '403 Forbidden: Caller % lacks MANAGE_OPERATIONS authority for this branch.', v_caller_id;
    END IF;

    v_old_mode := v_branch.operational_mode;

    IF p_mode = 'PAUSED' AND p_pause_duration_minutes IS NOT NULL AND p_pause_duration_minutes > 0 THEN
        v_pause_until := v_now + (p_pause_duration_minutes || ' minutes')::INTERVAL;
    END IF;

    -- Update branch operational state; resuming to OPEN/BUSY resets consecutive_missed_orders
    UPDATE public.restaurant_branches
    SET operational_mode = p_mode,
        paused_until = v_pause_until,
        pause_reason = CASE WHEN p_mode = 'PAUSED' THEN COALESCE(p_pause_reason, 'Temporary kitchen pause') ELSE NULL END,
        busy_delay_minutes = CASE WHEN p_mode = 'BUSY' AND p_busy_delay_minutes IS NOT NULL THEN p_busy_delay_minutes ELSE busy_delay_minutes END,
        consecutive_missed_orders = CASE WHEN p_mode IN ('OPEN', 'BUSY') THEN 0 ELSE consecutive_missed_orders END,
        updated_at = v_now
    WHERE id = p_branch_id;

    -- Audit log
    INSERT INTO public.restaurant_operational_audit_logs (
        restaurant_id, branch_id, action, actor_user_id, reason,
        before_state, after_state
    ) VALUES (
        v_branch.restaurant_id,
        p_branch_id,
        'SET_OPERATIONAL_MODE',
        v_caller_id,
        p_pause_reason,
        jsonb_build_object('operational_mode', v_old_mode, 'consecutive_missed_orders', v_branch.consecutive_missed_orders),
        jsonb_build_object('operational_mode', p_mode, 'paused_until', v_pause_until)
    );

    RETURN jsonb_build_object(
        'success', true,
        'branch_id', p_branch_id,
        'operational_mode', p_mode,
        'paused_until', v_pause_until
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. RECREATE: public.transition_restaurant_order (from 20261201000003)
--    Resets branch consecutive_missed_orders = 0 when an order is ACCEPTED.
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
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;
    IF p_actor_user_id IS NOT NULL AND p_actor_user_id IS DISTINCT FROM v_actor THEN
        RAISE EXCEPTION '403 Forbidden: Actor identity must match the authenticated user.';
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
        estimated_ready_at = COALESCE(v_new_estimated_ready_at, estimated_ready_at),
        promised_at        = COALESCE(v_new_promised_at, promised_at),
        cancellation_reason = CASE
            WHEN p_next_status IN ('CANCELLED', 'REJECTED') AND p_cancellation_reason IS NOT NULL
            THEN p_cancellation_reason
            ELSE cancellation_reason
        END,
        updated_at = clock_timestamp()
    WHERE id = p_order_id;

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
-- 6. AUTO-CANCEL UNACCEPTED ORDERS & AUTO-PAUSE BRANCH (ATOMIC PER ORDER)
-- ----------------------------------------------------------------------------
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
          AND payment_status = 'SUCCESS'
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
               OR v_order.payment_status <> 'SUCCESS'
               OR v_order.accept_by_at IS NULL
               OR v_order.accept_by_at > v_now THEN
                CONTINUE;
            END IF;

            -- Set SYSTEM cancellation_source first so refund helper derives PLATFORM responsibility
            UPDATE public.orders
            SET cancellation_source = 'SYSTEM'
            WHERE id = v_order.id;

            SELECT (public.request_refund_restaurant_cancel_secure(
                v_order.id, NULL, 'NOT_ACCEPTED_IN_TIME'
            )->>'refund_request_id')::UUID
            INTO v_refund_id;

            IF v_refund_id IS NULL THEN
                RAISE EXCEPTION 'Could not record SYSTEM cancellation refund for paid order %', v_order.id;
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

REVOKE ALL ON FUNCTION public.auto_cancel_unaccepted_orders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_cancel_unaccepted_orders() TO service_role;

-- ----------------------------------------------------------------------------
-- 7. RECREATE: public.resolve_event_recipients (from 20261202000001) + TEMPLATES
--    Adds BRANCH_AUTO_PAUSED routing to the restaurant owner.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolve_event_recipients(
    p_event_type VARCHAR(50),
    p_aggregate_type VARCHAR(50),
    p_aggregate_id VARCHAR(80),
    p_payload JSONB
)
RETURNS TABLE (
    recipient_user_id UUID,
    recipient_role VARCHAR(50),
    preferred_language VARCHAR(10)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF p_event_type = 'BRANCH_AUTO_PAUSED' THEN
        RETURN QUERY
        SELECT DISTINCT
            COALESCE(r.owner_id, rm_owner.user_id) AS recipient_user_id,
            'RESTAURANT_OWNER'::VARCHAR(50),
            COALESCE(pr.language, 'sw')::VARCHAR(10)
        FROM public.restaurant_branches rb
        JOIN public.restaurants r ON r.id = rb.restaurant_id
        LEFT JOIN LATERAL (
            SELECT rm.user_id
            FROM public.restaurant_members rm
            WHERE rm.restaurant_id = r.id
              AND rm.role = 'OWNER'
              AND rm.is_active = TRUE
            ORDER BY rm.is_primary_owner DESC NULLS LAST, rm.created_at ASC
            LIMIT 1
        ) rm_owner ON TRUE
        LEFT JOIN public.profiles pr ON pr.id = COALESCE(r.owner_id, rm_owner.user_id)
        WHERE rb.id::TEXT = p_aggregate_id
          AND COALESCE(r.owner_id, rm_owner.user_id) IS NOT NULL;
        RETURN;
    END IF;

    IF p_event_type = 'RESTAURANT_NEW_PAID_ORDER' THEN
        RETURN QUERY
        SELECT DISTINCT
            rm.user_id,
            'RESTAURANT_STAFF'::VARCHAR(50),
            COALESCE(pr.language, 'sw')::VARCHAR(10)
        FROM public.orders o
        JOIN public.restaurant_members rm ON rm.restaurant_id = o.restaurant_id
        LEFT JOIN public.profiles pr ON pr.id = rm.user_id
        WHERE o.id = p_aggregate_id
          AND rm.is_active = TRUE
          AND COALESCE(rm.status, 'ACTIVE') = 'ACTIVE'
          AND public.has_restaurant_permission(rm.user_id, o.restaurant_id, 'VIEW_ORDERS');
        RETURN;
    END IF;

    IF p_event_type = 'RESTAURANT_PAYMENT_CAPTURED' THEN
        RETURN QUERY
        SELECT DISTINCT rm.user_id, 'RESTAURANT_STAFF'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.orders o
        JOIN public.restaurant_members rm ON rm.restaurant_id = o.restaurant_id
        WHERE o.id = p_aggregate_id
          AND rm.is_active = TRUE
          AND (
              rm.role = 'OWNER'
              OR (rm.role = 'MANAGER' AND (
                  'ALL' = ANY(rm.permissions)
                  OR 'FINANCE' = ANY(rm.permissions)
                  OR 'MANAGE_FINANCE' = ANY(rm.permissions)
                  OR 'VIEW_FINANCE' = ANY(rm.permissions)
              ))
          );
        RETURN;
    END IF;

    IF p_aggregate_type = 'ORDER' THEN
        RETURN QUERY
        SELECT o.user_id, 'CUSTOMER'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.orders o
        WHERE o.id = p_aggregate_id;

        RETURN QUERY
        SELECT rm.user_id, 'RESTAURANT_STAFF'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.orders o
        JOIN public.restaurant_members rm ON rm.restaurant_id = o.restaurant_id
        WHERE o.id = p_aggregate_id
          AND rm.is_active = TRUE
          AND ('ALL' = ANY(rm.permissions) OR 'ORDERS' = ANY(rm.permissions) OR rm.role IN ('OWNER', 'MANAGER'));

    ELSIF p_aggregate_type = 'RESERVATION' THEN
        RETURN QUERY
        SELECT r.user_id, 'CUSTOMER'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.reservations r
        WHERE r.id = p_aggregate_id;

        RETURN QUERY
        SELECT rm.user_id, 'RESTAURANT_STAFF'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.reservations r
        JOIN public.restaurant_members rm ON rm.restaurant_id = r.restaurant_id
        WHERE r.id = p_aggregate_id
          AND rm.is_active = TRUE
          AND ('ALL' = ANY(rm.permissions) OR 'RESERVATIONS' = ANY(rm.permissions) OR rm.role IN ('OWNER', 'MANAGER'));

    ELSIF p_aggregate_type = 'CUSTOM_MEAL' THEN
        RETURN QUERY
        SELECT cmr.user_id, 'CUSTOMER'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.custom_meal_requests cmr
        WHERE cmr.id = p_aggregate_id;

        IF p_payload ? 'target_restaurant_id' THEN
            RETURN QUERY
            SELECT rm.user_id, 'RESTAURANT_STAFF'::VARCHAR(50), 'sw'::VARCHAR(10)
            FROM public.restaurant_members rm
            WHERE rm.restaurant_id = (p_payload->>'target_restaurant_id')::VARCHAR(80)
              AND rm.is_active = TRUE
              AND ('ALL' = ANY(rm.permissions) OR 'CUSTOM_MEALS' = ANY(rm.permissions) OR rm.role IN ('OWNER', 'MANAGER'));
        END IF;

    ELSIF p_aggregate_type = 'SETTLEMENT' THEN
        RETURN QUERY
        SELECT rm.user_id, 'RESTAURANT_STAFF'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.merchant_settlements ms
        JOIN public.restaurant_members rm ON rm.restaurant_id = ms.restaurant_id
        WHERE ms.id = p_aggregate_id::UUID
          AND rm.is_active = TRUE
          AND (rm.role = 'OWNER' OR 'ALL' = ANY(rm.permissions) OR 'FINANCE' = ANY(rm.permissions));

    ELSIF p_aggregate_type = 'PAYMENT' THEN
        RETURN QUERY
        SELECT p.user_id, 'CUSTOMER'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.payments p
        WHERE p.id = p_aggregate_id;

    ELSIF p_aggregate_type = 'USER' THEN
        RETURN QUERY
        SELECT p_aggregate_id::UUID, 'CUSTOMER'::VARCHAR(50), 'sw'::VARCHAR(10);
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_event_recipients(VARCHAR, VARCHAR, VARCHAR, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_event_recipients(VARCHAR, VARCHAR, VARCHAR, JSONB) TO service_role;

INSERT INTO public.notification_templates (event_type, channel, locale, title_template, body_template, allowlisted_keys, is_active)
VALUES
('BRANCH_AUTO_PAUSED', 'IN_APP', 'sw',
 'Duka limesimamishwa',
 'Duka limesimamishwa kwa sababu ya maagizo {{missed_count}} yaliyokosekana. Fungua tena kwenye portal.',
 ARRAY['missed_count', 'branch_name'], TRUE),
('BRANCH_AUTO_PAUSED', 'IN_APP', 'en',
 'Store paused after missed orders',
 'Your store was paused after {{missed_count}} missed orders. Resume taking orders in the portal.',
 ARRAY['missed_count', 'branch_name'], TRUE),
('BRANCH_AUTO_PAUSED', 'PUSH', 'sw',
 'Duka limesimamishwa',
 'Duka limesimamishwa kwa sababu ya maagizo {{missed_count}} yaliyokosekana. Fungua tena kwenye portal.',
 ARRAY['missed_count', 'branch_name'], TRUE),
('BRANCH_AUTO_PAUSED', 'PUSH', 'en',
 'Store paused after missed orders',
 'Your store was paused after {{missed_count}} missed orders. Resume in the portal.',
 ARRAY['missed_count', 'branch_name'], TRUE)
ON CONFLICT (event_type, channel, locale) DO UPDATE
SET title_template = EXCLUDED.title_template,
    body_template = EXCLUDED.body_template,
    allowlisted_keys = EXCLUDED.allowlisted_keys,
    is_active = TRUE;

-- ----------------------------------------------------------------------------
-- 8. SCHEDULE EVERY MINUTE VIA PG_CRON (SAFE IDEMPOTENT PATTERN)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        PERFORM cron.unschedule('auto-cancel-unaccepted-orders')
        WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'auto-cancel-unaccepted-orders');

        PERFORM cron.schedule(
            'auto-cancel-unaccepted-orders',
            '* * * * *',
            $job$
                SELECT public.auto_cancel_unaccepted_orders();
            $job$
        );
    END IF;
END $$;
