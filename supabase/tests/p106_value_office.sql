-- ============================================================================
-- P10-6 SQL Test Pack: Value Meals, Office Lunch Group Orders, Company Billing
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

    v_site_id     UUID;
    v_group_open  UUID;
    v_group_past  UUID;
    v_company_id  UUID;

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

    INSERT INTO public.menu_items (id, restaurant_id, item_name, item_name_sw, category, price_tzs, is_available)
    VALUES
        (v_item_cheap,  v_rest, 'Wali Maharage Set', 'Wali Maharage Set', 'Value Meals', 5500,  TRUE),
        (v_item_pricey, v_rest, 'Nyama Choma Platter', 'Nyama Choma Platter', 'Mains',    15000, TRUE)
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

        v_res2 := public.get_value_meals_lane(-6.8160, 39.2890, 'DELIVERY', 12);
        IF NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(v_res2->'items') x
            WHERE x->>'menu_item_id' = v_item_cheap
        ) THEN
            RAISE EXCEPTION 'Expected cheap value meal in get_value_meals_lane: %', v_res2;
        END IF;

        INSERT INTO _p106_results VALUES (1, 'Value meal cap rejects >6000 and allows <=6000 in lane', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p106_results VALUES (1, 'Value meal cap rejects >6000 and allows <=6000 in lane', FALSE, SQLERRM);
    END;

    -- Group 2: Two users join one office group order; equal fee share; restaurant sees one ticket
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        INSERT INTO public.office_sites (name, area_label, address, latitude, longitude, delivery_window_label)
        VALUES ('PPF Tower', 'Posta', 'Ohio St, Posta', -6.8150, 39.2880, '12:30 - 13:30 EAT')
        RETURNING id INTO v_site_id;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust1::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_res := public.create_office_group_order_secure(
            v_site_id, v_branch, now() + INTERVAL '2 hours', now() + INTERVAL '3 hours', 4000, 'Posta Lunch'
        );
        v_group_open := (v_res->>'group_order_id')::UUID;

        v_res := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_cheap, 'quantity', 1)),
            p_fulfillment_type => 'Pickup',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_office_group_order_id => v_group_open
        );

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust2::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_res2 := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_cheap, 'quantity', 2)),
            p_fulfillment_type => 'Pickup',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_office_group_order_id => v_group_open
        );

        IF (v_res2->>'delivery_fee_tzs')::INTEGER <> 2000 THEN
            RAISE EXCEPTION 'Expected shared delivery fee 2000 for 2 members, got %', v_res2->>'delivery_fee_tzs';
        END IF;

        -- Summary only shows caller's own orders (1 order for cust2)
        v_res := public.get_office_group_summary_secure(v_group_open);
        IF (v_res->>'member_count')::INTEGER <> 2 OR jsonb_array_length(v_res->'my_orders') <> 1 THEN
            RAISE EXCEPTION 'Expected member_count=2 and 1 own order in summary: %', v_res;
        END IF;

        -- Restaurant sees ONE grouped ticket with total quantity 3
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_res := public.get_restaurant_office_group_tickets_secure(v_rest);
        IF jsonb_array_length(v_res) <> 1 OR (v_res->0->>'member_orders_count')::INTEGER <> 2 OR (v_res->0->'aggregated_items'->0->>'total_quantity')::INTEGER <> 3 THEN
            RAISE EXCEPTION 'Expected 1 grouped ticket with 2 orders and qty 3: %', v_res;
        END IF;

        INSERT INTO _p106_results VALUES (2, 'Two users join one group order -> equal delivery fee & 1 restaurant ticket', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p106_results VALUES (2, 'Two users join one group order -> equal delivery fee & 1 restaurant ticket', FALSE, SQLERRM);
    END;

    -- Group 3: Cutoff passes -> joining fails with OFFICE_GROUP_CUTOFF_PASSED
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust1::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        INSERT INTO public.office_group_orders (office_site_id, restaurant_id, branch_id, cutoff_at, delivery_at, total_delivery_fee_tzs, status)
        VALUES (v_site_id, v_rest, v_branch, now() - INTERVAL '10 minutes', now() + INTERVAL '1 hour', 3000, 'OPEN')
        RETURNING id INTO v_group_past;

        BEGIN
            PERFORM public.create_order_secure(
                p_branch_id => v_branch,
                p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_cheap, 'quantity', 1)),
                p_fulfillment_type => 'Pickup',
                p_payment_method => 'M_PESA'::public.payment_method_enum,
                p_office_group_order_id => v_group_past
            );
            RAISE EXCEPTION 'Expected cutoff error';
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT LIKE '%OFFICE_GROUP_CUTOFF_PASSED%' THEN
                RAISE EXCEPTION 'Unexpected cutoff error: %', SQLERRM;
            END IF;
        END;

        INSERT INTO _p106_results VALUES (3, 'Past cutoff refuses joining with OFFICE_GROUP_CUTOFF_PASSED', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p106_results VALUES (3, 'Past cutoff refuses joining with OFFICE_GROUP_CUTOFF_PASSED', FALSE, SQLERRM);
    END;

    -- Group 4: Company accounts, admin approval, company billing & monthly limit block
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust1::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_res := public.create_company_account_secure('Kariakoo Logistics Ltd', '100-200-300', 'accounts@kl.co.tz', 10000);
        v_company_id := (v_res->>'company_id')::UUID;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        PERFORM public.admin_approve_company_secure(v_company_id, TRUE, 10000);

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust1::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        -- Order 1: 5500 + service fee (<= 10000) succeeds
        v_res := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_cheap, 'quantity', 1)),
            p_fulfillment_type => 'Pickup',
            p_payment_method => 'COMPANY_BILLING'::public.payment_method_enum,
            p_company_id => v_company_id
        );
        IF (v_res->>'payment_method') <> 'COMPANY_BILLING' THEN
            RAISE EXCEPTION 'Expected COMPANY_BILLING order: %', v_res;
        END IF;

        -- Order 2: 15000 exceeds remaining monthly limit -> blocked
        BEGIN
            PERFORM public.create_order_secure(
                p_branch_id => v_branch,
                p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_pricey, 'quantity', 1)),
                p_fulfillment_type => 'Pickup',
                p_payment_method => 'COMPANY_BILLING'::public.payment_method_enum,
                p_company_id => v_company_id
            );
            RAISE EXCEPTION 'Expected COMPANY_MONTHLY_LIMIT_EXCEEDED';
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT LIKE '%COMPANY_MONTHLY_LIMIT_EXCEEDED%' THEN
                RAISE EXCEPTION 'Unexpected company limit error: %', SQLERRM;
            END IF;
        END;

        v_res2 := public.get_company_statement_secure(v_company_id, NULL);
        IF (v_res2->>'total_orders')::INTEGER <> 1 THEN
            RAISE EXCEPTION 'Expected 1 order in company statement: %', v_res2;
        END IF;

        INSERT INTO _p106_results VALUES (4, 'Company billing works when approved and blocks over-spend', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p106_results VALUES (4, 'Company billing works when approved and blocks over-spend', FALSE, SQLERRM);
    END;

    RAISE NOTICE '--- P10-6 SQL TEST RESULTS ---';
    FOR v_rec IN SELECT * FROM _p106_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE '  [PASS] Group %: %', v_rec.grp, v_rec.name;
        ELSE
            RAISE NOTICE '  [FAIL] Group %: % -- %', v_rec.grp, v_rec.name, v_rec.detail;
            v_failed := v_failed + 1;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P10-6 SQL Test Pack failed (% group(s))', v_failed;
    END IF;
END $$;

ROLLBACK;
