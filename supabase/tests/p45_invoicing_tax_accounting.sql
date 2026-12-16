\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P4-5 SQL Test Pack: Monthly Commission Invoicing, Credit Notes, Two-Admin VAT,
--                     Fiscal Receipts Queue, Accountant Reports & Retention Safety
--
-- Authoritative Enum Reference:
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
--   user_role_enum              : CUSTOMER, RESTAURANT_OWNER, RESTAURANT_STAFF, ADMIN, SUPER_ADMIN
--   restaurant_member_role_enum : OWNER, MANAGER, CHEF, STAFF
-- ============================================================================

CREATE TEMP TABLE _p45_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_owner_a   UUID := '11111111-4500-4500-8500-000000000001';
    v_owner_b   UUID := '11111111-4500-4500-8500-000000000002';
    v_chef_a    UUID := '11111111-4500-4500-8500-000000000003';
    v_mgr_nofin UUID := '11111111-4500-4500-8500-000000000004';
    v_mgr_fin   UUID := '11111111-4500-4500-8500-000000000005';
    v_admin_1   UUID := '11111111-4500-4500-8500-000000000006';
    v_admin_2   UUID := '11111111-4500-4500-8500-000000000007';
    v_cust      UUID := '11111111-4500-4500-8500-000000000008';

    v_rest_a    VARCHAR(80) := 'rest_p45_mixed';
    v_rest_b    VARCHAR(80) := 'rest_p45_promo0';
    v_branch_a  UUID := '22222222-4500-4500-8500-000000000001';
    v_branch_b  UUID := '22222222-4500-4500-8500-000000000002';

    v_ord_on1   VARCHAR(80) := 'ord_p45_on1';
    v_ord_on2   VARCHAR(80) := 'ord_p45_on2';
    v_ord_cash1 VARCHAR(80) := 'ord_p45_cash1';
    v_ord_promo VARCHAR(80) := 'ord_p45_promo';
    v_ord_vat_pre  VARCHAR(80) := 'ord_p45_vat_pre';
    v_ord_vat_post VARCHAR(80) := 'ord_p45_vat_post';

    v_oct_mid   TIMESTAMPTZ := '2026-10-15 12:00:00+03';
    v_nov_pre   TIMESTAMPTZ := '2026-11-05 12:00:00+03';
    v_nov_eff   TIMESTAMPTZ := '2026-11-15 00:00:00+03';
    v_nov_post  TIMESTAMPTZ := '2026-11-20 12:00:00+03';

    v_res       JSONB;
    v_res2      JSONB;
    v_bal       JSONB;
    v_inv_a     RECORD;
    v_inv_b     RECORD;
    v_req_id    UUID;
    v_batch_id  UUID;
    v_rcpt_pre  VARCHAR(30);
    v_rcpt_post VARCHAR(30);
    v_blocked   BOOLEAN;
    v_cnt       INTEGER;
    v_unbal     INTEGER;
    v_rec       RECORD;
    v_failed    INTEGER := 0;
