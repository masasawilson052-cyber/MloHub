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

        -- Columns copied from the newest green fixture (p76, Rule H)
        INSERT INTO public.restaurant_branches (
            id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
            is_active, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled,
            cash_enabled, opening_hours, portal_heartbeat_at
        ) VALUES (
            v_branch, v_rest, 'P80 Main', 'Plot 80', 'Mikocheni', 'Kinondoni', '+255712800010', -6.7790, 39.2250,
            TRUE, 'OPEN', TRUE, TRUE, TRUE, TRUE, '{"mon_fri":"00:00-23:59","sat_sun":"00:00-23:59"}'::jsonb, now()
        ) ON CONFLICT (id) DO NOTHING;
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
        -- Exact: every funnel total equals the raw distinct count for today (EAT)
        FOR v_rec IN
            SELECT k.stage, k.by_order,
                   (SELECT CASE WHEN k.by_order THEN COUNT(DISTINCT e.order_id) ELSE COUNT(DISTINCT e.session_id) END
                      FROM public.analytics_events e
                     WHERE e.event_name = k.stage
                       AND (e.occurred_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE = (NOW() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE)::INTEGER AS raw_cnt
              FROM (VALUES ('home_view', FALSE), ('order_submit', FALSE), ('order_created', TRUE), ('order_completed', TRUE)) AS k(stage, by_order)
        LOOP
            IF (v_res->'totals'->>v_rec.stage)::INTEGER IS DISTINCT FROM v_rec.raw_cnt OR v_rec.raw_cnt < 1 THEN
                RAISE EXCEPTION 'Funnel % = % but raw count = %', v_rec.stage, v_res->'totals'->>v_rec.stage, v_rec.raw_cnt;
            END IF;
        END LOOP;

        -- Platform attribution via order_submit idempotency_key -> orders.idempotency_key
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        PERFORM public.track_events_secure(
            p_events => jsonb_build_array(
                jsonb_build_object(
                    'event_name', 'order_submit',
                    'session_id', gen_random_uuid(),
                    'device_hash', 'dev_p80_web_attr',
                    'platform', 'web',
                    'app_version', '8.3.1',
                    'restaurant_id', v_rest,
                    'props', jsonb_build_object('idempotency_key', 'idem_p80_web_1', 'restaurant_id', v_rest)
                )
            )
        );
        INSERT INTO public.orders (
            id, user_id, restaurant_id, branch_id, order_number, status, payment_status,
            dining_option, subtotal_tzs, service_fee_tzs, delivery_fee_tzs, total_tzs, idempotency_key
        ) VALUES (
            'ord_p80_web_1', v_cust, v_rest, v_branch, 'MLO-P80-WEB1', 'PENDING', 'PENDING',
            'Takeaway', 10000, 0, 0, 10000, 'idem_p80_web_1'
        );

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops::TEXT, 'role', 'authenticated', 'aal', 'aal2')::TEXT, TRUE);
        v_res := public.admin_get_funnel_daily_secure(
            p_from => (NOW() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE,
            p_to   => (NOW() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE,
            p_platform => 'web',
            p_restaurant_id => v_rest
        );
        IF (v_res->'totals'->>'order_created')::INTEGER <> 1 THEN
            RAISE EXCEPTION 'Expected order_created=1 under platform web, got %', v_res->'totals'->>'order_created';
        END IF;

        INSERT INTO _p80_results VALUES (4, 'admin_get_funnel_daily_secure RBAC, exact counts, and web order_submit platform attribution', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p80_results VALUES (4, 'admin_get_funnel_daily_secure RBAC, exact counts, and web order_submit platform attribution', FALSE, SQLERRM);
    END;

    -- ------------------------------------------------------------------------
    -- Group 5: analytics failures never block orders; no Vault pepper -> no user hash
    -- ------------------------------------------------------------------------
    BEGIN
        INSERT INTO public.orders (
            id, user_id, restaurant_id, branch_id, order_number, status, payment_status,
            dining_option, subtotal_tzs, service_fee_tzs, delivery_fee_tzs, total_tzs
        ) VALUES (
            'ord_p80_002', v_cust, v_rest, v_branch, 'MLO-P80-002', 'PENDING', 'PENDING',
            'Takeaway', 10000, 0, 0, 10000
        );
        -- Break analytics on purpose: the catalogue row for order_cancelled disappears (FK insert fails)
        DELETE FROM public.analytics_event_catalog WHERE event_name = 'order_cancelled';
        UPDATE public.orders SET status = 'CANCELLED', cancellation_reason_code = 'CUSTOMER_REQUEST' WHERE id = 'ord_p80_002';
        SELECT COUNT(*)::INTEGER INTO v_cnt FROM public.orders WHERE id = 'ord_p80_002' AND status = 'CANCELLED';
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Order cancel was blocked by an analytics failure'; END IF;
        SELECT COUNT(*)::INTEGER INTO v_cnt FROM public.analytics_events WHERE order_id = 'ord_p80_002' AND event_name = 'order_cancelled';
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'Expected no order_cancelled event after catalogue removal, got %', v_cnt; END IF;

        -- No ANALYTICS_USER_PEPPER in Vault -> NULL hash, never a hash from a public default
        DELETE FROM vault.secrets WHERE name = 'ANALYTICS_USER_PEPPER';
        IF public._analytics_hash_user_id(v_cust) IS NOT NULL THEN
            RAISE EXCEPTION 'Expected NULL user hash without a Vault pepper';
        END IF;

        INSERT INTO _p80_results VALUES (5, 'Analytics failure never blocks an order; no pepper -> no user hash', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p80_results VALUES (5, 'Analytics failure never blocks an order; no pepper -> no user hash', FALSE, SQLERRM);
    END;

    -- ------------------------------------------------------------------------
    -- Group 6: Salted IP hash rate limit (3000/hour with Vault pepper; NULL + skip without pepper)
    -- ------------------------------------------------------------------------
    DECLARE
        v_ip_hash  TEXT;
        v_expected TEXT;
    BEGIN
        DELETE FROM vault.secrets WHERE name = 'ANALYTICS_USER_PEPPER';
        PERFORM vault.create_secret('test_pepper_32_chars_long_p80_ip_hash', 'ANALYTICS_USER_PEPPER', 'p80 test');

        PERFORM set_config('request.headers', '{"cf-connecting-ip":"197.250.1.5"}'::TEXT, TRUE);
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust::TEXT, 'role', 'authenticated')::TEXT, TRUE);

        PERFORM public.track_events_secure(
            p_events => jsonb_build_array(
                jsonb_build_object('event_name', 'home_view', 'session_id', v_sess_1, 'device_hash', 'dev_p80_ip_1')
            )
        );

        SELECT ip_hash INTO v_ip_hash
        FROM public.analytics_events
        WHERE device_hash = 'dev_p80_ip_1'
        ORDER BY id DESC
        LIMIT 1;

        v_expected := encode(extensions.digest('197.250.1.5:test_pepper_32_chars_long_p80_ip_hash', 'sha256'), 'hex');
        IF v_ip_hash IS DISTINCT FROM v_expected THEN
            RAISE EXCEPTION 'Expected salted ip_hash %, got %', v_expected, COALESCE(v_ip_hash, '<NULL>');
        END IF;

        INSERT INTO public.analytics_events (event_name, occurred_at, received_at, session_id, device_hash, ip_hash, app_variant, app_version, platform, lang)
        SELECT 'home_view', clock_timestamp(), clock_timestamp(), v_sess_1, 'dev_p80_ip_bulk', v_ip_hash, 'customer', '1.0.0', 'web', 'en'
        FROM generate_series(1, 2999);

        v_refused := FALSE;
        BEGIN
            PERFORM public.track_events_secure(
                p_events => jsonb_build_array(
                    jsonb_build_object('event_name', 'home_view', 'session_id', v_sess_1, 'device_hash', 'dev_p80_ip_2')
                )
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%RATE_LIMIT_EXCEEDED%' THEN v_refused := TRUE; END IF;
        END;
        IF NOT v_refused THEN RAISE EXCEPTION 'Expected RATE_LIMIT_EXCEEDED on 3001st IP event'; END IF;

        -- Without Vault pepper: ip_hash is NULL and IP limit is skipped
        DELETE FROM vault.secrets WHERE name = 'ANALYTICS_USER_PEPPER';
        PERFORM public.track_events_secure(
            p_events => jsonb_build_array(
                jsonb_build_object('event_name', 'home_view', 'session_id', v_sess_1, 'device_hash', 'dev_p80_ip_nopepper')
            )
        );
        SELECT ip_hash INTO v_ip_hash
        FROM public.analytics_events
        WHERE device_hash = 'dev_p80_ip_nopepper'
        ORDER BY id DESC
        LIMIT 1;
        IF v_ip_hash IS NOT NULL THEN
            RAISE EXCEPTION 'Expected NULL ip_hash when ANALYTICS_USER_PEPPER is absent, got %', v_ip_hash;
        END IF;

        PERFORM set_config('request.headers', '', TRUE);
        INSERT INTO _p80_results VALUES (6, 'Salted IP hash rate limit (3001st blocked with pepper; NULL + skip without pepper)', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        PERFORM set_config('request.headers', '', TRUE);
        INSERT INTO _p80_results VALUES (6, 'Salted IP hash rate limit (3001st blocked with pepper; NULL + skip without pepper)', FALSE, SQLERRM);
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
