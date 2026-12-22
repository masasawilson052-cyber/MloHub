-- ============================================================================
-- UI-18 SQL TESTS: Saved Payment Numbers, Favourite Dishes, Safer Delete
-- ============================================================================
BEGIN;

CREATE TEMP TABLE _ui18_results (
    grp TEXT,
    status TEXT
);

DO $$
DECLARE
    v_cust1  UUID := '11111111-1800-1800-1800-000000000001';
    v_cust2  UUID := '11111111-1800-1800-1800-000000000002';
    v_owner  UUID := '11111111-1800-1800-1800-000000000003';
    v_rest1  VARCHAR(80) := 'rest-ui18-visible';
    v_rest2  VARCHAR(80) := 'rest-ui18-hidden';
    v_branch UUID := '22222222-1800-1800-1800-000000000001';
    v_dish1  VARCHAR(80) := 'dish-ui18-1';
    v_dish2  VARCHAR(80) := 'dish-ui18-2';
    v_dish_h VARCHAR(80) := 'dish-ui18-hidden';
    v_ord1   VARCHAR(80) := 'ord-ui18-1';
    v_ord2   VARCHAR(80) := 'ord-ui18-2';
    v_pay1   VARCHAR(80) := 'pay-ui18-1';
    v_pay2   VARCHAR(80) := 'pay-ui18-2';
    v_ref1   UUID := '33333333-1800-1800-1800-000000000001';
    v_res    JSONB;
    v_id1    UUID;
    v_id2    UUID;
    v_err    TEXT;
    v_cnt    INTEGER;
