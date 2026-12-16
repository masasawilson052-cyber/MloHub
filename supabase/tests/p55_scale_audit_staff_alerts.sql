\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P5-5 SQL Test Pack: Pagination, Audit Viewer, Staff Alerts & 08:00 Digest
--
-- Authoritative Enum & CHECK Constraint Reference (Rule I):
--   user_role_enum                 : CUSTOMER, RESTAURANT_OWNER, RESTAURANT_STAFF, ADMIN,
--                                    SUPER_ADMIN, FINANCE, OPERATIONS, SUPPORT, MODERATOR,
--                                    ONBOARDING, VIEWER
--   restaurant_applications.status : DRAFT, PENDING, SUBMITTED, UNDER_REVIEW, CHANGES_REQUESTED, APPROVED, REJECTED
--   daily_money_reconciliations.status: OK, MISMATCH
-- ============================================================================

CREATE TEMP TABLE _p55_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_super      UUID := '11111111-5500-5500-8500-000000000001';
    v_finance    UUID := '11111111-5500-5500-8500-000000000002';
    v_support    UUID := '11111111-5500-5500-8500-000000000003';
    v_ops        UUID := '11111111-5500-5500-8500-000000000004';
    v_viewer     UUID := '11111111-5500-5500-8500-000000000005';
    v_cust       UUID := '11111111-5500-5500-8500-000000000006';
    v_owner      UUID := '11111111-5500-5500-8500-000000000007';

    v_rest_a     VARCHAR(80) := 'rest_p55_a';
    v_branch_a   UUID := '22222222-5500-5500-8500-000000000001';
    v_app_1      VARCHAR(80) := 'app_p55_001';
    v_app_2      VARCHAR(80) := 'app_p55_002';
    v_case_id    UUID;
    v_fixed_date DATE := DATE '2026-12-10';

    v_res        JSONB;
    v_cnt        INTEGER;
    v_blocked    BOOLEAN;
    v_rec        RECORD;
    v_failed     INTEGER := 0;
