\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P5-0 SQL Test Pack: Finance-Admin Money Controls RBAC, Stable Error Codes,
--                     Opening Balances & Support Contact Placeholder Cleanup
--
-- Authoritative Enum Reference (Rule I):
--   order_status_enum           : PENDING, ACCEPTED, PREPARING, READY, OUT_FOR_DELIVERY, COMPLETED, CANCELLED
--   payment_status_enum         : PENDING, SUCCESS, FAILED, CANCELLED, REFUNDED, EXPIRED, PENDING_CASH
--   payment_method_enum         : M_PESA, AIRTEL_MONEY, MIXX_BY_YAS, HALOPESA, CARD, CASH, CRDB, NMB
--   financial_account_type_enum : CUSTOMER_PAYMENT_CLEARING, RESTAURANT_PAYABLE, PLATFORM_REVENUE,
--                                 RESERVATION_DEPOSIT_HOLDING, REFUND_PAYABLE, PROVIDER_RECEIVABLE,
--                                 PAYOUT_CLEARING, DISPUTE_RESERVE, ADJUSTMENT, RESTAURANT_RECEIVABLE, VAT_PAYABLE
--   financial_entry_type_enum   : PAYMENT_COLLECTION, PLATFORM_COMMISSION, RESTAURANT_PAYABLE_CREDIT,
--                                 RESERVATION_DEPOSIT_HELD, RESERVATION_DEPOSIT_REVENUE, REFUND_REVERSAL,
--                                 DISPUTE_HOLD, DISPUTE_RELEASE, SETTLEMENT_PAYOUT, FINANCIAL_ADJUSTMENT,
--                                 CASH_COMMISSION_DUE, OPENING_BALANCE, CARRY_FORWARD, COMMISSION_SETTLEMENT, VAT_COLLECTED
--   user_role_enum              : CUSTOMER, RESTAURANT_OWNER, RESTAURANT_STAFF, ADMIN, SUPER_ADMIN, FINANCE
--   restaurant_member_role_enum : OWNER, MANAGER, CHEF, STAFF
-- ============================================================================

CREATE TEMP TABLE _p50_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_owner_a     UUID := '11111111-5000-5000-8500-000000000001';
    v_owner_b     UUID := '11111111-5000-5000-8500-000000000002';
    v_plain_admin UUID := '11111111-5000-5000-8500-000000000004';
    v_fin_admin   UUID := '11111111-5000-5000-8500-000000000005';
    v_super_1     UUID := '11111111-5000-5000-8500-000000000006';
    v_super_2     UUID := '11111111-5000-5000-8500-000000000007';
    v_cust        UUID := '11111111-5000-5000-8500-000000000008';

    v_rest_a      VARCHAR(80) := 'rest_p50_alpha';
    v_rest_b      VARCHAR(80) := 'rest_p50_beta';
    v_branch_a    UUID := '22222222-5000-5000-8500-000000000001';
    v_branch_b    UUID := '22222222-5000-5000-8500-000000000002';

    v_res         JSONB;
    v_res2        JSONB;
    v_req_id      UUID;
    v_blocked     BOOLEAN;
    v_unbal       INTEGER;
    v_rec         RECORD;
    v_failed      INTEGER := 0;
