-- ============================================================================
-- Prompt P3-5: Fast Menu, Sold-Out with End Time, Bulk Audited Prices,
-- Duplicate & Reorder, and Branch Schedule Overrides (Holidays / Special Days)
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. SOLD-OUT WITH END TIME (items + modifier options)
-- ----------------------------------------------------------------------------
ALTER TABLE public.branch_menu_items
    ADD COLUMN IF NOT EXISTS sold_out_until TIMESTAMPTZ NULL;

ALTER TABLE public.menu_modifier_options
    ADD COLUMN IF NOT EXISTS sold_out_until TIMESTAMPTZ NULL;

ALTER TABLE public.menu_items
    ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_bmi_sold_out_until
    ON public.branch_menu_items(sold_out_until)
    WHERE sold_out_until IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_mmo_sold_out_until
    ON public.menu_modifier_options(sold_out_until)
    WHERE sold_out_until IS NOT NULL;

-- Internal helper: compute branch's next opening timestamp in Africa/Dar_es_Salaam
CREATE OR REPLACE FUNCTION public._compute_branch_next_opening_at(
    p_branch_id UUID,
    p_now TIMESTAMPTZ DEFAULT clock_timestamp()
)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_local_now TIMESTAMP := p_now AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_day_offset INTEGER;
    v_target_date DATE;
    v_dow INTEGER;
    v_open_time TIME;
    v_candidate TIMESTAMPTZ;
BEGIN
    FOR v_day_offset IN 1..7 LOOP
        v_target_date := (v_local_now::DATE + v_day_offset);
        v_dow := EXTRACT(DOW FROM v_target_date)::INTEGER;

        SELECT MIN(h.open_time) INTO v_open_time
        FROM public.branch_operating_hours h
        WHERE h.branch_id = p_branch_id
          AND h.day_of_week = v_dow
          AND COALESCE(h.is_closed, FALSE) = FALSE
          AND h.open_time IS NOT NULL;

        IF v_open_time IS NOT NULL THEN
            v_candidate := ((v_target_date::TIMESTAMP + v_open_time) AT TIME ZONE 'Africa/Dar_es_Salaam');
            IF v_candidate > p_now THEN
                RETURN v_candidate;
            END IF;
        END IF;
    END LOOP;

    -- Default fallback: 06:00 EAT tomorrow
    RETURN (((v_local_now::DATE + 1)::TIMESTAMP + TIME '06:00:00') AT TIME ZONE 'Africa/Dar_es_Salaam');
END;
$$;

