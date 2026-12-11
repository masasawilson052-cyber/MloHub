-- Migration: 20261211000006_money_control_reconciliation_and_refund_tracking.sql
-- Description:
--   Prompt 32: Money Control — Payment Queue, Traceable Refund Lifecycle,
--   Customer Refund Timeline + Confirmed SMS, Daily Money Reconciliation & 06:00 EAT Cron.
--
--   1. Refund lifecycle columns on public.refund_requests:
--      sent_to_provider_at, confirmed_by_provider_at, retry_count, last_retry_at,
--      alt_payout_phone, alt_payout_requested_by, alt_payout_requested_at,
--      alt_payout_second_approver_id, alt_payout_second_approved_at,
--      alt_payout_customer_confirmed, alt_payout_phone_matches_verified,
--      alt_payout_reason, expected_arrival_hours.
--   2. Recreate public.finalize_refund_provider_result (from 20261201000003):
--      - Hard guard: NEVER mark REFUNDED / PARTIALLY_REFUNDED without a non-empty
--        provider confirmation reference (p_provider_refund_ref).
--      - Sets confirmed_by_provider_at and enqueues customer SMS + push + in-app
--        notification (dedupe_key = 'refund_confirmed:' || refund_id).
--   3. Admin Payment Queue RPCs:
--      - get_admin_payment_queue(p_pending_minutes)
--      - admin_decide_payment_queue_secure(p_payment_id, p_decision, p_reason, p_target_order_id, p_review_case_id)
--   4. Admin Refund Queue & Failed Refund Actions (AAL2 + dual-control on unverified phone):
--      - get_admin_refund_queue(p_status, p_stuck_only)
--      - admin_mark_refund_sent_to_provider_secure(p_refund_request_id, p_provider_reference, p_reason)
--      - admin_retry_failed_refund_secure(p_refund_request_id, p_reason)
--      - admin_route_failed_refund_alt_phone_secure(p_refund_request_id, p_alt_phone, p_customer_confirmed, p_reason)
--      - admin_second_approve_alt_phone_refund_secure(p_refund_request_id, p_reason)
--   5. Customer refund timeline:
--      - Recreate get_order_refund_status(p_order_id) with full timeline timestamps & expected hours.
--   6. Daily Money Reconciliation:
--      - Table public.daily_money_reconciliations (PK reconciliation_date for daily idempotency)
--      - Helper _compute_daily_money_reconciliation(p_date) (revoked from PUBLIC/anon/authenticated)
--      - Admin RPC get_admin_daily_reconciliation(p_date)
--      - Cron job run_daily_money_reconciliation_job(p_date) scheduled at 06:00 EAT ('0 3 * * *' UTC).

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. REFUND TRACEABILITY COLUMNS
-- ----------------------------------------------------------------------------
ALTER TABLE public.refund_requests
    ADD COLUMN IF NOT EXISTS sent_to_provider_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS confirmed_by_provider_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS retry_count INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_retry_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS alt_payout_phone TEXT,
    ADD COLUMN IF NOT EXISTS alt_payout_requested_by UUID REFERENCES auth.users(id),
    ADD COLUMN IF NOT EXISTS alt_payout_requested_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS alt_payout_second_approver_id UUID REFERENCES auth.users(id),
    ADD COLUMN IF NOT EXISTS alt_payout_second_approved_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS alt_payout_customer_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS alt_payout_phone_matches_verified BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS alt_payout_reason TEXT,
    ADD COLUMN IF NOT EXISTS expected_arrival_hours INTEGER NOT NULL DEFAULT 24;

-- Backfill confirmed_by_provider_at for already completed refunds
UPDATE public.refund_requests
SET confirmed_by_provider_at = COALESCE(confirmed_by_provider_at, completed_at),
    sent_to_provider_at = COALESCE(sent_to_provider_at, reviewed_at, completed_at)
WHERE status IN ('REFUNDED'::public.refund_status_enum, 'PARTIALLY_REFUNDED'::public.refund_status_enum)
  AND completed_at IS NOT NULL
  AND confirmed_by_provider_at IS NULL;

-- ----------------------------------------------------------------------------
-- 2. RECREATE: public.finalize_refund_provider_result (from 20261201000003)
--    Adds:
--      a) Strict guard: never mark REFUNDED/PARTIALLY_REFUNDED without provider ref.
--      b) Sets confirmed_by_provider_at and enqueues customer SMS + Push on confirmation.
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
  v_now TIMESTAMPTZ := clock_timestamp();
  v_clean_ref TEXT := trim(COALESCE(p_provider_refund_ref, ''));
  v_cust RECORD;
  v_cust_lang TEXT := 'sw';
  v_cust_phone TEXT := NULL;
  v_dedupe TEXT;
  v_notif_id VARCHAR(80);
  v_token RECORD;
  v_title_en TEXT := 'Refund Confirmed';
  v_title_sw TEXT := 'Rejesho Limethibitishwa';
  v_body_en TEXT;
  v_body_sw TEXT;
