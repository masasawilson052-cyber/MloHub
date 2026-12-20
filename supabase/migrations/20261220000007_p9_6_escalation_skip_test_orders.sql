-- ============================================================================
-- P9-6: Skip test orders in check_order_accept_escalation_job + Restaurant Deletion Request RPC
-- ============================================================================

-- 1. Recreate check_order_accept_escalation_job from 20261220000006 with ONLY:
--    AND COALESCE(o.is_test_order, FALSE) = FALSE
CREATE OR REPLACE FUNCTION public.check_order_accept_escalation_job()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_row      RECORD;
    v_enqueued INTEGER := 0;
BEGIN
    FOR v_row IN
        SELECT
            o.id AS order_id,
            o.order_number,
            o.total_tzs,
            o.restaurant_id,
            r.owner_id,
            COALESCE(NULLIF(trim(b.phone), ''), p.phone) AS target_phone
        FROM public.orders o
        JOIN public.restaurants r ON r.id = o.restaurant_id
        LEFT JOIN public.restaurant_branches b ON b.id = o.branch_id
        LEFT JOIN public.profiles p ON p.id = r.owner_id
        WHERE o.status = 'PENDING'::public.order_status_enum
          AND (
              o.payment_status = 'SUCCESS'::public.payment_status_enum
              OR o.payment_method = 'CASH'::public.payment_method_enum
          )
          AND COALESCE(o.is_test_order, FALSE) = FALSE
          AND o.created_at <= clock_timestamp() - INTERVAL '2 minutes'
          AND COALESCE(o.accept_by_at, o.created_at + INTERVAL '10 minutes') > clock_timestamp()
          AND r.owner_id IS NOT NULL
    LOOP
        INSERT INTO public.notification_event_outbox (
            event_type, aggregate_type, aggregate_id, payload, idempotency_key
        ) VALUES (
            'ORDER_ACCEPT_ESCALATION'::public.notification_event_type_enum,
            'ORDER',
            v_row.order_id,
            jsonb_build_object(
                'recipient_user_id', v_row.owner_id,
                'restaurant_id', v_row.restaurant_id,
                'order_id', v_row.order_id,
                'order_number', v_row.order_number,
                'amount_tzs', v_row.total_tzs,
                'branch_phone', v_row.target_phone
            ),
            'accept_escalation:' || v_row.order_id
        ) ON CONFLICT (idempotency_key) DO NOTHING;

        IF FOUND THEN
            v_enqueued := v_enqueued + 1;
        END IF;
    END LOOP;

    RETURN jsonb_build_object('success', TRUE, 'enqueued', v_enqueued);
END;
$$;

REVOKE ALL ON FUNCTION public.check_order_accept_escalation_job() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_order_accept_escalation_job() TO service_role;

-- 2. Restaurant account deletion request RPC (opens a support_cases row after OTP sign-in)
CREATE OR REPLACE FUNCTION public.submit_restaurant_deletion_request_secure(
    p_restaurant_name TEXT,
    p_contact_phone   TEXT,
    p_reason          TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid     UUID := auth.uid();
    v_case_id UUID;
    v_rest_id VARCHAR(80);
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF length(trim(COALESCE(p_restaurant_name, ''))) < 2 THEN
        RAISE EXCEPTION '400 Bad Request: Restaurant name is required.';
    END IF;

    SELECT rm.restaurant_id INTO v_rest_id
    FROM public.restaurant_members rm
    WHERE rm.user_id = v_uid
      AND rm.is_active = TRUE
    LIMIT 1;

    INSERT INTO public.support_cases (
        case_number, source, source_id, requester_type, requester_user_id,
        restaurant_id, category, subject, priority, status,
        first_response_due_at, resolution_due_at
    ) VALUES (
        'CASE-DEL-' || upper(substr(md5(v_uid::TEXT || ':' || clock_timestamp()::TEXT), 1, 8)),
        'SUPPORT_REQUEST',
        v_uid::TEXT,
        'RESTAURANT',
        v_uid,
        v_rest_id,
        'ACCOUNT_DELETION',
        'Restaurant deletion request: ' || trim(p_restaurant_name) || ' (' || COALESCE(NULLIF(trim(p_contact_phone), ''), 'no phone') || ')' ||
            CASE WHEN NULLIF(trim(COALESCE(p_reason, '')), '') IS NOT NULL THEN ' — ' || trim(p_reason) ELSE '' END,
        'P2',
        'NEW',
        clock_timestamp() + INTERVAL '4 hours',
        clock_timestamp() + INTERVAL '14 days'
    )
    RETURNING id INTO v_case_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'support_case_id', v_case_id
    );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_restaurant_deletion_request_secure(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_restaurant_deletion_request_secure(TEXT, TEXT, TEXT) TO authenticated, service_role;
