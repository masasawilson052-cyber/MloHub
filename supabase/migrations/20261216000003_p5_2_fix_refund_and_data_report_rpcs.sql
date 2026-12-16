-- ============================================================================
-- P5-2 Fix: Recreate request_refund_admin_secure from 20261215000008 (guard only)
--           and fix resolve_data_report_secure p_report_id UUID -> VARCHAR(80)
-- ============================================================================

-- 1. Recreate request_refund_admin_secure from 20261215000008 (removing legacy ADMIN/SUPER_ADMIN secondary check)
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

    IF v_payment.status NOT IN ('SUCCESS','CAPTURED','PAID','REFUNDED','PARTIALLY_REFUNDED') THEN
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

-- 2. Fix resolve_data_report_secure: data_reports.id is VARCHAR(80), not UUID
DROP FUNCTION IF EXISTS public.resolve_data_report_secure(UUID, VARCHAR, TEXT);

CREATE OR REPLACE FUNCTION public.resolve_data_report_secure(
    p_report_id VARCHAR(80),
    p_status VARCHAR(30),
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT;
    v_rep RECORD;
BEGIN
    IF v_actor IS NULL OR NOT public.has_admin_permission('moderation.act') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
    END IF;

    IF p_status NOT IN ('INVESTIGATING', 'RESOLVED', 'REJECTED') THEN
        RAISE EXCEPTION '400 Bad Request: Invalid report status %.', p_status;
    END IF;

    SELECT * INTO v_rep FROM public.data_reports WHERE id = p_report_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Data report % not found.', p_report_id;
    END IF;

    UPDATE public.data_reports
    SET status = p_status,
        resolution_notes = p_notes,
        resolved_by = v_actor,
        resolved_at = clock_timestamp(),
        updated_at = clock_timestamp()
    WHERE id = p_report_id;

    SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor;

    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::text,
        COALESCE(v_actor_name, 'Admin'),
        'RESOLVE_DATA_REPORT',
        'DATA_REPORT',
        p_report_id::text,
        jsonb_build_object(
            'status', p_status,
            'notes', p_notes,
            'restaurant_id', v_rep.restaurant_id
        ),
        clock_timestamp()
    );

    RETURN jsonb_build_object('success', TRUE, 'report_id', p_report_id, 'status', p_status);
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_data_report_secure(VARCHAR, VARCHAR, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_data_report_secure(VARCHAR, VARCHAR, TEXT) TO authenticated;
