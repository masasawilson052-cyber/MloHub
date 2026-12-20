-- ============================================================================
-- P10-2 SQL Test Pack: Live Money (Fiscal Fees, Reconciliation RLS, Payout Safety)
-- ============================================================================

BEGIN;

CREATE TEMP TABLE _p102_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_cust        UUID := '11111111-1020-1020-1020-000000000001';
    v_owner       UUID := '11111111-1020-1020-1020-000000000002';
    v_admin1      UUID := '11111111-1020-1020-1020-000000000003';
    v_admin2      UUID := '11111111-1020-1020-1020-000000000004';
    v_rest        VARCHAR(80) := 'rest_p102_main';
    v_branch      UUID := '22222222-1020-1020-1020-000000000001';
    v_ord         VARCHAR(80) := 'ord_p102_001';
    v_pay         VARCHAR(80) := 'pay_p102_001';
    v_dest_id     UUID := '33333333-1020-1020-1020-000000000001';
    v_settle_id   UUID := '44444444-1020-1020-1020-000000000001';
    v_run_id      UUID;
    v_fr_id       UUID;
    v_receipt_no  TEXT;
    v_cust_rec    JSONB;
    v_rest_recs   JSONB;
    v_cap         BIGINT;
    v_mode        TEXT;
    v_refused     BOOLEAN;
    v_err         TEXT;
    v_cnt         INTEGER;
    v_rec         RECORD;
    v_failed      INTEGER := 0;
