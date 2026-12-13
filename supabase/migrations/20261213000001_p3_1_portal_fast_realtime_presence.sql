-- ============================================================================
-- Migration: 20261213000001_p3_1_portal_fast_realtime_presence.sql
-- Prompt P3-1: Fast & Reliable Portal on Cheap Tablet / 3G
--   1. branch_device_sessions table + portal_heartbeat RPC (server presence)
--   2. get_portal_workspace(p_restaurant_id, p_branch_id) — single opening RPC
--   3. get_portal_order(p_order_id) — single-order delta fetch (< 10 KB)
--   4. get_portal_orders_since(p_restaurant_id, p_since, p_branch_id) — reconnect/poll sync
--   5. get_portal_order_history(...) — paginated 30/page order history with date & order# filter
--   6. transition_restaurant_order — recreated from 20261212000018 with idempotent repeat guard
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. SERVER PRESENCE: branch_device_sessions + portal_heartbeat RPC
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.branch_device_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    branch_id UUID NOT NULL REFERENCES public.restaurant_branches(id) ON DELETE CASCADE,
    restaurant_id VARCHAR(80) NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    device_label TEXT NOT NULL DEFAULT 'Portal Device',
    app_version TEXT NOT NULL DEFAULT '1.0.0',
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uq_branch_device_session UNIQUE (branch_id, user_id, device_label)
);

