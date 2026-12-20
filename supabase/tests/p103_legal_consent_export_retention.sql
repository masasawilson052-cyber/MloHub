-- ============================================================================
-- P10-3 SQL Test Pack: Legal Consent, Merchant Go-Live, Data Export & Retention
-- ============================================================================

BEGIN;

CREATE TEMP TABLE _p103_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_user_a      UUID := '11111111-1030-1030-1030-000000000001';
    v_user_b      UUID := '11111111-1030-1030-1030-000000000002';
    v_owner       UUID := '11111111-1030-1030-1030-000000000003';
    v_admin       UUID := '11111111-1030-1030-1030-000000000004';
    v_rest        VARCHAR(80) := 'rest_p103_main';
    v_branch      UUID := '22222222-1030-1030-1030-000000000001';
    v_ord_a       VARCHAR(80) := 'ord_p103_a';
    v_ord_b       VARCHAR(80) := 'ord_p103_b';
    v_ord_old     VARCHAR(80) := 'ord_p103_old';
    v_pay_a       VARCHAR(80) := 'pay_p103_a';
    v_pay_b       VARCHAR(80) := 'pay_p103_b';
    v_status      JSONB;
    v_export      JSONB;
    v_ret         JSONB;
    v_refused     BOOLEAN;
    v_err         TEXT;
    v_cnt         INTEGER;
    v_rec         RECORD;
    v_failed      INTEGER := 0;