BEGIN
    -- ========================================================================
    -- 0. Deterministic Fixtures (Rule H, I & N)
    -- ========================================================================
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_super,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sa@p55.test',    'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P55 Super","phone":"+255712550001"}'::jsonb),
            (v_finance, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fin@p55.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P55 Fin","phone":"+255712550002"}'::jsonb),
            (v_support, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sup@p55.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P55 Sup","phone":"+255712550003"}'::jsonb),
            (v_ops,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ops@p55.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P55 Ops","phone":"+255712550004"}'::jsonb),
            (v_viewer,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'view@p55.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P55 View","phone":"+255712550005"}'::jsonb),
            (v_cust,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust@p55.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P55 Cust","phone":"+255712550006"}'::jsonb),
            (v_owner,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p55.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P55 Owner","phone":"+255712550007"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status, language)
        VALUES
            (v_super,   'sa@p55.test',    'P55 Super', '+255712550001', TRUE, 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum],      'ACTIVE', 'en'),
            (v_finance, 'fin@p55.test',   'P55 Fin',   '+255712550002', TRUE, 'FINANCE',          ARRAY['FINANCE'::public.user_role_enum],          'ACTIVE', 'en'),
            (v_support, 'sup@p55.test',   'P55 Sup',   '+255712550003', TRUE, 'SUPPORT',          ARRAY['SUPPORT'::public.user_role_enum],          'ACTIVE', 'sw'),
            (v_ops,     'ops@p55.test',   'P55 Ops',   '+255712550004', TRUE, 'OPERATIONS',       ARRAY['OPERATIONS'::public.user_role_enum],       'ACTIVE', 'en'),
            (v_viewer,  'view@p55.test',  'P55 View',  '+255712550005', TRUE, 'VIEWER',           ARRAY['VIEWER'::public.user_role_enum],           'ACTIVE', 'en'),
            (v_cust,    'cust@p55.test',  'P55 Cust',  '+255712550006', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE', 'en'),
            (v_owner,   'owner@p55.test', 'P55 Owner', '+255712550007', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE', 'en')
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            email = EXCLUDED.email,
            phone = EXCLUDED.phone,
            is_phone_verified = EXCLUDED.is_phone_verified,
            role = EXCLUDED.role,
            roles = EXCLUDED.roles,
            status = 'ACTIVE',
            language = EXCLUDED.language;

        INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status)
        VALUES (v_rest_a, 'P55 Bistro', 'p55-bistro', 'Swahili', 'Sinza', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_branches (id, restaurant_id, name, address, ward, district, phone, latitude, longitude, is_active, cash_enabled)
        VALUES (v_branch_a, v_rest_a, 'Main', 'Sinza', 'Sinza', 'Kinondoni', '+255712550020', -6.7790, 39.2250, TRUE, TRUE)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_applications (id, business_name, owner_name, owner_phone, cuisine_type, neighborhood, address, status)
        VALUES (v_app_1, 'P55_App_100%', 'Owner One', '+255712550030', 'Swahili', 'Sinza', 'Plot 1', 'DRAFT')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.audit_logs (id, admin_user_id, admin_name, action, target_type, target_id, details, created_at)
        VALUES (
            'audit_p55_001',
            v_support::text,
            'P55 Sup',
            'REVEAL_CUSTOMER_360_PII',
            'USER',
            v_cust::text,
            jsonb_build_object('reason', 'Customer called about order'),
            (v_fixed_date::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam') + INTERVAL '10 hours'
        )
        ON CONFLICT (id) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- ========================================================================
    -- Group 1: Server pagination, escaped ILIKE, masked phone & audit reason/CSV
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        -- FINANCE lacks support.view -> refused admin_list_profiles_page
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_finance, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.admin_list_profiles_page(p_page => 1, p_page_size => 10);
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Expected ADMIN_PERMISSION_REQUIRED for FINANCE on profiles page'; END IF;

        -- SUPPORT reads masked phone
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.admin_list_profiles_page(p_search => 'P55 Cust', p_page => 1, p_page_size => 10);
        IF COALESCE((v_res->'rows'->0->>'masked_phone'), '') NOT LIKE '%****%' THEN
            RAISE EXCEPTION 'Expected masked_phone in admin_list_profiles_page, got %', v_res;
        END IF;

        -- OPERATIONS escapes % and _ in search
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.admin_list_applications_page(p_search => '100%', p_page => 1, p_page_size => 10);
        IF jsonb_array_length(v_res->'rows') <> 1 THEN
            RAISE EXCEPTION 'Expected exact escaped match for 100%%, got %', v_res;
        END IF;

        -- VIEWER reads audit logs with reason & logs EXPORT_AUDIT_LOG
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_viewer, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.admin_list_audit_logs_page(
            p_admin_user_id => v_support::text,
            p_date_from => v_fixed_date,
            p_date_to => v_fixed_date,
            p_page => 1,
            p_page_size => 10
        );
        IF COALESCE(v_res->'rows'->0->>'reason', '') <> 'Customer called about order' THEN
            RAISE EXCEPTION 'Expected reason extracted from audit_logs, got %', v_res;
        END IF;

        PERFORM public.log_audit_csv_export_secure(p_filters => jsonb_build_object('action', 'REVEAL_CUSTOMER_360_PII'));
        RESET ROLE;
        SELECT COUNT(*) INTO v_cnt FROM public.audit_logs WHERE action = 'EXPORT_AUDIT_LOG';
        IF v_cnt < 1 THEN RAISE EXCEPTION 'Expected EXPORT_AUDIT_LOG row'; END IF;

        INSERT INTO _p55_results VALUES (1, 'Pagination, escaped search, masked phone & audit export', TRUE, 'all checks passed');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p55_results VALUES (1, 'Pagination, escaped search, masked phone & audit export', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 2: Staff alert triggers (SUBMITTED, payouts paused, cash limit, non-blocking)
    -- ========================================================================
    BEGIN
        -- DRAFT -> SUBMITTED fires ADMIN_NEW_APPLICATION for ops (restaurants.approve)
        UPDATE public.restaurant_applications SET status = 'SUBMITTED' WHERE id = v_app_1;
        SELECT COUNT(*) INTO v_cnt
        FROM public.notifications
        WHERE user_id = v_ops AND type = 'ADMIN_NEW_APPLICATION' AND dedupe_key = 'app_submitted_staff:' || v_app_1;
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected ADMIN_NEW_APPLICATION for v_ops on SUBMITTED'; END IF;

        -- Cash limit FALSE -> TRUE fires ADMIN_CASH_LIMIT_REACHED for finance & ops
        UPDATE public.restaurants SET cash_suspended_for_debt = TRUE WHERE id = v_rest_a;
        SELECT COUNT(*) INTO v_cnt
        FROM public.notifications
        WHERE user_id = v_finance AND type = 'ADMIN_CASH_LIMIT_REACHED';
        IF v_cnt < 1 THEN RAISE EXCEPTION 'Expected ADMIN_CASH_LIMIT_REACHED for v_finance'; END IF;

        -- Non-blocking positive control: forced _emit_staff_alert_internal failure does not abort application update
        -- Run inside inner subtransaction so RAISE 'P55_NONBLOCK_ROLLBACK' restores the real function
        BEGIN
            CREATE OR REPLACE FUNCTION public._emit_staff_alert_internal(
                p_event_type TEXT, p_dedupe_key TEXT, p_title_en TEXT, p_title_sw TEXT,
                p_body_en TEXT, p_body_sw TEXT, p_data JSONB DEFAULT '{}'::jsonb,
                p_target_user_id UUID DEFAULT NULL, p_restaurant_id VARCHAR(80) DEFAULT NULL
            ) RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER AS $f$
            BEGIN
                RAISE EXCEPTION 'FORCED_ALERT_FAILURE';
            END;
            $f$;

            INSERT INTO public.restaurant_applications (id, business_name, owner_name, owner_phone, cuisine_type, neighborhood, address, status)
            VALUES (v_app_2, 'P55 NonBlock', 'Owner Two', '+255712550031', 'Swahili', 'Sinza', 'Plot 2', 'SUBMITTED');
            RAISE EXCEPTION 'P55_NONBLOCK_ROLLBACK';
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM <> 'P55_NONBLOCK_ROLLBACK' THEN
                RAISE EXCEPTION 'Expected application insert to succeed despite forced alert error: %', SQLERRM;
            END IF;
        END;

        INSERT INTO _p55_results VALUES (2, 'Staff alert triggers & non-blocking guard', TRUE, 'SUBMITTED, cash limit & non-blocking verified');
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p55_results VALUES (2, 'Staff alert triggers & non-blocking guard', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 3: Reconciliation mismatch -> FINANCE-only user + resolve_event_recipients
    -- ========================================================================
    BEGIN
        -- Force a mismatch on a fixed date by inserting an unmatched SUCCESS payment
        INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, status, payment_method, payment_status, subtotal_tzs, total_tzs, delivery_fee_tzs, service_fee_tzs, dining_option, created_at)
        VALUES ('ord_p55_mis', 'MLO-P55-MIS', v_cust, v_rest_a, v_branch_a, 'COMPLETED', 'M_PESA', 'SUCCESS', 10000, 12000, 1500, 500, 'DELIVERY', (v_fixed_date::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam') + INTERVAL '12 hours');

        INSERT INTO public.payments (
            id, order_id, user_id, restaurant_id,
            amount_tzs, platform_commission_tzs, net_restaurant_payout_tzs, currency,
            payment_method, method_code, provider, payment_type, phone_number,
            provider_reference, provider_transaction_id, merchant_reference, idempotency_key,
            status, webhook_verified, paid_at, confirmed_at, metadata, created_at, updated_at
        )
        VALUES (
            'pay_p55_mis', 'ord_p55_mis', v_cust, v_rest_a,
            12000, 800, 11200, 'TZS',
            'M_PESA', 'MPESA', 'selcom', 'ORDER_FULL', '+255712550006',
            'GW-P55-MIS', 'TX-P55-MIS', 'REF-P55-MIS', 'idem-p55-mis',
            'SUCCESS', TRUE, (v_fixed_date::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam') + INTERVAL '12 hours',
            (v_fixed_date::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam') + INTERVAL '12 hours',
            '{}'::jsonb,
            (v_fixed_date::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam') + INTERVAL '12 hours',
            (v_fixed_date::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam') + INTERVAL '12 hours'
        );

        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}'::text, true);
        v_res := public.run_daily_money_reconciliation_job(p_date => v_fixed_date);
        RESET ROLE;

        IF COALESCE((v_res->>'all_balanced')::boolean, TRUE) IS TRUE THEN
            RAISE EXCEPTION 'Expected mismatch on fixed date, got %', v_res;
        END IF;

        SELECT COUNT(*) INTO v_cnt
        FROM public.notifications
        WHERE user_id = v_finance AND type = 'ADMIN_RECONCILIATION_MISMATCH' AND dedupe_key = 'daily_money_check:' || v_fixed_date::TEXT;
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected FINANCE-only user to receive ADMIN_RECONCILIATION_MISMATCH'; END IF;

        -- resolve_event_recipients for ADMIN_RECONCILIATION_MISMATCH includes v_finance
        SELECT COUNT(*) INTO v_cnt
        FROM public.resolve_event_recipients('ADMIN_RECONCILIATION_MISMATCH', 'ADMIN_ALERT', 'k', '{}'::jsonb)
        WHERE recipient_user_id = v_finance;
        IF v_cnt < 1 THEN RAISE EXCEPTION 'Expected resolve_event_recipients to include FINANCE'; END IF;

        RESET ROLE;
        INSERT INTO _p55_results VALUES (3, 'Reconciliation mismatch to FINANCE & outbox recipients', TRUE, 'FINANCE notified + resolved');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p55_results VALUES (3, 'Reconciliation mismatch to FINANCE & outbox recipients', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 4: SLA breach cron + preference permission guard
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_res := public.create_support_case_secure(
            p_source => 'SUPPORT_REQUEST',
            p_category => 'OTHER',
            p_subject => 'SLA breach test',
            p_body => 'Waiting too long for reply'
        );
        v_case_id := (v_res->>'case_id')::UUID;

        -- Support lacks finance.view -> refused ADMIN_PAYOUTS_PAUSED preference
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.update_my_staff_notification_preference_secure(
                p_event_type => 'ADMIN_PAYOUTS_PAUSED',
                p_in_app_enabled => FALSE,
                p_push_enabled => FALSE
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%EVENT_NOT_PERMITTED%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Expected EVENT_NOT_PERMITTED for SUPPORT on ADMIN_PAYOUTS_PAUSED'; END IF;

        RESET ROLE;
        UPDATE public.support_cases
        SET first_response_due_at = clock_timestamp() - INTERVAL '10 minutes'
        WHERE id = v_case_id;

        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}'::text, true);
        v_res := public.check_support_sla_breaches_job();
        IF COALESCE((v_res->>'alerted_cases')::integer, 0) < 1 THEN
            RAISE EXCEPTION 'Expected check_support_sla_breaches_job to alert case';
        END IF;

        -- Running a second time must not re-alert (sla_breach_alerted_at set)
        v_res := public.check_support_sla_breaches_job();
        RESET ROLE;
        IF COALESCE((v_res->>'alerted_cases')::integer, -1) <> 0 THEN
            RAISE EXCEPTION 'Expected 0 re-alerts on second SLA cron run, got %', v_res;
        END IF;

        INSERT INTO _p55_results VALUES (4, 'SLA breach cron & preference permission guard', TRUE, 'alerted once + 403 EVENT_NOT_PERMITTED');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p55_results VALUES (4, 'SLA breach cron & preference permission guard', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 5: 08:00 EAT Daily Digest (fixed date, money gated on finance.view)
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}'::text, true);
        v_res := public.generate_staff_daily_digest_job(p_date => v_fixed_date);
        RESET ROLE;

        IF COALESCE((v_res->>'notified')::integer, 0) < 1 THEN
            RAISE EXCEPTION 'Expected daily digest to notify staff';
        END IF;

        SELECT COUNT(*) INTO v_cnt
        FROM public.notifications
        WHERE user_id = v_ops AND type = 'ADMIN_DAILY_DIGEST' AND dedupe_key = 'DIGEST:' || v_fixed_date::TEXT
          AND (data ? 'payouts_total_tzs');
        IF v_cnt <> 0 THEN
            RAISE EXCEPTION 'OPERATIONS without finance.view must not receive payouts_total_tzs in digest';
        END IF;

        SELECT COUNT(*) INTO v_cnt
        FROM public.notifications
        WHERE user_id = v_super AND type = 'ADMIN_DAILY_DIGEST' AND dedupe_key = 'DIGEST:' || v_fixed_date::TEXT
          AND (data ? 'payouts_total_tzs');
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'SUPER_ADMIN with finance.view must receive payouts_total_tzs in digest';
        END IF;

        RESET ROLE;
        INSERT INTO _p55_results VALUES (5, '08:00 EAT Daily Digest & finance.view gating', TRUE, 'fixed date + role-gated totals verified');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p55_results VALUES (5, '08:00 EAT Daily Digest & finance.view gating', FALSE, SQLERRM);
    END;

    FOR v_rec IN SELECT * FROM _p55_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        ELSE
            v_failed := v_failed + 1;
            RAISE NOTICE 'FAIL [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P5-5 SQL test suite failed (% group(s) failed).', v_failed;
    END IF;
END $$;

ROLLBACK;
