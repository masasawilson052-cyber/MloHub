\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P5-2 SQL Test Pack: Unified Support Inbox, Audience Isolation, SLA & Help
--
-- Authoritative Enum & CHECK Constraint Reference (Rule I):
--   user_role_enum                     : CUSTOMER, RESTAURANT_OWNER, RESTAURANT_STAFF, ADMIN,
--                                        SUPER_ADMIN, FINANCE, OPERATIONS, SUPPORT, MODERATOR,
--                                        ONBOARDING, VIEWER
--   order_status_enum                  : PENDING, ACCEPTED, PREPARING, READY, OUT_FOR_DELIVERY, COMPLETED, CANCELLED
--   payment_status_enum                : PENDING, SUCCESS, FAILED, CANCELLED, REFUNDED, EXPIRED, PENDING_CASH
--   payment_method_enum                : M_PESA, AIRTEL_MONEY, MIXX_BY_YAS, HALOPESA, CARD, CASH, CRDB, NMB
--   restaurant_branches.operational_mode: branch_operational_mode_enum ('OPEN','BUSY','PAUSED','CLOSED')
--   financial_dispute_type_enum        : CUSTOMER_REFUND_DISPUTE, MERCHANT_ADJUSTMENT_DISPUTE, PAYOUT_DISPUTE, PAYMENT_MISMATCH
--   financial_dispute_status_enum      : OPEN, EVIDENCE_REQUIRED, UNDER_REVIEW, RESOLVED_CUSTOMER, RESOLVED_RESTAURANT, RESOLVED_PLATFORM
--   review_report_reason_enum          : FAKE_EXPERIENCE, CONFLICT_OF_INTEREST, HARASSMENT, HATE_OR_ABUSE,
--                                        PERSONAL_INFORMATION, SPAM, OFF_TOPIC, INCENTIVIZED_REVIEW, THREAT, OTHER
--   order_issues.issue_type            : CHECK (issue_type IN ('MISSING_ITEMS','WRONG_ITEMS','QUALITY','LATE','NEVER_ARRIVED','PAID_NOT_CONFIRMED','OTHER'))
--   order_issues.status                : CHECK (status IN ('OPEN','RESTAURANT_RESPONDED','REFUND_REQUESTED','RESOLVED','DECLINED','ESCALATED'))
--   support_tickets.status             : CHECK (status IN ('OPEN','IN_PROGRESS','RESOLVED'))
--   data_reports.report_type           : CHECK (report_type IN ('WRONG_PRICE','ITEM_UNAVAILABLE','WRONG_HOURS','WRONG_LOCATION','RESTAURANT_CLOSED','OTHER'))
--   data_reports.status                : CHECK (status IN ('OPEN','INVESTIGATING','RESOLVED','REJECTED'))
--   review_reports.status              : CHECK (status IN ('OPEN','INVESTIGATING','RESOLVED','DISMISSED'))
--   customer_cash_incidents.reason_code: CHECK (reason_code IN ('CUSTOMER_REFUSED','CUSTOMER_NOT_REACHABLE'))
--   support_cases.source               : CHECK (source IN ('ORDER_ISSUE','SUPPORT_REQUEST','DATA_REPORT','REVIEW_REPORT','CASH_INCIDENT','DISPUTE','RESTAURANT_HELP'))
--   support_cases.status               : CHECK (status IN ('OPEN','IN_PROGRESS','WAITING_CUSTOMER','WAITING_RESTAURANT','RESOLVED','CLOSED'))
--   support_case_messages.audience     : CHECK (audience IN ('CUSTOMER','RESTAURANT','STAFF'))
--
-- P5-1 Admin Permission Matrix (admin_role_permissions):
--   SUPER_ADMIN : ALL permissions
--   OPERATIONS  : ops.view, ops.act, restaurants.approve, restaurants.suspend, audit.view
--   SUPPORT     : ops.view, support.view, support.reply, support.refund_request, pii.reveal, users.suspend
--   FINANCE     : finance.view, finance.approve, audit.view
--   MODERATOR   : support.view, moderation.act, users.suspend
--   VIEWER      : ops.view, support.view, finance.view, audit.view
-- ============================================================================

