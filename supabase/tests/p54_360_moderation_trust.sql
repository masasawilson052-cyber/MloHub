\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P5-4 SQL Test Pack: Customer & Restaurant 360, Moderation & Trust Signals
--
-- Authoritative Enum & CHECK Constraint Reference (Rule I):
--   user_role_enum                 : CUSTOMER, RESTAURANT_OWNER, RESTAURANT_STAFF, ADMIN,
--                                    SUPER_ADMIN, FINANCE, OPERATIONS, SUPPORT, MODERATOR,
--                                    ONBOARDING, VIEWER
--   order_status_enum              : PENDING, ACCEPTED, PREPARING, READY, OUT_FOR_DELIVERY, COMPLETED, CANCELLED
--   payment_status_enum            : PENDING, SUCCESS, FAILED, CANCELLED, REFUNDED, EXPIRED, PENDING_CASH
--   review_moderation_outcome_enum : NO_VIOLATION, KEEP_PUBLISHED, HIDE_PENDING_REVIEW, REMOVE_POLICY,
--                                    RESTORE, WARN_AUTHOR, RESTRICT_REVIEWING
--   review_responses.status        : CHECK (status IN ('PUBLISHED','HIDDEN','DELETED'))
--   admin_internal_notes.target_type: CHECK (target_type IN ('CUSTOMER','RESTAURANT'))
--   restaurant_verification_documents.document_type:
--     CHECK (document_type IN ('BUSINESS_LICENSE','TIN_DOCUMENT','OWNER_IDENTITY','FOOD_OPERATION_DOCUMENT','STOREFRONT_PROOF','OTHER'))
-- ============================================================================

