-- Migration: 20261202000001_restaurant_order_alerts_push_and_sms.sql
-- Description:
--   1. Tighten resolve_event_recipients (recreated from 20260928000300) so
--      RESTAURANT_NEW_PAID_ORDER routes ONLY to active restaurant_members with
--      VIEW_ORDERS permission (never inactive members where is_active = FALSE).
--   2. Add service_role-only RPC get_unaccepted_paid_orders_for_sms(p_min_age_minutes)
--      for the per-minute outbox cron to send ONE SMS to the verified restaurant owner
--      if a paid order remains unaccepted 3 minutes after payment.

-- ----------------------------------------------------------------------------
-- 1. RECREATE: public.resolve_event_recipients (from 20260928000300)
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.resolve_event_recipients(public.notification_event_type_enum, VARCHAR, VARCHAR, JSONB);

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
    -- Special routing for RESTAURANT_NEW_PAID_ORDER:
    -- Strictly active restaurant members with VIEW_ORDERS permission (never is_active = FALSE).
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

    -- Special routing for RESTAURANT_PAYMENT_CAPTURED (Financial members only)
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
        -- 1. Customer
        RETURN QUERY
        SELECT o.user_id, 'CUSTOMER'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.orders o
        WHERE o.id = p_aggregate_id;

        -- 2. Restaurant authorized staff (OWNER, MANAGER, or ORDERS permission)
        RETURN QUERY
        SELECT rm.user_id, 'RESTAURANT_STAFF'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.orders o
        JOIN public.restaurant_members rm ON rm.restaurant_id = o.restaurant_id
        WHERE o.id = p_aggregate_id
          AND rm.is_active = TRUE
          AND ('ALL' = ANY(rm.permissions) OR 'ORDERS' = ANY(rm.permissions) OR rm.role IN ('OWNER', 'MANAGER'));

    ELSIF p_aggregate_type = 'RESERVATION' THEN
        -- 1. Customer
        RETURN QUERY
        SELECT r.user_id, 'CUSTOMER'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.reservations r
        WHERE r.id = p_aggregate_id;

        -- 2. Restaurant authorized staff (OWNER, MANAGER, or RESERVATIONS permission)
        RETURN QUERY
        SELECT rm.user_id, 'RESTAURANT_STAFF'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.reservations r
        JOIN public.restaurant_members rm ON rm.restaurant_id = r.restaurant_id
        WHERE r.id = p_aggregate_id
          AND rm.is_active = TRUE
          AND ('ALL' = ANY(rm.permissions) OR 'RESERVATIONS' = ANY(rm.permissions) OR rm.role IN ('OWNER', 'MANAGER'));

    ELSIF p_aggregate_type = 'CUSTOM_MEAL' THEN
        -- 1. Customer
        RETURN QUERY
        SELECT cmr.user_id, 'CUSTOMER'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.custom_meal_requests cmr
        WHERE cmr.id = p_aggregate_id;

        -- 2. If quote event or invitation, notify target restaurant members
        IF p_payload ? 'target_restaurant_id' THEN
            RETURN QUERY
            SELECT rm.user_id, 'RESTAURANT_STAFF'::VARCHAR(50), 'sw'::VARCHAR(10)
            FROM public.restaurant_members rm
            WHERE rm.restaurant_id = (p_payload->>'target_restaurant_id')::VARCHAR(80)
              AND rm.is_active = TRUE
              AND ('ALL' = ANY(rm.permissions) OR 'CUSTOM_MEALS' = ANY(rm.permissions) OR rm.role IN ('OWNER', 'MANAGER'));
        END IF;

    ELSIF p_aggregate_type = 'SETTLEMENT' THEN
        -- Restaurant financial contacts: OWNER or MANAGER with FINANCE permission
        RETURN QUERY
        SELECT rm.user_id, 'RESTAURANT_STAFF'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.merchant_settlements ms
        JOIN public.restaurant_members rm ON rm.restaurant_id = ms.restaurant_id
        WHERE ms.id = p_aggregate_id::UUID
          AND rm.is_active = TRUE
          AND (rm.role = 'OWNER' OR 'ALL' = ANY(rm.permissions) OR 'FINANCE' = ANY(rm.permissions));

    ELSIF p_aggregate_type = 'PAYMENT' THEN
        -- Customer who made the payment
        RETURN QUERY
        SELECT p.user_id, 'CUSTOMER'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.payments p
        WHERE p.id = p_aggregate_id;

    ELSIF p_aggregate_type = 'USER' THEN
        -- Individual user notification (Auth/Security)
        RETURN QUERY
        SELECT p_aggregate_id::UUID, 'CUSTOMER'::VARCHAR(50), 'sw'::VARCHAR(10);
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_event_recipients(VARCHAR, VARCHAR, VARCHAR, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_event_recipients(VARCHAR, VARCHAR, VARCHAR, JSONB) TO service_role;

-- ----------------------------------------------------------------------------
-- 2. IGNORED PAID ORDERS (3+ MIN AFTER PAYMENT) FOR OWNER SMS FALLBACK
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_unaccepted_paid_orders_for_sms(
    p_min_age_minutes INTEGER DEFAULT 3
)
RETURNS TABLE (
    order_id VARCHAR(80),
    order_number VARCHAR(50),
    total_tzs INTEGER,
    restaurant_id VARCHAR(80),
    branch_id VARCHAR(80),
    paid_at TIMESTAMPTZ,
    owner_user_id UUID,
    owner_phone VARCHAR(50),
    owner_phone_verified BOOLEAN,
    owner_language VARCHAR(10)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' AND CURRENT_USER NOT IN ('postgres', 'supabase_admin') THEN
        RAISE EXCEPTION '403 Forbidden: service_role required.';
    END IF;

    RETURN QUERY
    WITH paid_orders AS (
        SELECT
            o.id AS order_id,
            o.order_number,
            o.total_tzs,
            o.restaurant_id,
            o.branch_id,
            MAX(COALESCE(p.paid_at, p.created_at)) AS paid_at,
            COALESCE(
                r.owner_id,
                (
                    SELECT rm.user_id
                    FROM public.restaurant_members rm
                    WHERE rm.restaurant_id = o.restaurant_id
                      AND rm.role = 'OWNER'
                      AND rm.is_active = TRUE
                    ORDER BY rm.is_primary_owner DESC NULLS LAST, rm.created_at ASC
                    LIMIT 1
                )
            ) AS resolved_owner_id
        FROM public.orders o
        JOIN public.payments p
          ON p.order_id = o.id
         AND p.status = 'SUCCESS'
        JOIN public.restaurants r
          ON r.id = o.restaurant_id
        WHERE o.status = 'PENDING'
          AND o.payment_status = 'SUCCESS'
          AND NOT EXISTS (
              SELECT 1
              FROM public.sms_logs sl
              WHERE sl.dedupe_key = 'order_ignored_3m:' || o.id
          )
        GROUP BY o.id, o.order_number, o.total_tzs, o.restaurant_id, o.branch_id, r.owner_id
    )
    SELECT
        po.order_id::VARCHAR(80),
        po.order_number::VARCHAR(50),
        po.total_tzs::INTEGER,
        po.restaurant_id::VARCHAR(80),
        po.branch_id::VARCHAR(80),
        po.paid_at::TIMESTAMPTZ,
        po.resolved_owner_id::UUID AS owner_user_id,
        pr.phone::VARCHAR(50) AS owner_phone,
        COALESCE(pr.is_phone_verified, FALSE)::BOOLEAN AS owner_phone_verified,
        COALESCE(pr.language, 'sw')::VARCHAR(10) AS owner_language
    FROM paid_orders po
    LEFT JOIN public.profiles pr ON pr.id = po.resolved_owner_id
    WHERE po.paid_at <= clock_timestamp() - make_interval(mins => GREATEST(1, COALESCE(p_min_age_minutes, 3)))
      AND po.paid_at >= clock_timestamp() - INTERVAL '24 hours'
    ORDER BY po.paid_at ASC
    LIMIT 25;
END;
$$;

REVOKE ALL ON FUNCTION public.get_unaccepted_paid_orders_for_sms(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_unaccepted_paid_orders_for_sms(INTEGER) TO service_role;
