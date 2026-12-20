-- ============================================================================
-- P9-2 SQL Test Pack: App Version Gate, RBAC, Audit & Analytics update_id
-- ============================================================================

BEGIN;

CREATE TEMP TABLE _p90_results (
    grp    INTEGER,
    name   TEXT,
    passed BOOLEAN,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_super   UUID := '11111111-9200-9200-9200-000000000001';
    v_ops     UUID := '11111111-9200-9200-9200-000000000002';
    v_res     JSONB;
    v_cnt     INTEGER;
    v_uid_val TEXT;
    v_refused BOOLEAN;
    v_rec     RECORD;
    v_failed  INTEGER := 0;
BEGIN
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    VALUES
        (v_super, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'super@p90.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P90 Super","phone":"+255712920001"}'::jsonb),
        (v_ops,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ops@p90.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P90 Ops","phone":"+255712920002"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
    VALUES
        (v_super, 'super@p90.test', 'P90 Super', '+255712920001', TRUE, 'SUPER_ADMIN', ARRAY['SUPER_ADMIN'::public.user_role_enum], 'ACTIVE'),
        (v_ops,   'ops@p90.test',   'P90 Ops',   '+255712920002', TRUE, 'OPERATIONS',  ARRAY['OPERATIONS'::public.user_role_enum],  'ACTIVE')
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name, email = EXCLUDED.email, phone = EXCLUDED.phone,
        is_phone_verified = EXCLUDED.is_phone_verified, role = EXCLUDED.role, roles = EXCLUDED.roles, status = 'ACTIVE';

    -- Group 1: Only SUPER_ADMIN + AAL2 can edit platform_app_versions, audited; anon/OPERATIONS refused
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::TEXT, TRUE);
        v_refused := FALSE;
        BEGIN
            PERFORM public.admin_upsert_app_version_secure('customer', 'android', '1.1.0', '1.2.0', 'https://play.google.com', 'Update', 'Sasisha');
        EXCEPTION WHEN OTHERS THEN
            v_refused := TRUE;
        END;
        IF NOT v_refused THEN RAISE EXCEPTION 'Expected anon refused admin_upsert_app_version_secure'; END IF;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops::TEXT, 'role', 'authenticated', 'aal', 'aal2')::TEXT, TRUE);
        v_refused := FALSE;
        BEGIN
            PERFORM public.admin_upsert_app_version_secure('customer', 'android', '1.1.0', '1.2.0', 'https://play.google.com', 'Update', 'Sasisha');
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%SUPER_ADMIN_REQUIRED%' THEN v_refused := TRUE; END IF;
        END;
        IF NOT v_refused THEN RAISE EXCEPTION 'Expected OPERATIONS refused admin_upsert_app_version_secure'; END IF;

        -- Positive control: SUPER_ADMIN + AAL2 succeeds & writes audit_logs
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super::TEXT, 'role', 'authenticated', 'aal', 'aal2')::TEXT, TRUE);
        v_res := public.admin_upsert_app_version_secure(
            'customer', 'android', '1.1.0', '1.2.0',
            'https://play.google.com/store/apps/details?id=com.mlohub.app',
            'Please update MloHub', 'Tafadhali sasisha MloHub'
        );
        IF COALESCE((v_res->>'success')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'Expected success=true, got %', v_res;
        END IF;

        SELECT COUNT(*)::INTEGER INTO v_cnt
        FROM public.audit_logs
        WHERE action = 'UPDATE_APP_VERSION_POLICY' AND target_id = 'customer:android';
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'Expected 1 UPDATE_APP_VERSION_POLICY audit row, got %', v_cnt;
        END IF;

        INSERT INTO _p90_results VALUES (1, 'Only SUPER_ADMIN+AAL2 can edit app version policy (audited)', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p90_results VALUES (1, 'Only SUPER_ADMIN+AAL2 can edit app version policy (audited)', FALSE, SQLERRM);
    END;

    -- Group 2: Anon can call get_app_version_policy -> BLOCK below min, SOFT below latest, OK at latest
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::TEXT, TRUE);

        v_res := public.get_app_version_policy('customer', 'android', '1.0.9');
        IF v_res->>'status' <> 'BLOCK' THEN
            RAISE EXCEPTION 'Expected BLOCK for 1.0.9 (< min 1.1.0), got %', v_res;
        END IF;

        v_res := public.get_app_version_policy('customer', 'android', '1.1.5');
        IF v_res->>'status' <> 'SOFT' THEN
            RAISE EXCEPTION 'Expected SOFT for 1.1.5 (< latest 1.2.0), got %', v_res;
        END IF;

        v_res := public.get_app_version_policy('customer', 'android', '1.2.0');
        IF v_res->>'status' <> 'OK' THEN
            RAISE EXCEPTION 'Expected OK for 1.2.0 (= latest 1.2.0), got %', v_res;
        END IF;

        INSERT INTO _p90_results VALUES (2, 'get_app_version_policy returns BLOCK/SOFT/OK for anon', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p90_results VALUES (2, 'get_app_version_policy returns BLOCK/SOFT/OK for anon', FALSE, SQLERRM);
    END;

    -- Group 3: register_device_secure revoked from anon; track_events_secure records app_version & update_id
    BEGIN
        IF has_function_privilege('anon', 'public.register_device_secure(varchar,varchar,varchar,varchar,varchar,varchar,varchar,varchar)', 'EXECUTE') THEN
            RAISE EXCEPTION 'Expected anon NOT to have EXECUTE on register_device_secure';
        END IF;

        PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::TEXT, TRUE);
        v_res := public.track_events_secure(jsonb_build_array(jsonb_build_object(
            'event_name', 'app_open',
            'session_id', gen_random_uuid()::TEXT,
            'device_hash', 'dev_p90_track',
            'app_variant', 'customer',
            'app_version', '1.2.0',
            'update_id', 'upd_p90_abc123',
            'platform', 'android',
            'lang', 'sw',
            'props', '{}'::jsonb
        )));
        IF (v_res->>'accepted')::INTEGER <> 1 THEN
            RAISE EXCEPTION 'Expected 1 accepted analytics event, got %', v_res;
        END IF;

        SELECT update_id INTO v_uid_val
        FROM public.analytics_events
        WHERE device_hash = 'dev_p90_track'
        ORDER BY id DESC LIMIT 1;
        IF v_uid_val IS DISTINCT FROM 'upd_p90_abc123' THEN
            RAISE EXCEPTION 'Expected update_id=upd_p90_abc123, got %', v_uid_val;
        END IF;

        INSERT INTO _p90_results VALUES (3, 'register_device_secure anon-revoked and analytics records update_id', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p90_results VALUES (3, 'register_device_secure anon-revoked and analytics records update_id', FALSE, SQLERRM);
    END;

    FOR v_rec IN SELECT * FROM _p90_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: %', v_rec.grp, v_rec.name;
        ELSE
            v_failed := v_failed + 1;
            RAISE NOTICE 'FAIL [%]: % -- %', v_rec.grp, v_rec.name, v_rec.detail;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P9-2 SQL tests failed: % group(s)', v_failed;
    END IF;
END $$;

ROLLBACK;