BEGIN
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    VALUES
        (v_cust,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust@p102.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P102 Cust","phone":"+255712102001"}'::jsonb),
        (v_owner,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p102.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P102 Owner","phone":"+255712102002"}'::jsonb),
        (v_admin1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin1@p102.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P102 Admin1","phone":"+255712102003"}'::jsonb),
        (v_admin2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin2@p102.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P102 Admin2","phone":"+255712102004"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
    VALUES
        (v_cust,   'cust@p102.test',   'P102 Cust',   '+255712102001', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER']::public.user_role_enum[],         'ACTIVE'),
        (v_owner,  'owner@p102.test',  'P102 Owner',  '+255712102002', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER']::public.user_role_enum[], 'ACTIVE'),
        (v_admin1, 'admin1@p102.test', 'P102 Admin1', '+255712102003', TRUE, 'FINANCE',          ARRAY['FINANCE']::public.user_role_enum[],          'ACTIVE'),
        (v_admin2, 'admin2@p102.test', 'P102 Admin2', '+255712102004', TRUE, 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN']::public.user_role_enum[],      'ACTIVE')
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name, email = EXCLUDED.email, phone = EXCLUDED.phone,
        is_phone_verified = TRUE, role = EXCLUDED.role, roles = EXCLUDED.roles, status = 'ACTIVE';

    INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status, launched_at, cash_approved_by_admin)
    VALUES (v_rest, 'P102 Live Money Kitchen', 'p102-live-money', 'Swahili', 'Masaki', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '30 days', TRUE)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.restaurant_branches (
        id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
        is_active, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled,
        cash_enabled, opening_hours, portal_heartbeat_at
    ) VALUES (
        v_branch, v_rest, 'Main Branch', 'Masaki', 'Msasani', 'Kinondoni', '+255712102020', -6.7540, 39.2830,
        TRUE, 'OPEN', TRUE, TRUE, TRUE, TRUE, '{"mon_fri":"00:00-24:00","sat_sun":"00:00-24:00"}'::jsonb, now()
    ) ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.restaurant_members (id, restaurant_id, user_id, role, status, is_active, permissions)
    VALUES ('mem_p102_owner', v_rest, v_owner, 'OWNER'::public.restaurant_member_role_enum, 'ACTIVE', TRUE, ARRAY['ALL'])
    ON CONFLICT (user_id, restaurant_id) DO NOTHING;

    -- Group 1: Platform settings defaults (payout_auto_daily_cap_tzs = 2,000,000, payout_mode = MANUAL)
    SELECT payout_auto_daily_cap_tzs, COALESCE(payout_mode, 'MANUAL')
    INTO v_cap, v_mode
    FROM public.platform_financial_settings
    WHERE id = TRUE;

    INSERT INTO _p102_results VALUES (
        1, 'Platform settings default payout_auto_daily_cap_tzs = 2000000 and payout_mode = MANUAL',
        v_cap = 2000000 AND v_mode = 'MANUAL',
        format('cap=%s, mode=%s', v_cap, v_mode)
    );

    -- Group 2: Fiscal receipt for MloHub fees + customer & restaurant statement visibility
    INSERT INTO public.orders (
        id, order_number, user_id, restaurant_id, branch_id,
        status, payment_method, payment_status,
        subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs
    ) VALUES (
        v_ord, 'MLO-P102-001', v_cust, v_rest, v_branch,
        'COMPLETED', 'M_PESA', 'SUCCESS',
        10000, 2000, 500, 12500
    ) ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.payments (
        id, order_id, user_id, restaurant_id, amount_tzs,
        platform_commission_tzs, net_restaurant_payout_tzs,
        payment_method, provider, phone_number, merchant_reference, status, paid_at
    ) VALUES (
        v_pay, v_ord, v_cust, v_rest, 12500,
        1000, 11500,
        'M_PESA', 'SELCOM', '+255712102001', 'MR-P102-001', 'SUCCESS', clock_timestamp()
    ) ON CONFLICT (id) DO NOTHING;

    UPDATE public.platform_financial_settings
    SET fiscal_receipts_enabled = TRUE,
        fiscal_receipt_provider = 'VFD_API'
    WHERE id = TRUE;

    v_receipt_no := public._issue_payment_receipt_internal(v_pay, v_ord);

    SELECT id, taxable_amount_tzs INTO v_fr_id, v_cap
    FROM public.fiscal_receipts
    WHERE source_type = 'PAYMENT_RECEIPT' AND source_id = v_receipt_no;

    UPDATE public.fiscal_receipts
    SET status = 'CONFIRMED',
        provider = 'VFD_API',
        receipt_number = 'VFD-P102-001',
        verification_code = 'TRACODE102',
        qr_payload = 'https://verify.tra.go.tz/TRACODE102',
        confirmed_at = clock_timestamp()
    WHERE id = v_fr_id;

    PERFORM set_config('request.jwt.claim.sub', v_cust::TEXT, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    v_cust_rec := public.get_customer_receipt(v_ord, NULL);

    PERFORM set_config('request.jwt.claim.sub', v_owner::TEXT, TRUE);
    v_rest_recs := public.get_restaurant_fiscal_receipts(v_rest, NULL, NULL, 10);

    PERFORM set_config('request.jwt.claim.role', 'service_role', TRUE);

    INSERT INTO _p102_results VALUES (
        2, 'Fiscal receipt enqueued for MloHub fees (500 + 1000 = 1500) and returned to customer & restaurant',
        v_cap = 1500
        AND v_cust_rec->'receipt'->'fiscal_receipt'->>'verification_code' = 'TRACODE102'
        AND v_cust_rec->'receipt'->'fiscal_receipt'->>'qr_payload' = 'https://verify.tra.go.tz/TRACODE102'
        AND jsonb_array_length(v_rest_recs->'receipts') >= 1
        AND v_rest_recs->'receipts'->0->>'verification_code' = 'TRACODE102',
        format('taxable=%s, cust=%s, rest=%s', v_cap, v_cust_rec->'receipt'->'fiscal_receipt', v_rest_recs)
    );

    -- Group 3: Reconciliation run & admin read-only RLS
    INSERT INTO public.reconciliation_runs (
        provider, run_date, period_start, period_end, status,
        matched, missing_ours, missing_theirs, amount_diff_tzs, completed_at
    ) VALUES (
        'SELCOM', CURRENT_DATE, CURRENT_DATE::TIMESTAMPTZ, CURRENT_DATE::TIMESTAMPTZ + INTERVAL '1 day',
        'MISMATCH', 5, 1, 0, 500, clock_timestamp()
    ) RETURNING id INTO v_run_id;

    PERFORM public.emit_reconciliation_mismatch_alert_secure(v_run_id, 'SELCOM', CURRENT_DATE, 1, 0, 500);

    SELECT COUNT(*) INTO v_cnt
    FROM public.notification_event_outbox
    WHERE event_type = 'ADMIN_RECONCILIATION_MISMATCH';

    v_refused := FALSE;
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claim.sub', v_cust::TEXT, TRUE);
        PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
        INSERT INTO public.reconciliation_runs (provider, period_start, period_end)
        VALUES ('SELCOM', now(), now());
    EXCEPTION WHEN OTHERS THEN
        v_refused := TRUE;
    END;
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'service_role', TRUE);

    INSERT INTO _p102_results VALUES (
        3, 'Reconciliation run emits ADMIN_RECONCILIATION_MISMATCH and blocks non-service INSERT via RLS',
        v_cnt >= 1 AND v_refused,
        format('alerts=%s, refused=%s', v_cnt, v_refused)
    );

    -- Group 4: Payout blocked when destination name is unconfirmed + fiscal 6-failure escalation
    INSERT INTO public.merchant_payout_destinations (
        id, restaurant_id, destination_type, provider, masked_account_identifier,
        account_name, verification_status, payout_name_confirmed_by_owner,
        eligible_for_payout_at, created_by, verified_by
    ) VALUES (
        v_dest_id, v_rest, 'MOBILE_MONEY', 'MPESA', '***002',
        'P102 Owner', 'VERIFIED', FALSE,
        clock_timestamp() - INTERVAL '1 hour', v_owner, v_owner
    ) ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.merchant_settlements (
        id, restaurant_id, period_start, period_end,
        gross_sales_tzs, platform_fees_tzs, net_payable_tzs,
        status, reference, approved_by
    ) VALUES (
        v_settle_id, v_rest, clock_timestamp() - INTERVAL '2 days', clock_timestamp() - INTERVAL '1 day',
        20000, 2000, 18000,
        'APPROVED', 'STL-P102-001', v_admin1
    ) ON CONFLICT (id) DO NOTHING;

    v_refused := FALSE;
    v_err := '';
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claim.sub', v_admin2::TEXT, TRUE);
        PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
        PERFORM set_config('request.jwt.claim.aal', 'aal2', TRUE);
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin2::TEXT, 'role', 'authenticated', 'aal', 'aal2')::TEXT, TRUE);
        PERFORM public.execute_merchant_payout_rpc(v_settle_id, v_dest_id, 'idem_p102_001');
    EXCEPTION WHEN OTHERS THEN
        v_refused := TRUE;
        v_err := SQLERRM;
    END;
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'service_role', TRUE);

    PERFORM public.record_fiscal_failure_escalation_secure(v_fr_id, 'Simulated 6th failure');
    SELECT COUNT(*) INTO v_cnt
    FROM public.support_cases
    WHERE source_id = v_fr_id::TEXT AND category = 'FISCAL_RECEIPT';

    INSERT INTO _p102_results VALUES (
        4, 'Payout blocks unconfirmed destination name (PAYOUT_NAME_CONFIRMATION_REQUIRED) & 6-failure opens support case',
        v_refused AND v_err LIKE '%PAYOUT_NAME_CONFIRMATION_REQUIRED%' AND v_cnt = 1,
        format('refused=%s, err=%s, cases=%s', v_refused, v_err, v_cnt)
    );

    FOR v_rec IN SELECT * FROM _p102_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [Group %]: %', v_rec.grp, v_rec.name;
        ELSE
            v_failed := v_failed + 1;
            RAISE WARNING 'FAIL [Group %]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P10-2 SQL Test Pack FAILED (% failed)', v_failed;
    END IF;
END $$;

ROLLBACK;
