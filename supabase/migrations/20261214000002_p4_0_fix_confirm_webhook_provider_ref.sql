-- ============================================================================
-- Prompt P4-0: Fix confirm_payment_webhook_rpc provider_reference overwrite
-- Recreated from 20261213000005_p3_2_one_tap_auto_accept.sql (lines 416-689).
--
-- Bug caught by P4-0 SQL idempotency test (Group 4 call 2):
--   confirm_payment_webhook_rpc passed p_merchant_reference as the 2nd arg
--   (p_provider_reference) to finalize_payment_capture_rpc, overwriting
--   payments.provider_reference with our merchant reference after capture.
--   Subsequent duplicate webhooks or get-payment-status calls carrying the
--   gateway reference then failed with 'Payment provider/reference mismatch'.
--
-- Changes:
--   1. Pass NULL as finalize_payment_capture_rpc's p_provider_reference so
--      the existing payments.provider_reference is preserved (gateway ref still
--      updates provider_transaction_id).
--   2. Accept p_gateway_reference when it matches provider_reference OR
--      provider_transaction_id OR merchant_reference (so legacy rows already
--      rewritten on staging/production continue to confirm idempotently).
-- ============================================================================

BEGIN;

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
     OR (
       v_payment.provider_reference IS NOT NULL
       AND p_gateway_reference IS DISTINCT FROM v_payment.provider_reference
       AND p_gateway_reference IS DISTINCT FROM v_payment.provider_transaction_id
       AND p_gateway_reference IS DISTINCT FROM v_payment.merchant_reference
     ) THEN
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

  -- Pass NULL for p_provider_reference so payments.provider_reference is NOT overwritten with merchant_reference
  PERFORM public.finalize_payment_capture_rpc(
    v_payment.id,
    NULL,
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

COMMIT;
