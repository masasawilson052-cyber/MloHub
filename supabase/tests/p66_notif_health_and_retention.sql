\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P6-5 SQL Test Pack: Notification Health, Backlog Alert, PDPC Retention,
--                     and Profile Trigram Indexes
--
-- Authoritative Enum & CHECK Reference (Rule I):
--   user_role_enum                    : CUSTOMER, FINANCE, OPERATIONS, VIEWER, SUPER_ADMIN
--   notification_channel_enum         : IN_APP, PUSH, SMS, EMAIL
--   notification_category_enum        : ORDER, PAYMENT, SYSTEM, RESTAURANT, QUOTE
--   notification_delivery_status_enum : PENDING, SUPPRESSED, QUEUED, PROVIDER_ACCEPTED, SENT, PROVIDER_DELIVERED
--   notification_event_outbox.processing_status : CHECK (processing_status IN ('PENDING','PROCESSING','PROCESSED','FAILED','DEAD_LETTER'))
-- ============================================================================

CREATE TEMP TABLE _p66_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_cust     UUID := '11111111-6600-6600-8500-000000000001';
    v_ops      UUID := '11111111-6600-6600-8500-000000000002';
    v_finance  UUID := '11111111-6600-6600-8500-000000000003';
    v_blocked  BOOLEAN;
    v_res      JSONB;
    v_cnt      INTEGER;
    v_out_ref  VARCHAR(80);
    v_arch_at  TIMESTAMPTZ;
    v_failed   INTEGER := 0;
