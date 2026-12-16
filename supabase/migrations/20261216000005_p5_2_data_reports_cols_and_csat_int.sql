-- ============================================================================
-- P5-2 Fixes:
--   1. resolve_data_report_secure: write only real data_reports columns
--      (status, resolution_notes, reviewed_by, reviewed_at); p_status IN ('RESOLVED','REJECTED')
--   2. submit_support_case_csat_secure: p_rating INTEGER instead of SMALLINT
-- ============================================================================

-- 1. Recreate resolve_data_report_secure with exact data_reports columns
CREATE OR REPLACE FUNCTION public.resolve_data_report_secure(
    p_report_id VARCHAR(80),
    p_status    VARCHAR(30),
    p_notes     TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT;
    v_rep RECORD;
BEGIN
    IF v_actor IS NULL OR NOT public.has_admin_permission('moderation.act') THEN
        RAISE EXCEPTION '403 ADMIN_PERMISSION_REQUIRED: Administrator authorization required.';
    END IF;

    IF p_status NOT IN ('RESOLVED', 'REJECTED') THEN
        RAISE EXCEPTION '400 INVALID_STATUS: Invalid report status %.', p_status;
    END IF;

    SELECT * INTO v_rep FROM public.data_reports WHERE id = p_report_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 NOT_FOUND: Data report % not found.', p_report_id;
    END IF;

    UPDATE public.data_reports
    SET status = p_status,
        resolution_notes = p_notes,
        reviewed_by = v_actor,
        reviewed_at = clock_timestamp()
    WHERE id = p_report_id;

    SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor;

    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::text,
        COALESCE(v_actor_name, 'Admin'),
        'RESOLVE_DATA_REPORT',
        'DATA_REPORT',
        p_report_id::text,
        jsonb_build_object(
            'status', p_status,
            'notes', p_notes,
            'restaurant_id', v_rep.restaurant_id
        ),
        clock_timestamp()
    );

    RETURN jsonb_build_object('success', TRUE, 'report_id', p_report_id, 'status', p_status);
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_data_report_secure(VARCHAR, VARCHAR, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_data_report_secure(VARCHAR, VARCHAR, TEXT) TO authenticated;

-- 2. Recreate submit_support_case_csat_secure with p_rating INTEGER
DROP FUNCTION IF EXISTS public.submit_support_case_csat_secure(UUID, SMALLINT, TEXT);

CREATE OR REPLACE FUNCTION public.submit_support_case_csat_secure(
    p_case_id UUID,
    p_rating  INTEGER,
    p_comment TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_sc RECORD;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION '401 AUTH_REQUIRED: Authentication required.'; END IF;
    IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN
        RAISE EXCEPTION '400 INVALID_RATING: CSAT rating must be between 1 and 5.';
    END IF;

    SELECT * INTO v_sc FROM public.support_cases WHERE id = p_case_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '404 CASE_NOT_FOUND: Support case % not found.', p_case_id; END IF;

    IF NOT (
        (v_sc.requester_type = 'CUSTOMER' AND v_sc.requester_user_id = v_uid)
        OR (v_sc.requester_type = 'RESTAURANT' AND v_sc.restaurant_id IS NOT NULL AND public.is_restaurant_member(v_sc.restaurant_id))
    ) THEN
        RAISE EXCEPTION '403 NOT_CASE_REQUESTER: Only the case requester can submit satisfaction rating.';
    END IF;

    IF v_sc.status NOT IN ('RESOLVED', 'CLOSED') THEN
        RAISE EXCEPTION '409 CASE_NOT_RESOLVED: CSAT can only be submitted after case resolution.';
    END IF;

    IF v_sc.csat_submitted_at IS NOT NULL THEN
        RAISE EXCEPTION '409 CSAT_ALREADY_SUBMITTED: Satisfaction rating already submitted.';
    END IF;

    UPDATE public.support_cases
    SET csat_rating = p_rating,
        csat_comment = NULLIF(trim(COALESCE(p_comment, '')), ''),
        csat_submitted_at = clock_timestamp(),
        updated_at = clock_timestamp()
    WHERE id = p_case_id;

    RETURN jsonb_build_object('success', TRUE, 'case_id', p_case_id, 'csat_rating', p_rating);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_support_case_csat_secure(UUID, INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_support_case_csat_secure(UUID, INTEGER, TEXT) TO authenticated;