CREATE INDEX IF NOT EXISTS idx_branch_device_sessions_branch_seen
    ON public.branch_device_sessions (branch_id, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_branch_device_sessions_rest_seen
    ON public.branch_device_sessions (restaurant_id, last_seen_at DESC);

ALTER TABLE public.branch_device_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS branch_device_sessions_select ON public.branch_device_sessions;
CREATE POLICY branch_device_sessions_select
    ON public.branch_device_sessions
    FOR SELECT
    TO authenticated
    USING (
        public.is_admin(auth.uid())
        OR public.is_restaurant_member(restaurant_id)
    );

DROP POLICY IF EXISTS branch_device_sessions_insert ON public.branch_device_sessions;
CREATE POLICY branch_device_sessions_insert
    ON public.branch_device_sessions
    FOR INSERT
    TO authenticated
    WITH CHECK (
        user_id = auth.uid()
        AND (public.is_admin(auth.uid()) OR public.is_restaurant_member(restaurant_id))
    );

DROP POLICY IF EXISTS branch_device_sessions_update ON public.branch_device_sessions;
CREATE POLICY branch_device_sessions_update
    ON public.branch_device_sessions
    FOR UPDATE
    TO authenticated
    USING (
        user_id = auth.uid()
        AND (public.is_admin(auth.uid()) OR public.is_restaurant_member(restaurant_id))
    )
    WITH CHECK (
        user_id = auth.uid()
        AND (public.is_admin(auth.uid()) OR public.is_restaurant_member(restaurant_id))
    );

CREATE OR REPLACE FUNCTION public.portal_heartbeat(
    p_branch_id UUID,
    p_device_label TEXT DEFAULT 'Portal Device',
    p_app_version TEXT DEFAULT '1.0.0'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_rest_id VARCHAR(80);
    v_now TIMESTAMPTZ := clock_timestamp();
    v_label TEXT := COALESCE(NULLIF(trim(p_device_label), ''), 'Portal Device');
    v_version TEXT := COALESCE(NULLIF(trim(p_app_version), ''), '1.0.0');
    v_online_count INTEGER := 0;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT restaurant_id INTO v_rest_id
    FROM public.restaurant_branches
    WHERE id = p_branch_id AND is_active = TRUE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Active branch % not found.', p_branch_id;
    END IF;

    IF NOT public.is_admin(v_uid) AND NOT public.is_restaurant_member(v_rest_id) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
    END IF;

    INSERT INTO public.branch_device_sessions (
        branch_id, restaurant_id, user_id, device_label, app_version, last_seen_at
    ) VALUES (
        p_branch_id, v_rest_id, v_uid, left(v_label, 120), left(v_version, 40), v_now
    )
    ON CONFLICT (branch_id, user_id, device_label)
    DO UPDATE SET
        app_version = EXCLUDED.app_version,
        last_seen_at = EXCLUDED.last_seen_at;

    UPDATE public.restaurant_branches
    SET portal_heartbeat_at = v_now
    WHERE id = p_branch_id;

    SELECT COUNT(*)::INTEGER INTO v_online_count
    FROM public.branch_device_sessions
    WHERE branch_id = p_branch_id
      AND last_seen_at >= (v_now - INTERVAL '3 minutes');

    RETURN jsonb_build_object(
        'success', TRUE,
        'branch_id', p_branch_id,
        'restaurant_id', v_rest_id,
        'last_seen_at', v_now,
        'kitchen_online', TRUE,
        'online_devices_count', v_online_count
    );
END;
$$;

REVOKE ALL ON FUNCTION public.portal_heartbeat(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.portal_heartbeat(UUID, TEXT, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. INTERNAL HELPER: compact JSON shape for portal order cards
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._portal_order_card_json(p_order_id VARCHAR(80))
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT jsonb_build_object(
        'id', o.id,
        'order_number', o.order_number,
        'restaurant_id', o.restaurant_id,
        'branch_id', o.branch_id,
        'user_id', o.user_id,
        'status', o.status,
        'dining_option', o.dining_option,
        'subtotal_tzs', COALESCE(o.subtotal_tzs, 0),
        'delivery_fee_tzs', COALESCE(o.delivery_fee_tzs, 0),
        'service_fee_tzs', COALESCE(o.service_fee_tzs, 0),
        'total_tzs', COALESCE(o.total_tzs, 0),
        'special_instructions', o.special_instructions,
        'delivery_address', o.delivery_address,
        'customer_name', COALESCE(
            NULLIF(trim(o.customer_name), ''),
            (SELECT NULLIF(trim(p.full_name), '') FROM public.profiles p WHERE p.id = o.user_id),
            'Customer'
        ),
        'payment_status', COALESCE(
            (
                SELECT pay.status::TEXT
                FROM public.payments pay
                WHERE pay.order_id = o.id
                ORDER BY CASE WHEN pay.status = 'SUCCESS' THEN 0 ELSE 1 END, pay.created_at DESC
                LIMIT 1
            ),
            o.payment_status::TEXT,
            'PENDING'
        ),
        'estimated_prep_minutes', o.estimated_prep_minutes,
        'estimated_ready_at', o.estimated_ready_at,
        'promised_at', o.promised_at,
        'accept_by_at', o.accept_by_at,
        'accepted_at', o.accepted_at,
        'preparing_at', o.preparing_at,
        'ready_at', o.ready_at,
        'out_for_delivery_at', o.out_for_delivery_at,
        'completed_at', o.completed_at,
        'cancelled_at', o.cancelled_at,
        'cancellation_reason', o.cancellation_reason,
        'cancellation_reason_code', o.cancellation_reason_code,
        'cancellation_source', o.cancellation_source,
        'reminder_count', COALESCE((SELECT COUNT(*)::INTEGER FROM public.order_reminders r WHERE r.order_id = o.id), 0),
        'created_at', o.created_at,
        'updated_at', o.updated_at,
        'items', COALESCE(
            (
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'id', oi.id,
                        'menu_item_id', oi.menu_item_id,
                        'dish_name', oi.dish_name,
                        'quantity', oi.quantity,
                        'unit_price_tzs', oi.unit_price_tzs,
                        'line_total_tzs', oi.line_total_tzs,
                        'selected_modifiers', COALESCE(oi.selected_modifiers, '[]'::JSONB),
                        'special_notes', oi.special_notes
                    )
                    ORDER BY oi.created_at ASC
                )
                FROM public.order_items oi
                WHERE oi.order_id = o.id
            ),
            '[]'::JSONB
        )
    )
    FROM public.orders o
    WHERE o.id = p_order_id;
$$;

REVOKE ALL ON FUNCTION public._portal_order_card_json(VARCHAR) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._portal_order_card_json(VARCHAR) TO service_role;

-- ----------------------------------------------------------------------------
-- 3. SINGLE OPENING RPC: get_portal_workspace(p_restaurant_id, p_branch_id)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_portal_workspace(
    p_restaurant_id VARCHAR(80),
    p_branch_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_now TIMESTAMPTZ := clock_timestamp();
    v_today_start TIMESTAMPTZ := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_today_date DATE := (v_now AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE;
    v_restaurant JSONB;
    v_branches JSONB;
    v_active_orders JSONB;
    v_counts JSONB;
    v_today_summary JSONB := NULL;
    v_last_updated_at TIMESTAMPTZ;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF NOT public.is_admin(v_uid) AND NOT public.is_restaurant_member(p_restaurant_id) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
    END IF;

    IF p_branch_id IS NOT NULL THEN
        PERFORM 1
        FROM public.restaurant_branches
        WHERE id = p_branch_id AND restaurant_id = p_restaurant_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION '404 Not Found: Branch % does not belong to restaurant %.', p_branch_id, p_restaurant_id;
        END IF;
    END IF;

    SELECT jsonb_build_object(
        'id', r.id,
        'name', r.name,
        'slug', r.slug,
        'cuisine_type', r.cuisine_type,
        'is_open', COALESCE(r.is_open, FALSE),
        'is_published', COALESCE(r.is_published, FALSE),
        'is_verified', COALESCE(r.is_verified, FALSE),
        'launch_status', r.launch_status,
        'verification_status', r.verification_status,
        'rating', r.rating,
        'reviews_count', COALESCE(r.reviews_count, 0),
        'neighborhood', r.neighborhood,
        'cover_image_url', r.cover_image_url,
        'logo_url', r.logo_url,
        'launched_at', r.launched_at
    )
    INTO v_restaurant
    FROM public.restaurants r
    WHERE r.id = p_restaurant_id;

    IF v_restaurant IS NULL THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % not found.', p_restaurant_id;
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', b.id,
                'restaurant_id', b.restaurant_id,
                'name', b.name,
                'address', b.address,
                'ward', b.ward,
                'district', b.district,
                'region', b.region,
                'phone', b.contact_phone,
                'operational_mode', COALESCE(b.operational_mode, 'OPEN'),
                'paused_until', b.paused_until,
                'pause_reason', b.pause_reason,
                'busy_delay_minutes', COALESCE(b.busy_delay_minutes, 0),
                'base_prep_minutes', COALESCE(b.base_prep_minutes, 20),
                'min_prep_minutes', COALESCE(b.min_prep_minutes, 10),
                'max_prep_minutes', COALESCE(b.max_prep_minutes, 60),
                'prices_confirmed_at', b.prices_confirmed_at,
                'portal_heartbeat_at', b.portal_heartbeat_at,
                'kitchen_online', (
                    (b.portal_heartbeat_at IS NOT NULL AND b.portal_heartbeat_at >= (v_now - INTERVAL '3 minutes'))
                    OR EXISTS (
                        SELECT 1 FROM public.branch_device_sessions s
                        WHERE s.branch_id = b.id
                          AND s.last_seen_at >= (v_now - INTERVAL '3 minutes')
                    )
                ),
                'is_active', COALESCE(b.is_active, TRUE),
                'is_primary', COALESCE(b.is_primary, FALSE),
                'latitude', b.latitude,
                'longitude', b.longitude,
                'opening_hours', b.opening_hours
            )
            ORDER BY b.is_primary DESC, b.created_at ASC
        ),
        '[]'::JSONB
    )
    INTO v_branches
    FROM public.restaurant_branches b
    WHERE b.restaurant_id = p_restaurant_id;

    -- Active orders (PENDING..OUT_FOR_DELIVERY) + today's finished orders (COMPLETED/CANCELLED)
    SELECT
        COALESCE(jsonb_agg(public._portal_order_card_json(o.id) ORDER BY o.created_at DESC), '[]'::JSONB),
        MAX(o.updated_at)
    INTO v_active_orders, v_last_updated_at
    FROM public.orders o
    WHERE o.restaurant_id = p_restaurant_id
      AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
      AND (
          o.status IN ('PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY')
          OR (o.status IN ('COMPLETED', 'CANCELLED') AND o.created_at >= v_today_start)
      );

    SELECT jsonb_build_object(
        'pending_orders', (
            SELECT COUNT(*)::INTEGER FROM public.orders o
            WHERE o.restaurant_id = p_restaurant_id
              AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
              AND o.status = 'PENDING'
        ),
        'kitchen_orders', (
            SELECT COUNT(*)::INTEGER FROM public.orders o
            WHERE o.restaurant_id = p_restaurant_id
              AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
              AND o.status IN ('ACCEPTED', 'PREPARING', 'READY')
        ),
        'active_orders', (
            SELECT COUNT(*)::INTEGER FROM public.orders o
            WHERE o.restaurant_id = p_restaurant_id
              AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
              AND o.status IN ('PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY')
        ),
        'menu_items', (
            SELECT COUNT(*)::INTEGER FROM public.menu_items m
            WHERE m.restaurant_id = p_restaurant_id AND COALESCE(m.is_archived, FALSE) = FALSE
        ),
        'pending_reservations', (
            SELECT COUNT(*)::INTEGER FROM public.reservations res
            WHERE res.restaurant_id = p_restaurant_id AND res.status = 'PENDING'
        ),
        'open_custom_meals', (
            SELECT COUNT(*)::INTEGER FROM public.custom_meal_invitations inv
            WHERE inv.restaurant_id = p_restaurant_id AND inv.status IN ('INVITED', 'PENDING')
        ),
        'reviews_count', (
            SELECT COUNT(*)::INTEGER FROM public.reviews rev
            WHERE rev.restaurant_id = p_restaurant_id
        ),
        'staff_count', (
            SELECT COUNT(*)::INTEGER FROM public.restaurant_members rm
            WHERE rm.restaurant_id = p_restaurant_id AND rm.is_active = TRUE
        )
    )
    INTO v_counts;

    -- Today's summary (best effort; CHEF/STAFF who cannot view ops/finance receive NULL)
    BEGIN
        v_today_summary := public.get_restaurant_daily_performance(p_restaurant_id, v_today_date);
    EXCEPTION WHEN OTHERS THEN
        v_today_summary := NULL;
    END;

    RETURN jsonb_build_object(
        'restaurant', v_restaurant,
        'branches', v_branches,
        'counts', v_counts,
        'active_orders', v_active_orders,
        'today_summary', v_today_summary,
        'last_updated_at', COALESCE(v_last_updated_at, v_now),
        'server_now', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_portal_workspace(VARCHAR, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_portal_workspace(VARCHAR, UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. SINGLE ORDER DELTA FETCH: get_portal_order(p_order_id)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_portal_order(p_order_id VARCHAR(80))
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_rest_id VARCHAR(80);
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT restaurant_id INTO v_rest_id
    FROM public.orders
    WHERE id = p_order_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order % not found.', p_order_id;
    END IF;

    IF NOT public.is_admin(v_uid) AND NOT public.is_restaurant_member(v_rest_id) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
    END IF;

    RETURN public._portal_order_card_json(p_order_id);
END;
$$;

REVOKE ALL ON FUNCTION public.get_portal_order(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_portal_order(VARCHAR) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. RECONNECT & POLL DELTA SYNC: get_portal_orders_since(...)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_portal_orders_since(
    p_restaurant_id VARCHAR(80),
    p_since TIMESTAMPTZ DEFAULT NULL,
    p_branch_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_now TIMESTAMPTZ := clock_timestamp();
    v_today_start TIMESTAMPTZ := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_orders JSONB;
    v_max_updated TIMESTAMPTZ;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF NOT public.is_admin(v_uid) AND NOT public.is_restaurant_member(p_restaurant_id) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
    END IF;

    SELECT
        COALESCE(jsonb_agg(public._portal_order_card_json(o.id) ORDER BY o.updated_at DESC), '[]'::JSONB),
        MAX(o.updated_at)
    INTO v_orders, v_max_updated
    FROM public.orders o
    WHERE o.restaurant_id = p_restaurant_id
      AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
      AND (
          o.status IN ('PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY')
          OR (o.status IN ('COMPLETED', 'CANCELLED') AND o.created_at >= v_today_start)
      )
      AND (p_since IS NULL OR o.updated_at >= p_since);

    RETURN jsonb_build_object(
        'orders', v_orders,
        'last_updated_at', COALESCE(v_max_updated, p_since, v_now),
        'server_now', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_portal_orders_since(VARCHAR, TIMESTAMPTZ, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_portal_orders_since(VARCHAR, TIMESTAMPTZ, UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 6. PAGINATED ORDER HISTORY: get_portal_order_history(...)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_portal_order_history(
    p_restaurant_id VARCHAR(80),
    p_branch_id UUID DEFAULT NULL,
    p_date_from DATE DEFAULT NULL,
    p_date_to DATE DEFAULT NULL,
    p_search TEXT DEFAULT NULL,
    p_page INTEGER DEFAULT 1,
    p_page_size INTEGER DEFAULT 30
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_page INTEGER := GREATEST(1, COALESCE(p_page, 1));
    v_size INTEGER := LEAST(50, GREATEST(1, COALESCE(p_page_size, 30)));
    v_offset INTEGER := (v_page - 1) * v_size;
    v_search TEXT := NULLIF(trim(COALESCE(p_search, '')), '');
    v_from_ts TIMESTAMPTZ := CASE WHEN p_date_from IS NOT NULL THEN (p_date_from::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam') ELSE NULL END;
    v_to_ts TIMESTAMPTZ := CASE WHEN p_date_to IS NOT NULL THEN ((p_date_to + 1)::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam') ELSE NULL END;
    v_total INTEGER := 0;
    v_items JSONB := '[]'::JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF NOT public.is_admin(v_uid) AND NOT public.is_restaurant_member(p_restaurant_id) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_total
    FROM public.orders o
    WHERE o.restaurant_id = p_restaurant_id
      AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
      AND (v_from_ts IS NULL OR o.created_at >= v_from_ts)
      AND (v_to_ts IS NULL OR o.created_at < v_to_ts)
      AND (v_search IS NULL OR o.order_number ILIKE '%' || v_search || '%' OR o.id ILIKE '%' || v_search || '%');

    SELECT COALESCE(jsonb_agg(card_json), '[]'::JSONB)
    INTO v_items
    FROM (
        SELECT public._portal_order_card_json(o.id) AS card_json
        FROM public.orders o
        WHERE o.restaurant_id = p_restaurant_id
          AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
          AND (v_from_ts IS NULL OR o.created_at >= v_from_ts)
          AND (v_to_ts IS NULL OR o.created_at < v_to_ts)
          AND (v_search IS NULL OR o.order_number ILIKE '%' || v_search || '%' OR o.id ILIKE '%' || v_search || '%')
        ORDER BY o.created_at DESC
        LIMIT v_size OFFSET v_offset
    ) sub;

    RETURN jsonb_build_object(
        'items', v_items,
        'total', v_total,
        'page', v_page,
        'page_size', v_size,
        'has_more', (v_offset + v_size) < v_total
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_portal_order_history(VARCHAR, UUID, DATE, DATE, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_portal_order_history(VARCHAR, UUID, DATE, DATE, TEXT, INTEGER, INTEGER) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 7. IDEMPOTENT transition_restaurant_order
--    Recreated from LATEST (20261212000018_p1_6_fix_outbox_insert_columns.sql).
--    ONLY change: if the order is already in the target status (same order,
--    same target status, after auth/role check), return success with
--    idempotent=true instead of failing on safe retries / double taps.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.transition_restaurant_order(
    p_order_id                 VARCHAR(80),
    p_next_status              VARCHAR(30),
    p_actor_user_id            UUID        DEFAULT NULL,
    p_estimated_prep_minutes   INTEGER     DEFAULT NULL,
    p_cancellation_reason      TEXT        DEFAULT NULL,
    p_cancellation_reason_code VARCHAR(40) DEFAULT NULL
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
    v_reason_code VARCHAR(40) := NULL;
    v_customer_lang TEXT := 'sw';
    v_reason_text TEXT := NULL;
    v_notif_title TEXT := NULL;
    v_notif_body TEXT := NULL;
    v_canonical_target VARCHAR(30) := CASE WHEN p_next_status = 'REJECTED' THEN 'CANCELLED' ELSE p_next_status END;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;
    IF p_actor_user_id IS NOT NULL AND p_actor_user_id IS DISTINCT FROM v_actor THEN
        RAISE EXCEPTION '403 Forbidden: Actor identity must match the authenticated user.';
    END IF;

    SELECT o.*, r.owner_user_id, r.name AS restaurant_name_live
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
            (v_order.status = 'PREPARING' AND p_next_status = 'READY') OR
            (v_order.status = 'PREPARING' AND p_next_status = 'PREPARING') OR
            (v_order.status = 'READY' AND p_next_status = 'READY')
        ) THEN
            RAISE EXCEPTION '403 Forbidden: Chef role may only transition orders from ACCEPTED to PREPARING and PREPARING to READY. Cannot transition % to %.',
                v_order.status, p_next_status;
        END IF;
    ELSE
        RAISE EXCEPTION '403 Forbidden: You do not have authority to transition orders for restaurant %.', v_order.restaurant_id;
    END IF;

    -- Prompt P3-1: Idempotent repeat guard — if the order is already at the requested target status,
    -- return success without mutating or failing so retries/double-taps are safe.
    IF v_order.status::TEXT = v_canonical_target THEN
        RETURN jsonb_build_object(
            'success',                  true,
            'idempotent',               true,
            'order_id',                 p_order_id,
            'from_status',              v_order.status,
            'to_status',                v_order.status,
            'actor_role',               COALESCE(v_actor_role, CASE WHEN v_is_admin THEN 'ADMIN' ELSE 'UNKNOWN' END),
            'transitioned_at',          COALESCE(v_order.updated_at, clock_timestamp()),
            'refund_request_id',        NULL,
            'cancellation_reason_code', v_order.cancellation_reason_code,
            'estimated_ready_at',       v_order.estimated_ready_at,
            'promised_at',              v_order.promised_at
        );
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

    IF p_next_status = 'READY' THEN
        IF v_order.accepted_at IS NULL THEN
            RAISE EXCEPTION 'READY_TOO_EARLY: Order % must be accepted before it can be marked ready.', p_order_id;
        END IF;
        IF (clock_timestamp() - v_order.accepted_at) < INTERVAL '3 minutes' THEN
            RAISE EXCEPTION 'READY_TOO_EARLY: Order % cannot be marked ready in the first 3 minutes after accepting (% seconds remaining).',
                p_order_id,
                CEIL(EXTRACT(EPOCH FROM (INTERVAL '3 minutes' - (clock_timestamp() - v_order.accepted_at))))::INTEGER;
        END IF;
    END IF;

    IF p_next_status IN ('CANCELLED', 'REJECTED') THEN
        v_cancellation_source := CASE
            WHEN v_actor IS NULL THEN 'SYSTEM'
            WHEN v_is_admin THEN 'ADMIN'
            ELSE 'RESTAURANT'
        END;

        v_reason_code := NULLIF(upper(trim(COALESCE(p_cancellation_reason_code, ''))), '');
        IF v_reason_code IS NULL AND v_cancellation_source = 'ADMIN' THEN
            v_reason_code := 'ADMIN';
        END IF;

        IF v_reason_code IS NULL THEN
            RAISE EXCEPTION '400 Bad Request: A cancellation_reason_code is required when rejecting or cancelling an order.';
        END IF;

        IF v_reason_code NOT IN (
            'ITEM_SOLD_OUT', 'KITCHEN_TOO_BUSY', 'CLOSING_SOON',
            'OUTSIDE_DELIVERY_AREA', 'CANNOT_FULFIL_NOTE', 'CUSTOMER_REQUEST',
            'PAYMENT_TIMEOUT', 'ACCEPT_TIMEOUT', 'ADMIN', 'OTHER'
        ) THEN
            RAISE EXCEPTION '400 Bad Request: Invalid cancellation_reason_code %.', v_reason_code;
        END IF;

        IF v_reason_code = 'OTHER' AND length(trim(COALESCE(p_cancellation_reason, ''))) < 3 THEN
            RAISE EXCEPTION '400 Bad Request: A short note (at least 3 characters) is required when cancellation_reason_code is OTHER.';
        END IF;

        UPDATE public.orders
        SET cancellation_source = v_cancellation_source,
            cancellation_reason_code = v_reason_code
        WHERE id = p_order_id;

        SELECT (public.request_refund_restaurant_cancel_secure(
            p_order_id, v_actor, COALESCE(NULLIF(trim(p_cancellation_reason), ''), v_reason_code)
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
    SET status = v_canonical_target::public.order_status_enum,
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
        cancellation_reason_code = CASE
            WHEN p_next_status IN ('CANCELLED', 'REJECTED')
            THEN v_reason_code
            ELSE cancellation_reason_code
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

    -- Enqueue coded ORDER_REJECTED customer notification in customer's language
    IF p_next_status IN ('CANCELLED', 'REJECTED') AND v_cancellation_source = 'RESTAURANT' AND v_order.user_id IS NOT NULL THEN
        SELECT COALESCE(NULLIF(lower(language), ''), 'sw')
        INTO v_customer_lang
        FROM public.profiles
        WHERE id = v_order.user_id;

        v_reason_text := CASE
            WHEN v_reason_code = 'OTHER' AND NULLIF(trim(COALESCE(p_cancellation_reason, '')), '') IS NOT NULL
            THEN trim(p_cancellation_reason)
            ELSE public._decline_reason_label(v_reason_code, v_customer_lang)
        END;

        IF v_customer_lang = 'sw' THEN
            v_notif_title := 'Oda haijakubaliwa';
            v_notif_body := COALESCE(v_order.restaurant_name_live, 'Mgahawa') || ' hawakuweza kupokea oda yako: ' || v_reason_text || '.';
        ELSE
            v_notif_title := 'Order declined';
            v_notif_body := COALESCE(v_order.restaurant_name_live, 'The restaurant') || ' couldn''t take your order: ' || v_reason_text || '.';
        END IF;

        INSERT INTO public.notification_event_outbox (
            event_type, aggregate_type, aggregate_id, payload, idempotency_key
        ) VALUES (
            'ORDER_REJECTED'::public.notification_event_type_enum,
            'ORDER',
            p_order_id,
            jsonb_build_object(
                'recipient_user_id', v_order.user_id,
                'title', v_notif_title,
                'body', v_notif_body,
                'language', v_customer_lang,
                'order_id', p_order_id,
                'restaurant_id', v_order.restaurant_id,
                'cancellation_reason_code', v_reason_code,
                'refund_request_id', v_refund_id
            ),
            'order_rejected:' || p_order_id
        ) ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;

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
        COALESCE(v_reason_code, LEFT(p_cancellation_reason, 50)),
        jsonb_build_object(
            'from_status', v_order.status,
            'to_status', p_next_status,
            'cancellation_reason', p_cancellation_reason,
            'cancellation_reason_code', v_reason_code,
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
            'cancellation_reason_code', v_reason_code,
            'dining_option',     v_order.dining_option,
            'estimated_ready_at', COALESCE(v_new_estimated_ready_at, v_order.estimated_ready_at),
            'promised_at',       COALESCE(v_new_promised_at, v_order.promised_at)
        )
    );

    RETURN jsonb_build_object(
        'success',                  true,
        'idempotent',               false,
        'order_id',                 p_order_id,
        'from_status',              v_order.status,
        'to_status',                p_next_status,
        'actor_role',               COALESCE(v_actor_role, CASE WHEN v_is_admin THEN 'ADMIN' ELSE 'UNKNOWN' END),
        'transitioned_at',          clock_timestamp(),
        'refund_request_id',        v_refund_id,
        'cancellation_reason_code', v_reason_code,
        'estimated_ready_at',       COALESCE(v_new_estimated_ready_at, v_order.estimated_ready_at),
        'promised_at',              COALESCE(v_new_promised_at, v_order.promised_at)
    );
END;
$$;

COMMIT;