BEGIN
    -- ========================================================================
    -- 0. Shared Deterministic Fixtures
    -- ========================================================================
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_owner_a,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner_a@p45.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P45 Owner A"}'::jsonb),
            (v_owner_b,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner_b@p45.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P45 Owner B"}'::jsonb),
            (v_chef_a,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'chef_a@p45.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P45 Chef A"}'::jsonb),
            (v_mgr_nofin, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr_nf@p45.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P45 Mgr NoFin"}'::jsonb),
            (v_mgr_fin,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr_fin@p45.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P45 Mgr Fin"}'::jsonb),
            (v_admin_1,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin1@p45.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P45 Admin 1"}'::jsonb),
            (v_admin_2,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin2@p45.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P45 Admin 2"}'::jsonb),
            (v_cust,      '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust@p45.test',    'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P45 Cust"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles)
        VALUES
            (v_owner_a,   'owner_a@p45.test', 'P45 Owner A',   '+255712450001', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum]),
            (v_owner_b,   'owner_b@p45.test', 'P45 Owner B',   '+255712450002', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum]),
            (v_chef_a,    'chef_a@p45.test',  'P45 Chef A',    '+255712450003', TRUE, 'RESTAURANT_STAFF', ARRAY['RESTAURANT_STAFF'::public.user_role_enum]),
            (v_mgr_nofin, 'mgr_nf@p45.test',  'P45 Mgr NoFin', '+255712450004', TRUE, 'RESTAURANT_STAFF', ARRAY['RESTAURANT_STAFF'::public.user_role_enum]),
            (v_mgr_fin,   'mgr_fin@p45.test', 'P45 Mgr Fin',   '+255712450005', TRUE, 'RESTAURANT_STAFF', ARRAY['RESTAURANT_STAFF'::public.user_role_enum]),
            (v_admin_1,   'admin1@p45.test',  'P45 Admin 1',   '+255712450006', TRUE, 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum]),
            (v_admin_2,   'admin2@p45.test',  'P45 Admin 2',   '+255712450007', TRUE, 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum]),
            (v_cust,      'cust@p45.test',    'P45 Cust',      '+255712450008', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum])
        ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, roles = EXCLUDED.roles;

        INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, launched_at)
        VALUES
            (v_rest_a, 'P45 Mixed Bistro',  'p45-mixed-bistro',  'Swahili', 'Sinza, Dar es Salaam',     v_owner_a, TRUE, TRUE, TRUE, now() - INTERVAL '90 days'),
            (v_rest_b, 'P45 New Promo Spot','p45-new-promo-spot','Grill',   'Mikocheni, Dar es Salaam', v_owner_b, TRUE, TRUE, TRUE, now() - INTERVAL '10 days')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_branches (id, restaurant_id, name, address, phone, opening_hours, is_active, operational_mode)
        VALUES
            (v_branch_a, v_rest_a, 'Mixed Main', 'Sinza',     '+255712450010', NULL, TRUE, 'OPEN'),
            (v_branch_b, v_rest_b, 'Promo Main', 'Mikocheni', '+255712450011', NULL, TRUE, 'OPEN')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_members (restaurant_id, user_id, role, is_active, permissions)
        VALUES
            (v_rest_a, v_owner_a,   'OWNER',   TRUE, ARRAY['ALL']),
            (v_rest_b, v_owner_b,   'OWNER',   TRUE, ARRAY['ALL']),
            (v_rest_a, v_chef_a,    'CHEF',    TRUE, ARRAY['MANAGE_ORDERS']),
            (v_rest_a, v_mgr_nofin, 'MANAGER', TRUE, ARRAY['MANAGE_ORDERS']),
            (v_rest_a, v_mgr_fin,   'MANAGER', TRUE, ARRAY['VIEW_FINANCE'])
        ON CONFLICT DO NOTHING;

        INSERT INTO public.platform_financial_settings (
            id, environment_name, vat_registered, vat_number, vat_rate_bps, vat_prices_inclusive,
            vat_effective_from, fiscal_receipts_enabled, fiscal_receipt_provider
        ) VALUES (TRUE, 'production', FALSE, NULL, 1800, TRUE, NULL, FALSE, 'NONE')
        ON CONFLICT (id) DO UPDATE SET
            environment_name = 'production',
            vat_registered = FALSE,
            vat_number = NULL,
            vat_rate_bps = 1800,
            vat_prices_inclusive = TRUE,
            vat_effective_from = NULL,
            fiscal_receipts_enabled = FALSE,
            fiscal_receipt_provider = 'NONE';

        -- October 2026 orders (VAT OFF):
        --   Rest A: 1 online Delivery (comm 1,000), 1 online Takeaway (comm 500), 1 cash Delivery (comm 800 + svc 500 = 1,300 owed)
        --   Rest B: 1 online Takeaway (0% first month promo -> comm 0)
        INSERT INTO public.orders (
            id, order_number, user_id, restaurant_id, branch_id, dining_option, status, payment_status,
            payment_method, cash_confirmed_at, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs,
            completed_at, created_at, updated_at
        ) VALUES
            (v_ord_on1,   'MLO-P45-O1', v_cust, v_rest_a, v_branch_a, 'Delivery', 'COMPLETED', 'SUCCESS', 'M_PESA', NULL,      10000, 2000, 500, 12500, v_oct_mid, v_oct_mid, v_oct_mid),
            (v_ord_on2,   'MLO-P45-O2', v_cust, v_rest_a, v_branch_a, 'Takeaway', 'COMPLETED', 'SUCCESS', 'M_PESA', NULL,       5000,    0, 500,  5500, v_oct_mid, v_oct_mid, v_oct_mid),
            (v_ord_cash1, 'MLO-P45-C1', v_cust, v_rest_a, v_branch_a, 'Delivery', 'COMPLETED', 'SUCCESS', 'CASH',   v_oct_mid,  8000, 2000, 500, 10500, v_oct_mid, v_oct_mid, v_oct_mid),
            (v_ord_promo, 'MLO-P45-P1', v_cust, v_rest_b, v_branch_b, 'Takeaway', 'COMPLETED', 'SUCCESS', 'M_PESA', NULL,      10000,    0, 500, 10500, v_oct_mid, v_oct_mid, v_oct_mid);

        INSERT INTO public.order_financial_snapshots (
            order_id, restaurant_id, gross_food_sales_tzs, customer_service_fee_tzs,
            restaurant_delivery_fee_tzs, discount_tzs, platform_commission_tzs,
            restaurant_net_payable_tzs, commission_basis_points_snapshot, created_at
        ) VALUES
            (v_ord_on1,   v_rest_a, 10000, 500, 2000, 0, 1000, 11000, 1000, v_oct_mid),
            (v_ord_on2,   v_rest_a,  5000, 500,    0, 0,  500,  4500, 1000, v_oct_mid),
            (v_ord_cash1, v_rest_a,  8000, 500, 2000, 0,  800,  9200, 1000, v_oct_mid),
            (v_ord_promo, v_rest_b, 10000, 500,    0, 0,    0, 10000,    0, v_oct_mid);

        -- Post the matching CASH_COMMISSION_DUE (1,300 = 800 comm + 500 svc) on RESTAURANT_RECEIVABLE for Rest A
        INSERT INTO public.financial_posting_batches (id, batch_type, total_amount_tzs, is_balanced, idempotency_key, created_at)
        VALUES (gen_random_uuid(), 'CASH_ORDER_FEE', 1300, FALSE, 'p45:cash_fee:oct', v_oct_mid)
        RETURNING id INTO v_batch_id;

        INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id,
            amount_tzs, direction, account_type, occurred_at, idempotency_key
        ) VALUES
            (v_batch_id, 'CASH_COMMISSION_DUE', 'ORDER', v_ord_cash1, v_rest_a, 1300, 'DEBIT',  'RESTAURANT_RECEIVABLE', v_oct_mid, 'p45:cash_fee:oct:dr'),
            (v_batch_id, 'CASH_COMMISSION_DUE', 'ORDER', v_ord_cash1, v_rest_a, 1300, 'CREDIT', 'PLATFORM_REVENUE',      v_oct_mid, 'p45:cash_fee:oct:cr');
        PERFORM public.close_and_verify_posting_batch(v_batch_id);
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- ========================================================================
    -- GROUP 1: Monthly invoices (0% promo, mixed online/cash, netting, partial & full allocation)
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        v_res  := public.generate_monthly_commission_invoices_job(p_month_start => DATE '2026-10-01');
        -- Idempotent repeat creates 0 new invoices
        v_res2 := public.generate_monthly_commission_invoices_job(p_month_start => DATE '2026-10-01');
        RESET ROLE;

        IF COALESCE((v_res2->>'created')::int, -1) <> 0 THEN
            RAISE EXCEPTION 'monthly invoice generator was not idempotent on repeat: %', v_res2;
        END IF;

        SELECT * INTO v_inv_a FROM public.restaurant_commission_invoices
        WHERE restaurant_id = v_rest_a AND document_type = 'INVOICE' AND period_start = ('2026-10-01 00:00:00+03'::timestamptz);
        SELECT * INTO v_inv_b FROM public.restaurant_commission_invoices
        WHERE restaurant_id = v_rest_b AND document_type = 'INVOICE' AND period_start = ('2026-10-01 00:00:00+03'::timestamptz);

        -- Rest B (0% promo): balance_due = 0, status = SETTLED, vat_registered = FALSE
        IF v_inv_b.status <> 'SETTLED' OR v_inv_b.balance_due_tzs <> 0 OR v_inv_b.vat_registered IS TRUE THEN
            RAISE EXCEPTION '0%% promo invoice wrong: status=%, due=%, vat=%', v_inv_b.status, v_inv_b.balance_due_tzs, v_inv_b.vat_registered;
        END IF;

        -- Rest A: online commission 1,500 is amount_netted (NOT in balance_due); balance_due = 800 + 500 = 1,300
        IF v_inv_a.amount_netted_tzs <> 1500 OR v_inv_a.balance_due_tzs <> 1300 OR v_inv_a.status <> 'DUE' THEN
            RAISE EXCEPTION 'Rest A invoice math wrong: netted=%, due=%, status=%', v_inv_a.amount_netted_tzs, v_inv_a.balance_due_tzs, v_inv_a.status;
        END IF;

        -- Verify invoice balance_due equals get_restaurant_balance.owed_to_mlohub_tzs!
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        v_bal := public.get_restaurant_balance(p_restaurant_id => v_rest_a);
        RESET ROLE;
        IF COALESCE((v_bal->>'owed_to_mlohub_tzs')::bigint, -1) <> v_inv_a.balance_due_tzs THEN
            RAISE EXCEPTION 'invoice balance_due (%) != get_restaurant_balance.owed_to_mlohub_tzs (%)', v_inv_a.balance_due_tzs, v_bal->>'owed_to_mlohub_tzs';
        END IF;

        -- Post partial COMMISSION_SETTLEMENT credit (500) -> trigger auto-allocates -> PARTIALLY_PAID (due 800)
        INSERT INTO public.financial_posting_batches (id, batch_type, total_amount_tzs, is_balanced, idempotency_key)
        VALUES (gen_random_uuid(), 'COMMISSION_SETTLEMENT', 500, FALSE, 'p45:part_pay:1')
        RETURNING id INTO v_batch_id;
        INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id,
            amount_tzs, direction, account_type, idempotency_key
        ) VALUES
            (v_batch_id, 'COMMISSION_SETTLEMENT', 'COMMISSION_SETTLEMENT', 'cs_p45_1', v_rest_a, 500, 'DEBIT',  'PROVIDER_RECEIVABLE',   'p45:part_pay:1:dr'),
            (v_batch_id, 'COMMISSION_SETTLEMENT', 'COMMISSION_SETTLEMENT', 'cs_p45_1', v_rest_a, 500, 'CREDIT', 'RESTAURANT_RECEIVABLE', 'p45:part_pay:1:cr');
        PERFORM public.close_and_verify_posting_batch(v_batch_id);

        SELECT * INTO v_inv_a FROM public.restaurant_commission_invoices WHERE id = v_inv_a.id;
        IF v_inv_a.status <> 'PARTIALLY_PAID' OR v_inv_a.amount_paid_tzs <> 500 OR v_inv_a.balance_due_tzs <> 800 THEN
            RAISE EXCEPTION 'partial payment allocation wrong: status=%, paid=%, due=%', v_inv_a.status, v_inv_a.amount_paid_tzs, v_inv_a.balance_due_tzs;
        END IF;

        INSERT INTO _p45_results VALUES (1, 'Monthly invoices, netting, idempotency & partial allocation', TRUE, '0% promo SETTLED, online 1500 netted, cash 1300 DUE -> 500 paid -> PARTIALLY_PAID (800 due)');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p45_results VALUES (1, 'Monthly invoices, netting, idempotency & partial allocation', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 2: _compute_vat_tzs rounding + two-admin VAT switch + start date + VAT ONCE per fee
    -- ========================================================================
    BEGIN
        -- 2a. Odd-amount round-half-up verification (inclusive vs exclusive at 18%)
        -- 1001 inclusive: 1001 * 1800 / 11800 = 152.6949 -> 153; exclusive: 1001 * 1800 / 10000 = 180.18 -> 180
        -- 5555 inclusive: 5555 * 1800 / 11800 = 847.3728 -> 847; exclusive: 5555 * 1800 / 10000 = 999.9 -> 1000
        IF public._compute_vat_tzs(1001, 1800, TRUE) <> 153
           OR public._compute_vat_tzs(1001, 1800, FALSE) <> 180
           OR public._compute_vat_tzs(5555, 1800, TRUE) <> 847
           OR public._compute_vat_tzs(5555, 1800, FALSE) <> 1000 THEN
            RAISE EXCEPTION '_compute_vat_tzs rounding mismatch';
        END IF;

        -- 2b. Two-admin VAT switch effective Nov 15, 2026 (inclusive = TRUE)
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.request_tax_settings_change_secure(
            p_vat_registered => TRUE,
            p_vat_number => 'VRN-40-123456-A',
            p_vat_rate_bps => 1800,
            p_vat_prices_inclusive => TRUE,
            p_vat_effective_from => v_nov_eff,
            p_fiscal_receipts_enabled => FALSE,
            p_fiscal_receipt_provider => 'NONE',
            p_reason => 'Registered for Tanzania VAT effective Nov 15'
        );
        v_req_id := (v_res->>'request_id')::UUID;

        -- Self-approve MUST be refused
        v_blocked := FALSE;
        BEGIN
            PERFORM public.approve_tax_settings_change_secure(p_request_id => v_req_id, p_approve => TRUE);
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%SAME_ADMIN_FORBIDDEN%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Admin 1 must not self-approve tax settings'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_2, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.approve_tax_settings_change_secure(p_request_id => v_req_id, p_approve => TRUE);
        RESET ROLE;

        -- 2c. Two November cash orders for Rest A: one BEFORE vat_effective_from (Nov 5), one AFTER (Nov 20)
        INSERT INTO public.orders (
            id, order_number, user_id, restaurant_id, branch_id, dining_option, status, payment_status,
            payment_method, cash_confirmed_at, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs,
            completed_at, created_at, updated_at
        ) VALUES
            (v_ord_vat_pre,  'MLO-P45-VP1', v_cust, v_rest_a, v_branch_a, 'Takeaway', 'COMPLETED', 'SUCCESS', 'CASH', v_nov_pre,  10000, 0, 500, 10500, v_nov_pre,  v_nov_pre,  v_nov_pre),
            (v_ord_vat_post, 'MLO-P45-VP2', v_cust, v_rest_a, v_branch_a, 'Takeaway', 'COMPLETED', 'SUCCESS', 'CASH', v_nov_post, 10000, 0, 500, 10500, v_nov_post, v_nov_post, v_nov_post);

        INSERT INTO public.order_financial_snapshots (
            order_id, restaurant_id, gross_food_sales_tzs, customer_service_fee_tzs,
            restaurant_delivery_fee_tzs, discount_tzs, platform_commission_tzs,
            restaurant_net_payable_tzs, commission_basis_points_snapshot, created_at
        ) VALUES
            (v_ord_vat_pre,  v_rest_a, 10000, 500, 0, 0, 1000, 9000, 1000, v_nov_pre),
            (v_ord_vat_post, v_rest_a, 10000, 500, 0, 0, 1000, 9000, 1000, v_nov_post);

        -- Issue customer receipts for both orders & generate November invoice
        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        v_rcpt_pre  := public._issue_payment_receipt_internal(p_payment_id => NULL, p_order_id => v_ord_vat_pre);
        v_rcpt_post := public._issue_payment_receipt_internal(p_payment_id => NULL, p_order_id => v_ord_vat_post);
        PERFORM public.generate_monthly_commission_invoices_job(p_month_start => DATE '2026-11-01');
        RESET ROLE;

        -- Pre-start receipt: vat_registered = FALSE, service_fee_vat_tzs = 0
        IF NOT EXISTS (SELECT 1 FROM public.payment_receipts WHERE receipt_number = v_rcpt_pre AND vat_registered = FALSE AND service_fee_vat_tzs = 0) THEN
            RAISE EXCEPTION 'pre-VAT receipt % must have 0 VAT', v_rcpt_pre;
        END IF;
        -- Post-start receipt: service_fee 500 -> inclusive 18% VAT = 76
        IF NOT EXISTS (SELECT 1 FROM public.payment_receipts WHERE receipt_number = v_rcpt_post AND vat_registered = TRUE AND service_fee_vat_tzs = public._compute_vat_tzs(500, 1800, TRUE)) THEN
            RAISE EXCEPTION 'post-VAT receipt % must tax service_fee 500 -> 76 VAT', v_rcpt_post;
        END IF;

        -- November invoice: ONLY post-start commission (1,000) is taxed -> 153 VAT (NOT 1,500! service fee NOT double-taxed!)
        SELECT * INTO v_inv_a FROM public.restaurant_commission_invoices
        WHERE restaurant_id = v_rest_a AND document_type = 'INVOICE' AND period_start = ('2026-11-01 00:00:00+03'::timestamptz);
        IF v_inv_a.commission_vat_tzs <> public._compute_vat_tzs(1000, 1800, TRUE) THEN
            RAISE EXCEPTION 'Nov invoice commission_vat_tzs expected % (1000 comm only, no service fee VAT), got %',
                public._compute_vat_tzs(1000, 1800, TRUE), v_inv_a.commission_vat_tzs;
        END IF;

        INSERT INTO _p45_results VALUES (2, 'VAT rounding, two-admin switch, start date & VAT once per fee', TRUE, 'pre=0, post receipt service_fee VAT=76, invoice comm VAT=153 (zero double-tax)');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p45_results VALUES (2, 'VAT rounding, two-admin switch, start date & VAT once per fee', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 3: Credit notes (CN-YYYY-NNNNNN) & invoice immutability
    -- ========================================================================
    BEGIN
        SELECT * INTO v_inv_a FROM public.restaurant_commission_invoices
        WHERE restaurant_id = v_rest_a AND document_type = 'INVOICE' AND period_start = ('2026-10-01 00:00:00+03'::timestamptz);

        -- Direct UPDATE of billing amount MUST be refused
        v_blocked := FALSE;
        BEGIN
            UPDATE public.restaurant_commission_invoices SET cash_commission_tzs = 0 WHERE id = v_inv_a.id;
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM ILIKE '%CREDIT_NOTE%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'direct UPDATE of issued invoice billing fields must be refused'; END IF;

        -- Direct DELETE MUST be refused
        v_blocked := FALSE;
        BEGIN
            DELETE FROM public.restaurant_commission_invoices WHERE id = v_inv_a.id;
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE; END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'DELETE on restaurant_commission_invoices must be refused'; END IF;

        -- Issue credit note for remaining 800 on Oct invoice -> CN-YYYY-NNNNNN + auto-allocates Oct invoice to SETTLED!
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.issue_commission_credit_note_secure(
            p_original_invoice_id => v_inv_a.id,
            p_credit_amount_tzs => 800,
            p_reason => 'Post-issue cash dispute adjustment for Oct order'
        );
        RESET ROLE;

        IF COALESCE(v_res->>'credit_note_number', '') NOT LIKE 'CN-%' THEN
            RAISE EXCEPTION 'credit note number missing CN- prefix: %', v_res;
        END IF;

        SELECT * INTO v_inv_a FROM public.restaurant_commission_invoices WHERE id = v_inv_a.id;
        IF v_inv_a.status <> 'SETTLED' OR v_inv_a.balance_due_tzs <> 0 THEN
            RAISE EXCEPTION 'credit note did not settle Oct invoice: status=%, due=%', v_inv_a.status, v_inv_a.balance_due_tzs;
        END IF;

        INSERT INTO _p45_results VALUES (3, 'Credit notes (CN-YYYY-NNNNNN) & invoice immutability', TRUE, 'edit/delete blocked, CN issued, Oct invoice auto-settled to 0');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p45_results VALUES (3, 'Credit notes (CN-YYYY-NNNNNN) & invoice immutability', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 4: Fiscal receipt queue (OFF=0, VFD_STUB blocked on production, ON queues & no-delete)
    -- ========================================================================
    BEGIN
        -- 4a. Currently fiscal_receipts_enabled = FALSE -> 0 rows queued so far
        SELECT COUNT(*) INTO v_cnt FROM public.fiscal_receipts;
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'expected 0 fiscal_receipts while switch OFF, got %', v_cnt; END IF;

        -- 4b. Selecting VFD_STUB while environment_name = 'production' MUST be refused (403)
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.request_tax_settings_change_secure(
                p_vat_registered => TRUE,
                p_vat_number => 'VRN-40-123456-A',
                p_vat_rate_bps => 1800,
                p_vat_prices_inclusive => TRUE,
                p_vat_effective_from => v_nov_eff,
                p_fiscal_receipts_enabled => TRUE,
                p_fiscal_receipt_provider => 'VFD_STUB',
                p_reason => 'Testing VFD stub guard in production'
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%VFD_STUB_FORBIDDEN_IN_PROD%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'VFD_STUB must be refused when environment_name=production'; END IF;

        -- 4c. On staging, VFD_STUB is allowed and enqueues fiscal receipt (immutable no-delete)
        UPDATE public.platform_financial_settings SET environment_name = 'staging', fiscal_receipts_enabled = TRUE, fiscal_receipt_provider = 'VFD_STUB';
        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        PERFORM public._enqueue_fiscal_receipt_internal('PAYMENT_RECEIPT', 'MLO-P45-FISC1', v_rest_a, 500, 76);
        RESET ROLE;

        SELECT COUNT(*) INTO v_cnt FROM public.fiscal_receipts WHERE source_id = 'MLO-P45-FISC1' AND status = 'QUEUED';
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'expected 1 QUEUED fiscal_receipts row when enabled on staging'; END IF;

        v_blocked := FALSE;
        BEGIN
            DELETE FROM public.fiscal_receipts WHERE source_id = 'MLO-P45-FISC1';
        EXCEPTION WHEN OTHERS THEN v_blocked := TRUE; END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'DELETE on fiscal_receipts must be refused'; END IF;

        INSERT INTO _p45_results VALUES (4, 'Fiscal receipt queue & production VFD_STUB guard', TRUE, 'OFF=0, VFD_STUB blocked on prod, staging queues & blocks DELETE');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p45_results VALUES (4, 'Fiscal receipt queue & production VFD_STUB guard', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 5: Accountant finance reports match ledger + DEBIT=CREDIT + retention cleanup safety
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.get_admin_finance_reports(p_from_date => DATE '2026-10-01', p_to_date => DATE '2026-12-31');
        RESET ROLE;

        IF COALESCE((v_res->'monthly_close_checklist'->>'ledger_balanced')::boolean, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'monthly_close_checklist reported unbalanced ledger: %', v_res->'monthly_close_checklist';
        END IF;

        -- Verify VAT_PAYABLE report total matches exact ledger SUM for VAT_PAYABLE
        DECLARE v_ledger_vat BIGINT;
        BEGIN
            SELECT COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount_tzs ELSE -amount_tzs END), 0)::BIGINT
            INTO v_ledger_vat
            FROM public.financial_ledger_entries
            WHERE account_type = 'VAT_PAYABLE'::public.financial_account_type_enum;

            IF COALESCE((v_res->'vat_summary'->>'vat_net_payable_tzs')::bigint, -1) <> v_ledger_vat THEN
                RAISE EXCEPTION 'report vat_net_payable_tzs (%) != ledger VAT_PAYABLE (%)', v_res->'vat_summary'->>'vat_net_payable_tzs', v_ledger_vat;
            END IF;
        END;

        -- Run nightly data retention cleanup -> must NOT delete any invoice, receipt, fiscal receipt, or ledger row
        DECLARE
            v_inv_before INT; v_inv_after INT;
            v_rcp_before INT; v_rcp_after INT;
            v_fis_before INT; v_fis_after INT;
            v_led_before INT; v_led_after INT;
        BEGIN
            SELECT COUNT(*) INTO v_inv_before FROM public.restaurant_commission_invoices;
            SELECT COUNT(*) INTO v_rcp_before FROM public.payment_receipts;
            SELECT COUNT(*) INTO v_fis_before FROM public.fiscal_receipts;
            SELECT COUNT(*) INTO v_led_before FROM public.financial_ledger_entries;

            SET LOCAL ROLE service_role;
            PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
            PERFORM public.run_data_retention_cleanup();
            RESET ROLE;

            SELECT COUNT(*) INTO v_inv_after FROM public.restaurant_commission_invoices;
            SELECT COUNT(*) INTO v_rcp_after FROM public.payment_receipts;
            SELECT COUNT(*) INTO v_fis_after FROM public.fiscal_receipts;
            SELECT COUNT(*) INTO v_led_after FROM public.financial_ledger_entries;

            IF v_inv_before <> v_inv_after OR v_rcp_before <> v_rcp_after OR v_fis_before <> v_fis_after OR v_led_before <> v_led_after THEN
                RAISE EXCEPTION 'run_data_retention_cleanup deleted protected accounting records!';
            END IF;
        END;

        SELECT COUNT(*) INTO v_unbal
        FROM (
            SELECT batch_id FROM public.financial_ledger_entries
            GROUP BY batch_id
            HAVING COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'DEBIT'), 0)
                <> COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'CREDIT'), 0)
        ) u;
        IF v_unbal > 0 THEN RAISE EXCEPTION '% unbalanced ledger batches', v_unbal; END IF;

        INSERT INTO _p45_results VALUES (5, 'Accountant reports ledger parity, DEBIT=CREDIT & retention safety', TRUE, 'reports match VAT_PAYABLE to the shilling, retention deleted 0 accounting rows');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p45_results VALUES (5, 'Accountant reports ledger parity, DEBIT=CREDIT & retention safety', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 6: RBAC matrix (anon, customer, other owner, chef, mgr-no-fin refused; mgr-fin, owner, admin ok)
    -- ========================================================================
    BEGIN
        -- Anon refused
        SET LOCAL ROLE anon;
        PERFORM set_config('request.jwt.claims', '{}', true);
        v_blocked := FALSE;
        BEGIN PERFORM public.get_restaurant_commission_invoices(p_restaurant_id => v_rest_a); EXCEPTION WHEN OTHERS THEN v_blocked := TRUE; END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'anon must be refused get_restaurant_commission_invoices'; END IF;

        -- Chef refused
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_chef_a, 'role', 'authenticated')::text, true);
        v_blocked := FALSE;
        BEGIN PERFORM public.get_restaurant_commission_invoices(p_restaurant_id => v_rest_a); EXCEPTION WHEN OTHERS THEN v_blocked := TRUE; END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'CHEF must be refused get_restaurant_commission_invoices'; END IF;

        -- Manager without finance refused
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr_nofin, 'role', 'authenticated')::text, true);
        v_blocked := FALSE;
        BEGIN PERFORM public.get_restaurant_commission_invoices(p_restaurant_id => v_rest_a); EXCEPTION WHEN OTHERS THEN v_blocked := TRUE; END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'MANAGER without VIEW_FINANCE must be refused'; END IF;

        -- Other restaurant owner refused
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_b, 'role', 'authenticated')::text, true);
        v_blocked := FALSE;
        BEGIN PERFORM public.get_restaurant_commission_invoices(p_restaurant_id => v_rest_a); EXCEPTION WHEN OTHERS THEN v_blocked := TRUE; END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Owner B must be refused Rest A invoices'; END IF;

        -- Owner A refused admin finance reports
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated')::text, true);
        v_blocked := FALSE;
        BEGIN PERFORM public.get_admin_finance_reports(); EXCEPTION WHEN OTHERS THEN v_blocked := TRUE; END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Owner A must be refused get_admin_finance_reports'; END IF;

        -- Manager WITH VIEW_FINANCE allowed on Rest A invoices
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr_fin, 'role', 'authenticated')::text, true);
        v_res := public.get_restaurant_commission_invoices(p_restaurant_id => v_rest_a);
        RESET ROLE;
        IF jsonb_array_length(v_res->'invoices') < 1 THEN
            RAISE EXCEPTION 'MANAGER with VIEW_FINANCE should read Rest A invoices: %', v_res;
        END IF;

        INSERT INTO _p45_results VALUES (6, 'RBAC matrix (invoices & admin finance reports)', TRUE, 'anon/chef/mgr-nofin/owner-b refused; mgr-fin/owner/admin allowed');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p45_results VALUES (6, 'RBAC matrix (invoices & admin finance reports)', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- SUMMARY
    -- ========================================================================
    RAISE NOTICE '================ P4-5 SQL TEST PACK SUMMARY ================';
    FOR v_rec IN SELECT * FROM _p45_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        ELSE
            v_failed := v_failed + 1;
            RAISE NOTICE 'FAIL [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        END IF;
    END LOOP;
    RAISE NOTICE '============================================================';

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'FAIL: P4-5 SQL test suite had % failing group(s). See PASS/FAIL list above.', v_failed;
    END IF;
END $$;

ROLLBACK;
