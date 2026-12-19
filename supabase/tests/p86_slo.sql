-- ============================================================================
-- P8-6 SQL Test Pack: SLO Targets, slo_status RPC, Burn Alerts & Dedupe
-- ============================================================================

BEGIN;

CREATE TEMP TABLE _p86_results (
    grp    INTEGER,
    name   TEXT,
    passed BOOLEAN,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_cust     UUID := '11111111-8600-8600-8600-000000000001';
    v_ops      UUID := '11111111-8600-8600-8600-000000000002';
    v_fin      UUID := '11111111-8600-8600-8600-000000000003';
    v_owner    UUID := '11111111-8600-8600-8600-000000000004';
    v_rest     VARCHAR(80) := 'rest_p86_slo';
    v_branch   UUID := '22222222-8600-8600-8600-000000000001';
    v_now      TIMESTAMPTZ := clock_timestamp();
    v_lunch    TIMESTAMPTZ := (date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') + INTERVAL '12 hours') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_res      JSONB;
    v_t        JSONB;
    v_cnt      INTEGER;
    v_i        INTEGER;
    v_ord_id   VARCHAR(80);
    v_pay_id   VARCHAR(80);
    v_out_id   VARCHAR(80);
    v_refused  BOOLEAN;
    v_rec      RECORD;
    v_failed   INTEGER := 0;
BEGIN
    IF v_lunch > v_now THEN
        v_lunch := v_lunch - INTERVAL '1 day';
    END IF;

    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    VALUES
        (v_cust,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust@p86.test',  'x', v_now, v_now, v_now, '{}'::jsonb, '{"full_name":"P86 Cust","phone":"+255712860001"}'::jsonb),
        (v_ops,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ops@p86.test',   'x', v_now, v_now, v_now, '{}'::jsonb, '{"full_name":"P86 Ops","phone":"+255712860002"}'::jsonb),
        (v_fin,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fin@p86.test',   'x', v_now, v_now, v_now, '{}'::jsonb, '{"full_name":"P86 Fin","phone":"+255712860003"}'::jsonb),
        (v_owner, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p86.test', 'x', v_now, v_now, v_now, '{}'::jsonb, '{"full_name":"P86 Owner","phone":"+255712860004"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
    VALUES
        (v_cust,  'cust@p86.test',  'P86 Cust',  '+255712860001', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
        (v_ops,   'ops@p86.test',   'P86 Ops',   '+255712860002', TRUE, 'OPERATIONS',       ARRAY['OPERATIONS'::public.user_role_enum],       'ACTIVE'),
        (v_fin,   'fin@p86.test',   'P86 Fin',   '+255712860003', TRUE, 'FINANCE',          ARRAY['FINANCE'::public.user_role_enum],          'ACTIVE'),
        (v_owner, 'owner@p86.test', 'P86 Owner', '+255712860004', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE')
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name, email = EXCLUDED.email, phone = EXCLUDED.phone,
        is_phone_verified = EXCLUDED.is_phone_verified, role = EXCLUDED.role, roles = EXCLUDED.roles, status = 'ACTIVE';

    INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified)
    VALUES (v_rest, 'P86 Kitchen', 'p86-kitchen', 'Swahili', 'Mikocheni', v_owner, TRUE, TRUE, TRUE)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.restaurant_branches (id, restaurant_id, name, address, phone, is_active, operational_mode)
    VALUES (v_branch, v_rest, 'P86 Main', 'Mikocheni', '+255712860010', TRUE, 'OPEN')
    ON CONFLICT (id) DO NOTHING;

    -- Group 1: RBAC (anon/FINANCE refused, OPERATIONS allowed)
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::TEXT, TRUE);
        v_refused := FALSE;
        BEGIN
            PERFORM public.slo_status('30d');
        EXCEPTION WHEN OTHERS THEN
            v_refused := TRUE;
        END;
        IF NOT v_refused THEN RAISE EXCEPTION 'Expected anon to be refused slo_status'; END IF;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_fin::TEXT, 'role', 'authenticated', 'aal', 'aal2')::TEXT, TRUE);
        v_refused := FALSE;
        BEGIN
            PERFORM public.slo_status('30d');
        EXCEPTION WHEN OTHERS THEN
            v_refused := TRUE;
        END;
        IF NOT v_refused THEN RAISE EXCEPTION 'Expected FINANCE (no ops.view) to be refused slo_status'; END IF;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops::TEXT, 'role', 'authenticated', 'aal', 'aal2')::TEXT, TRUE);
        v_res := public.slo_status('30d');
        IF jsonb_array_length(v_res->'targets') <> 7 THEN
            RAISE EXCEPTION 'Expected 7 SLO targets, got %', jsonb_array_length(v_res->'targets');
        END IF;

        INSERT INTO _p86_results VALUES (1, 'RBAC (anon/FINANCE refused; OPERATIONS allowed; 7 targets)', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p86_results VALUES (1, 'RBAC (anon/FINANCE refused; OPERATIONS allowed; 7 targets)', FALSE, SQLERRM);
    END;

    -- Group 2: Exact seeded outcomes for all 7 targets + healthy positive control (0 alerts)
    BEGIN
        DELETE FROM public.notifications WHERE type = 'ADMIN_SLO_BURN';
        DELETE FROM public.slo_external_metrics;

        -- Seed 10 orders: 9 created from 10 submits -> 90%? Wait, for healthy window let's seed 10/10 = 100%, lunch accept = 2.0 min, payment = 10s, push = 5s, LCP = 1.8s
        FOR v_i IN 1..10 LOOP
            v_ord_id := 'ord_p86_ok_' || v_i;
            INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, status, payment_status, subtotal_tzs, service_fee_tzs, delivery_fee_tzs, total_tzs, idempotency_key, created_at, accepted_at)
            VALUES (v_ord_id, 'MLO-P86-' || v_i, v_cust, v_rest, v_branch, 'ACCEPTED', 'SUCCESS', 10000, 450, 0, 10450, 'idem_p86_ok_' || v_i, v_lunch, v_lunch + INTERVAL '2 minutes');

            INSERT INTO public.analytics_events (event_name, occurred_at, session_id, device_hash, app_variant, app_version, platform, lang, props)
            VALUES ('order_submit', v_now - INTERVAL '10 minutes', gen_random_uuid(), 'dev_p86', 'customer', '1.0.0', 'web', 'en', jsonb_build_object('idempotency_key', 'idem_p86_ok_' || v_i));

            v_pay_id := 'pay_p86_ok_' || v_i;
            INSERT INTO public.payments (id, order_id, user_id, restaurant_id, amount_tzs, platform_commission_tzs, net_restaurant_payout_tzs, payment_method, method_code, payment_type, phone_number, merchant_reference, provider, status, webhook_verified, paid_at, confirmed_at)
            VALUES (v_pay_id, v_ord_id, v_cust, v_rest, 10450, 500, 9950, 'M_PESA', 'MPESA', 'ORDER_FULL', '+255712860001', 'REF-P86-' || v_i, 'SANDBOX', 'SUCCESS', TRUE, v_now - INTERVAL '20 minutes', v_now - INTERVAL '19 minutes 50 seconds');

            v_out_id := 'nevt_p86_ok_' || v_i;
            INSERT INTO public.notification_event_outbox (id, event_type, aggregate_type, aggregate_id, idempotency_key, processing_status, created_at)
            VALUES (v_out_id, 'ORDER_ACCEPTED', 'ORDER', v_ord_id, 'out_p86_ok_' || v_i, 'PROCESSED', v_now - INTERVAL '15 minutes');

            INSERT INTO public.notification_deliveries (id, outbox_event_id, user_id, channel, recipient_address, provider, status, idempotency_key, last_attempt_at, created_at)
            VALUES ('ndel_p86_ok_' || v_i, v_out_id, v_cust, 'PUSH', 'ExponentPushToken[p86]', 'expo', 'PROVIDER_ACCEPTED', 'ndel_p86_ok_' || v_i, v_now - INTERVAL '14 minutes 55 seconds', v_now - INTERVAL '15 minutes');

            INSERT INTO public.analytics_events (event_name, occurred_at, session_id, device_hash, app_variant, app_version, platform, lang, props)
            VALUES ('web_vital', v_now - INTERVAL '10 minutes', gen_random_uuid(), 'dev_p86', 'customer', '1.0.0', 'web', 'en', '{"name":"LCP","value":1800}'::jsonb);
        END LOOP;

        INSERT INTO public.slo_external_metrics (metric_key, window_label, value, sample_count, bad_count)
        VALUES
            ('crash_free_sessions', '30d', 99.95, 2000, 1),
            ('crash_free_sessions', '1h',  99.95, 200,  0),
            ('edge_5xx_rate',       '30d', 0.10,  2000, 2),
            ('edge_5xx_rate',       '1h',  0.10,  200,  0);

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops::TEXT, 'role', 'authenticated', 'aal', 'aal2')::TEXT, TRUE);
        v_res := public.slo_status('30d');

        FOR v_t IN SELECT * FROM jsonb_array_elements(v_res->'targets') LOOP
            IF v_t->>'status' <> 'green' THEN
                RAISE EXCEPTION 'Expected green for % in healthy window, got %', v_t->>'slo_key', v_t;
            END IF;
        END LOOP;

        -- Healthy window burn check -> 0 ADMIN_SLO_BURN alerts
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}'::TEXT, TRUE);
        PERFORM public.check_slo_burn_alerts_job();
        SELECT COUNT(*)::INTEGER INTO v_cnt FROM public.notifications WHERE type = 'ADMIN_SLO_BURN';
        IF v_cnt <> 0 THEN
            RAISE EXCEPTION 'Expected 0 ADMIN_SLO_BURN alerts in healthy window, got %', v_cnt;
        END IF;

        INSERT INTO _p86_results VALUES (2, 'Exact seeded outcomes (7 green) + healthy window fires 0 burn alerts', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p86_results VALUES (2, 'Exact seeded outcomes (7 green) + healthy window fires 0 burn alerts', FALSE, SQLERRM);
    END;

    -- Group 3: Fast burn (1h @ 14x) fires 1 alert; 2nd run in same hour fires 0
    BEGIN
        -- Seed 10 failed order_submits in last 1h (50% fail rate >> 14 * 0.5% = 7%)
        FOR v_i IN 1..10 LOOP
            INSERT INTO public.analytics_events (event_name, occurred_at, session_id, device_hash, app_variant, app_version, platform, lang, props)
            VALUES ('order_submit', v_now - INTERVAL '5 minutes', gen_random_uuid(), 'dev_p86', 'customer', '1.0.0', 'web', 'en', jsonb_build_object('idempotency_key', 'idem_p86_fail_' || v_i));
        END LOOP;

        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}'::TEXT, TRUE);
        PERFORM public.check_slo_burn_alerts_job();

        SELECT COUNT(*)::INTEGER INTO v_cnt
        FROM public.notifications
        WHERE type = 'ADMIN_SLO_BURN' AND user_id = v_ops;
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'Expected 1 ADMIN_SLO_BURN alert for ops user on fast burn, got %', v_cnt;
        END IF;

        -- Second run in same hour -> still 1 (deduped)
        PERFORM public.check_slo_burn_alerts_job();
        SELECT COUNT(*)::INTEGER INTO v_cnt
        FROM public.notifications
        WHERE type = 'ADMIN_SLO_BURN' AND user_id = v_ops;
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'Expected still 1 ADMIN_SLO_BURN alert after 2nd run in same hour, got %', v_cnt;
        END IF;

        INSERT INTO _p86_results VALUES (3, 'Fast burn (1h @ 14x) fires 1 alert and dedupes 2nd run in same hour', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p86_results VALUES (3, 'Fast burn (1h @ 14x) fires 1 alert and dedupes 2nd run in same hour', FALSE, SQLERRM);
    END;

    FOR v_rec IN SELECT * FROM _p86_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: %', v_rec.grp, v_rec.name;
        ELSE
            v_failed := v_failed + 1;
            RAISE NOTICE 'FAIL [%]: % -- %', v_rec.grp, v_rec.name, v_rec.detail;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P8-6 SQL tests failed: % group(s)', v_failed;
    END IF;
END $$;

ROLLBACK;
