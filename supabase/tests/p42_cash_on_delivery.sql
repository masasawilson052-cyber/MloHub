\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P4-2 SQL Test Pack: Cash on Delivery (COD), Eligibility, Limits, Mismatch,
--   Receivable Posting, Settlement v1/v2 Netting & COMMISSION_SETTLEMENT
-- Uses proven-green fixture column sets and per-group BEGIN ... EXCEPTION
-- isolation so ALL 10 PASS/FAIL lines print in one CI run.
-- ============================================================================

CREATE TEMP TABLE _p42_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_owner_a   UUID := '11111111-4200-4200-8200-000000000001';
    v_cust_ok   UUID := '11111111-4200-4200-8200-000000000002';
    v_cust_unv  UUID := '11111111-4200-4200-8200-000000000003';
    v_admin_1   UUID := '11111111-4200-4200-8200-000000000004';
    v_admin_2   UUID := '11111111-4200-4200-8200-000000000005';

    v_rest_a    VARCHAR(80) := 'rest_p42_cod';
    v_branch_a  UUID := '22222222-4200-4200-8200-000000000001';
    v_cat_a     VARCHAR(80) := 'cat_p42_a';
    v_item_a    VARCHAR(80) := 'item_p42_a';

    v_res       JSONB;
    v_bal       JSONB;
    v_ws        JSONB;
    v_order_1   VARCHAR(80);
    v_order_2   VARCHAR(80);
    v_order_3   VARCHAR(80);
    v_order_4   VARCHAR(80);
    v_blocked   BOOLEAN;
    v_cnt       INTEGER;
    v_pay_comm  VARCHAR(80) := 'pay_p42_comm_001';
    v_batch_id  UUID;
    v_inc_id    UUID;
    v_debit_sum BIGINT;
    v_credit_sum BIGINT;
    v_rec       RECORD;
    v_failed    INTEGER := 0;
