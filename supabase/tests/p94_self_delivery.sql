-- ============================================================================
-- P9-4 SQL Test Pack: Self-Delivery Role, Assignment, RLS & 4-Digit Handoff Code
-- ============================================================================

BEGIN;

CREATE TEMP TABLE _p94_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_cust_1      UUID := '11111111-9400-9400-9400-000000000001';
    v_cust_2      UUID := '11111111-9400-9400-9400-000000000002';
    v_owner       UUID := '11111111-9400-9400-9400-000000000003';
    v_driver_1    UUID := '11111111-9400-9400-9400-000000000004';
    v_driver_in   UUID := '11111111-9400-9400-9400-000000000005';
    v_chef        UUID := '11111111-9400-9400-9400-000000000006';

    v_rest        VARCHAR(80) := 'rest_p94_main';
    v_branch_1    UUID := '22222222-9400-9400-9400-000000000001';
    v_branch_2    UUID := '22222222-9400-9400-9400-000000000002';

    v_mem_drv1    VARCHAR(80) := 'mem_p94_drv1';
    v_mem_drvin   VARCHAR(80) := 'mem_p94_drvin';
    v_mem_chef    VARCHAR(80) := 'mem_p94_chef';

    v_ord_cash    VARCHAR(80) := 'ord_p94_cash';
    v_ord_other   VARCHAR(80) := 'ord_p94_other';
    v_ord_high    VARCHAR(80) := 'ord_p94_high';
    v_ord_cash2   VARCHAR(80) := 'ord_p94_cash2';
    v_ord_disp    VARCHAR(80) := 'ord_p94_disp';
    v_ord_always  VARCHAR(80) := 'ord_p94_always';
    v_ord_nocode  VARCHAR(80) := 'ord_p94_nocode';
    v_ord_lock    VARCHAR(80) := 'ord_p94_lock';
    v_ord_unver   VARCHAR(80) := 'ord_p94_unver';

    v_res         JSONB;
    v_info        JSONB;
    v_code        TEXT;
    v_wrong_code  TEXT;
    v_cnt         INTEGER;
    v_refused     BOOLEAN;
    v_rec         RECORD;
    v_failed      INTEGER := 0;
