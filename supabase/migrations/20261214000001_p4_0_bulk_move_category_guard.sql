-- ============================================================================
-- Prompt P4-0: Cross-Restaurant Target Category Guard on Bulk Category Move
-- Recreated from 20261213000014_p3_5_menu_stock_hours.sql (lines 406-452).
-- Rejects moving menu items into a target category that does not belong to
-- p_restaurant_id with 403 Forbidden.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.bulk_move_menu_items_category_secure(
    p_restaurant_id      VARCHAR(80),
    p_item_ids           VARCHAR(80)[],
    p_target_category_id VARCHAR(80)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role TEXT := NULL;
    v_is_admin BOOLEAN := FALSE;
    v_moved INTEGER := 0;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION '401 Unauthorized: Authentication required.'; END IF;
    v_is_admin := public.is_admin(v_uid);
    SELECT rm.role::TEXT INTO v_role FROM public.restaurant_members rm
    WHERE rm.restaurant_id = p_restaurant_id AND rm.user_id = v_uid AND rm.is_active = TRUE LIMIT 1;
    IF NOT v_is_admin AND v_role IS NULL AND EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id = p_restaurant_id AND r.owner_user_id = v_uid) THEN
        v_role := 'OWNER';
    END IF;
    IF NOT v_is_admin AND COALESCE(v_role, '') NOT IN ('OWNER', 'MANAGER') THEN
        RAISE EXCEPTION '403 Forbidden: Only owner or manager can move menu categories.';
    END IF;

    IF p_target_category_id IS NOT NULL AND NOT EXISTS (
        SELECT 1
        FROM public.menu_categories mc
        WHERE mc.id = p_target_category_id
          AND mc.restaurant_id = p_restaurant_id
    ) THEN
        RAISE EXCEPTION '403 Forbidden: Target category does not belong to this restaurant.';
    END IF;

    UPDATE public.menu_items
    SET category_id = p_target_category_id,
        updated_at = clock_timestamp()
    WHERE restaurant_id = p_restaurant_id
      AND id = ANY(p_item_ids);

    GET DIAGNOSTICS v_moved = ROW_COUNT;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_uid, 'MENU_BULK_MOVE_CATEGORY', 'RESTAURANT', p_restaurant_id,
        jsonb_build_object('target_category_id', p_target_category_id, 'moved_count', v_moved)
    );

    RETURN jsonb_build_object('success', TRUE, 'moved_count', v_moved);
END;
$$;

REVOKE ALL ON FUNCTION public.bulk_move_menu_items_category_secure(VARCHAR, VARCHAR[], VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_move_menu_items_category_secure(VARCHAR, VARCHAR[], VARCHAR) TO authenticated, service_role;

COMMIT;
