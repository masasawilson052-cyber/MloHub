-- ============================================================================
-- P3-5 Follow-up: Align _compute_branch_next_opening_at & upsert_branch_schedule_override_secure
-- with existing branch_operating_hours (opens_at) and branch_schedule_overrides
-- (service_type, opens_at, closes_at, reason_code, note_internal) from 20260918000006.
-- ============================================================================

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

        SELECT MIN(h.opens_at) INTO v_open_time
        FROM public.branch_operating_hours h
        WHERE h.branch_id = p_branch_id
          AND h.day_of_week = v_dow
          AND COALESCE(h.is_closed, FALSE) = FALSE
          AND h.opens_at IS NOT NULL;

        IF v_open_time IS NOT NULL THEN
            v_candidate := ((v_target_date::TIMESTAMP + v_open_time) AT TIME ZONE 'Africa/Dar_es_Salaam');
            IF v_candidate > p_now THEN
                RETURN v_candidate;
            END IF;
        END IF;
    END LOOP;

    RETURN (((v_local_now::DATE + 1)::TIMESTAMP + TIME '06:00:00') AT TIME ZONE 'Africa/Dar_es_Salaam');
END;
$$;

REVOKE ALL ON FUNCTION public._compute_branch_next_opening_at(UUID, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;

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
        branch_id, override_date, service_type, is_closed, opens_at, closes_at, reason_code, note_internal, created_by
    ) VALUES (
        p_branch_id, p_override_date, 'PICKUP',
        COALESCE(p_is_closed, TRUE),
        CASE WHEN COALESCE(p_is_closed, TRUE) THEN NULL ELSE p_open_time END,
        CASE WHEN COALESCE(p_is_closed, TRUE) THEN NULL ELSE p_close_time END,
        'HOLIDAY',
        COALESCE(NULLIF(trim(p_label), ''), 'Special day'),
        v_uid
    )
    ON CONFLICT (branch_id, override_date, service_type) DO UPDATE
    SET is_closed = EXCLUDED.is_closed,
        opens_at = EXCLUDED.opens_at,
        closes_at = EXCLUDED.closes_at,
        note_internal = EXCLUDED.note_internal,
        updated_at = clock_timestamp()
    RETURNING id INTO v_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_uid, 'BRANCH_SCHEDULE_OVERRIDE_SAVED', 'BRANCH', p_branch_id::TEXT,
        jsonb_build_object('override_id', v_id, 'override_date', p_override_date, 'is_closed', p_is_closed, 'label', p_label)
    );

    RETURN jsonb_build_object('success', TRUE, 'id', v_id, 'override_date', p_override_date);
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_branch_schedule_override_secure(UUID, DATE, TEXT, BOOLEAN, TIME, TIME) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_branch_schedule_override_secure(UUID, DATE, TEXT, BOOLEAN, TIME, TIME) TO authenticated, service_role;