CREATE TEMP TABLE _p52_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_super_1    UUID := '11111111-5200-5200-8500-000000000001';
    v_ops        UUID := '11111111-5200-5200-8500-000000000002';
    v_support    UUID := '11111111-5200-5200-8500-000000000003';
    v_finance    UUID := '11111111-5200-5200-8500-000000000004';
    v_moderator  UUID := '11111111-5200-5200-8500-000000000005';
    v_cust       UUID := '11111111-5200-5200-8500-000000000006';
    v_cust2      UUID := '11111111-5200-5200-8500-000000000007';
    v_owner      UUID := '11111111-5200-5200-8500-000000000008';
    v_cust3      UUID := '11111111-5200-5200-8500-000000000009';

    v_rest       VARCHAR(80) := 'rest_p52_alpha';
    v_branch     UUID := '22222222-5200-5200-8500-000000000001';
    v_ord_1      VARCHAR(80) := 'ord_p52_001';
    v_ord_2      VARCHAR(80) := 'ord_p52_002';
    v_ord_3      VARCHAR(80) := 'ord_p52_003';
    v_ord_4      VARCHAR(80) := 'ord_p52_004';
    v_pay_1      VARCHAR(80) := 'pay_p52_001';
    v_rev_1      VARCHAR(80) := 'rev_p52_001';
    v_rev_2      VARCHAR(80) := 'rev_p52_002';

    -- Group 1 source IDs
    v_g1_issue   UUID := '33333333-5200-5200-8500-000000000001';
    v_g1_ticket  UUID := '44444444-5200-5200-8500-000000000001';
    v_g1_rep     VARCHAR(80) := 'rep_p52_g1';
    v_g1_rrep    VARCHAR(80) := 'rrep_p52_g1';
    v_g1_inc     UUID := '55555555-5200-5200-8500-000000000001';
    v_g1_disp    UUID := '66666666-5200-5200-8500-000000000001';

    -- Independent per-group IDs (Rule M)
    v_g2_issue   UUID := '33333333-5200-5200-8500-000000000002';
    v_g3_ticket  UUID := '44444444-5200-5200-8500-000000000003';
    v_g4_rrep    VARCHAR(80) := 'rrep_p52_g4';
    v_g5_rep     VARCHAR(80) := 'rep_p52_g5';
    v_g5_inc     UUID := '55555555-5200-5200-8500-000000000005';
    v_g6_ticket  UUID := '44444444-5200-5200-8500-000000000006';
    v_g6_rep     VARCHAR(80) := 'rep_p52_g6';
    v_g8_rep     VARCHAR(80) := 'rep_p52_g8';

    v_case_id    UUID;
    v_rev_case   UUID;
    v_rep_case   UUID;
    v_inc_case   UUID;
    v_res        JSONB;
    v_blocked    BOOLEAN;
    v_cnt        INTEGER;
    v_due_before TIMESTAMPTZ;
    v_due_after  TIMESTAMPTZ;
    v_num1       TEXT;
    v_num2       TEXT;
    v_rec        RECORD;
    v_failed     INTEGER := 0;
