-- ============================================================================
-- P5-2 Fixes:
--   1. request_refund_admin_secure: valid payment_status_enum ('SUCCESS','REFUNDED')
--   2. data_reports: add resolution_notes column used by resolve_data_report_secure
--   3. Restaurant case access: requester_type='RESTAURANT' OR source IN (...)
--      OR at least one RESTAURANT-audience message; stable 403 CASE_ACCESS_DENIED
--   4. submit_support_case_csat_secure: stable 403 NOT_CASE_REQUESTER
-- ============================================================================

-- 1. Recreate request_refund_admin_secure from 20261216000003 with valid payment_status_enum literals
CREATE OR REPLACE FUNCTION public.request_refund_admin_secure(
    p_payment_id           VARCHAR(80),
    p_requested_amount_tzs BIGINT,
    p_reason_code          VARCHAR(50),
    p_reason_detail        TEXT,
    p_idempotency_key      TEXT,
    p_admin_user_id        UUID,
    p_affected_items       JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_payment RECORD;
    v_existing_refund RECORD;
    v_already_refunded BIGINT := 0;
    v_refund_id UUID := gen_random_uuid();
BEGIN
    PERFORM public.require_admin_permission_aal2('support.refund_request');

    IF p_admin_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Admin user ID required.';
    END IF;

    SELECT id, status INTO v_existing_refund
    FROM public.refund_requests
    WHERE idempotency_key = p_idempotency_key
    LIMIT 1;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'success',           true,
            'refund_request_id', v_existing_refund.id,
            'status',            v_existing_refund.status,
            'idempotent',        true
        );
    END IF;

    SELECT * INTO v_payment
    FROM public.payments
    WHERE id = p_payment_id
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Payment % does not exist.', p_payment_id;
    END IF;

    IF v_payment.status NOT IN ('SUCCESS','REFUNDED') THEN
        RAISE EXCEPTION '400 Bad Request: Cannot refund payment in status %.', v_payment.status;
    END IF;

    SELECT COALESCE(SUM(requested_amount_tzs), 0) INTO v_already_refunded
    FROM public.refund_requests
    WHERE payment_id = p_payment_id
      AND status IN ('APPROVED','PROVIDER_PROCESSING','REFUNDED','PARTIALLY_REFUNDED','REQUESTED');

    IF (v_already_refunded + p_requested_amount_tzs) > v_payment.amount_tzs THEN
        RAISE EXCEPTION '400 Bad Request: Requested refund (%) would exceed payment amount (%). Already requested/refunded: %.',
            p_requested_amount_tzs, v_payment.amount_tzs, v_already_refunded;
    END IF;

    IF p_requested_amount_tzs <= 0 THEN
        RAISE EXCEPTION '400 Bad Request: Refund amount must be positive.';
    END IF;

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
        p_payment_id,
        v_payment.order_id,
        v_payment.user_id,
        v_payment.restaurant_id,
        p_requested_amount_tzs,
        p_reason_code,
        p_reason_detail,
        'REQUESTED',
        p_admin_user_id,
        p_idempotency_key,
        p_affected_items
    )
    RETURNING id INTO v_refund_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        p_admin_user_id, 'ADMIN_REFUND_REQUEST', 'PAYMENT', p_payment_id,
        jsonb_build_object(
            'refund_request_id',    v_refund_id,
            'requested_amount_tzs', p_requested_amount_tzs,
            'reason_code',          p_reason_code,
            'idempotency_key',      p_idempotency_key
        )
    );

    RETURN jsonb_build_object(
        'success',           true,
        'refund_request_id', v_refund_id,
        'status',            'REQUESTED',
        'requested_amount_tzs', p_requested_amount_tzs
    );
END;
$$;

-- 2. Add missing resolution_notes column on data_reports
ALTER TABLE public.data_reports
    ADD COLUMN IF NOT EXISTS resolution_notes TEXT;

