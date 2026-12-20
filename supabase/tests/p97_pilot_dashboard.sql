-- ============================================================================
-- P9-7 SQL Test Pack: Pilot Dashboard Exact Numbers, Feedback & 21:00 Digest
-- ============================================================================

BEGIN;

CREATE TEMP TABLE _p97_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    -- Orders must fall on today's Dar es Salaam date even when CI runs just after local midnight.
    v_day_base    TIMESTAMPTZ := GREATEST(
        now() - INTERVAL '30 minutes',
        (date_trunc('day', now() AT TIME ZONE 'Africa/Dar_es_Salaam')) AT TIME ZONE 'Africa/Dar_es_Salaam'
    );
    v_cust        UUID := '11111111-9700-9700-9700-000000000001';
    v_owner       UUID := '11111111-9700-9700-9700-000000000002';
    v_admin       UUID := '11111111-9700-9700-9700-000000000003';
    v_rest_pilot  VARCHAR(80) := 'rest_p97_pilot';
    v_rest_other  VARCHAR(80) := 'rest_p97_other';
    v_branch_p    UUID := '22222222-9700-9700-9700-000000000001';
    v_branch_o    UUID := '22222222-9700-9700-9700-000000000002';

    v_ord_1       VARCHAR(80) := 'ord_p97_1';
    v_ord_2       VARCHAR(80) := 'ord_p97_2';
    v_ord_3       VARCHAR(80) := 'ord_p97_3';
    v_ord_other   VARCHAR(80) := 'ord_p97_other';

    v_res         JSONB;
    v_cnt         INTEGER;
    v_rec         RECORD;
    v_failed      INTEGER := 0;
