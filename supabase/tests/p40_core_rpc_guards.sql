-- ============================================================================
-- Prompt P4-0: Core Money, Order & Menu RPC SQL Test Pack (Rule C)
-- Runs inside BEGIN ... ROLLBACK on a clean replayed database.
-- Each of the 7 groups is isolated in its own BEGIN ... EXCEPTION block so
-- ALL PASS/FAIL results are printed in a single CI run before exiting non-zero.
-- ============================================================================
\set ON_ERROR_STOP on

BEGIN;

CREATE TEMP TABLE _p40_results (
    group_no INTEGER NOT NULL,
    label    TEXT NOT NULL,
    status   TEXT NOT NULL,
    detail   TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_cust_id    UUID := '11111111-1111-4111-8111-111111111101';
    v_owner_a    UUID := '11111111-1111-4111-8111-111111111102';
    v_mgr_a      UUID := '11111111-1111-4111-8111-111111111103';
    v_chef_a     UUID := '11111111-1111-4111-8111-111111111104';
    v_owner_b    UUID := '11111111-1111-4111-8111-111111111105';
    v_admin_id   UUID := '11111111-1111-4111-8111-111111111106';

    v_rest_a     VARCHAR(80) := 'rest_p40_a';
    v_rest_b     VARCHAR(80) := 'rest_p40_b';
    v_branch_a   UUID := '22222222-2222-4222-8222-222222222201';
    v_branch_b   UUID := '22222222-2222-4222-8222-222222222202';
    v_cat_a1     VARCHAR(80) := 'cat_p40_a1';
    v_cat_a2     VARCHAR(80) := 'cat_p40_a2';
    v_cat_b1     VARCHAR(80) := 'cat_p40_b1';
    v_item_a1    VARCHAR(80) := 'item_p40_a1';
    v_item_b1    VARCHAR(80) := 'item_p40_b1';
    v_order_1    VARCHAR(80) := 'ord_p40_001';
    v_order_2    VARCHAR(80) := 'ord_p40_002';
    v_order_canc VARCHAR(80) := 'ord_p40_003';
    v_pay_1      VARCHAR(80) := 'pay_p40_001';
    v_pay_2      VARCHAR(80) := 'pay_p40_002';
    v_refund_req UUID := '33333333-3333-4333-8333-333333333301';

    v_res        JSONB;
    v_res2       JSONB;
    v_failed     BOOLEAN;
    v_cnt        INTEGER;
    v_unbalanced INTEGER;
    v_settlement_id UUID;
    v_pay_diag   RECORD;
    v_settle_date  DATE := ((clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE - 1);
    v_period_start TIMESTAMPTZ := (v_settle_date::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_period_end   TIMESTAMPTZ := ((v_settle_date + 1)::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_mid_day      TIMESTAMPTZ := v_period_start + INTERVAL '12 hours';
    v_rec        RECORD;
    v_fail_count INTEGER := 0;
    v_pass_count INTEGER := 0;
BEGIN
    -- ========================================================================
    -- 0. Shared Deterministic Fixtures (auth.users, profiles, 2 restaurants)
    -- ========================================================================
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    VALUES
        (v_cust_id,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p40.cust@test.local',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P40 Customer"}'::jsonb),
        (v_owner_a,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p40.ownera@test.local','x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P40 Owner A"}'::jsonb),
        (v_mgr_a,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p40.mgra@test.local',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P40 Manager A"}'::jsonb),
        (v_chef_a,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p40.chefa@test.local', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P40 Chef A"}'::jsonb),
        (v_owner_b,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p40.ownerb@test.local','x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P40 Owner B"}'::jsonb),
        (v_admin_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p40.admin@test.local', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P40 SuperAdmin"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, email, full_name, phone, role, roles)
    VALUES
        (v_cust_id,  'p40.cust@test.local',   'P40 Customer',   '+255712000001', 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum]),
        (v_owner_a,  'p40.ownera@test.local', 'P40 Owner A',    '+255712000002', 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum]),
        (v_mgr_a,    'p40.mgra@test.local',   'P40 Manager A',  '+255712000003', 'RESTAURANT_STAFF', ARRAY['RESTAURANT_STAFF'::public.user_role_enum]),
        (v_chef_a,   'p40.chefa@test.local',  'P40 Chef A',     '+255712000004', 'RESTAURANT_STAFF', ARRAY['RESTAURANT_STAFF'::public.user_role_enum]),
        (v_owner_b,  'p40.ownerb@test.local', 'P40 Owner B',    '+255712000005', 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum]),
        (v_admin_id, 'p40.admin@test.local',  'P40 SuperAdmin', '+255712000006', 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum])
    ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, roles = EXCLUDED.roles;

    INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, launched_at)
    VALUES
        (v_rest_a, 'P40 Kitchen A', 'p40-kitchen-a', 'Swahili', 'Sinza Mori, Dar es Salaam', v_owner_a, TRUE, TRUE, TRUE, now() - INTERVAL '60 days'),
        (v_rest_b, 'P40 Kitchen B', 'p40-kitchen-b', 'Swahili', 'Mikocheni, Dar es Salaam',  v_owner_b, TRUE, TRUE, TRUE, now() - INTERVAL '60 days');

    INSERT INTO public.restaurant_branches (id, restaurant_id, name, address, phone, opening_hours, is_active, operational_mode, auto_accept_enabled, auto_accept_max_tzs, auto_accept_max_items, kitchen_staff_can_accept, portal_heartbeat_at)
    VALUES
        (v_branch_a, v_rest_a, 'Branch A', 'Sinza Mori', '+255712000010', NULL, TRUE, 'OPEN', TRUE,  150000, 15, TRUE, now()),
        (v_branch_b, v_rest_b, 'Branch B', 'Mikocheni',  '+255712000011', NULL, TRUE, 'OPEN', FALSE, 150000, 15, TRUE, now());

    INSERT INTO public.restaurant_members (restaurant_id, user_id, role, is_active, permissions)
    VALUES
        (v_rest_a, v_owner_a, 'OWNER',   TRUE, ARRAY['ALL']),
        (v_rest_a, v_mgr_a,   'MANAGER', TRUE, ARRAY['MANAGE_ORDERS','MANAGE_MENU','VIEW_FINANCE']),
        (v_rest_a, v_chef_a,  'CHEF',    TRUE, ARRAY['MANAGE_ORDERS']),
        (v_rest_b, v_owner_b, 'OWNER',   TRUE, ARRAY['ALL']);

    INSERT INTO public.menu_categories (id, restaurant_id, name_en, name_sw, display_order, is_active)
    VALUES
        (v_cat_a1, v_rest_a, 'Mains A1',    'Vyakula A1', 1, TRUE),
        (v_cat_a2, v_rest_a, 'Specials A2', 'Maalum A2',  2, TRUE),
        (v_cat_b1, v_rest_b, 'Mains B1',    'Vyakula B1', 1, TRUE);

    INSERT INTO public.menu_items (id, restaurant_id, category_id, name_en, name_sw, price_tzs, is_available, is_archived)
    VALUES
        (v_item_a1, v_rest_a, v_cat_a1, 'Pilau A', 'Pilau A', 10000, TRUE, FALSE),
        (v_item_b1, v_rest_b, v_cat_b1, 'Pilau B', 'Pilau B', 12000, TRUE, FALSE);

    INSERT INTO public.branch_menu_items (branch_id, menu_item_id, price_tzs, is_available)
    VALUES
        (v_branch_a, v_item_a1, 10000, TRUE),
        (v_branch_b, v_item_b1, 12000, TRUE)
    ON CONFLICT (branch_id, menu_item_id) DO UPDATE SET price_tzs = EXCLUDED.price_tzs, is_available = TRUE;

    INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, dining_option, status, payment_status, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs, created_at, updated_at)
    VALUES
        (v_order_1,    'MLO-P40-001', v_cust_id, v_rest_a, v_branch_a, 'Takeaway', 'PENDING',   'PENDING', 11000, 0, 500, 11500, now(), now()),
        (v_order_2,    'MLO-P40-002', v_cust_id, v_rest_b, v_branch_b, 'Takeaway', 'PENDING',   'SUCCESS', 12000, 0, 500, 12500, now(), now()),
        (v_order_canc, 'MLO-P40-003', v_cust_id, v_rest_a, v_branch_a, 'Takeaway', 'CANCELLED', 'SUCCESS', 10000, 0, 500, 10500, v_mid_day, v_mid_day);

    INSERT INTO public.order_items (order_id, menu_item_id, item_name, unit_price_tzs, quantity, total_price_tzs)
    VALUES
        (v_order_1, v_item_a1, 'Pilau A', 11000, 1, 11000),
        (v_order_2, v_item_b1, 'Pilau B', 12000, 1, 12000);

    -- Exact inserts matching supabase/functions/create-payment/index.ts (lines 706-728 & 801-806)
    INSERT INTO public.payments (
        id, order_id, user_id, restaurant_id,
        amount_tzs, platform_commission_tzs, net_restaurant_payout_tzs,
        payment_method, method_code, payment_type, phone_number,
        status, provider, provider_reference, merchant_reference, idempotency_key,
        metadata, created_at, updated_at
    ) VALUES (
        v_pay_1, v_order_1, v_cust_id, v_rest_a,
        11500, 550, 10450,
        'M_PESA'::public.payment_method_enum, 'MPESA', 'ORDER_FULL', '+255712000001',
        'PENDING', 'SELCOM', 'GW-P40-001', 'REF-P40-001', 'idem_pay_p40_001',
        '{"commission_rate_snapshot":0.05,"restaurant_name":"P40 Kitchen A"}'::jsonb, now(), now()
    );

    -- Paid payment row for v_order_2 (required by transition_restaurant_order accept 402 guard)
    INSERT INTO public.payments (
        id, order_id, user_id, restaurant_id,
        amount_tzs, platform_commission_tzs, net_restaurant_payout_tzs,
        payment_method, method_code, payment_type, phone_number,
        status, provider, provider_reference, merchant_reference, idempotency_key,
        webhook_verified, paid_at, confirmed_at,
        metadata, created_at, updated_at
    ) VALUES (
        v_pay_2, v_order_2, v_cust_id, v_rest_b,
        12500, 600, 11400,
        'M_PESA'::public.payment_method_enum, 'MPESA', 'ORDER_FULL', '+255712000001',
        'SUCCESS', 'SELCOM', 'GW-P40-002', 'REF-P40-002', 'idem_pay_p40_002',
        TRUE, now(), now(),
        '{"commission_rate_snapshot":0.05,"restaurant_name":"P40 Kitchen B"}'::jsonb, now(), now()
    );

    -- ========================================================================
    -- GROUP 1: bulk_move_menu_items_category_secure
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE anon;
        PERFORM set_config('request.jwt.claims', '{}', true);
        v_failed := FALSE;
        BEGIN PERFORM public.bulk_move_menu_items_category_secure(v_rest_a, ARRAY[v_item_a1], v_cat_a2); EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
        RESET ROLE;
        IF NOT v_failed THEN RAISE EXCEPTION 'anon must be refused'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_b, 'role', 'authenticated')::text, true);
        v_failed := FALSE;
        BEGIN PERFORM public.bulk_move_menu_items_category_secure(v_rest_a, ARRAY[v_item_a1], v_cat_a2); EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
        RESET ROLE;
        IF NOT v_failed THEN RAISE EXCEPTION 'cross-restaurant owner must be refused'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_chef_a, 'role', 'authenticated')::text, true);
        v_failed := FALSE;
        BEGIN PERFORM public.bulk_move_menu_items_category_secure(v_rest_a, ARRAY[v_item_a1], v_cat_a2); EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
        RESET ROLE;
        IF NOT v_failed THEN RAISE EXCEPTION 'CHEF must be refused'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        v_failed := FALSE;
        BEGIN
            PERFORM public.bulk_move_menu_items_category_secure(v_rest_a, ARRAY[v_item_a1], v_cat_b1);
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT ILIKE '%403%' THEN RAISE EXCEPTION 'expected 403 for cross-restaurant target category, got %', SQLERRM; END IF;
            v_failed := TRUE;
        END;
        RESET ROLE;
        IF NOT v_failed THEN RAISE EXCEPTION 'Owner A must be refused moving item into Restaurant B category'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        v_res  := public.bulk_move_menu_items_category_secure(v_rest_a, ARRAY[v_item_a1], v_cat_a2);
        v_res2 := public.bulk_move_menu_items_category_secure(v_rest_a, ARRAY[v_item_a1], v_cat_a2);
        RESET ROLE;
        IF COALESCE((v_res->>'moved_count')::int, 0) <> 1 OR COALESCE((v_res2->>'moved_count')::int, 0) <> 1 THEN
            RAISE EXCEPTION 'happy path/idempotency mismatch: %, %', v_res, v_res2;
        END IF;

        INSERT INTO _p40_results VALUES (1, 'bulk_move_menu_items_category_secure', 'PASS', 'anon, cross-tenant, chef, cross-category 403, happy path, idempotent');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p40_results VALUES (1, 'bulk_move_menu_items_category_secure', 'FAIL', SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 2: bulk_update_menu_prices_audited_secure
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE anon;
        PERFORM set_config('request.jwt.claims', '{}', true);
        v_failed := FALSE;
        BEGIN PERFORM public.bulk_update_menu_prices_audited_secure(v_branch_a, jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a1, 'new_price_tzs', 11000))); EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
        RESET ROLE;
        IF NOT v_failed THEN RAISE EXCEPTION 'anon must be refused'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_b, 'role', 'authenticated')::text, true);
        v_failed := FALSE;
        BEGIN PERFORM public.bulk_update_menu_prices_audited_secure(v_branch_a, jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a1, 'new_price_tzs', 11000))); EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
        RESET ROLE;
        IF NOT v_failed THEN RAISE EXCEPTION 'Owner B must be refused on Branch A'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_chef_a, 'role', 'authenticated')::text, true);
        v_failed := FALSE;
        BEGIN PERFORM public.bulk_update_menu_prices_audited_secure(v_branch_a, jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a1, 'new_price_tzs', 11000))); EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
        RESET ROLE;
        IF NOT v_failed THEN RAISE EXCEPTION 'CHEF must be refused'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        v_res  := public.bulk_update_menu_prices_audited_secure(v_branch_a, jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a1, 'new_price_tzs', 11000)));
        v_res2 := public.bulk_update_menu_prices_audited_secure(v_branch_a, jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a1, 'new_price_tzs', 11000)));
        RESET ROLE;
        IF COALESCE((v_res->>'updated_count')::int, 0) <> 1 OR COALESCE((v_res2->>'updated_count')::int, 0) <> 1 THEN
            RAISE EXCEPTION 'happy path/idempotency mismatch: %, %', v_res, v_res2;
        END IF;

        INSERT INTO _p40_results VALUES (2, 'bulk_update_menu_prices_audited_secure', 'PASS', 'anon, cross-tenant, chef, happy path, idempotent');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p40_results VALUES (2, 'bulk_update_menu_prices_audited_secure', 'FAIL', SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 3: set_item_sold_out_with_duration_secure
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE anon;
        PERFORM set_config('request.jwt.claims', '{}', true);
        v_failed := FALSE;
        BEGIN PERFORM public.set_item_sold_out_with_duration_secure(v_branch_a, v_item_a1, 'ONE_HOUR'); EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
        RESET ROLE;
        IF NOT v_failed THEN RAISE EXCEPTION 'anon must be refused'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_b, 'role', 'authenticated')::text, true);
        v_failed := FALSE;
        BEGIN PERFORM public.set_item_sold_out_with_duration_secure(v_branch_a, v_item_a1, 'ONE_HOUR'); EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
        RESET ROLE;
        IF NOT v_failed THEN RAISE EXCEPTION 'Owner B must be refused on Branch A'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_chef_a, 'role', 'authenticated')::text, true);
        v_res  := public.set_item_sold_out_with_duration_secure(v_branch_a, v_item_a1, 'ONE_HOUR');
        v_res2 := public.set_item_sold_out_with_duration_secure(v_branch_a, v_item_a1, 'ONE_HOUR');
        PERFORM public.set_item_sold_out_with_duration_secure(v_branch_a, v_item_a1, 'AVAILABLE');
        RESET ROLE;
        IF (v_res->>'is_available')::boolean IS NOT FALSE OR (v_res2->>'is_available')::boolean IS NOT FALSE THEN
            RAISE EXCEPTION 'CHEF happy path/idempotency failed: %, %', v_res, v_res2;
        END IF;

        INSERT INTO _p40_results VALUES (3, 'set_item_sold_out_with_duration_secure', 'PASS', 'anon, cross-tenant, chef allowed, idempotent');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p40_results VALUES (3, 'set_item_sold_out_with_duration_secure', 'FAIL', SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 4: confirm_payment_webhook_rpc & maybe_auto_accept_order
    -- ========================================================================
    BEGIN
        -- 4a. authenticated must be refused both RPCs
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        v_failed := FALSE;
        BEGIN PERFORM public.confirm_payment_webhook_rpc('REF-P40-001', 'GW-P40-001', 'SELCOM', 11500, 'EVT-P40-001', '{}'::jsonb); EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
        RESET ROLE;
        IF NOT v_failed THEN RAISE EXCEPTION 'authenticated must be refused confirm_payment_webhook_rpc'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        v_failed := FALSE;
        BEGIN PERFORM public.maybe_auto_accept_order(v_order_1); EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
        RESET ROLE;
        IF NOT v_failed THEN RAISE EXCEPTION 'authenticated must be refused maybe_auto_accept_order'; END IF;

        -- 4b. service_role happy path + idempotency in separate labelled blocks ("call 1" and "call 2")
        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        BEGIN
            v_res := public.confirm_payment_webhook_rpc('REF-P40-001', 'GW-P40-001', 'SELCOM', 11500, 'EVT-P40-001', '{"currency":"TZS","test":true}'::jsonb);
        EXCEPTION WHEN OTHERS THEN
            RESET ROLE;
            RAISE EXCEPTION 'call 1 failed: %', SQLERRM;
        END;

        BEGIN
            v_res2 := public.confirm_payment_webhook_rpc('REF-P40-001', 'GW-P40-001', 'SELCOM', 11500, 'EVT-P40-001', '{"currency":"TZS","test":true}'::jsonb);
        EXCEPTION WHEN OTHERS THEN
            RESET ROLE;
            RAISE EXCEPTION 'call 2 failed: %', SQLERRM;
        END;

        -- Verify call 2 returned success=true AND idempotent=true
        IF COALESCE((v_res2->>'success')::boolean, FALSE) IS NOT TRUE
           OR COALESCE((v_res2->>'idempotent')::boolean, FALSE) IS NOT TRUE THEN
            RESET ROLE;
            RAISE EXCEPTION 'call 2 did not return success+idempotent: %', v_res2;
        END IF;

        -- 4c. Call with wrong gateway reference ('GW-WRONG') MUST be refused with mismatch error
        v_failed := FALSE;
        BEGIN
            PERFORM public.confirm_payment_webhook_rpc('REF-P40-001', 'GW-WRONG', 'SELCOM', 11500, 'EVT-P40-WRONG', '{"currency":"TZS"}'::jsonb);
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT ILIKE '%Payment provider/reference mismatch%' THEN
                RESET ROLE;
                RAISE EXCEPTION 'expected provider/reference mismatch for GW-WRONG, got: %', SQLERRM;
            END IF;
            v_failed := TRUE;
        END;
        IF NOT v_failed THEN
            RESET ROLE;
            RAISE EXCEPTION 'GW-WRONG must be refused with Payment provider/reference mismatch';
        END IF;

        -- 4d. Legacy row simulation: provider_reference already overwritten with merchant_reference still confirms idempotently
        RESET ROLE;
        DECLARE
            v_pay_old   VARCHAR(80) := 'pay_p40_old';
            v_batch_old UUID := gen_random_uuid();
            v_res_old   JSONB;
        BEGIN
            INSERT INTO public.payments (
                id, order_id, user_id, restaurant_id,
                amount_tzs, platform_commission_tzs, net_restaurant_payout_tzs,
                payment_method, method_code, payment_type, phone_number,
                status, provider, provider_reference, provider_transaction_id, merchant_reference, idempotency_key,
                webhook_verified, paid_at, confirmed_at, metadata, created_at, updated_at
            ) VALUES (
                v_pay_old, v_order_2, v_cust_id, v_rest_b,
                12500, 600, 11400,
                'M_PESA'::public.payment_method_enum, 'MPESA', 'ORDER_FULL', '+255712000001',
                'SUCCESS', 'SELCOM', 'REF-P40-OLD', 'GW-P40-OLD', 'REF-P40-OLD', 'idem_pay_p40_old',
                TRUE, now(), now(), '{}'::jsonb, now(), now()
            );
            INSERT INTO public.financial_posting_batches (id, batch_type, total_amount_tzs, is_balanced, idempotency_key, created_at)
            VALUES (v_batch_old, 'ORDER_PAYMENT_CAPTURE', 12500, TRUE, 'payment:' || v_pay_old || ':capture', now());

            SET LOCAL ROLE service_role;
            PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
            v_res_old := public.confirm_payment_webhook_rpc('REF-P40-OLD', 'GW-P40-OLD', 'SELCOM', 12500, 'EVT-P40-OLD', '{"currency":"TZS"}'::jsonb);
            IF COALESCE((v_res_old->>'success')::boolean, FALSE) IS NOT TRUE
               OR COALESCE((v_res_old->>'idempotent')::boolean, FALSE) IS NOT TRUE THEN
                RESET ROLE;
                RAISE EXCEPTION 'legacy rewritten row did not confirm idempotently with gateway ref: %', v_res_old;
            END IF;
            v_res_old := public.confirm_payment_webhook_rpc('REF-P40-OLD', 'REF-P40-OLD', 'SELCOM', 12500, 'EVT-P40-OLD-2', '{"currency":"TZS"}'::jsonb);
            IF COALESCE((v_res_old->>'success')::boolean, FALSE) IS NOT TRUE
               OR COALESCE((v_res_old->>'idempotent')::boolean, FALSE) IS NOT TRUE THEN
                RESET ROLE;
                RAISE EXCEPTION 'legacy rewritten row did not confirm idempotently with merchant ref: %', v_res_old;
            END IF;
            RESET ROLE;
        END;

        -- Verify 1 SUCCESS payment, 1 capture posting batch, and provider_reference preserved on v_pay_1
        SELECT COUNT(*) INTO v_cnt FROM public.payments WHERE order_id = v_order_1 AND status = 'SUCCESS';
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'expected 1 SUCCESS payment after duplicate webhook, got %', v_cnt; END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.financial_posting_batches WHERE idempotency_key = 'payment:' || v_pay_1 || ':capture';
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'expected 1 capture posting batch after duplicate webhook, got %', v_cnt; END IF;

        IF NOT EXISTS (SELECT 1 FROM public.payments WHERE id = v_pay_1 AND provider_reference = 'GW-P40-001') THEN
            RAISE EXCEPTION 'payments.provider_reference was overwritten after capture!';
        END IF;

        IF NOT EXISTS (SELECT 1 FROM public.orders WHERE id = v_order_1 AND status = 'PREPARING' AND auto_accepted = TRUE) THEN
            RAISE EXCEPTION 'maybe_auto_accept_order did not auto-accept v_order_1 (res1=%)', v_res;
        END IF;

        SELECT COUNT(*) INTO v_unbalanced
        FROM (
            SELECT batch_id
            FROM public.financial_ledger_entries
            WHERE entity_id = v_order_1 OR payment_id = v_pay_1
            GROUP BY batch_id
            HAVING COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'DEBIT'), 0)
                <> COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'CREDIT'), 0)
        ) q;
        IF v_unbalanced > 0 THEN RAISE EXCEPTION 'unbalanced ledger posting batch after payment capture'; END IF;

        INSERT INTO _p40_results VALUES (4, 'confirm_payment_webhook_rpc & maybe_auto_accept_order', 'PASS', 'service_role only, idempotent call 2, GW-WRONG refused, legacy row ok, auto-accept, ledger balanced');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p40_results VALUES (4, 'confirm_payment_webhook_rpc & maybe_auto_accept_order', 'FAIL', SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 5: transition_restaurant_order
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE anon;
        PERFORM set_config('request.jwt.claims', '{}', true);
        v_failed := FALSE;
        BEGIN PERFORM public.transition_restaurant_order(v_order_2, 'PREPARING', NULL, 20, NULL, NULL); EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
        RESET ROLE;
        IF NOT v_failed THEN RAISE EXCEPTION 'anon must be refused'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        v_failed := FALSE;
        BEGIN PERFORM public.transition_restaurant_order(v_order_2, 'PREPARING', NULL, 20, NULL, NULL); EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
        RESET ROLE;
        IF NOT v_failed THEN RAISE EXCEPTION 'Owner A must be refused on Restaurant B order'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_b, 'role', 'authenticated')::text, true);
        v_res  := public.transition_restaurant_order(v_order_2, 'PREPARING', NULL, 20, NULL, NULL);
        v_res2 := public.transition_restaurant_order(v_order_2, 'PREPARING', NULL, 20, NULL, NULL);
        RESET ROLE;
        IF NOT EXISTS (SELECT 1 FROM public.orders WHERE id = v_order_2 AND status = 'PREPARING') THEN
            RAISE EXCEPTION 'did not transition v_order_2 to PREPARING (res1=%)', v_res;
        END IF;

        INSERT INTO _p40_results VALUES (5, 'transition_restaurant_order', 'PASS', 'anon, cross-tenant, happy path, idempotent');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p40_results VALUES (5, 'transition_restaurant_order', 'FAIL', SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 6: Settlement calculation, daily job & approve_merchant_settlement
    -- ========================================================================
    BEGIN
        -- Transition v_order_1 and v_order_2 cleanly to COMPLETED for settlement fixture
        IF EXISTS (SELECT 1 FROM public.orders WHERE id = v_order_1 AND status = 'PENDING') THEN
            UPDATE public.orders SET status = 'PREPARING' WHERE id = v_order_1;
        END IF;
        IF EXISTS (SELECT 1 FROM public.orders WHERE id = v_order_1 AND status = 'PREPARING') THEN
            UPDATE public.orders SET status = 'READY', ready_at = v_mid_day WHERE id = v_order_1;
        END IF;
        UPDATE public.orders SET status = 'COMPLETED', completed_at = v_mid_day, created_at = v_mid_day WHERE id = v_order_1;

        IF EXISTS (SELECT 1 FROM public.orders WHERE id = v_order_2 AND status = 'PENDING') THEN
            UPDATE public.orders SET status = 'PREPARING' WHERE id = v_order_2;
        END IF;
        IF EXISTS (SELECT 1 FROM public.orders WHERE id = v_order_2 AND status = 'PREPARING') THEN
            UPDATE public.orders SET status = 'READY', ready_at = v_mid_day WHERE id = v_order_2;
        END IF;
        UPDATE public.orders SET status = 'COMPLETED', completed_at = v_mid_day, created_at = v_mid_day WHERE id = v_order_2;

        -- Balanced ledger posting batches for v_settle_date (order credit 10000, refund debit 2000 => net 8000; cancelled order excluded)
        DECLARE
            v_batch_1 UUID := gen_random_uuid();
            v_batch_2 UUID := gen_random_uuid();
            v_batch_b UUID := gen_random_uuid();
        BEGIN
            INSERT INTO public.financial_posting_batches (id, batch_type, total_amount_tzs, is_balanced, idempotency_key, created_at)
            VALUES
                (v_batch_1, 'ORDER_SETTLEMENT',  10000, TRUE, 'p40_settle_b1', v_mid_day),
                (v_batch_2, 'REFUND_ADJUSTMENT',  2000, TRUE, 'p40_settle_b2', v_mid_day),
                (v_batch_b, 'ORDER_SETTLEMENT',  12000, TRUE, 'p40_settle_b3', v_mid_day);

            INSERT INTO public.financial_ledger_entries (batch_id, entry_type, entity_type, entity_id, restaurant_id, currency, amount_tzs, direction, account_type, occurred_at, idempotency_key)
            VALUES
                (v_batch_1, 'PAYMENT_COLLECTION',        'ORDER', v_order_1, v_rest_a, 'TZS', 10000, 'DEBIT',  'PROVIDER_RECEIVABLE', v_mid_day, 'p40_le_1a'),
                (v_batch_1, 'RESTAURANT_PAYABLE_CREDIT', 'ORDER', v_order_1, v_rest_a, 'TZS', 10000, 'CREDIT', 'RESTAURANT_PAYABLE',  v_mid_day, 'p40_le_1b'),
                (v_batch_2, 'REFUND_REVERSAL',           'ORDER', v_order_1, v_rest_a, 'TZS',  2000, 'DEBIT',  'RESTAURANT_PAYABLE',  v_mid_day, 'p40_le_2a'),
                (v_batch_2, 'REFUND_REVERSAL',           'ORDER', v_order_1, v_rest_a, 'TZS',  2000, 'CREDIT', 'REFUND_PAYABLE',      v_mid_day, 'p40_le_2b'),
                (v_batch_b, 'PAYMENT_COLLECTION',        'ORDER', v_order_2, v_rest_b, 'TZS', 12000, 'DEBIT',  'PROVIDER_RECEIVABLE', v_mid_day, 'p40_le_3a'),
                (v_batch_b, 'RESTAURANT_PAYABLE_CREDIT', 'ORDER', v_order_2, v_rest_b, 'TZS', 12000, 'CREDIT', 'RESTAURANT_PAYABLE',  v_mid_day, 'p40_le_3b');
        END;

        -- 6a. authenticated refused on run_daily_merchant_settlements_job
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        v_failed := FALSE;
        BEGIN PERFORM public.run_daily_merchant_settlements_job(v_settle_date); EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
        RESET ROLE;
        IF NOT v_failed THEN RAISE EXCEPTION 'authenticated must be refused run_daily_merchant_settlements_job'; END IF;

        -- 6b. service_role runs daily job twice (idempotent)
        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        v_res  := public.run_daily_merchant_settlements_job(v_settle_date);
        v_res2 := public.run_daily_merchant_settlements_job(v_settle_date);
        RESET ROLE;

        SELECT id INTO v_settlement_id FROM public.merchant_settlements WHERE restaurant_id = v_rest_a AND settlement_date = v_settle_date;
        IF v_settlement_id IS NULL THEN RAISE EXCEPTION 'run_daily_merchant_settlements_job did not create settlement for v_rest_a'; END IF;
        IF NOT EXISTS (SELECT 1 FROM public.merchant_settlements WHERE id = v_settlement_id AND net_payable_tzs = 8000) THEN
            RAISE EXCEPTION 'settlement net_payable_tzs mismatch (expected 8000 after 2000 refund)';
        END IF;

        -- 6c. approve_merchant_settlement: Owner refused, Admin without AAL2 refused, Admin + AAL2 succeeds
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_failed := FALSE;
        BEGIN PERFORM public.approve_merchant_settlement(v_settlement_id); EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
        RESET ROLE;
        IF NOT v_failed THEN RAISE EXCEPTION 'Owner must be refused approve_merchant_settlement'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_failed := FALSE;
        BEGIN PERFORM public.approve_merchant_settlement(v_settlement_id); EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
        RESET ROLE;
        IF NOT v_failed THEN RAISE EXCEPTION 'Admin without AAL2 must be refused approve_merchant_settlement'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.approve_merchant_settlement(v_settlement_id);
        RESET ROLE;

        -- 6d. calculate_merchant_settlement: anon & owner refused; admin+AAL2 calculates for Restaurant B
        -- (Remove daily settlement items for v_rest_b first if daily job settled v_rest_b, or use a fresh batch for v_rest_b)
        DECLARE
            v_batch_b2 UUID := gen_random_uuid();
            v_day_b    TIMESTAMPTZ := v_period_start - INTERVAL '12 hours';
        BEGIN
            INSERT INTO public.financial_posting_batches (id, batch_type, total_amount_tzs, is_balanced, idempotency_key, created_at)
            VALUES (v_batch_b2, 'ORDER_SETTLEMENT', 12000, TRUE, 'p40_settle_b4', v_day_b);
            INSERT INTO public.financial_ledger_entries (batch_id, entry_type, entity_type, entity_id, restaurant_id, currency, amount_tzs, direction, account_type, occurred_at, idempotency_key)
            VALUES
                (v_batch_b2, 'PAYMENT_COLLECTION',        'ORDER', v_order_2, v_rest_b, 'TZS', 12000, 'DEBIT',  'PROVIDER_RECEIVABLE', v_day_b, 'p40_le_4a'),
                (v_batch_b2, 'RESTAURANT_PAYABLE_CREDIT', 'ORDER', v_order_2, v_rest_b, 'TZS', 12000, 'CREDIT', 'RESTAURANT_PAYABLE',  v_day_b, 'p40_le_4b');

            SET LOCAL ROLE anon;
            PERFORM set_config('request.jwt.claims', '{}', true);
            v_failed := FALSE;
            BEGIN PERFORM public.calculate_merchant_settlement(v_rest_b, v_period_start - INTERVAL '1 day', v_period_start); EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
            RESET ROLE;
            IF NOT v_failed THEN RAISE EXCEPTION 'anon must be refused calculate_merchant_settlement'; END IF;

            SET LOCAL ROLE authenticated;
            PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_b, 'role', 'authenticated', 'aal', 'aal2')::text, true);
            v_failed := FALSE;
            BEGIN PERFORM public.calculate_merchant_settlement(v_rest_b, v_period_start - INTERVAL '1 day', v_period_start); EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
            RESET ROLE;
            IF NOT v_failed THEN RAISE EXCEPTION 'Owner B must be refused calculate_merchant_settlement'; END IF;

            SET LOCAL ROLE authenticated;
            PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id, 'role', 'authenticated', 'aal', 'aal2')::text, true);
            v_res := public.calculate_merchant_settlement(v_rest_b, v_period_start - INTERVAL '1 day', v_period_start);
            RESET ROLE;
            IF COALESCE((v_res->>'net_payable_tzs')::bigint, 0) <> 12000 THEN
                RAISE EXCEPTION 'calculate_merchant_settlement expected 12000, got %', v_res;
            END IF;
        END;

        INSERT INTO _p40_results VALUES (6, 'settlement calculation, daily job & approve_merchant_settlement', 'PASS', 'service_role, admin+AAL2, idempotent, refund-adjusted, cancelled excluded');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p40_results VALUES (6, 'settlement calculation, daily job & approve_merchant_settlement', 'FAIL', SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 7: approve_refund_secure & global ledger balance
    -- ========================================================================
    BEGIN
        INSERT INTO public.refund_requests (id, order_id, payment_id, customer_user_id, restaurant_id, requested_amount_tzs, reason_code, reason_detail, status, requested_by, idempotency_key)
        VALUES (v_refund_req, v_order_1, v_pay_1, v_cust_id, v_rest_a, 2000, 'MISSING_ITEM', 'P40 test missing item', 'REQUESTED', v_cust_id, 'refund:p40:001');

        SET LOCAL ROLE anon;
        PERFORM set_config('request.jwt.claims', '{}', true);
        v_failed := FALSE;
        BEGIN PERFORM public.approve_refund_secure(v_refund_req, 2000, 'RESTAURANT'::public.refund_responsibility_enum); EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
        RESET ROLE;
        IF NOT v_failed THEN RAISE EXCEPTION 'anon must be refused approve_refund_secure'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_failed := FALSE;
        BEGIN PERFORM public.approve_refund_secure(v_refund_req, 2000, 'RESTAURANT'::public.refund_responsibility_enum); EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
        RESET ROLE;
        IF NOT v_failed THEN RAISE EXCEPTION 'Owner A must be refused approve_refund_secure'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_failed := FALSE;
        BEGIN PERFORM public.approve_refund_secure(v_refund_req, 2000, 'RESTAURANT'::public.refund_responsibility_enum); EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
        RESET ROLE;
        IF NOT v_failed THEN RAISE EXCEPTION 'Admin without AAL2 must be refused approve_refund_secure'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.approve_refund_secure(v_refund_req, 2000, 'RESTAURANT'::public.refund_responsibility_enum);
        RESET ROLE;

        SELECT COUNT(*) INTO v_unbalanced
        FROM (
            SELECT batch_id
            FROM public.financial_ledger_entries
            GROUP BY batch_id
            HAVING COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'DEBIT'), 0)
                <> COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'CREDIT'), 0)
        ) q;
        IF v_unbalanced > 0 THEN RAISE EXCEPTION '% unbalanced ledger batch(es) found', v_unbalanced; END IF;

        INSERT INTO _p40_results VALUES (7, 'approve_refund_secure & global ledger balance', 'PASS', 'anon/owner/aal1 refused, super_admin+aal2 ok, DEBIT=CREDIT per batch');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p40_results VALUES (7, 'approve_refund_secure & global ledger balance', 'FAIL', SQLERRM);
    END;

    -- ========================================================================
    -- SUMMARY: Print EVERY PASS / FAIL line, then fail CI if any group failed
    -- ========================================================================
    RAISE NOTICE '================ P4-0 SQL TEST PACK SUMMARY ================';
    FOR v_rec IN SELECT * FROM _p40_results ORDER BY group_no LOOP
        IF v_rec.status = 'PASS' THEN
            v_pass_count := v_pass_count + 1;
            RAISE NOTICE 'PASS [%]: % — %', v_rec.group_no, v_rec.label, v_rec.detail;
        ELSE
            v_fail_count := v_fail_count + 1;
            RAISE NOTICE 'FAIL [%]: % — %', v_rec.group_no, v_rec.label, v_rec.detail;
        END IF;
    END LOOP;
    RAISE NOTICE '============================================================';
    RAISE NOTICE 'TOTAL: % Passed | % Failed', v_pass_count, v_fail_count;

    IF v_fail_count > 0 THEN
        RAISE EXCEPTION 'FAIL: P4-0 SQL test suite had % failing group(s). See PASS/FAIL list above.', v_fail_count;
    END IF;
END $$;

ROLLBACK;
