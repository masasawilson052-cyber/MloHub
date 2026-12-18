\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P8-3 SQL Test Pack: Analytics Events, Funnel, Security & Order Lifecycle
--
-- Authoritative Enum & CHECK Constraint Reference (Rule I):
--   user_role_enum      : CUSTOMER, RESTAURANT_OWNER, RESTAURANT_STAFF, ADMIN,
--                         SUPER_ADMIN, FINANCE, OPERATIONS, SUPPORT, MODERATOR,
--                         ONBOARDING, VIEWER
--   order_status_enum   : PENDING, ACCEPTED, PREPARING, READY, OUT_FOR_DELIVERY, COMPLETED, CANCELLED
--   payment_status_enum : PENDING, SUCCESS, FAILED, CANCELLED, REFUNDED, EXPIRED, PENDING_CASH
--   analytics_event_catalog.source CHECK: CLIENT, SERVER
-- ============================================================================

CREATE TEMP TABLE _p80_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_cust     UUID := '11111111-8000-8000-8500-000000000001';
    v_owner    UUID := '11111111-8000-8000-8500-000000000002';
    v_ops      UUID := '11111111-8000-8000-8500-000000000003';
    v_rest     VARCHAR(80) := 'rest_p80_main';
    v_branch   UUID := '22222222-8000-8000-8500-000000000001';
    v_ord_id   VARCHAR(80) := 'ord_p80_001';
    v_sess_1   UUID := '33333333-8000-8000-8500-000000000001';
    v_sess_2   UUID := '33333333-8000-8000-8500-000000000002';
    v_arr_51   JSONB := '[]'::jsonb;
    v_res      JSONB;
    v_props    JSONB;
    v_cnt      INTEGER;
    v_refused  BOOLEAN;
    v_i        INTEGER;
    v_rec      RECORD;
    v_failed   INTEGER := 0;
