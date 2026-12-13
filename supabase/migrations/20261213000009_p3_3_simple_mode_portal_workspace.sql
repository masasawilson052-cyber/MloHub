-- ============================================================================
-- Prompt P3-3: Fewer Tabs, Role Views & Simple Mode
-- 1. Add restaurants.business_type & restaurants.portal_simple_mode (nullable)
--    Default ON (when NULL) for MAMA_LISHE and single-branch restaurants with no staff.
-- 2. RPC set_portal_simple_mode_secure(p_restaurant_id, p_enabled)
-- 3. Recreate get_portal_workspace from 20261213000005 adding:
--    - restaurant.business_type, restaurant.portal_simple_mode,
--      restaurant.portal_simple_mode_override, restaurant.simple_mode_default_reason
--    - counts.open_disputes_count, counts.online_devices_count
-- ============================================================================

BEGIN;

-- 1. Columns on public.restaurants
ALTER TABLE public.restaurants
    ADD COLUMN IF NOT EXISTS business_type VARCHAR(40) DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS portal_simple_mode BOOLEAN DEFAULT NULL;

-- Backfill business_type from linked restaurant_applications if available
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'restaurant_applications' AND column_name = 'restaurant_id'
    ) THEN
        UPDATE public.restaurants r
        SET business_type = ra.business_type
        FROM public.restaurant_applications ra
        WHERE ra.restaurant_id = r.id
          AND ra.business_type IS NOT NULL
          AND r.business_type IS NULL;
    END IF;
END $$;

-- Backfill obvious Mama Lishe restaurants where business_type is still NULL
UPDATE public.restaurants r
SET business_type = 'MAMA_LISHE'
WHERE r.business_type IS NULL
  AND (
      r.name ILIKE '%mama lishe%'
      OR COALESCE(r.cuisine, '') ILIKE '%mama lishe%'
  );