BEGIN
    -- ========================================================================
    -- 0. Shared Deterministic Fixtures (copied from p45, Rule H & N)
    -- ========================================================================
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_owner_a,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner_a@p50.test',     'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P50 Owner A"}'::jsonb),
            (v_owner_b,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner_b@p50.test',     'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P50 Owner B"}'::jsonb),
            (v_plain_admin, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'plain_admin@p50.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P50 Plain Admin"}'::jsonb),
            (v_fin_admin,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fin_admin@p50.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P50 Finance Admin"}'::jsonb),
            (v_super_1,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'super1@p50.test',      'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P50 Super 1"}'::jsonb),
            (v_super_2,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'super2@p50.test',      'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P50 Super 2"}'::jsonb),
            (v_cust,        '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust@p50.test',        'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P50 Customer"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles)
        VALUES
            (v_owner_a,     'owner_a@p50.test',     'P50 Owner A',       '+255712500001', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum]),
            (v_owner_b,     'owner_b@p50.test',     'P50 Owner B',       '+255712500002', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum]),
            (v_plain_admin, 'plain_admin@p50.test', 'P50 Plain Admin',   '+255712500004', TRUE, 'ADMIN',            ARRAY['ADMIN'::public.user_role_enum]),
            (v_fin_admin,   'fin_admin@p50.test',   'P50 Finance Admin', '+255712500005', TRUE, 'ADMIN',            ARRAY['ADMIN'::public.user_role_enum, 'FINANCE'::public.user_role_enum]),
            (v_super_1,     'super1@p50.test',      'P50 Super 1',       '+255712500006', TRUE, 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum]),
            (v_super_2,     'super2@p50.test',      'P50 Super 2',       '+255712500007', TRUE, 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum]),
            (v_cust,        'cust@p50.test',        'P50 Customer',      '+255712500008', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum])
        ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, roles = EXCLUDED.roles, status = 'ACTIVE';

        INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, launched_at)
        VALUES
            (v_rest_a, 'P50 Alpha Kitchen', 'p50-alpha-kitchen', 'Swahili', 'Sinza, Dar es Salaam',     v_owner_a, TRUE, TRUE, TRUE, now() - INTERVAL '60 days'),
            (v_rest_b, 'P50 Beta Grill',    'p50-beta-grill',    'Grill',   'Mikocheni, Dar es Salaam', v_owner_b, TRUE, TRUE, TRUE, now() - INTERVAL '60 days')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_branches (id, restaurant_id, name, address, phone, opening_hours, is_active, operational_mode)
        VALUES
            (v_branch_a, v_rest_a, 'Alpha Main', 'Sinza',     '+255712500010', NULL, TRUE, 'OPEN'),
            (v_branch_b, v_rest_b, 'Beta Main',  'Mikocheni', '+255712500011', NULL, TRUE, 'OPEN')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_members (restaurant_id, user_id, role, is_active, permissions)
        VALUES
            (v_rest_a, v_owner_a, 'OWNER', TRUE, ARRAY['ALL']),
            (v_rest_b, v_owner_b, 'OWNER', TRUE, ARRAY['ALL'])
        ON CONFLICT DO NOTHING;

        INSERT INTO public.platform_financial_settings (
            id, settlement_engine, environment_name, vat_registered, vat_number, vat_rate_bps,
            vat_prices_inclusive, vat_effective_from, fiscal_receipts_enabled, fiscal_receipt_provider
        ) VALUES (TRUE, 'V1', 'production', FALSE, NULL, 1800, TRUE, NULL, FALSE, 'NONE')
        ON CONFLICT (id) DO UPDATE SET
            settlement_engine = 'V1',
            environment_name = 'production',
            vat_registered = FALSE,
            vat_number = NULL,
            vat_rate_bps = 1800,
            vat_prices_inclusive = TRUE,
            vat_effective_from = NULL,
            fiscal_receipts_enabled = FALSE,
            fiscal_receipt_provider = 'NONE';

        INSERT INTO public.platform_operational_settings (
            id, max_single_payout_tzs, max_daily_payout_tzs, cash_enabled
        ) VALUES (TRUE, 2000000, 10000000, FALSE)
        ON CONFLICT (id) DO UPDATE SET
            max_single_payout_tzs = 2000000,
            max_daily_payout_tzs  = 10000000,
            cash_enabled          = FALSE;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- ========================================================================
    -- GROUP 1: Tax settings RBAC (FINANCE admin + AAL2 allowed; plain ADMIN refused; two-admin flow)
    -- ========================================================================
    BEGIN
        -- 1a. Anon refused
        SET LOCAL ROLE anon;
        PERFORM set_config('request.jwt.claims', '{}', true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.request_tax_settings_change_secure(
                p_vat_registered => FALSE,
                p_reason => 'Anon attempt'
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%FINANCE_ADMIN_REQUIRED%' OR SQLERRM ILIKE '%permission denied%' THEN
                v_blocked := TRUE;
            END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'anon must be refused request_tax_settings_change_secure'; END IF;

        -- 1b. Plain ADMIN even WITH AAL2 MUST be refused (403 FINANCE_ADMIN_REQUIRED)
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_plain_admin, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.request_tax_settings_change_secure(
                p_vat_registered => TRUE,
                p_vat_number => 'VRN-50-111111-A',
                p_vat_rate_bps => 1800,
                p_vat_prices_inclusive => TRUE,
                p_vat_effective_from => '2027-01-01 00:00:00+03'::timestamptz,
                p_reason => 'Plain admin attempt'
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%FINANCE_ADMIN_REQUIRED%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'plain ADMIN with AAL2 must be refused with FINANCE_ADMIN_REQUIRED'; END IF;

        -- 1c. FINANCE role admin WITHOUT AAL2 (aal1) refused
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_fin_admin, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.request_tax_settings_change_secure(
                p_vat_registered => TRUE,
                p_vat_number => 'VRN-50-111111-A',
                p_vat_rate_bps => 1800,
                p_vat_prices_inclusive => TRUE,
                p_vat_effective_from => '2027-01-01 00:00:00+03'::timestamptz,
                p_reason => 'Finance admin without MFA'
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%FINANCE_ADMIN_REQUIRED%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'FINANCE admin without AAL2 must be refused'; END IF;

        -- 1d. FINANCE role admin WITH AAL2 CAN request tax settings change & read money controls state!
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_fin_admin, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.request_tax_settings_change_secure(
            p_vat_registered => TRUE,
            p_vat_number => 'VRN-50-999888-B',
            p_vat_rate_bps => 1800,
            p_vat_prices_inclusive => TRUE,
            p_vat_effective_from => '2027-02-01 00:00:00+03'::timestamptz,
            p_fiscal_receipts_enabled => FALSE,
            p_fiscal_receipt_provider => 'NONE',
            p_reason => 'Finance admin submitting VAT registration'
        );
        v_req_id := (v_res->>'request_id')::UUID;

        -- Self-approve refused with 403 SAME_ADMIN_FORBIDDEN
        v_blocked := FALSE;
        BEGIN
            PERFORM public.approve_tax_settings_change_secure(p_request_id => v_req_id, p_approve => TRUE);
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%SAME_ADMIN_FORBIDDEN%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN
            RESET ROLE;
            RAISE EXCEPTION 'self-approval must raise SAME_ADMIN_FORBIDDEN';
        END IF;

        -- State reader exposes pending request with requester name
        v_res2 := public.get_admin_money_controls_state();
        RESET ROLE;
        IF jsonb_array_length(v_res2->'pending_tax_requests') < 1 THEN
            RAISE EXCEPTION 'get_admin_money_controls_state did not return pending_tax_requests';
        END IF;

        -- 1e. Second finance/super admin approves
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.approve_tax_settings_change_secure(p_request_id => v_req_id, p_approve => TRUE);
        RESET ROLE;

        IF NOT EXISTS (SELECT 1 FROM public.platform_financial_settings WHERE vat_registered = TRUE AND vat_number = 'VRN-50-999888-B') THEN
            RAISE EXCEPTION 'tax settings change was not applied after second-admin approval';
        END IF;

        INSERT INTO _p50_results VALUES (1, 'Tax settings RBAC (FINANCE+AAL2 ok, plain ADMIN refused, 2-admin flow)', TRUE, 'plain ADMIN refused, FINANCE+AAL2 requested, self-approve blocked, Super 1 approved');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p50_results VALUES (1, 'Tax settings RBAC (FINANCE+AAL2 ok, plain ADMIN refused, 2-admin flow)', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 2: Settlement engine switch RBAC + CASH_REQUIRES_V2 guard (self-contained)
    -- ========================================================================
    BEGIN
        UPDATE public.platform_financial_settings SET settlement_engine = 'V1';
        UPDATE public.platform_operational_settings SET cash_enabled = FALSE WHERE id = TRUE;

        -- 2a. Plain ADMIN with AAL2 refused
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_plain_admin, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.request_settlement_engine_switch_secure(
                p_to_engine => 'V2',
                p_reason => 'Plain admin switch attempt'
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%FINANCE_ADMIN_REQUIRED%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'plain ADMIN must be refused request_settlement_engine_switch_secure'; END IF;

        -- 2b. FINANCE admin requests V1 -> V2, Super 1 approves
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_fin_admin, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.request_settlement_engine_switch_secure(
            p_to_engine => 'V2',
            p_reason => 'Enable Settlement V2 for cash netting'
        );
        v_req_id := (v_res->>'request_id')::UUID;
        RESET ROLE;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.approve_settlement_engine_switch_secure(p_request_id => v_req_id, p_approve => TRUE);
        -- Idempotent repeat
        v_res2 := public.approve_settlement_engine_switch_secure(p_request_id => v_req_id, p_approve => TRUE);
        RESET ROLE;

        IF COALESCE((v_res2->>'idempotent')::boolean, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'second engine approval did not return idempotent=true';
        END IF;

        -- 2c. Turn cash_enabled = TRUE -> switching V2 -> V1 MUST raise 409 CASH_REQUIRES_V2
        UPDATE public.platform_operational_settings SET cash_enabled = TRUE WHERE id = TRUE;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.request_settlement_engine_switch_secure(
                p_to_engine => 'V1',
                p_reason => 'Attempt revert while COD enabled'
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%CASH_REQUIRES_V2%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'switching V2 -> V1 while cash_enabled=TRUE must raise CASH_REQUIRES_V2'; END IF;

        UPDATE public.platform_operational_settings SET cash_enabled = FALSE WHERE id = TRUE;

        INSERT INTO _p50_results VALUES (2, 'Settlement engine switch RBAC, idempotency & CASH_REQUIRES_V2', TRUE, 'plain ADMIN refused, V1->V2 approved, V2->V1 blocked while cash_enabled=TRUE');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p50_results VALUES (2, 'Settlement engine switch RBAC, idempotency & CASH_REQUIRES_V2', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 3: Opening balances RBAC (FINANCE+AAL2 dry-run ok; plain ADMIN refused; apply balanced & idempotent)
    -- ========================================================================
    BEGIN
        -- Self-contained verified captured order + snapshot for Rest B with no ledger entry yet (gap = 9,000)
        INSERT INTO public.orders (
            id, order_number, user_id, restaurant_id, branch_id, dining_option, status, payment_status,
            payment_method, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs,
            completed_at, created_at, updated_at
        ) VALUES (
            'ord_p50_ob1', 'MLO-P50-OB1', v_cust, v_rest_b, v_branch_b, 'Takeaway', 'COMPLETED', 'SUCCESS',
            'M_PESA', 10000, 0, 500, 10500, now() - INTERVAL '2 days', now() - INTERVAL '2 days', now() - INTERVAL '2 days'
        );

        INSERT INTO public.payments (
            id, order_id, user_id, restaurant_id,
            amount_tzs, platform_commission_tzs, net_restaurant_payout_tzs,
            payment_method, method_code, payment_type, phone_number,
            status, provider, provider_reference, provider_transaction_id, merchant_reference, idempotency_key,
            webhook_verified, paid_at, confirmed_at, metadata, created_at, updated_at
        ) VALUES (
            'pay_p50_ob1', 'ord_p50_ob1', v_cust, v_rest_b,
            10500, 1000, 9000,
            'M_PESA'::public.payment_method_enum, 'MPESA', 'ORDER_FULL', '+255712500008',
            'SUCCESS', 'selcom', 'GW-P50-OB1', 'GW-P50-OB1', 'REF-P50-OB1', 'idem_pay_p50_ob1',
            TRUE, now() - INTERVAL '2 days', now() - INTERVAL '2 days', '{}'::jsonb, now() - INTERVAL '2 days', now() - INTERVAL '2 days'
        );

        INSERT INTO public.order_financial_snapshots (
            order_id, restaurant_id, payment_id, gross_food_sales_tzs, customer_service_fee_tzs,
            restaurant_delivery_fee_tzs, discount_tzs, platform_commission_tzs,
            restaurant_net_payable_tzs, commission_basis_points_snapshot
        ) VALUES (
            'ord_p50_ob1', v_rest_b, 'pay_p50_ob1', 10000, 500, 0, 0, 1000, 9000, 1000
        );

        -- 3a. Plain ADMIN even WITH AAL2 MUST be refused on dry-run (Reviewer Adjustment #1)
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_plain_admin, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.compute_opening_balances_secure(p_dry_run => TRUE, p_restaurant_ids => ARRAY[v_rest_b]);
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%FINANCE_ADMIN_REQUIRED%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'plain ADMIN must be refused opening-balance dry-run'; END IF;

        -- 3b. FINANCE admin WITH AAL2 CAN run dry-run
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_fin_admin, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.compute_opening_balances_secure(p_dry_run => TRUE, p_restaurant_ids => ARRAY[v_rest_b]);
        IF COALESCE((v_res->'rows'->0->>'gap_tzs')::bigint, 0) <> 9000 THEN
            RESET ROLE;
            RAISE EXCEPTION 'expected dry-run gap_tzs=9000 for Rest B, got %', v_res;
        END IF;

        -- 3c. Apply with NULL ids refused with OPENING_BALANCE_IDS_REQUIRED
        v_blocked := FALSE;
        BEGIN
            PERFORM public.compute_opening_balances_secure(p_dry_run => FALSE, p_restaurant_ids => NULL);
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%OPENING_BALANCE_IDS_REQUIRED%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN
            RESET ROLE;
            RAISE EXCEPTION 'apply without explicit p_restaurant_ids must raise OPENING_BALANCE_IDS_REQUIRED';
        END IF;

        -- 3d. Selected apply posts balanced OPENING_BALANCE batch; repeat apply is idempotent (applied_count = 0)
        v_res  := public.compute_opening_balances_secure(p_dry_run => FALSE, p_restaurant_ids => ARRAY[v_rest_b]);
        v_res2 := public.compute_opening_balances_secure(p_dry_run => FALSE, p_restaurant_ids => ARRAY[v_rest_b]);
        RESET ROLE;

        IF COALESCE((v_res->>'applied_count')::int, -1) <> 1 OR COALESCE((v_res2->>'applied_count')::int, -1) <> 0 THEN
            RAISE EXCEPTION 'opening balance apply/idempotency mismatch: first=%, second=%', v_res, v_res2;
        END IF;

        SELECT COUNT(*) INTO v_unbal
        FROM (
            SELECT batch_id FROM public.financial_ledger_entries
            GROUP BY batch_id
            HAVING COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'DEBIT'), 0)
                <> COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'CREDIT'), 0)
        ) u;
        IF v_unbal > 0 THEN RAISE EXCEPTION '% unbalanced ledger batch(es) found', v_unbal; END IF;

        INSERT INTO _p50_results VALUES (3, 'Opening balances RBAC (FINANCE+AAL2 dry-run & apply, balanced & idempotent)', TRUE, 'plain ADMIN refused dry-run, FINANCE+AAL2 dry-run=9000, apply=1, repeat=0, DEBIT=CREDIT');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p50_results VALUES (3, 'Opening balances RBAC (FINANCE+AAL2 dry-run & apply, balanced & idempotent)', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 4: Support contact default '' & digit-only placeholder stripping
    -- ========================================================================
    BEGIN
        -- 4a. Column default on platform_operational_settings.support_phone is ''
        IF NOT EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = 'platform_operational_settings'
              AND column_name = 'support_phone'
              AND column_default LIKE '''''%'
        ) THEN
            RAISE EXCEPTION 'platform_operational_settings.support_phone default is not empty string';
        END IF;

        -- 4b. Even if spaced placeholder digits are written, get_public_platform_switches() returns ''
        UPDATE public.platform_operational_settings
        SET support_phone = '+255 700 ' || repeat('0', 3) || ' ' || repeat('0', 3),
            support_whatsapp = '+255-700-' || repeat('0', 6)
        WHERE id = TRUE;

        SET LOCAL ROLE anon;
        PERFORM set_config('request.jwt.claims', '{}', true);
        v_res := public.get_public_platform_switches();
        RESET ROLE;

        IF COALESCE(v_res->'support_contact'->>'phone', 'x') <> ''
           OR COALESCE(v_res->'support_contact'->>'whatsapp', 'x') <> '' THEN
            RAISE EXCEPTION 'get_public_platform_switches leaked placeholder digits: %', v_res->'support_contact';
        END IF;

        INSERT INTO _p50_results VALUES (4, 'Support phone default empty & digit-only placeholder stripping', TRUE, 'column default is empty string; spaced/hyphenated placeholder returns empty');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p50_results VALUES (4, 'Support phone default empty & digit-only placeholder stripping', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- SUMMARY
    -- ========================================================================
    RAISE NOTICE '================ P5-0 SQL TEST PACK SUMMARY ================';
    FOR v_rec IN SELECT * FROM _p50_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        ELSE
            v_failed := v_failed + 1;
            RAISE NOTICE 'FAIL [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        END IF;
    END LOOP;
    RAISE NOTICE '============================================================';

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'FAIL: P5-0 SQL test suite had % failing group(s). See PASS/FAIL list above.', v_failed;
    END IF;
END $$;

ROLLBACK;