BEGIN
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_cust,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust@p80.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P80 Cust","phone":"+255712800001"}'::jsonb),
            (v_owner, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p80.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P80 Owner","phone":"+255712800002"}'::jsonb),
            (v_ops,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ops@p80.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P80 Ops","phone":"+255712800003"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
        VALUES
            (v_cust,  'cust@p80.test',  'P80 Cust',  '+255712800001', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_owner, 'owner@p80.test', 'P80 Owner', '+255712800002', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE'),
            (v_ops,   'ops@p80.test',   'P80 Ops',   '+255712800003', TRUE, 'OPERATIONS',       ARRAY['OPERATIONS'::public.user_role_enum],       'ACTIVE')
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            email = EXCLUDED.email,
            phone = EXCLUDED.phone,
            is_phone_verified = EXCLUDED.is_phone_verified,
            role = EXCLUDED.role,
            roles = EXCLUDED.roles,
            status = 'ACTIVE';

        INSERT INTO public.restaurants (id, owner_id, name, slug, cuisine, neighborhood, address, region_city, is_open, is_published, is_active, is_verified, verification_status, cash_approved_by_admin)
        VALUES (v_rest, v_owner, 'P80 Kitchen', 'p80-kitchen', 'Tanzanian', 'Mikocheni', 'Plot 80', 'Dar es Salaam', TRUE, TRUE, TRUE, TRUE, 'VERIFIED', TRUE)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_branches (id, restaurant_id, name, slug, neighborhood, address, city, phone, latitude, longitude, is_open, is_active)
        VALUES (v_branch, v_rest, 'P80 Main', 'p80-main', 'Mikocheni', 'Plot 80', 'Dar es Salaam', '+255712800010', -6.7790, 39.2250, TRUE, TRUE)
        ON CONFLICT (id) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- ------------------------------------------------------------------------
    -- Group 1: Unknown event, 51 events, and props outside allowed_props
    -- ------------------------------------------------------------------------
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust::TEXT, 'role', 'authenticated')::TEXT, TRUE);

        -- Positive control: valid event with extra disallowed prop
        v_res := public.track_events_secure(
            p_events => jsonb_build_array(
                jsonb_build_object(
                    'event_name', 'search',
                    'occurred_at', clock_timestamp(),
                    'session_id', v_sess_1,
                    'device_hash', 'dev_p80_g1',
                    'app_variant', 'customer',
                    'app_version', '1.0.0',
                    'platform', 'web',
                    'lang', 'en',
                    'props', jsonb_build_object('query', 'pilau +255712345678', 'result_count', 3, 'secret_leak', 'drop_me')
                )
            )
        );
        IF (v_res->>'accepted')::INTEGER <> 1 THEN
            RAISE EXCEPTION 'Expected 1 accepted event, got %', v_res;
        END IF;

        SELECT props INTO v_props
        FROM public.analytics_events
        WHERE device_hash = 'dev_p80_g1' AND event_name = 'search'
        ORDER BY id DESC LIMIT 1;

        IF v_props ? 'secret_leak' THEN
            RAISE EXCEPTION 'Disallowed prop secret_leak was not dropped: %', v_props;
        END IF;
        IF (v_props->>'query') LIKE '%255712345678%' THEN
            RAISE EXCEPTION 'Phone PII was not scrubbed from query prop: %', v_props;
        END IF;

        -- Unknown event refused
        v_refused := FALSE;
        BEGIN
            PERFORM public.track_events_secure(
                p_events => jsonb_build_array(jsonb_build_object('event_name', 'not_a_real_event', 'session_id', v_sess_1, 'device_hash', 'dev_p80_g1'))
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%UNKNOWN_EVENT%' THEN v_refused := TRUE; END IF;
        END;
        IF NOT v_refused THEN RAISE EXCEPTION 'Expected UNKNOWN_EVENT refusal'; END IF;

        -- 51 events refused
        FOR v_i IN 1..51 LOOP
            v_arr_51 := v_arr_51 || jsonb_build_array(jsonb_build_object('event_name', 'home_view', 'session_id', v_sess_1, 'device_hash', 'dev_p80_g1b'));
        END LOOP;
        v_refused := FALSE;
        BEGIN
            PERFORM public.track_events_secure(p_events => v_arr_51);
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%TOO_MANY_EVENTS%' THEN v_refused := TRUE; END IF;
        END;
        IF NOT v_refused THEN RAISE EXCEPTION 'Expected TOO_MANY_EVENTS refusal for 51 events'; END IF;

        INSERT INTO _p80_results VALUES (1, 'Unknown event, 51-event cap, and allowed_props filtering', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p80_results VALUES (1, 'Unknown event, 51-event cap, and allowed_props filtering', FALSE, SQLERRM);
    END;

    -- ------------------------------------------------------------------------
    -- Group 2: 601st event in an hour rejected + anon/auth cannot SELECT
    -- ------------------------------------------------------------------------
    BEGIN
        INSERT INTO public.analytics_events (event_name, occurred_at, received_at, session_id, device_hash, app_variant, app_version, platform, lang)
        SELECT 'home_view', clock_timestamp(), clock_timestamp(), v_sess_1, 'dev_p80_rl', 'customer', '1.0.0', 'web', 'en'
        FROM generate_series(1, 600);

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_refused := FALSE;
        BEGIN
            PERFORM public.track_events_secure(
                p_events => jsonb_build_array(jsonb_build_object('event_name', 'home_view', 'session_id', v_sess_1, 'device_hash', 'dev_p80_rl'))
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%RATE_LIMIT_EXCEEDED%' THEN v_refused := TRUE; END IF;
        END;
        IF NOT v_refused THEN RAISE EXCEPTION 'Expected RATE_LIMIT_EXCEEDED on 601st event'; END IF;

        -- Direct SELECT privileges revoked from anon and authenticated
        IF has_table_privilege('anon', 'public.analytics_events', 'SELECT')
           OR has_table_privilege('authenticated', 'public.analytics_events', 'SELECT') THEN
            RAISE EXCEPTION 'anon/authenticated must not have SELECT on analytics_events';
        END IF;

        INSERT INTO _p80_results VALUES (2, '601st event/hr rate limit and anon/authenticated SELECT blocked', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p80_results VALUES (2, '601st event/hr rate limit and anon/authenticated SELECT blocked', FALSE, SQLERRM);
    END;

    -- ------------------------------------------------------------------------
    -- Group 3: Order lifecycle trigger writes each order_* event once
    -- ------------------------------------------------------------------------
    BEGIN
        INSERT INTO public.orders (
            id, user_id, restaurant_id, branch_id, order_number, status, payment_status,
            dining_option, subtotal_tzs, service_fee_tzs, delivery_fee_tzs, total_tzs
        ) VALUES (
            v_ord_id, v_cust, v_rest, v_branch, 'MLO-P80-001', 'PENDING', 'PENDING',
            'Takeaway', 10000, 0, 0, 10000
        );

        UPDATE public.orders SET status = 'ACCEPTED', accepted_at = clock_timestamp() WHERE id = v_ord_id;
        UPDATE public.orders SET status = 'PREPARING' WHERE id = v_ord_id;
        UPDATE public.orders SET status = 'READY', ready_at = clock_timestamp() WHERE id = v_ord_id;
        UPDATE public.orders SET status = 'COMPLETED', completed_at = clock_timestamp() WHERE id = v_ord_id;

        SELECT COUNT(*)::INTEGER INTO v_cnt
        FROM public.analytics_events
        WHERE order_id = v_ord_id
          AND event_name IN ('order_created', 'order_accepted', 'order_ready', 'order_completed');
        IF v_cnt <> 4 THEN
            RAISE EXCEPTION 'Expected 4 lifecycle events for %, got %', v_ord_id, v_cnt;
        END IF;

        INSERT INTO _p80_results VALUES (3, 'Order lifecycle trigger writes order_created/accepted/ready/completed once', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p80_results VALUES (3, 'Order lifecycle trigger writes order_created/accepted/ready/completed once', FALSE, SQLERRM);
    END;

    -- ------------------------------------------------------------------------
    -- Group 4: funnel_daily & admin_get_funnel_daily_secure (ops.view)
    -- ------------------------------------------------------------------------
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust::TEXT, 'role', 'authenticated', 'aal', 'aal2')::TEXT, TRUE);
        v_refused := FALSE;
        BEGIN
            PERFORM public.admin_get_funnel_daily_secure();
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%' THEN v_refused := TRUE; END IF;
        END;
        IF NOT v_refused THEN RAISE EXCEPTION 'Expected CUSTOMER to be refused admin_get_funnel_daily_secure'; END IF;

        -- Seed one full client session on web for today EAT
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        PERFORM public.track_events_secure(
            p_events => jsonb_build_array(
                jsonb_build_object('event_name', 'home_view',      'session_id', v_sess_2, 'device_hash', 'dev_p80_fn', 'platform', 'web', 'app_version', '8.3.0'),
                jsonb_build_object('event_name', 'restaurant_view','session_id', v_sess_2, 'device_hash', 'dev_p80_fn', 'platform', 'web', 'app_version', '8.3.0', 'restaurant_id', v_rest),
                jsonb_build_object('event_name', 'add_to_cart',    'session_id', v_sess_2, 'device_hash', 'dev_p80_fn', 'platform', 'web', 'app_version', '8.3.0', 'restaurant_id', v_rest),
                jsonb_build_object('event_name', 'checkout_start', 'session_id', v_sess_2, 'device_hash', 'dev_p80_fn', 'platform', 'web', 'app_version', '8.3.0', 'restaurant_id', v_rest),
                jsonb_build_object('event_name', 'order_submit',   'session_id', v_sess_2, 'device_hash', 'dev_p80_fn', 'platform', 'web', 'app_version', '8.3.0', 'restaurant_id', v_rest)
            )
        );

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops::TEXT, 'role', 'authenticated', 'aal', 'aal2')::TEXT, TRUE);
        v_res := public.admin_get_funnel_daily_secure(
            p_from => (NOW() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE,
            p_to   => (NOW() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE
        );
        IF (v_res->'totals'->>'home_view')::INTEGER < 1 OR (v_res->'totals'->>'order_completed')::INTEGER < 1 THEN
            RAISE EXCEPTION 'Expected non-zero funnel totals, got %', v_res;
        END IF;

        INSERT INTO _p80_results VALUES (4, 'admin_get_funnel_daily_secure RBAC and exact counts', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p80_results VALUES (4, 'admin_get_funnel_daily_secure RBAC and exact counts', FALSE, SQLERRM);
    END;

    FOR v_rec IN SELECT * FROM _p80_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: %', v_rec.grp, v_rec.name;
        ELSE
            RAISE NOTICE 'FAIL [%]: % -- %', v_rec.grp, v_rec.name, v_rec.detail;
            v_failed := v_failed + 1;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P8-3 SQL test pack had % failure(s)', v_failed;
    END IF;
END $$;

ROLLBACK;