-- 3. Recreate list_my_support_cases, get_my_support_case_detail, post_support_case_reply_secure
--    with restaurant access when a RESTAURANT-audience message exists + stable 403 CASE_ACCESS_DENIED
CREATE OR REPLACE FUNCTION public.list_my_support_cases(
    p_restaurant_id VARCHAR(80) DEFAULT NULL,
    p_limit         INTEGER DEFAULT 30
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_rows JSONB := '[]'::jsonb;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION '401 AUTH_REQUIRED: Authentication required.'; END IF;

    IF p_restaurant_id IS NOT NULL THEN
        IF NOT public.is_restaurant_member(p_restaurant_id) THEN
            RAISE EXCEPTION '403 CASE_ACCESS_DENIED: Restaurant membership required.';
        END IF;
        SELECT COALESCE(jsonb_agg(to_jsonb(sc) ORDER BY sc.updated_at DESC), '[]'::jsonb)
        INTO v_rows
        FROM (
            SELECT c.id, c.case_number, c.source, c.category, c.subject, c.priority, c.status,
                   c.order_id, c.restaurant_id, c.csat_rating, c.resolved_at, c.created_at, c.updated_at
            FROM public.support_cases c
            WHERE c.restaurant_id = p_restaurant_id
              AND (
                  c.requester_type = 'RESTAURANT'
                  OR c.source IN ('ORDER_ISSUE', 'CASH_INCIDENT', 'DISPUTE')
                  OR EXISTS (
                      SELECT 1 FROM public.support_case_messages m
                      WHERE m.case_id = c.id AND m.audience = 'RESTAURANT'
                  )
              )
            ORDER BY c.updated_at DESC
            LIMIT LEAST(GREATEST(COALESCE(p_limit, 30), 1), 100)
        ) sc;
    ELSE
        SELECT COALESCE(jsonb_agg(to_jsonb(sc) ORDER BY sc.updated_at DESC), '[]'::jsonb)
        INTO v_rows
        FROM (
            SELECT c.id, c.case_number, c.source, c.category, c.subject, c.priority, c.status,
                   c.order_id, c.restaurant_id, c.csat_rating, c.resolved_at, c.created_at, c.updated_at
            FROM public.support_cases c
            WHERE c.requester_type = 'CUSTOMER' AND c.requester_user_id = v_uid
            ORDER BY c.updated_at DESC
            LIMIT LEAST(GREATEST(COALESCE(p_limit, 30), 1), 100)
        ) sc;
    END IF;

    RETURN jsonb_build_object('cases', v_rows);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_support_case_detail(p_case_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_sc RECORD;
    v_is_customer BOOLEAN := FALSE;
    v_is_restaurant BOOLEAN := FALSE;
    v_audience TEXT;
    v_messages JSONB := '[]'::jsonb;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION '401 AUTH_REQUIRED: Authentication required.'; END IF;

    SELECT * INTO v_sc FROM public.support_cases WHERE id = p_case_id;
    IF NOT FOUND THEN RAISE EXCEPTION '404 CASE_NOT_FOUND: Support case % not found.', p_case_id; END IF;

    v_is_customer := (v_sc.requester_type = 'CUSTOMER' AND v_sc.requester_user_id = v_uid);
    v_is_restaurant := (
        v_sc.restaurant_id IS NOT NULL
        AND public.is_restaurant_member(v_sc.restaurant_id)
        AND (
            v_sc.requester_type = 'RESTAURANT'
            OR v_sc.source IN ('ORDER_ISSUE', 'CASH_INCIDENT', 'DISPUTE')
            OR EXISTS (
                SELECT 1 FROM public.support_case_messages m
                WHERE m.case_id = p_case_id AND m.audience = 'RESTAURANT'
            )
        )
    );

    IF NOT v_is_customer AND NOT v_is_restaurant THEN
        RAISE EXCEPTION '403 CASE_ACCESS_DENIED: Access denied to support case.';
    END IF;

    v_audience := CASE WHEN v_is_customer THEN 'CUSTOMER' ELSE 'RESTAURANT' END;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', m.id, 'author_type', m.author_type, 'audience', m.audience,
            'body', m.body, 'attachment_paths', m.attachment_paths, 'created_at', m.created_at
        ) ORDER BY m.created_at ASC
    ), '[]'::jsonb)
    INTO v_messages
    FROM public.support_case_messages m
    WHERE m.case_id = p_case_id AND m.audience = v_audience;

    RETURN jsonb_build_object('case', to_jsonb(v_sc), 'messages', v_messages);
END;
$$;

