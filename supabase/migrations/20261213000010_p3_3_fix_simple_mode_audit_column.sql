-- ============================================================================
-- P3-3 Follow-up: Fix audit_logs column names in set_portal_simple_mode_secure
-- Recreated from 20261213000009_p3_3_simple_mode_portal_workspace.sql
-- Diff: audit_logs insert uses (admin_user_id, action, target_type, target_id, details).
-- ============================================================================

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
        admin_user_id, action, target_type, target_id, details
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