-- 2. Secure RPC to toggle Simple Mode (OWNER / MANAGER / ADMIN)
CREATE OR REPLACE FUNCTION public.set_portal_simple_mode_secure(
    p_restaurant_id VARCHAR(80),
    p_enabled       BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_is_admin BOOLEAN := FALSE;
    v_role TEXT := NULL;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    v_is_admin := public.is_admin(v_uid);

    SELECT rm.role::TEXT INTO v_role
    FROM public.restaurant_members rm
    WHERE rm.restaurant_id = p_restaurant_id
      AND rm.user_id = v_uid
      AND rm.is_active = TRUE
    LIMIT 1;

    IF NOT v_is_admin AND v_role IS NULL THEN
        IF EXISTS (
            SELECT 1 FROM public.restaurants r
            WHERE r.id = p_restaurant_id AND r.owner_user_id = v_uid
        ) THEN
            v_role := 'OWNER';
        END IF;
    END IF;

    IF NOT v_is_admin AND COALESCE(v_role, '') NOT IN ('OWNER', 'MANAGER') THEN
        RAISE EXCEPTION '403 Forbidden: Only restaurant owners or managers can change portal mode.';
    END IF;

    UPDATE public.restaurants
    SET portal_simple_mode = p_enabled,
        updated_at = clock_timestamp()
    WHERE id = p_restaurant_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % not found.', p_restaurant_id;
    END IF;

    INSERT INTO public.audit_logs (
        actor_id, action, entity_type, entity_id, metadata
    ) VALUES (
        v_uid,
        'PORTAL_SIMPLE_MODE_UPDATED',
        'RESTAURANT',
        p_restaurant_id,
        jsonb_build_object(
            'portal_simple_mode', p_enabled,
            'actor_role', COALESCE(v_role, 'ADMIN')
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'restaurant_id', p_restaurant_id,
        'portal_simple_mode', p_enabled
    );
END;
$$;

REVOKE ALL ON FUNCTION public.set_portal_simple_mode_secure(VARCHAR, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_portal_simple_mode_secure(VARCHAR, BOOLEAN) TO authenticated, service_role;

-- 3. Recreate get_portal_workspace from 20261213000005
CREATE OR REPLACE FUNCTION public.get_portal_workspace(
    p_restaurant_id VARCHAR(80),
    p_branch_id     UUID DEFAULT NULL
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
    v_active_branch_count INTEGER := 0;
    v_non_owner_staff_count INTEGER := 0;
    v_online_devices_count INTEGER := 0;
    v_open_disputes_count INTEGER := 0;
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

    SELECT COUNT(*)::INTEGER INTO v_active_branch_count
    FROM public.restaurant_branches b
    WHERE b.restaurant_id = p_restaurant_id AND COALESCE(b.is_active, TRUE) = TRUE;

    SELECT COUNT(*)::INTEGER INTO v_non_owner_staff_count
    FROM public.restaurant_members rm
    WHERE rm.restaurant_id = p_restaurant_id
      AND rm.is_active = TRUE
      AND rm.role::TEXT <> 'OWNER';

    SELECT COUNT(*)::INTEGER INTO v_online_devices_count
    FROM public.branch_device_sessions s
    JOIN public.restaurant_branches b ON b.id = s.branch_id
    WHERE b.restaurant_id = p_restaurant_id
      AND (p_branch_id IS NULL OR s.branch_id = p_branch_id)
      AND s.last_seen_at >= (v_now - INTERVAL '3 minutes');

    SELECT (
        (
            SELECT COUNT(*)::INTEGER FROM public.refund_requests rr
            WHERE rr.restaurant_id = p_restaurant_id
              AND rr.status::TEXT IN ('PENDING', 'REQUESTED', 'UNDER_REVIEW', 'FAILED')
        ) + (
            SELECT COUNT(*)::INTEGER FROM public.financial_disputes fd
            WHERE fd.restaurant_id = p_restaurant_id
              AND fd.status::TEXT IN ('OPEN', 'UNDER_REVIEW', 'PENDING')
        )
    ) INTO v_open_disputes_count;

    SELECT jsonb_build_object(
        'id', r.id,
        'name', r.name,
        'slug', r.slug,
        'cuisine_type', r.cuisine,
        'business_type', r.business_type,
        'portal_simple_mode_override', r.portal_simple_mode,
        'portal_simple_mode', COALESCE(
            r.portal_simple_mode,
            (
                upper(COALESCE(r.business_type, '')) = 'MAMA_LISHE'
                OR (v_active_branch_count <= 1 AND v_non_owner_staff_count = 0)
            )
        ),
        'simple_mode_default_reason', CASE
            WHEN r.portal_simple_mode IS NOT NULL THEN 'MANUAL'
            WHEN upper(COALESCE(r.business_type, '')) = 'MAMA_LISHE' THEN 'MAMA_LISHE'
            WHEN v_active_branch_count <= 1 AND v_non_owner_staff_count = 0 THEN 'SOLO_SINGLE_BRANCH'
            ELSE NULL
        END,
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
                'phone', b.phone,
                'operational_mode', COALESCE(b.operational_mode, 'OPEN'),
                'paused_until', b.paused_until,
                'pause_reason', b.pause_reason,
                'busy_delay_minutes', COALESCE(b.busy_delay_minutes, 0),
                'base_prep_minutes', COALESCE(b.base_prep_minutes, 20),
                'usual_prep_minutes', COALESCE(b.usual_prep_minutes, b.base_prep_minutes, 20),
                'min_prep_minutes', COALESCE(b.min_prep_minutes, 10),
                'max_prep_minutes', COALESCE(b.max_prep_minutes, 60),
                'auto_accept_enabled', COALESCE(b.auto_accept_enabled, FALSE),
                'auto_accept_max_tzs', COALESCE(b.auto_accept_max_tzs, 150000),
                'auto_accept_max_items', COALESCE(b.auto_accept_max_items, 15),
                'kitchen_staff_can_accept', COALESCE(b.kitchen_staff_can_accept, TRUE),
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
                'latitude', b.latitude,
                'longitude', b.longitude,
                'opening_hours', b.opening_hours,
                'created_at', b.created_at,
                'updated_at', b.updated_at
            )
            ORDER BY b.created_at ASC
        ),
        '[]'::JSONB
    )
    INTO v_branches
    FROM public.restaurant_branches b
    WHERE b.restaurant_id = p_restaurant_id;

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
            WHERE m.restaurant_id = p_restaurant_id
        ),
        'pending_reservations', (
            SELECT COUNT(*)::INTEGER FROM public.reservations res
            WHERE res.restaurant_id = p_restaurant_id AND res.status::TEXT = 'PENDING'
        ),
        'open_custom_meals', (
            SELECT COUNT(*)::INTEGER FROM public.custom_meal_invitations inv
            WHERE inv.restaurant_id = p_restaurant_id AND inv.status::TEXT IN ('INVITED', 'PENDING', 'OPEN')
        ),
        'reviews_count', (
            SELECT COUNT(*)::INTEGER FROM public.reviews rev
            WHERE rev.restaurant_id = p_restaurant_id
        ),
        'staff_count', (
            SELECT COUNT(*)::INTEGER FROM public.restaurant_members rm
            WHERE rm.restaurant_id = p_restaurant_id AND rm.is_active = TRUE
        ),
        'open_disputes_count', v_open_disputes_count,
        'online_devices_count', v_online_devices_count
    )
    INTO v_counts;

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

COMMIT;