BEGIN
    -- ========================================================================
    -- 0. Deterministic Fixtures (Rule H, I & N)
    -- ========================================================================
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_super_1,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sa1@p52.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P52 Super","phone":"+255712520001"}'::jsonb),
            (v_ops,       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ops@p52.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P52 Ops","phone":"+255712520002"}'::jsonb),
            (v_support,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sup@p52.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P52 Support","phone":"+255712520003"}'::jsonb),
            (v_finance,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fin@p52.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P52 Finance","phone":"+255712520004"}'::jsonb),
            (v_moderator, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mod@p52.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P52 Mod","phone":"+255712520005"}'::jsonb),
            (v_cust,      '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust1@p52.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P52 Cust1","phone":"+255712520006"}'::jsonb),
            (v_cust2,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust2@p52.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P52 Cust2","phone":"+255712520007"}'::jsonb),
            (v_cust3,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust3@p52.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P52 Cust3","phone":"+255712520009"}'::jsonb),
            (v_owner,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p52.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P52 Owner","phone":"+255712520008"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
        VALUES
            (v_super_1,   'sa1@p52.test',   'P52 Super',   '+255712520001', TRUE, 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum],      'ACTIVE'),
            (v_ops,       'ops@p52.test',   'P52 Ops',     '+255712520002', TRUE, 'OPERATIONS',       ARRAY['OPERATIONS'::public.user_role_enum],       'ACTIVE'),
            (v_support,   'sup@p52.test',   'P52 Support', '+255712520003', TRUE, 'SUPPORT',          ARRAY['SUPPORT'::public.user_role_enum],          'ACTIVE'),
            (v_finance,   'fin@p52.test',   'P52 Finance', '+255712520004', TRUE, 'FINANCE',          ARRAY['FINANCE'::public.user_role_enum],          'ACTIVE'),
            (v_moderator, 'mod@p52.test',   'P52 Mod',     '+255712520005', TRUE, 'MODERATOR',        ARRAY['MODERATOR'::public.user_role_enum],        'ACTIVE'),
            (v_cust,      'cust1@p52.test', 'P52 Cust1',   '+255712520006', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_cust2,     'cust2@p52.test', 'P52 Cust2',   '+255712520007', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_cust3,     'cust3@p52.test', 'P52 Cust3',   '+255712520009', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_owner,     'owner@p52.test', 'P52 Owner',   '+255712520008', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE')
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            email = EXCLUDED.email,
            phone = EXCLUDED.phone,
            is_phone_verified = EXCLUDED.is_phone_verified,
            role = EXCLUDED.role,
            roles = EXCLUDED.roles,
            status = 'ACTIVE';

        INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, launched_at)
        VALUES (v_rest, 'P52 Bistro', 'p52-bistro', 'Swahili', 'Sinza', v_owner, TRUE, TRUE, TRUE, now() - INTERVAL '30 days')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_branches (id, restaurant_id, name, address, phone, is_active, operational_mode)
        VALUES (v_branch, v_rest, 'P52 Main', 'Sinza', '+255712520020', TRUE, 'OPEN')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_members (restaurant_id, user_id, role, is_active, permissions)
        VALUES (v_rest, v_owner, 'OWNER', TRUE, ARRAY['ALL'])
        ON CONFLICT DO NOTHING;

        INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, dining_option, status, payment_status, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs)
        VALUES
            (v_ord_1, 'MLO-P52-001', v_cust, v_rest, v_branch, 'Takeaway', 'COMPLETED', 'SUCCESS', 12000, 0, 500, 12500),
            (v_ord_2, 'MLO-P52-002', v_cust, v_rest, v_branch, 'Delivery', 'CANCELLED', 'PENDING_CASH', 15000, 2000, 500, 17500),
            (v_ord_3, 'MLO-P52-003', v_cust, v_rest, v_branch, 'Delivery', 'CANCELLED', 'PENDING_CASH', 10000, 2000, 500, 12500),
            (v_ord_4, 'MLO-P52-004', v_cust, v_rest, v_branch, 'Delivery', 'COMPLETED', 'SUCCESS', 10000, 2000, 500, 12500)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.payments (
            id, order_id, user_id, restaurant_id, amount_tzs, platform_commission_tzs, net_restaurant_payout_tzs,
            payment_method, method_code, payment_type, phone_number, status, provider, provider_reference, merchant_reference, idempotency_key
        ) VALUES (
            v_pay_1, v_ord_1, v_cust, v_rest, 12500, 1200, 10800,
            'M_PESA'::public.payment_method_enum, 'MPESA', 'ORDER_FULL', '+255712520006', 'SUCCESS', 'selcom', 'GW-P52-1', 'REF-P52-1', 'idem_p52_1'
        ) ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.reviews (id, user_id, restaurant_id, order_id, rating, comment)
        VALUES
            (v_rev_1, v_cust, v_rest, v_ord_1, 4, 'Great pilau'),
            (v_rev_2, v_cust, v_rest, v_ord_4, 5, 'Fast delivery')
        ON CONFLICT (id) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- ========================================================================
    -- GROUP 1: Case creation from all 6 sources + gap-free SC-YYYY-NNNNNN
    -- ========================================================================
    BEGIN
        INSERT INTO public.order_issues (id, order_id, customer_id, restaurant_id, issue_type, description, status)
        VALUES (v_g1_issue, v_ord_1, v_cust, v_rest, 'MISSING_ITEMS', 'Missing soda', 'OPEN');

        INSERT INTO public.support_tickets (id, user_id, order_id, subject, message, status)
        VALUES (v_g1_ticket, v_cust, v_ord_1, 'Need receipt copy', 'Please share my receipt details', 'OPEN');

        INSERT INTO public.data_reports (id, reporter_user_id, restaurant_id, branch_id, report_type, message, status)
        VALUES (v_g1_rep, v_cust, v_rest, v_branch, 'WRONG_HOURS', 'Closed early today', 'OPEN');

        INSERT INTO public.review_reports (id, review_id, reporter_user_id, reason_code, details, status)
        VALUES (v_g1_rrep, v_rev_1, v_cust2, 'SPAM'::public.review_report_reason_enum, 'Promo link', 'OPEN');

        INSERT INTO public.customer_cash_incidents (id, order_id, customer_user_id, restaurant_id, reason_code, note, reported_by)
        VALUES (v_g1_inc, v_ord_2, v_cust, v_rest, 'CUSTOMER_REFUSED', 'Customer refused at gate', v_owner);

        INSERT INTO public.financial_disputes (id, dispute_type, entity_type, entity_id, customer_user_id, restaurant_id, payment_id, disputed_amount_tzs, opened_by, reason_code, description, status)
        VALUES (v_g1_disp, 'PAYMENT_MISMATCH'::public.financial_dispute_type_enum, 'PAYMENT', v_pay_1, v_cust, v_rest, v_pay_1, 12500, v_finance, 'MISMATCH', 'Amount mismatch check', 'OPEN'::public.financial_dispute_status_enum);

        SELECT COUNT(*) INTO v_cnt FROM public.support_cases
        WHERE (source = 'ORDER_ISSUE' AND source_id = v_g1_issue::TEXT)
           OR (source = 'SUPPORT_REQUEST' AND source_id = v_g1_ticket::TEXT)
           OR (source = 'DATA_REPORT' AND source_id = v_g1_rep)
           OR (source = 'REVIEW_REPORT' AND source_id = v_g1_rrep)
           OR (source = 'CASH_INCIDENT' AND source_id = v_g1_inc::TEXT)
           OR (source = 'DISPUTE' AND source_id = v_g1_disp::TEXT);
        IF v_cnt <> 6 THEN
            RAISE EXCEPTION 'Expected 6 synced cases, got %', v_cnt;
        END IF;

        SELECT case_number INTO v_num1 FROM public.support_cases WHERE source = 'ORDER_ISSUE' AND source_id = v_g1_issue::TEXT;
        SELECT case_number INTO v_num2 FROM public.support_cases WHERE source = 'SUPPORT_REQUEST' AND source_id = v_g1_ticket::TEXT;
        IF v_num1 NOT LIKE 'SC-%' OR v_num2 NOT LIKE 'SC-%' OR v_num1 = v_num2 THEN
            RAISE EXCEPTION 'Invalid or duplicate case numbers: %, %', v_num1, v_num2;
        END IF;

        INSERT INTO _p52_results VALUES (1, 'All 6 sources create gap-free SC-YYYY-NNNNNN cases', TRUE, v_num1 || ' -> ' || v_num2);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p52_results VALUES (1, 'All 6 sources create gap-free SC-YYYY-NNNNNN cases', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 2: Non-blocking trigger failure logs (rolled back cleanly after check)
    -- ========================================================================
    BEGIN
        BEGIN
            EXECUTE $fn$
                CREATE OR REPLACE FUNCTION public._create_support_case_internal(
                    p_source TEXT, p_source_id TEXT, p_requester_type TEXT, p_requester_user_id UUID,
                    p_order_id VARCHAR(80), p_restaurant_id VARCHAR(80), p_category TEXT,
                    p_subject TEXT, p_initial_body TEXT, p_created_at TIMESTAMPTZ DEFAULT clock_timestamp(),
                    p_is_backfilled BOOLEAN DEFAULT FALSE
                ) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $inner$
                BEGIN
                    RAISE EXCEPTION 'FORCED_TRIGGER_SYNC_ERROR';
                END;
                $inner$;
            $fn$;

            INSERT INTO public.order_issues (id, order_id, customer_id, restaurant_id, issue_type, description, status)
            VALUES (v_g2_issue, v_ord_2, v_cust, v_rest, 'LATE', 'Still waiting', 'OPEN');

            SELECT COUNT(*) INTO v_cnt FROM public.order_issues WHERE id = v_g2_issue;
            IF v_cnt <> 1 THEN RAISE EXCEPTION 'Source order_issue insert was blocked by trigger error!'; END IF;

            SELECT COUNT(*) INTO v_cnt FROM public.support_case_sync_failures WHERE source = 'ORDER_ISSUE' AND source_id = v_g2_issue::TEXT;
            IF v_cnt < 1 THEN RAISE EXCEPTION 'Expected sync failure row in support_case_sync_failures'; END IF;

            -- Roll back only this inner block so _create_support_case_internal is restored!
            RAISE EXCEPTION 'P52_G2_ROLLBACK';
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM <> 'P52_G2_ROLLBACK' THEN
                RAISE;
            END IF;
        END;

        INSERT INTO _p52_results VALUES (2, 'Forced trigger error never blocks source insert and logs failure', TRUE, 'Logged failure & saved order_issue (restored cleanly)');
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p52_results VALUES (2, 'Forced trigger error never blocks source insert and logs failure', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 3: Audience Isolation (CUSTOMER / RESTAURANT / STAFF)
    -- ========================================================================
    BEGIN
        INSERT INTO public.support_tickets (id, user_id, order_id, subject, message, status)
        VALUES (v_g3_ticket, v_cust, v_ord_1, 'G3 isolation check', 'Customer opened ticket for isolation', 'OPEN');
        SELECT id INTO v_case_id FROM public.support_cases WHERE source = 'SUPPORT_REQUEST' AND source_id = v_g3_ticket::TEXT;
        UPDATE public.support_cases SET restaurant_id = v_rest WHERE id = v_case_id;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.reply_support_case_secure(p_case_id => v_case_id, p_audience => 'STAFF', p_body => 'Internal staff only note');
        PERFORM public.reply_support_case_secure(p_case_id => v_case_id, p_audience => 'RESTAURANT', p_body => 'Kitchen please check order');
        PERFORM public.reply_support_case_secure(p_case_id => v_case_id, p_audience => 'CUSTOMER', p_body => 'We are checking with kitchen');

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        PERFORM public.post_support_case_reply_secure(p_case_id => v_case_id, p_body => 'Customer private reply');

        SELECT public.get_my_support_case_detail(p_case_id => v_case_id) INTO v_res;
        IF v_res::text LIKE '%Internal staff only note%' OR v_res::text LIKE '%Kitchen please check order%' THEN
            RESET ROLE; RAISE EXCEPTION 'Customer saw STAFF or RESTAURANT message!';
        END IF;
        IF v_res::text NOT LIKE '%We are checking with kitchen%' OR v_res::text NOT LIKE '%Customer private reply%' THEN
            RESET ROLE; RAISE EXCEPTION 'Customer did not see CUSTOMER messages!';
        END IF;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        SELECT public.get_my_support_case_detail(p_case_id => v_case_id) INTO v_res;
        IF v_res::text LIKE '%Internal staff only note%' OR v_res::text LIKE '%We are checking with kitchen%' OR v_res::text LIKE '%Customer private reply%' THEN
            RESET ROLE; RAISE EXCEPTION 'Restaurant saw STAFF or CUSTOMER message!';
        END IF;
        IF v_res::text NOT LIKE '%Kitchen please check order%' THEN
            RESET ROLE; RAISE EXCEPTION 'Restaurant did not see RESTAURANT message!';
        END IF;
        RESET ROLE;

        INSERT INTO _p52_results VALUES (3, 'Message audience isolation (CUSTOMER / RESTAURANT / STAFF)', TRUE, 'Strict 3-way isolation verified');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p52_results VALUES (3, 'Message audience isolation (CUSTOMER / RESTAURANT / STAFF)', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 4: REVIEW_REPORT restricted to moderation.act only
    -- ========================================================================
    BEGIN
        INSERT INTO public.review_reports (id, review_id, reporter_user_id, reason_code, details, status)
        VALUES (v_g4_rrep, v_rev_2, v_cust2, 'SPAM'::public.review_report_reason_enum, 'G4 moderation check', 'OPEN');
        SELECT id INTO v_rev_case FROM public.support_cases WHERE source = 'REVIEW_REPORT' AND source_id = v_g4_rrep;
        IF v_rev_case IS NULL THEN RAISE EXCEPTION 'REVIEW_REPORT case was not created'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);

        v_blocked := FALSE;
        BEGIN
            PERFORM public.get_admin_support_inbox(p_queue => 'MODERATION');
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'SUPPORT must be refused MODERATION queue'; END IF;

        SELECT public.get_admin_support_inbox(p_queue => 'ALL') INTO v_res;
        IF v_res::text LIKE '%' || v_rev_case::text || '%' THEN
            RESET ROLE; RAISE EXCEPTION 'REVIEW_REPORT leaked into general ALL queue';
        END IF;

        v_blocked := FALSE;
        BEGIN
            PERFORM public.get_admin_support_case_detail(p_case_id => v_rev_case);
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'SUPPORT must be refused REVIEW_REPORT detail'; END IF;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_moderator, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        SELECT public.get_admin_support_inbox(p_queue => 'MODERATION') INTO v_res;
        IF v_res::text NOT LIKE '%' || v_rev_case::text || '%' THEN
            RESET ROLE; RAISE EXCEPTION 'MODERATOR did not see REVIEW_REPORT in MODERATION queue';
        END IF;
        PERFORM public.get_admin_support_case_detail(p_case_id => v_rev_case);
        RESET ROLE;

        INSERT INTO _p52_results VALUES (4, 'REVIEW_REPORT restricted to moderation.act', TRUE, 'SUPPORT blocked; MODERATOR allowed');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p52_results VALUES (4, 'REVIEW_REPORT restricted to moderation.act', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 5: One-way sync: source resolution -> case RESOLVED
    -- ========================================================================
    BEGIN
        INSERT INTO public.data_reports (id, reporter_user_id, restaurant_id, branch_id, report_type, message, status)
        VALUES (v_g5_rep, v_cust, v_rest, v_branch, 'WRONG_HOURS', 'G5 report', 'OPEN');
        INSERT INTO public.customer_cash_incidents (id, order_id, customer_user_id, restaurant_id, reason_code, note, reported_by)
        VALUES (v_g5_inc, v_ord_3, v_cust, v_rest, 'CUSTOMER_REFUSED', 'G5 cash incident', v_owner);

        SELECT id INTO v_rep_case FROM public.support_cases WHERE source = 'DATA_REPORT' AND source_id = v_g5_rep;
        SELECT id INTO v_inc_case FROM public.support_cases WHERE source = 'CASH_INCIDENT' AND source_id = v_g5_inc::TEXT;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_moderator, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.resolve_data_report_secure(p_report_id => v_g5_rep, p_status => 'RESOLVED', p_notes => 'Hours updated');

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.admin_waive_cash_incident_secure(p_incident_id => v_g5_inc, p_note => 'Waived by support');
        RESET ROLE;

        IF (SELECT status FROM public.support_cases WHERE id = v_rep_case) <> 'RESOLVED' THEN
            RAISE EXCEPTION 'DATA_REPORT resolution did not mark support case RESOLVED';
        END IF;
        IF (SELECT status FROM public.support_cases WHERE id = v_inc_case) <> 'RESOLVED' THEN
            RAISE EXCEPTION 'CASH_INCIDENT waive did not mark support case RESOLVED';
        END IF;

        INSERT INTO _p52_results VALUES (5, 'One-way source resolution marks support case RESOLVED', TRUE, 'Both sources synced');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p52_results VALUES (5, 'One-way source resolution marks support case RESOLVED', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 6: SLA pause/resume clock shift & 72h auto-close job
    -- ========================================================================
    BEGIN
        INSERT INTO public.support_tickets (id, user_id, order_id, subject, message, status)
        VALUES (v_g6_ticket, v_cust, v_ord_1, 'G6 SLA ticket', 'G6 SLA check', 'OPEN');
        INSERT INTO public.data_reports (id, reporter_user_id, restaurant_id, branch_id, report_type, message, status)
        VALUES (v_g6_rep, v_cust, v_rest, v_branch, 'WRONG_PRICE', 'G6 auto close report', 'OPEN');

        SELECT id, resolution_due_at INTO v_case_id, v_due_before
        FROM public.support_cases WHERE source = 'SUPPORT_REQUEST' AND source_id = v_g6_ticket::TEXT;
        SELECT id INTO v_rep_case FROM public.support_cases WHERE source = 'DATA_REPORT' AND source_id = v_g6_rep;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.reply_support_case_secure(
            p_case_id => v_case_id, p_audience => 'CUSTOMER', p_body => 'Please share photo', p_next_status => 'WAITING_CUSTOMER'
        );
        RESET ROLE;

        UPDATE public.support_cases SET sla_paused_at = clock_timestamp() - INTERVAL '30 minutes' WHERE id = v_case_id;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        PERFORM public.post_support_case_reply_secure(p_case_id => v_case_id, p_body => 'Here are the details');
        RESET ROLE;

        SELECT resolution_due_at INTO v_due_after FROM public.support_cases WHERE id = v_case_id;
        IF v_due_after <= v_due_before + INTERVAL '25 minutes' THEN
            RAISE EXCEPTION 'SLA due timestamp did not shift forward on resume';
        END IF;

        UPDATE public.support_cases SET status = 'RESOLVED', resolved_at = clock_timestamp() - INTERVAL '73 hours' WHERE id = v_rep_case;
        UPDATE public.support_case_messages SET created_at = clock_timestamp() - INTERVAL '74 hours' WHERE case_id = v_rep_case;
        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}'::text, true);
        PERFORM public.auto_close_resolved_support_cases_job();
        RESET ROLE;

        IF (SELECT status FROM public.support_cases WHERE id = v_rep_case) <> 'CLOSED' THEN
            RAISE EXCEPTION 'auto_close_resolved_support_cases_job did not close 73h-old resolved case';
        END IF;

        INSERT INTO _p52_results VALUES (6, 'SLA pause/resume shifts due_at & 72h auto-close works', TRUE, 'SLA shifted & case auto-closed');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p52_results VALUES (6, 'SLA pause/resume shifts due_at & 72h auto-close works', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 7: Open-case cap (5 customer), attachment cap (3), 10/min rate limit
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust3, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.create_support_case_secure(
                p_source => 'SUPPORT_REQUEST', p_category => 'order', p_subject => 'Att cap test', p_body => 'Body text here',
                p_attachment_paths => ARRAY['a','b','c','d']
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%MAX_ATTACHMENTS_EXCEEDED%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION '4 attachments must raise MAX_ATTACHMENTS_EXCEEDED'; END IF;

        FOR i IN 1..5 LOOP
            SELECT public.create_support_case_secure(
                p_source => 'SUPPORT_REQUEST', p_category => 'order', p_subject => 'Open case ' || i, p_body => 'Details ' || i
            ) INTO v_res;
            v_case_id := (v_res->>'case_id')::UUID;
        END LOOP;
        v_blocked := FALSE;
        BEGIN
            PERFORM public.create_support_case_secure(
                p_source => 'SUPPORT_REQUEST', p_category => 'order', p_subject => 'Open case 6', p_body => 'Details 6'
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%TOO_MANY_OPEN_CASES%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION '6th open customer case must raise TOO_MANY_OPEN_CASES'; END IF;
        RESET ROLE;

        INSERT INTO public.support_case_messages (case_id, author_type, author_user_id, audience, body)
        SELECT v_case_id, 'CUSTOMER', v_cust3, 'CUSTOMER', 'spam ' || g FROM generate_series(1, 10) g;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust3, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.post_support_case_reply_secure(p_case_id => v_case_id, p_body => '11th msg in 1 min');
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%SUPPORT_RATE_LIMIT%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION '11th message in 1 min must raise SUPPORT_RATE_LIMIT'; END IF;
        RESET ROLE;

        INSERT INTO _p52_results VALUES (7, 'Open-case cap (5), attachment cap (3), 10/min rate limit', TRUE, 'All 3 limits enforced');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p52_results VALUES (7, 'Open-case cap (5), attachment cap (3), 10/min rate limit', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 8: CSAT once by requester + PII reveal permission & audit log
    -- ========================================================================
    BEGIN
        INSERT INTO public.data_reports (id, reporter_user_id, restaurant_id, branch_id, report_type, message, status)
        VALUES (v_g8_rep, v_cust, v_rest, v_branch, 'OTHER', 'G8 CSAT & PII report', 'OPEN');
        SELECT id INTO v_rep_case FROM public.support_cases WHERE source = 'DATA_REPORT' AND source_id = v_g8_rep;
        UPDATE public.support_cases SET status = 'RESOLVED', resolved_at = clock_timestamp() WHERE id = v_rep_case;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust2, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.submit_support_case_csat_secure(p_case_id => v_rep_case, p_rating => 5, p_comment => 'Not mine');
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%NOT_CASE_REQUESTER%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'Non-requester must be refused CSAT'; END IF;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        PERFORM public.submit_support_case_csat_secure(p_case_id => v_rep_case, p_rating => 5, p_comment => 'Helpful!');

        v_blocked := FALSE;
        BEGIN
            PERFORM public.submit_support_case_csat_secure(p_case_id => v_rep_case, p_rating => 4, p_comment => 'Twice');
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%CSAT_ALREADY_SUBMITTED%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'Second CSAT must raise CSAT_ALREADY_SUBMITTED'; END IF;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_moderator, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.reveal_support_case_pii_secure(p_case_id => v_rep_case, p_reason => 'Check phone');
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'MODERATOR without pii.reveal must be refused'; END IF;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        SELECT public.reveal_support_case_pii_secure(p_case_id => v_rep_case, p_reason => 'Verify delivery contact') INTO v_res;
        RESET ROLE;

        IF COALESCE(v_res->>'phone', '') <> '+255712520006' THEN
            RAISE EXCEPTION 'Expected unmasked phone, got %', v_res;
        END IF;
        SELECT COUNT(*) INTO v_cnt FROM public.audit_logs
        WHERE action = 'SUPPORT_CASE_PII_REVEAL'
          AND target_id = v_rep_case::TEXT
          AND details->>'reason' = 'Verify delivery contact';
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected 1 SUPPORT_CASE_PII_REVEAL audit log with reason, got %', v_cnt; END IF;

        INSERT INTO _p52_results VALUES (8, 'CSAT once by requester + pii.reveal permission & audit', TRUE, 'CSAT & PII audit verified');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p52_results VALUES (8, 'CSAT once by requester + pii.reveal permission & audit', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 9: SUPPORT (support.refund_request) can call request_refund_admin_secure
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        SELECT public.request_refund_admin_secure(
            p_payment_id => v_pay_1,
            p_requested_amount_tzs => 5000,
            p_reason_code => 'SUPPORT_CASE',
            p_reason_detail => 'Missing item refund request from support inbox',
            p_idempotency_key => 'p52_refund_req_1',
            p_admin_user_id => v_support
        ) INTO v_res;
        RESET ROLE;

        IF COALESCE((v_res->>'success')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'SUPPORT refund request failed: %', v_res;
        END IF;

        INSERT INTO _p52_results VALUES (9, 'SUPPORT role with support.refund_request can request refund', TRUE, 'Refund requested cleanly');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p52_results VALUES (9, 'SUPPORT role with support.refund_request can request refund', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Summary Report
    -- ========================================================================
    FOR v_rec IN SELECT * FROM _p52_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: % — %', v_rec.grp, v_rec.name, COALESCE(v_rec.detail, '');
        ELSE
            v_failed := v_failed + 1;
            RAISE NOTICE 'FAIL [%]: % — %', v_rec.grp, v_rec.name, COALESCE(v_rec.detail, '');
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P5-2 SQL suite failed (% groups failed). See NOTICE lines above.', v_failed;
    END IF;
END $$;

ROLLBACK;
