-- ============================================================================
-- P10-6 SQL Test Pack: Value Meals (server-enforced price cap, lane)
-- ============================================================================

BEGIN;

CREATE TEMP TABLE _p106_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_cust1       UUID := '11111111-1060-1060-1060-000000000001';
    v_cust2       UUID := '11111111-1060-1060-1060-000000000002';
    v_owner       UUID := '11111111-1060-1060-1060-000000000003';
    v_admin       UUID := '11111111-1060-1060-1060-000000000004';

    v_rest        VARCHAR(80) := 'rest_p106_main';
    v_branch      UUID := '22222222-1060-1060-1060-000000000001';
    v_item_cheap  VARCHAR(80) := 'item_p106_cheap';
    v_item_pricey VARCHAR(80) := 'item_p106_pricey';


    v_res         JSONB;
    v_res2        JSONB;
    v_rec         RECORD;
    v_cnt         INTEGER;
    v_failed      INTEGER := 0;
BEGIN
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    VALUES
        (v_cust1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c1@p106.test',    'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P106 Cust1","phone":"+255712106001"}'::jsonb),
        (v_cust2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c2@p106.test',    'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P106 Cust2","phone":"+255712106002"}'::jsonb),
        (v_owner, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p106.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P106 Owner","phone":"+255712106003"}'::jsonb),
        (v_admin, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@p106.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P106 Admin","phone":"+255712106004"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
    VALUES
        (v_cust1, 'c1@p106.test',    'P106 Cust1', '+255712106001', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
        (v_cust2, 'c2@p106.test',    'P106 Cust2', '+255712106002', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
        (v_owner, 'owner@p106.test', 'P106 Owner', '+255712106003', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE'),
        (v_admin, 'admin@p106.test', 'P106 Admin', '+255712106004', TRUE, 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum],      'ACTIVE')
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name, email = EXCLUDED.email, phone = EXCLUDED.phone,
        is_phone_verified = TRUE, role = EXCLUDED.role, roles = EXCLUDED.roles, status = 'ACTIVE';

    INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status, launched_at, cash_approved_by_admin)
    VALUES
        (v_rest, 'P106 Kitchen', 'p106-kitchen', 'Swahili', 'Posta', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '60 days', TRUE)
    ON CONFLICT (id) DO UPDATE SET cash_approved_by_admin = TRUE, is_published = TRUE, is_active = TRUE;

    INSERT INTO public.restaurant_members (restaurant_id, user_id, role, status, is_active)
    VALUES (v_rest, v_owner, 'OWNER', 'ACTIVE', TRUE)
    ON CONFLICT DO NOTHING;

    INSERT INTO public.restaurant_branches (
        id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
        is_active, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled,
        cash_enabled, opening_hours, portal_heartbeat_at
    ) VALUES (
        v_branch, v_rest, 'P106 Posta Branch', 'Posta', 'Kivukoni', 'Ilala', '+255712106020', -6.8160, 39.2890,
        TRUE, 'OPEN', TRUE, TRUE, TRUE, TRUE, '{"mon_fri":"00:00-24:00","sat_sun":"00:00-24:00"}'::jsonb, now()
    ) ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.menu_items (id, restaurant_id, name_en, name_sw, price_tzs, is_available)
    VALUES
        (v_item_cheap,  v_rest, 'Wali Maharage Set', 'Wali Maharage Set', 5500,  TRUE),
        (v_item_pricey, v_rest, 'Nyama Choma Platter', 'Nyama Choma Platter', 15000, TRUE)
    ON CONFLICT (id) DO UPDATE SET price_tzs = EXCLUDED.price_tzs, is_available = TRUE;

    -- Group 1: Value meal above cap rejected; under cap accepted & appears in lane
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::TEXT, 'role', 'authenticated')::TEXT, TRUE);

        BEGIN
            PERFORM public.set_menu_item_value_meal_secure(v_item_pricey, TRUE, 'Set', 'Set');
            RAISE EXCEPTION 'Expected value meal above cap to fail';
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT LIKE '%VALUE_MEAL_PRICE_EXCEEDS_CAP%' THEN
                RAISE EXCEPTION 'Unexpected error for over-cap value meal: %', SQLERRM;
            END IF;
        END;

        v_res := public.set_menu_item_value_meal_secure(v_item_cheap, TRUE, 'Rice, beans & juice', 'Wali, maharage na juisi');
        IF (v_res->>'is_value_meal')::BOOLEAN IS NOT TRUE THEN
            RAISE EXCEPTION 'Expected cheap meal to be marked as value meal: %', v_res;
        END IF;

        v_res2 := public.get_public_value_meals_lane(-6.8160, 39.2890, 'DELIVERY', 12);
        IF NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(v_res2->'items') x
            WHERE x->>'menu_item_id' = v_item_cheap
        ) THEN
            RAISE EXCEPTION 'Expected cheap value meal in get_public_value_meals_lane: %', v_res2;
        END IF;

        -- Guests (anon) must see the lane too; they cannot read platform settings directly.
        SET LOCAL ROLE anon;
        v_res2 := public.get_public_value_meals_lane(-6.8160, 39.2890, 'DELIVERY', 12);
        RESET ROLE;
        IF (v_res2->>'max_price_tzs')::INTEGER IS DISTINCT FROM 6000 OR NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(v_res2->'items') x WHERE x->>'menu_item_id' = v_item_cheap
        ) THEN
            RAISE EXCEPTION 'Guest lane missing cap or item: %', v_res2;
        END IF;

        INSERT INTO _p106_results VALUES (1, 'Value meal cap rejects >6000; lane lists it for customers and guests', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p106_results VALUES (1, 'Value meal cap rejects >6000; lane lists it for customers and guests', FALSE, SQLERRM);
    END;

    -- Group 2: raising a value meal's price above the cap is refused by the trigger
    BEGIN
        BEGIN
            UPDATE public.menu_items SET price_tzs = 7000 WHERE id = v_item_cheap;
            RAISE EXCEPTION 'Expected price above cap to fail';
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT LIKE '%VALUE_MEAL_PRICE_EXCEEDS_CAP%' THEN
                RAISE EXCEPTION 'Unexpected error for over-cap price: %', SQLERRM;
            END IF;
        END;
        IF (SELECT price_tzs FROM public.menu_items WHERE id = v_item_cheap) <> 5500 THEN
            RAISE EXCEPTION 'Price changed despite the cap';
        END IF;
        INSERT INTO _p106_results VALUES (2, 'Value meal price cannot be raised above the cap', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p106_results VALUES (2, 'Value meal price cannot be raised above the cap', FALSE, SQLERRM);
    END;

    -- Group 3: a customer cannot mark another restaurant's item as a value meal; pickup lane respects pickup_enabled
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust1::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        BEGIN
            PERFORM public.set_menu_item_value_meal_secure(v_item_cheap, FALSE, NULL, NULL);
            RAISE EXCEPTION 'Expected non-member change to fail';
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT LIKE '%403%' THEN
                RAISE EXCEPTION 'Unexpected error for non-member: %', SQLERRM;
            END IF;
        END;

        UPDATE public.restaurant_branches SET pickup_enabled = FALSE WHERE id = v_branch;
        v_res2 := public.get_public_value_meals_lane(-6.8160, 39.2890, 'PICKUP', 12);
        IF EXISTS (
            SELECT 1 FROM jsonb_array_elements(v_res2->'items') x
            WHERE x->>'menu_item_id' = v_item_cheap
        ) THEN
            RAISE EXCEPTION 'Pickup lane listed a branch with pickup disabled: %', v_res2;
        END IF;
        UPDATE public.restaurant_branches SET pickup_enabled = TRUE WHERE id = v_branch;

        INSERT INTO _p106_results VALUES (3, 'Only members change value meals; lane respects service mode', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p106_results VALUES (3, 'Only members change value meals; lane respects service mode', FALSE, SQLERRM);
    END;

    RAISE NOTICE '--- P10-6 SQL TEST RESULTS ---';
    FOR v_rec IN SELECT * FROM _p106_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE '  [PASS] Group %: %', v_rec.grp, v_rec.name;
        ELSE
            v_failed := v_failed + 1;
            RAISE NOTICE '  [FAIL] Group %: % -- %', v_rec.grp, v_rec.name, v_rec.detail;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P10-6 SQL Test Pack failed (% group(s))', v_failed;
    END IF;
END $$;

ROLLBACK;