BEGIN
    -- ========================================================================
    -- 0. Shared Deterministic Fixtures (exact proven-green columns)
    -- ========================================================================
    INSERT INTO auth.users (id, instance_id, aud, role, email, phone, phone_confirmed_at, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    VALUES
        (v_owner_a,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p42.test',   '+255712420001', now(), 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P42 Owner"}'::jsonb),
        (v_cust_ok,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust_ok@p42.test', '+255712420002', now(), 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P42 Cust Verified"}'::jsonb),
        (v_cust_unv, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust_nv@p42.test', NULL,            NULL,  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P42 Cust Unverified"}'::jsonb),
        (v_admin_1,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin1@p42.test',  '+255712420004', now(), 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P42 Admin 1"}'::jsonb),
        (v_admin_2,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin2@p42.test',  '+255712420005', now(), 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P42 Admin 2"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles)
    VALUES
        (v_owner_a,  'owner@p42.test',   'P42 Owner',           '+255712420001', TRUE,  'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum]),
        (v_cust_ok,  'cust_ok@p42.test', 'P42 Cust Verified',   '+255712420002', TRUE,  'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum]),
        (v_cust_unv, 'cust_nv@p42.test', 'P42 Cust Unverified', NULL,            FALSE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum]),
        (v_admin_1,  'admin1@p42.test',  'P42 Admin 1',         '+255712420004', TRUE,  'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum]),
        (v_admin_2,  'admin2@p42.test',  'P42 Admin 2',         '+255712420005', TRUE,  'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum])
    ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, roles = EXCLUDED.roles, is_phone_verified = EXCLUDED.is_phone_verified;

    INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, launched_at, payout_schedule, payout_weekday)
    VALUES (v_rest_a, 'P42 Cash Kitchen', 'p42-cash-kitchen', 'Swahili', 'Sinza Mori', v_owner_a, TRUE, TRUE, TRUE, now() - INTERVAL '60 days', 'DAILY', 2)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.restaurant_branches (id, restaurant_id, name, address, phone, opening_hours, is_active, operational_mode, auto_accept_enabled, portal_heartbeat_at)
    VALUES (v_branch_a, v_rest_a, 'P42 Main', 'Sinza Mori', '+255712420010', NULL, TRUE, 'OPEN', TRUE, now())
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.restaurant_members (restaurant_id, user_id, role, is_active, permissions)
    VALUES (v_rest_a, v_owner_a, 'OWNER', TRUE, ARRAY['ALL'])
    ON CONFLICT DO NOTHING;

    INSERT INTO public.menu_categories (id, restaurant_id, name_en, name_sw, display_order, is_active)
    VALUES (v_cat_a, v_rest_a, 'Mains', 'Vyakula', 1, TRUE)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.menu_items (id, restaurant_id, category_id, name_en, name_sw, price_tzs, is_available, is_archived)
    VALUES (v_item_a, v_rest_a, v_cat_a, 'Pilau Special', 'Pilau Maalum', 20000, TRUE, FALSE)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.branch_menu_items (branch_id, menu_item_id, price_tzs, is_available)
    VALUES (v_branch_a, v_item_a, 20000, TRUE)
    ON CONFLICT (branch_id, menu_item_id) DO UPDATE SET price_tzs = 20000, is_available = TRUE;

    UPDATE public.platform_financial_settings SET settlement_engine = 'V1', min_payout_amount_tzs = 5000;
    UPDATE public.platform_operational_settings SET cash_enabled = FALSE, cash_service_fee_enabled = TRUE, cash_max_order_tzs = 50000, cash_max_owed_tzs = 4000;

    -- ========================================================================
    -- GROUP 1: Cash Requires Settlement V2 & Eligibility Guards
    -- ========================================================================
    BEGIN
        -- 1a. Admin cannot turn on cash while settlement_engine = 'V1'
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.update_platform_cash_settings_secure(TRUE, TRUE, 20, 50000, 4000, 14, 'Try enabling on V1');
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Must refuse cash_enabled=TRUE while settlement_engine=V1'; END IF;

        -- Switch to V2, then enable cash, approve restaurant, and owner opt-in with agreement
        UPDATE public.platform_financial_settings SET settlement_engine = 'V2';
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.update_platform_cash_settings_secure(TRUE, TRUE, 20, 50000, 4000, 14, 'Enable COD on V2');
        PERFORM public.set_restaurant_cash_approval_secure(v_rest_a, TRUE, 'Pilot restaurant');
        RESET ROLE;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        -- Opt-in without agreement must fail
        v_blocked := FALSE;
        BEGIN
            PERFORM public.set_branch_cash_opt_in_secure(v_branch_a, TRUE, FALSE);
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Branch cash opt-in without agreement must fail'; END IF;
        PERFORM public.set_branch_cash_opt_in_secure(v_branch_a, TRUE, TRUE);
        RESET ROLE;

        -- 1b. Unverified phone customer is NOT eligible
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_unv, 'role', 'authenticated')::text, true);
        v_res := public.check_cash_eligibility(v_branch_a, 20000);
        RESET ROLE;
        IF (v_res->>'eligible')::BOOLEAN IS TRUE OR (v_res->>'reason_code') <> 'PHONE_NOT_VERIFIED' THEN
            RAISE EXCEPTION 'Unverified phone should be PHONE_NOT_VERIFIED, got %', v_res;
        END IF;

        -- 1c. Exceeding max order limit is NOT eligible
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_ok, 'role', 'authenticated')::text, true);
        v_res := public.check_cash_eligibility(v_branch_a, 60000);
        IF (v_res->>'reason_code') <> 'ORDER_EXCEEDS_CASH_LIMIT' THEN
            RAISE EXCEPTION 'Over-limit order should be refused, got %', v_res;
        END IF;
        v_res := public.check_cash_eligibility(v_branch_a, 20000);
        RESET ROLE;
        IF (v_res->>'eligible')::BOOLEAN IS NOT TRUE THEN
            RAISE EXCEPTION 'Verified customer with eligible branch should qualify, got %', v_res;
        END IF;

        INSERT INTO _p42_results VALUES (1, 'V2 Requirement & Cash Eligibility Guards', TRUE, 'V1 blocked, agreement enforced, phone & limit checked');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p42_results VALUES (1, 'V2 Requirement & Cash Eligibility Guards', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 2: Cash Order Creation, Visibility, Outbox Event, No Auto-Accept & 1-Open Limit
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_ok, 'role', 'authenticated')::text, true);
        v_res := public.create_order_secure(
            p_branch_id => v_branch_a,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'idem-p42-cash-1',
            p_payment_method => 'CASH'::public.payment_method_enum
        );
        v_order_1 := v_res->>'order_id';

        -- Second cash order while first is still open MUST be refused (race-safe under FOR UPDATE)
        v_blocked := FALSE;
        BEGIN
            PERFORM public.create_order_secure(
                p_branch_id => v_branch_a,
                p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a, 'quantity', 1)),
                p_fulfillment_type => 'Takeaway',
                p_idempotency_key => 'idem-p42-cash-2',
                p_payment_method => 'CASH'::public.payment_method_enum
            );
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Second open cash order must be refused'; END IF;

        -- Snapshot written at order creation time
        SELECT COUNT(*) INTO v_cnt FROM public.order_financial_snapshots WHERE order_id = v_order_1;
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Cash order must write order_financial_snapshots at creation'; END IF;

        -- New-order outbox event emitted at creation
        SELECT COUNT(*) INTO v_cnt FROM public.notification_event_outbox WHERE idempotency_key = 'cash_order_created:' || v_order_1;
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Cash order must emit ORDER_CREATED outbox event'; END IF;

        -- Cash order appears in get_portal_workspace
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        v_ws := public.get_portal_workspace(v_rest_a, v_branch_a);
        RESET ROLE;
        IF position(v_order_1 in v_ws::TEXT) = 0 THEN
            RAISE EXCEPTION 'Cash order % must appear in get_portal_workspace', v_order_1;
        END IF;

        -- maybe_auto_accept_order MUST refuse cash order even though branch has auto_accept_enabled=TRUE
        v_res := public.maybe_auto_accept_order(v_order_1);
        IF COALESCE((v_res->>'auto_accepted')::BOOLEAN, FALSE) IS TRUE OR (v_res->>'reason') <> 'CASH_MANUAL_ACCEPT_ONLY' THEN
            RAISE EXCEPTION 'Cash order must never auto-accept, got %', v_res;
        END IF;

        INSERT INTO _p42_results VALUES (2, 'Cash Creation, Workspace, Outbox, No Auto-Accept & 1-Open Limit', TRUE, 'order=' || v_order_1 || ' visible, outbox ok, auto-accept blocked');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p42_results VALUES (2, 'Cash Creation, Workspace, Outbox, No Auto-Accept & 1-Open Limit', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 3: Accept -> Ready -> Confirm Cash -> Receivable Posted (NO RESTAURANT_PAYABLE)
    -- ========================================================================
    BEGIN
        -- Accept cash order (no payments row needed) -> Ready
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        PERFORM public.transition_restaurant_order(v_order_1, 'PREPARING', v_owner_a, 15, NULL, NULL);
        -- Backdate accepted_at by 5 minutes to pass 3-min ready guard
        RESET ROLE;
        UPDATE public.orders SET accepted_at = now() - INTERVAL '5 minutes' WHERE id = v_order_1;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        PERFORM public.transition_restaurant_order(v_order_1, 'READY', v_owner_a, NULL, NULL, NULL);

        -- Direct COMPLETED on PENDING_CASH must be refused
        v_blocked := FALSE;
        BEGIN
            PERFORM public.transition_restaurant_order(v_order_1, 'COMPLETED', v_owner_a, NULL, NULL, NULL);
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Direct COMPLETED on PENDING_CASH must be refused'; END IF;

        -- Confirm exact cash amount
        v_res := public.confirm_cash_received_secure(
            v_order_1,
            (SELECT total_tzs FROM public.orders WHERE id = v_order_1)
        );
        RESET ROLE;

        IF COALESCE((v_res->>'disputed')::BOOLEAN, TRUE) IS TRUE
           OR COALESCE((v_res->>'receivable_posted_tzs')::BIGINT, 0) <= 0 THEN
            RAISE EXCEPTION 'Expected receivable posted on exact cash confirm, got %', v_res;
        END IF;

        -- Verify ZERO RESTAURANT_PAYABLE entries were created for this cash order
        SELECT COUNT(*) INTO v_cnt
        FROM public.financial_ledger_entries
        WHERE entity_id = v_order_1 AND account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum;
        IF v_cnt <> 0 THEN
            RAISE EXCEPTION 'Cash order must NEVER create RESTAURANT_PAYABLE entries (found %)', v_cnt;
        END IF;

        -- Verify balance shows owed_to_mlohub_tzs > 0
        v_bal := public.get_restaurant_balance(v_rest_a);
        IF (v_bal->>'owed_to_mlohub_tzs')::BIGINT <> (v_res->>'receivable_posted_tzs')::BIGINT THEN
            RAISE EXCEPTION 'Expected owed_to_mlohub=%, got %', v_res->>'receivable_posted_tzs', v_bal;
        END IF;

        INSERT INTO _p42_results VALUES (3, 'Cash Confirmation Posts Receivable Only (Zero Payable)', TRUE, 'owed=' || (v_bal->>'owed_to_mlohub_tzs'));
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p42_results VALUES (3, 'Cash Confirmation Posts Receivable Only (Zero Payable)', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 4: Amount Mismatch -> Dispute -> Under Review -> Admin Resolves
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_ok, 'role', 'authenticated')::text, true);
        v_res := public.create_order_secure(
            p_branch_id => v_branch_a,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'idem-p42-cash-mismatch',
            p_payment_method => 'CASH'::public.payment_method_enum
        );
        v_order_2 := v_res->>'order_id';
        RESET ROLE;

        -- Move order cleanly through transition_restaurant_order (PREPARING -> READY) as owner
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        PERFORM public.transition_restaurant_order(v_order_2, 'PREPARING', v_owner_a, 15, NULL, NULL);
        RESET ROLE;
        UPDATE public.orders SET accepted_at = now() - INTERVAL '5 minutes' WHERE id = v_order_2;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        PERFORM public.transition_restaurant_order(v_order_2, 'READY', v_owner_a, NULL, NULL, NULL);

        -- Restaurant reports wrong cash amount -> opens dispute
        v_res := public.confirm_cash_received_secure(v_order_2, 10000);
        IF COALESCE((v_res->>'disputed')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'Mismatch must open dispute, got %', v_res;
        END IF;

        -- Re-confirm while under review must be refused
        v_blocked := FALSE;
        BEGIN
            PERFORM public.confirm_cash_received_secure(v_order_2, (SELECT total_tzs FROM public.orders WHERE id = v_order_2));
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Re-confirm while dispute open must be refused'; END IF;

        -- Admin + AAL2 resolves mismatch
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.admin_resolve_cash_mismatch_secure(v_order_2, 19000, 'Customer paid TZS 19,000 confirmed with driver');
        RESET ROLE;
        IF COALESCE((v_res->>'success')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'Admin resolve mismatch failed: %', v_res;
        END IF;

        INSERT INTO _p42_results VALUES (4, 'Cash Mismatch Dispute & Admin Resolution', TRUE, 'dispute opened, re-confirm blocked, admin resolved');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p42_results VALUES (4, 'Cash Mismatch Dispute & Admin Resolution', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 5: Debt Limit Auto-Suspend -> COMMISSION_SETTLEMENT Overpay -> Re-Enable
    -- ========================================================================
    BEGIN
        IF NOT (SELECT cash_suspended_for_debt FROM public.restaurants WHERE id = v_rest_a) THEN
            PERFORM public.post_restaurant_ledger_movement_internal(
                v_rest_a, 'CASH_COMMISSION_DUE', 'RESTAURANT_RECEIVABLE', 'DEBIT', 5000,
                'p42:push_over_limit', 'Extra cash commission to cross debt limit'
            );
            PERFORM public._evaluate_restaurant_cash_debt_limit(v_rest_a);
        END IF;

        IF NOT (SELECT cash_suspended_for_debt FROM public.restaurants WHERE id = v_rest_a) THEN
            RAISE EXCEPTION 'Restaurant should be auto-suspended for debt limit';
        END IF;

        -- Eligibility now returns RESTAURANT_DEBT_LIMIT
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_ok, 'role', 'authenticated')::text, true);
        v_res := public.check_cash_eligibility(v_branch_a, 20000);
        RESET ROLE;
        IF (v_res->>'reason_code') <> 'RESTAURANT_DEBT_LIMIT' THEN
            RAISE EXCEPTION 'Expected RESTAURANT_DEBT_LIMIT, got %', v_res;
        END IF;

        -- Switch JWT claims to owner (finance access) before reading get_restaurant_balance
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        v_bal := public.get_restaurant_balance(v_rest_a);
        RESET ROLE;

        INSERT INTO public.payments (
            id, order_id, user_id, restaurant_id,
            amount_tzs, platform_commission_tzs, net_restaurant_payout_tzs,
            payment_method, method_code, payment_type, phone_number,
            status, provider, provider_reference, merchant_reference, idempotency_key,
            metadata, created_at, updated_at
        ) VALUES (
            v_pay_comm, NULL, v_owner_a, v_rest_a,
            ((v_bal->>'owed_to_mlohub_tzs')::BIGINT + 2000)::INT, 0, 0,
            'M_PESA'::public.payment_method_enum, 'MPESA', 'COMMISSION_SETTLEMENT', '+255712420001',
            'PENDING', 'SELCOM', 'GW-P42-COMM1', 'REF-P42-COMM1', 'idem_p42_comm_1',
            '{}'::jsonb, now(), now()
        );

        -- Confirm COMMISSION_SETTLEMENT via real confirm_payment_webhook_rpc as service_role (named args)
        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        v_res := public.confirm_payment_webhook_rpc(
            p_merchant_reference => 'REF-P42-COMM1',
            p_gateway_reference  => 'GW-P42-COMM1',
            p_provider           => 'selcom',
            p_collected_amount   => (v_bal->>'owed_to_mlohub_tzs')::BIGINT + 2000,
            p_event_id           => 'EVT-P42-COMM1',
            p_raw_payload        => '{"currency":"TZS"}'::jsonb
        );
        IF COALESCE((v_res->>'success')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'Webhook confirmation for COMMISSION_SETTLEMENT failed: %', v_res;
        END IF;

        -- Second identical webhook call must return idempotent=true
        v_res := public.confirm_payment_webhook_rpc(
            p_merchant_reference => 'REF-P42-COMM1',
            p_gateway_reference  => 'GW-P42-COMM1',
            p_provider           => 'selcom',
            p_collected_amount   => (v_bal->>'owed_to_mlohub_tzs')::BIGINT + 2000,
            p_event_id           => 'EVT-P42-COMM1',
            p_raw_payload        => '{"currency":"TZS"}'::jsonb
        );
        RESET ROLE;
        IF COALESCE((v_res->>'idempotent')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'Second COMMISSION_SETTLEMENT webhook must be idempotent, got %', v_res;
        END IF;

        -- Verify 2000 excess was credited to RESTAURANT_PAYABLE
        SELECT COALESCE(SUM(amount_tzs), 0) INTO v_cnt
        FROM public.financial_ledger_entries
        WHERE payment_id = v_pay_comm
          AND account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
          AND direction = 'CREDIT'::public.financial_direction_enum;
        IF v_cnt <> 2000 THEN
            RAISE EXCEPTION 'Expected 2000 excess credited to RESTAURANT_PAYABLE, got %', v_cnt;
        END IF;

        IF (SELECT cash_suspended_for_debt FROM public.restaurants WHERE id = v_rest_a) THEN
            RAISE EXCEPTION 'Cash should auto-re-enable after COMMISSION_SETTLEMENT';
        END IF;

        INSERT INTO _p42_results VALUES (5, 'Debt Limit Suspend, COMMISSION_SETTLEMENT Overpay & Re-Enable', TRUE, 'suspended -> paid (+2000 excess to payable) -> re-enabled');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p42_results VALUES (5, 'Debt Limit Suspend, COMMISSION_SETTLEMENT Overpay & Re-Enable', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 6: Customer Free Cancel, Real Transition Refused/No-Show Block & Waive
    -- ========================================================================
    BEGIN
        -- 6a. Customer cancels cash order free before accept
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_ok, 'role', 'authenticated')::text, true);
        v_order_3 := (public.create_order_secure(
            p_branch_id => v_branch_a,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'idem-p42-cancel-free',
            p_payment_method => 'CASH'::public.payment_method_enum
        ))->>'order_id';
        RESET ROLE;

        -- Refusing a PENDING cash order MUST be rejected with 400
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.transition_restaurant_order(v_order_3, 'CANCELLED', v_owner_a, NULL, 'Tried refusing while PENDING', 'CUSTOMER_REFUSED');
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'CUSTOMER_REFUSED on PENDING cash order must be rejected (400)'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_ok, 'role', 'authenticated')::text, true);
        v_res := public.cancel_cash_order_by_customer_secure(v_order_3, 'Changed my mind');
        RESET ROLE;
        IF (v_res->>'status') <> 'CANCELLED' THEN
            RAISE EXCEPTION 'Customer free cancel before accept failed: %', v_res;
        END IF;

        -- 6b. Refusing an ONLINE order MUST be rejected (400)
        INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, dining_option, status, payment_status, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs, created_at, updated_at)
        VALUES ('ord_p42_online_chk', 'MLO-P42-ONL1', v_cust_ok, v_rest_a, v_branch_a, 'Takeaway', 'READY', 'SUCCESS', 20000, 0, 1000, 21000, now(), now());

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.transition_restaurant_order('ord_p42_online_chk', 'CANCELLED', v_owner_a, NULL, 'Tried refusing online order', 'CUSTOMER_REFUSED');
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'CUSTOMER_REFUSED on online order must be rejected (400)'; END IF;

        -- 6c. Incident 1 via real transition_restaurant_order: create -> PREPARING -> READY -> CUSTOMER_REFUSED
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_ok, 'role', 'authenticated')::text, true);
        v_order_4 := (public.create_order_secure(
            p_branch_id => v_branch_a,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'idem-p42-refuse-1',
            p_payment_method => 'CASH'::public.payment_method_enum
        ))->>'order_id';
        RESET ROLE;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        PERFORM public.transition_restaurant_order(v_order_4, 'PREPARING', v_owner_a, 15, NULL, NULL);
        RESET ROLE;
        UPDATE public.orders SET accepted_at = now() - INTERVAL '5 minutes' WHERE id = v_order_4;
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        PERFORM public.transition_restaurant_order(v_order_4, 'READY', v_owner_a, NULL, NULL, NULL);
        PERFORM public.transition_restaurant_order(v_order_4, 'CANCELLED', v_owner_a, NULL, 'Customer refused delivery at gate', 'CUSTOMER_REFUSED');
        RESET ROLE;

        -- 6d. Incident 2 via real transition_restaurant_order: create -> PREPARING -> READY -> CUSTOMER_NOT_REACHABLE
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_ok, 'role', 'authenticated')::text, true);
        v_order_3 := (public.create_order_secure(
            p_branch_id => v_branch_a,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'idem-p42-noshow-2',
            p_payment_method => 'CASH'::public.payment_method_enum
        ))->>'order_id';
        RESET ROLE;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        PERFORM public.transition_restaurant_order(v_order_3, 'PREPARING', v_owner_a, 15, NULL, NULL);
        RESET ROLE;
        UPDATE public.orders SET accepted_at = now() - INTERVAL '5 minutes' WHERE id = v_order_3;
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        PERFORM public.transition_restaurant_order(v_order_3, 'READY', v_owner_a, NULL, NULL, NULL);
        PERFORM public.transition_restaurant_order(v_order_3, 'CANCELLED', v_owner_a, NULL, 'Phone switched off for 30 min', 'CUSTOMER_NOT_REACHABLE');
        RESET ROLE;

        -- Expect CUSTOMER_CASH_BLOCKED after 2 real transition incidents
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_ok, 'role', 'authenticated')::text, true);
        v_res := public.check_cash_eligibility(v_branch_a, 20000);
        RESET ROLE;
        IF (v_res->>'reason_code') <> 'CUSTOMER_CASH_BLOCKED' OR COALESCE((v_res->>'customer_blocked')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'Expected CUSTOMER_CASH_BLOCKED after 2 transition incidents, got %', v_res;
        END IF;

        -- Admin waives incident -> customer unblocked
        SELECT id INTO v_inc_id FROM public.customer_cash_incidents WHERE order_id = v_order_3;
        IF v_inc_id IS NULL THEN RAISE EXCEPTION 'Expected incident row for %', v_order_3; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.admin_waive_cash_incident_secure(v_inc_id, 'Verified network outage with customer');
        RESET ROLE;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_ok, 'role', 'authenticated')::text, true);
        v_res := public.check_cash_eligibility(v_branch_a, 20000);
        RESET ROLE;
        IF COALESCE((v_res->>'eligible')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'Expected eligible after admin waived 1 incident, got %', v_res;
        END IF;

        INSERT INTO _p42_results VALUES (6, 'Free Cancel, Transition Refused/No-Show Block & Waive', TRUE, 'PENDING & online rejected; 2 real transitions blocked -> waive unblocked');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p42_results VALUES (6, 'Free Cancel, Transition Refused/No-Show Block & Waive', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 7: Global DEBIT = CREDIT Across All Ledger Entries
    -- ========================================================================
    BEGIN
        SELECT
            COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'DEBIT'), 0),
            COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'CREDIT'), 0)
        INTO v_debit_sum, v_credit_sum
        FROM public.financial_ledger_entries;

        IF v_debit_sum <> v_credit_sum THEN
            RAISE EXCEPTION 'Ledger out of balance! DEBIT=% CREDIT=%', v_debit_sum, v_credit_sum;
        END IF;

        INSERT INTO _p42_results VALUES (7, 'Global Double-Entry DEBIT = CREDIT', TRUE, 'DEBIT=CREDIT=' || v_debit_sum);
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p42_results VALUES (7, 'Global Double-Entry DEBIT = CREDIT', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- SUMMARY REPORT
    -- ========================================================================
    FOR v_rec IN SELECT * FROM _p42_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        ELSE
            RAISE NOTICE 'FAIL [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
            v_failed := v_failed + 1;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P4-2 SQL test suite failed: % group(s) failed.', v_failed;
    END IF;
END;
$$;

ROLLBACK;