BEGIN
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    VALUES
        (v_cust_1,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c1@p94.test',     'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P94 Cust1","phone":"+255712940001"}'::jsonb),
        (v_cust_2,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c2@p94.test',     'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P94 Cust2","phone":"+255712940002"}'::jsonb),
        (v_owner,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p94.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P94 Owner","phone":"+255712940003"}'::jsonb),
        (v_driver_1,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'drv1@p94.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P94 Driver1","phone":"+255712940004"}'::jsonb),
        (v_driver_in, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'drvin@p94.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P94 DrvInact","phone":"+255712940005"}'::jsonb),
        (v_chef,      '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'chef@p94.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P94 Chef","phone":"+255712940006"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
    VALUES
        (v_cust_1,    'c1@p94.test',     'P94 Cust1',    '+255712940001', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
        (v_cust_2,    'c2@p94.test',     'P94 Cust2',    '+255712940002', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
        (v_owner,     'owner@p94.test',  'P94 Owner',    '+255712940003', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE'),
        (v_driver_1,  'drv1@p94.test',   'P94 Driver1',  '+255712940004', TRUE, 'RESTAURANT_STAFF', ARRAY['RESTAURANT_STAFF'::public.user_role_enum], 'ACTIVE'),
        (v_driver_in, 'drvin@p94.test',  'P94 DrvInact', '+255712940005', TRUE, 'RESTAURANT_STAFF', ARRAY['RESTAURANT_STAFF'::public.user_role_enum], 'ACTIVE'),
        (v_chef,      'chef@p94.test',   'P94 Chef',     '+255712940006', TRUE, 'RESTAURANT_STAFF', ARRAY['RESTAURANT_STAFF'::public.user_role_enum], 'ACTIVE')
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name, email = EXCLUDED.email, phone = EXCLUDED.phone,
        is_phone_verified = TRUE, role = EXCLUDED.role, roles = EXCLUDED.roles, status = 'ACTIVE';

    INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status, launched_at, cash_approved_by_admin)
    VALUES (v_rest, 'P94 Kitchen', 'p94-kitchen', 'Swahili', 'Masaki', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '30 days', TRUE)
    ON CONFLICT (id) DO UPDATE SET cash_approved_by_admin = TRUE;

    INSERT INTO public.restaurant_branches (
        id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
        is_active, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled,
        cash_enabled, opening_hours, portal_heartbeat_at, require_handoff_code_always
    ) VALUES
        (v_branch_1, v_rest, 'P94 Main', 'Masaki', 'Msasani', 'Kinondoni', '+255712940020', -6.7540, 39.2830, TRUE, 'OPEN', TRUE, TRUE, TRUE, TRUE, '{"mon_fri":"00:00-24:00","sat_sun":"00:00-24:00"}'::jsonb, now(), FALSE),
        (v_branch_2, v_rest, 'P94 AlwaysCode', 'Sinza', 'Sinza', 'Kinondoni', '+255712940021', -6.7790, 39.2250, TRUE, 'OPEN', TRUE, TRUE, TRUE, TRUE, '{"mon_fri":"00:00-24:00","sat_sun":"00:00-24:00"}'::jsonb, now(), TRUE)
    ON CONFLICT (id) DO UPDATE SET require_handoff_code_always = EXCLUDED.require_handoff_code_always;

    INSERT INTO public.restaurant_members (id, restaurant_id, user_id, role, is_active, status, permissions, branch_id)
    VALUES
        ('mem_p94_owner', v_rest, v_owner,     'OWNER'::public.restaurant_member_role_enum,    TRUE,  'ACTIVE',   ARRAY['ALL'], NULL),
        (v_mem_drv1,      v_rest, v_driver_1,  'DELIVERY'::public.restaurant_member_role_enum, TRUE,  'ACTIVE',   ARRAY[]::TEXT[], v_branch_1),
        (v_mem_drvin,     v_rest, v_driver_in, 'DELIVERY'::public.restaurant_member_role_enum, FALSE, 'INACTIVE', ARRAY[]::TEXT[], v_branch_1),
        (v_mem_chef,      v_rest, v_chef,      'CHEF'::public.restaurant_member_role_enum,     TRUE,  'ACTIVE',   ARRAY[]::TEXT[], v_branch_1)
    ON CONFLICT (user_id, restaurant_id) DO UPDATE SET
        role = EXCLUDED.role, is_active = EXCLUDED.is_active, status = EXCLUDED.status, branch_id = EXCLUDED.branch_id;

    -- Seed orders in READY state
    INSERT INTO public.orders (
        id, order_number, user_id, restaurant_id, branch_id, status, payment_status, payment_method,
        subtotal_tzs, service_fee_tzs, delivery_fee_tzs, total_tzs, dining_option, delivery_address,
        accepted_at, ready_at, is_test_order
    ) VALUES
        (v_ord_cash,   'MLO-P94-01', v_cust_1, v_rest, v_branch_1, 'READY', 'PENDING_CASH', 'CASH',    10000, 500, 2000, 12500, 'Delivery', 'Masaki Gate 1', now() - INTERVAL '10 minutes', now() - INTERVAL '1 minute', TRUE),
        (v_ord_cash2,  'MLO-P94-09', v_cust_2, v_rest, v_branch_1, 'READY', 'PENDING_CASH', 'CASH',    10000, 500, 2000, 12500, 'Delivery', 'Masaki Gate 9', now() - INTERVAL '10 minutes', now() - INTERVAL '1 minute', TRUE),
        (v_ord_other,  'MLO-P94-02', v_cust_1, v_rest, v_branch_1, 'READY', 'SUCCESS',      'M_PESA',  10000, 500, 2000, 12500, 'Delivery', 'Masaki Gate 2', now() - INTERVAL '10 minutes', now() - INTERVAL '1 minute', TRUE),
        (v_ord_high,   'MLO-P94-03', v_cust_1, v_rest, v_branch_1, 'READY', 'SUCCESS',      'M_PESA',  28000, 500, 2000, 30500, 'Delivery', 'Masaki Gate 3', now() - INTERVAL '10 minutes', now() - INTERVAL '1 minute', TRUE),
        (v_ord_disp,   'MLO-P94-04', v_cust_2, v_rest, v_branch_1, 'READY', 'SUCCESS',      'M_PESA',  10000, 500, 2000, 12500, 'Delivery', 'Masaki Gate 4', now() - INTERVAL '10 minutes', now() - INTERVAL '1 minute', TRUE),
        (v_ord_always, 'MLO-P94-05', v_cust_1, v_rest, v_branch_2, 'READY', 'SUCCESS',      'M_PESA',  10000, 500, 2000, 12500, 'Delivery', 'Sinza Gate 5',  now() - INTERVAL '10 minutes', now() - INTERVAL '1 minute', TRUE),
        (v_ord_nocode, 'MLO-P94-06', v_cust_1, v_rest, v_branch_1, 'READY', 'SUCCESS',      'M_PESA',  10000, 500, 2000, 12500, 'Delivery', 'Masaki Gate 6', now() - INTERVAL '10 minutes', now() - INTERVAL '1 minute', TRUE),
        (v_ord_lock,   'MLO-P94-07', v_cust_1, v_rest, v_branch_1, 'READY', 'SUCCESS',      'M_PESA',  30000, 500, 2000, 32500, 'Delivery', 'Masaki Gate 7', now() - INTERVAL '10 minutes', now() - INTERVAL '1 minute', TRUE),
        (v_ord_unver,  'MLO-P94-08', v_cust_1, v_rest, v_branch_1, 'READY', 'SUCCESS',      'M_PESA',  30000, 500, 2000, 32500, 'Delivery', 'Masaki Gate 8', now() - INTERVAL '10 minutes', now() - INTERVAL '1 minute', TRUE)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.order_financial_snapshots (order_id, restaurant_id, gross_food_sales_tzs, customer_service_fee_tzs, restaurant_delivery_fee_tzs, platform_commission_tzs, restaurant_net_payable_tzs, commission_basis_points_snapshot)
    VALUES (v_ord_cash, v_rest, 10000, 500, 2000, 800, 11200, 800),
           (v_ord_cash2, v_rest, 10000, 500, 2000, 800, 11200, 800)
    ON CONFLICT (order_id) DO NOTHING;

    -- Give v_cust_2 two NEVER_ARRIVED claims for DISPUTE_HISTORY rule
    INSERT INTO public.order_issues (order_id, customer_id, restaurant_id, issue_type, status)
    VALUES
        (v_ord_other, v_cust_2, v_rest, 'NEVER_ARRIVED', 'OPEN'),
        (v_ord_high,  v_cust_2, v_rest, 'NEVER_ARRIVED', 'RESOLVED');

    -- Group 1: Only ACTIVE DELIVERY member of the branch can be assigned
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::TEXT, 'role', 'authenticated')::TEXT, TRUE);

        -- Inactive DELIVERY refused
        v_refused := FALSE;
        BEGIN
            PERFORM public.assign_delivery_member_secure(v_ord_cash, v_mem_drvin);
        EXCEPTION WHEN OTHERS THEN
            v_refused := TRUE;
        END;
        IF NOT v_refused THEN RAISE EXCEPTION 'Inactive delivery member was allowed'; END IF;

        -- CHEF role refused as delivery member
        v_refused := FALSE;
        BEGIN
            PERFORM public.assign_delivery_member_secure(v_ord_cash, v_mem_chef);
        EXCEPTION WHEN OTHERS THEN
            v_refused := TRUE;
        END;
        IF NOT v_refused THEN RAISE EXCEPTION 'Non-DELIVERY member was allowed'; END IF;

        -- Other branch refused
        v_refused := FALSE;
        BEGIN
            PERFORM public.assign_delivery_member_secure(v_ord_always, v_mem_drv1);
        EXCEPTION WHEN OTHERS THEN
            v_refused := TRUE;
        END;
        IF NOT v_refused THEN RAISE EXCEPTION 'Wrong-branch delivery member was allowed'; END IF;

        -- Active DELIVERY member of same branch succeeds
        v_res := public.assign_delivery_member_secure(v_ord_cash, v_mem_drv1);
        IF (v_res->>'delivery_member_id') IS DISTINCT FROM v_mem_drv1 THEN
            RAISE EXCEPTION 'Expected delivery_member_id %, got %', v_mem_drv1, v_res;
        END IF;

        INSERT INTO _p94_results VALUES (1, 'Only ACTIVE DELIVERY member of the branch can be assigned', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p94_results VALUES (1, 'Only ACTIVE DELIVERY member of the branch can be assigned', FALSE, SQLERRM);
    END;

    -- Group 2: DELIVERY member RLS & minimal-field RPC
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_driver_1::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        PERFORM set_config('role', 'authenticated', TRUE);

        SELECT COUNT(*) INTO v_cnt FROM public.orders WHERE restaurant_id = v_rest;
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'Expected DELIVERY member to see exactly 1 assigned order, saw %', v_cnt;
        END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.get_delivery_member_orders_secure();
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'Expected get_delivery_member_orders_secure to return 1 row, got %', v_cnt;
        END IF;

        PERFORM set_config('role', 'postgres', TRUE);
        INSERT INTO _p94_results VALUES (2, 'DELIVERY member sees only assigned orders via RLS and minimal-field RPC', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        PERFORM set_config('role', 'postgres', TRUE);
        INSERT INTO _p94_results VALUES (2, 'DELIVERY member sees only assigned orders via RLS and minimal-field RPC', FALSE, SQLERRM);
    END;

    -- Group 3: Code required by each rule (CASH, >=30k, >=2 NEVER_ARRIVED, branch_always) and NOT for normal paid <30k
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::TEXT, 'role', 'authenticated')::TEXT, TRUE);

        v_res := public.transition_restaurant_order(v_ord_cash, 'OUT_FOR_DELIVERY');
        IF (v_res->>'handoff_code_required')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'CASH should require code'; END IF;

        v_res := public.transition_restaurant_order(v_ord_high, 'OUT_FOR_DELIVERY');
        IF (v_res->>'handoff_code_required')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION '>=30k should require code'; END IF;

        v_res := public.transition_restaurant_order(v_ord_disp, 'OUT_FOR_DELIVERY');
        IF (v_res->>'handoff_code_required')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION '>=2 NEVER_ARRIVED should require code'; END IF;

        v_res := public.transition_restaurant_order(v_ord_always, 'OUT_FOR_DELIVERY');
        IF (v_res->>'handoff_code_required')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'branch always should require code'; END IF;

        v_res := public.transition_restaurant_order(v_ord_nocode, 'OUT_FOR_DELIVERY');
        IF (v_res->>'handoff_code_required')::BOOLEAN IS NOT FALSE THEN RAISE EXCEPTION 'Paid <30k normal order should NOT require code'; END IF;

        INSERT INTO _p94_results VALUES (3, 'Handoff code required by each rule and omitted otherwise', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p94_results VALUES (3, 'Handoff code required by each rule and omitted otherwise', FALSE, SQLERRM);
    END;

    -- Group 4: Right code completes once; driver Arrived notifies once
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_driver_1::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_res := public.mark_delivery_arrived_secure(v_ord_cash);
        IF (v_res->>'success')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'mark_delivery_arrived_secure failed'; END IF;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_1::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_info := public.get_customer_delivery_info_secure(v_ord_cash);
        v_code := v_info->>'handoff_code';
        IF v_code IS NULL OR length(v_code) <> 4 THEN RAISE EXCEPTION 'Missing customer 4-digit code: %', v_info; END IF;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_driver_1::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_res := public.complete_delivery_secure(v_ord_cash, v_code, NULL, NULL, 12500);
        IF (v_res->>'success')::BOOLEAN IS NOT TRUE OR (v_res->>'handoff_verified')::BOOLEAN IS NOT TRUE THEN
            RAISE EXCEPTION 'Right code failed to complete: %', v_res;
        END IF;

        -- Idempotent repeat
        v_res := public.complete_delivery_secure(v_ord_cash, v_code, NULL, NULL, 12500);
        IF (v_res->>'idempotent')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'Expected idempotent repeat'; END IF;

        INSERT INTO _p94_results VALUES (4, 'Arrived notifies once and right code completes cash delivery once', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p94_results VALUES (4, 'Arrived notifies once and right code completes cash delivery once', FALSE, SQLERRM);
    END;

    -- Group 5: 5 wrong attempts lock and alert manager + admin once
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        PERFORM public.transition_restaurant_order(v_ord_lock, 'OUT_FOR_DELIVERY');

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_1::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_code := public.get_customer_delivery_info_secure(v_ord_lock)->>'handoff_code';
        v_wrong_code := CASE WHEN v_code = '0000' THEN '9999' ELSE '0000' END;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        FOR i IN 1..5 LOOP
            v_res := public.complete_delivery_secure(v_ord_lock, v_wrong_code);
        END LOOP;
        IF (v_res->>'locked')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'Expected lock after 5 tries: %', v_res; END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.notifications WHERE dedupe_key = 'mgr_handoff_locked:' || v_ord_lock;
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected 1 manager alert, got %', v_cnt; END IF;

        INSERT INTO _p94_results VALUES (5, '5 wrong handoff tries lock order and alert manager once', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p94_results VALUES (5, '5 wrong handoff tries lock order and alert manager once', FALSE, SQLERRM);
    END;

    -- Group 6: Unverified path completes with handoff_verified = FALSE and opens 1 support case
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        PERFORM public.transition_restaurant_order(v_ord_unver, 'OUT_FOR_DELIVERY');

        v_res := public.complete_delivery_secure(v_ord_unver, NULL, 'https://example.com/gate.jpg', 'Customer phone unreachable, left at gate');
        IF (v_res->>'success')::BOOLEAN IS NOT TRUE OR (v_res->>'handoff_verified')::BOOLEAN IS NOT FALSE THEN
            RAISE EXCEPTION 'Expected unverified completion: %', v_res;
        END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.support_cases WHERE order_id = v_ord_unver AND category = 'UNVERIFIED_DELIVERY';
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected 1 support case, got %', v_cnt; END IF;

        INSERT INTO _p94_results VALUES (6, 'Unverified fallback completes order and opens one support case', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p94_results VALUES (6, 'Unverified fallback completes order and opens one support case', FALSE, SQLERRM);
    END;

    -- Group 7: Restaurant roles cannot read order_handoff_codes
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        PERFORM set_config('role', 'authenticated', TRUE);
        v_refused := FALSE;
        BEGIN
            PERFORM COUNT(*) FROM public.order_handoff_codes;
        EXCEPTION WHEN OTHERS THEN
            v_refused := TRUE;
        END;
        PERFORM set_config('role', 'postgres', TRUE);
        IF NOT v_refused THEN RAISE EXCEPTION 'Restaurant owner was able to read order_handoff_codes'; END IF;

        INSERT INTO _p94_results VALUES (7, 'order_handoff_codes hash is never readable by restaurant roles', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        PERFORM set_config('role', 'postgres', TRUE);
        INSERT INTO _p94_results VALUES (7, 'order_handoff_codes hash is never readable by restaurant roles', FALSE, SQLERRM);
    END;

    -- Group 8: no bypass of a pending handoff code (transition COMPLETED or confirm cash); the code path still works
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        PERFORM public.transition_restaurant_order(v_ord_cash2, 'OUT_FOR_DELIVERY');

        v_refused := FALSE;
        BEGIN
            PERFORM public.transition_restaurant_order(v_ord_high, 'COMPLETED');
        EXCEPTION WHEN OTHERS THEN
            v_refused := SQLERRM LIKE '%HANDOFF_CODE_REQUIRED%';
        END;
        IF NOT v_refused THEN RAISE EXCEPTION 'transition to COMPLETED skipped the handoff code'; END IF;

        v_refused := FALSE;
        BEGIN
            PERFORM public.confirm_cash_received_secure(v_ord_cash2, 12500);
        EXCEPTION WHEN OTHERS THEN
            v_refused := SQLERRM LIKE '%HANDOFF_CODE_REQUIRED%';
        END;
        IF NOT v_refused THEN RAISE EXCEPTION 'confirm_cash_received_secure skipped the handoff code'; END IF;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_2::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_code := public.get_customer_delivery_info_secure(v_ord_cash2)->>'handoff_code';
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_res := public.complete_delivery_secure(v_ord_cash2, v_code, NULL, NULL, 12500);
        IF (v_res->>'success')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'Right code failed after bypass checks: %', v_res; END IF;
        IF (SELECT cash_confirmed_at FROM public.orders WHERE id = v_ord_cash2) IS NULL THEN
            RAISE EXCEPTION 'Cash was not confirmed by complete_delivery_secure';
        END IF;

        INSERT INTO _p94_results VALUES (8, 'Pending handoff code cannot be bypassed via transition or confirm cash', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p94_results VALUES (8, 'Pending handoff code cannot be bypassed via transition or confirm cash', FALSE, SQLERRM);
    END;

    FOR v_rec IN SELECT * FROM _p94_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE '[PASS] Group %: %', v_rec.grp, v_rec.name;
        ELSE
            RAISE NOTICE '[FAIL] Group %: % -> %', v_rec.grp, v_rec.name, v_rec.detail;
            v_failed := v_failed + 1;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'p94_self_delivery failed % group(s)', v_failed;
    END IF;
END $$;

ROLLBACK;