REVOKE ALL ON FUNCTION public._compute_branch_next_opening_at(UUID, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;

-- Set dish sold-out with duration (OWNER, MANAGER, CHEF, ADMIN)
CREATE OR REPLACE FUNCTION public.set_item_sold_out_with_duration_secure(
    p_branch_id    UUID,
    p_menu_item_id VARCHAR(80),
    p_mode         TEXT -- 'AVAILABLE' | 'ONE_HOUR' | 'TODAY_ONLY' | 'INDEFINITE'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_now TIMESTAMPTZ := clock_timestamp();
    v_restaurant_id VARCHAR(80);
    v_role TEXT := NULL;
    v_is_admin BOOLEAN := FALSE;
    v_is_available BOOLEAN := TRUE;
    v_until TIMESTAMPTZ := NULL;
    v_active_branches INTEGER := 0;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF p_mode NOT IN ('AVAILABLE', 'ONE_HOUR', 'TODAY_ONLY', 'INDEFINITE') THEN
        RAISE EXCEPTION '400 Bad Request: Invalid sold-out mode %.', p_mode;
    END IF;

    SELECT b.restaurant_id INTO v_restaurant_id
    FROM public.restaurant_branches b
    WHERE b.id = p_branch_id;

    IF v_restaurant_id IS NULL THEN
        RAISE EXCEPTION '404 Not Found: Branch % not found.', p_branch_id;
    END IF;

    v_is_admin := public.is_admin(v_uid);
    SELECT rm.role::TEXT INTO v_role
    FROM public.restaurant_members rm
    WHERE rm.restaurant_id = v_restaurant_id AND rm.user_id = v_uid AND rm.is_active = TRUE
    LIMIT 1;

    IF NOT v_is_admin AND v_role IS NULL THEN
        IF EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id = v_restaurant_id AND r.owner_user_id = v_uid) THEN
            v_role := 'OWNER';
        END IF;
    END IF;

    IF NOT v_is_admin AND COALESCE(v_role, '') NOT IN ('OWNER', 'MANAGER', 'CHEF') THEN
        RAISE EXCEPTION '403 Forbidden: Only owner, manager, or chef can change item availability.';
    END IF;

    IF p_mode = 'AVAILABLE' THEN
        v_is_available := TRUE;
        v_until := NULL;
    ELSIF p_mode = 'ONE_HOUR' THEN
        v_is_available := FALSE;
        v_until := v_now + INTERVAL '1 hour';
    ELSIF p_mode = 'TODAY_ONLY' THEN
        v_is_available := FALSE;
        v_until := public._compute_branch_next_opening_at(p_branch_id, v_now);
    ELSE
        v_is_available := FALSE;
        v_until := NULL;
    END IF;

    INSERT INTO public.branch_menu_items (
        branch_id, menu_item_id, price_tzs, is_available, unavailable_until, sold_out_until
    )
    SELECT
        p_branch_id, mi.id, COALESCE(mi.price_tzs, 0), v_is_available, v_until, v_until
    FROM public.menu_items mi
    WHERE mi.id = p_menu_item_id AND mi.restaurant_id = v_restaurant_id
    ON CONFLICT (branch_id, menu_item_id) DO UPDATE
    SET is_available = EXCLUDED.is_available,
        unavailable_until = EXCLUDED.unavailable_until,
        sold_out_until = EXCLUDED.sold_out_until,
        updated_at = v_now;

    SELECT COUNT(*)::INTEGER INTO v_active_branches
    FROM public.restaurant_branches b
    WHERE b.restaurant_id = v_restaurant_id AND COALESCE(b.is_active, TRUE) = TRUE;

    IF v_active_branches <= 1 THEN
        UPDATE public.menu_items
        SET is_available = v_is_available,
            updated_at = v_now
        WHERE id = p_menu_item_id AND restaurant_id = v_restaurant_id;
    END IF;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_uid,
        'MENU_ITEM_AVAILABILITY_UPDATED',
        'MENU_ITEM',
        p_menu_item_id,
        jsonb_build_object(
            'branch_id', p_branch_id,
            'mode', p_mode,
            'is_available', v_is_available,
            'sold_out_until', v_until,
            'actor_role', COALESCE(v_role, 'ADMIN')
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'branch_id', p_branch_id,
        'menu_item_id', p_menu_item_id,
        'mode', p_mode,
        'is_available', v_is_available,
        'sold_out_until', v_until
    );
END;
$$;

REVOKE ALL ON FUNCTION public.set_item_sold_out_with_duration_secure(UUID, VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_item_sold_out_with_duration_secure(UUID, VARCHAR, TEXT) TO authenticated, service_role;

-- Set modifier option sold-out with duration (OWNER, MANAGER, CHEF, ADMIN)
CREATE OR REPLACE FUNCTION public.set_modifier_option_sold_out_secure(
    p_option_id UUID,
    p_branch_id UUID,
    p_mode      TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_now TIMESTAMPTZ := clock_timestamp();
    v_restaurant_id VARCHAR(80);
    v_role TEXT := NULL;
    v_is_admin BOOLEAN := FALSE;
    v_is_available BOOLEAN := TRUE;
    v_until TIMESTAMPTZ := NULL;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF p_mode NOT IN ('AVAILABLE', 'ONE_HOUR', 'TODAY_ONLY', 'INDEFINITE') THEN
        RAISE EXCEPTION '400 Bad Request: Invalid sold-out mode %.', p_mode;
    END IF;

    SELECT mi.restaurant_id INTO v_restaurant_id
    FROM public.menu_modifier_options mo
    JOIN public.menu_modifier_groups mg ON mg.id = mo.group_id
    JOIN public.menu_items mi ON mi.id = mg.menu_item_id
    WHERE mo.id = p_option_id;

    IF v_restaurant_id IS NULL THEN
        RAISE EXCEPTION '404 Not Found: Modifier option % not found.', p_option_id;
    END IF;

    v_is_admin := public.is_admin(v_uid);
    SELECT rm.role::TEXT INTO v_role
    FROM public.restaurant_members rm
    WHERE rm.restaurant_id = v_restaurant_id AND rm.user_id = v_uid AND rm.is_active = TRUE
    LIMIT 1;

    IF NOT v_is_admin AND v_role IS NULL THEN
        IF EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id = v_restaurant_id AND r.owner_user_id = v_uid) THEN
            v_role := 'OWNER';
        END IF;
    END IF;

    IF NOT v_is_admin AND COALESCE(v_role, '') NOT IN ('OWNER', 'MANAGER', 'CHEF') THEN
        RAISE EXCEPTION '403 Forbidden: Only owner, manager, or chef can change option availability.';
    END IF;

    IF p_mode = 'AVAILABLE' THEN
        v_is_available := TRUE;
        v_until := NULL;
    ELSIF p_mode = 'ONE_HOUR' THEN
        v_is_available := FALSE;
        v_until := v_now + INTERVAL '1 hour';
    ELSIF p_mode = 'TODAY_ONLY' THEN
        v_is_available := FALSE;
        v_until := public._compute_branch_next_opening_at(p_branch_id, v_now);
    ELSE
        v_is_available := FALSE;
        v_until := NULL;
    END IF;

    UPDATE public.menu_modifier_options
    SET is_available = v_is_available,
        sold_out_until = v_until
    WHERE id = p_option_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_uid,
        'MODIFIER_OPTION_AVAILABILITY_UPDATED',
        'MODIFIER_OPTION',
        p_option_id::TEXT,
        jsonb_build_object('mode', p_mode, 'is_available', v_is_available, 'sold_out_until', v_until)
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'option_id', p_option_id,
        'is_available', v_is_available,
        'sold_out_until', v_until
    );
END;
$$;

REVOKE ALL ON FUNCTION public.set_modifier_option_sold_out_secure(UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_modifier_option_sold_out_secure(UUID, UUID, TEXT) TO authenticated, service_role;

-- Cron worker: restore expired sold-out items and modifier options
CREATE OR REPLACE FUNCTION public.restore_expired_sold_out_items()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_items_restored INTEGER := 0;
    v_options_restored INTEGER := 0;
BEGIN
    WITH restored_bmi AS (
        UPDATE public.branch_menu_items bmi
        SET is_available = TRUE,
            unavailable_until = NULL,
            sold_out_until = NULL,
            updated_at = v_now
        WHERE (bmi.sold_out_until IS NOT NULL AND bmi.sold_out_until <= v_now)
           OR (bmi.unavailable_until IS NOT NULL AND bmi.unavailable_until <= v_now)
        RETURNING bmi.menu_item_id, bmi.branch_id
    ),
    sync_single AS (
        UPDATE public.menu_items mi
        SET is_available = TRUE,
            updated_at = v_now
        WHERE mi.id IN (SELECT menu_item_id FROM restored_bmi)
          AND (
              SELECT COUNT(*) FROM public.restaurant_branches rb
              WHERE rb.restaurant_id = mi.restaurant_id AND COALESCE(rb.is_active, TRUE) = TRUE
          ) <= 1
        RETURNING mi.id
    )
    SELECT COUNT(*)::INTEGER INTO v_items_restored FROM restored_bmi;

    WITH restored_opts AS (
        UPDATE public.menu_modifier_options
        SET is_available = TRUE,
            sold_out_until = NULL
        WHERE sold_out_until IS NOT NULL AND sold_out_until <= v_now
        RETURNING id
    )
    SELECT COUNT(*)::INTEGER INTO v_options_restored FROM restored_opts;

    RETURN jsonb_build_object(
        'restored_items', v_items_restored,
        'restored_options', v_options_restored,
        'ran_at', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION public.restore_expired_sold_out_items() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.restore_expired_sold_out_items() TO service_role;

-- Schedule cron safely (unschedule first)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        PERFORM cron.unschedule(jobid)
        FROM cron.job
        WHERE jobname = 'mlohub-restore-expired-sold-out';

        PERFORM cron.schedule(
            'mlohub-restore-expired-sold-out',
            '*/5 * * * *',
            $cron$SELECT public.restore_expired_sold_out_items();$cron$
        );
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '[p3_5] pg_cron scheduling skipped: %', SQLERRM;
END $$;

-- ----------------------------------------------------------------------------
-- 2. BULK TOOLS (OWNER/MANAGER/ADMIN ONLY; audited price path)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bulk_update_menu_prices_audited_secure(
    p_branch_id UUID,
    p_changes   JSONB -- [{ "menu_item_id": "...", "new_price_tzs": 12000 }]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_elem JSONB;
    v_updated INTEGER := 0;
    v_res JSONB;
BEGIN
    IF p_changes IS NULL OR jsonb_typeof(p_changes) <> 'array' OR jsonb_array_length(p_changes) = 0 THEN
        RAISE EXCEPTION '400 Bad Request: p_changes must be a non-empty JSON array.';
    END IF;

    IF jsonb_array_length(p_changes) > 100 THEN
        RAISE EXCEPTION '400 Bad Request: Maximum 100 dishes per bulk price update.';
    END IF;

    FOR v_elem IN SELECT * FROM jsonb_array_elements(p_changes) LOOP
        -- Delegates every single dish through the audited P0-1/P24 price RPC (1 audit row per dish)
        v_res := public.update_branch_item_price_secure(
            p_branch_id,
            (v_elem->>'menu_item_id')::VARCHAR(80),
            (v_elem->>'new_price_tzs')::INTEGER
        );
        v_updated := v_updated + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'branch_id', p_branch_id,
        'updated_count', v_updated
    );
END;
$$;

REVOKE ALL ON FUNCTION public.bulk_update_menu_prices_audited_secure(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_update_menu_prices_audited_secure(UUID, JSONB) TO authenticated, service_role;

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

-- ----------------------------------------------------------------------------
-- 3. FASTER EDITING: duplicate_menu_item_secure & reorder_menu_entities_secure
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.duplicate_menu_item_secure(p_menu_item_id VARCHAR(80))
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_src RECORD;
    v_role TEXT := NULL;
    v_is_admin BOOLEAN := FALSE;
    v_new_id VARCHAR(80) := 'item_' || substr(md5(gen_random_uuid()::TEXT), 1, 16);
    v_grp RECORD;
    v_new_grp_id UUID;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION '401 Unauthorized: Authentication required.'; END IF;
    SELECT * INTO v_src FROM public.menu_items WHERE id = p_menu_item_id;
    IF NOT FOUND THEN RAISE EXCEPTION '404 Not Found: Menu item % not found.', p_menu_item_id; END IF;

    v_is_admin := public.is_admin(v_uid);
    SELECT rm.role::TEXT INTO v_role FROM public.restaurant_members rm
    WHERE rm.restaurant_id = v_src.restaurant_id AND rm.user_id = v_uid AND rm.is_active = TRUE LIMIT 1;
    IF NOT v_is_admin AND v_role IS NULL AND EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id = v_src.restaurant_id AND r.owner_user_id = v_uid) THEN
        v_role := 'OWNER';
    END IF;
    IF NOT v_is_admin AND COALESCE(v_role, '') NOT IN ('OWNER', 'MANAGER') THEN
        RAISE EXCEPTION '403 Forbidden: Only owner or manager can duplicate menu items.';
    END IF;

    INSERT INTO public.menu_items (
        id, restaurant_id, category_id, name_en, name_sw, description_en, description_sw,
        price_tzs, image_url, is_available, preparation_minutes, sort_order
    ) VALUES (
        v_new_id, v_src.restaurant_id, v_src.category_id,
        COALESCE(v_src.name_en, 'Dish') || ' (Copy)',
        CASE WHEN v_src.name_sw IS NOT NULL THEN v_src.name_sw || ' (Nakala)' ELSE NULL END,
        v_src.description_en, v_src.description_sw,
        v_src.price_tzs, v_src.image_url, v_src.is_available,
        v_src.preparation_minutes, COALESCE(v_src.sort_order, 0) + 1
    );

    FOR v_grp IN SELECT * FROM public.menu_modifier_groups WHERE menu_item_id = p_menu_item_id LOOP
        INSERT INTO public.menu_modifier_groups (
            menu_item_id, name, is_required, min_selections, max_selections, sort_order
        ) VALUES (
            v_new_id, v_grp.name, v_grp.is_required, v_grp.min_selections, v_grp.max_selections, v_grp.sort_order
        )
        RETURNING id INTO v_new_grp_id;

        INSERT INTO public.menu_modifier_options (group_id, name, price_delta_tzs, is_available, sort_order)
        SELECT v_new_grp_id, mo.name, mo.price_delta_tzs, mo.is_available, mo.sort_order
        FROM public.menu_modifier_options mo
        WHERE mo.group_id = v_grp.id;
    END LOOP;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_uid, 'MENU_ITEM_DUPLICATED', 'MENU_ITEM', v_new_id,
        jsonb_build_object('source_menu_item_id', p_menu_item_id, 'restaurant_id', v_src.restaurant_id)
    );

    RETURN jsonb_build_object('success', TRUE, 'new_menu_item_id', v_new_id);
END;
$$;

REVOKE ALL ON FUNCTION public.duplicate_menu_item_secure(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.duplicate_menu_item_secure(VARCHAR) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.reorder_menu_entities_secure(
    p_restaurant_id VARCHAR(80),
    p_entity_type   TEXT, -- 'CATEGORY' | 'ITEM'
    p_ordered_ids   VARCHAR(80)[]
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
    v_idx INTEGER;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION '401 Unauthorized: Authentication required.'; END IF;
    IF p_entity_type NOT IN ('CATEGORY', 'ITEM') THEN
        RAISE EXCEPTION '400 Bad Request: p_entity_type must be CATEGORY or ITEM.';
    END IF;

    v_is_admin := public.is_admin(v_uid);
    SELECT rm.role::TEXT INTO v_role FROM public.restaurant_members rm
    WHERE rm.restaurant_id = p_restaurant_id AND rm.user_id = v_uid AND rm.is_active = TRUE LIMIT 1;
    IF NOT v_is_admin AND v_role IS NULL AND EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id = p_restaurant_id AND r.owner_user_id = v_uid) THEN
        v_role := 'OWNER';
    END IF;
    IF NOT v_is_admin AND COALESCE(v_role, '') NOT IN ('OWNER', 'MANAGER') THEN
        RAISE EXCEPTION '403 Forbidden: Only owner or manager can reorder menu items or categories.';
    END IF;

    FOR v_idx IN 1..COALESCE(array_length(p_ordered_ids, 1), 0) LOOP
        IF p_entity_type = 'CATEGORY' THEN
            UPDATE public.menu_categories SET sort_order = v_idx
            WHERE restaurant_id = p_restaurant_id AND id = p_ordered_ids[v_idx];
        ELSE
            UPDATE public.menu_items SET sort_order = v_idx, updated_at = clock_timestamp()
            WHERE restaurant_id = p_restaurant_id AND id = p_ordered_ids[v_idx];
        END IF;
    END LOOP;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_uid, 'MENU_REORDERED', 'RESTAURANT', p_restaurant_id,
        jsonb_build_object('entity_type', p_entity_type, 'count', COALESCE(array_length(p_ordered_ids, 1), 0))
    );

    RETURN jsonb_build_object('success', TRUE, 'entity_type', p_entity_type);
END;
$$;

REVOKE ALL ON FUNCTION public.reorder_menu_entities_secure(VARCHAR, TEXT, VARCHAR[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reorder_menu_entities_secure(VARCHAR, TEXT, VARCHAR[]) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. HOURS, HOLIDAYS & SPECIAL DAYS: branch_schedule_overrides
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.branch_schedule_overrides (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    branch_id     UUID NOT NULL REFERENCES public.restaurant_branches(id) ON DELETE CASCADE,
    override_date DATE NOT NULL,
    label         VARCHAR(120) NOT NULL,
    is_closed     BOOLEAN NOT NULL DEFAULT TRUE,
    open_time     TIME NULL,
    close_time    TIME NULL,
    created_by    UUID NULL REFERENCES auth.users(id),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uq_branch_schedule_override UNIQUE (branch_id, override_date)
);

ALTER TABLE public.branch_schedule_overrides ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read branch schedule overrides" ON public.branch_schedule_overrides;
CREATE POLICY "Public can read branch schedule overrides"
    ON public.branch_schedule_overrides FOR SELECT
    TO anon, authenticated
    USING (TRUE);

CREATE OR REPLACE FUNCTION public.upsert_branch_schedule_override_secure(
    p_branch_id     UUID,
    p_override_date DATE,
    p_label         TEXT,
    p_is_closed     BOOLEAN DEFAULT TRUE,
    p_open_time     TIME DEFAULT NULL,
    p_close_time    TIME DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_restaurant_id VARCHAR(80);
    v_role TEXT := NULL;
    v_is_admin BOOLEAN := FALSE;
    v_id UUID;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION '401 Unauthorized: Authentication required.'; END IF;
    SELECT b.restaurant_id INTO v_restaurant_id FROM public.restaurant_branches b WHERE b.id = p_branch_id;
    IF v_restaurant_id IS NULL THEN RAISE EXCEPTION '404 Not Found: Branch not found.'; END IF;

    v_is_admin := public.is_admin(v_uid);
    SELECT rm.role::TEXT INTO v_role FROM public.restaurant_members rm
    WHERE rm.restaurant_id = v_restaurant_id AND rm.user_id = v_uid AND rm.is_active = TRUE LIMIT 1;
    IF NOT v_is_admin AND v_role IS NULL AND EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id = v_restaurant_id AND r.owner_user_id = v_uid) THEN
        v_role := 'OWNER';
    END IF;
    IF NOT v_is_admin AND COALESCE(v_role, '') NOT IN ('OWNER', 'MANAGER') THEN
        RAISE EXCEPTION '403 Forbidden: Only owner or manager can manage branch schedule overrides.';
    END IF;

    INSERT INTO public.branch_schedule_overrides (
        branch_id, override_date, label, is_closed, open_time, close_time, created_by
    ) VALUES (
        p_branch_id, p_override_date, COALESCE(NULLIF(trim(p_label), ''), 'Special day'),
        COALESCE(p_is_closed, TRUE),
        CASE WHEN COALESCE(p_is_closed, TRUE) THEN NULL ELSE p_open_time END,
        CASE WHEN COALESCE(p_is_closed, TRUE) THEN NULL ELSE p_close_time END,
        v_uid
    )
    ON CONFLICT (branch_id, override_date) DO UPDATE
    SET label = EXCLUDED.label,
        is_closed = EXCLUDED.is_closed,
        open_time = EXCLUDED.open_time,
        close_time = EXCLUDED.close_time,
        updated_at = clock_timestamp()
    RETURNING id INTO v_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_uid, 'BRANCH_SCHEDULE_OVERRIDE_SAVED', 'BRANCH', p_branch_id::TEXT,
        jsonb_build_object('override_id', v_id, 'override_date', p_override_date, 'is_closed', p_is_closed)
    );

    RETURN jsonb_build_object('success', TRUE, 'id', v_id, 'override_date', p_override_date);
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_branch_schedule_override_secure(UUID, DATE, TEXT, BOOLEAN, TIME, TIME) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_branch_schedule_override_secure(UUID, DATE, TEXT, BOOLEAN, TIME, TIME) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.delete_branch_schedule_override_secure(p_override_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_branch_id UUID;
    v_restaurant_id VARCHAR(80);
    v_role TEXT := NULL;
    v_is_admin BOOLEAN := FALSE;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION '401 Unauthorized: Authentication required.'; END IF;
    SELECT o.branch_id, b.restaurant_id INTO v_branch_id, v_restaurant_id
    FROM public.branch_schedule_overrides o
    JOIN public.restaurant_branches b ON b.id = o.branch_id
    WHERE o.id = p_override_id;

    IF v_branch_id IS NULL THEN RAISE EXCEPTION '404 Not Found: Override not found.'; END IF;

    v_is_admin := public.is_admin(v_uid);
    SELECT rm.role::TEXT INTO v_role FROM public.restaurant_members rm
    WHERE rm.restaurant_id = v_restaurant_id AND rm.user_id = v_uid AND rm.is_active = TRUE LIMIT 1;
    IF NOT v_is_admin AND v_role IS NULL AND EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id = v_restaurant_id AND r.owner_user_id = v_uid) THEN
        v_role := 'OWNER';
    END IF;
    IF NOT v_is_admin AND COALESCE(v_role, '') NOT IN ('OWNER', 'MANAGER') THEN
        RAISE EXCEPTION '403 Forbidden: Only owner or manager can delete schedule overrides.';
    END IF;

    DELETE FROM public.branch_schedule_overrides WHERE id = p_override_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (v_uid, 'BRANCH_SCHEDULE_OVERRIDE_DELETED', 'BRANCH', v_branch_id::TEXT, jsonb_build_object('override_id', p_override_id));

    RETURN jsonb_build_object('success', TRUE, 'deleted_id', p_override_id);
END;
$$;

REVOKE ALL ON FUNCTION public.delete_branch_schedule_override_secure(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_branch_schedule_override_secure(UUID) TO authenticated, service_role;

COMMIT;
