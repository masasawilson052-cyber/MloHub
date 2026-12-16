\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P4-3 SQL Test Pack: Gap-Free Receipts, Subtransaction Recovery, Scope,
--   Immutability, RLS, Preferences & 4-Step Refund Notifications
-- Uses named arguments for all multi-argument RPC calls and per-group
-- BEGIN ... EXCEPTION isolation so ALL PASS/FAIL lines print in one run.
-- ============================================================================

CREATE TEMP TABLE _p43_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_owner_a   UUID := '11111111-4300-4300-8300-000000000001';
    v_cust_a    UUID := '11111111-4300-4300-8300-000000000002';
    v_cust_b    UUID := '11111111-4300-4300-8300-000000000003';
    v_admin_1   UUID := '11111111-4300-4300-8300-000000000004';

    v_rest_a    VARCHAR(80) := 'rest_p43_rcpt';
    v_branch_a  UUID := '22222222-4300-4300-8300-000000000001';
    v_cat_a     VARCHAR(80) := 'cat_p43_a';
    v_item_a    VARCHAR(80) := 'item_p43_a';

    v_ord_1     VARCHAR(80) := 'ord_p43_001';
    v_ord_2     VARCHAR(80);
    v_ord_3     VARCHAR(80) := 'ord_p43_003';
    v_ord_fail  VARCHAR(80) := 'ord_p43_fail';
    v_pay_1     VARCHAR(80) := 'pay_p43_001';
    v_pay_3     VARCHAR(80) := 'pay_p43_003';
    v_pay_comm  VARCHAR(80) := 'pay_p43_comm';
    v_pay_fail  VARCHAR(80) := 'pay_p43_fail';
    v_ref_id    UUID := '33333333-4300-4300-8300-000000000001';

    v_year      INTEGER := EXTRACT(YEAR FROM (clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam'))::INTEGER;
    v_start_seq BIGINT := 0;
    v_r1        VARCHAR(30);
    v_r2        VARCHAR(30);
    v_r3        VARCHAR(30);
    v_r_dup     VARCHAR(30);
    v_r_fail    VARCHAR(30);
    v_last_seq  BIGINT;
    v_res       JSONB;
    v_blocked   BOOLEAN;
    v_cnt       INTEGER;
    v_rec       RECORD;
    v_failed    INTEGER := 0;
BEGIN
    -- ========================================================================
    -- 0. Shared Deterministic Fixtures
    -- ========================================================================
    INSERT INTO auth.users (id, instance_id, aud, role, email, phone, phone_confirmed_at, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    VALUES
        (v_owner_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p43.test',  '+255712430001', now(), 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P43 Owner"}'::jsonb),
        (v_cust_a,  '00000000-0000-4300-8300-000000000000', 'authenticated', 'authenticated', 'custa@p43.test',  '+255712430002', now(), 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P43 Cust A"}'::jsonb),
        (v_cust_b,  '00000000-0000-4300-8300-000000000000', 'authenticated', 'authenticated', 'custb@p43.test',  '+255712430003', now(), 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P43 Cust B"}'::jsonb),
        (v_admin_1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin1@p43.test', '+255712430004', now(), 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P43 Admin"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles)
    VALUES
        (v_owner_a, 'owner@p43.test',  'P43 Owner',  '+255712430001', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum]),
        (v_cust_a,  'custa@p43.test',  'P43 Cust A', '+255712430002', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum]),
        (v_cust_b,  'custb@p43.test',  'P43 Cust B', '+255712430003', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum]),
        (v_admin_1, 'admin1@p43.test', 'P43 Admin',  '+255712430004', TRUE, 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum])
    ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, roles = EXCLUDED.roles, is_phone_verified = TRUE;

    INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, tin_number, is_open, is_published, is_verified, launched_at, cash_approved_by_admin)
    VALUES (v_rest_a, 'P43 Receipt Kitchen', 'p43-receipt-kitchen', 'Swahili', 'Sinza', v_owner_a, '123-456-789', TRUE, TRUE, TRUE, now() - INTERVAL '60 days', TRUE)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.restaurant_branches (id, restaurant_id, name, address, phone, opening_hours, is_active, operational_mode, cash_enabled)
    VALUES (v_branch_a, v_rest_a, 'P43 Main', 'Sinza', '+255712430010', NULL, TRUE, 'OPEN', TRUE)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.restaurant_members (restaurant_id, user_id, role, is_active, permissions)
    VALUES (v_rest_a, v_owner_a, 'OWNER', TRUE, ARRAY['ALL'])
    ON CONFLICT DO NOTHING;

    INSERT INTO public.menu_categories (id, restaurant_id, name_en, name_sw, display_order, is_active)
    VALUES (v_cat_a, v_rest_a, 'Mains', 'Vyakula', 1, TRUE)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.menu_items (id, restaurant_id, category_id, name_en, name_sw, price_tzs, is_available, is_archived)
    VALUES (v_item_a, v_rest_a, v_cat_a, 'Biryani', 'Biriani', 15000, TRUE, FALSE)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.branch_menu_items (branch_id, menu_item_id, price_tzs, is_available)
    VALUES (v_branch_a, v_item_a, 15000, TRUE)
    ON CONFLICT (branch_id, menu_item_id) DO UPDATE SET price_tzs = 15000, is_available = TRUE;

    UPDATE public.platform_financial_settings
    SET settlement_engine = 'V2', platform_legal_name = 'MloHub Tanzania Ltd', platform_tin = '999-888-777';
    UPDATE public.platform_operational_settings
    SET cash_enabled = TRUE, cash_service_fee_enabled = TRUE, cash_max_order_tzs = 50000;

    SELECT COALESCE(last_number, 0) INTO v_start_seq
    FROM public.receipt_number_counters WHERE receipt_year = v_year;
    v_start_seq := COALESCE(v_start_seq, 0);

    -- ========================================================================
    -- GROUP 1: Gap-Free Consecutive Numbers (Online + Rollback + Cash + Online)
    --          & COMMISSION_SETTLEMENT Consumes Zero Numbers
    -- ========================================================================
    BEGIN
        -- 1a. Online order 1 capture
        INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, dining_option, status, payment_status, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs, created_at, updated_at)
        VALUES (v_ord_1, 'MLO-P43-001', v_cust_a, v_rest_a, v_branch_a, 'Takeaway', 'PENDING', 'PENDING', 15000, 0, 750, 15750, now(), now());

        INSERT INTO public.payments (
            id, order_id, user_id, restaurant_id, amount_tzs, platform_commission_tzs, net_restaurant_payout_tzs,
            payment_method, method_code, payment_type, phone_number, status, provider,
            provider_reference, merchant_reference, idempotency_key, metadata, created_at, updated_at
        ) VALUES (
            v_pay_1, v_ord_1, v_cust_a, v_rest_a, 15750, 750, 14250,
            'M_PESA'::public.payment_method_enum, 'MPESA', 'ORDER_FULL', '+255712430002', 'PENDING', 'SELCOM',
            'GW-P43-001', 'REF-P43-001', 'idem_p43_001', '{}'::jsonb, now(), now()
        );

        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        PERFORM public.confirm_payment_webhook_rpc(
            p_merchant_reference => 'REF-P43-001',
            p_gateway_reference  => 'GW-P43-001',
            p_provider           => 'selcom',
            p_collected_amount   => 15750,
            p_event_id           => 'EVT-P43-001',
            p_raw_payload        => '{"currency":"TZS"}'::jsonb
        );
        RESET ROLE;

        SELECT receipt_number INTO v_r1 FROM public.payment_receipts WHERE payment_id = v_pay_1;
        IF v_r1 <> ('MLO-' || v_year::TEXT || '-' || LPAD((v_start_seq + 1)::TEXT, 6, '0')) THEN
            RAISE EXCEPTION 'Expected first receipt MLO-%-%, got %', v_year, LPAD((v_start_seq + 1)::TEXT, 6, '0'), v_r1;
        END IF;

        -- 1b. Simulated rolled-back subtransaction MUST NOT leave a gap!
        BEGIN
            INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, dining_option, status, payment_status, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs, created_at, updated_at)
            VALUES ('ord_p43_abort', 'MLO-P43-ABT', v_cust_a, v_rest_a, v_branch_a, 'Takeaway', 'COMPLETED', 'SUCCESS', 15000, 0, 750, 15750, now(), now());
            PERFORM public._issue_payment_receipt_internal(p_payment_id => NULL, p_order_id => 'ord_p43_abort');
            RAISE EXCEPTION 'simulated_rollback';
        EXCEPTION WHEN OTHERS THEN
            NULL;
        END;

        -- 1c. Cash order 2 confirmation -> MUST get exact next number (v_start_seq + 2)
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_a, 'role', 'authenticated')::text, true);
        v_ord_2 := (public.create_order_secure(
            p_branch_id => v_branch_a,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'idem-p43-cash-2',
            p_payment_method => 'CASH'::public.payment_method_enum
        ))->>'order_id';
        RESET ROLE;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        PERFORM public.transition_restaurant_order(p_order_id => v_ord_2, p_next_status => 'PREPARING', p_actor_user_id => v_owner_a, p_estimated_prep_minutes => 15);
        RESET ROLE;
        UPDATE public.orders SET accepted_at = now() - INTERVAL '5 minutes' WHERE id = v_ord_2;
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        PERFORM public.transition_restaurant_order(p_order_id => v_ord_2, p_next_status => 'READY', p_actor_user_id => v_owner_a);
        v_res := public.confirm_cash_received_secure(p_order_id => v_ord_2, p_amount_tzs => (SELECT total_tzs FROM public.orders WHERE id = v_ord_2));
        RESET ROLE;

        v_r2 := v_res->>'receipt_number';
        IF v_r2 <> ('MLO-' || v_year::TEXT || '-' || LPAD((v_start_seq + 2)::TEXT, 6, '0')) THEN
            RAISE EXCEPTION 'Gap detected! Expected MLO-%-%, got %', v_year, LPAD((v_start_seq + 2)::TEXT, 6, '0'), v_r2;
        END IF;

        -- 1d. COMMISSION_SETTLEMENT payment MUST NOT create a customer receipt or increment counter
        INSERT INTO public.payments (
            id, order_id, user_id, restaurant_id, amount_tzs, platform_commission_tzs, net_restaurant_payout_tzs,
            payment_method, method_code, payment_type, phone_number, status, provider,
            provider_reference, merchant_reference, idempotency_key, metadata, created_at, updated_at
        ) VALUES (
            v_pay_comm, NULL, v_owner_a, v_rest_a, 1500, 0, 0,
            'M_PESA'::public.payment_method_enum, 'MPESA', 'COMMISSION_SETTLEMENT', '+255712430001', 'PENDING', 'SELCOM',
            'GW-P43-COMM', 'REF-P43-COMM', 'idem_p43_comm', '{}'::jsonb, now(), now()
        );

        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        PERFORM public.confirm_payment_webhook_rpc(
            p_merchant_reference => 'REF-P43-COMM',
            p_gateway_reference  => 'GW-P43-COMM',
            p_provider           => 'selcom',
            p_collected_amount   => 1500,
            p_event_id           => 'EVT-P43-COMM',
            p_raw_payload        => '{"currency":"TZS"}'::jsonb
        );
        RESET ROLE;

        SELECT COUNT(*) INTO v_cnt FROM public.payment_receipts WHERE payment_id = v_pay_comm;
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'COMMISSION_SETTLEMENT must not get a customer receipt'; END IF;

        -- 1e. Online order 3 -> MUST get v_start_seq + 3 (proving COMMISSION_SETTLEMENT consumed 0 numbers)
        INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, dining_option, status, payment_status, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs, created_at, updated_at)
        VALUES (v_ord_3, 'MLO-P43-003', v_cust_a, v_rest_a, v_branch_a, 'Takeaway', 'PENDING', 'PENDING', 15000, 0, 750, 15750, now(), now());
        INSERT INTO public.payments (
            id, order_id, user_id, restaurant_id, amount_tzs, platform_commission_tzs, net_restaurant_payout_tzs,
            payment_method, method_code, payment_type, phone_number, status, provider,
            provider_reference, merchant_reference, idempotency_key, metadata, created_at, updated_at
        ) VALUES (
            v_pay_3, v_ord_3, v_cust_a, v_rest_a, 15750, 750, 14250,
            'AIRTEL_MONEY'::public.payment_method_enum, 'AIRTEL_MONEY', 'ORDER_FULL', '+255712430002', 'PENDING', 'SELCOM',
            'GW-P43-003', 'REF-P43-003', 'idem_p43_003', '{}'::jsonb, now(), now()
        );

        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        PERFORM public.confirm_payment_webhook_rpc(
            p_merchant_reference => 'REF-P43-003',
            p_gateway_reference  => 'GW-P43-003',
            p_provider           => 'selcom',
            p_collected_amount   => 15750,
            p_event_id           => 'EVT-P43-003',
            p_raw_payload        => '{"currency":"TZS"}'::jsonb
        );
        RESET ROLE;

        SELECT receipt_number INTO v_r3 FROM public.payment_receipts WHERE payment_id = v_pay_3;
        IF v_r3 <> ('MLO-' || v_year::TEXT || '-' || LPAD((v_start_seq + 3)::TEXT, 6, '0')) THEN
            RAISE EXCEPTION 'Expected third receipt MLO-%-%, got %', v_year, LPAD((v_start_seq + 3)::TEXT, 6, '0'), v_r3;
        END IF;

        INSERT INTO _p43_results VALUES (1, 'Gap-Free Sequence Across Online/Rollback/Cash/Commission', TRUE, v_r1 || ', ' || v_r2 || ', ' || v_r3);
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p43_results VALUES (1, 'Gap-Free Sequence Across Online/Rollback/Cash/Commission', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 2: Lock-First Idempotency, Immutability, Masked Phone & TIN
    -- ========================================================================
    BEGIN
        SELECT last_number INTO v_last_seq FROM public.receipt_number_counters WHERE receipt_year = v_year;
        v_r_dup := public._issue_payment_receipt_internal(p_payment_id => v_pay_1, p_order_id => v_ord_1);
        IF v_r_dup <> v_r1 THEN
            RAISE EXCEPTION 'Re-issuing for same payment returned different number: % vs %', v_r_dup, v_r1;
        END IF;
        IF (SELECT last_number FROM public.receipt_number_counters WHERE receipt_year = v_year) <> v_last_seq THEN
            RAISE EXCEPTION 'Counter jumped on idempotent re-issue!';
        END IF;

        -- Immutability check
        v_blocked := FALSE;
        BEGIN
            UPDATE public.payment_receipts SET total_tzs = 1 WHERE payment_id = v_pay_1;
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'payment_receipts UPDATE must be blocked'; END IF;

        -- Masked phone, TIN, not-tax-invoice check
        SELECT COUNT(*) INTO v_cnt
        FROM public.payment_receipts
        WHERE payment_id = v_pay_1
          AND masked_payer_phone = '+255 712 *** 002'
          AND restaurant_tin = '123-456-789'
          AND platform_tin = '999-888-777'
          AND is_tax_invoice = FALSE;
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'Receipt snapshot missing masked phone, TINs, or is_tax_invoice=FALSE';
        END IF;

        INSERT INTO _p43_results VALUES (2, 'Lock-First Idempotency, Immutability & Snapshot Fields', TRUE, 'same number, no counter jump, immutable, masked phone & TINs ok');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p43_results VALUES (2, 'Lock-First Idempotency, Immutability & Snapshot Fields', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 3: Forced Issuer Failure Never Aborts Payment + Recovery Job Fills It
    -- ========================================================================
    BEGIN
        INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, dining_option, status, payment_status, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs, created_at, updated_at)
        VALUES (v_ord_fail, 'MLO-P43-FAIL', v_cust_a, v_rest_a, v_branch_a, 'Takeaway', 'PENDING', 'PENDING', 15000, 0, 750, 15750, now(), now());
        INSERT INTO public.payments (
            id, order_id, user_id, restaurant_id, amount_tzs, platform_commission_tzs, net_restaurant_payout_tzs,
            payment_method, method_code, payment_type, phone_number, status, provider,
            provider_reference, merchant_reference, idempotency_key, metadata, created_at, updated_at
        ) VALUES (
            v_pay_fail, v_ord_fail, v_cust_a, v_rest_a, 15750, 750, 14250,
            'M_PESA'::public.payment_method_enum, 'MPESA', 'ORDER_FULL', '+255712430002', 'PENDING', 'SELCOM',
            'GW-P43-FAIL', 'REF-P43-FAIL', 'idem_p43_fail', '{}'::jsonb, now(), now()
        );

        -- Force an error during payment_receipts insert for v_ord_fail only
        CREATE OR REPLACE FUNCTION public._p43_force_receipt_fail()
        RETURNS TRIGGER LANGUAGE plpgsql AS $t$
        BEGIN
            IF NEW.order_id = 'ord_p43_fail' THEN
                RAISE EXCEPTION 'Simulated receipt table outage';
            END IF;
            RETURN NEW;
        END;
        $t$;

        CREATE TRIGGER trg_p43_force_receipt_fail
            BEFORE INSERT ON public.payment_receipts
            FOR EACH ROW EXECUTE FUNCTION public._p43_force_receipt_fail();

        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        PERFORM public.confirm_payment_webhook_rpc(
            p_merchant_reference => 'REF-P43-FAIL',
            p_gateway_reference  => 'GW-P43-FAIL',
            p_provider           => 'selcom',
            p_collected_amount   => 15750,
            p_event_id           => 'EVT-P43-FAIL',
            p_raw_payload        => '{"currency":"TZS"}'::jsonb
        );
        RESET ROLE;

        DROP TRIGGER trg_p43_force_receipt_fail ON public.payment_receipts;
        DROP FUNCTION public._p43_force_receipt_fail();

        -- Payment MUST still be SUCCESS despite receipt failure!
        IF (SELECT status FROM public.payments WHERE id = v_pay_fail) <> 'SUCCESS'::public.payment_status_enum THEN
            RAISE EXCEPTION 'Receipt failure must NEVER abort payment SUCCESS';
        END IF;

        -- Failure row logged
        SELECT COUNT(*) INTO v_cnt FROM public.receipt_issue_failures WHERE payment_id = v_pay_fail;
        IF v_cnt < 1 THEN RAISE EXCEPTION 'Expected receipt_issue_failures row for %', v_pay_fail; END IF;

        -- Recovery job fills the missing receipt with exact next number (v_start_seq + 4)
        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        v_res := public.issue_missing_receipts_job(p_since => now() - INTERVAL '1 hour');
        RESET ROLE;
        SELECT receipt_number INTO v_r_fail FROM public.payment_receipts WHERE payment_id = v_pay_fail;
        IF v_r_fail <> ('MLO-' || v_year::TEXT || '-' || LPAD((v_start_seq + 4)::TEXT, 6, '0')) THEN
            RAISE EXCEPTION 'Recovery job expected MLO-%-%, got %', v_year, LPAD((v_start_seq + 4)::TEXT, 6, '0'), v_r_fail;
        END IF;

        INSERT INTO _p43_results VALUES (3, 'Subtransaction Isolation & Missing Receipts Recovery Job', TRUE, 'payment stayed SUCCESS, recovered as ' || v_r_fail);
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p43_results VALUES (3, 'Subtransaction Isolation & Missing Receipts Recovery Job', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 4: RLS, Preferences & Idempotent 4-Step Refund Notifications
    -- ========================================================================
    BEGIN
        -- Customer B refused on Customer A's receipt
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_b, 'role', 'authenticated')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.get_customer_receipt(p_order_id => v_ord_1, p_payment_id => NULL);
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Customer B must be refused Customer A receipt'; END IF;

        -- Customer A reads own receipt + saves preference + reads history
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_a, 'role', 'authenticated')::text, true);
        v_res := public.get_customer_receipt(p_order_id => v_ord_1, p_payment_id => NULL);
        IF COALESCE((v_res->>'found')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'Customer A should read own receipt';
        END IF;
        PERFORM public.save_customer_payment_preference_secure(p_method => 'MPESA', p_phone => '+255712430002');
        v_res := public.get_customer_payments_history(p_filter => 'ALL', p_limit => 20, p_offset => 0);
        RESET ROLE;

        IF (SELECT last_payment_method FROM public.profiles WHERE id = v_cust_a) <> 'MPESA' THEN
            RAISE EXCEPTION 'Payment preference not saved to profile';
        END IF;

        -- 4-step refund notifications (idempotent per refund_id:status)
        INSERT INTO public.refund_requests (
            id, payment_id, order_id, customer_user_id, restaurant_id,
            requested_amount_tzs, approved_amount_tzs, reason_code, status,
            requested_by, idempotency_key
        ) VALUES (
            v_ref_id, v_pay_1, v_ord_1, v_cust_a, v_rest_a,
            5000, 5000, 'MISSING_ITEM', 'REQUESTED'::public.refund_status_enum,
            v_cust_a, 'refund:p43:001'
        );
        UPDATE public.refund_requests SET status = 'APPROVED'::public.refund_status_enum WHERE id = v_ref_id;
        UPDATE public.refund_requests SET status = 'PROVIDER_PROCESSING'::public.refund_status_enum WHERE id = v_ref_id;
        UPDATE public.refund_requests SET status = 'REFUNDED'::public.refund_status_enum WHERE id = v_ref_id;

        SELECT COUNT(*) INTO v_cnt
        FROM public.notification_event_outbox
        WHERE idempotency_key LIKE ('refund_step:' || v_ref_id::TEXT || ':%');
        IF v_cnt <> 4 THEN
            RAISE EXCEPTION 'Expected 4 distinct refund step outbox events, got %', v_cnt;
        END IF;

        INSERT INTO _p43_results VALUES (4, 'RLS, Preferences & 4-Step Refund Notifications', TRUE, 'cust B blocked, pref saved, 4 refund steps notified');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p43_results VALUES (4, 'RLS, Preferences & 4-Step Refund Notifications', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- SUMMARY REPORT
    -- ========================================================================
    FOR v_rec IN SELECT * FROM _p43_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        ELSE
            RAISE NOTICE 'FAIL [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
            v_failed := v_failed + 1;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P4-3 SQL test suite failed: % group(s) failed.', v_failed;
    END IF;
END;
$$;

ROLLBACK;
