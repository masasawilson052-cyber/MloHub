\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P7-0 SQL Test Pack: Single Order Creation Path & Dead Overload Cleanup
--
-- Authoritative Enum & CHECK Constraint Reference (Rule I):
--   user_role_enum                     : CUSTOMER, RESTAURANT_OWNER, RESTAURANT_STAFF, ADMIN,
--                                        SUPER_ADMIN, FINANCE, OPERATIONS, SUPPORT, MODERATOR,
--                                        ONBOARDING, VIEWER
--   order_status_enum                  : PENDING, ACCEPTED, PREPARING, READY, OUT_FOR_DELIVERY, COMPLETED, CANCELLED
--   payment_status_enum                : PENDING, SUCCESS, FAILED, CANCELLED, REFUNDED, EXPIRED, PENDING_CASH
--   payment_method_enum                : M_PESA, AIRTEL_MONEY, MIXX_BY_YAS, HALOPESA, CARD, CASH, CRDB, NMB
--   restaurant_branches.operational_mode: branch_operational_mode_enum ('OPEN','BUSY','PAUSED','CLOSED')
--   paused_zones.scope                 : CHECK (scope IN ('DELIVERY_INTO_AREA','RESTAURANTS_IN_AREA','BOTH'))
-- ============================================================================

CREATE TEMP TABLE _p70_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_ops        UUID := '11111111-7000-7000-8500-000000000001';
    v_cust       UUID := '11111111-7000-7000-8500-000000000002';
    v_owner      UUID := '11111111-7000-7000-8500-000000000003';

    v_rest_a     VARCHAR(80) := 'rest_p70_sinza';
    v_branch_a   UUID := '22222222-7000-7000-8500-000000000001';
    v_item_a     VARCHAR(80) := 'item_p70_sinza_1';
    v_quote_1    UUID := '33333333-7000-7000-8500-000000000001';
    v_quote_2    UUID := '33333333-7000-7000-8500-000000000002';
    v_city_id    UUID;
    v_area_a     UUID;

    v_res        JSONB;
    v_cnt        INTEGER;
    v_missing    BOOLEAN;
    v_blocked    BOOLEAN;
    v_rec        RECORD;
    v_failed     INTEGER := 0;
