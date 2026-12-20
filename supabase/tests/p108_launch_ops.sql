-- ============================================================================
-- P10-8 SQL Test Pack: Closed Launch Zone Block, Public Status (No Secrets),
--                      Zone Interest, Support Macros & Launch Metrics
-- ============================================================================

BEGIN;

CREATE TEMP TABLE _p108_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_cust        UUID := '11111111-1080-1080-1080-000000000001';
    v_owner       UUID := '11111111-1080-1080-1080-000000000002';
    v_admin       UUID := '11111111-1080-1080-1080-000000000003';

    v_rest        VARCHAR(80) := 'rest_p108_main';
    v_branch      UUID := '22222222-1080-1080-1080-000000000001';
    v_item        VARCHAR(80) := 'item_p108_1';

    v_res         JSONB;
    v_status_text TEXT;
    v_cnt         INTEGER;
    v_rec         RECORD;
    v_failed      INTEGER := 0;
BEGIN
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    VALUES
        (v_cust,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c1@p108.test',    'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P108 Cust","phone":"+255712108001"}'::jsonb),
        (v_owner, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p108.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P108 Owner","phone":"+255712108002"}'::jsonb),
        (v_admin, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@p108.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P108 Admin","phone":"+255712108003"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
    VALUES
        (v_cust,  'c1@p108.test',    'P108 Cust',  '+255712108001', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
        (v_owner, 'owner@p108.test', 'P108 Owner', '+255712108002', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE'),
        (v_admin, 'admin@p108.test', 'P108 Admin', '+255712108003', TRUE, 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum],      'ACTIVE')
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name, email = EXCLUDED.email, phone = EXCLUDED.phone,
        is_phone_verified = TRUE, role = EXCLUDED.role, roles = EXCLUDED.roles, status = 'ACTIVE';

    INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status, launched_at, cash_approved_by_admin)
    VALUES
        (v_rest, 'P108 Kitchen', 'p108-kitchen', 'Swahili', 'Kigamboni', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '30 days', TRUE)
    ON CONFLICT (id) DO UPDATE SET is_published = TRUE, is_active = TRUE, cash_approved_by_admin = TRUE;

    INSERT INTO public.restaurant_branches (
        id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
        is_active, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled,
        cash_enabled, opening_hours, portal_heartbeat_at
    ) VALUES (
        v_branch, v_rest, 'P108 Kigamboni', 'Kigamboni Ferry', 'Kigamboni', 'Kigamboni', '+255712108020', -6.8240, 39.3150,
        TRUE, 'OPEN', TRUE, TRUE, TRUE, TRUE, '{"mon_fri":"00:00-24:00","sat_sun":"00:00-24:00"}'::jsonb, now()
    ) ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.menu_items (id, restaurant_id, name_en, name_sw, price_tzs, is_available)
    VALUES (v_item, v_rest, 'Samaki Wa Kupaka', 'Samaki Wa Kupaka', 8000, TRUE)
    ON CONFLICT (id) DO UPDATE SET price_tzs = 8000, is_available = TRUE;

    -- Group 1: Closed launch zone blocks orders with LAUNCH_ZONE_CLOSED; opening allows it
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin::TEXT, 'role', 'authenticated', 'aal', 'aal2')::TEXT, TRUE);
        PERFORM public.admin_set_launch_zone_secure('Kigamboni', FALSE, 'Dar es Salaam');

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        BEGIN
            PERFORM public.create_order_secure(
                p_branch_id => v_branch,
                p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
                p_fulfillment_type => 'Takeaway',
                p_delivery_address => 'Kigamboni Ferry',
                p_payment_method => 'M_PESA'::public.payment_method_enum
            );
            RAISE EXCEPTION 'Expected LAUNCH_ZONE_CLOSED';
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT LIKE '%LAUNCH_ZONE_CLOSED%' THEN
                RAISE EXCEPTION 'Unexpected closed-zone error: %', SQLERRM;
            END IF;
        END;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin::TEXT, 'role', 'authenticated', 'aal', 'aal2')::TEXT, TRUE);
        PERFORM public.admin_set_launch_zone_secure('Kigamboni', TRUE, 'Dar es Salaam');

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_res := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_delivery_address => 'Kigamboni Ferry',
            p_payment_method => 'M_PESA'::public.payment_method_enum
        );
        IF (v_res->>'success')::BOOLEAN IS NOT TRUE THEN
            RAISE EXCEPTION 'Expected open-zone order to succeed: %', v_res;
        END IF;

        INSERT INTO _p108_results VALUES (1, 'Closed launch zone blocked with LAUNCH_ZONE_CLOSED and allowed once opened', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p108_results VALUES (1, 'Closed launch zone blocked with LAUNCH_ZONE_CLOSED and allowed once opened', FALSE, SQLERRM);
    END;

    -- Group 2: Public status summary works for anon and exposes no secret fields
    BEGIN
        SET LOCAL ROLE anon;
        v_res := public.get_public_status_summary();
        RESET ROLE;
        v_status_text := lower(v_res::TEXT);
        IF v_status_text LIKE '%secret%' OR v_status_text LIKE '%password%' OR v_status_text LIKE '%token%' OR v_status_text LIKE '%opened_by%' OR v_status_text LIKE '%email%' THEN
            RAISE EXCEPTION 'Public status leaked sensitive key: %', v_res;
        END IF;
        IF v_res->>'overall_status' IS NULL THEN
            RAISE EXCEPTION 'Missing overall_status: %', v_res;
        END IF;

        INSERT INTO _p108_results VALUES (2, 'Public status summary returns status with zero secret fields', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p108_results VALUES (2, 'Public status summary returns status with zero secret fields', FALSE, SQLERRM);
    END;

    -- Group 3: Zone interest capture, 15 support macros, and launch metrics dashboard
    BEGIN
        SET LOCAL ROLE anon;
        v_res := public.record_zone_interest_secure('Mbagala', '+255712108099', NULL, -6.91, 39.27);
        RESET ROLE;
        IF (v_res->>'success')::BOOLEAN IS NOT TRUE THEN
            RAISE EXCEPTION 'Zone interest failed: %', v_res;
        END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.support_macros WHERE is_active = TRUE AND first_response_target_minutes = 5;
        IF v_cnt < 15 THEN
            RAISE EXCEPTION 'Expected >= 15 support macros, got %', v_cnt;
        END IF;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin::TEXT, 'role', 'authenticated', 'aal', 'aal2')::TEXT, TRUE);
        v_res := public.get_admin_launch_metrics_secure(7);
        IF v_res->>'contribution_per_order_tzs' IS NULL OR v_res->>'acceptance_rate_pct' IS NULL THEN
            RAISE EXCEPTION 'Missing launch metrics fields: %', v_res;
        END IF;

        INSERT INTO _p108_results VALUES (3, 'Zone interest, 15 support macros, and launch metrics dashboard work', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p108_results VALUES (3, 'Zone interest, 15 support macros, and launch metrics dashboard work', FALSE, SQLERRM);
    END;

    RAISE NOTICE '--- P10-8 SQL TEST RESULTS ---';
    FOR v_rec IN SELECT * FROM _p108_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE '  [PASS] Group %: %', v_rec.grp, v_rec.name;
        ELSE
            v_failed := v_failed + 1;
            RAISE NOTICE '  [FAIL] Group %: % -- %', v_rec.grp, v_rec.name, v_rec.detail;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P10-8 SQL Test Pack failed (% group(s))', v_failed;
    END IF;
END $$;

ROLLBACK;
