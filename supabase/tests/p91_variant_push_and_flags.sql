-- ============================================================================
-- P9-1 SQL Test Pack: push_tokens.app_variant & pilot scope flags
-- ============================================================================

BEGIN;

CREATE TEMP TABLE _p91_results (
    grp    INTEGER,
    name   TEXT,
    passed BOOLEAN,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_cust   UUID := '11111111-9100-9100-9100-000000000001';
    v_res    JSONB;
    v_var    TEXT;
    v_flags  JSONB;
    v_rec    RECORD;
    v_failed INTEGER := 0;
BEGIN
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    VALUES (v_cust, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust@p91.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P91 Cust","phone":"+255712910001"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
    VALUES (v_cust, 'cust@p91.test', 'P91 Cust', '+255712910001', TRUE, 'CUSTOMER', ARRAY['CUSTOMER'::public.user_role_enum], 'ACTIVE')
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name, email = EXCLUDED.email, phone = EXCLUDED.phone,
        is_phone_verified = EXCLUDED.is_phone_verified, role = EXCLUDED.role, roles = EXCLUDED.roles, status = 'ACTIVE';

    -- Group 1: register_device_secure persists app_variant ('customer' / 'partner')
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_res := public.register_device_secure(
            p_token => 'ExponentPushToken[p91_partner_001]',
            p_platform => 'android',
            p_device_fingerprint => 'fp_p91_partner',
            p_device_model => 'Pixel 7',
            p_app_version => '1.0.0',
            p_os_version => '14',
            p_locale => 'sw',
            p_app_variant => 'partner'
        );
        SELECT app_variant INTO v_var FROM public.push_tokens WHERE expo_token = 'ExponentPushToken[p91_partner_001]';
        IF v_var IS DISTINCT FROM 'partner' OR (v_res->>'app_variant') IS DISTINCT FROM 'partner' THEN
            RAISE EXCEPTION 'Expected app_variant=partner, got table=%, res=%', v_var, v_res;
        END IF;

        INSERT INTO _p91_results VALUES (1, 'register_device_secure persists app_variant on push_tokens', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p91_results VALUES (1, 'register_device_secure persists app_variant on push_tokens', FALSE, SQLERRM);
    END;

    -- Group 2: Pilot scope flags custom_meals and reservations exist and default OFF
    BEGIN
        v_flags := public.get_feature_flags('dev_p91');
        IF COALESCE((v_flags->'custom_meals'->>'active')::BOOLEAN, TRUE) IS NOT FALSE THEN
            RAISE EXCEPTION 'Expected custom_meals default inactive, got %', v_flags->'custom_meals';
        END IF;
        IF COALESCE((v_flags->'reservations'->>'active')::BOOLEAN, TRUE) IS NOT FALSE THEN
            RAISE EXCEPTION 'Expected reservations default inactive, got %', v_flags->'reservations';
        END IF;

        INSERT INTO _p91_results VALUES (2, 'Pilot scope flags custom_meals and reservations default OFF', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p91_results VALUES (2, 'Pilot scope flags custom_meals and reservations default OFF', FALSE, SQLERRM);
    END;

    FOR v_rec IN SELECT * FROM _p91_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: %', v_rec.grp, v_rec.name;
        ELSE
            v_failed := v_failed + 1;
            RAISE NOTICE 'FAIL [%]: % -- %', v_rec.grp, v_rec.name, v_rec.detail;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P9-1 SQL tests failed: % group(s)', v_failed;
    END IF;
END $$;

ROLLBACK;