BEGIN
  SELECT * INTO v_req FROM public.refund_requests WHERE id = p_refund_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Refund request % not found', p_refund_request_id;
  END IF;

  IF v_req.status IN ('REFUNDED', 'PARTIALLY_REFUNDED') THEN
    RETURN jsonb_build_object('success', true, 'idempotent', true, 'message', 'Refund already completed (idempotent)');
  END IF;

  -- HARD GUARD: Never mark a refund done without the provider's confirmation reference
  IF p_status IN ('REFUNDED', 'PARTIALLY_REFUNDED') AND length(v_clean_ref) < 3 THEN
    RAISE EXCEPTION '400 Bad Request: Provider confirmation reference is required before marking a refund as %.', p_status;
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
      SELECT id, status, order_number, customer_phone INTO v_order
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
        INSERT INTO public.financial_ledger_entries (
          batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
          payment_id, refund_id, amount_tzs, direction, account_type,
          reference_type, reference_id, description, idempotency_key
        ) VALUES (
          v_batch_id, 'REFUND_REVERSAL', 'ORDER', v_order.id, v_req.restaurant_id, v_req.customer_user_id,
          v_payment.id, v_req.id, v_captured_total, 'CREDIT', 'PROVIDER_RECEIVABLE',
          'PROVIDER_REFUND', v_clean_ref, 'Cancelled order full refund reversal to provider', v_idem || '_credit_prov'
        );

        IF COALESCE(v_snap.restaurant_net_payable_tzs, 0) > 0 THEN
          INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
            payment_id, refund_id, amount_tzs, direction, account_type,
            reference_type, reference_id, description, idempotency_key
          ) VALUES (
            v_batch_id, 'REFUND_REVERSAL', 'ORDER', v_order.id, v_req.restaurant_id, v_req.customer_user_id,
            v_payment.id, v_req.id, v_snap.restaurant_net_payable_tzs, 'DEBIT', 'RESTAURANT_PAYABLE',
            'PROVIDER_REFUND', v_clean_ref, 'Cancelled order reversal of merchant payable entitlement', v_idem || '_debit_rest'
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
            'PROVIDER_REFUND', v_clean_ref, 'Cancelled order reversal of platform commission and service fee', v_idem || '_debit_plat'
          );
        END IF;

        v_did_exact_reversal := TRUE;
      END IF;
    END IF;

    -- Case 2: Standard refund posting
    IF NOT v_did_exact_reversal THEN
      IF v_req.responsibility = 'PLATFORM' THEN
        INSERT INTO public.financial_ledger_entries (
          batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
          payment_id, refund_id, amount_tzs, direction, account_type,
          reference_type, reference_id, description, idempotency_key
        ) VALUES (
          v_batch_id, 'REFUND_REVERSAL', 'REFUND', v_req.id::text, v_req.restaurant_id, v_req.customer_user_id,
          v_payment.id, v_req.id, v_refund_amount, 'DEBIT', 'PLATFORM_REVENUE',
          'PROVIDER_REFUND', v_clean_ref, 'Platform-funded refund reversal', v_idem || '_debit_plat'
        ), (
          v_batch_id, 'REFUND_REVERSAL', 'REFUND', v_req.id::text, v_req.restaurant_id, v_req.customer_user_id,
          v_payment.id, v_req.id, v_refund_amount, 'CREDIT', 'PROVIDER_RECEIVABLE',
          'PROVIDER_REFUND', v_clean_ref, 'Provider refund disbursement to customer', v_idem || '_credit_prov'
        );
      ELSE
        INSERT INTO public.financial_ledger_entries (
          batch_id, entry_type, entity_type, entity_id, restaurant_id, customer_user_id,
          payment_id, refund_id, amount_tzs, direction, account_type,
          reference_type, reference_id, description, idempotency_key
        ) VALUES (
          v_batch_id, 'REFUND_REVERSAL', 'REFUND', v_req.id::text, v_req.restaurant_id, v_req.customer_user_id,
          v_payment.id, v_req.id, v_refund_amount, 'DEBIT', 'RESTAURANT_PAYABLE',
          'PROVIDER_REFUND', v_clean_ref, 'Merchant-funded refund reversal', v_idem || '_debit_rest'
        ), (
          v_batch_id, 'REFUND_REVERSAL', 'REFUND', v_req.id::text, v_req.restaurant_id, v_req.customer_user_id,
          v_payment.id, v_req.id, v_refund_amount, 'CREDIT', 'PROVIDER_RECEIVABLE',
          'PROVIDER_REFUND', v_clean_ref, 'Provider refund disbursement to customer', v_idem || '_credit_prov'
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
        refunded_at = v_now
    WHERE id = v_payment.id;

    UPDATE public.refund_requests
    SET status = p_status,
        approved_amount_tzs = COALESCE(approved_amount_tzs, v_refund_amount),
        provider_refund_reference = v_clean_ref,
        sent_to_provider_at = COALESCE(sent_to_provider_at, v_now),
        confirmed_by_provider_at = v_now,
        completed_at = v_now,
        failure_reason = NULL
    WHERE id = v_req.id;

    -- Enqueue customer SMS + push + in-app notification on confirmed refund
    SELECT p.phone, p.language INTO v_cust
    FROM public.profiles p
    WHERE p.id = v_req.customer_user_id;

    v_cust_lang := CASE WHEN lower(COALESCE(v_cust.language, 'sw')) = 'en' THEN 'en' ELSE 'sw' END;
    v_cust_phone := COALESCE(
      NULLIF(trim(v_req.alt_payout_phone), ''),
      NULLIF(trim(public.normalize_tz_phone(v_cust.phone)), ''),
      NULLIF(trim(v_payment.phone_number), '')
    );
    v_dedupe := 'refund_confirmed:' || v_req.id::TEXT;
    v_body_en := 'Your refund of TZS ' || v_refund_amount::TEXT || ' has been confirmed by the provider (Ref: ' || v_clean_ref || '). Money has been sent to your number.';
    v_body_sw := 'Rejesho lako la TZS ' || v_refund_amount::TEXT || ' limethibitishwa na mtoa huduma (Kumb: ' || v_clean_ref || '). Pesa imetumwa kwenye namba yako.';

    PERFORM public.emit_notification_event(
      p_event_type := 'REFUND_PROCESSED'::public.notification_event_type_enum,
      p_aggregate_type := 'REFUND',
      p_aggregate_id := v_req.id::TEXT,
      p_payload := jsonb_build_object(
        'refund_request_id', v_req.id,
        'order_id', v_req.order_id,
        'amount_tzs', v_refund_amount,
        'provider_refund_reference', v_clean_ref,
        'customer_user_id', v_req.customer_user_id,
        'dedupe_key', v_dedupe
      ),
      p_idempotency_key := v_dedupe,
      p_priority := 'HIGH'::public.notification_priority_enum,
      p_communication_class := 'TRANSACTIONAL'::public.communication_class_enum
    );

    INSERT INTO public.notifications (
      user_id, type, category, title_en, title_sw, message_en, message_sw,
      action_type, data, communication_class, priority, locale, dedupe_key
    ) VALUES (
      v_req.customer_user_id, 'REFUND_PROCESSED', 'PAYMENT'::public.notification_category_enum,
      v_title_en, v_title_sw, v_body_en, v_body_sw,
      'OPEN_ORDER', jsonb_build_object('order_id', v_req.order_id, 'refund_request_id', v_req.id, 'amount_tzs', v_refund_amount, 'provider_refund_reference', v_clean_ref),
      'TRANSACTIONAL'::public.communication_class_enum, 'HIGH'::public.notification_priority_enum,
      v_cust_lang, v_dedupe
    )
    ON CONFLICT (user_id, dedupe_key) DO NOTHING
    RETURNING id INTO v_notif_id;

    IF v_notif_id IS NOT NULL THEN
      IF v_cust_phone IS NOT NULL THEN
        INSERT INTO public.notification_deliveries (
          notification_id, user_id, channel, recipient_address, provider, status,
          idempotency_key, locale, rendered_title, rendered_body
        ) VALUES (
          v_notif_id, v_req.customer_user_id, 'SMS'::public.notification_channel_enum,
          v_cust_phone, 'BEEM_NEXTSMS', 'PENDING'::public.notification_delivery_status_enum,
          v_dedupe || ':sms', v_cust_lang,
          CASE WHEN v_cust_lang = 'en' THEN v_title_en ELSE v_title_sw END,
          CASE WHEN v_cust_lang = 'en' THEN v_body_en ELSE v_body_sw END
        )
        ON CONFLICT (idempotency_key) DO NOTHING;
      END IF;

      FOR v_token IN
        SELECT id, expo_token FROM public.push_tokens
        WHERE user_id = v_req.customer_user_id AND revoked_at IS NULL AND expo_token IS NOT NULL AND trim(expo_token) <> ''
      LOOP
        INSERT INTO public.notification_deliveries (
          notification_id, user_id, channel, recipient_address, provider, status,
          idempotency_key, locale, rendered_title, rendered_body
        ) VALUES (
          v_notif_id, v_req.customer_user_id, 'PUSH'::public.notification_channel_enum,
          v_token.expo_token, 'EXPO_PUSH', 'PENDING'::public.notification_delivery_status_enum,
          v_dedupe || ':push:' || v_token.id, v_cust_lang,
          CASE WHEN v_cust_lang = 'en' THEN v_title_en ELSE v_title_sw END,
          CASE WHEN v_cust_lang = 'en' THEN v_body_en ELSE v_body_sw END
        )
        ON CONFLICT (idempotency_key) DO NOTHING;
      END LOOP;
    END IF;

  ELSIF p_status = 'PROVIDER_PROCESSING'::public.refund_status_enum THEN
    UPDATE public.refund_requests
    SET status = p_status,
        provider_refund_reference = COALESCE(NULLIF(v_clean_ref, ''), provider_refund_reference),
        sent_to_provider_at = COALESCE(sent_to_provider_at, v_now)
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
    'provider_refund_reference', NULLIF(v_clean_ref, ''),
    'exact_cancelled_order_reversal', v_did_exact_reversal
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.finalize_refund_provider_result(UUID, TEXT, public.refund_status_enum, TEXT) FROM public, authenticated, anon;
GRANT EXECUTE ON FUNCTION public.finalize_refund_provider_result(UUID, TEXT, public.refund_status_enum, TEXT) TO service_role;

-- ----------------------------------------------------------------------------
-- 3. PAYMENT QUEUE: STUCK PENDING > 10 MIN & PAYMENT REVIEW CASES
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_payment_queue(
    p_pending_minutes INTEGER DEFAULT 10
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_mins INTEGER := GREATEST(1, COALESCE(p_pending_minutes, 10));
    v_pending JSONB;
    v_cases JSONB;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.is_admin(auth.uid()) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', p.id,
            'order_id', p.order_id,
            'order_number', o.order_number,
            'restaurant_id', p.restaurant_id,
            'restaurant_name', COALESCE(r.name, ''),
            'amount_tzs', p.amount_tzs::BIGINT,
            'status', p.status::TEXT,
            'provider', COALESCE(p.provider, 'SELCOM'),
            'payment_method', p.payment_method::TEXT,
            'merchant_reference', p.merchant_reference,
            'provider_reference', p.provider_reference,
            'failure_reason', p.failure_reason,
            'gateway_response', COALESCE(p.gateway_response, '{}'::jsonb),
            'created_at', p.created_at,
            'minutes_pending', GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - p.created_at)) / 60.0))::INTEGER
        ) ORDER BY p.created_at ASC
    ), '[]'::jsonb)
    INTO v_pending
    FROM public.payments p
    LEFT JOIN public.orders o ON o.id = p.order_id
    LEFT JOIN public.restaurants r ON r.id = p.restaurant_id
    WHERE p.status = 'PENDING'::public.payment_status_enum
      AND p.duplicate_of_payment_id IS NULL
      AND p.created_at < (v_now - make_interval(mins => v_mins));

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', prc.id,
            'payment_id', prc.payment_id,
            'order_id', prc.order_id,
            'order_number', o.order_number,
            'restaurant_name', COALESCE(r.name, ''),
            'reason', prc.reason,
            'amount_tzs', ROUND(prc.amount_tzs)::BIGINT,
            'status', prc.status,
            'created_at', prc.created_at,
            'payment_status', p.status::TEXT,
            'provider', COALESCE(p.provider, 'SELCOM'),
            'merchant_reference', p.merchant_reference,
            'provider_reference', p.provider_reference,
            'duplicate_of_payment_id', p.duplicate_of_payment_id
        ) ORDER BY prc.created_at ASC
    ), '[]'::jsonb)
    INTO v_cases
    FROM public.payment_review_cases prc
    LEFT JOIN public.payments p ON p.id = prc.payment_id
    LEFT JOIN public.orders o ON o.id = COALESCE(prc.order_id, p.order_id)
    LEFT JOIN public.restaurants r ON r.id = COALESCE(p.restaurant_id, o.restaurant_id)
    WHERE prc.status = 'OPEN';

    RETURN jsonb_build_object(
        'generated_at', v_now,
        'pending_threshold_minutes', v_mins,
        'pending_payments', v_pending,
        'review_cases', v_cases
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_payment_queue(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_payment_queue(INTEGER) TO authenticated, service_role;

-- Admin decision RPC on payment queue (AAL2 + reason + audit_logs)
CREATE OR REPLACE FUNCTION public.admin_decide_payment_queue_secure(
    p_payment_id VARCHAR(80),
    p_decision TEXT,
    p_reason TEXT,
    p_target_order_id VARCHAR(80) DEFAULT NULL,
    p_review_case_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_decision TEXT := upper(trim(COALESCE(p_decision, '')));
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_payment RECORD;
    v_order RECORD;
    v_refund_res JSONB;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.require_admin_aal2();
    IF NOT public.is_admin(v_actor) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;
    IF length(v_reason) < 3 THEN
        RAISE EXCEPTION '400 Bad Request: A decision reason (at least 3 characters) is required.';
    END IF;
    IF v_decision NOT IN ('MARK_FAILED', 'ATTACH_TO_ORDER', 'REFUND_DUPLICATE', 'DISMISS_CASE') THEN
        RAISE EXCEPTION '400 Bad Request: Unsupported payment decision %.', v_decision;
    END IF;

    SELECT * INTO v_payment FROM public.payments WHERE id = p_payment_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Payment % not found.', p_payment_id;
    END IF;

    IF v_decision = 'MARK_FAILED' THEN
        IF v_payment.status <> 'PENDING'::public.payment_status_enum THEN
            RAISE EXCEPTION '400 Bad Request: Only PENDING payments can be marked FAILED (current: %).', v_payment.status;
        END IF;

        UPDATE public.payments
        SET status = 'FAILED'::public.payment_status_enum,
            failed_at = v_now,
            failure_reason = v_reason,
            updated_at = v_now
        WHERE id = p_payment_id;

        IF p_review_case_id IS NOT NULL THEN
            UPDATE public.payment_review_cases SET status = 'RESOLVED' WHERE id = p_review_case_id;
        END IF;

        INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
        VALUES (v_actor, 'ADMIN_PAYMENT_MARK_FAILED', 'PAYMENT', p_payment_id,
            jsonb_build_object('reason', v_reason, 'review_case_id', p_review_case_id, 'amount_tzs', v_payment.amount_tzs));

        RETURN jsonb_build_object('success', TRUE, 'decision', v_decision, 'payment_id', p_payment_id, 'status', 'FAILED');

    ELSIF v_decision = 'ATTACH_TO_ORDER' THEN
        IF NULLIF(trim(COALESCE(p_target_order_id, '')), '') IS NULL THEN
            RAISE EXCEPTION '400 Bad Request: Target order_id is required to attach a payment.';
        END IF;
        SELECT id, order_number, restaurant_id, total_tzs INTO v_order FROM public.orders WHERE id = p_target_order_id FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION '404 Not Found: Target order % not found.', p_target_order_id;
        END IF;

        UPDATE public.payments
        SET order_id = v_order.id,
            restaurant_id = COALESCE(restaurant_id, v_order.restaurant_id),
            updated_at = v_now
        WHERE id = p_payment_id;

        IF p_review_case_id IS NOT NULL THEN
            UPDATE public.payment_review_cases SET status = 'RESOLVED', order_id = v_order.id WHERE id = p_review_case_id;
        END IF;

        INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
        VALUES (v_actor, 'ADMIN_PAYMENT_ATTACH_ORDER', 'PAYMENT', p_payment_id,
            jsonb_build_object('reason', v_reason, 'target_order_id', v_order.id, 'order_number', v_order.order_number, 'review_case_id', p_review_case_id));

        RETURN jsonb_build_object('success', TRUE, 'decision', v_decision, 'payment_id', p_payment_id, 'order_id', v_order.id);

    ELSIF v_decision = 'REFUND_DUPLICATE' THEN
        IF v_payment.status <> 'SUCCESS'::public.payment_status_enum THEN
            RAISE EXCEPTION '400 Bad Request: Only captured SUCCESS payments can be refunded as duplicates.';
        END IF;

        v_refund_res := public.request_refund_admin_secure(
            p_payment_id := p_payment_id,
            p_requested_amount_tzs := v_payment.amount_tzs::BIGINT,
            p_reason_code := 'DUPLICATE_PAYMENT',
            p_reason_detail := v_reason,
            p_idempotency_key := 'dup_refund:' || p_payment_id,
            p_admin_user_id := v_actor,
            p_affected_items := '[]'::jsonb
        );

        IF p_review_case_id IS NOT NULL THEN
            UPDATE public.payment_review_cases SET status = 'REFUNDED' WHERE id = p_review_case_id;
        END IF;

        INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
        VALUES (v_actor, 'ADMIN_PAYMENT_REFUND_DUPLICATE', 'PAYMENT', p_payment_id,
            jsonb_build_object('reason', v_reason, 'review_case_id', p_review_case_id, 'refund_result', v_refund_res));

        RETURN jsonb_build_object('success', TRUE, 'decision', v_decision, 'payment_id', p_payment_id, 'refund_request_id', v_refund_res->>'refund_request_id');

    ELSE
        -- DISMISS_CASE
        IF p_review_case_id IS NULL THEN
            RAISE EXCEPTION '400 Bad Request: review_case_id is required to dismiss a review case.';
        END IF;
        UPDATE public.payment_review_cases SET status = 'DISMISSED' WHERE id = p_review_case_id;

        INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
        VALUES (v_actor, 'ADMIN_PAYMENT_DISMISS_CASE', 'PAYMENT_REVIEW_CASE', p_review_case_id::TEXT,
            jsonb_build_object('reason', v_reason, 'payment_id', p_payment_id));

        RETURN jsonb_build_object('success', TRUE, 'decision', v_decision, 'review_case_id', p_review_case_id);
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_decide_payment_queue_secure(VARCHAR, TEXT, TEXT, VARCHAR, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_decide_payment_queue_secure(VARCHAR, TEXT, TEXT, VARCHAR, UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. ADMIN REFUND TRACKING QUEUE & FAILED REFUND ACTIONS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_refund_queue(
    p_status TEXT DEFAULT 'ALL',
    p_stuck_only BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_status TEXT := upper(trim(COALESCE(p_status, 'ALL')));
    v_items JSONB;
    v_stuck_count INTEGER := 0;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.is_admin(auth.uid()) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_stuck_count
    FROM public.refund_requests rr
    WHERE rr.status NOT IN (
        'REFUNDED'::public.refund_status_enum,
        'PARTIALLY_REFUNDED'::public.refund_status_enum,
        'REJECTED'::public.refund_status_enum,
        'CANCELLED'::public.refund_status_enum
    )
      AND rr.completed_at IS NULL
      AND rr.requested_at < (v_now - INTERVAL '24 hours');

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', rr.id,
            'payment_id', rr.payment_id,
            'order_id', rr.order_id,
            'order_number', o.order_number,
            'restaurant_id', rr.restaurant_id,
            'restaurant_name', COALESCE(r.name, ''),
            'customer_user_id', rr.customer_user_id,
            'customer_name', COALESCE(cp.full_name, ''),
            'customer_verified_phone', CASE WHEN cp.is_phone_verified OR cp.phone_verified_at IS NOT NULL THEN cp.phone ELSE NULL END,
            'payment_phone', p.phone_number,
            'requested_amount_tzs', rr.requested_amount_tzs::BIGINT,
            'approved_amount_tzs', rr.approved_amount_tzs::BIGINT,
            'reason_code', rr.reason_code,
            'reason_detail', rr.reason_detail,
            'responsibility', rr.responsibility::TEXT,
            'status', rr.status::TEXT,
            'requested_at', rr.requested_at,
            'approved_at', rr.reviewed_at,
            'sent_to_provider_at', rr.sent_to_provider_at,
            'confirmed_by_provider_at', COALESCE(rr.confirmed_by_provider_at, rr.completed_at),
            'provider_refund_reference', rr.provider_refund_reference,
            'failure_reason', rr.failure_reason,
            'retry_count', rr.retry_count,
            'last_retry_at', rr.last_retry_at,
            'alt_payout_phone', rr.alt_payout_phone,
            'alt_payout_phone_matches_verified', rr.alt_payout_phone_matches_verified,
            'alt_payout_requested_by', rr.alt_payout_requested_by,
            'alt_payout_second_approver_id', rr.alt_payout_second_approver_id,
            'needs_second_admin_approval', (
                rr.alt_payout_phone IS NOT NULL
                AND rr.alt_payout_phone_matches_verified = FALSE
                AND rr.alt_payout_second_approver_id IS NULL
            ),
            'hours_waiting', CASE
                WHEN rr.status IN ('REFUNDED'::public.refund_status_enum, 'PARTIALLY_REFUNDED'::public.refund_status_enum, 'REJECTED'::public.refund_status_enum, 'CANCELLED'::public.refund_status_enum)
                THEN 0
                ELSE GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_now - rr.requested_at)) / 3600.0))::INTEGER
            END,
            'is_stuck_24h', (
                rr.status NOT IN ('REFUNDED'::public.refund_status_enum, 'PARTIALLY_REFUNDED'::public.refund_status_enum, 'REJECTED'::public.refund_status_enum, 'CANCELLED'::public.refund_status_enum)
                AND rr.completed_at IS NULL
                AND rr.requested_at < (v_now - INTERVAL '24 hours')
            )
        )
        ORDER BY
            (
                rr.status NOT IN ('REFUNDED'::public.refund_status_enum, 'PARTIALLY_REFUNDED'::public.refund_status_enum, 'REJECTED'::public.refund_status_enum, 'CANCELLED'::public.refund_status_enum)
                AND rr.completed_at IS NULL
                AND rr.requested_at < (v_now - INTERVAL '24 hours')
            ) DESC,
            rr.requested_at DESC
    ), '[]'::jsonb)
    INTO v_items
    FROM public.refund_requests rr
    LEFT JOIN public.orders o ON o.id = rr.order_id
    LEFT JOIN public.restaurants r ON r.id = rr.restaurant_id
    LEFT JOIN public.payments p ON p.id = rr.payment_id
    LEFT JOIN public.profiles cp ON cp.id = rr.customer_user_id
    WHERE (v_status = 'ALL' OR rr.status::TEXT = v_status)
      AND (
          NOT COALESCE(p_stuck_only, FALSE)
          OR (
              rr.status NOT IN ('REFUNDED'::public.refund_status_enum, 'PARTIALLY_REFUNDED'::public.refund_status_enum, 'REJECTED'::public.refund_status_enum, 'CANCELLED'::public.refund_status_enum)
              AND rr.completed_at IS NULL
              AND rr.requested_at < (v_now - INTERVAL '24 hours')
          )
      );

    RETURN jsonb_build_object(
        'generated_at', v_now,
        'stuck_over_24h_count', v_stuck_count,
        'refunds', v_items
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_refund_queue(TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_refund_queue(TEXT, BOOLEAN) TO authenticated, service_role;

-- Mark an approved refund as sent to provider (NEVER marks REFUNDED!)
CREATE OR REPLACE FUNCTION public.admin_mark_refund_sent_to_provider_secure(
    p_refund_request_id UUID,
    p_provider_reference TEXT,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_ref TEXT := trim(COALESCE(p_provider_reference, ''));
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_req RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.require_admin_aal2();
    IF NOT public.is_admin(v_actor) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;
    IF length(v_ref) < 3 OR length(v_reason) < 3 THEN
        RAISE EXCEPTION '400 Bad Request: Provider dispatch reference and reason are required.';
    END IF;

    SELECT * INTO v_req FROM public.refund_requests WHERE id = p_refund_request_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Refund request % not found.', p_refund_request_id;
    END IF;
    IF v_req.status <> 'APPROVED'::public.refund_status_enum THEN
        RAISE EXCEPTION '400 Bad Request: Only APPROVED refunds can be sent to provider (current: %).', v_req.status;
    END IF;

    UPDATE public.refund_requests
    SET status = 'PROVIDER_PROCESSING'::public.refund_status_enum,
        sent_to_provider_at = v_now,
        provider_refund_reference = v_ref
    WHERE id = p_refund_request_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (v_actor, 'ADMIN_REFUND_SENT_TO_PROVIDER', 'REFUND', p_refund_request_id::TEXT,
        jsonb_build_object('provider_reference', v_ref, 'reason', v_reason));

    RETURN jsonb_build_object('success', TRUE, 'refund_request_id', p_refund_request_id, 'status', 'PROVIDER_PROCESSING', 'sent_to_provider_at', v_now);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_mark_refund_sent_to_provider_secure(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_mark_refund_sent_to_provider_secure(UUID, TEXT, TEXT) TO authenticated, service_role;

-- Retry a failed refund (AAL2 + reason + audit)
CREATE OR REPLACE FUNCTION public.admin_retry_failed_refund_secure(
    p_refund_request_id UUID,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_req RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.require_admin_aal2();
    IF NOT public.is_admin(v_actor) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;
    IF length(v_reason) < 3 THEN
        RAISE EXCEPTION '400 Bad Request: A retry reason is required.';
    END IF;

    SELECT * INTO v_req FROM public.refund_requests WHERE id = p_refund_request_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Refund request % not found.', p_refund_request_id;
    END IF;
    IF v_req.status NOT IN ('FAILED'::public.refund_status_enum, 'MANUAL_ACTION_REQUIRED'::public.refund_status_enum) THEN
        RAISE EXCEPTION '400 Bad Request: Only FAILED refunds can be retried (current: %).', v_req.status;
    END IF;
    IF v_req.alt_payout_phone IS NOT NULL
       AND v_req.alt_payout_phone_matches_verified = FALSE
       AND v_req.alt_payout_second_approver_id IS NULL THEN
        RAISE EXCEPTION '403 Forbidden: Alternate phone refund requires second administrator approval before retry.';
    END IF;

    UPDATE public.refund_requests
    SET status = 'APPROVED'::public.refund_status_enum,
        retry_count = retry_count + 1,
        last_retry_at = v_now,
        failure_reason = NULL
    WHERE id = p_refund_request_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (v_actor, 'ADMIN_RETRY_FAILED_REFUND', 'REFUND', p_refund_request_id::TEXT,
        jsonb_build_object('reason', v_reason, 'retry_count', v_req.retry_count + 1));

    RETURN jsonb_build_object('success', TRUE, 'refund_request_id', p_refund_request_id, 'status', 'APPROVED', 'retry_count', v_req.retry_count + 1);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_retry_failed_refund_secure(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_retry_failed_refund_secure(UUID, TEXT) TO authenticated, service_role;

-- Route failed refund to alternate customer-confirmed phone (auto-approved if matches verified phone, else dual admin approval!)
CREATE OR REPLACE FUNCTION public.admin_route_failed_refund_alt_phone_secure(
    p_refund_request_id UUID,
    p_alt_phone TEXT,
    p_customer_confirmed BOOLEAN,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_norm_alt TEXT := public.normalize_tz_phone(p_alt_phone);
    v_req RECORD;
    v_profile RECORD;
    v_verified_norm TEXT := NULL;
    v_matches BOOLEAN := FALSE;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.require_admin_aal2();
    IF NOT public.is_admin(v_actor) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;
    IF NOT COALESCE(p_customer_confirmed, FALSE) THEN
        RAISE EXCEPTION '400 Bad Request: Customer confirmation of the alternate phone number is required.';
    END IF;
    IF v_norm_alt IS NULL OR length(v_norm_alt) < 9 THEN
        RAISE EXCEPTION '400 Bad Request: A valid Tanzanian mobile number is required.';
    END IF;
    IF length(v_reason) < 3 THEN
        RAISE EXCEPTION '400 Bad Request: A reason is required.';
    END IF;

    SELECT * INTO v_req FROM public.refund_requests WHERE id = p_refund_request_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Refund request % not found.', p_refund_request_id;
    END IF;
    IF v_req.status NOT IN ('FAILED'::public.refund_status_enum, 'MANUAL_ACTION_REQUIRED'::public.refund_status_enum) THEN
        RAISE EXCEPTION '400 Bad Request: Only FAILED refunds can be routed to an alternate phone (current: %).', v_req.status;
    END IF;

    SELECT phone, is_phone_verified, phone_verified_at INTO v_profile
    FROM public.profiles
    WHERE id = v_req.customer_user_id;

    IF FOUND AND (v_profile.is_phone_verified = TRUE OR v_profile.phone_verified_at IS NOT NULL) AND v_profile.phone IS NOT NULL THEN
        v_verified_norm := public.normalize_tz_phone(v_profile.phone);
    END IF;

    v_matches := (v_verified_norm IS NOT NULL AND v_verified_norm = v_norm_alt);

    IF v_matches THEN
        UPDATE public.refund_requests
        SET alt_payout_phone = v_norm_alt,
            alt_payout_customer_confirmed = TRUE,
            alt_payout_phone_matches_verified = TRUE,
            alt_payout_requested_by = v_actor,
            alt_payout_requested_at = v_now,
            alt_payout_second_approver_id = NULL,
            alt_payout_second_approved_at = NULL,
            alt_payout_reason = v_reason,
            status = 'APPROVED'::public.refund_status_enum,
            retry_count = retry_count + 1,
            last_retry_at = v_now,
            failure_reason = NULL
        WHERE id = p_refund_request_id;

        INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
        VALUES (v_actor, 'ADMIN_ROUTE_REFUND_ALT_PHONE_MATCHED', 'REFUND', p_refund_request_id::TEXT,
            jsonb_build_object('alt_phone', v_norm_alt, 'matches_verified', TRUE, 'reason', v_reason));

        RETURN jsonb_build_object(
            'success', TRUE,
            'refund_request_id', p_refund_request_id,
            'status', 'APPROVED',
            'matches_verified_phone', TRUE,
            'needs_second_admin_approval', FALSE
        );
    ELSE
        UPDATE public.refund_requests
        SET alt_payout_phone = v_norm_alt,
            alt_payout_customer_confirmed = TRUE,
            alt_payout_phone_matches_verified = FALSE,
            alt_payout_requested_by = v_actor,
            alt_payout_requested_at = v_now,
            alt_payout_second_approver_id = NULL,
            alt_payout_second_approved_at = NULL,
            alt_payout_reason = v_reason,
            status = 'MANUAL_ACTION_REQUIRED'::public.refund_status_enum
        WHERE id = p_refund_request_id;

        INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
        VALUES (v_actor, 'ADMIN_ROUTE_REFUND_ALT_PHONE_PENDING_DUAL_APPROVAL', 'REFUND', p_refund_request_id::TEXT,
            jsonb_build_object('alt_phone', v_norm_alt, 'matches_verified', FALSE, 'reason', v_reason));

        RETURN jsonb_build_object(
            'success', TRUE,
            'refund_request_id', p_refund_request_id,
            'status', 'MANUAL_ACTION_REQUIRED',
            'matches_verified_phone', FALSE,
            'needs_second_admin_approval', TRUE
        );
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_route_failed_refund_alt_phone_secure(UUID, TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_route_failed_refund_alt_phone_secure(UUID, TEXT, BOOLEAN, TEXT) TO authenticated, service_role;

-- Second-admin dual-control approval for unverified alternate phone
CREATE OR REPLACE FUNCTION public.admin_second_approve_alt_phone_refund_secure(
    p_refund_request_id UUID,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_req RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.require_admin_aal2();
    IF NOT public.is_admin(v_actor) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;
    IF length(v_reason) < 3 THEN
        RAISE EXCEPTION '400 Bad Request: An approval reason is required.';
    END IF;

    SELECT * INTO v_req FROM public.refund_requests WHERE id = p_refund_request_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Refund request % not found.', p_refund_request_id;
    END IF;
    IF v_req.alt_payout_phone IS NULL OR v_req.alt_payout_phone_matches_verified = TRUE THEN
        RAISE EXCEPTION '400 Bad Request: This refund does not require second-admin alternate phone approval.';
    END IF;
    IF v_req.alt_payout_requested_by = v_actor THEN
        RAISE EXCEPTION '403 Forbidden: A different administrator must approve a refund to an unverified phone number.';
    END IF;

    UPDATE public.refund_requests
    SET alt_payout_second_approver_id = v_actor,
        alt_payout_second_approved_at = v_now,
        status = 'APPROVED'::public.refund_status_enum,
        retry_count = retry_count + 1,
        last_retry_at = v_now,
        failure_reason = NULL
    WHERE id = p_refund_request_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (v_actor, 'ADMIN_SECOND_APPROVE_ALT_PHONE_REFUND', 'REFUND', p_refund_request_id::TEXT,
        jsonb_build_object(
            'alt_phone', v_req.alt_payout_phone,
            'requested_by', v_req.alt_payout_requested_by,
            'second_approver', v_actor,
            'reason', v_reason
        ));

    RETURN jsonb_build_object(
        'success', TRUE,
        'refund_request_id', p_refund_request_id,
        'status', 'APPROVED',
        'second_approver_id', v_actor
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_second_approve_alt_phone_refund_secure(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_second_approve_alt_phone_refund_secure(UUID, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. CUSTOMER REFUND STATUS TIMELINE: RECREATE public.get_order_refund_status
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

    SELECT
        id,
        status,
        COALESCE(approved_amount_tzs, requested_amount_tzs)::BIGINT AS amount_tzs,
        requested_at,
        reviewed_at AS approved_at,
        sent_to_provider_at,
        COALESCE(confirmed_by_provider_at, completed_at) AS confirmed_at,
        provider_refund_reference,
        failure_reason,
        expected_arrival_hours,
        COALESCE(confirmed_by_provider_at, completed_at, sent_to_provider_at, reviewed_at, requested_at) AS updated_at
    INTO v_refund
    FROM public.refund_requests
    WHERE order_id = p_order_id
    ORDER BY requested_at DESC
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    RETURN jsonb_build_object(
        'id', v_refund.id,
        'status', v_refund.status::TEXT,
        'amount_tzs', v_refund.amount_tzs,
        'requested_at', v_refund.requested_at,
        'approved_at', v_refund.approved_at,
        'sent_to_provider_at', v_refund.sent_to_provider_at,
        'confirmed_at', v_refund.confirmed_at,
        'provider_refund_reference', v_refund.provider_refund_reference,
        'failure_reason', v_refund.failure_reason,
        'expected_arrival_hours', COALESCE(v_refund.expected_arrival_hours, 24),
        'updated_at', v_refund.updated_at
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_order_refund_status(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_order_refund_status(VARCHAR) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 6. DAILY MONEY RECONCILIATION TABLE, HELPER, ADMIN RPC & 06:00 EAT CRON
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.daily_money_reconciliations (
    reconciliation_date DATE PRIMARY KEY,
    status TEXT NOT NULL CHECK (status IN ('OK', 'MISMATCH')),
    all_balanced BOOLEAN NOT NULL,
    total_discrepancy_tzs BIGINT NOT NULL DEFAULT 0,
    lines JSONB NOT NULL,
    report JSONB NOT NULL,
    run_count INTEGER NOT NULL DEFAULT 1,
    first_run_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    last_run_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    notified_admins_at TIMESTAMPTZ
);

ALTER TABLE public.daily_money_reconciliations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can view daily money reconciliations" ON public.daily_money_reconciliations;
CREATE POLICY "Admins can view daily money reconciliations"
    ON public.daily_money_reconciliations
    FOR SELECT
    TO authenticated
    USING (public.is_admin(auth.uid()));

-- Internal computation helper (integer TZS only, Dar es Salaam day [v_from, v_to))
CREATE OR REPLACE FUNCTION public._compute_daily_money_reconciliation(p_date DATE)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_day_start TIMESTAMPTZ := (p_date::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_day_end TIMESTAMPTZ := ((p_date + 1)::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');

    -- Line 1: Captured payments vs PROVIDER_RECEIVABLE DEBIT ledger postings
    v_captured_payments_tzs BIGINT := 0;
    v_ledger_prov_debit_tzs BIGINT := 0;
    v_capture_diff_tzs BIGINT := 0;
    v_capture_orders JSONB := '[]'::jsonb;

    -- Line 2: Ledger Debits vs Credits for the day
    v_ledger_debits_tzs BIGINT := 0;
    v_ledger_credits_tzs BIGINT := 0;
    v_ledger_diff_tzs BIGINT := 0;
    v_ledger_orders JSONB := '[]'::jsonb;

    -- Line 3: Refunds confirmed vs REFUND_REVERSAL PROVIDER_RECEIVABLE CREDIT rows
    v_refunds_confirmed_tzs BIGINT := 0;
    v_refund_ledger_tzs BIGINT := 0;
    v_refund_diff_tzs BIGINT := 0;
    v_refund_orders JSONB := '[]'::jsonb;

    -- Line 4: Restaurant payable created vs paid out (and snapshot/payout ledger integrity)
    v_payable_created_ledger_tzs BIGINT := 0;
    v_payable_created_snapshots_tzs BIGINT := 0;
    v_payouts_table_tzs BIGINT := 0;
    v_payouts_ledger_tzs BIGINT := 0;
    v_payable_diff_tzs BIGINT := 0;
    v_payable_orders JSONB := '[]'::jsonb;

    v_lines JSONB;
    v_all_balanced BOOLEAN := TRUE;
    v_total_abs_diff BIGINT := 0;
BEGIN
    -- 1. CAPTURED PAYMENTS VS PROVIDER_RECEIVABLE DEBIT
    SELECT COALESCE(SUM(p.amount_tzs), 0)::BIGINT
    INTO v_captured_payments_tzs
    FROM public.payments p
    WHERE p.status IN ('SUCCESS'::public.payment_status_enum, 'REFUNDED'::public.payment_status_enum)
      AND p.duplicate_of_payment_id IS NULL
      AND COALESCE(p.paid_at, p.confirmed_at, p.created_at) >= v_day_start
      AND COALESCE(p.paid_at, p.confirmed_at, p.created_at) < v_day_end;

    SELECT COALESCE(SUM(fle.amount_tzs), 0)::BIGINT
    INTO v_ledger_prov_debit_tzs
    FROM public.financial_ledger_entries fle
    WHERE fle.account_type = 'PROVIDER_RECEIVABLE'::public.financial_account_type_enum
      AND fle.direction = 'DEBIT'::public.financial_direction_enum
      AND fle.entry_type IN ('PAYMENT_COLLECTION'::public.financial_entry_type_enum, 'RESERVATION_DEPOSIT_HELD'::public.financial_entry_type_enum)
      AND fle.occurred_at >= v_day_start
      AND fle.occurred_at < v_day_end;

    v_capture_diff_tzs := v_captured_payments_tzs - v_ledger_prov_debit_tzs;

    WITH day_payments AS (
        SELECT p.id AS payment_id, p.order_id, p.amount_tzs::BIGINT AS pay_tzs
        FROM public.payments p
        WHERE p.status IN ('SUCCESS'::public.payment_status_enum, 'REFUNDED'::public.payment_status_enum)
          AND p.duplicate_of_payment_id IS NULL
          AND COALESCE(p.paid_at, p.confirmed_at, p.created_at) >= v_day_start
          AND COALESCE(p.paid_at, p.confirmed_at, p.created_at) < v_day_end
    ),
    day_ledger AS (
        SELECT fle.payment_id, MAX(CASE WHEN fle.entity_type = 'ORDER' THEN fle.entity_id ELSE NULL END) AS entity_order_id,
               SUM(fle.amount_tzs)::BIGINT AS led_tzs
        FROM public.financial_ledger_entries fle
        WHERE fle.account_type = 'PROVIDER_RECEIVABLE'::public.financial_account_type_enum
          AND fle.direction = 'DEBIT'::public.financial_direction_enum
          AND fle.entry_type IN ('PAYMENT_COLLECTION'::public.financial_entry_type_enum, 'RESERVATION_DEPOSIT_HELD'::public.financial_entry_type_enum)
          AND fle.occurred_at >= v_day_start
          AND fle.occurred_at < v_day_end
        GROUP BY fle.payment_id
    ),
    mismatched AS (
        SELECT
            COALESCE(dp.payment_id, dl.payment_id) AS payment_id,
            COALESCE(dp.order_id, dl.entity_order_id) AS order_id,
            COALESCE(dp.pay_tzs, 0) AS expected_tzs,
            COALESCE(dl.led_tzs, 0) AS actual_tzs,
            COALESCE(dp.pay_tzs, 0) - COALESCE(dl.led_tzs, 0) AS diff_tzs
        FROM day_payments dp
        FULL OUTER JOIN day_ledger dl ON dl.payment_id = dp.payment_id
        WHERE COALESCE(dp.pay_tzs, 0) <> COALESCE(dl.led_tzs, 0)
    )
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'order_id', m.order_id,
            'order_number', o.order_number,
            'payment_id', m.payment_id,
            'expected_tzs', m.expected_tzs,
            'actual_tzs', m.actual_tzs,
            'difference_tzs', m.diff_tzs
        ) ORDER BY ABS(m.diff_tzs) DESC
    ), '[]'::jsonb)
    INTO v_capture_orders
    FROM mismatched m
    LEFT JOIN public.orders o ON o.id = m.order_id;

    -- 2. LEDGER BALANCE: DEBITS = CREDITS FOR THE DAY
    SELECT
        COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.direction = 'DEBIT'::public.financial_direction_enum), 0)::BIGINT,
        COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.direction = 'CREDIT'::public.financial_direction_enum), 0)::BIGINT
    INTO v_ledger_debits_tzs, v_ledger_credits_tzs
    FROM public.financial_ledger_entries fle
    WHERE fle.occurred_at >= v_day_start
      AND fle.occurred_at < v_day_end;

    v_ledger_diff_tzs := v_ledger_debits_tzs - v_ledger_credits_tzs;

    WITH batch_balance AS (
        SELECT
            fle.batch_id,
            MAX(CASE WHEN fle.entity_type = 'ORDER' THEN fle.entity_id ELSE p.order_id END) AS order_id,
            MAX(fle.payment_id) AS payment_id,
            COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.direction = 'DEBIT'::public.financial_direction_enum), 0)::BIGINT AS debits_tzs,
            COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.direction = 'CREDIT'::public.financial_direction_enum), 0)::BIGINT AS credits_tzs
        FROM public.financial_ledger_entries fle
        LEFT JOIN public.payments p ON p.id = fle.payment_id
        WHERE fle.occurred_at >= v_day_start
          AND fle.occurred_at < v_day_end
        GROUP BY fle.batch_id
        HAVING COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.direction = 'DEBIT'::public.financial_direction_enum), 0)
            <> COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.direction = 'CREDIT'::public.financial_direction_enum), 0)
    )
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'batch_id', bb.batch_id,
            'order_id', bb.order_id,
            'order_number', o.order_number,
            'payment_id', bb.payment_id,
            'expected_tzs', bb.debits_tzs,
            'actual_tzs', bb.credits_tzs,
            'difference_tzs', bb.debits_tzs - bb.credits_tzs
        ) ORDER BY ABS(bb.debits_tzs - bb.credits_tzs) DESC
    ), '[]'::jsonb)
    INTO v_ledger_orders
    FROM batch_balance bb
    LEFT JOIN public.orders o ON o.id = bb.order_id;

    -- 3. REFUNDS CONFIRMED VS REFUND LEDGER ROWS
    SELECT COALESCE(SUM(COALESCE(rr.approved_amount_tzs, rr.requested_amount_tzs)), 0)::BIGINT
    INTO v_refunds_confirmed_tzs
    FROM public.refund_requests rr
    WHERE rr.status IN ('REFUNDED'::public.refund_status_enum, 'PARTIALLY_REFUNDED'::public.refund_status_enum)
      AND COALESCE(rr.confirmed_by_provider_at, rr.completed_at) >= v_day_start
      AND COALESCE(rr.confirmed_by_provider_at, rr.completed_at) < v_day_end;

    SELECT COALESCE(SUM(fle.amount_tzs), 0)::BIGINT
    INTO v_refund_ledger_tzs
    FROM public.financial_ledger_entries fle
    WHERE fle.entry_type = 'REFUND_REVERSAL'::public.financial_entry_type_enum
      AND fle.account_type = 'PROVIDER_RECEIVABLE'::public.financial_account_type_enum
      AND fle.direction = 'CREDIT'::public.financial_direction_enum
      AND fle.occurred_at >= v_day_start
      AND fle.occurred_at < v_day_end;

    v_refund_diff_tzs := v_refunds_confirmed_tzs - v_refund_ledger_tzs;

    WITH day_refunds AS (
        SELECT rr.id AS refund_id, rr.order_id, rr.payment_id,
               COALESCE(rr.approved_amount_tzs, rr.requested_amount_tzs)::BIGINT AS ref_tzs
        FROM public.refund_requests rr
        WHERE rr.status IN ('REFUNDED'::public.refund_status_enum, 'PARTIALLY_REFUNDED'::public.refund_status_enum)
          AND COALESCE(rr.confirmed_by_provider_at, rr.completed_at) >= v_day_start
          AND COALESCE(rr.confirmed_by_provider_at, rr.completed_at) < v_day_end
    ),
    day_ref_ledger AS (
        SELECT fle.refund_id, MAX(fle.payment_id) AS payment_id,
               SUM(fle.amount_tzs)::BIGINT AS led_tzs
        FROM public.financial_ledger_entries fle
        WHERE fle.entry_type = 'REFUND_REVERSAL'::public.financial_entry_type_enum
          AND fle.account_type = 'PROVIDER_RECEIVABLE'::public.financial_account_type_enum
          AND fle.direction = 'CREDIT'::public.financial_direction_enum
          AND fle.occurred_at >= v_day_start
          AND fle.occurred_at < v_day_end
        GROUP BY fle.refund_id
    ),
    ref_mismatch AS (
        SELECT
            COALESCE(dr.refund_id, dl.refund_id) AS refund_id,
            dr.order_id,
            COALESCE(dr.payment_id, dl.payment_id) AS payment_id,
            COALESCE(dr.ref_tzs, 0) AS expected_tzs,
            COALESCE(dl.led_tzs, 0) AS actual_tzs,
            COALESCE(dr.ref_tzs, 0) - COALESCE(dl.led_tzs, 0) AS diff_tzs
        FROM day_refunds dr
        FULL OUTER JOIN day_ref_ledger dl ON dl.refund_id = dr.refund_id
        WHERE COALESCE(dr.ref_tzs, 0) <> COALESCE(dl.led_tzs, 0)
    )
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'refund_id', rm.refund_id,
            'order_id', rm.order_id,
            'order_number', o.order_number,
            'payment_id', rm.payment_id,
            'expected_tzs', rm.expected_tzs,
            'actual_tzs', rm.actual_tzs,
            'difference_tzs', rm.diff_tzs
        ) ORDER BY ABS(rm.diff_tzs) DESC
    ), '[]'::jsonb)
    INTO v_refund_orders
    FROM ref_mismatch rm
    LEFT JOIN public.orders o ON o.id = rm.order_id;

    -- 4. RESTAURANT PAYABLE CREATED VS PAID OUT (PLUS SNAPSHOT/PAYOUT LEDGER INTEGRITY)
    SELECT COALESCE(SUM(fle.amount_tzs), 0)::BIGINT
    INTO v_payable_created_ledger_tzs
    FROM public.financial_ledger_entries fle
    WHERE fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
      AND fle.direction = 'CREDIT'::public.financial_direction_enum
      AND fle.entry_type = 'RESTAURANT_PAYABLE_CREDIT'::public.financial_entry_type_enum
      AND fle.occurred_at >= v_day_start
      AND fle.occurred_at < v_day_end;

    SELECT COALESCE(SUM(ofs.restaurant_net_payable_tzs), 0)::BIGINT
    INTO v_payable_created_snapshots_tzs
    FROM public.order_financial_snapshots ofs
    WHERE ofs.created_at >= v_day_start
      AND ofs.created_at < v_day_end;

    SELECT COALESCE(SUM(mp.amount_tzs), 0)::BIGINT
    INTO v_payouts_table_tzs
    FROM public.merchant_payouts mp
    WHERE mp.status = 'SUCCESS'::public.merchant_payout_status_enum
      AND COALESCE(mp.completed_at, mp.requested_at) >= v_day_start
      AND COALESCE(mp.completed_at, mp.requested_at) < v_day_end;

    SELECT COALESCE(SUM(fle.amount_tzs), 0)::BIGINT
    INTO v_payouts_ledger_tzs
    FROM public.financial_ledger_entries fle
    WHERE fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
      AND fle.direction = 'DEBIT'::public.financial_direction_enum
      AND fle.entry_type = 'SETTLEMENT_PAYOUT'::public.financial_entry_type_enum
      AND fle.occurred_at >= v_day_start
      AND fle.occurred_at < v_day_end;

    v_payable_diff_tzs := (v_payable_created_snapshots_tzs - v_payable_created_ledger_tzs)
                        + (v_payouts_table_tzs - v_payouts_ledger_tzs);

    WITH snap_rows AS (
        SELECT ofs.order_id, ofs.restaurant_net_payable_tzs::BIGINT AS snap_tzs
        FROM public.order_financial_snapshots ofs
        WHERE ofs.created_at >= v_day_start AND ofs.created_at < v_day_end
    ),
    pay_led_rows AS (
        SELECT fle.entity_id AS order_id, SUM(fle.amount_tzs)::BIGINT AS led_tzs
        FROM public.financial_ledger_entries fle
        WHERE fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
          AND fle.direction = 'CREDIT'::public.financial_direction_enum
          AND fle.entry_type = 'RESTAURANT_PAYABLE_CREDIT'::public.financial_entry_type_enum
          AND fle.occurred_at >= v_day_start AND fle.occurred_at < v_day_end
        GROUP BY fle.entity_id
    ),
    snap_mismatches AS (
        SELECT
            COALESCE(sr.order_id, pl.order_id) AS order_id,
            COALESCE(sr.snap_tzs, 0) AS expected_tzs,
            COALESCE(pl.led_tzs, 0) AS actual_tzs,
            COALESCE(sr.snap_tzs, 0) - COALESCE(pl.led_tzs, 0) AS diff_tzs
        FROM snap_rows sr
        FULL OUTER JOIN pay_led_rows pl ON pl.order_id = sr.order_id
        WHERE COALESCE(sr.snap_tzs, 0) <> COALESCE(pl.led_tzs, 0)
    ),
    payout_rows AS (
        SELECT mp.id AS payout_id, mp.amount_tzs::BIGINT AS pay_tzs
        FROM public.merchant_payouts mp
        WHERE mp.status = 'SUCCESS'::public.merchant_payout_status_enum
          AND COALESCE(mp.completed_at, mp.requested_at) >= v_day_start
          AND COALESCE(mp.completed_at, mp.requested_at) < v_day_end
    ),
    payout_led_rows AS (
        SELECT fle.payout_id, SUM(fle.amount_tzs)::BIGINT AS led_tzs
        FROM public.financial_ledger_entries fle
        WHERE fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
          AND fle.direction = 'DEBIT'::public.financial_direction_enum
          AND fle.entry_type = 'SETTLEMENT_PAYOUT'::public.financial_entry_type_enum
          AND fle.occurred_at >= v_day_start AND fle.occurred_at < v_day_end
        GROUP BY fle.payout_id
    ),
    payout_mismatches AS (
        SELECT
            COALESCE(pr.payout_id, pl.payout_id)::TEXT AS payout_id,
            COALESCE(pr.pay_tzs, 0) AS expected_tzs,
            COALESCE(pl.led_tzs, 0) AS actual_tzs,
            COALESCE(pr.pay_tzs, 0) - COALESCE(pl.led_tzs, 0) AS diff_tzs
        FROM payout_rows pr
        FULL OUTER JOIN payout_led_rows pl ON pl.payout_id = pr.payout_id
        WHERE COALESCE(pr.pay_tzs, 0) <> COALESCE(pl.led_tzs, 0)
    ),
    all_pay_mismatches AS (
        SELECT sm.order_id, o.order_number, NULL::TEXT AS payout_id, sm.expected_tzs, sm.actual_tzs, sm.diff_tzs
        FROM snap_mismatches sm
        LEFT JOIN public.orders o ON o.id = sm.order_id
        UNION ALL
        SELECT NULL::VARCHAR(80) AS order_id, NULL::VARCHAR(40) AS order_number, pm.payout_id, pm.expected_tzs, pm.actual_tzs, pm.diff_tzs
        FROM payout_mismatches pm
    )
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'order_id', apm.order_id,
            'order_number', apm.order_number,
            'payout_id', apm.payout_id,
            'expected_tzs', apm.expected_tzs,
            'actual_tzs', apm.actual_tzs,
            'difference_tzs', apm.diff_tzs
        ) ORDER BY ABS(apm.diff_tzs) DESC
    ), '[]'::jsonb)
    INTO v_payable_orders
    FROM all_pay_mismatches apm;

    v_all_balanced := (v_capture_diff_tzs = 0 AND jsonb_array_length(v_capture_orders) = 0)
                  AND (v_ledger_diff_tzs = 0 AND jsonb_array_length(v_ledger_orders) = 0)
                  AND (v_refund_diff_tzs = 0 AND jsonb_array_length(v_refund_orders) = 0)
                  AND (v_payable_diff_tzs = 0 AND jsonb_array_length(v_payable_orders) = 0);

    v_total_abs_diff := ABS(v_capture_diff_tzs) + ABS(v_ledger_diff_tzs) + ABS(v_refund_diff_tzs) + ABS(v_payable_diff_tzs);

    v_lines := jsonb_build_array(
        jsonb_build_object(
            'key', 'CAPTURE_VS_PROVIDER_RECEIVABLE',
            'label_en', 'Captured payments vs ledger PROVIDER_RECEIVABLE',
            'label_sw', 'Malipo yaliyopokelewa dhidi ya leja ya PROVIDER_RECEIVABLE',
            'expected_tzs', v_captured_payments_tzs,
            'actual_tzs', v_ledger_prov_debit_tzs,
            'difference_tzs', v_capture_diff_tzs,
            'status', CASE WHEN v_capture_diff_tzs = 0 AND jsonb_array_length(v_capture_orders) = 0 THEN 'OK' ELSE 'MISMATCH' END,
            'affected_orders', v_capture_orders
        ),
        jsonb_build_object(
            'key', 'LEDGER_DEBITS_VS_CREDITS',
            'label_en', 'Ledger balance (Debits = Credits)',
            'label_sw', 'Mizania ya leja (Debits = Credits)',
            'expected_tzs', v_ledger_debits_tzs,
            'actual_tzs', v_ledger_credits_tzs,
            'difference_tzs', v_ledger_diff_tzs,
            'status', CASE WHEN v_ledger_diff_tzs = 0 AND jsonb_array_length(v_ledger_orders) = 0 THEN 'OK' ELSE 'MISMATCH' END,
            'affected_orders', v_ledger_orders
        ),
        jsonb_build_object(
            'key', 'REFUNDS_CONFIRMED_VS_LEDGER',
            'label_en', 'Refunds confirmed vs refund ledger rows',
            'label_sw', 'Marejesho yaliyothibitishwa dhidi ya leja ya marejesho',
            'expected_tzs', v_refunds_confirmed_tzs,
            'actual_tzs', v_refund_ledger_tzs,
            'difference_tzs', v_refund_diff_tzs,
            'status', CASE WHEN v_refund_diff_tzs = 0 AND jsonb_array_length(v_refund_orders) = 0 THEN 'OK' ELSE 'MISMATCH' END,
            'affected_orders', v_refund_orders
        ),
        jsonb_build_object(
            'key', 'RESTAURANT_PAYABLE_CREATED_VS_PAID_OUT',
            'label_en', 'Restaurant payable created vs paid out',
            'label_sw', 'Mapato ya migahawa yaliyoundwa dhidi ya yaliyolipwa',
            'expected_tzs', v_payable_created_ledger_tzs,
            'actual_tzs', v_payouts_ledger_tzs,
            'payable_created_tzs', v_payable_created_ledger_tzs,
            'payable_snapshots_tzs', v_payable_created_snapshots_tzs,
            'paid_out_tzs', v_payouts_ledger_tzs,
            'payouts_table_tzs', v_payouts_table_tzs,
            'net_unpaid_delta_tzs', v_payable_created_ledger_tzs - v_payouts_ledger_tzs,
            'difference_tzs', v_payable_diff_tzs,
            'status', CASE WHEN v_payable_diff_tzs = 0 AND jsonb_array_length(v_payable_orders) = 0 THEN 'OK' ELSE 'MISMATCH' END,
            'affected_orders', v_payable_orders
        )
    );

    RETURN jsonb_build_object(
        'reconciliation_date', p_date,
        'timezone', 'Africa/Dar_es_Salaam',
        'window_start', v_day_start,
        'window_end', v_day_end,
        'status', CASE WHEN v_all_balanced THEN 'OK' ELSE 'MISMATCH' END,
        'all_balanced', v_all_balanced,
        'total_discrepancy_tzs', v_total_abs_diff,
        'lines', v_lines
    );
