\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P6-3 / P6-2 Follow-up SQL Test Pack: Recipient Resolution Fixes
--
-- Authoritative Enum & CHECK Reference (Rule I):
--   user_role_enum : CUSTOMER, RESTAURANT_OWNER, SUPPORT, ADMIN, SUPER_ADMIN
--   support_cases  : created via create_support_case_secure
--   reviews        : id VARCHAR(80), user_id UUID, restaurant_id VARCHAR(80), rating 1..5
-- ============================================================================

CREATE TEMP TABLE _p64_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_cust     UUID := '11111111-6400-6400-8500-000000000001';
    v_owner    UUID := '11111111-6400-6400-8500-000000000002';
    v_support  UUID := '11111111-6400-6400-8500-000000000003';
    v_rest     VARCHAR(80) := 'rest_p64_001';
    v_branch   UUID := '22222222-6400-6400-8500-000000000001';
    v_ord      VARCHAR(80) := 'ord_p64_001';
    v_rev_id   VARCHAR(80) := 'rev_p64_001';
    v_case_id  UUID;
    v_res      JSONB;
    v_evt      RECORD;
    v_rec_ids  UUID[];
    v_cnt      INTEGER;
    v_failed   INTEGER := 0;
BEGIN
    -- ========================================================================
    -- 0. Fixtures (Rule H, I & N)
    -- ========================================================================
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_cust,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c@p64.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P64 Cust","phone":"+255712640001"}'::jsonb),
            (v_owner,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'o@p64.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P64 Owner","phone":"+255712640002"}'::jsonb),
            (v_support, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sup@p64.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P64 Support","phone":"+255712640003"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status, language)
        VALUES
            (v_cust,    'c@p64.test',   'P64 Cust',    '+255712640001', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE', 'sw'),
            (v_owner,   'o@p64.test',   'P64 Owner',   '+255712640002', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE', 'sw'),
            (v_support, 'sup@p64.test', 'P64 Support', '+255712640003', TRUE, 'SUPPORT',          ARRAY['SUPPORT'::public.user_role_enum],          'ACTIVE', 'en')
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            email = EXCLUDED.email,
            phone = EXCLUDED.phone,
            is_phone_verified = EXCLUDED.is_phone_verified,
            role = EXCLUDED.role,
            roles = EXCLUDED.roles,
            status = 'ACTIVE',
            language = EXCLUDED.language;

        INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, launched_at)
        VALUES (v_rest, 'P64 Bistro', 'p64-bistro', 'Swahili', 'Sinza', v_owner, TRUE, TRUE, TRUE, now() - INTERVAL '30 days')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_branches (
            id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
            is_active, cash_enabled, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled, opening_hours
        )
        VALUES (
            v_branch, v_rest, 'Main', 'Sinza', 'Sinza', 'Kinondoni', '+255712640020', -6.7790, 39.2250,
            TRUE, TRUE, 'OPEN', TRUE, TRUE, TRUE, '{"mon_fri":"00:00-23:59","sat_sun":"00:00-23:59"}'::jsonb
        )
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, status, payment_method, payment_status, subtotal_tzs, total_tzs, delivery_fee_tzs, service_fee_tzs, dining_option)
        VALUES (v_ord, 'MLO-P64-001', v_cust, v_rest, v_branch, 'COMPLETED', 'M_PESA', 'SUCCESS', 10000, 12000, 1500, 500, 'DELIVERY')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.reviews (id, order_id, user_id, restaurant_id, rating, comment, visibility_status, moderation_status)
        VALUES (v_rev_id, v_ord, v_cust, v_rest, 5, 'Great food', 'PUBLISHED', 'APPROVED')
        ON CONFLICT (id) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- ========================================================================
    -- Group 1: Support reply resolves customer and leaves exactly 1 notifications row
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        SELECT public.create_support_case_secure(
            p_source => 'SUPPORT_REQUEST',
            p_category => 'order',
            p_subject => 'Need help',
            p_body => 'Order issue details'
        ) INTO v_res;
        v_case_id := (v_res->>'case_id')::UUID;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.reply_support_case_secure(
            p_case_id => v_case_id,
            p_audience => 'CUSTOMER',
            p_body => 'We are looking into this right now.'
        );
        RESET ROLE;

        SELECT COUNT(*) INTO v_cnt
        FROM public.notifications
        WHERE user_id = v_cust;
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'Expected exactly 1 notifications row for customer, got %', v_cnt;
        END IF;

        SELECT * INTO v_evt
        FROM public.notification_event_outbox
        WHERE aggregate_type = 'SUPPORT_CASE'
          AND aggregate_id = v_case_id::TEXT
        ORDER BY created_at DESC
        LIMIT 1;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Expected SUPPORT_CASE outbox event for case %', v_case_id;
        END IF;

        SELECT ARRAY_AGG(r.recipient_user_id) INTO v_rec_ids
        FROM public.resolve_event_recipients(
            p_event_type => v_evt.event_type::VARCHAR,
            p_aggregate_type => v_evt.aggregate_type,
            p_aggregate_id => v_evt.aggregate_id,
            p_payload => v_evt.payload
        ) r;

        IF v_rec_ids IS NULL OR array_length(v_rec_ids, 1) <> 1 OR v_rec_ids[1] <> v_cust THEN
            RAISE EXCEPTION 'Expected [%] for support reply, got %', v_cust, v_rec_ids;
        END IF;

        INSERT INTO _p64_results VALUES (1, 'Support reply resolves customer & leaves 1 notification row', TRUE, 'all checks passed');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p64_results VALUES (1, 'Support reply resolves customer & leaves 1 notification row', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 2: REVIEW_RESPONSE_PUBLISHED with review_id resolves review author
    -- ========================================================================
    BEGIN
        SELECT ARRAY_AGG(r.recipient_user_id) INTO v_rec_ids
        FROM public.resolve_event_recipients(
            p_event_type => 'REVIEW_RESPONSE_PUBLISHED'::VARCHAR(50),
            p_aggregate_type => 'REVIEW'::VARCHAR(50),
            p_aggregate_id => v_rev_id,
            p_payload => jsonb_build_object('review_id', v_rev_id, 'restaurant_name', 'P64 Bistro')
        ) r;

        IF v_rec_ids IS NULL OR array_length(v_rec_ids, 1) <> 1 OR v_rec_ids[1] <> v_cust THEN
            RAISE EXCEPTION 'Expected review author %, got %', v_cust, v_rec_ids;
        END IF;

        INSERT INTO _p64_results VALUES (2, 'REVIEW_RESPONSE_PUBLISHED falls back to reviews.user_id', TRUE, 'all checks passed');
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p64_results VALUES (2, 'REVIEW_RESPONSE_PUBLISHED falls back to reviews.user_id', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 3: Event with no target resolves 0 recipients
    -- ========================================================================
    BEGIN
        SELECT COUNT(*) INTO v_cnt
        FROM public.resolve_event_recipients(
            p_event_type => 'PROMOTIONAL_CAMPAIGN'::VARCHAR(50),
            p_aggregate_type => 'CAMPAIGN'::VARCHAR(50),
            p_aggregate_id => 'camp_empty',
            p_payload => '{}'::jsonb
        );

        IF v_cnt <> 0 THEN
            RAISE EXCEPTION 'Expected 0 recipients for empty payload, got %', v_cnt;
        END IF;

        INSERT INTO _p64_results VALUES (3, 'Untargeted event resolves 0 recipients', TRUE, 'all checks passed');
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p64_results VALUES (3, 'Untargeted event resolves 0 recipients', FALSE, SQLERRM);
    END;

    DECLARE r RECORD;
    BEGIN
        FOR r IN SELECT * FROM _p64_results ORDER BY grp LOOP
            IF r.passed THEN
                RAISE NOTICE 'PASS [%]: % — %', r.grp, r.name, r.detail;
            ELSE
                RAISE NOTICE 'FAIL [%]: % — %', r.grp, r.name, r.detail;
            END IF;
        END LOOP;
    END;

    SELECT COUNT(*) INTO v_failed FROM _p64_results WHERE NOT passed;
    IF v_failed > 0 THEN
        RAISE EXCEPTION '% group(s) failed in p64_recipient_resolution.sql', v_failed;
    END IF;
END $$;

ROLLBACK;
