-- Migration: 20261214000010_p4_2_fix_dispute_enum_and_cash_transition_trigger.sql
-- Purpose:
--   1. Recreate admin_resolve_cash_mismatch_secure (from 20261214000007):
--      use valid financial_dispute_status_enum values:
--        'RESOLVED_RESTAURANT' when confirmed amount equals order total,
--        'RESOLVED_PLATFORM' otherwise.
--   2. Recreate check_order_status_transition (from 20261213000007):
--      allow READY -> CANCELLED and OUT_FOR_DELIVERY -> CANCELLED ONLY when
--      NEW.payment_status = 'PENDING_CASH' AND
--      NEW.cancellation_reason_code IN ('CUSTOMER_REFUSED', 'CUSTOMER_NOT_REACHABLE'),
--      setting NEW.cancelled_at. All other READY/OUT_FOR_DELIVERY -> CANCELLED
--      transitions remain refused.

CREATE OR REPLACE FUNCTION public.admin_resolve_cash_mismatch_secure(
    p_order_id VARCHAR(80),
    p_collected_amount_tzs BIGINT,
    p_note TEXT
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
    v_receivable_due BIGINT := 0;
    v_batch_id UUID := NULL;
    v_dispute_status public.financial_dispute_status_enum;
BEGIN
    PERFORM public.require_admin_aal2();

    IF p_collected_amount_tzs IS NULL OR p_collected_amount_tzs < 0 THEN
        RAISE EXCEPTION '400 Bad Request: Collected amount must be non-negative.';
    END IF;
    IF p_note IS NULL OR length(trim(p_note)) < 5 THEN
        RAISE EXCEPTION '400 Bad Request: Resolution note (min 5 chars) is required.';
    END IF;

    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order % does not exist.', p_order_id;
    END IF;

    IF v_order.payment_method IS DISTINCT FROM 'CASH'::public.payment_method_enum THEN
        RAISE EXCEPTION '400 Bad Request: Order % is not a cash order.', p_order_id;
    END IF;

    SELECT * INTO v_snap FROM public.order_financial_snapshots WHERE order_id = v_order.id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '500 Internal Error: Missing snapshot for cash order %.', v_order.id;
    END IF;

    v_receivable_due := COALESCE(v_snap.platform_commission_tzs, 0) + COALESCE(v_snap.customer_service_fee_tzs, 0);
    IF v_receivable_due > 0 THEN
        v_batch_id := public.post_restaurant_ledger_movement_internal(
            v_order.restaurant_id,
            'CASH_COMMISSION_DUE'::public.financial_entry_type_enum,
            'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum,
            'DEBIT'::public.financial_direction_enum,
            v_receivable_due,
            'cash_commission:' || v_order.id,
            'Cash order commission & service fee (admin resolved) for ' || v_order.order_number,
            'ORDER',
            v_order.id,
            jsonb_build_object(
                'order_number', v_order.order_number,
                'admin_resolved_by', v_uid,
                'cash_collected_tzs', p_collected_amount_tzs
            )
        );
    END IF;

    UPDATE public.orders
    SET status = 'COMPLETED'::public.order_status_enum,
        payment_status = 'SUCCESS'::public.payment_status_enum,
        cash_collected_tzs = p_collected_amount_tzs,
        cash_confirmed_at = COALESCE(cash_confirmed_at, clock_timestamp()),
        cash_confirmed_by = COALESCE(cash_confirmed_by, v_uid),
        completed_at = COALESCE(completed_at, clock_timestamp()),
        updated_at = clock_timestamp()
    WHERE id = v_order.id;

    v_dispute_status := CASE
        WHEN p_collected_amount_tzs = v_order.total_tzs
            THEN 'RESOLVED_RESTAURANT'::public.financial_dispute_status_enum
        ELSE 'RESOLVED_PLATFORM'::public.financial_dispute_status_enum
    END;

    UPDATE public.financial_disputes
    SET status = v_dispute_status,
        resolution = trim(p_note),
        assigned_admin = COALESCE(assigned_admin, v_uid),
        resolved_at = clock_timestamp()
    WHERE entity_type = 'ORDER'
      AND entity_id = v_order.id
      AND reason_code = 'CASH_AMOUNT_MISMATCH'
      AND status IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW');

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'),
        'RESOLVE_CASH_MISMATCH',
        'ORDER',
        v_order.id,
        jsonb_build_object(
            'collected_amount_tzs', p_collected_amount_tzs,
            'dispute_status', v_dispute_status,
            'receivable_posted_tzs', v_receivable_due,
            'note', trim(p_note)
        )
    );

    PERFORM public._evaluate_restaurant_cash_debt_limit(v_order.restaurant_id);

    RETURN jsonb_build_object(
        'success', TRUE,
        'order_id', v_order.id,
        'dispute_status', v_dispute_status,
        'cash_collected_tzs', p_collected_amount_tzs,
        'receivable_posted_tzs', v_receivable_due,
        'batch_id', v_batch_id
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_resolve_cash_mismatch_secure(VARCHAR, BIGINT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_resolve_cash_mismatch_secure(VARCHAR, BIGINT, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.check_order_status_transition()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
    -- Valid state transitions conforming to order_status_enum
    IF OLD.status = 'PENDING' AND NEW.status IN ('ACCEPTED', 'PREPARING', 'CANCELLED') THEN
        IF NEW.status = 'ACCEPTED' THEN
            NEW.accepted_at := COALESCE(NEW.accepted_at, NOW());
        ELSIF NEW.status = 'PREPARING' THEN
            NEW.accepted_at := COALESCE(NEW.accepted_at, NOW());
            NEW.preparing_at := COALESCE(NEW.preparing_at, NOW());
        ELSIF NEW.status = 'CANCELLED' THEN
            NEW.cancelled_at := COALESCE(NEW.cancelled_at, NOW());
        END IF;
        RETURN NEW;
    ELSIF OLD.status = 'ACCEPTED' AND NEW.status IN ('PREPARING', 'CANCELLED') THEN
        IF NEW.status = 'PREPARING' THEN
            NEW.preparing_at := COALESCE(NEW.preparing_at, NOW());
        ELSIF NEW.status = 'CANCELLED' THEN
            NEW.cancelled_at := COALESCE(NEW.cancelled_at, NOW());
        END IF;
        RETURN NEW;
    ELSIF OLD.status = 'PREPARING' AND NEW.status IN ('READY', 'CANCELLED') THEN
        IF NEW.status = 'READY' THEN NEW.ready_at := COALESCE(NEW.ready_at, NOW()); END IF;
        IF NEW.status = 'CANCELLED' THEN NEW.cancelled_at := COALESCE(NEW.cancelled_at, NOW()); END IF;
        RETURN NEW;
    ELSIF OLD.status = 'READY' AND NEW.status IN ('OUT_FOR_DELIVERY', 'COMPLETED') THEN
        IF NEW.status = 'COMPLETED' THEN NEW.completed_at := COALESCE(NEW.completed_at, NOW()); END IF;
        RETURN NEW;
    ELSIF OLD.status = 'OUT_FOR_DELIVERY' AND NEW.status = 'COMPLETED' THEN
        NEW.completed_at := COALESCE(NEW.completed_at, NOW());
        RETURN NEW;
    ELSIF OLD.status IN ('READY', 'OUT_FOR_DELIVERY')
          AND NEW.status = 'CANCELLED'
          AND NEW.payment_status = 'PENDING_CASH'::public.payment_status_enum
          AND NEW.cancellation_reason_code IN ('CUSTOMER_REFUSED', 'CUSTOMER_NOT_REACHABLE') THEN
        NEW.cancelled_at := COALESCE(NEW.cancelled_at, NOW());
        RETURN NEW;
    ELSIF OLD.status = NEW.status THEN
        RETURN NEW;
    ELSE
        RAISE EXCEPTION '400 Bad Request: Invalid order transition from % to %', OLD.status, NEW.status;
    END IF;
END;
$function$;