END;
$$;

REVOKE ALL ON FUNCTION public._compute_daily_money_reconciliation(DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._compute_daily_money_reconciliation(DATE) TO service_role;

-- Admin RPC: public.get_admin_daily_reconciliation(p_date)
CREATE OR REPLACE FUNCTION public.get_admin_daily_reconciliation(
    p_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_date DATE := COALESCE(p_date, (clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE);
    v_report JSONB;
    v_stored RECORD;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.is_admin(auth.uid()) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    v_report := public._compute_daily_money_reconciliation(v_date);

    SELECT status, run_count, first_run_at, last_run_at, notified_admins_at
    INTO v_stored
    FROM public.daily_money_reconciliations
    WHERE reconciliation_date = v_date;

    RETURN v_report || jsonb_build_object(
        'stored_run', CASE
            WHEN FOUND THEN jsonb_build_object(
                'status', v_stored.status,
                'run_count', v_stored.run_count,
                'first_run_at', v_stored.first_run_at,
                'last_run_at', v_stored.last_run_at,
                'notified_admins_at', v_stored.notified_admins_at
            )
            ELSE NULL
        END
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_daily_reconciliation(DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_daily_reconciliation(DATE) TO authenticated, service_role;

-- 06:00 EAT Cron Job: stores daily result idempotently and pushes admins if any line != 0
CREATE OR REPLACE FUNCTION public.run_daily_money_reconciliation_job(
    p_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_date DATE := COALESCE(p_date, ((clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE - 1));
    v_existing RECORD;
    v_report JSONB;
    v_status TEXT;
    v_all_balanced BOOLEAN;
    v_total_diff BIGINT;
    v_admin RECORD;
    v_dedupe TEXT;
    v_notif_id VARCHAR(80);
    v_token RECORD;
    v_notified_count INTEGER := 0;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_title_en TEXT;
    v_title_sw TEXT;
    v_body_en TEXT;
    v_body_sw TEXT;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
        RAISE EXCEPTION '403 Forbidden: Service role required for reconciliation cron.';
    END IF;

    -- Idempotency check: if already stored for this Dar es Salaam day, return stored record without re-notifying
    SELECT * INTO v_existing
    FROM public.daily_money_reconciliations
    WHERE reconciliation_date = v_date
    FOR UPDATE;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'success', TRUE,
            'idempotent', TRUE,
            'reconciliation_date', v_date,
            'status', v_existing.status,
            'all_balanced', v_existing.all_balanced,
            'total_discrepancy_tzs', v_existing.total_discrepancy_tzs,
            'notified_admins', 0
        );
    END IF;

    v_report := public._compute_daily_money_reconciliation(v_date);
    v_status := v_report->>'status';
    v_all_balanced := COALESCE((v_report->>'all_balanced')::BOOLEAN, FALSE);
    v_total_diff := COALESCE((v_report->>'total_discrepancy_tzs')::BIGINT, 0);

    INSERT INTO public.daily_money_reconciliations (
        reconciliation_date, status, all_balanced, total_discrepancy_tzs,
        lines, report, run_count, first_run_at, last_run_at
    ) VALUES (
        v_date, v_status, v_all_balanced, v_total_diff,
        v_report->'lines', v_report, 1, v_now, v_now
    )
    ON CONFLICT (reconciliation_date) DO NOTHING;

    IF NOT v_all_balanced THEN
        v_dedupe := 'daily_money_check:' || v_date::TEXT;
        v_title_en := 'Money check mismatch (' || v_date::TEXT || ')';
        v_title_sw := 'Tofauti ya hesabu za pesa (' || v_date::TEXT || ')';
        v_body_en := 'Daily money reconciliation for ' || v_date::TEXT || ' found TZS ' || v_total_diff::TEXT || ' discrepancy. Open MloHub Admin to review.';
        v_body_sw := 'Uhakiki wa pesa wa ' || v_date::TEXT || ' umegundua tofauti ya TZS ' || v_total_diff::TEXT || '. Fungua MloHub Admin kukagua.';

        PERFORM public.emit_notification_event(
            p_event_type := 'SYSTEM_ANNOUNCEMENT'::public.notification_event_type_enum,
            p_aggregate_type := 'DAILY_RECONCILIATION',
            p_aggregate_id := v_date::TEXT,
            p_payload := jsonb_build_object(
                'reconciliation_date', v_date,
                'total_discrepancy_tzs', v_total_diff,
                'dedupe_key', v_dedupe
            ),
            p_idempotency_key := v_dedupe,
            p_priority := 'HIGH'::public.notification_priority_enum,
            p_communication_class := 'TRANSACTIONAL'::public.communication_class_enum
        );

        FOR v_admin IN
            SELECT p.id, CASE WHEN lower(COALESCE(p.language, 'en')) = 'sw' THEN 'sw' ELSE 'en' END AS lang
            FROM public.profiles p
            WHERE (p.role IN ('ADMIN'::public.user_role_enum, 'SUPER_ADMIN'::public.user_role_enum)
                   OR p.roles && ARRAY['ADMIN'::public.user_role_enum, 'SUPER_ADMIN'::public.user_role_enum])
              AND COALESCE(p.status::TEXT, 'ACTIVE') <> 'SUSPENDED'
        LOOP
            INSERT INTO public.notifications (
                user_id, type, category, title_en, title_sw, message_en, message_sw,
                action_type, data, communication_class, priority, locale, dedupe_key
            ) VALUES (
                v_admin.id, 'SYSTEM_ANNOUNCEMENT', 'SYSTEM'::public.notification_category_enum,
                v_title_en, v_title_sw, v_body_en, v_body_sw,
                'OPEN_ADMIN_PAYMENTS', jsonb_build_object('reconciliation_date', v_date, 'total_discrepancy_tzs', v_total_diff),
                'TRANSACTIONAL'::public.communication_class_enum, 'HIGH'::public.notification_priority_enum,
                v_admin.lang, v_dedupe
            )
            ON CONFLICT (user_id, dedupe_key) DO NOTHING
            RETURNING id INTO v_notif_id;

            IF v_notif_id IS NOT NULL THEN
                v_notified_count := v_notified_count + 1;
                FOR v_token IN
                    SELECT id, expo_token FROM public.push_tokens
                    WHERE user_id = v_admin.id AND revoked_at IS NULL AND expo_token IS NOT NULL AND trim(expo_token) <> ''
                LOOP
                    INSERT INTO public.notification_deliveries (
                        notification_id, user_id, channel, recipient_address, provider, status,
                        idempotency_key, locale, rendered_title, rendered_body
                    ) VALUES (
                        v_notif_id, v_admin.id, 'PUSH'::public.notification_channel_enum,
                        v_token.expo_token, 'EXPO_PUSH', 'PENDING'::public.notification_delivery_status_enum,
                        v_dedupe || ':push:' || v_token.id, v_admin.lang,
                        CASE WHEN v_admin.lang = 'sw' THEN v_title_sw ELSE v_title_en END,
                        CASE WHEN v_admin.lang = 'sw' THEN v_body_sw ELSE v_body_en END
                    )
                    ON CONFLICT (idempotency_key) DO NOTHING;
                END LOOP;
            END IF;
        END LOOP;

        UPDATE public.daily_money_reconciliations
        SET notified_admins_at = v_now
        WHERE reconciliation_date = v_date AND notified_admins_at IS NULL;
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'idempotent', FALSE,
        'reconciliation_date', v_date,
        'status', v_status,
        'all_balanced', v_all_balanced,
        'total_discrepancy_tzs', v_total_diff,
        'notified_admins', v_notified_count
    );
END;
$$;

REVOKE ALL ON FUNCTION public.run_daily_money_reconciliation_job(DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_daily_money_reconciliation_job(DATE) TO service_role;

-- Schedule at 06:00 EAT ('0 3 * * *' UTC) safely (unschedule first, no-op if pg_cron unavailable)
DO $$
DECLARE
    v_job_id BIGINT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        SELECT jobid INTO v_job_id FROM cron.job WHERE jobname = 'mlohub_daily_money_reconciliation_0600_eat';
        IF v_job_id IS NOT NULL THEN
            PERFORM cron.unschedule(v_job_id);
        END IF;
        PERFORM cron.schedule(
            'mlohub_daily_money_reconciliation_0600_eat',
            '0 3 * * *',
            $cron$SELECT public.run_daily_money_reconciliation_job();$cron$
        );
    END IF;
END;
$$;

COMMIT;