BEGIN
    -- ========================================================================
    -- 0. Fixtures (Rule H, I & N)
    -- ========================================================================
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_cust,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c@p66.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P66 Cust","phone":"+255712660001"}'::jsonb),
            (v_ops,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ops@p66.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P66 Ops","phone":"+255712660002"}'::jsonb),
            (v_finance, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fin@p66.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P66 Fin","phone":"+255712660003"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status, language)
        VALUES
            (v_cust,    'c@p66.test',   'P66 Cust', '+255712660001', TRUE, 'CUSTOMER',   ARRAY['CUSTOMER'::public.user_role_enum],   'ACTIVE', 'sw'),
            (v_ops,     'ops@p66.test', 'P66 Ops',  '+255712660002', TRUE, 'OPERATIONS', ARRAY['OPERATIONS'::public.user_role_enum], 'ACTIVE', 'en'),
            (v_finance, 'fin@p66.test', 'P66 Fin',  '+255712660003', TRUE, 'FINANCE',    ARRAY['FINANCE'::public.user_role_enum],    'ACTIVE', 'en')
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            email = EXCLUDED.email,
            phone = EXCLUDED.phone,
            is_phone_verified = EXCLUDED.is_phone_verified,
            role = EXCLUDED.role,
            roles = EXCLUDED.roles,
            status = 'ACTIVE',
            language = EXCLUDED.language;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- ========================================================================
    -- Group 1: get_notification_health_metrics_secure RBAC & metrics
    -- ========================================================================
    BEGIN
        INSERT INTO public.sms_logs (id, recipient, template_id, provider, status, cost_tzs, created_at)
        VALUES ('sms_p66_1', '+255712660001', 'ORDER_READY', 'BEEM', 'SENT', 35.00, now())
        ON CONFLICT (id) DO NOTHING;

        -- FINANCE (no ops.view) refused
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_finance, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.get_notification_health_metrics_secure();
        EXCEPTION WHEN OTHERS THEN
            v_blocked := (SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%');
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Expected FINANCE to be refused get_notification_health_metrics_secure'; END IF;

        -- OPERATIONS (has ops.view) succeeds
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.get_notification_health_metrics_secure();
        RESET ROLE;

        IF (v_res->>'sms_sent_today')::INTEGER < 1 OR (v_res->>'sms_cost_today_tzs')::NUMERIC < 35 THEN
            RAISE EXCEPTION 'Expected sms_sent_today >= 1 and cost >= 35, got %', v_res;
        END IF;

        INSERT INTO _p66_results VALUES (1, 'get_notification_health_metrics_secure RBAC & SMS cost/metrics', TRUE, 'all checks passed');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p66_results VALUES (1, 'get_notification_health_metrics_secure RBAC & SMS cost/metrics', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 2: ADMIN_NOTIFICATION_BACKLOG alert fires when oldest pending > 2m, max once/hour
    -- ========================================================================
    BEGIN
        INSERT INTO public.notification_event_outbox (
            id, event_type, aggregate_type, aggregate_id, payload, idempotency_key, processing_status, created_at
        ) VALUES (
            'nevt_p66_old', 'ORDER_READY', 'ORDER', 'ord_p66', '{}'::jsonb, 'p66:old', 'PENDING', now() - INTERVAL '3 minutes'
        );

        v_res := public.check_notification_backlog_alert_job();
        IF (v_res->>'oldest_pending_age_seconds')::INTEGER < 120 OR (v_res->>'alert_emitted')::INTEGER < 1 THEN
            RAISE EXCEPTION 'Expected backlog alert emitted, got %', v_res;
        END IF;

        -- Second call in the same hour is deduped (0 new rows)
        v_res := public.check_notification_backlog_alert_job();
        IF (v_res->>'alert_emitted')::INTEGER <> 0 THEN
            RAISE EXCEPTION 'Expected hourly dedupe on second backlog check, got %', v_res;
        END IF;

        DELETE FROM public.notification_event_outbox WHERE id = 'nevt_p66_old';
        INSERT INTO _p66_results VALUES (2, 'ADMIN_NOTIFICATION_BACKLOG fires > 2m and dedupes hourly', TRUE, 'all checks passed');
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p66_results VALUES (2, 'ADMIN_NOTIFICATION_BACKLOG fires > 2m and dedupes hourly', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 3: PDPC Retention (45d delivery survives 30d outbox delete; 91d deleted; 90d DEAD_LETTER; 180d archive)
    -- ========================================================================
    BEGIN
        -- 45-day PROCESSED outbox + 45-day delivery (outbox deleted, delivery survives with outbox_event_id = NULL)
        INSERT INTO public.notification_event_outbox (
            id, event_type, aggregate_type, aggregate_id, payload, idempotency_key, processing_status, created_at, processed_at
        ) VALUES
            ('nevt_p66_45d', 'ORDER_READY', 'ORDER', 'ord_p66_1', '{}'::jsonb, 'p66:45d', 'PROCESSED', now() - INTERVAL '45 days', now() - INTERVAL '45 days'),
            ('nevt_p66_29d', 'ORDER_READY', 'ORDER', 'ord_p66_2', '{}'::jsonb, 'p66:29d', 'PROCESSED', now() - INTERVAL '29 days', now() - INTERVAL '29 days'),
            ('nevt_p66_dl91', 'ORDER_READY', 'ORDER', 'ord_p66_3', '{}'::jsonb, 'p66:dl91', 'DEAD_LETTER', now() - INTERVAL '91 days', NULL),
            ('nevt_p66_dl89', 'ORDER_READY', 'ORDER', 'ord_p66_4', '{}'::jsonb, 'p66:dl89', 'DEAD_LETTER', now() - INTERVAL '89 days', NULL);

        INSERT INTO public.notification_deliveries (
            id, outbox_event_id, user_id, channel, recipient_address, provider, status, idempotency_key, created_at
        ) VALUES
            ('ndel_p66_45d', 'nevt_p66_45d', v_cust, 'PUSH', 'tok_1', 'EXPO', 'PROVIDER_ACCEPTED', 'p66:del:45d', now() - INTERVAL '45 days'),
            ('ndel_p66_91d', 'nevt_p66_45d', v_cust, 'PUSH', 'tok_1', 'EXPO', 'PROVIDER_ACCEPTED', 'p66:del:91d', now() - INTERVAL '91 days');

        INSERT INTO public.notifications (
            id, user_id, type, category, title_en, title_sw, message_en, message_sw, created_at, archived_at
        ) VALUES
            ('notif_p66_181d', v_cust, 'ORDER_READY', 'ORDER', 't', 't', 'm', 'm', now() - INTERVAL '181 days', NULL),
            ('notif_p66_179d', v_cust, 'ORDER_READY', 'ORDER', 't', 't', 'm', 'm', now() - INTERVAL '179 days', NULL);

        v_res := public.cleanup_notification_data_job(p_now => now());

        -- 45d outbox deleted, 29d outbox survives
        SELECT COUNT(*) INTO v_cnt FROM public.notification_event_outbox WHERE id = 'nevt_p66_45d';
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'Expected 45d PROCESSED outbox to be deleted'; END IF;
        SELECT COUNT(*) INTO v_cnt FROM public.notification_event_outbox WHERE id = 'nevt_p66_29d';
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Positive control: 29d PROCESSED outbox must survive'; END IF;

        -- 45d delivery survives with outbox_event_id = NULL; 91d delivery deleted
        SELECT outbox_event_id INTO v_out_ref FROM public.notification_deliveries WHERE id = 'ndel_p66_45d';
        IF NOT FOUND OR v_out_ref IS NOT NULL THEN
            RAISE EXCEPTION 'Expected 45d delivery to survive with outbox_event_id = NULL, got %', v_out_ref;
        END IF;
        SELECT COUNT(*) INTO v_cnt FROM public.notification_deliveries WHERE id = 'ndel_p66_91d';
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'Expected 91d delivery to be deleted'; END IF;

        -- 91d DEAD_LETTER deleted, 89d DEAD_LETTER survives
        SELECT COUNT(*) INTO v_cnt FROM public.notification_event_outbox WHERE id = 'nevt_p66_dl91';
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'Expected 91d DEAD_LETTER to be deleted'; END IF;
        SELECT COUNT(*) INTO v_cnt FROM public.notification_event_outbox WHERE id = 'nevt_p66_dl89';
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Positive control: 89d DEAD_LETTER must survive'; END IF;

        -- 181d notification archived, 179d untouched
        SELECT archived_at INTO v_arch_at FROM public.notifications WHERE id = 'notif_p66_181d';
        IF v_arch_at IS NULL THEN RAISE EXCEPTION 'Expected 181d notification to be archived'; END IF;
        SELECT archived_at INTO v_arch_at FROM public.notifications WHERE id = 'notif_p66_179d';
        IF v_arch_at IS NOT NULL THEN RAISE EXCEPTION 'Positive control: 179d notification must not be archived'; END IF;

        INSERT INTO _p66_results VALUES (3, 'PDPC retention preserves 45d deliveries (SET NULL) & cleans 30d/90d/180d', TRUE, 'all checks passed');
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p66_results VALUES (3, 'PDPC retention preserves 45d deliveries (SET NULL) & cleans 30d/90d/180d', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 4: Profile GIN trigram indexes exist
    -- ========================================================================
    BEGIN
        SELECT COUNT(*) INTO v_cnt
        FROM pg_indexes
        WHERE schemaname = 'public'
          AND tablename = 'profiles'
          AND indexname IN ('idx_profiles_full_name_trgm', 'idx_profiles_email_trgm');
        IF v_cnt <> 2 THEN
            RAISE EXCEPTION 'Expected both profile trigram indexes, found %', v_cnt;
        END IF;
        INSERT INTO _p66_results VALUES (4, 'profiles full_name & email GIN trigram indexes present', TRUE, 'all checks passed');
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p66_results VALUES (4, 'profiles full_name & email GIN trigram indexes present', FALSE, SQLERRM);
    END;

    DECLARE r RECORD;
    BEGIN
        FOR r IN SELECT * FROM _p66_results ORDER BY grp LOOP
            IF r.passed THEN
                RAISE NOTICE 'PASS [%]: % — %', r.grp, r.name, r.detail;
            ELSE
                RAISE NOTICE 'FAIL [%]: % — %', r.grp, r.name, r.detail;
            END IF;
        END LOOP;
    END;

    SELECT COUNT(*) INTO v_failed FROM _p66_results WHERE NOT passed;
    IF v_failed > 0 THEN
        RAISE EXCEPTION '% group(s) failed in p66_notif_health_and_retention.sql', v_failed;
    END IF;
END $$;

ROLLBACK;