CREATE OR REPLACE FUNCTION public.post_support_case_reply_secure(
    p_case_id          UUID,
    p_body             TEXT,
    p_attachment_paths TEXT[] DEFAULT '{}'::TEXT[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_sc RECORD;
    v_is_customer BOOLEAN := FALSE;
    v_is_restaurant BOOLEAN := FALSE;
    v_recent_cnt INTEGER := 0;
    v_msg_id UUID;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION '401 AUTH_REQUIRED: Authentication required.'; END IF;
    IF p_body IS NULL OR length(trim(p_body)) < 1 THEN
        RAISE EXCEPTION '400 BODY_REQUIRED: Message body is required.';
    END IF;
    IF COALESCE(array_length(p_attachment_paths, 1), 0) > 3 THEN
        RAISE EXCEPTION '400 MAX_ATTACHMENTS_EXCEEDED: Maximum 3 attachments per message.';
    END IF;

    SELECT * INTO v_sc FROM public.support_cases WHERE id = p_case_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '404 CASE_NOT_FOUND: Support case % not found.', p_case_id; END IF;
    IF v_sc.status = 'CLOSED' THEN
        RAISE EXCEPTION '409 CASE_CLOSED: Closed cases cannot receive new replies.';
    END IF;

    v_is_customer := (v_sc.requester_type = 'CUSTOMER' AND v_sc.requester_user_id = v_uid);
    v_is_restaurant := (
        v_sc.restaurant_id IS NOT NULL
        AND public.is_restaurant_member(v_sc.restaurant_id)
        AND (
            v_sc.requester_type = 'RESTAURANT'
            OR v_sc.source IN ('ORDER_ISSUE', 'CASH_INCIDENT', 'DISPUTE')
            OR EXISTS (
                SELECT 1 FROM public.support_case_messages m
                WHERE m.case_id = p_case_id AND m.audience = 'RESTAURANT'
            )
        )
    );

    IF NOT v_is_customer AND NOT v_is_restaurant THEN
        RAISE EXCEPTION '403 CASE_ACCESS_DENIED: Access denied to support case.';
    END IF;

    SELECT COUNT(*) INTO v_recent_cnt
    FROM public.support_case_messages
    WHERE author_user_id = v_uid
      AND created_at >= (clock_timestamp() - INTERVAL '1 minute');
    IF v_recent_cnt >= 10 THEN
        RAISE EXCEPTION '429 SUPPORT_RATE_LIMIT: Maximum 10 messages per minute.';
    END IF;

    INSERT INTO public.support_case_messages (
        case_id, author_type, author_user_id, audience, body, attachment_paths
    ) VALUES (
        p_case_id,
        CASE WHEN v_is_customer THEN 'CUSTOMER' ELSE 'RESTAURANT' END,
        v_uid,
        CASE WHEN v_is_customer THEN 'CUSTOMER' ELSE 'RESTAURANT' END,
        trim(p_body),
        COALESCE(p_attachment_paths, '{}'::TEXT[])
    ) RETURNING id INTO v_msg_id;

    IF v_sc.status IN ('WAITING_CUSTOMER', 'WAITING_RESTAURANT', 'RESOLVED') THEN
        PERFORM public._apply_support_case_sla_transition(p_case_id, 'OPEN', FALSE);
    END IF;

    RETURN jsonb_build_object('success', TRUE, 'message_id', v_msg_id);
END;
$$;

-- 4. Recreate submit_support_case_csat_secure with stable 403 NOT_CASE_REQUESTER
CREATE OR REPLACE FUNCTION public.submit_support_case_csat_secure(
    p_case_id UUID,
    p_rating  SMALLINT,
    p_comment TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_sc RECORD;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION '401 AUTH_REQUIRED: Authentication required.'; END IF;
    IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN
        RAISE EXCEPTION '400 INVALID_RATING: CSAT rating must be between 1 and 5.';
    END IF;

    SELECT * INTO v_sc FROM public.support_cases WHERE id = p_case_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '404 CASE_NOT_FOUND: Support case % not found.', p_case_id; END IF;

    IF NOT (
        (v_sc.requester_type = 'CUSTOMER' AND v_sc.requester_user_id = v_uid)
        OR (v_sc.requester_type = 'RESTAURANT' AND v_sc.restaurant_id IS NOT NULL AND public.is_restaurant_member(v_sc.restaurant_id))
    ) THEN
        RAISE EXCEPTION '403 NOT_CASE_REQUESTER: Only the case requester can submit satisfaction rating.';
    END IF;

    IF v_sc.status NOT IN ('RESOLVED', 'CLOSED') THEN
        RAISE EXCEPTION '409 CASE_NOT_RESOLVED: CSAT can only be submitted after case resolution.';
    END IF;

    IF v_sc.csat_submitted_at IS NOT NULL THEN
        RAISE EXCEPTION '409 CSAT_ALREADY_SUBMITTED: Satisfaction rating already submitted.';
    END IF;

    UPDATE public.support_cases
    SET csat_rating = p_rating,
        csat_comment = NULLIF(trim(COALESCE(p_comment, '')), ''),
        csat_submitted_at = clock_timestamp(),
        updated_at = clock_timestamp()
    WHERE id = p_case_id;

    RETURN jsonb_build_object('success', TRUE, 'case_id', p_case_id, 'csat_rating', p_rating);
END;
$$;