CREATE TEMP TABLE _p54_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_super_1    UUID := '11111111-5400-5400-8500-000000000001';
    v_support    UUID := '11111111-5400-5400-8500-000000000002';
    v_mod        UUID := '11111111-5400-5400-8500-000000000003';
    v_viewer     UUID := '11111111-5400-5400-8500-000000000004';
    v_ops        UUID := '11111111-5400-5400-8500-000000000005';
    v_cust_1     UUID := '11111111-5400-5400-8500-000000000006';
    v_cust_2     UUID := '11111111-5400-5400-8500-000000000007';
    v_owner      UUID := '11111111-5400-5400-8500-000000000008';

    v_rest_a     VARCHAR(80) := 'rest_p54_a';
    v_branch_a   UUID := '22222222-5400-5400-8500-000000000001';
    v_item_a     VARCHAR(80) := 'item_p54_001';
    v_quote_ok   UUID := '44444444-5400-5400-8500-000000000001';
    v_ord_1      VARCHAR(80) := 'ord_p54_001';
    v_ord_2      VARCHAR(80) := 'ord_p54_002';
    v_rev_1      VARCHAR(80) := 'rev_p54_001';
    v_resp_1     VARCHAR(80) := 'resp_p54_001';
    v_doc_1      UUID := '33333333-5400-5400-8500-000000000001';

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
            (v_super_1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sa@p54.test',    'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P54 Super","phone":"+255712540001"}'::jsonb),
            (v_support, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sup@p54.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P54 Support","phone":"+255712540002"}'::jsonb),
            (v_mod,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mod@p54.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P54 Mod","phone":"+255712540003"}'::jsonb),
            (v_viewer,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'view@p54.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P54 Viewer","phone":"+255712540004"}'::jsonb),
            (v_ops,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ops@p54.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P54 Ops","phone":"+255712540005"}'::jsonb),
            (v_cust_1,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust1@p54.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P54 Cust1","phone":"+255712540006"}'::jsonb),
            (v_cust_2,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust2@p54.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P54 Cust2","phone":"+255712540007"}'::jsonb),
            (v_owner,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p54.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P54 Owner","phone":"+255712540008"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
        VALUES
            (v_super_1, 'sa@p54.test',    'P54 Super',   '+255712540001', TRUE, 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum],      'ACTIVE'),
            (v_support, 'sup@p54.test',   'P54 Support', '+255712540002', TRUE, 'SUPPORT',          ARRAY['SUPPORT'::public.user_role_enum],          'ACTIVE'),
            (v_mod,     'mod@p54.test',   'P54 Mod',     '+255712540003', TRUE, 'MODERATOR',        ARRAY['MODERATOR'::public.user_role_enum],        'ACTIVE'),
            (v_viewer,  'view@p54.test',  'P54 Viewer',  '+255712540004', TRUE, 'VIEWER',           ARRAY['VIEWER'::public.user_role_enum],           'ACTIVE'),
            (v_ops,     'ops@p54.test',   'P54 Ops',     '+255712540005', TRUE, 'OPERATIONS',       ARRAY['OPERATIONS'::public.user_role_enum],       'ACTIVE'),
            (v_cust_1,  'cust1@p54.test', 'P54 Cust1',   '+255712540006', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_cust_2,  'cust2@p54.test', 'P54 Cust2',   '+255712540007', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_owner,   'owner@p54.test', 'P54 Owner',   '+255712540008', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE')
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            email = EXCLUDED.email,
            phone = EXCLUDED.phone,
            is_phone_verified = EXCLUDED.is_phone_verified,
            role = EXCLUDED.role,
            roles = EXCLUDED.roles,
            status = 'ACTIVE';

        INSERT INTO public.platform_financial_settings (id, settlement_engine)
        VALUES (TRUE, 'V2')
        ON CONFLICT (id) DO UPDATE SET settlement_engine = 'V2';

        INSERT INTO public.platform_operational_settings (id, cash_enabled, cash_max_order_tzs, cash_max_owed_tzs)
        VALUES (TRUE, TRUE, 50000, 100000)
        ON CONFLICT (id) DO UPDATE SET cash_enabled = TRUE;

        INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status, cash_approved_by_admin)
        VALUES (v_rest_a, 'P54 Kitchen', 'p54-kitchen', 'Swahili', 'Sinza', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', TRUE)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_branches (
            id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
            is_active, cash_enabled, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled, opening_hours
        )
        VALUES (
            v_branch_a, v_rest_a, 'Main', 'Sinza', 'Sinza', 'Kinondoni', '+255712540020', -6.7790, 39.2250,
            TRUE, TRUE, 'OPEN', TRUE, TRUE, TRUE, '{"mon_fri":"00:00-23:59","sat_sun":"00:00-23:59"}'::jsonb
        )
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.branch_delivery_pricing (branch_id, pricing_mode, base_fee_tzs, minimum_fee_tzs, maximum_fee_tzs, max_delivery_distance_meters, configuration_confirmed)
        VALUES (v_branch_a, 'ROUTE_DISTANCE', 2000, 1500, 6000, 15000, TRUE)
        ON CONFLICT (branch_id) DO NOTHING;

        INSERT INTO public.menu_items (id, restaurant_id, name_en, name_sw, price_tzs, is_available, is_archived)
        VALUES (v_item_a, v_rest_a, 'P54 Pilau', 'Pilau P54', 8000, TRUE, FALSE)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.delivery_quotes (
            id, user_id, branch_id,
            pickup_latitude, pickup_longitude,
            destination_latitude, destination_longitude,
            distance_meters, duration_seconds, delivery_fee_tzs, expires_at
        ) VALUES (
            v_quote_ok, v_cust_2, v_branch_a,
            -6.7790, 39.2250,
            -6.7790, 39.2250, 1000, 600, 2000, now() + INTERVAL '15 minutes'
        )
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_members (restaurant_id, user_id, role, is_active, status, permissions)
        VALUES (v_rest_a, v_owner, 'OWNER', TRUE, 'ACTIVE', ARRAY['ALL'])
        ON CONFLICT DO NOTHING;

        INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, status, payment_method, payment_status, subtotal_tzs, total_tzs, delivery_fee_tzs, service_fee_tzs, dining_option)
        VALUES
            (v_ord_1, 'MLO-P54-001', v_cust_1, v_rest_a, v_branch_a, 'COMPLETED', 'M_PESA', 'SUCCESS', 10000, 12000, 1500, 500, 'DELIVERY'),
            (v_ord_2, 'MLO-P54-002', v_cust_1, v_rest_a, v_branch_a, 'CANCELLED', 'CASH', 'PENDING_CASH', 8000, 9500, 1000, 500, 'DELIVERY')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.reviews (id, order_id, user_id, restaurant_id, rating, comment, visibility_status, moderation_status)
        VALUES (v_rev_1, v_ord_1, v_cust_1, v_rest_a, 2, 'Cold food test', 'PUBLISHED', 'APPROVED')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.review_reports (review_id, reporter_user_id, reason_code, status)
        VALUES (v_rev_1, v_cust_2, 'SPAM', 'OPEN')
        ON CONFLICT DO NOTHING;

        INSERT INTO public.review_moderation_cases (review_id, status, priority, opened_reason)
        VALUES (v_rev_1, 'OPEN', 'NORMAL', 'Reported by user')
        ON CONFLICT (review_id) DO NOTHING;

        INSERT INTO public.review_integrity_flags (review_id, signal_type, severity)
        VALUES (v_rev_1, 'VELOCITY_SPIKE', 'MEDIUM')
        ON CONFLICT DO NOTHING;

        INSERT INTO public.review_responses (id, review_id, restaurant_id, responder_user_id, body, status)
        VALUES (v_resp_1, v_rev_1, v_rest_a, v_owner, 'Original merchant reply text', 'PUBLISHED')
        ON CONFLICT (review_id) DO NOTHING;

        INSERT INTO public.restaurant_verification_documents (id, restaurant_id, owner_user_id, document_type, storage_path, verification_status)
        VALUES (v_doc_1, v_rest_a, v_owner, 'TIN_DOCUMENT', 'p54/tin_secret.pdf', 'VERIFIED')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.customer_cash_incidents (customer_user_id, order_id, restaurant_id, reported_by, reason_code, note, admin_waived)
        VALUES
            (v_cust_1, v_ord_1, v_rest_a, v_owner, 'CUSTOMER_REFUSED', 'Customer refused cash delivery at gate', FALSE),
            (v_cust_1, v_ord_2, v_rest_a, v_owner, 'CUSTOMER_NOT_REACHABLE', 'Phone unreachable on delivery arrival', FALSE)
        ON CONFLICT DO NOTHING;

        INSERT INTO public.push_devices (user_id, device_fingerprint, platform, device_model, is_active)
        VALUES
            (v_cust_1, 'fp_shared_p54_device_1', 'android', 'Tecno', TRUE),
            (v_cust_2, 'fp_shared_p54_device_1', 'android', 'Tecno', TRUE)
        ON CONFLICT DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- ========================================================================
    -- Group 1: Customer 360 masked PII + audited reveal_customer_360_pii_secure
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.get_admin_customer_360(p_user_id => v_cust_1);
        IF COALESCE(v_res->'profile'->>'masked_phone', '') NOT LIKE '%****%' THEN
            RAISE EXCEPTION 'Expected masked_phone in Customer 360, got %', v_res->'profile'->>'masked_phone';
        END IF;

        -- VIEWER without pii.reveal must be refused
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_viewer, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.reveal_customer_360_pii_secure(p_user_id => v_cust_1, p_reason => 'Testing permission');
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Expected ADMIN_PERMISSION_REQUIRED for VIEWER'; END IF;

        -- SUPPORT reveals full PII & writes audit log
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.reveal_customer_360_pii_secure(p_user_id => v_cust_1, p_reason => 'Verify delivery phone');
        IF v_res->>'phone' <> '+255712540006' THEN
            RAISE EXCEPTION 'Expected unmasked phone, got %', v_res->>'phone';
        END IF;

        RESET ROLE;
        SELECT COUNT(*) INTO v_cnt FROM public.audit_logs WHERE action = 'REVEAL_CUSTOMER_360_PII' AND target_id = v_cust_1::text;
        IF v_cnt < 1 THEN RAISE EXCEPTION 'Expected REVEAL_CUSTOMER_360_PII audit row'; END IF;

        INSERT INTO _p54_results VALUES (1, 'Customer 360 masked PII & audited reveal', TRUE, 'masked + audit verified');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p54_results VALUES (1, 'Customer 360 masked PII & audited reveal', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 2: Customer-only suspend guard + create_support_case_secure check
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);

        -- Refuses admin/staff
        v_blocked := FALSE;
        BEGIN
            PERFORM public.suspend_user_profile_secure(p_user_id => v_ops, p_should_suspend => TRUE, p_reason => 'Test');
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%USE_STAFF_OR_RESTAURANT_SUSPEND%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Expected USE_STAFF_OR_RESTAURANT_SUSPEND for staff'; END IF;

        -- Refuses active restaurant member
        v_blocked := FALSE;
        BEGIN
            PERFORM public.suspend_user_profile_secure(p_user_id => v_owner, p_should_suspend => TRUE, p_reason => 'Test');
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%USE_STAFF_OR_RESTAURANT_SUSPEND%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Expected USE_STAFF_OR_RESTAURANT_SUSPEND for restaurant member'; END IF;

        -- Suspends customer
        PERFORM public.suspend_user_profile_secure(p_user_id => v_cust_2, p_should_suspend => TRUE, p_reason => 'Abuse');

        -- Suspended customer refused create_support_case_secure
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_2, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.create_support_case_secure(
                p_source => 'SUPPORT_REQUEST',
                p_category => 'OTHER',
                p_subject => 'Need help',
                p_body => 'Suspended test body'
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%ACCOUNT_SUSPENDED%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Expected ACCOUNT_SUSPENDED for suspended customer'; END IF;

        -- Suspended customer refused create_order_secure
        v_blocked := FALSE;
        BEGIN
            PERFORM public.create_order_secure(
                p_branch_id => v_branch_a,
                p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a, 'quantity', 1)),
                p_fulfillment_type => 'Delivery',
                p_delivery_address => 'Sinza Kwaremy',
                p_delivery_quote_id => v_quote_ok,
                p_idempotency_key => 'p54_susp_order_1',
                p_payment_method => 'M_PESA'::public.payment_method_enum
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%suspended or inactive%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Expected suspended or inactive error on create_order_secure'; END IF;

        -- Positive control: reactivate customer -> create_support_case_secure & create_order_secure succeed
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.suspend_user_profile_secure(p_user_id => v_cust_2, p_should_suspend => FALSE, p_reason => 'Restored');
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_2, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_res := public.create_support_case_secure(
            p_source => 'SUPPORT_REQUEST',
            p_category => 'OTHER',
            p_subject => 'Need help',
            p_body => 'Active customer positive control'
        );
        IF NOT COALESCE((v_res->>'success')::boolean, FALSE) THEN
            RAISE EXCEPTION 'Expected active customer create_support_case_secure to succeed';
        END IF;

        v_res := public.create_order_secure(
            p_branch_id => v_branch_a,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a, 'quantity', 1)),
            p_fulfillment_type => 'Delivery',
            p_delivery_address => 'Sinza Kwaremy',
            p_delivery_quote_id => v_quote_ok,
            p_idempotency_key => 'p54_active_order_1',
            p_payment_method => 'M_PESA'::public.payment_method_enum
        );
        IF NULLIF(COALESCE(v_res->>'order_id', ''), '') IS NULL THEN
            RAISE EXCEPTION 'Expected active customer create_order_secure to succeed: %', v_res;
        END IF;

        RESET ROLE;
        INSERT INTO _p54_results VALUES (2, 'Customer-only suspend & support case guard', TRUE, 'refusals + positive control passed');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p54_results VALUES (2, 'Customer-only suspend & support case guard', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 3: Manual customer cash block -> CUSTOMER_CASH_BLOCKED -> unblock
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.block_customer_cash_secure(p_user_id => v_cust_2, p_block_days => 30, p_reason => 'Manual review');

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_2, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_res := public.check_cash_eligibility(p_branch_id => v_branch_a, p_total_tzs => 10000);
        IF v_res->>'reason_code' <> 'CUSTOMER_CASH_BLOCKED' THEN
            RAISE EXCEPTION 'Expected CUSTOMER_CASH_BLOCKED, got %', v_res->>'reason_code';
        END IF;

        -- Positive control: unblock -> ELIGIBLE
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.block_customer_cash_secure(p_user_id => v_cust_2, p_block_days => 0, p_reason => 'Cleared');

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_2, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_res := public.check_cash_eligibility(p_branch_id => v_branch_a, p_total_tzs => 10000);
        IF v_res->>'reason_code' <> 'ELIGIBLE' THEN
            RAISE EXCEPTION 'Expected ELIGIBLE after unblock, got %', v_res->>'reason_code';
        END IF;

        RESET ROLE;
        INSERT INTO _p54_results VALUES (3, 'Manual customer cash block & unblock', TRUE, 'CUSTOMER_CASH_BLOCKED -> ELIGIBLE');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p54_results VALUES (3, 'Manual customer cash block & unblock', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 4: Moderation queue, reply hide/restore & REPLY_MODERATED_HIDDEN
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        -- SUPPORT without moderation.act must be refused
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.moderate_review_reply_secure(p_response_id => v_resp_1, p_action => 'HIDE', p_notes => 'Test');
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Expected ADMIN_PERMISSION_REQUIRED for SUPPORT'; END IF;

        -- MODERATOR hides reply
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mod, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.moderate_review_reply_secure(p_response_id => v_resp_1, p_action => 'HIDE', p_notes => 'Inappropriate');

        -- Owner cannot republish/edit HIDDEN reply
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.respond_to_review_secure(p_review_id => v_rev_1, p_body => 'Trying to overwrite hidden reply');
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%REPLY_MODERATED_HIDDEN%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Expected REPLY_MODERATED_HIDDEN on respond_to_review_secure'; END IF;

        -- MODERATOR restores reply -> owner edit succeeds (positive control)
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mod, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.moderate_review_reply_secure(p_response_id => v_resp_1, p_action => 'RESTORE', p_notes => 'Approved');
        PERFORM public.moderate_review_secure(p_review_id => v_rev_1, p_outcome => 'REMOVE_POLICY', p_notes => 'Spam');

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_res := public.edit_review_response_secure(p_response_id => v_resp_1, p_body => 'Edited after moderator restore');
        IF NOT COALESCE((v_res->>'success')::boolean, FALSE) THEN
            RAISE EXCEPTION 'Expected edit_review_response_secure to succeed after RESTORE';
        END IF;

        RESET ROLE;
        SELECT COUNT(*) INTO v_cnt FROM public.review_reports WHERE review_id = v_rev_1 AND status = 'OPEN';
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'Expected open review_reports to be resolved'; END IF;

        INSERT INTO _p54_results VALUES (4, 'Moderation queue, reply hide/restore & guard', TRUE, 'REPLY_MODERATED_HIDDEN + restore verified');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p54_results VALUES (4, 'Moderation queue, reply hide/restore & guard', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 5: Restaurant 360 finance gating & audited document access
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.get_admin_restaurant_360(p_restaurant_id => v_rest_a);
        IF (v_res->>'can_view_finance')::boolean IS TRUE OR v_res->'finance' <> 'null'::jsonb THEN
            RAISE EXCEPTION 'Expected finance gated NULL for SUPPORT';
        END IF;

        -- VIEWER cannot open document file
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_viewer, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.log_restaurant_document_access_secure(p_doc_source => 'VERIFICATION', p_doc_id => v_doc_1::text, p_reason => 'Check');
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Expected ADMIN_PERMISSION_REQUIRED for VIEWER doc access'; END IF;

        -- OPERATIONS opens doc & SUPER_ADMIN sees finance
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.log_restaurant_document_access_secure(p_doc_source => 'VERIFICATION', p_doc_id => v_doc_1::text, p_reason => 'Onboarding check');
        IF v_res->>'storage_path' <> 'p54/tin_secret.pdf' THEN
            RAISE EXCEPTION 'Expected storage_path from log_restaurant_document_access_secure';
        END IF;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.get_admin_restaurant_360(p_restaurant_id => v_rest_a);
        IF NOT (v_res->>'can_view_finance')::boolean OR v_res->'finance' = 'null'::jsonb THEN
            RAISE EXCEPTION 'Expected finance visible for SUPER_ADMIN';
        END IF;

        RESET ROLE;
        INSERT INTO _p54_results VALUES (5, 'Restaurant 360 finance & document gating', TRUE, 'finance.view + doc audit verified');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p54_results VALUES (5, 'Restaurant 360 finance & document gating', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 6: Trust signals computed from fixtures
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.get_admin_trust_signals();
        IF jsonb_array_length(v_res->'customer_cash_incidents') < 1 THEN
            RAISE EXCEPTION 'Expected customer_cash_incidents trust signal';
        END IF;
        IF jsonb_array_length(v_res->'shared_devices') < 1 THEN
            RAISE EXCEPTION 'Expected shared_devices trust signal';
        END IF;

        RESET ROLE;
        INSERT INTO _p54_results VALUES (6, 'Trust signals computed from real data', TRUE, 'cash_incidents + shared_devices present');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p54_results VALUES (6, 'Trust signals computed from real data', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 7: Internal notes isolated from customers & restaurants
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.add_360_internal_note_secure(p_target_type => 'CUSTOMER', p_target_id => v_cust_1::text, p_note => 'Verified phone call');

        -- Customer sees 0 notes
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_1, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        SELECT COUNT(*) INTO v_cnt FROM public.admin_internal_notes;
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'Customer must not read admin_internal_notes'; END IF;

        -- Restaurant owner sees 0 notes
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        SELECT COUNT(*) INTO v_cnt FROM public.admin_internal_notes;
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'Restaurant owner must not read admin_internal_notes'; END IF;

        RESET ROLE;
        INSERT INTO _p54_results VALUES (7, 'Internal notes isolated from customers/restaurants', TRUE, 'RLS isolation verified');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p54_results VALUES (7, 'Internal notes isolated from customers/restaurants', FALSE, SQLERRM);
    END;

    -- Summary
    FOR v_rec IN SELECT * FROM _p54_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        ELSE
            v_failed := v_failed + 1;
            RAISE NOTICE 'FAIL [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P5-4 SQL test suite failed (% group(s) failed).', v_failed;
    END IF;
END $$;

ROLLBACK;