BEGIN
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    VALUES
        (v_user_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@p103.test',     'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P103 User A","phone":"+255712103001"}'::jsonb),
        (v_user_b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@p103.test',     'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P103 User B","phone":"+255712103002"}'::jsonb),
        (v_owner,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p103.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P103 Owner","phone":"+255712103003"}'::jsonb),
        (v_admin,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@p103.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P103 Admin","phone":"+255712103004"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
    VALUES
        (v_user_a, 'a@p103.test',     'P103 User A', '+255712103001', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER']::public.user_role_enum[],         'ACTIVE'),
        (v_user_b, 'b@p103.test',     'P103 User B', '+255712103002', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER']::public.user_role_enum[],         'ACTIVE'),
        (v_owner,  'owner@p103.test', 'P103 Owner',  '+255712103003', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER']::public.user_role_enum[], 'ACTIVE'),
        (v_admin,  'admin@p103.test', 'P103 Admin',  '+255712103004', TRUE, 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN']::public.user_role_enum[],      'ACTIVE')
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name, email = EXCLUDED.email, phone = EXCLUDED.phone,
        is_phone_verified = TRUE, role = EXCLUDED.role, roles = EXCLUDED.roles, status = 'ACTIVE';

    INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status, cash_approved_by_admin)
    VALUES (v_rest, 'P103 Kitchen', 'p103-kitchen', 'Swahili', 'Masaki', v_owner, FALSE, FALSE, FALSE, TRUE, 'VERIFIED', 'GO_LIVE_REVIEW', TRUE)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.restaurant_branches (
        id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
        is_active, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled,
        cash_enabled, opening_hours, portal_heartbeat_at
    ) VALUES (
        v_branch, v_rest, 'P103 Branch', 'Masaki', 'Msasani', 'Kinondoni', '+255712103020', -6.7540, 39.2830,
        TRUE, 'OPEN', TRUE, TRUE, TRUE, TRUE, '{"mon_fri":"00:00-24:00","sat_sun":"00:00-24:00"}'::jsonb, now()
    ) ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.restaurant_members (id, restaurant_id, user_id, role, status, is_active, permissions)
    VALUES ('mem_p103_owner', v_rest, v_owner, 'OWNER'::public.restaurant_member_role_enum, 'ACTIVE', TRUE, ARRAY['ALL'])
    ON CONFLICT (user_id, restaurant_id) DO NOTHING;

    -- Group 1: Merchant Agreement acceptance enforced before going live
    v_refused := FALSE;
    v_err := '';
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claim.sub', v_admin::TEXT, TRUE);
        PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
        PERFORM set_config('request.jwt.claim.aal', 'aal2', TRUE);
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin::TEXT, 'role', 'authenticated', 'aal', 'aal2')::TEXT, TRUE);
        PERFORM public.approve_restaurant_launch(v_rest, 'Try without merchant agreement');
    EXCEPTION WHEN OTHERS THEN
        v_refused := TRUE;
        v_err := SQLERRM;
    END;
    RESET ROLE;

    INSERT INTO _p103_results VALUES (
        1, 'approve_restaurant_launch refuses when Merchant Agreement is not accepted',
        v_refused AND v_err LIKE '%MERCHANT_AGREEMENT_REQUIRED%',
        format('refused=%s, err=%s', v_refused, v_err)
    );

    -- Group 2: Accept v1, then bump to v2 -> requires re-accept with 14-day grace period
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_owner::TEXT, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::TEXT, 'role', 'authenticated')::TEXT, TRUE);
    PERFORM public.accept_legal_document_secure('MERCHANT_AGREEMENT', '2026-12-v1', 'en', v_rest, '1.0.0', NULL);
    RESET ROLE;

    INSERT INTO public.legal_documents (kind, version, language, body_hash, published_at)
    VALUES ('MERCHANT_AGREEMENT', '2027-01-v2', 'en', 'hash_v2', clock_timestamp())
    ON CONFLICT (kind, version, language) DO NOTHING;

    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_owner::TEXT, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::TEXT, 'role', 'authenticated')::TEXT, TRUE);
    v_status := public.get_legal_acceptance_status_secure(v_rest, 'en');
    RESET ROLE;

    INSERT INTO _p103_results VALUES (
        2, 'Version bump triggers merchant_needs_reaccept=true and 14-day grace period',
        (v_status->>'merchant_needs_reaccept')::BOOLEAN = TRUE
        AND (v_status->>'merchant_in_grace_period')::BOOLEAN = TRUE
        AND v_status->>'merchant_agreement_version' = '2027-01-v2',
        format('status=%s', v_status)
    );

    -- Group 3: export_my_data_secure returns only caller rows (two-user RLS/isolation + 1/day rate limit)
    INSERT INTO public.orders (
        id, order_number, user_id, restaurant_id, branch_id,
        status, payment_method, payment_status, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs, delivery_address
    ) VALUES
        (v_ord_a, 'MLO-P103-A', v_user_a, v_rest, v_branch, 'COMPLETED', 'M_PESA', 'SUCCESS', 5000, 1000, 500, 6500, 'User A Street'),
        (v_ord_b, 'MLO-P103-B', v_user_b, v_rest, v_branch, 'COMPLETED', 'M_PESA', 'SUCCESS', 7000, 1000, 500, 8500, 'User B Secret Street')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.payments (
        id, order_id, user_id, restaurant_id, amount_tzs, platform_commission_tzs, net_restaurant_payout_tzs,
        payment_method, provider, phone_number, merchant_reference, status, paid_at
    ) VALUES
        (v_pay_a, v_ord_a, v_user_a, v_rest, 6500, 500, 6000, 'M_PESA', 'SELCOM', '+255712103001', 'MR-P103-A', 'SUCCESS', clock_timestamp()),
        (v_pay_b, v_ord_b, v_user_b, v_rest, 8500, 700, 7800, 'M_PESA', 'SELCOM', '+255712103002', 'MR-P103-B', 'SUCCESS', clock_timestamp())
    ON CONFLICT (id) DO NOTHING;

    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_user_a::TEXT, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user_a::TEXT, 'role', 'authenticated')::TEXT, TRUE);
    PERFORM public.accept_legal_document_secure('CUSTOMER_TERMS', '2026-12-v1', 'en', NULL, '1.0.0', NULL);
    v_export := public.export_my_data_secure();

    v_refused := FALSE;
    v_err := '';
    BEGIN
        PERFORM public.export_my_data_secure();
    EXCEPTION WHEN OTHERS THEN
        v_refused := TRUE;
        v_err := SQLERRM;
    END;
    RESET ROLE;

    INSERT INTO _p103_results VALUES (
        3, 'export_my_data_secure returns only caller rows and enforces 24h rate limit',
        v_export->'profile'->>'id' = v_user_a::TEXT
        AND jsonb_array_length(v_export->'orders') = 1
        AND v_export->'orders'->0->>'id' = v_ord_a
        AND jsonb_array_length(v_export->'payments') = 1
        AND v_export->'payments'->0->>'id' = v_pay_a
        AND jsonb_array_length(v_export->'consents'->'legal_acceptances') >= 1
        AND v_refused AND v_err LIKE '%EXPORT_RATE_LIMITED%',
        format('orders=%s, refused=%s, err=%s', v_export->'orders', v_refused, v_err)
    );

    -- Group 4: legal_acceptances RLS + client_error_events retired + PDPC retention job
    v_refused := FALSE;
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claim.sub', v_user_a::TEXT, TRUE);
        PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
        INSERT INTO public.legal_acceptances (user_id, document_id)
        SELECT v_user_a, id FROM public.legal_documents LIMIT 1;
    EXCEPTION WHEN OTHERS THEN
        v_refused := TRUE;
    END;
    RESET ROLE;

    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_user_b::TEXT, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    SELECT COUNT(*) INTO v_cnt FROM public.legal_acceptances WHERE user_id = v_user_a;
    RESET ROLE;

    INSERT INTO public.orders (
        id, order_number, user_id, restaurant_id, branch_id,
        status, payment_method, payment_status, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs,
        delivery_address, special_instructions, created_at
    ) VALUES (
        v_ord_old, 'MLO-P103-OLD', v_user_b, v_rest, v_branch,
        'CANCELLED', 'CASH', 'PENDING', 3000, 0, 500, 3500,
        'Old Guest Address 123', 'Call at gate', clock_timestamp() - INTERVAL '3 years'
    ) ON CONFLICT (id) DO NOTHING;

    -- The retention job is service-only; clear the user claims left from the RLS checks above.
    PERFORM set_config('request.jwt.claim.sub', '', TRUE);
    PERFORM set_config('request.jwt.claim.role', 'service_role', TRUE);
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::TEXT, TRUE);
    v_ret := public.run_p10_3_pdpc_retention_job();

    INSERT INTO _p103_results VALUES (
        4, 'RLS blocks direct acceptances insert & cross-user read; client_error_events dropped; PDPC retention anonymises 2y+ cancelled order',
        v_refused AND v_cnt = 0
        AND to_regclass('public.client_error_events') IS NULL
        AND (v_ret->>'cancelled_orders_anonymised')::INTEGER >= 1
        AND EXISTS (
            SELECT 1 FROM public.orders
            WHERE id = v_ord_old AND delivery_address = '[ANONYMISED]' AND special_instructions IS NULL
        ),
        format('refused=%s, cross_cnt=%s, ret=%s', v_refused, v_cnt, v_ret)
    );

    FOR v_rec IN SELECT * FROM _p103_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [Group %]: %', v_rec.grp, v_rec.name;
        ELSE
            v_failed := v_failed + 1;
            RAISE WARNING 'FAIL [Group %]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P10-3 SQL Test Pack FAILED (% failed)', v_failed;
    END IF;
END $$;

ROLLBACK;