BEGIN
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    VALUES
        (v_cust,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c1@p97.test',    'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P97 Cust","phone":"+255712970001"}'::jsonb),
        (v_owner, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p97.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P97 Owner","phone":"+255712970002"}'::jsonb),
        (v_admin, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@p97.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P97 Admin","phone":"+255712970003"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
    VALUES
        (v_cust,  'c1@p97.test',    'P97 Cust',  '+255712970001', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
        (v_owner, 'owner@p97.test', 'P97 Owner', '+255712970002', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE'),
        (v_admin, 'admin@p97.test', 'P97 Admin', '+255712970003', TRUE, 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum],      'ACTIVE')
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name, email = EXCLUDED.email, phone = EXCLUDED.phone,
        is_phone_verified = TRUE, role = EXCLUDED.role, roles = EXCLUDED.roles, status = 'ACTIVE';

    -- Reset any existing is_pilot flags in this rollback transaction so counts are exact
    UPDATE public.restaurants SET is_pilot = FALSE WHERE is_pilot = TRUE;

    INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status, launched_at, is_pilot)
    VALUES
        (v_rest_pilot, 'P97 Pilot Kitchen', 'p97-pilot', 'Swahili', 'Masaki', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '30 days', TRUE),
        (v_rest_other, 'P97 Other Kitchen', 'p97-other', 'Swahili', 'Sinza',  v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '30 days', FALSE)
    ON CONFLICT (id) DO UPDATE SET is_pilot = EXCLUDED.is_pilot;

    INSERT INTO public.restaurant_branches (
        id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
        is_active, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled,
        cash_enabled, opening_hours, portal_heartbeat_at
    ) VALUES
        (v_branch_p, v_rest_pilot, 'P97 Pilot Main', 'Masaki', 'Msasani', 'Kinondoni', '+255712970020', -6.7540, 39.2830, TRUE, 'OPEN', TRUE, TRUE, TRUE, TRUE, '{"mon_fri":"00:00-24:00","sat_sun":"00:00-24:00"}'::jsonb, now()),
        (v_branch_o, v_rest_other, 'P97 Other Main', 'Sinza',  'Sinza',   'Kinondoni', '+255712970021', -6.7790, 39.2250, TRUE, 'OPEN', TRUE, TRUE, TRUE, TRUE, '{"mon_fri":"00:00-24:00","sat_sun":"00:00-24:00"}'::jsonb, now())
    ON CONFLICT (id) DO NOTHING;

    -- Seed 3 pilot orders (2 completed: 1 verified, 1 unverified; 1 cancelled) + 1 non-pilot order
    INSERT INTO public.orders (
        id, order_number, user_id, restaurant_id, branch_id, status, payment_status, payment_method,
        subtotal_tzs, service_fee_tzs, delivery_fee_tzs, total_tzs, dining_option,
        created_at, accepted_at, completed_at, cancellation_reason_code, handoff_verified, is_test_order
    ) VALUES
        (v_ord_1,     'MLO-P97-01', v_cust, v_rest_pilot, v_branch_p, 'COMPLETED', 'SUCCESS', 'M_PESA', 10000, 500, 1500, 12000, 'Delivery', v_day_base, now(), now(), NULL, TRUE, FALSE),
        (v_ord_2,     'MLO-P97-02', v_cust, v_rest_pilot, v_branch_p, 'COMPLETED', 'SUCCESS', 'M_PESA', 10000, 500, 1500, 12000, 'Delivery', v_day_base, now(), now(), NULL, FALSE, FALSE),
        (v_ord_3,     'MLO-P97-03', v_cust, v_rest_pilot, v_branch_p, 'CANCELLED', 'PENDING', 'M_PESA', 10000, 500, 1500, 12000, 'Delivery', v_day_base, NULL, NULL, 'ITEM_SOLD_OUT', NULL, FALSE),
        (v_ord_other, 'MLO-P97-04', v_cust, v_rest_other, v_branch_o, 'COMPLETED', 'SUCCESS', 'M_PESA', 10000, 500, 1500, 12000, 'Delivery', v_day_base, now(), now(), NULL, TRUE, FALSE)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.reviews (id, order_id, user_id, restaurant_id, rating, comment, visibility_status, moderation_status)
    VALUES ('33333333-9700-9700-9700-000000000001', v_ord_1, v_cust, v_rest_pilot, 5, 'Fast delivery', 'PUBLISHED', 'APPROVED')
    ON CONFLICT (id) DO NOTHING;

    -- Group 1: Pilot feedback creates support_cases row tagged PILOT_FEEDBACK
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_res := public.submit_pilot_feedback_secure('Button looks great on Infinix', NULL, 'customer');
        IF (v_res->>'success')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'Feedback failed: %', v_res; END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.support_cases WHERE requester_user_id = v_cust AND category = 'PILOT_FEEDBACK';
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected 1 PILOT_FEEDBACK case, got %', v_cnt; END IF;

        INSERT INTO _p97_results VALUES (1, 'submit_pilot_feedback_secure creates PILOT_FEEDBACK support case', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p97_results VALUES (1, 'submit_pilot_feedback_secure creates PILOT_FEEDBACK support case', FALSE, SQLERRM);
    END;

    -- Group 2: get_admin_pilot_dashboard_secure returns exact metrics filtered to pilot restaurants
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin::TEXT, 'role', 'authenticated', 'aal', 'aal2')::TEXT, TRUE);
        v_res := public.get_admin_pilot_dashboard_secure(7);

        IF (v_res->>'pilot_restaurants_count')::INTEGER <> 1 THEN RAISE EXCEPTION 'Expected 1 pilot restaurant, got %', v_res; END IF;
        IF (v_res->>'orders_total')::INTEGER <> 3 THEN RAISE EXCEPTION 'Expected 3 pilot orders (excluding non-pilot), got %', v_res; END IF;
        IF (v_res->>'completed_orders')::INTEGER <> 2 THEN RAISE EXCEPTION 'Expected 2 completed pilot orders, got %', v_res; END IF;
        IF (v_res->>'handoff_verified_pct')::NUMERIC <> 50.0 THEN RAISE EXCEPTION 'Expected 50.0%% handoff verified, got %', v_res; END IF;
        IF (v_res->>'avg_rating')::NUMERIC <> 5.00 THEN RAISE EXCEPTION 'Expected 5.00 avg_rating, got %', v_res; END IF;

        INSERT INTO _p97_results VALUES (2, 'get_admin_pilot_dashboard_secure returns exact pilot-filtered metrics', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p97_results VALUES (2, 'get_admin_pilot_dashboard_secure returns exact pilot-filtered metrics', FALSE, SQLERRM);
    END;

    -- Group 3: dispatch_pilot_daily_digest_job runs cleanly
    BEGIN
        v_res := public.dispatch_pilot_daily_digest_job();
        IF (v_res->>'success')::BOOLEAN IS NOT TRUE OR (v_res->>'orders_today')::INTEGER <> 3 THEN
            RAISE EXCEPTION 'Expected pilot digest orders_today=3, got %', v_res;
        END IF;
        INSERT INTO _p97_results VALUES (3, 'dispatch_pilot_daily_digest_job summarizes pilot orders and cases', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p97_results VALUES (3, 'dispatch_pilot_daily_digest_job summarizes pilot orders and cases', FALSE, SQLERRM);
    END;

    FOR v_rec IN SELECT * FROM _p97_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE '[PASS] Group %: %', v_rec.grp, v_rec.name;
        ELSE
            RAISE NOTICE '[FAIL] Group %: % -> %', v_rec.grp, v_rec.name, v_rec.detail;
            v_failed := v_failed + 1;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'p97_pilot_dashboard failed % group(s)', v_failed;
    END IF;
END $$;

ROLLBACK;
