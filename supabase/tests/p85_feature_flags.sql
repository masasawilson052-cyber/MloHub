-- ============================================================================
-- P8-5 SQL Test Pack: Feature Flags, Bucketing, RBAC & Real Event Guardrail
-- ============================================================================

BEGIN;

CREATE TEMP TABLE _p85_results (
    grp    INTEGER,
    name   TEXT,
    passed BOOLEAN,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_cust   UUID := '11111111-8500-8500-8500-000000000001';
    v_super  UUID := '11111111-8500-8500-8500-000000000002';
    v_ops    UUID := '11111111-8500-8500-8500-000000000003';
    v_res1   JSONB;
    v_res2   JSONB;
    v_cnt    INTEGER;
    v_i      INTEGER;
    v_refused BOOLEAN;
    v_rec    RECORD;
    v_failed INTEGER := 0;
BEGIN
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_cust,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust@p85.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P85 Cust","phone":"+255712850001"}'::jsonb),
            (v_super, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'super@p85.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P85 Super","phone":"+255712850002"}'::jsonb),
            (v_ops,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ops@p85.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P85 Ops","phone":"+255712850003"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
        VALUES
            (v_cust,  'cust@p85.test',  'P85 Cust',  '+255712850001', TRUE, 'CUSTOMER',    ARRAY['CUSTOMER'::public.user_role_enum],    'ACTIVE'),
            (v_super, 'super@p85.test', 'P85 Super', '+255712850002', TRUE, 'SUPER_ADMIN', ARRAY['SUPER_ADMIN'::public.user_role_enum], 'ACTIVE'),
            (v_ops,   'ops@p85.test',   'P85 Ops',   '+255712850003', TRUE, 'OPERATIONS',  ARRAY['OPERATIONS'::public.user_role_enum],  'ACTIVE')
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            email = EXCLUDED.email,
            phone = EXCLUDED.phone,
            is_phone_verified = EXCLUDED.is_phone_verified,
            role = EXCLUDED.role,
            roles = EXCLUDED.roles,
            status = 'ACTIVE';
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- Group 1: Anon/Customer cannot change flags; SUPER_ADMIN + AAL2 succeeds & logs audit
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::TEXT, TRUE);
        v_refused := FALSE;
        BEGIN
            PERFORM public.admin_set_feature_flag_secure('flag_p85_test', TRUE, 50, 'test');
        EXCEPTION WHEN OTHERS THEN
            v_refused := TRUE;
        END;
        IF NOT v_refused THEN RAISE EXCEPTION 'Expected anon to be refused admin_set_feature_flag_secure'; END IF;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops::TEXT, 'role', 'authenticated', 'aal', 'aal2')::TEXT, TRUE);
        v_refused := FALSE;
        BEGIN
            PERFORM public.admin_set_feature_flag_secure('flag_p85_test', TRUE, 50, 'test');
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%SUPER_ADMIN_REQUIRED%' THEN v_refused := TRUE; END IF;
        END;
        IF NOT v_refused THEN RAISE EXCEPTION 'Expected OPERATIONS to be refused admin_set_feature_flag_secure'; END IF;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super::TEXT, 'role', 'authenticated', 'aal', 'aal2')::TEXT, TRUE);
        PERFORM public.admin_set_feature_flag_secure('flag_p85_zero', TRUE, 0, '0 percent');
        PERFORM public.admin_set_feature_flag_secure('flag_p85_full', TRUE, 100, '100 percent');
        PERFORM public.admin_set_feature_flag_secure('flag_p85_ramp', TRUE, 50, '50 percent');

        SELECT COUNT(*)::INTEGER INTO v_cnt
        FROM public.audit_logs
        WHERE action = 'SET_FEATURE_FLAG' AND target_id = 'flag_p85_ramp';
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected 1 SET_FEATURE_FLAG audit row, got %', v_cnt; END IF;

        INSERT INTO _p85_results VALUES (1, 'RBAC (anon/non-super refused) and SUPER_ADMIN+AAL2 audit', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p85_results VALUES (1, 'RBAC (anon/non-super refused) and SUPER_ADMIN+AAL2 audit', FALSE, SQLERRM);
    END;

    -- Group 2: Bucketing stability, 0% always off, 100% always on
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_res1 := public.get_feature_flags('dev_p85_stable');
        v_res2 := public.get_feature_flags('dev_p85_stable');

        IF (v_res1->'flag_p85_zero'->>'active')::BOOLEAN IS NOT FALSE THEN
            RAISE EXCEPTION 'Expected 0%% flag to be FALSE, got %', v_res1->'flag_p85_zero';
        END IF;
        IF (v_res1->'flag_p85_full'->>'active')::BOOLEAN IS NOT TRUE THEN
            RAISE EXCEPTION 'Expected 100%% flag to be TRUE, got %', v_res1->'flag_p85_full';
        END IF;
        IF (v_res1->'flag_p85_ramp'->>'active')::BOOLEAN IS DISTINCT FROM (v_res2->'flag_p85_ramp'->>'active')::BOOLEAN THEN
            RAISE EXCEPTION 'Expected stable bucketing for same user, got % vs %', v_res1->'flag_p85_ramp', v_res2->'flag_p85_ramp';
        END IF;

        INSERT INTO _p85_results VALUES (2, 'Bucketing stable, 0% off, 100% on', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p85_results VALUES (2, 'Bucketing stable, 0% off, 100% on', FALSE, SQLERRM);
    END;

    -- Group 3: Seeded hour of REAL analytics_events via track_events_secure (no p_metrics)
    BEGIN
        -- 1. Healthy cohort: 20 flag-off submits (0 fails), 20 flag-on submits (0 fails) -> NOT paused
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        FOR v_i IN 1..20 LOOP
            PERFORM public.track_events_secure(jsonb_build_array(
                jsonb_build_object('event_name', 'order_submit', 'session_id', gen_random_uuid(), 'device_hash', 'dev_p85_ok_off', 'props', jsonb_build_object('flags', '[]'::jsonb)),
                jsonb_build_object('event_name', 'order_submit', 'session_id', gen_random_uuid(), 'device_hash', 'dev_p85_ok_on',  'props', jsonb_build_object('flags', jsonb_build_array('flag_p85_ramp')))
            ));
        END LOOP;

        PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::TEXT, TRUE);
        PERFORM public.check_feature_flag_guardrails_job();

        SELECT COUNT(*)::INTEGER INTO v_cnt
        FROM public.feature_flags WHERE key = 'flag_p85_ramp' AND paused_at IS NOT NULL;
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'Healthy cohort should NOT be paused'; END IF;

        -- 2. Worse cohort: 5 flag-on sessions fail (order_submit_failed) -> > +1pp failure delta -> pauses & emits ADMIN_FLAG_PAUSED once
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        FOR v_i IN 1..5 LOOP
            PERFORM public.track_events_secure(jsonb_build_array(
                jsonb_build_object('event_name', 'order_submit_failed', 'session_id', gen_random_uuid(), 'device_hash', 'dev_p85_bad_on', 'props', jsonb_build_object('error_code', 'TIMEOUT', 'flags', jsonb_build_array('flag_p85_ramp')))
            ));
        END LOOP;

        PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::TEXT, TRUE);
        PERFORM public.check_feature_flag_guardrails_job();
        PERFORM public.check_feature_flag_guardrails_job();

        SELECT COUNT(*)::INTEGER INTO v_cnt
        FROM public.feature_flags WHERE key = 'flag_p85_ramp' AND paused_at IS NOT NULL;
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected flag_p85_ramp to be paused on real worse cohort'; END IF;

        SELECT COUNT(*)::INTEGER INTO v_cnt
        FROM public.notifications
        WHERE user_id = v_ops AND dedupe_key LIKE 'flag_paused:flag_p85_ramp:%';
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected 1 ADMIN_FLAG_PAUSED notification for ops staff, got %', v_cnt; END IF;

        INSERT INTO _p85_results VALUES (3, 'Real events guardrail: healthy not paused; worse cohort paused once + ADMIN_FLAG_PAUSED once', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p85_results VALUES (3, 'Real events guardrail: healthy not paused; worse cohort paused once + ADMIN_FLAG_PAUSED once', FALSE, SQLERRM);
    END;

    FOR v_rec IN SELECT * FROM _p85_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: %', v_rec.grp, v_rec.name;
        ELSE
            RAISE NOTICE 'FAIL [%]: % -- %', v_rec.grp, v_rec.name, v_rec.detail;
            v_failed := v_failed + 1;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P8-5 SQL test pack had % failure(s)', v_failed;
    END IF;
END $$;

ROLLBACK;
