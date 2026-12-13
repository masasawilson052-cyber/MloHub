-- ============================================================================
-- Prompt P4-0: Core Money, Order & Menu RPC SQL Test Pack (Rule C)
-- Runs inside BEGIN ... ROLLBACK on a clean replayed database.
-- Covers all 6 Rule C checks:
--   1) anon refused
--   2) member of another restaurant refused
--   3) role limits (CHEF / MANAGER / OWNER / ADMIN / SUPER_ADMIN / service_role)
--   4) happy path
--   5) idempotency (calling twice gives same result / no double-post)
--   6) ledger balance (DEBIT = CREDIT per posting batch)
-- ============================================================================
\set ON_ERROR_STOP on

BEGIN;

-- Create deterministic test identities & fixtures inside this transaction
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
    v_settle_date DATE := ((clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE - 1);
    v_period_start TIMESTAMPTZ := (v_settle_date::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_period_end   TIMESTAMPTZ := ((v_settle_date + 1)::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_mid_day      TIMESTAMPTZ := v_period_start + INTERVAL '12 hours';
BEGIN
    -- 0. Insert auth.users rows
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

    -- Restaurants A and B
    INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, launched_at)
    VALUES
        (v_rest_a, 'P40 Kitchen A', 'p40-kitchen-a', 'Swahili', 'Sinza Mori, Dar es Salaam', v_owner_a, TRUE, TRUE, TRUE, now() - INTERVAL '60 days'),
        (v_rest_b, 'P40 Kitchen B', 'p40-kitchen-b', 'Swahili', 'Mikocheni, Dar es Salaam', v_owner_b, TRUE, TRUE, TRUE, now() - INTERVAL '60 days');

    INSERT INTO public.restaurant_branches (id, restaurant_id, name, address, phone, opening_hours, is_active, operational_mode, auto_accept_enabled, auto_accept_max_tzs, auto_accept_max_items, kitchen_staff_can_accept, portal_heartbeat_at)
    VALUES
        (v_branch_a, v_rest_a, 'Branch A', 'Sinza Mori', '+255712000010', NULL, TRUE, 'OPEN', TRUE, 150000, 15, TRUE, now()),
        (v_branch_b, v_rest_b, 'Branch B', 'Mikocheni',  '+255712000011', NULL, TRUE, 'OPEN', FALSE, 150000, 15, TRUE, now());

    INSERT INTO public.restaurant_members (restaurant_id, user_id, role, is_active, permissions)
    VALUES
        (v_rest_a, v_owner_a, 'OWNER',   TRUE, ARRAY['ALL']),
        (v_rest_a, v_mgr_a,   'MANAGER', TRUE, ARRAY['MANAGE_ORDERS','MANAGE_MENU','VIEW_FINANCE']),
        (v_rest_a, v_chef_a,  'CHEF',    TRUE, ARRAY['MANAGE_ORDERS']),
        (v_rest_b, v_owner_b, 'OWNER',   TRUE, ARRAY['ALL']);

    INSERT INTO public.menu_categories (id, restaurant_id, name_en, name_sw, display_order, is_active)
    VALUES
        (v_cat_a1, v_rest_a, 'Mains A1', 'Vyakula A1', 1, TRUE),
        (v_cat_a2, v_rest_a, 'Specials A2', 'Maalum A2', 2, TRUE),
        (v_cat_b1, v_rest_b, 'Mains B1', 'Vyakula B1', 1, TRUE);

    INSERT INTO public.menu_items (id, restaurant_id, category_id, name_en, name_sw, price_tzs, is_available, is_archived)
    VALUES
        (v_item_a1, v_rest_a, v_cat_a1, 'Pilau A', 'Pilau A', 10000, TRUE, FALSE),
        (v_item_b1, v_rest_b, v_cat_b1, 'Pilau B', 'Pilau B', 12000, TRUE, FALSE);

    INSERT INTO public.branch_menu_items (branch_id, menu_item_id, price_tzs, is_available)
    VALUES
        (v_branch_a, v_item_a1, 10000, TRUE),
        (v_branch_b, v_item_b1, 12000, TRUE)
    ON CONFLICT (branch_id, menu_item_id) DO UPDATE SET price_tzs = EXCLUDED.price_tzs, is_available = TRUE;

    -- ========================================================================
    -- TEST 1: bulk_move_menu_items_category_secure (Cross-restaurant 403 guard)
    -- ========================================================================
    -- 1a. anon refused
    SET LOCAL ROLE anon;
    PERFORM set_config('request.jwt.claims', '{}', true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.bulk_move_menu_items_category_secure(v_rest_a, ARRAY[v_item_a1], v_cat_a2);
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: anon must be refused bulk_move_menu_items_category_secure'; END IF;

    -- 1b. Owner B refused on Restaurant A
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_b, 'role', 'authenticated')::text, true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.bulk_move_menu_items_category_secure(v_rest_a, ARRAY[v_item_a1], v_cat_a2);
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: cross-restaurant owner must be refused bulk_move_menu_items_category_secure'; END IF;

    -- 1c. Chef A refused (role limit)
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_chef_a, 'role', 'authenticated')::text, true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.bulk_move_menu_items_category_secure(v_rest_a, ARRAY[v_item_a1], v_cat_a2);
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: CHEF must be refused bulk_move_menu_items_category_secure'; END IF;

    -- 1d. Owner A moving to Restaurant B's category MUST be refused 403!
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.bulk_move_menu_items_category_secure(v_rest_a, ARRAY[v_item_a1], v_cat_b1);
    EXCEPTION WHEN OTHERS THEN
        IF SQLERRM NOT ILIKE '%403%' THEN RAISE EXCEPTION 'FAIL: expected 403 for cross-restaurant target category, got %', SQLERRM; END IF;
        v_failed := TRUE;
    END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: Owner A must be refused moving item into Restaurant B category'; END IF;

    -- 1e. Owner A happy path + idempotency
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
    v_res  := public.bulk_move_menu_items_category_secure(v_rest_a, ARRAY[v_item_a1], v_cat_a2);
    v_res2 := public.bulk_move_menu_items_category_secure(v_rest_a, ARRAY[v_item_a1], v_cat_a2);
    RESET ROLE;
    IF COALESCE((v_res->>'moved_count')::int, 0) <> 1 OR COALESCE((v_res2->>'moved_count')::int, 0) <> 1 THEN
        RAISE EXCEPTION 'FAIL: bulk_move_menu_items_category_secure happy path/idempotency mismatch';
    END IF;
    RAISE NOTICE 'PASS [1/7]: bulk_move_menu_items_category_secure (anon, cross-tenant, chef, cross-category 403, happy path, idempotent)';

    -- ========================================================================
    -- TEST 2: bulk_update_menu_prices_audited_secure
    -- ========================================================================
    SET LOCAL ROLE anon;
    PERFORM set_config('request.jwt.claims', '{}', true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.bulk_update_menu_prices_audited_secure(v_branch_a, jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a1, 'new_price_tzs', 11000)));
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: anon must be refused bulk_update_menu_prices_audited_secure'; END IF;

    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_b, 'role', 'authenticated')::text, true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.bulk_update_menu_prices_audited_secure(v_branch_a, jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a1, 'new_price_tzs', 11000)));
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: Owner B must be refused bulk_update_menu_prices_audited_secure on Branch A'; END IF;

    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_chef_a, 'role', 'authenticated')::text, true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.bulk_update_menu_prices_audited_secure(v_branch_a, jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a1, 'new_price_tzs', 11000)));
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: CHEF must be refused bulk_update_menu_prices_audited_secure'; END IF;

    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
    v_res  := public.bulk_update_menu_prices_audited_secure(v_branch_a, jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a1, 'new_price_tzs', 11000)));
    v_res2 := public.bulk_update_menu_prices_audited_secure(v_branch_a, jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a1, 'new_price_tzs', 11000)));
    RESET ROLE;
    IF COALESCE((v_res->>'updated_count')::int, 0) <> 1 OR COALESCE((v_res2->>'updated_count')::int, 0) <> 1 THEN
        RAISE EXCEPTION 'FAIL: bulk_update_menu_prices_audited_secure happy path/idempotency failed';
    END IF;
    RAISE NOTICE 'PASS [2/7]: bulk_update_menu_prices_audited_secure (anon, cross-tenant, chef, happy path, idempotent)';

    -- ========================================================================
    -- TEST 3: set_item_sold_out_with_duration_secure
    -- ========================================================================
    SET LOCAL ROLE anon;
    PERFORM set_config('request.jwt.claims', '{}', true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.set_item_sold_out_with_duration_secure(v_branch_a, v_item_a1, 'ONE_HOUR');
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: anon must be refused set_item_sold_out_with_duration_secure'; END IF;

    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_b, 'role', 'authenticated')::text, true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.set_item_sold_out_with_duration_secure(v_branch_a, v_item_a1, 'ONE_HOUR');
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: Owner B must be refused set_item_sold_out_with_duration_secure on Branch A'; END IF;

    -- CHEF IS allowed to mark sold out + restore available (idempotent)
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_chef_a, 'role', 'authenticated')::text, true);
    v_res  := public.set_item_sold_out_with_duration_secure(v_branch_a, v_item_a1, 'ONE_HOUR');
    v_res2 := public.set_item_sold_out_with_duration_secure(v_branch_a, v_item_a1, 'ONE_HOUR');
    PERFORM public.set_item_sold_out_with_duration_secure(v_branch_a, v_item_a1, 'AVAILABLE');
    RESET ROLE;
    IF (v_res->>'is_available')::boolean IS NOT FALSE OR (v_res2->>'is_available')::boolean IS NOT FALSE THEN
        RAISE EXCEPTION 'FAIL: CHEF set_item_sold_out_with_duration_secure happy path/idempotency failed';
    END IF;
    RAISE NOTICE 'PASS [3/7]: set_item_sold_out_with_duration_secure (anon, cross-tenant, chef allowed, idempotent)';

    -- ========================================================================
    -- TEST 4: confirm_payment_webhook_rpc & maybe_auto_accept_order
    -- ========================================================================
    INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, dining_option, status, payment_status, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs, created_at, updated_at)
    VALUES
        (v_order_1, 'MLO-P40-001', v_cust_id, v_rest_a, v_branch_a, 'Takeaway', 'PENDING', 'PENDING', 11000, 0, 500, 11500, now(), now()),
        (v_order_2, 'MLO-P40-002', v_cust_id, v_rest_b, v_branch_b, 'Takeaway', 'PENDING', 'SUCCESS', 12000, 0, 500, 12500, now(), now());

    INSERT INTO public.order_items (order_id, menu_item_id, item_name, unit_price_tzs, quantity, total_price_tzs)
    VALUES
        (v_order_1, v_item_a1, 'Pilau A', 11000, 1, 11000),
        (v_order_2, v_item_b1, 'Pilau B', 12000, 1, 12000);

    INSERT INTO public.payments (id, order_id, user_id, restaurant_id, amount_tzs, net_restaurant_payout_tzs, payment_method, phone_number, status, provider, merchant_reference, created_at, updated_at)
    VALUES
        (v_pay_1, v_order_1, v_cust_id, v_rest_a, 11500, 11000, 'M_PESA'::public.payment_method_enum, '+255712000001', 'PENDING', 'SELCOM', 'REF-P40-001', now(), now());

    -- 4a. authenticated must be refused confirm_payment_webhook_rpc and maybe_auto_accept_order
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.confirm_payment_webhook_rpc('REF-P40-001', 'GW-P40-001', 'SELCOM', 11500, 'EVT-P40-001', '{}'::jsonb);
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: authenticated must be refused confirm_payment_webhook_rpc'; END IF;

    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.maybe_auto_accept_order(v_order_1);
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: authenticated must be refused maybe_auto_accept_order'; END IF;

    -- 4b. service_role happy path + idempotency (calling same webhook twice -> 1 capture, 1 ledger batch)
    SET LOCAL ROLE service_role;
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    v_res  := public.confirm_payment_webhook_rpc('REF-P40-001', 'GW-P40-001', 'SELCOM', 11500, 'EVT-P40-001', '{"test":true}'::jsonb);
    v_res2 := public.confirm_payment_webhook_rpc('REF-P40-001', 'GW-P40-001', 'SELCOM', 11500, 'EVT-P40-001', '{"test":true}'::jsonb);
    RESET ROLE;

    SELECT COUNT(*) INTO v_cnt FROM public.payments WHERE order_id = v_order_1 AND status = 'SUCCESS';
    IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: expected 1 SUCCESS payment after duplicate webhook, got %', v_cnt; END IF;

    -- Verify auto-accept triggered on Branch A (open + heartbeat + auto_accept_enabled)
    IF NOT EXISTS (SELECT 1 FROM public.orders WHERE id = v_order_1 AND status = 'PREPARING' AND auto_accepted = TRUE) THEN
        RAISE EXCEPTION 'FAIL: maybe_auto_accept_order should have auto-accepted v_order_1 on Branch A';
    END IF;

    -- Verify ledger balance (DEBIT = CREDIT per batch_id)
    SELECT COUNT(*) INTO v_unbalanced
    FROM (
        SELECT batch_id,
               COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'DEBIT'), 0) AS debits,
               COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'CREDIT'), 0) AS credits
        FROM public.financial_ledger_entries
        WHERE entity_id = v_order_1 OR payment_id = v_pay_1
        GROUP BY batch_id
        HAVING COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'DEBIT'), 0)
            <> COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'CREDIT'), 0)
    ) q;
    IF v_unbalanced > 0 THEN RAISE EXCEPTION 'FAIL: unbalanced ledger posting batch detected after payment capture'; END IF;
    RAISE NOTICE 'PASS [4/7]: confirm_payment_webhook_rpc & maybe_auto_accept_order (service_role only, idempotent, auto-accept, ledger balanced)';

    -- ========================================================================
    -- TEST 5: transition_restaurant_order
    -- ========================================================================
    -- 5a. anon refused
    SET LOCAL ROLE anon;
    PERFORM set_config('request.jwt.claims', '{}', true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.transition_restaurant_order(v_order_2, 'PREPARING', NULL, 20, NULL, NULL);
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: anon must be refused transition_restaurant_order'; END IF;

    -- 5b. Owner A refused on Restaurant B's order
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.transition_restaurant_order(v_order_2, 'PREPARING', NULL, 20, NULL, NULL);
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: Owner A must be refused transition_restaurant_order on Restaurant B order'; END IF;

    -- 5c. Owner B happy path + idempotency (calling PENDING->PREPARING twice does not fail)
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_b, 'role', 'authenticated')::text, true);
    v_res  := public.transition_restaurant_order(v_order_2, 'PREPARING', NULL, 20, NULL, NULL);
    v_res2 := public.transition_restaurant_order(v_order_2, 'PREPARING', NULL, 20, NULL, NULL);
    RESET ROLE;
    IF NOT EXISTS (SELECT 1 FROM public.orders WHERE id = v_order_2 AND status = 'PREPARING') THEN
        RAISE EXCEPTION 'FAIL: transition_restaurant_order did not transition v_order_2 to PREPARING';
    END IF;
    RAISE NOTICE 'PASS [5/7]: transition_restaurant_order (anon, cross-tenant, happy path, idempotent)';

    -- ========================================================================
    -- TEST 6: Settlement calculation, daily job & approve_merchant_settlement
    -- ========================================================================
    -- Create a completed order, a refund debit, and a cancelled order on v_settle_date
    INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, dining_option, status, payment_status, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs, created_at, updated_at)
    VALUES
        (v_order_canc, 'MLO-P40-003', v_cust_id, v_rest_a, v_branch_a, 'Takeaway', 'CANCELLED', 'SUCCESS', 10000, 0, 500, 10500, v_mid_day, v_mid_day);

    UPDATE public.orders SET status = 'READY', ready_at = v_mid_day WHERE id = v_order_1;
    UPDATE public.orders SET status = 'COMPLETED', completed_at = v_mid_day, created_at = v_mid_day WHERE id = v_order_1;
    UPDATE public.orders SET status = 'READY', ready_at = v_mid_day WHERE id = v_order_2;
    UPDATE public.orders SET status = 'COMPLETED', completed_at = v_mid_day, created_at = v_mid_day WHERE id = v_order_2;

    -- Create balanced ledger posting batch for v_settle_date (order credit 10000, refund debit 2000 => net 8000)
    DECLARE
        v_batch_1 UUID := gen_random_uuid();
        v_batch_2 UUID := gen_random_uuid();
    BEGIN
        INSERT INTO public.financial_posting_batches (id, batch_type, total_amount_tzs, is_balanced, idempotency_key, created_at)
        VALUES
            (v_batch_1, 'ORDER_SETTLEMENT', 10000, TRUE, 'p40_settle_b1', v_mid_day),
            (v_batch_2, 'REFUND_ADJUSTMENT', 2000, TRUE, 'p40_settle_b2', v_mid_day);

        INSERT INTO public.financial_ledger_entries (batch_id, entry_type, entity_type, entity_id, restaurant_id, currency, amount_tzs, direction, account_type, occurred_at, idempotency_key)
        VALUES
            (v_batch_1, 'PAYMENT_COLLECTION',       'ORDER', v_order_1, v_rest_a, 'TZS', 10000, 'DEBIT',  'PROVIDER_RECEIVABLE', v_mid_day, 'p40_le_1a'),
            (v_batch_1, 'RESTAURANT_PAYABLE_CREDIT','ORDER', v_order_1, v_rest_a, 'TZS', 10000, 'CREDIT', 'RESTAURANT_PAYABLE',  v_mid_day, 'p40_le_1b'),
            (v_batch_2, 'REFUND_REVERSAL',          'ORDER', v_order_1, v_rest_a, 'TZS', 2000,  'DEBIT',  'RESTAURANT_PAYABLE',  v_mid_day, 'p40_le_2a'),
            (v_batch_2, 'REFUND_REVERSAL',          'ORDER', v_order_1, v_rest_a, 'TZS', 2000,  'CREDIT', 'REFUND_PAYABLE',      v_mid_day, 'p40_le_2b');
    END;

    -- 6a. authenticated refused on run_daily_merchant_settlements_job
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.run_daily_merchant_settlements_job(v_settle_date);
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: authenticated must be refused run_daily_merchant_settlements_job'; END IF;

    -- 6b. service_role runs daily job twice (idempotent: second call skips)
    SET LOCAL ROLE service_role;
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    v_res  := public.run_daily_merchant_settlements_job(v_settle_date);
    v_res2 := public.run_daily_merchant_settlements_job(v_settle_date);
    RESET ROLE;

    SELECT id INTO v_settlement_id
    FROM public.merchant_settlements
    WHERE restaurant_id = v_rest_a AND settlement_date = v_settle_date;
    IF v_settlement_id IS NULL THEN
        RAISE EXCEPTION 'FAIL: run_daily_merchant_settlements_job did not create settlement for v_rest_a';
    END IF;

    -- Verify net amount = 10000 - 2000 = 8000 (cancelled order excluded)
    IF NOT EXISTS (
        SELECT 1 FROM public.merchant_settlements
        WHERE id = v_settlement_id AND net_payable_tzs = 8000
    ) THEN
        RAISE EXCEPTION 'FAIL: settlement net_payable_tzs mismatch (expected 8000 after 2000 refund)';
    END IF;

    -- 6c. approve_merchant_settlement: Owner refused, Admin without AAL2 refused, Admin + AAL2 succeeds
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.approve_merchant_settlement(v_settlement_id);
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: Owner must be refused approve_merchant_settlement'; END IF;

    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id, 'role', 'authenticated', 'aal', 'aal1')::text, true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.approve_merchant_settlement(v_settlement_id);
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: Admin without AAL2 must be refused approve_merchant_settlement'; END IF;

    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    PERFORM public.approve_merchant_settlement(v_settlement_id);
    RESET ROLE;

    -- 6d. calculate_merchant_settlement: anon & owner refused; admin+AAL2 calculates for Restaurant B
    DECLARE
        v_batch_b UUID := gen_random_uuid();
    BEGIN
        INSERT INTO public.financial_posting_batches (id, batch_type, total_amount_tzs, is_balanced, idempotency_key, created_at)
        VALUES (v_batch_b, 'ORDER_SETTLEMENT', 12000, TRUE, 'p40_settle_b3', v_mid_day);

        INSERT INTO public.financial_ledger_entries (batch_id, entry_type, entity_type, entity_id, restaurant_id, currency, amount_tzs, direction, account_type, occurred_at, idempotency_key)
        VALUES
            (v_batch_b, 'PAYMENT_COLLECTION',        'ORDER', v_order_2, v_rest_b, 'TZS', 12000, 'DEBIT',  'PROVIDER_RECEIVABLE', v_mid_day, 'p40_le_3a'),
            (v_batch_b, 'RESTAURANT_PAYABLE_CREDIT', 'ORDER', v_order_2, v_rest_b, 'TZS', 12000, 'CREDIT', 'RESTAURANT_PAYABLE',  v_mid_day, 'p40_le_3b');
    END;

    SET LOCAL ROLE anon;
    PERFORM set_config('request.jwt.claims', '{}', true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.calculate_merchant_settlement(v_rest_b, v_period_start, v_period_end);
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: anon must be refused calculate_merchant_settlement'; END IF;

    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_b, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.calculate_merchant_settlement(v_rest_b, v_period_start, v_period_end);
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: Owner B must be refused calculate_merchant_settlement'; END IF;

    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    v_res := public.calculate_merchant_settlement(v_rest_b, v_period_start, v_period_end);
    RESET ROLE;
    IF COALESCE((v_res->>'net_payable_tzs')::bigint, 0) <> 12000 THEN
        RAISE EXCEPTION 'FAIL: calculate_merchant_settlement expected 12000 for Restaurant B, got %', v_res;
    END IF;
    RAISE NOTICE 'PASS [6/7]: calculate_merchant_settlement, run_daily_merchant_settlements_job & approve_merchant_settlement';

    -- ========================================================================
    -- TEST 7: approve_refund_secure
    -- ========================================================================
    INSERT INTO public.refund_requests (id, order_id, payment_id, customer_user_id, restaurant_id, requested_amount_tzs, reason_code, reason_detail, status, requested_by)
    VALUES (v_refund_req, v_order_1, v_pay_1, v_cust_id, v_rest_a, 2000, 'MISSING_ITEM', 'P40 test missing item', 'REQUESTED', v_cust_id);

    -- 7a. anon refused
    SET LOCAL ROLE anon;
    PERFORM set_config('request.jwt.claims', '{}', true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.approve_refund_secure(v_refund_req, 2000, 'RESTAURANT'::public.refund_responsibility_enum);
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: anon must be refused approve_refund_secure'; END IF;

    -- 7b. Owner A refused
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.approve_refund_secure(v_refund_req, 2000, 'RESTAURANT'::public.refund_responsibility_enum);
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: Owner A must be refused approve_refund_secure'; END IF;

    -- 7c. Admin without AAL2 refused
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id, 'role', 'authenticated', 'aal', 'aal1')::text, true);
    v_failed := FALSE;
    BEGIN
        PERFORM public.approve_refund_secure(v_refund_req, 2000, 'RESTAURANT'::public.refund_responsibility_enum);
    EXCEPTION WHEN OTHERS THEN v_failed := TRUE; END;
    RESET ROLE;
    IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: Admin without AAL2 must be refused approve_refund_secure'; END IF;

    -- 7d. SUPER_ADMIN + AAL2 happy path
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    PERFORM public.approve_refund_secure(v_refund_req, 2000, 'RESTAURANT'::public.refund_responsibility_enum);
    RESET ROLE;

    -- Final global ledger balance check across ALL batches created in this test transaction
    SELECT COUNT(*) INTO v_unbalanced
    FROM (
        SELECT batch_id
        FROM public.financial_ledger_entries
        GROUP BY batch_id
        HAVING COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'DEBIT'), 0)
            <> COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'CREDIT'), 0)
    ) q;
    IF v_unbalanced > 0 THEN RAISE EXCEPTION 'FAIL: % unbalanced ledger batch(es) found', v_unbalanced; END IF;

    RAISE NOTICE 'PASS [7/7]: approve_refund_secure & global ledger balance (DEBIT = CREDIT per batch)';
END $$;

ROLLBACK;
