-- ============================================================================
-- P9-6 SQL Test Pack: Public Account Deletion & Restaurant Deletion Request
-- ============================================================================

BEGIN;

CREATE TEMP TABLE _p96_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_cust   UUID := '11111111-9600-9600-9600-000000000001';
    v_owner  UUID := '11111111-9600-9600-9600-000000000002';
    v_rest   VARCHAR(80) := 'rest_p96_main';
    v_res    JSONB;
    v_cnt    INTEGER;
    v_rec    RECORD;
    v_failed INTEGER := 0;
BEGIN
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    VALUES
        (v_cust,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c1@p96.test',    'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P96 Cust","phone":"+255712960001"}'::jsonb),
        (v_owner, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p96.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P96 Owner","phone":"+255712960002"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
    VALUES
        (v_cust,  'c1@p96.test',    'P96 Cust',  '+255712960001', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
        (v_owner, 'owner@p96.test', 'P96 Owner', '+255712960002', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE')
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name, email = EXCLUDED.email, phone = EXCLUDED.phone,
        is_phone_verified = TRUE, role = EXCLUDED.role, roles = EXCLUDED.roles, status = 'ACTIVE';

    INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status, launched_at)
    VALUES (v_rest, 'P96 Kitchen', 'p96-kitchen', 'Swahili', 'Masaki', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '30 days')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.restaurant_members (id, restaurant_id, user_id, role, is_active, status, permissions)
    VALUES ('mem_p96_owner', v_rest, v_owner, 'OWNER'::public.restaurant_member_role_enum, TRUE, 'ACTIVE', ARRAY['ALL'])
    ON CONFLICT (user_id, restaurant_id) DO NOTHING;

    -- Group 1: Customer delete_my_account_secure('DELETE') anonymises account
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_res := public.delete_my_account_secure('DELETE');
        IF (v_res->>'success')::BOOLEAN IS NOT TRUE THEN
            RAISE EXCEPTION 'Expected customer deletion success, got %', v_res;
        END IF;
        INSERT INTO _p96_results VALUES (1, 'Customer delete_my_account_secure anonymises account', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p96_results VALUES (1, 'Customer delete_my_account_secure anonymises account', FALSE, SQLERRM);
    END;

    -- Group 2: Restaurant submit_restaurant_deletion_request_secure opens a support_cases row
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_res := public.submit_restaurant_deletion_request_secure('P96 Kitchen', '+255712960002', 'Closing branch');
        IF (v_res->>'success')::BOOLEAN IS NOT TRUE THEN
            RAISE EXCEPTION 'Expected restaurant deletion request success, got %', v_res;
        END IF;

        SELECT COUNT(*) INTO v_cnt
        FROM public.support_cases
        WHERE requester_user_id = v_owner
          AND category = 'ACCOUNT_DELETION';
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'Expected 1 ACCOUNT_DELETION support case, got %', v_cnt;
        END IF;

        INSERT INTO _p96_results VALUES (2, 'Restaurant deletion request opens one support case', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p96_results VALUES (2, 'Restaurant deletion request opens one support case', FALSE, SQLERRM);
    END;

    FOR v_rec IN SELECT * FROM _p96_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE '[PASS] Group %: %', v_rec.grp, v_rec.name;
        ELSE
            RAISE NOTICE '[FAIL] Group %: % -> %', v_rec.grp, v_rec.name, v_rec.detail;
            v_failed := v_failed + 1;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'p96_deletion_request failed % group(s)', v_failed;
    END IF;
END $$;

ROLLBACK;
