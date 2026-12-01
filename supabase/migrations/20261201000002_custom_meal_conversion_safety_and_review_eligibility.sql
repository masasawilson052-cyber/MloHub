-- Migration: 20261201000002_custom_meal_conversion_safety_and_review_eligibility.sql
-- Description:
--   1. Wrap custom meal conversion inside confirm_payment_webhook_rpc in BEGIN ... EXCEPTION WHEN OTHERS
--      so payment remains SUCCESS and opens a payment_review_cases row (CUSTOM_MEAL_CONVERSION_FAILED) on failure.
--   2. Include TEMPERATURE in get_review_eligibility allowed_aspects for ORDER and CUSTOM_MEAL
--      (submit_verified_review_secure already allows TEMPERATURE for ORDER/CUSTOM_MEAL via denylist).

-- ----------------------------------------------------------------------------
-- 1. RECREATE RPC: public.confirm_payment_webhook_rpc (from 20261130000006)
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
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;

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

  -- 7. Lock and confirm order if linked
  IF v_payment.order_id IS NOT NULL THEN
    UPDATE public.orders
    SET payment_status = 'SUCCESS',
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
-- 2. RECREATE RPC: public.get_review_eligibility (from 20260918000004)
--    Adds 'TEMPERATURE' to allowed_aspects for ORDER and CUSTOM_MEAL
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_review_eligibility(
    p_source_type VARCHAR(20),
    p_source_id VARCHAR(80)
)
RETURNS JSONB AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_order RECORD;
    v_res RECORD;
    v_existing_id VARCHAR(80);
    v_items JSONB := '[]'::jsonb;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required.';
    END IF;

    IF p_source_type IN ('ORDER', 'CUSTOM_MEAL') THEN
        -- Resolves through converted_order_id and canonical COMPLETED order authority
        SELECT o.*, r.name AS restaurant_name INTO v_order
        FROM public.orders o
        JOIN public.restaurants r ON r.id = o.restaurant_id
        WHERE o.id = p_source_id
           OR (o.custom_meal_request_id = p_source_id AND p_source_type = 'CUSTOM_MEAL')
        ORDER BY o.created_at DESC
        LIMIT 1;

        IF NOT FOUND THEN
            RETURN jsonb_build_object('eligible', FALSE, 'reason', 'Order or custom meal experience not found.');
        END IF;

        IF v_order.user_id != v_user_id THEN
            RETURN jsonb_build_object('eligible', FALSE, 'reason', 'You can only review orders you placed personally.');
        END IF;

        IF v_order.status != 'COMPLETED' THEN
            RETURN jsonb_build_object('eligible', FALSE, 'reason', 'Only completed orders can be reviewed.');
        END IF;

        -- Conflict of interest: check if caller is member of restaurant
        IF public.is_restaurant_member(v_user_id, v_order.restaurant_id) THEN
            RETURN jsonb_build_object('eligible', FALSE, 'reason', 'Conflict of interest: Restaurant members cannot review their own restaurant.');
        END IF;

        -- Check existing active review across canonical order AND custom meal request
        SELECT id INTO v_existing_id
        FROM public.reviews
        WHERE (order_id = v_order.id
               OR (custom_meal_request_id IS NOT NULL AND custom_meal_request_id = v_order.custom_meal_request_id))
          AND visibility_status != 'DELETED_BY_AUTHOR';

        IF v_existing_id IS NOT NULL THEN
            RETURN jsonb_build_object('eligible', FALSE, 'reason', 'Experience already reviewed. Custom meals and converted orders share a single reviewable experience.', 'existing_review_id', v_existing_id);
        END IF;

        -- Collect ordered items
        SELECT jsonb_agg(jsonb_build_object(
            'order_item_id', oi.id,
            'menu_item_id', oi.menu_item_id,
            'item_name', oi.item_name,
            'unit_price_tzs', oi.unit_price_tzs
        )) INTO v_items
        FROM public.order_items oi
        WHERE oi.order_id = v_order.id AND oi.menu_item_id IS NOT NULL;

        RETURN jsonb_build_object(
            'eligible', TRUE,
            'source_type', CASE WHEN v_order.custom_meal_request_id IS NOT NULL THEN 'CUSTOM_MEAL' ELSE 'ORDER' END,
            'order_id', v_order.id,
            'custom_meal_request_id', v_order.custom_meal_request_id,
            'restaurant_id', v_order.restaurant_id,
            'restaurant_name', v_order.restaurant_name,
            'branch_id', v_order.branch_id,
            'items', COALESCE(v_items, '[]'::jsonb),
            'allowed_aspects', jsonb_build_array('FOOD_QUALITY', 'TEMPERATURE', 'ORDER_ACCURACY', 'VALUE_FOR_MONEY', 'PACKAGING', 'PORTION_SIZE', 'PREPARATION', 'RESTAURANT_DELIVERY')
        );

    ELSIF p_source_type = 'RESERVATION' THEN
        SELECT r.*, rest.name AS restaurant_name INTO v_res
        FROM public.reservations r
        JOIN public.restaurants rest ON rest.id = r.restaurant_id
        WHERE r.id = p_source_id;

        IF NOT FOUND THEN
            RETURN jsonb_build_object('eligible', FALSE, 'reason', 'Reservation not found.');
        END IF;

        IF v_res.user_id != v_user_id THEN
            RETURN jsonb_build_object('eligible', FALSE, 'reason', 'You can only review reservations you booked personally.');
        END IF;

        IF v_res.status != 'COMPLETED' THEN
            RETURN jsonb_build_object('eligible', FALSE, 'reason', 'Only completed dine-in reservations can be reviewed.');
        END IF;

        IF public.is_restaurant_member(v_user_id, v_res.restaurant_id) THEN
            RETURN jsonb_build_object('eligible', FALSE, 'reason', 'Conflict of interest: Restaurant members cannot review their own restaurant.');
        END IF;

        SELECT id INTO v_existing_id
        FROM public.reviews
        WHERE reservation_id = p_source_id AND visibility_status != 'DELETED_BY_AUTHOR';

        IF v_existing_id IS NOT NULL THEN
            RETURN jsonb_build_object('eligible', FALSE, 'reason', 'Reservation already reviewed.', 'existing_review_id', v_existing_id);
        END IF;

        RETURN jsonb_build_object(
            'eligible', TRUE,
            'source_type', 'RESERVATION',
            'reservation_id', v_res.id,
            'restaurant_id', v_res.restaurant_id,
            'restaurant_name', v_res.restaurant_name,
            'branch_id', v_res.branch_id,
            'allowed_aspects', jsonb_build_array('FOOD_QUALITY', 'SERVICE', 'VALUE_FOR_MONEY', 'CLEANLINESS', 'ATMOSPHERE')
        );
    ELSE
        RAISE EXCEPTION '400 Bad Request: Invalid source type. Must be ORDER or RESERVATION.';
    END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;
