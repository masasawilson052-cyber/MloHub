\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P4-1 SQL Test Pack: Restaurant Running Balance, Statement & Settlement v2
-- Uses proven-green fixture column sets from p40_core_rpc_guards.sql and
-- per-group BEGIN ... EXCEPTION isolation so ALL 10 PASS/FAIL lines print
-- in a single CI run before exiting non-zero on any failure.
-- ============================================================================

CREATE TEMP TABLE _p41_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_owner_a   UUID := '11111111-4100-4100-8100-000000000001';
    v_owner_b   UUID := '11111111-4100-4100-8100-000000000002';
    v_chef_a    UUID := '11111111-4100-4100-8100-000000000003';
    v_mgr_nofin UUID := '11111111-4100-4100-8100-000000000004';
    v_mgr_fin   UUID := '11111111-4100-4100-8100-000000000005';
    v_admin_1   UUID := '11111111-4100-4100-8100-000000000006';
    v_admin_2   UUID := '11111111-4100-4100-8100-000000000007';
    v_cust      UUID := '11111111-4100-4100-8100-000000000008';

    v_rest_a    VARCHAR(80) := 'rest_p41_alpha';
    v_rest_b    VARCHAR(80) := 'rest_p41_beta';
    v_branch_a  UUID := '22222222-4100-4100-8100-000000000001';
    v_branch_b  UUID := '22222222-4100-4100-8100-000000000002';

    v_day1 DATE := DATE '2026-12-01';
    v_day2 DATE := DATE '2026-12-02';
    v_day3 DATE := DATE '2026-12-03';
    v_d1_start TIMESTAMPTZ := (DATE '2026-12-01'::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_d1_end   TIMESTAMPTZ := (DATE '2026-12-02'::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_d2_start TIMESTAMPTZ := (DATE '2026-12-02'::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_d2_end   TIMESTAMPTZ := (DATE '2026-12-03'::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_d3_start TIMESTAMPTZ := (DATE '2026-12-03'::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_d3_end   TIMESTAMPTZ := (DATE '2026-12-04'::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');

    v_res JSONB;
    v_bal JSONB;
    v_batch_id UUID;
    v_adj_id UUID;
    v_sw_id UUID;
    v_blocked BOOLEAN;
    v_p1 JSONB;
    v_p2 JSONB;
    v_all JSONB;
    v_debit_sum BIGINT;
    v_credit_sum BIGINT;
    v_cnt INT;
    v_rec RECORD;
    v_failed INT := 0;
BEGIN
    -- ========================================================================
    -- 0. Shared Deterministic Fixtures (exact proven-green columns from p40)
    -- ========================================================================
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    VALUES
        (v_owner_a,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner_a@p41.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P41 Owner A"}'::jsonb),
        (v_owner_b,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner_b@p41.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P41 Owner B"}'::jsonb),
        (v_chef_a,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'chef_a@p41.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P41 Chef A"}'::jsonb),
        (v_mgr_nofin, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr_nf@p41.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P41 Mgr NoFin"}'::jsonb),
        (v_mgr_fin,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr_fin@p41.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P41 Mgr Fin"}'::jsonb),
        (v_admin_1,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin1@p41.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P41 Admin 1"}'::jsonb),
        (v_admin_2,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin2@p41.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P41 Admin 2"}'::jsonb),
        (v_cust,      '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust@p41.test',    'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P41 Cust"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, email, full_name, phone, role, roles)
    VALUES
        (v_owner_a,   'owner_a@p41.test', 'P41 Owner A',   '+255712410001', 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum]),
        (v_owner_b,   'owner_b@p41.test', 'P41 Owner B',   '+255712410002', 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum]),
        (v_chef_a,    'chef_a@p41.test',  'P41 Chef A',    '+255712410003', 'RESTAURANT_STAFF', ARRAY['RESTAURANT_STAFF'::public.user_role_enum]),
        (v_mgr_nofin, 'mgr_nf@p41.test',  'P41 Mgr NoFin', '+255712410004', 'RESTAURANT_STAFF', ARRAY['RESTAURANT_STAFF'::public.user_role_enum]),
        (v_mgr_fin,   'mgr_fin@p41.test', 'P41 Mgr Fin',   '+255712410005', 'RESTAURANT_STAFF', ARRAY['RESTAURANT_STAFF'::public.user_role_enum]),
        (v_admin_1,   'admin1@p41.test',  'P41 Admin 1',   '+255712410006', 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum]),
        (v_admin_2,   'admin2@p41.test',  'P41 Admin 2',   '+255712410007', 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum]),
        (v_cust,      'cust@p41.test',    'P41 Cust',      '+255712410008', 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum])
    ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, roles = EXCLUDED.roles;

    INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, launched_at, payout_schedule, payout_weekday)
    VALUES
        (v_rest_a, 'P41 Alpha Kitchen', 'p41-alpha-kitchen', 'Swahili', 'Sinza Mori, Dar es Salaam', v_owner_a, TRUE, TRUE, TRUE, now() - INTERVAL '60 days', 'DAILY', 2),
        (v_rest_b, 'P41 Beta Grill',    'p41-beta-grill',    'Grill',   'Mikocheni, Dar es Salaam',  v_owner_b, TRUE, TRUE, TRUE, now() - INTERVAL '60 days', 'DAILY', 2)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.restaurant_branches (id, restaurant_id, name, address, phone, opening_hours, is_active, operational_mode)
    VALUES
        (v_branch_a, v_rest_a, 'Alpha Main', 'Sinza Mori', '+255712410010', NULL, TRUE, 'OPEN'),
        (v_branch_b, v_rest_b, 'Beta Main',  'Mikocheni',  '+255712410011', NULL, TRUE, 'OPEN')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.restaurant_members (restaurant_id, user_id, role, is_active, permissions)
    VALUES
        (v_rest_a, v_owner_a,   'OWNER',   TRUE, ARRAY['ALL']),
        (v_rest_b, v_owner_b,   'OWNER',   TRUE, ARRAY['ALL']),
        (v_rest_a, v_chef_a,    'CHEF',    TRUE, ARRAY['MANAGE_ORDERS']),
        (v_rest_a, v_mgr_nofin, 'MANAGER', TRUE, ARRAY['MANAGE_ORDERS']),
        (v_rest_a, v_mgr_fin,   'MANAGER', TRUE, ARRAY['VIEW_FINANCE'])
    ON CONFLICT DO NOTHING;

    IF NOT EXISTS (SELECT 1 FROM public.platform_financial_settings) THEN
        INSERT INTO public.platform_financial_settings (settlement_engine, min_payout_amount_tzs)
        VALUES ('V1', 5000);
    ELSE
        UPDATE public.platform_financial_settings
        SET settlement_engine = 'V1', min_payout_amount_tzs = 5000;
    END IF;

    -- ========================================================================
    -- GROUP 1: RBAC & No Double-Posting Guard
    -- ========================================================================
    BEGIN
        v_blocked := FALSE;
        BEGIN
            SET LOCAL ROLE anon;
            PERFORM set_config('request.jwt.claims', '{}', true);
            PERFORM public.get_restaurant_balance(v_rest_a);
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'anon should be refused on get_restaurant_balance'; END IF;

        v_blocked := FALSE;
        BEGIN
            SET LOCAL ROLE authenticated;
            PERFORM set_config('request.jwt.claims', json_build_object('sub', v_chef_a, 'role', 'authenticated')::text, true);
            PERFORM public.get_restaurant_balance(v_rest_a);
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'CHEF should be refused on get_restaurant_balance'; END IF;

        v_blocked := FALSE;
        BEGIN
            SET LOCAL ROLE authenticated;
            PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr_nofin, 'role', 'authenticated')::text, true);
            PERFORM public.get_restaurant_balance(v_rest_a);
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Non-finance MANAGER should be refused'; END IF;

        v_blocked := FALSE;
        BEGIN
            SET LOCAL ROLE authenticated;
            PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_b, 'role', 'authenticated')::text, true);
            PERFORM public.get_restaurant_statement(v_rest_a, v_d1_start, v_d3_end, NULL, NULL, 20);
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Cross-restaurant OWNER should be refused'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr_fin, 'role', 'authenticated')::text, true);
        v_bal := public.get_restaurant_balance(v_rest_a);
        RESET ROLE;
        IF (v_bal->>'restaurant_id') <> v_rest_a THEN
            RAISE EXCEPTION 'Finance MANAGER should read balance';
        END IF;

        v_blocked := FALSE;
        BEGIN
            PERFORM public.post_restaurant_ledger_movement_internal(
                v_rest_a,
                'RESTAURANT_PAYABLE_CREDIT'::public.financial_entry_type_enum,
                'RESTAURANT_PAYABLE'::public.financial_account_type_enum,
                'CREDIT'::public.financial_direction_enum,
                10000,
                'p41:forbid_online_sale',
                'Must fail'
            );
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'post_restaurant_ledger_movement_internal must reject RESTAURANT_PAYABLE_CREDIT'; END IF;

        INSERT INTO _p41_results VALUES (1, 'RBAC & No Double-Posting Guard', TRUE, 'All 6 checks passed');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p41_results VALUES (1, 'RBAC & No Double-Posting Guard', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 2: No Double Count on Captured Online Order
    -- ========================================================================
    BEGIN
        INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, dining_option, status, payment_status, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs, created_at, updated_at)
        VALUES ('ord_p41_a1', 'MLO-P41-A1', v_cust, v_rest_a, v_branch_a, 'Takeaway', 'COMPLETED', 'SUCCESS', 20000, 0, 1000, 21000, v_d1_start + INTERVAL '2 hours', v_d1_start + INTERVAL '2 hours');

        INSERT INTO public.financial_posting_batches (batch_type, total_amount_tzs, is_balanced, idempotency_key)
        VALUES ('PAYMENT_COLLECTION', 18000, TRUE, 'p41:cap:a1')
        RETURNING id INTO v_batch_id;

        INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id, currency,
            amount_tzs, direction, account_type, description, occurred_at, idempotency_key
        ) VALUES
            (v_batch_id, 'RESTAURANT_PAYABLE_CREDIT', 'ORDER', 'ord_p41_a1', v_rest_a, 'TZS',
             18000, 'CREDIT', 'RESTAURANT_PAYABLE', 'Order ord_p41_a1 net payable', v_d1_start + INTERVAL '2 hours', 'p41:cap:a1:rest'),
            (v_batch_id, 'PAYMENT_COLLECTION', 'ORDER', 'ord_p41_a1', NULL, 'TZS',
             18000, 'DEBIT', 'PROVIDER_RECEIVABLE', 'Order ord_p41_a1 capture', v_d1_start + INTERVAL '2 hours', 'p41:cap:a1:prov');

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        v_bal := public.get_restaurant_balance(v_rest_a);
        RESET ROLE;

        IF (v_bal->>'pending_tzs')::BIGINT <> 18000
           OR (v_bal->>'available_tzs')::BIGINT <> 0
           OR (v_bal->>'owed_to_mlohub_tzs')::BIGINT <> 0 THEN
            RAISE EXCEPTION 'Expected pending=18000 available=0 owed=0, got %', v_bal;
        END IF;

        INSERT INTO _p41_results VALUES (2, 'No Double Count on Captured Order', TRUE, 'pending=18000 exact');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p41_results VALUES (2, 'No Double Count on Captured Order', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 3: Normal Day Settlement v2 + Duplicate Period Refused
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        v_res := public.calculate_merchant_settlement_v2(v_rest_a, v_d1_start, v_d1_end, v_day1);
        RESET ROLE;
        IF (v_res->>'net_payable_tzs')::BIGINT <> 18000
           OR (v_res->>'carried_out_balance_tzs')::BIGINT <> 0
           OR (v_res->>'status') <> 'PENDING_APPROVAL' THEN
            RAISE EXCEPTION 'Unexpected Day 1 settlement: %', v_res;
        END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        v_bal := public.get_restaurant_balance(v_rest_a);
        RESET ROLE;
        IF (v_bal->>'available_tzs')::BIGINT <> 18000 OR (v_bal->>'pending_tzs')::BIGINT <> 0 THEN
            RAISE EXCEPTION 'After settlement expected available=18000 pending=0, got %', v_bal;
        END IF;

        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.calculate_merchant_settlement_v2(v_rest_a, v_d1_start, v_d1_end, v_day1);
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN
            RAISE EXCEPTION 'Duplicate settlement for same period should be refused';
        END IF;

        INSERT INTO _p41_results VALUES (3, 'Normal Day Settlement v2 & Unique Period', TRUE, 'net=18000, duplicate refused');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p41_results VALUES (3, 'Normal Day Settlement v2 & Unique Period', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 4: Refund After Payout -> Negative Carry -> Recovery Next Day
    -- ========================================================================
    BEGIN
        UPDATE public.merchant_settlements
        SET status = 'PAID'::public.merchant_settlement_status_enum
        WHERE restaurant_id = v_rest_a AND settlement_date = v_day1;

        INSERT INTO public.financial_posting_batches (batch_type, total_amount_tzs, is_balanced, idempotency_key)
        VALUES ('REFUND_REVERSAL', 12000, TRUE, 'p41:ref:a2')
        RETURNING id INTO v_batch_id;

        INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id, currency,
            amount_tzs, direction, account_type, description, occurred_at, idempotency_key
        ) VALUES
            (v_batch_id, 'REFUND_REVERSAL', 'REFUND', 'ref_p41_a2', v_rest_a, 'TZS',
             12000, 'DEBIT', 'RESTAURANT_PAYABLE', 'Post-payout refund debit', v_d2_start + INTERVAL '3 hours', 'p41:ref:a2:rest'),
            (v_batch_id, 'REFUND_REVERSAL', 'REFUND', 'ref_p41_a2', NULL, 'TZS',
             12000, 'CREDIT', 'REFUND_PAYABLE', 'Post-payout refund customer credit', v_d2_start + INTERVAL '3 hours', 'p41:ref:a2:cust');

        PERFORM public.post_restaurant_ledger_movement_internal(
            v_rest_a,
            'CASH_COMMISSION_DUE'::public.financial_entry_type_enum,
            'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum,
            'DEBIT'::public.financial_direction_enum,
            3000,
            'p41:cash_comm:a2',
            'Cash order commission due',
            'ORDER',
            'ord_p41_cash2'
        );

        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        v_res := public.calculate_merchant_settlement_v2(v_rest_a, v_d2_start, clock_timestamp() + INTERVAL '1 second', v_day2);
        RESET ROLE;
        IF (v_res->>'net_payable_tzs')::BIGINT <> 0
           OR (v_res->>'carried_out_balance_tzs')::BIGINT <> -15000
           OR (v_res->>'carry_reason') <> 'NEGATIVE_BALANCE_CARRIED_FORWARD' THEN
            RAISE EXCEPTION 'Expected negative carry -15000, got %', v_res;
        END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        v_bal := public.get_restaurant_balance(v_rest_a);
        RESET ROLE;
        IF (v_bal->>'owed_to_mlohub_tzs')::BIGINT <> 15000 THEN
            RAISE EXCEPTION 'Expected owed_to_mlohub=15000, got %', v_bal;
        END IF;

        INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, dining_option, status, payment_status, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs, created_at, updated_at)
        VALUES ('ord_p41_a3', 'MLO-P41-A3', v_cust, v_rest_a, v_branch_a, 'Takeaway', 'COMPLETED', 'SUCCESS', 28000, 0, 1000, 29000, clock_timestamp() + INTERVAL '2 seconds', clock_timestamp() + INTERVAL '2 seconds');

        INSERT INTO public.financial_posting_batches (batch_type, total_amount_tzs, is_balanced, idempotency_key)
        VALUES ('PAYMENT_COLLECTION', 25000, TRUE, 'p41:cap:a3')
        RETURNING id INTO v_batch_id;

        INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id, currency,
            amount_tzs, direction, account_type, description, occurred_at, idempotency_key
        ) VALUES
            (v_batch_id, 'RESTAURANT_PAYABLE_CREDIT', 'ORDER', 'ord_p41_a3', v_rest_a, 'TZS',
             25000, 'CREDIT', 'RESTAURANT_PAYABLE', 'Order ord_p41_a3 net payable', clock_timestamp() + INTERVAL '2 seconds', 'p41:cap:a3:rest'),
            (v_batch_id, 'PAYMENT_COLLECTION', 'ORDER', 'ord_p41_a3', NULL, 'TZS',
             25000, 'DEBIT', 'PROVIDER_RECEIVABLE', 'Order ord_p41_a3 capture', clock_timestamp() + INTERVAL '2 seconds', 'p41:cap:a3:prov');

        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        v_res := public.calculate_merchant_settlement_v2(
            v_rest_a,
            clock_timestamp() + INTERVAL '1 second',
            clock_timestamp() + INTERVAL '10 seconds',
            v_day3
        );
        RESET ROLE;
        IF (v_res->>'carried_in_balance_tzs')::BIGINT <> -15000
           OR (v_res->>'net_payable_tzs')::BIGINT <> 10000
           OR (v_res->>'carried_out_balance_tzs')::BIGINT <> 0
           OR (v_res->>'status') <> 'PENDING_APPROVAL' THEN
            RAISE EXCEPTION 'Expected recovery net=10000 carry_out=0, got %', v_res;
        END IF;

        INSERT INTO _p41_results VALUES (4, 'Negative Carry & Recovery Settlement v2', TRUE, 'carried -15000 -> recovered +10000');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p41_results VALUES (4, 'Negative Carry & Recovery Settlement v2', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 5: Minimum Payout Carry (< TZS 5,000)
    -- ========================================================================
    BEGIN
        INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, dining_option, status, payment_status, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs, created_at, updated_at)
        VALUES
            ('ord_p41_b1', 'MLO-P41-B1', v_cust, v_rest_b, v_branch_b, 'Takeaway', 'COMPLETED', 'SUCCESS', 3500, 0, 500, 4000, v_d1_start + INTERVAL '4 hours', v_d1_start + INTERVAL '4 hours'),
            ('ord_p41_b2', 'MLO-P41-B2', v_cust, v_rest_b, v_branch_b, 'Takeaway', 'COMPLETED', 'SUCCESS', 3300, 0, 500, 3800, v_d2_start + INTERVAL '4 hours', v_d2_start + INTERVAL '4 hours');

        INSERT INTO public.financial_posting_batches (batch_type, total_amount_tzs, is_balanced, idempotency_key)
        VALUES ('PAYMENT_COLLECTION', 3200, TRUE, 'p41:cap:b1') RETURNING id INTO v_batch_id;
        INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id, currency,
            amount_tzs, direction, account_type, description, occurred_at, idempotency_key
        ) VALUES
            (v_batch_id, 'RESTAURANT_PAYABLE_CREDIT', 'ORDER', 'ord_p41_b1', v_rest_b, 'TZS', 3200, 'CREDIT', 'RESTAURANT_PAYABLE', 'Small order b1', v_d1_start + INTERVAL '4 hours', 'p41:cap:b1:rest'),
            (v_batch_id, 'PAYMENT_COLLECTION', 'ORDER', 'ord_p41_b1', NULL, 'TZS', 3200, 'DEBIT', 'PROVIDER_RECEIVABLE', 'Small order b1', v_d1_start + INTERVAL '4 hours', 'p41:cap:b1:prov');

        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        v_res := public.calculate_merchant_settlement_v2(v_rest_b, v_d1_start, v_d1_end, v_day1);
        RESET ROLE;
        IF (v_res->>'net_payable_tzs')::BIGINT <> 0
           OR (v_res->>'carried_out_balance_tzs')::BIGINT <> 3200
           OR (v_res->>'carry_reason') <> 'BELOW_MINIMUM_PAYOUT_THRESHOLD' THEN
            RAISE EXCEPTION 'Expected below-min carry 3200, got %', v_res;
        END IF;

        INSERT INTO public.financial_posting_batches (batch_type, total_amount_tzs, is_balanced, idempotency_key)
        VALUES ('PAYMENT_COLLECTION', 3000, TRUE, 'p41:cap:b2') RETURNING id INTO v_batch_id;
        INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id, currency,
            amount_tzs, direction, account_type, description, occurred_at, idempotency_key
        ) VALUES
            (v_batch_id, 'RESTAURANT_PAYABLE_CREDIT', 'ORDER', 'ord_p41_b2', v_rest_b, 'TZS', 3000, 'CREDIT', 'RESTAURANT_PAYABLE', 'Small order b2', v_d2_start + INTERVAL '4 hours', 'p41:cap:b2:rest'),
            (v_batch_id, 'PAYMENT_COLLECTION', 'ORDER', 'ord_p41_b2', NULL, 'TZS', 3000, 'DEBIT', 'PROVIDER_RECEIVABLE', 'Small order b2', v_d2_start + INTERVAL '4 hours', 'p41:cap:b2:prov');

        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        v_res := public.calculate_merchant_settlement_v2(v_rest_b, v_d2_start, v_d2_end, v_day2);
        RESET ROLE;
        IF (v_res->>'carried_in_balance_tzs')::BIGINT <> 3200
           OR (v_res->>'net_payable_tzs')::BIGINT <> 6200
           OR (v_res->>'status') <> 'PENDING_APPROVAL' THEN
            RAISE EXCEPTION 'Expected combined payout 6200, got %', v_res;
        END IF;

        INSERT INTO _p41_results VALUES (5, 'Minimum Payout Carry Forward', TRUE, '3200 carried -> 6200 released');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p41_results VALUES (5, 'Minimum Payout Carry Forward', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 6: Weekly Payout Schedule
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_b, 'role', 'authenticated')::text, true);
        v_res := public.update_restaurant_payout_schedule_secure(v_rest_b, 'WEEKLY', 2::SMALLINT);
        RESET ROLE;

        IF (v_res->>'payout_schedule') <> 'WEEKLY'
           OR EXTRACT(DOW FROM (v_res->>'next_payout_date')::DATE)::INT <> 2 THEN
            RAISE EXCEPTION 'Weekly schedule next_payout_date must be Tuesday (DOW=2), got %', v_res;
        END IF;

        SELECT COUNT(*) INTO v_cnt
        FROM public.notifications
        WHERE user_id = v_owner_b AND type = 'PAYOUT_SCHEDULE_UPDATED';
        IF v_cnt < 1 THEN
            RAISE EXCEPTION 'Expected owner notification on schedule update';
        END IF;

        INSERT INTO _p41_results VALUES (6, 'Weekly Payout Schedule & Notification', TRUE, 'next_payout_date DOW=2, notified');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p41_results VALUES (6, 'Weekly Payout Schedule & Notification', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 7: Two-Admin Manual Adjustment (Maker-Checker)
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.request_restaurant_adjustment_secure(v_rest_a, 'CREDIT_RESTAURANT', 4000, 'Promo rebate correction');
        v_adj_id := (v_res->>'adjustment_id')::UUID;

        v_blocked := FALSE;
        BEGIN
            PERFORM public.approve_restaurant_adjustment_secure(v_adj_id, TRUE, NULL);
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Same admin must not approve own adjustment'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_2, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.approve_restaurant_adjustment_secure(v_adj_id, TRUE, NULL);
        IF (v_res->>'status') <> 'APPROVED' OR (v_res->>'batch_id') IS NULL THEN
            RAISE EXCEPTION 'Second admin approval failed: %', v_res;
        END IF;
        v_res := public.approve_restaurant_adjustment_secure(v_adj_id, TRUE, NULL);
        RESET ROLE;
        IF COALESCE((v_res->>'idempotent')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'Second approval call must be idempotent: %', v_res;
        END IF;

        INSERT INTO _p41_results VALUES (7, 'Two-Admin Manual Adjustment', TRUE, 'self-approve blocked, 2nd admin posted once');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p41_results VALUES (7, 'Two-Admin Manual Adjustment', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 8: Engine Switch (V1 active => V2 no-op, V2 active => V1 no-op)
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        v_res := public.run_settlements_v2_job(v_day3);
        RESET ROLE;
        IF COALESCE((v_res->>'skipped_engine')::BOOLEAN, FALSE) IS NOT TRUE
           OR (v_res->>'created_count')::INT <> 0 THEN
            RAISE EXCEPTION 'V2 job must skip while V1 active: %', v_res;
        END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.request_settlement_engine_switch_secure('V2', 'Switch to Settlement v2 after parallel test');
        v_sw_id := (v_res->>'request_id')::UUID;

        v_blocked := FALSE;
        BEGIN
            PERFORM public.approve_settlement_engine_switch_secure(v_sw_id, TRUE);
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Same admin must not approve engine switch'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_2, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.approve_settlement_engine_switch_secure(v_sw_id, TRUE);
        RESET ROLE;
        IF (v_res->>'active_engine') <> 'V2' THEN
            RAISE EXCEPTION 'Engine should be V2 after second admin approval: %', v_res;
        END IF;

        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        v_res := public.run_daily_merchant_settlements_job(v_day3);
        RESET ROLE;
        IF COALESCE((v_res->>'skipped_engine')::BOOLEAN, FALSE) IS NOT TRUE
           OR (v_res->>'created_count')::INT <> 0 THEN
            RAISE EXCEPTION 'V1 job must skip while V2 active: %', v_res;
        END IF;

        INSERT INTO _p41_results VALUES (8, 'Two-Admin Settlement Engine Switch', TRUE, 'V1/V2 mutual exclusion verified');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p41_results VALUES (8, 'Two-Admin Settlement Engine Switch', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 9: Safe Opening Balance Dry-Run, Needs-Review Guard & Explicit Apply
    -- ========================================================================
    BEGIN
        -- Create two clean restaurants:
        --   rest_p41_seeded   : has a seeded order with payment_status='SUCCESS' and NO payments row
        --   rest_p41_captured : has a real webhook-verified SELCOM payment + snapshot (pre-ledger)
        INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, launched_at, payout_schedule, payout_weekday)
        VALUES
            ('rest_p41_seeded',   'P41 Seeded Only',   'p41-seeded-only',   'Swahili', 'Sinza',     v_owner_a, TRUE, TRUE, TRUE, now() - INTERVAL '60 days', 'DAILY', 2),
            ('rest_p41_captured', 'P41 Real Captured', 'p41-real-captured', 'Swahili', 'Mikocheni', v_owner_b, TRUE, TRUE, TRUE, now() - INTERVAL '60 days', 'DAILY', 2);

        INSERT INTO public.restaurant_branches (id, restaurant_id, name, address, phone, opening_hours, is_active, operational_mode)
        VALUES
            ('22222222-4100-4100-8100-000000000003', 'rest_p41_seeded',   'Seeded Main',   'Sinza',     '+255712410012', NULL, TRUE, 'OPEN'),
            ('22222222-4100-4100-8100-000000000004', 'rest_p41_captured', 'Captured Main', 'Mikocheni', '+255712410013', NULL, TRUE, 'OPEN');

        -- Seeded order (payment_status='SUCCESS', NO payments row)
        INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, dining_option, status, payment_status, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs, created_at, updated_at)
        VALUES
            ('ord_p41_seed_1', 'MLO-P41-SEED1', v_cust, 'rest_p41_seeded',   '22222222-4100-4100-8100-000000000003', 'Takeaway', 'COMPLETED', 'SUCCESS', 20000, 0, 1000, 21000, v_d1_start, v_d1_start),
            ('ord_p41_cap_1',  'MLO-P41-CAP1',  v_cust, 'rest_p41_captured', '22222222-4100-4100-8100-000000000004', 'Takeaway', 'COMPLETED', 'SUCCESS', 15000, 0,  750, 15750, v_d1_start, v_d1_start);

        -- Real webhook-verified SELCOM payment + order_financial_snapshots (pre-ledger: no ledger row yet)
        INSERT INTO public.payments (
            id, order_id, user_id, restaurant_id,
            amount_tzs, platform_commission_tzs, net_restaurant_payout_tzs,
            payment_method, method_code, payment_type, phone_number,
            status, provider, provider_reference, merchant_reference, idempotency_key,
            webhook_verified, paid_at, confirmed_at, metadata, created_at, updated_at
        ) VALUES (
            'pay_p41_cap_1', 'ord_p41_cap_1', v_cust, 'rest_p41_captured',
            15750, 750, 14250,
            'M_PESA'::public.payment_method_enum, 'MPESA', 'ORDER_FULL', '+255712410008',
            'SUCCESS', 'SELCOM', 'GW-P41-CAP1', 'REF-P41-CAP1', 'idem_p41_cap_1',
            TRUE, v_d1_start, v_d1_start, '{}'::jsonb, v_d1_start, v_d1_start
        );

        INSERT INTO public.order_financial_snapshots (
            order_id, restaurant_id, payment_id,
            gross_food_sales_tzs, customer_service_fee_tzs, restaurant_delivery_fee_tzs,
            discount_tzs, platform_commission_tzs, restaurant_net_payable_tzs,
            commission_basis_points_snapshot, currency
        ) VALUES (
            'ord_p41_cap_1', 'rest_p41_captured', 'pay_p41_cap_1',
            15000, 750, 0,
            0, 750, 14250,
            500, 'TZS'
        );

        -- 9a. Dry-run on seeded restaurant (finance/super admin + AAL2): gap=0, counted=0, needs_review=1, reason=NEEDS_REVIEW
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.compute_opening_balances_secure(TRUE, ARRAY['rest_p41_seeded']::VARCHAR(80)[]);
        IF (v_res->>'applied_count')::INT <> 0
           OR (v_res->'rows'->0->>'counted_orders')::INT <> 0
           OR (v_res->'rows'->0->>'needs_review_orders')::INT <> 1
           OR (v_res->'rows'->0->>'gap_tzs')::BIGINT <> 0
           OR (v_res->'rows'->0->>'reason') <> 'NEEDS_REVIEW' THEN
            RESET ROLE;
            RAISE EXCEPTION 'Seeded order must give gap=0 and needs_review=1, got %', v_res;
        END IF;

        -- 9b. Dry-run on real captured pre-ledger restaurant: counted=1, needs_review=0, gap=14250
        v_res := public.compute_opening_balances_secure(TRUE, ARRAY['rest_p41_captured']::VARCHAR(80)[]);
        IF (v_res->'rows'->0->>'counted_orders')::INT <> 1
           OR (v_res->'rows'->0->>'needs_review_orders')::INT <> 0
           OR (v_res->'rows'->0->>'expected_net_tzs')::BIGINT <> 14250
           OR (v_res->'rows'->0->>'gap_tzs')::BIGINT <> 14250
           OR (v_res->'rows'->0->>'reason') <> 'PRE_LEDGER_PAYABLE_GAP' THEN
            RESET ROLE;
            RAISE EXCEPTION 'Real captured payment must give gap=14250, got %', v_res;
        END IF;

        -- 9c. Apply without p_restaurant_ids (apply-all) is REFUSED
        v_blocked := FALSE;
        BEGIN
            PERFORM public.compute_opening_balances_secure(FALSE, NULL);
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Apply-all (NULL p_restaurant_ids) must be refused'; END IF;

        -- 9d. Apply on restaurant with needs_review > 0 is REFUSED (409)
        v_blocked := FALSE;
        BEGIN
            PERFORM public.compute_opening_balances_secure(FALSE, ARRAY['rest_p41_seeded']::VARCHAR(80)[]);
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Apply on restaurant with needs_review > 0 must be refused'; END IF;

        -- 9e. Apply on clean captured restaurant twice: 1st applies 14250, 2nd is idempotent (0)
        v_res := public.compute_opening_balances_secure(FALSE, ARRAY['rest_p41_captured']::VARCHAR(80)[]);
        IF (v_res->>'applied_count')::INT <> 1 THEN
            RAISE EXCEPTION 'First apply on clean captured restaurant expected applied_count=1, got %', v_res;
        END IF;
        v_res := public.compute_opening_balances_secure(FALSE, ARRAY['rest_p41_captured']::VARCHAR(80)[]);
        RESET ROLE;

        IF (v_res->>'applied_count')::INT <> 0 THEN
            RAISE EXCEPTION 'Second apply must be idempotent (applied_count=0), got %', v_res;
        END IF;

        SELECT COUNT(*) INTO v_cnt
        FROM public.financial_posting_batches
        WHERE idempotency_key = 'opening_balance:rest_p41_captured';
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'Expected exactly 1 opening_balance batch for rest_p41_captured, got %', v_cnt;
        END IF;

        INSERT INTO _p41_results VALUES (9, 'Safe Opening Balance & Needs-Review Guard', TRUE, 'seeded=gap0/review1, captured=14250, apply-all & review refused, idempotent');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p41_results VALUES (9, 'Safe Opening Balance & Needs-Review Guard', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 10: Statement Pagination Exactness + 12-Month Cap + Global DEBIT=CREDIT
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.get_restaurant_statement(
                v_rest_a,
                v_d1_start - INTERVAL '400 days',
                v_d1_start,
                NULL, NULL, 50
            );
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE;
        END;
        IF NOT v_blocked THEN
            RESET ROLE;
            RAISE EXCEPTION 'Statement range > 12 months should be refused';
        END IF;

        v_all := public.get_restaurant_statement(v_rest_a, v_d1_start, clock_timestamp() + INTERVAL '1 hour', NULL, NULL, 50);
        v_p1  := public.get_restaurant_statement(v_rest_a, v_d1_start, clock_timestamp() + INTERVAL '1 hour', NULL, NULL, 2);
        IF COALESCE((v_p1->>'has_more')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RESET ROLE;
            RAISE EXCEPTION 'Expected has_more=true on page 1 with limit=2, got %', v_p1;
        END IF;
        v_p2 := public.get_restaurant_statement(
            v_rest_a,
            v_d1_start,
            clock_timestamp() + INTERVAL '1 hour',
            (v_p1->>'next_cursor_at')::TIMESTAMPTZ,
            (v_p1->>'next_cursor_id')::UUID,
            50
        );
        RESET ROLE;

        IF ((v_p1->'rows'->0->>'running_balance_tzs')::BIGINT <> (v_all->'rows'->0->>'running_balance_tzs')::BIGINT)
           OR ((v_p1->'rows'->1->>'running_balance_tzs')::BIGINT <> (v_all->'rows'->1->>'running_balance_tzs')::BIGINT)
           OR ((v_p2->'rows'->0->>'running_balance_tzs')::BIGINT <> (v_all->'rows'->2->>'running_balance_tzs')::BIGINT)
           OR ((v_p2->'rows'->0->>'id') <> (v_all->'rows'->2->>'id')) THEN
            RAISE EXCEPTION 'Running balance mismatch across cursor pages! all=%, p1=%, p2=%', v_all, v_p1, v_p2;
        END IF;

        SELECT
            COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'DEBIT'), 0),
            COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'CREDIT'), 0)
        INTO v_debit_sum, v_credit_sum
        FROM public.financial_ledger_entries;

        IF v_debit_sum <> v_credit_sum THEN
            RAISE EXCEPTION 'Ledger out of balance! DEBIT=% CREDIT=%', v_debit_sum, v_credit_sum;
        END IF;

        INSERT INTO _p41_results VALUES (10, 'Statement Pagination & Global DEBIT=CREDIT', TRUE, 'exact across pages, DEBIT=CREDIT=' || v_debit_sum);
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p41_results VALUES (10, 'Statement Pagination & Global DEBIT=CREDIT', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- SUMMARY REPORT (prints ALL 10 groups, then fails if any failed)
    -- ========================================================================
    FOR v_rec IN SELECT * FROM _p41_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        ELSE
            RAISE NOTICE 'FAIL [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
            v_failed := v_failed + 1;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P4-1 SQL test suite failed: % group(s) failed (see NOTICE lines above).', v_failed;
    END IF;
END;
$$;

ROLLBACK;