BEGIN
    -- Fixture setup
    INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data, aud, role, created_at, updated_at)
    VALUES
        (v_cust1, 'ui18c1@test.local', '{}'::jsonb, '{}'::jsonb, 'authenticated', 'authenticated', now(), now()),
        (v_cust2, 'ui18c2@test.local', '{}'::jsonb, '{}'::jsonb, 'authenticated', 'authenticated', now(), now()),
        (v_owner, 'ui18own@test.local', '{}'::jsonb, '{}'::jsonb, 'authenticated', 'authenticated', now(), now())
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, full_name, phone, role, language, is_phone_verified)
    VALUES
        (v_cust1, 'UI18 Cust1', '+255754180001', 'CUSTOMER'::public.user_role_enum, 'en', TRUE),
        (v_cust2, 'UI18 Cust2', '+255754180002', 'CUSTOMER'::public.user_role_enum, 'sw', TRUE),
        (v_owner, 'UI18 Owner', '+255754180003', 'RESTAURANT_OWNER'::public.user_role_enum, 'en', TRUE)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status, launched_at, cash_approved_by_admin)
    VALUES
        (v_rest1, 'UI18 Kitchen', 'ui18-kitchen', 'Swahili', 'Sinza', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '10 days', TRUE),
        (v_rest2, 'UI18 Hidden', 'ui18-hidden', 'Swahili', 'Sinza', v_owner, TRUE, FALSE, TRUE, FALSE, 'VERIFIED', 'PUBLISHED', NULL, TRUE)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.restaurant_branches (id, restaurant_id, name, ward, district, address, phone, latitude, longitude, is_active, operational_mode, delivery_enabled, pickup_enabled, base_prep_minutes, busy_delay_minutes)
    VALUES (v_branch, v_rest1, 'Main', 'Sinza', 'Kinondoni', 'Sinza Mori', '+255712180011', -6.7700, 39.2400, TRUE, 'OPEN', TRUE, TRUE, 20, 0)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.menu_items (id, restaurant_id, name_en, name_sw, price_tzs, is_available, is_archived)
    VALUES
        (v_dish1, v_rest1, 'Pilau', 'Pilau', 12000, TRUE, FALSE),
        (v_dish2, v_rest1, 'Mishkaki', 'Mishkaki', 8000, TRUE, FALSE),
        (v_dish_h, v_rest2, 'Hidden Dish', 'Chakula', 5000, TRUE, FALSE)
    ON CONFLICT (id) DO NOTHING;

    -- Group 1: Anon & cross-user isolation on payment numbers
    BEGIN
        PERFORM set_config('request.jwt.claims', '', true);
        BEGIN
            PERFORM public.get_my_payment_numbers();
            RAISE EXCEPTION 'Expected 401 for anon';
        EXCEPTION WHEN OTHERS THEN
            v_err := SQLERRM;
            IF v_err NOT LIKE '401%' THEN RAISE EXCEPTION 'Expected 401, got %', v_err; END IF;
        END;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust1::text, 'role', 'authenticated')::text, true);
        v_res := public.add_my_payment_number('M_PESA', '0754180001', FALSE);
        v_id1 := (v_res->>'id')::UUID;
        IF (v_res->>'msisdn') <> '+255754180001' OR NOT (v_res->>'is_default')::BOOLEAN THEN
            RAISE EXCEPTION 'First number should normalize and auto-default: %', v_res;
        END IF;

        -- Duplicate add is idempotent
        v_res := public.add_my_payment_number('M_PESA', '+255754180001', FALSE);
        IF (v_res->>'id')::UUID <> v_id1 THEN
            RAISE EXCEPTION 'Duplicate add should return existing row: %', v_res;
        END IF;

        -- Invalid MSISDN rejected
        BEGIN
            PERFORM public.add_my_payment_number('M_PESA', '12345', FALSE);
            RAISE EXCEPTION 'Expected INVALID_MSISDN';
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT LIKE '%INVALID_MSISDN%' THEN RAISE EXCEPTION 'Unexpected err: %', SQLERRM; END IF;
        END;

        -- Cross-user isolation
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust2::text, 'role', 'authenticated')::text, true);
        IF jsonb_array_length(public.get_my_payment_numbers()) <> 0 THEN
            RAISE EXCEPTION 'Cust2 must not see Cust1 numbers';
        END IF;
        BEGIN
            PERFORM public.set_default_payment_number(v_id1);
            RAISE EXCEPTION 'Expected 404 for cross-user set_default';
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT LIKE '%PAYMENT_NUMBER_NOT_FOUND%' THEN RAISE EXCEPTION 'Unexpected err: %', SQLERRM; END IF;
        END;

        INSERT INTO _ui18_results VALUES ('Group 1: Payment numbers auth, normalization, idempotency, isolation', 'PASS');
    END;

    -- Group 2: Max 5 limit, pending payment block, default promotion, auto-save trigger
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust1::text, 'role', 'authenticated')::text, true);
        v_res := public.add_my_payment_number('AIRTEL_MONEY', '0784180002', FALSE);
        v_id2 := (v_res->>'id')::UUID;
        PERFORM public.add_my_payment_number('MIXX_BY_YAS', '0713180003', FALSE);
        PERFORM public.add_my_payment_number('HALOPESA', '0621180004', FALSE);
        PERFORM public.add_my_payment_number('M_PESA', '0755180005', FALSE);

        BEGIN
            PERFORM public.add_my_payment_number('M_PESA', '0756180006', FALSE);
            RAISE EXCEPTION 'Expected PAYMENT_NUMBER_LIMIT';
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT LIKE '%PAYMENT_NUMBER_LIMIT%' THEN RAISE EXCEPTION 'Unexpected err: %', SQLERRM; END IF;
        END;

        -- Pending payment blocks removal of v_id2
        INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, status, dining_option, payment_method, payment_status, subtotal_tzs, service_fee_tzs, delivery_fee_tzs, total_tzs, is_test_order)
        VALUES (v_ord1, 'MH-1801', v_cust1, v_rest1, v_branch, 'PENDING', 'Delivery', 'AIRTEL_MONEY', 'PENDING', 12000, 500, 2000, 14500, TRUE)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.payments (
            id, order_id, user_id, restaurant_id, amount_tzs, platform_commission_tzs, net_restaurant_payout_tzs,
            payment_method, method_code, payment_type, phone_number, provider_reference, merchant_reference, status
        ) VALUES (
            v_pay1, v_ord1, v_cust1, v_rest1, 14500, 1000, 13500,
            'AIRTEL_MONEY', 'AIRTEL_MONEY', 'ORDER', '+255784180002', 'REF-UI18-1', 'MREF-UI18-1', 'PENDING'
        ) ON CONFLICT (id) DO NOTHING;

        BEGIN
            PERFORM public.remove_my_payment_number(v_id2);
            RAISE EXCEPTION 'Expected PAYMENT_PENDING_ON_NUMBER';
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT LIKE '%PAYMENT_PENDING_ON_NUMBER%' THEN RAISE EXCEPTION 'Unexpected err: %', SQLERRM; END IF;
        END;

        -- Removing default v_id1 promotes another number
        PERFORM public.remove_my_payment_number(v_id1);
        SELECT COUNT(*)::INTEGER INTO v_cnt FROM public.customer_payment_numbers WHERE customer_id = v_cust1 AND is_default = TRUE;
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'Expected 1 promoted default after remove, got %', v_cnt;
        END IF;

        -- Auto-save trigger on payment SUCCESS (for cust2 with new number, and cust1 full at 5)
        INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, status, dining_option, payment_method, payment_status, subtotal_tzs, service_fee_tzs, delivery_fee_tzs, total_tzs, is_test_order)
        VALUES (v_ord2, 'MH-1802', v_cust2, v_rest1, v_branch, 'COMPLETED', 'Delivery', 'M_PESA', 'PENDING', 12000, 500, 2000, 14500, TRUE)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.payments (
            id, order_id, user_id, restaurant_id, amount_tzs, platform_commission_tzs, net_restaurant_payout_tzs,
            payment_method, method_code, payment_type, phone_number, provider_reference, merchant_reference, status
        ) VALUES (
            v_pay2, v_ord2, v_cust2, v_rest1, 14500, 1000, 13500,
            'M_PESA', 'M_PESA', 'ORDER', '0754999888', 'REF-UI18-2', 'MREF-UI18-2', 'PENDING'
        ) ON CONFLICT (id) DO NOTHING;

        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        UPDATE public.payments SET status = 'SUCCESS' WHERE id = v_pay2;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust2::text, 'role', 'authenticated')::text, true);
        IF jsonb_array_length(public.get_my_payment_numbers()) <> 1 THEN
            RAISE EXCEPTION 'Auto-save trigger should have saved cust2 number on SUCCESS';
        END IF;

        INSERT INTO _ui18_results VALUES ('Group 2: Limit 5, pending block, default promotion, auto-save trigger', 'PASS');
    END;

    -- Group 3: Favourite dishes & get_my_favourites
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust1::text, 'role', 'authenticated')::text, true);
        v_res := public.toggle_favourite_dish(v_dish1);
        IF NOT (v_res->>'saved')::BOOLEAN THEN RAISE EXCEPTION 'Expected saved=true'; END IF;
        PERFORM public.toggle_favourite_dish(v_dish2);
        INSERT INTO public.customer_favorite_dishes (customer_id, menu_item_id) VALUES (v_cust1, v_dish_h) ON CONFLICT DO NOTHING;
        INSERT INTO public.customer_favorite_restaurants (customer_id, restaurant_id) VALUES (v_cust1, v_rest1), (v_cust1, v_rest2) ON CONFLICT DO NOTHING;

        v_res := public.get_my_favourites(-6.78, 39.25);
        IF jsonb_array_length(v_res->'dishes') <> 2 OR jsonb_array_length(v_res->'restaurants') <> 1 THEN
            RAISE EXCEPTION 'Hidden restaurant/dish must be filtered out: %', v_res;
        END IF;

        v_res := public.toggle_favourite_dish(v_dish1);
        IF (v_res->>'saved')::BOOLEAN THEN RAISE EXCEPTION 'Expected saved=false on second toggle'; END IF;

        INSERT INTO _ui18_results VALUES ('Group 3: Favourite dishes toggle & get_my_favourites visibility filter', 'PASS');
    END;

    -- Group 4: Safer account delete (active order block, scheduled refund, finalization, push tables)
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust1::text, 'role', 'authenticated')::text, true);
        -- v_ord1 is PENDING -> must refuse
        BEGIN
            PERFORM public.delete_my_account_secure('DELETE');
            RAISE EXCEPTION 'Expected ACCOUNT_HAS_ACTIVE_ORDER';
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT LIKE '%ACCOUNT_HAS_ACTIVE_ORDER%' THEN RAISE EXCEPTION 'Unexpected err: %', SQLERRM; END IF;
        END;

        -- Move ord1 to CANCELLED, pay1 still PENDING -> must refuse
        UPDATE public.orders SET status = 'CANCELLED', cancelled_at = now() WHERE id = v_ord1;
        BEGIN
            PERFORM public.delete_my_account_secure('DELETE');
            RAISE EXCEPTION 'Expected ACCOUNT_HAS_PENDING_PAYMENT';
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT LIKE '%ACCOUNT_HAS_PENDING_PAYMENT%' THEN RAISE EXCEPTION 'Unexpected err: %', SQLERRM; END IF;
        END;

        -- Mark pay1 SUCCESS and create an open refund_request -> SCHEDULED
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        UPDATE public.payments SET status = 'SUCCESS' WHERE id = v_pay1;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust1::text, 'role', 'authenticated')::text, true);
        INSERT INTO public.refund_requests (id, payment_id, order_id, customer_user_id, restaurant_id, requested_amount_tzs, reason_code, status, requested_by, idempotency_key)
        VALUES (v_ref1, v_pay1, v_ord1, v_cust1, v_rest1, 14500, 'ORDER_CANCELLED', 'PROVIDER_PROCESSING', v_cust1, 'idem-ui18-refund-1');

        INSERT INTO public.push_tokens (user_id, expo_token, platform, app_variant)
        VALUES (v_cust1, 'ExponentPushToken[ui18-test-1]', 'android', 'customer');

        v_res := public.get_my_account_deletion_preview();
        IF jsonb_array_length(v_res->'refunds_in_progress') <> 1 THEN
            RAISE EXCEPTION 'Expected 1 refund in preview: %', v_res;
        END IF;

        v_res := public.delete_my_account_secure('DELETE');
        IF (v_res->>'status') <> 'SCHEDULED' THEN
            RAISE EXCEPTION 'Expected SCHEDULED deletion during refund: %', v_res;
        END IF;

        -- Completing the refund triggers full anonymization & cleanup
        UPDATE public.refund_requests SET status = 'REFUNDED' WHERE id = v_ref1;

        SELECT COUNT(*)::INTEGER INTO v_cnt FROM public.push_tokens WHERE user_id = v_cust1;
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'push_tokens must be deleted on finalization'; END IF;
        SELECT COUNT(*)::INTEGER INTO v_cnt FROM public.customer_favorite_dishes WHERE customer_id = v_cust1;
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'customer_favorite_dishes must be deleted on finalization'; END IF;

        INSERT INTO _ui18_results VALUES ('Group 4: Safer account delete blocks, schedules refund, and cleans all tables', 'PASS');
    END;
END $$;

SELECT grp, status FROM _ui18_results;
ROLLBACK;