BEGIN
    -- ========================================================================
    -- 0. Deterministic Fixtures (Rule H, I & N)
    -- ========================================================================
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_ops,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ops@p70.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P70 Ops","phone":"+255712700001"}'::jsonb),
            (v_cust,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust@p70.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P70 Cust","phone":"+255712700002"}'::jsonb),
            (v_owner, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p70.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P70 Owner","phone":"+255712700003"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
        VALUES
            (v_ops,   'ops@p70.test',   'P70 Ops',   '+255712700001', TRUE, 'OPERATIONS',       ARRAY['OPERATIONS'::public.user_role_enum],       'ACTIVE'),
            (v_cust,  'cust@p70.test',  'P70 Cust',  '+255712700002', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_owner, 'owner@p70.test', 'P70 Owner', '+255712700003', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE')
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            email = EXCLUDED.email,
            phone = EXCLUDED.phone,
            is_phone_verified = EXCLUDED.is_phone_verified,
            role = EXCLUDED.role,
            roles = EXCLUDED.roles,
            status = 'ACTIVE';

        INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status, launched_at)
        VALUES
            (v_rest_a, 'P70 Sinza Kitchen', 'p70-sinza', 'Swahili', 'Sinza', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '30 days')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_branches (
            id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
            is_active, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled,
            opening_hours, portal_heartbeat_at
        ) VALUES
            (v_branch_a, v_rest_a, 'Sinza Main', 'Sinza Kwaremy', 'Sinza', 'Kinondoni', '+255712700020', -6.7790, 39.2250, TRUE, 'OPEN', TRUE, TRUE, TRUE, '{"mon_fri":"00:00-23:59","sat_sun":"00:00-23:59"}'::jsonb, now())
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.branch_delivery_pricing (branch_id, pricing_mode, base_fee_tzs, minimum_fee_tzs, maximum_fee_tzs, max_delivery_distance_meters, configuration_confirmed)
        VALUES (v_branch_a, 'ROUTE_DISTANCE', 2000, 1500, 6000, 15000, TRUE)
        ON CONFLICT (branch_id) DO NOTHING;

        INSERT INTO public.restaurant_members (restaurant_id, user_id, role, is_active, permissions)
        VALUES (v_rest_a, v_owner, 'OWNER', TRUE, ARRAY['ALL'])
        ON CONFLICT DO NOTHING;

        INSERT INTO public.menu_items (id, restaurant_id, name_en, name_sw, price_tzs, is_available, is_archived)
        VALUES (v_item_a, v_rest_a, 'P70 Pilau', 'Pilau P70', 8000, TRUE, FALSE)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.branch_menu_items (branch_id, menu_item_id, price_tzs, is_available)
        VALUES (v_branch_a, v_item_a, 8000, TRUE)
        ON CONFLICT (branch_id, menu_item_id) DO NOTHING;

        SELECT id INTO v_city_id FROM public.service_cities WHERE name = 'Dar es Salaam' LIMIT 1;
        IF v_city_id IS NULL THEN
            INSERT INTO public.service_cities (name, slug, center_lat, center_lng, is_active)
            VALUES ('Dar es Salaam', 'dar-es-salaam', -6.7924, 39.2083, TRUE)
            RETURNING id INTO v_city_id;
        END IF;

        SELECT id INTO v_area_a FROM public.service_areas WHERE name = 'Sinza' LIMIT 1;
        IF v_area_a IS NULL THEN
            INSERT INTO public.service_areas (city_id, name, slug, center_lat, center_lng, radius_km, is_active)
            VALUES (v_city_id, 'Sinza', 'sinza', -6.7790, 39.2250, 3.0, TRUE)
            RETURNING id INTO v_area_a;
        END IF;

        UPDATE public.platform_operational_settings
        SET maintenance_mode = FALSE,
            orders_paused = FALSE
        WHERE id = TRUE;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- ========================================================================
    -- GROUP 1: Old 5-arg and 6-arg create_order_secure overloads are dropped
    -- ========================================================================
    BEGIN
        SELECT COUNT(*) INTO v_cnt
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'create_order_secure';
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'Expected exactly 1 create_order_secure function, found %', v_cnt;
        END IF;

        IF to_regprocedure('public.create_order_secure(uuid,jsonb,character varying,text,text)') IS NOT NULL THEN
            RAISE EXCEPTION 'Legacy 5-arg create_order_secure signature should not exist';
        END IF;

        IF to_regprocedure('public.create_order_secure(uuid,jsonb,character varying,text,text,uuid)') IS NOT NULL THEN
            RAISE EXCEPTION 'Legacy 6-arg create_order_secure signature should not exist';
        END IF;

        -- Unauthenticated old-shape 5-arg positional call resolves to current 10-arg function and hits 401 auth check
        v_missing := FALSE;
        BEGIN
            PERFORM set_config('request.jwt.claims', '{}'::text, true);
            EXECUTE $sql$
                SELECT public.create_order_secure(
                    $1,
                    $2,
                    'Delivery'::VARCHAR,
                    'Sinza'::TEXT,
                    NULL::TEXT
                )
            $sql$ USING v_branch_a, jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a, 'quantity', 1));
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '401%' THEN v_missing := TRUE; END IF;
        END;
        IF NOT v_missing THEN
            RAISE EXCEPTION '5-arg old-shape call should reach current function and raise 401';
        END IF;

        -- Unauthenticated old-shape 6-arg positional call resolves to current 10-arg function and hits 401 auth check
        v_missing := FALSE;
        BEGIN
            PERFORM set_config('request.jwt.claims', '{}'::text, true);
            EXECUTE $sql$
                SELECT public.create_order_secure(
                    $1,
                    $2,
                    'Delivery'::VARCHAR,
                    'Sinza'::TEXT,
                    NULL::TEXT,
                    NULL::UUID
                )
            $sql$ USING v_branch_a, jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a, 'quantity', 1));
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '401%' THEN v_missing := TRUE; END IF;
        END;
        IF NOT v_missing THEN
            RAISE EXCEPTION '6-arg old-shape call should reach current function and raise 401';
        END IF;

        INSERT INTO _p70_results VALUES (1, 'Only one create_order_secure exists; old signatures gone; old-shape calls run the current checks', TRUE, 'pg_proc count = 1');
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p70_results VALUES (1, 'Only one create_order_secure exists; old signatures gone; old-shape calls run the current checks', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 2: Dropped unused overloads/dead RPCs & retained active overloads
    -- ========================================================================
    BEGIN
        -- replace_menu_item_modifiers_secure(UUID, JSONB) must fail with undefined_function
        v_missing := FALSE;
        BEGIN
            EXECUTE $sql$
                SELECT public.replace_menu_item_modifiers_secure($1, '[]'::jsonb)
            $sql$ USING v_branch_a;
        EXCEPTION WHEN undefined_function THEN
            v_missing := TRUE;
        END;
        IF NOT v_missing THEN
            RAISE EXCEPTION 'replace_menu_item_modifiers_secure(UUID, JSONB) should not exist';
        END IF;

        -- Dead functions must have 0 pg_proc rows
        SELECT COUNT(*) INTO v_cnt
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname IN ('get_ranked_restaurants_with_new_boost', 'prepare_reorder_secure');
        IF v_cnt <> 0 THEN
            RAISE EXCEPTION 'Expected 0 rows for dead RPCs, got %', v_cnt;
        END IF;

        -- 0-arg is_admin() must have 0 rows, while 1-arg is_admin(uuid) remains
        SELECT COUNT(*) INTO v_cnt
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'is_admin' AND p.pronargs = 0;
        IF v_cnt <> 0 THEN RAISE EXCEPTION '0-arg is_admin() should be dropped'; END IF;

        SELECT COUNT(*) INTO v_cnt
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'is_admin' AND p.pronargs = 1;
        IF v_cnt <> 1 THEN RAISE EXCEPTION '1-arg is_admin(UUID) should be retained'; END IF;

        -- Kept overloads: is_restaurant_member (2), is_branch_open_at (2), get_platform_service_fee (2)
        SELECT COUNT(*) INTO v_cnt
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'is_restaurant_member';
        IF v_cnt <> 2 THEN RAISE EXCEPTION 'Expected 2 is_restaurant_member overloads, got %', v_cnt; END IF;

        SELECT COUNT(*) INTO v_cnt
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'is_branch_open_at';
        IF v_cnt <> 2 THEN RAISE EXCEPTION 'Expected 2 is_branch_open_at overloads, got %', v_cnt; END IF;

        SELECT COUNT(*) INTO v_cnt
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'get_platform_service_fee';
        IF v_cnt <> 2 THEN RAISE EXCEPTION 'Expected 2 get_platform_service_fee overloads, got %', v_cnt; END IF;

        INSERT INTO _p70_results VALUES (2, 'Dead RPCs & unused overloads dropped; active overloads retained', TRUE, 'All pg_proc checks passed');
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p70_results VALUES (2, 'Dead RPCs & unused overloads dropped; active overloads retained', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 3: 9-arg create_order_secure enforces ZONE_ORDERS_PAUSED & positive control
    -- ========================================================================
    BEGIN
        INSERT INTO public.delivery_quotes (
            id, user_id, branch_id,
            pickup_latitude, pickup_longitude,
            destination_latitude, destination_longitude,
            distance_meters, duration_seconds, delivery_fee_tzs, expires_at
        ) VALUES (
            v_quote_1, v_cust, v_branch_a,
            -6.7790, 39.2250,
            -6.7790, 39.2250, 1000, 600, 2000, now() + INTERVAL '15 minutes'
        );

        -- Pause Sinza zone for DELIVERY_INTO_AREA
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.pause_service_zone_secure(
            p_service_area_id => v_area_a,
            p_scope => 'DELIVERY_INTO_AREA',
            p_reason => 'P70 pause verification'
        );
        RESET ROLE;

        -- Refusal under zone pause
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.create_order_secure(
                p_branch_id => v_branch_a,
                p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a, 'quantity', 1)),
                p_fulfillment_type => 'Delivery',
                p_delivery_address => 'Sinza Kwaremy',
                p_delivery_quote_id => v_quote_1,
                p_idempotency_key => 'p70_paused_1',
                p_payment_method => 'M_PESA'::public.payment_method_enum
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%ZONE_ORDERS_PAUSED%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN
            RAISE EXCEPTION 'Expected 409 ZONE_ORDERS_PAUSED from 9-arg create_order_secure';
        END IF;

        -- End pause -> positive control succeeds with fresh quote & idempotency key
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.resume_service_zone_secure(
            p_service_area_id => v_area_a,
            p_note => 'P70 resume positive control'
        );
        RESET ROLE;

        INSERT INTO public.delivery_quotes (
            id, user_id, branch_id,
            pickup_latitude, pickup_longitude,
            destination_latitude, destination_longitude,
            distance_meters, duration_seconds, delivery_fee_tzs, expires_at
        ) VALUES (
            v_quote_2, v_cust, v_branch_a,
            -6.7790, 39.2250,
            -6.7790, 39.2250, 1000, 600, 2000, now() + INTERVAL '15 minutes'
        );

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        SELECT public.create_order_secure(
            p_branch_id => v_branch_a,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a, 'quantity', 1)),
            p_fulfillment_type => 'Delivery',
            p_delivery_address => 'Sinza Kwaremy',
            p_delivery_quote_id => v_quote_2,
            p_idempotency_key => 'p70_resumed_1',
            p_payment_method => 'M_PESA'::public.payment_method_enum
        ) INTO v_res;
        RESET ROLE;

        IF NULLIF(COALESCE(v_res->>'order_id', ''), '') IS NULL THEN
            RAISE EXCEPTION 'Positive control 9-arg create_order_secure failed after resume: %', v_res;
        END IF;

        INSERT INTO _p70_results VALUES (3, '9-arg create_order_secure returns ZONE_ORDERS_PAUSED while paused and succeeds after resume', TRUE, 'order_id=' || (v_res->>'order_id'));
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p70_results VALUES (3, '9-arg create_order_secure returns ZONE_ORDERS_PAUSED while paused and succeeds after resume', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Print summary and fail transaction if any group failed
    -- ========================================================================
    FOR v_rec IN SELECT * FROM _p70_results ORDER BY grp LOOP
        RAISE NOTICE '% [%]: % — %',
            CASE WHEN v_rec.passed THEN 'PASS' ELSE 'FAIL' END,
            v_rec.grp,
            v_rec.name,
            COALESCE(v_rec.detail, '');
        IF NOT v_rec.passed THEN
            v_failed := v_failed + 1;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION '% P7-0 test group(s) failed', v_failed;
    END IF;
END $$;

ROLLBACK;
