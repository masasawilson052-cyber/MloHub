-- ============================================================================
-- P6-2 Follow-up: Resolve recipients for PROMOTIONAL_CAMPAIGN,
-- SYSTEM_ANNOUNCEMENT, and REVIEW_RESPONSE_PUBLISHED + seed PROMOTIONAL_CAMPAIGN templates
-- ============================================================================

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
DECLARE
    v_order RECORD;
    v_res RECORD;
    v_pay RECORD;
    v_applicant UUID;
    v_rest_id VARCHAR(80);
    v_perms TEXT[];
    v_target_uid UUID;
BEGIN
    IF p_event_type LIKE 'ADMIN\_%' ESCAPE '\' THEN
        v_perms := public._staff_alert_permissions(p_event_type);
        v_target_uid := NULLIF(trim(COALESCE(p_payload->>'target_user_id', '')), '')::UUID;
        IF array_length(v_perms, 1) IS NOT NULL THEN
            RETURN QUERY
            SELECT DISTINCT p.id, p.role::VARCHAR(50), COALESCE(p.language, 'sw')::VARCHAR(10)
            FROM public.profiles p
            LEFT JOIN public.staff_notification_preferences sp
              ON sp.user_id = p.id AND sp.event_type = p_event_type
            WHERE p.status = 'ACTIVE'
              AND (v_target_uid IS NULL OR p.id = v_target_uid)
              AND COALESCE(sp.push_enabled, TRUE) = TRUE
              AND EXISTS (
                  SELECT 1 FROM unnest(v_perms) perm
                  WHERE public._admin_user_has_permission(p.id, perm)
              );
        END IF;
        RETURN;
    END IF;

    IF p_event_type IN ('PAYMENT_CONFIRMED', 'PAYMENT_FAILED') THEN
        v_target_uid := NULLIF(trim(COALESCE(p_payload->>'user_id', '')), '')::UUID;
        IF v_target_uid IS NULL THEN
            SELECT p.user_id INTO v_pay FROM public.payments p WHERE p.id = p_aggregate_id;
            v_target_uid := v_pay.user_id;
        END IF;
        IF v_target_uid IS NOT NULL THEN
            RETURN QUERY
            SELECT pr.id, 'CUSTOMER'::VARCHAR(50), COALESCE(pr.language, 'sw')::VARCHAR(10)
            FROM public.profiles pr
            WHERE pr.id = v_target_uid;
        END IF;
        RETURN;
    END IF;

    IF p_event_type LIKE 'RESERVATION\_%' ESCAPE '\' THEN
        SELECT r.id, r.user_id, r.restaurant_id INTO v_res
        FROM public.reservations r
        WHERE r.id = p_aggregate_id;

        IF p_event_type = 'RESERVATION_APPROVAL_REQUIRED' THEN
            v_rest_id := COALESCE(v_res.restaurant_id, NULLIF(trim(COALESCE(p_payload->>'restaurant_id', '')), ''));
            IF v_rest_id IS NOT NULL THEN
                RETURN QUERY
                SELECT DISTINCT rm.user_id, rm.role::VARCHAR(50), COALESCE(pr.language, 'sw')::VARCHAR(10)
                FROM public.restaurant_members rm
                JOIN public.profiles pr ON pr.id = rm.user_id
                WHERE rm.restaurant_id = v_rest_id
                  AND rm.role IN ('OWNER', 'MANAGER')
                  AND rm.is_active = TRUE
                  AND rm.status = 'ACTIVE';
            END IF;
        ELSE
            v_target_uid := COALESCE(v_res.user_id, NULLIF(trim(COALESCE(p_payload->>'user_id', '')), '')::UUID);
            IF v_target_uid IS NOT NULL THEN
                RETURN QUERY
                SELECT pr.id, 'CUSTOMER'::VARCHAR(50), COALESCE(pr.language, 'sw')::VARCHAR(10)
                FROM public.profiles pr
                WHERE pr.id = v_target_uid;
            END IF;
        END IF;
        RETURN;
    END IF;

    IF p_event_type IN (
        'REVIEW_MODERATED',
        'REVIEW_RESPONSE_PUBLISHED',
        'PROMOTIONAL_CAMPAIGN',
        'SYSTEM_ANNOUNCEMENT',
        'SECURITY_LOGIN_ALERT',
        'SECURITY_PASSWORD_CHANGED',
        'SECURITY_DEVICE_LINKED'
    ) THEN
        v_target_uid := NULLIF(trim(COALESCE(p_payload->>'user_id', '')), '')::UUID;
        IF v_target_uid IS NOT NULL THEN
            RETURN QUERY
            SELECT pr.id, 'CUSTOMER'::VARCHAR(50), COALESCE(pr.language, 'sw')::VARCHAR(10)
            FROM public.profiles pr
            WHERE pr.id = v_target_uid;
        END IF;
        RETURN;
    END IF;

    IF p_event_type = 'KITCHEN_OFFLINE' THEN
        v_rest_id := NULLIF(trim(COALESCE(p_payload->>'restaurant_id', '')), '');
        IF v_rest_id IS NULL AND p_aggregate_type = 'BRANCH' AND p_aggregate_id ~* '^[0-9a-f-]{36}$' THEN
            SELECT rb.restaurant_id INTO v_rest_id
            FROM public.restaurant_branches rb
            WHERE rb.id = p_aggregate_id::UUID;
        END IF;

        IF v_rest_id IS NOT NULL THEN
            RETURN QUERY
            SELECT DISTINCT rm.user_id, rm.role::VARCHAR(50), COALESCE(p.language, 'sw')::VARCHAR(10)
            FROM public.restaurant_members rm
            JOIN public.profiles p ON p.id = rm.user_id
            WHERE rm.restaurant_id = v_rest_id
              AND rm.role IN ('OWNER', 'MANAGER')
              AND rm.is_active = TRUE
              AND rm.status = 'ACTIVE';
        END IF;
        RETURN;
    END IF;

    IF p_event_type IN (
        'APPLICATION_SUBMITTED',
        'APPLICATION_APPROVED',
        'APPLICATION_CHANGES_REQUESTED',
        'APPLICATION_REJECTED'
    ) THEN
        v_applicant := NULLIF(p_payload->>'applicant_user_id', '')::UUID;
        IF v_applicant IS NULL THEN
            SELECT a.applicant_user_id INTO v_applicant
            FROM public.restaurant_applications a
            WHERE a.id = p_aggregate_id;
        END IF;
        IF v_applicant IS NOT NULL THEN
            RETURN QUERY
            SELECT p.id, 'APPLICANT'::VARCHAR(50), COALESCE(p.language, 'sw')::VARCHAR(10)
            FROM public.profiles p
            WHERE p.id = v_applicant;
        END IF;
        RETURN;
    END IF;

    SELECT o.id, o.user_id AS customer_id, o.restaurant_id
    INTO v_order
    FROM public.orders o
    WHERE o.id = p_aggregate_id;

    IF v_order.id IS NOT NULL THEN
        IF p_event_type IN (
            'ORDER_CREATED', 'ORDER_PAID', 'ORDER_CONFIRMED',
            'ORDER_ACCEPTED', 'ORDER_PREPARING', 'ORDER_READY',
            'ORDER_OUT_FOR_DELIVERY', 'ORDER_COMPLETED',
            'ORDER_CANCELLED', 'ORDER_REJECTED', 'ORDER_DELAYED',
            'ORDER_AUTO_CANCELLED_NO_ACCEPT', 'REFUND_REQUESTED',
            'REFUND_APPROVED', 'REFUND_PROCESSED'
        ) THEN
            RETURN QUERY
            SELECT p.id, 'CUSTOMER'::VARCHAR(50), COALESCE(p.language, 'sw')::VARCHAR(10)
            FROM public.profiles p
            WHERE p.id = v_order.customer_id;
        END IF;

        IF p_event_type IN ('ORDER_CREATED', 'ORDER_PAID', 'ORDER_CANCELLED', 'ORDER_AUTO_CANCELLED_NO_ACCEPT', 'ORDER_ISSUE_REPORTED', 'RESTAURANT_NEW_PAID_ORDER') THEN
            RETURN QUERY
            SELECT DISTINCT rm.user_id, rm.role::VARCHAR(50), COALESCE(p.language, 'sw')::VARCHAR(10)
            FROM public.restaurant_members rm
            JOIN public.profiles p ON p.id = rm.user_id
            WHERE rm.restaurant_id = v_order.restaurant_id
              AND rm.is_active = TRUE
              AND rm.status = 'ACTIVE';
        END IF;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_event_recipients(VARCHAR, VARCHAR, VARCHAR, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_event_recipients(VARCHAR, VARCHAR, VARCHAR, JSONB) TO service_role;

INSERT INTO public.notification_templates (event_type, channel, locale, title_template, body_template, version, is_active)
VALUES
    ('PROMOTIONAL_CAMPAIGN', 'IN_APP', 'en', '{{title_en}}', '{{body_en}}', 1, TRUE),
    ('PROMOTIONAL_CAMPAIGN', 'IN_APP', 'sw', '{{title_sw}}', '{{body_sw}}', 1, TRUE),
    ('PROMOTIONAL_CAMPAIGN', 'PUSH',   'en', '{{title_en}}', '{{body_en}}', 1, TRUE),
    ('PROMOTIONAL_CAMPAIGN', 'PUSH',   'sw', '{{title_sw}}', '{{body_sw}}', 1, TRUE)
ON CONFLICT (event_type, channel, locale)
DO UPDATE SET
    title_template = EXCLUDED.title_template,
    body_template  = EXCLUDED.body_template,
    is_active      = TRUE,
    updated_at     = timezone('utc'::text, now());
