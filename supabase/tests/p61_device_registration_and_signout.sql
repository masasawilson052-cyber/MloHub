\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P6-1 SQL Test Pack: Device Registration, Account Switch & Sign-Out Cleanup
--
-- Authoritative Enum & CHECK Reference (Rule I):
--   user_role_enum        : CUSTOMER, RESTAURANT_OWNER, RESTAURANT_STAFF, ADMIN, ...
--   push_tokens.platform  : CHECK (platform IN ('android', 'ios'))
--   push_devices.platform : CHECK (platform IN ('ios', 'android', 'web', 'unknown'))
-- ============================================================================

CREATE TEMP TABLE _p61_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_user_a   UUID := '11111111-6100-6100-8500-000000000001';
    v_user_b   UUID := '11111111-6100-6100-8500-000000000002';
    v_tok_1    VARCHAR(255) := 'ExponentPushToken[p61_device_token_001]';
    v_fp_1     VARCHAR(100) := 'fp_p61_phone_001';

    v_cnt      INTEGER;
    v_lang     TEXT;
    v_blocked  BOOLEAN;
    v_rec      RECORD;
    v_failed   INTEGER := 0;
BEGIN
    -- ========================================================================
    -- 0. Fixtures (Rule H, I & N)
    -- ========================================================================
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_user_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@p61.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P61 User A","phone":"+255712610001"}'::jsonb),
            (v_user_b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@p61.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P61 User B","phone":"+255712610002"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status, language)
        VALUES
            (v_user_a, 'a@p61.test', 'P61 User A', '+255712610001', TRUE, 'CUSTOMER', ARRAY['CUSTOMER'::public.user_role_enum], 'ACTIVE', 'sw'),
            (v_user_b, 'b@p61.test', 'P61 User B', '+255712610002', TRUE, 'CUSTOMER', ARRAY['CUSTOMER'::public.user_role_enum], 'ACTIVE', 'en')
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            email = EXCLUDED.email,
            phone = EXCLUDED.phone,
            is_phone_verified = EXCLUDED.is_phone_verified,
            role = EXCLUDED.role,
            roles = EXCLUDED.roles,
            status = 'ACTIVE',
            language = EXCLUDED.language;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- ========================================================================
    -- Group 1: Anon refused + register_device_secure preserves profiles.language
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE anon;
        v_blocked := FALSE;
        BEGIN
            PERFORM public.register_device_secure(p_token => v_tok_1, p_platform => 'android');
        EXCEPTION WHEN OTHERS THEN
            v_blocked := TRUE;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Expected anon to be refused register_device_secure'; END IF;

        RESET ROLE;
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);

        -- Register with p_locale => 'en' while user A profile language is 'sw' -> must remain 'sw'
        PERFORM public.register_device_secure(
            p_token => v_tok_1,
            p_platform => 'android',
            p_device_fingerprint => v_fp_1,
            p_device_model => 'Tecno Spark',
            p_app_version => '1.0.0',
            p_os_version => '14',
            p_locale => 'en'
        );

        RESET ROLE;
        SELECT language INTO v_lang FROM public.profiles WHERE id = v_user_a;
        IF v_lang <> 'sw' THEN RAISE EXCEPTION 'register_device_secure must not overwrite profiles.language (got %)', v_lang; END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.push_device_tokens WHERE token = v_tok_1;
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'push_device_tokens must not be written by register_device_secure'; END IF;

        INSERT INTO _p61_results VALUES (1, 'Anon refused, profiles.language preserved & no push_device_tokens', TRUE, 'all checks passed');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p61_results VALUES (1, 'Anon refused, profiles.language preserved & no push_device_tokens', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 2: Sign-out deactivate_device_secure + account switch moves token
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        PERFORM public.deactivate_device_secure(p_token => v_tok_1, p_device_fingerprint => v_fp_1);

        RESET ROLE;
        SELECT COUNT(*) INTO v_cnt FROM public.push_tokens WHERE user_id = v_user_a AND revoked_at IS NULL;
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'Expected 0 active push_tokens for User A after sign-out, got %', v_cnt; END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.push_devices WHERE user_id = v_user_a AND device_fingerprint = v_fp_1 AND is_active = TRUE;
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'Expected push_devices.is_active = FALSE for User A after sign-out'; END IF;

        -- User B signs in on same device -> token moves to B and is active
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user_b, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        PERFORM public.register_device_secure(
            p_token => v_tok_1,
            p_platform => 'android',
            p_device_fingerprint => v_fp_1,
            p_device_model => 'Tecno Spark'
        );

        RESET ROLE;
        SELECT COUNT(*) INTO v_cnt FROM public.push_tokens WHERE user_id = v_user_b AND expo_token = v_tok_1 AND revoked_at IS NULL;
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected active push_token for User B, got %', v_cnt; END IF;

        -- Even if B did NOT deactivate (offline sign-out simulation), A re-registering moves token back to A
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        PERFORM public.register_device_secure(p_token => v_tok_1, p_platform => 'android', p_device_fingerprint => v_fp_1);

        RESET ROLE;
        SELECT COUNT(*) INTO v_cnt FROM public.push_tokens WHERE user_id = v_user_b AND revoked_at IS NULL;
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'Expected User B to have 0 active tokens once A re-registered on same device'; END IF;

        INSERT INTO _p61_results VALUES (2, 'Sign-out cleanup & account switch token transfer', TRUE, 'A revoked, B active, offline move verified');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p61_results VALUES (2, 'Sign-out cleanup & account switch token transfer', FALSE, SQLERRM);
    END;

    FOR v_rec IN SELECT * FROM _p61_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        ELSE
            v_failed := v_failed + 1;
            RAISE NOTICE 'FAIL [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P6-1 SQL test suite failed (% group(s) failed).', v_failed;
    END IF;
END $$;

ROLLBACK;
