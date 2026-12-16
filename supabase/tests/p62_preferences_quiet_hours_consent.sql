\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P6-2 SQL Test Pack: Delivery Rule (_should_deliver), Quiet Hours,
--                     Marketing Consent, Legacy Mapping & Customer 360
--
-- Authoritative Enum & CHECK Reference (Rule I):
--   user_role_enum                 : CUSTOMER, RESTAURANT_OWNER, RESTAURANT_STAFF, ADMIN, SUPER_ADMIN, SUPPORT, VIEWER
--   notification_channel_enum      : IN_APP, PUSH, SMS, EMAIL
--   notification_delivery_status_enum : PENDING, SUPPRESSED, QUEUED, PROVIDER_ACCEPTED, SENT, PROVIDER_DELIVERED, FAILED_RETRYABLE, FAILED_PERMANENT, EXPIRED, CANCELLED
--   communication_class_enum       : SECURITY, TRANSACTIONAL_CRITICAL, TRANSACTIONAL, OPERATIONAL, REMINDER, SOCIAL, MARKETING
-- ============================================================================

CREATE TEMP TABLE _p62_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_cust_a   UUID := '11111111-6200-6200-8500-000000000001';
    v_staff_b  UUID := '11111111-6200-6200-8500-000000000002';
    v_support  UUID := '11111111-6200-6200-8500-000000000003';
    v_viewer   UUID := '11111111-6200-6200-8500-000000000004';

    v_blocked  BOOLEAN;
    v_deliver  BOOLEAN;
    v_reason   TEXT;
    v_after    TIMESTAMPTZ;
    v_res      JSONB;
    v_del_row  JSONB;
    v_failed   INTEGER := 0;
BEGIN
    -- ========================================================================
    -- 0. Fixtures (Rule H, I & N)
    -- ========================================================================
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_cust_a,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c@p62.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P62 Cust","phone":"+255712620001"}'::jsonb),
            (v_staff_b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 's@p62.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P62 Staff","phone":"+255712620002"}'::jsonb),
            (v_support, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sup@p62.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P62 Support","phone":"+255712620003"}'::jsonb),
            (v_viewer,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'view@p62.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P62 Viewer","phone":"+255712620004"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status, language)
        VALUES
            (v_cust_a,  'c@p62.test',    'P62 Cust',    '+255712620001', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE', 'sw'),
            (v_staff_b, 's@p62.test',    'P62 Staff',   '+255712620002', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE', 'sw'),
            (v_support, 'sup@p62.test',  'P62 Support', '+255712620003', TRUE, 'SUPPORT',          ARRAY['SUPPORT'::public.user_role_enum],          'ACTIVE', 'en'),
            (v_viewer,  'view@p62.test', 'P62 Finance', '+255712620004', TRUE, 'FINANCE',          ARRAY['FINANCE'::public.user_role_enum],          'ACTIVE', 'en')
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
    -- Group 1: _should_deliver & _evaluate_outbox_deliveries are service_role only
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);

        v_blocked := FALSE;
        BEGIN
            PERFORM * FROM public._evaluate_outbox_deliveries(
                p_checks => jsonb_build_array(jsonb_build_object('user_id', v_cust_a, 'channel', 'PUSH', 'event_type', 'ORDER_READY', 'communication_class', 'TRANSACTIONAL'))
            );
        EXCEPTION WHEN OTHERS THEN
            v_blocked := TRUE;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Expected authenticated user to be refused _evaluate_outbox_deliveries'; END IF;

        v_blocked := FALSE;
        BEGIN
            PERFORM * FROM public._should_deliver(
                p_user_id => v_cust_a,
                p_channel => 'PUSH',
                p_event_type => 'ORDER_READY',
                p_class => 'TRANSACTIONAL'
            );
        EXCEPTION WHEN OTHERS THEN
            v_blocked := TRUE;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Expected authenticated user to be refused _should_deliver'; END IF;

        RESET ROLE;
        INSERT INTO _p62_results VALUES (1, 'service_role-only guard on _should_deliver & _evaluate_outbox_deliveries', TRUE, 'all checks passed');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p62_results VALUES (1, 'service_role-only guard on _should_deliver & _evaluate_outbox_deliveries', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 2: Master off blocks customer ORDER_READY push, keeps IN_APP, never blocks RESTAURANT_NEW_PAID_ORDER
    -- ========================================================================
    BEGIN
        -- Positive control before master off
        SELECT deliver, reason INTO v_deliver, v_reason
        FROM public._should_deliver(p_user_id => v_cust_a, p_channel => 'PUSH', p_event_type => 'ORDER_READY', p_class => 'TRANSACTIONAL');
        IF NOT v_deliver THEN RAISE EXCEPTION 'Positive control failed: ORDER_READY push expected TRUE, got % (%)', v_deliver, v_reason; END IF;

        -- Customer turns PUSH master OFF
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        PERFORM public.update_notification_preference_secure(
            p_channel => 'PUSH'::public.notification_channel_enum,
            p_category => 'ALL',
            p_enabled => FALSE
        );

        -- Staff turns PUSH master OFF
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_staff_b, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        PERFORM public.update_notification_preference_secure(
            p_channel => 'PUSH'::public.notification_channel_enum,
            p_category => 'ALL',
            p_enabled => FALSE
        );
        RESET ROLE;

        -- Customer ORDER_READY PUSH -> blocked (MASTER_OFF)
        SELECT deliver, reason INTO v_deliver, v_reason
        FROM public._should_deliver(p_user_id => v_cust_a, p_channel => 'PUSH', p_event_type => 'ORDER_READY', p_class => 'TRANSACTIONAL');
        IF v_deliver OR v_reason <> 'MASTER_OFF' THEN
            RAISE EXCEPTION 'Expected MASTER_OFF for customer ORDER_READY push, got deliver=% reason=%', v_deliver, v_reason;
        END IF;

        -- Customer ORDER_READY IN_APP -> still delivers
        SELECT deliver, reason INTO v_deliver, v_reason
        FROM public._should_deliver(p_user_id => v_cust_a, p_channel => 'IN_APP', p_event_type => 'ORDER_READY', p_class => 'TRANSACTIONAL');
        IF NOT v_deliver THEN RAISE EXCEPTION 'Expected IN_APP to always deliver, got %', v_reason; END IF;

        -- Staff RESTAURANT_NEW_PAID_ORDER PUSH -> always_deliver ignores master off
        SELECT deliver, reason INTO v_deliver, v_reason
        FROM public._should_deliver(p_user_id => v_staff_b, p_channel => 'PUSH', p_event_type => 'RESTAURANT_NEW_PAID_ORDER', p_class => 'TRANSACTIONAL');
        IF NOT v_deliver OR v_reason <> 'ALWAYS_DELIVER' THEN
            RAISE EXCEPTION 'Expected ALWAYS_DELIVER for RESTAURANT_NEW_PAID_ORDER, got deliver=% reason=%', v_deliver, v_reason;
        END IF;

        INSERT INTO _p62_results VALUES (2, 'Master off blocks customer push, keeps IN_APP, never blocks kitchen alert', TRUE, 'all checks passed');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p62_results VALUES (2, 'Master off blocks customer push, keeps IN_APP, never blocks kitchen alert', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 3: Category off blocks REVIEW_RESPONSE_PUBLISHED; old PAYMENT off row ignored
    -- ========================================================================
    BEGIN
        -- Re-enable customer PUSH master
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        PERFORM public.update_notification_preference_secure(
            p_channel => 'PUSH'::public.notification_channel_enum,
            p_category => 'ALL',
            p_enabled => TRUE
        );

        -- Positive control: REVIEW_RESPONSE_PUBLISHED allowed
        RESET ROLE;
        SELECT deliver INTO v_deliver
        FROM public._should_deliver(p_user_id => v_cust_a, p_channel => 'PUSH', p_event_type => 'REVIEW_RESPONSE_PUBLISHED', p_class => 'SOCIAL');
        IF NOT v_deliver THEN RAISE EXCEPTION 'Positive control failed: REVIEW_RESPONSE_PUBLISHED should deliver'; END IF;

        -- Mute REVIEW category + seed legacy PAYMENT = FALSE row
        SET LOCAL ROLE authenticated;
        PERFORM public.update_notification_preference_secure(
            p_channel => 'PUSH'::public.notification_channel_enum,
            p_category => 'REVIEW',
            p_enabled => FALSE
        );
        PERFORM public.update_notification_preference_secure(
            p_channel => 'PUSH'::public.notification_channel_enum,
            p_category => 'PAYMENT',
            p_enabled => FALSE
        );
        RESET ROLE;

        -- REVIEW_RESPONSE_PUBLISHED -> CATEGORY_OFF
        SELECT deliver, reason INTO v_deliver, v_reason
        FROM public._should_deliver(p_user_id => v_cust_a, p_channel => 'PUSH', p_event_type => 'REVIEW_RESPONSE_PUBLISHED', p_class => 'SOCIAL');
        IF v_deliver OR v_reason <> 'CATEGORY_OFF' THEN
            RAISE EXCEPTION 'Expected CATEGORY_OFF for REVIEW_RESPONSE_PUBLISHED, got deliver=% reason=%', v_deliver, v_reason;
        END IF;

        -- PAYMENT_FAILED -> user_can_mute=FALSE ignores old PAYMENT off row
        SELECT deliver, reason INTO v_deliver, v_reason
        FROM public._should_deliver(p_user_id => v_cust_a, p_channel => 'PUSH', p_event_type => 'PAYMENT_FAILED', p_class => 'TRANSACTIONAL');
        IF NOT v_deliver THEN
            RAISE EXCEPTION 'Expected PAYMENT_FAILED to ignore locked PAYMENT off row, got deliver=% reason=%', v_deliver, v_reason;
        END IF;

        INSERT INTO _p62_results VALUES (3, 'Category off blocks mutable category; locked PAYMENT row ignored', TRUE, 'all checks passed');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p62_results VALUES (3, 'Category off blocks mutable category; locked PAYMENT row ignored', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 4: Marketing consent opt-in and withdrawal
    -- ========================================================================
    BEGIN
        -- Without consent -> NO_MARKETING_CONSENT
        SELECT deliver, reason INTO v_deliver, v_reason
        FROM public._should_deliver(
            p_user_id => v_cust_a,
            p_channel => 'PUSH',
            p_event_type => 'PROMOTIONAL_CAMPAIGN',
            p_class => 'MARKETING',
            p_now => '2026-12-16 14:00:00+03'::timestamptz
        );
        IF v_deliver OR v_reason <> 'NO_MARKETING_CONSENT' THEN
            RAISE EXCEPTION 'Expected NO_MARKETING_CONSENT before opt-in, got deliver=% reason=%', v_deliver, v_reason;
        END IF;

        -- Opt in
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        PERFORM public.update_marketing_consent_secure(
            p_channel => 'PUSH'::public.notification_channel_enum,
            p_consented => TRUE,
            p_policy_version => 'v1.0'
        );
        RESET ROLE;

        SELECT deliver, reason INTO v_deliver, v_reason
        FROM public._should_deliver(
            p_user_id => v_cust_a,
            p_channel => 'PUSH',
            p_event_type => 'PROMOTIONAL_CAMPAIGN',
            p_class => 'MARKETING',
            p_now => '2026-12-16 14:00:00+03'::timestamptz
        );
        IF NOT v_deliver THEN
            RAISE EXCEPTION 'Expected PROMOTIONAL_CAMPAIGN to deliver after opt-in, got deliver=% reason=%', v_deliver, v_reason;
        END IF;

        -- Withdraw consent -> NO_MARKETING_CONSENT again
        SET LOCAL ROLE authenticated;
        PERFORM public.update_marketing_consent_secure(
            p_channel => 'PUSH'::public.notification_channel_enum,
            p_consented => FALSE,
            p_policy_version => 'v1.0'
        );
        RESET ROLE;

        SELECT deliver, reason INTO v_deliver, v_reason
        FROM public._should_deliver(
            p_user_id => v_cust_a,
            p_channel => 'PUSH',
            p_event_type => 'PROMOTIONAL_CAMPAIGN',
            p_class => 'MARKETING',
            p_now => '2026-12-16 14:00:00+03'::timestamptz
        );
        IF v_deliver OR v_reason <> 'NO_MARKETING_CONSENT' THEN
            RAISE EXCEPTION 'Expected NO_MARKETING_CONSENT after withdrawal, got deliver=% reason=%', v_deliver, v_reason;
        END IF;

        INSERT INTO _p62_results VALUES (4, 'Marketing consent opt-in & withdrawal', TRUE, 'all checks passed');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p62_results VALUES (4, 'Marketing consent opt-in & withdrawal', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 5: Quiet hours defer PROMOTIONAL_CAMPAIGN at 23:00 EAT until 07:00 EAT; ORDER_READY & RESERVATION_REMINDER deliver immediately
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        PERFORM public.update_marketing_consent_secure(
            p_channel => 'PUSH'::public.notification_channel_enum,
            p_consented => TRUE,
            p_policy_version => 'v1.0'
        );
        PERFORM public.update_notification_preference_secure(
            p_channel => 'PUSH'::public.notification_channel_enum,
            p_category => 'ALL',
            p_enabled => TRUE,
            p_quiet_hours_enabled => TRUE,
            p_quiet_hours_start => '22:00:00'::TIME,
            p_quiet_hours_end => '07:00:00'::TIME
        );
        RESET ROLE;

        -- 23:00 EAT: PROMOTIONAL_CAMPAIGN -> QUIET_HOURS, deliver_after = 2026-12-17 07:00:00+03
        SELECT deliver, reason, deliver_after INTO v_deliver, v_reason, v_after
        FROM public._should_deliver(
            p_user_id => v_cust_a,
            p_channel => 'PUSH',
            p_event_type => 'PROMOTIONAL_CAMPAIGN',
            p_class => 'MARKETING',
            p_now => '2026-12-16 23:00:00+03'::timestamptz
        );
        IF v_deliver OR v_reason <> 'QUIET_HOURS' OR v_after <> '2026-12-17 07:00:00+03'::timestamptz THEN
            RAISE EXCEPTION 'Expected QUIET_HOURS until 07:00 EAT, got deliver=% reason=% after=%', v_deliver, v_reason, v_after;
        END IF;

        -- 23:00 EAT: ORDER_READY -> delivers immediately
        SELECT deliver INTO v_deliver
        FROM public._should_deliver(
            p_user_id => v_cust_a,
            p_channel => 'PUSH',
            p_event_type => 'ORDER_READY',
            p_class => 'TRANSACTIONAL',
            p_now => '2026-12-16 23:00:00+03'::timestamptz
        );
        IF NOT v_deliver THEN RAISE EXCEPTION 'ORDER_READY at 23:00 EAT must NOT be delayed'; END IF;

        -- 23:00 EAT: RESERVATION_REMINDER -> delivers immediately (time-bound)
        SELECT deliver INTO v_deliver
        FROM public._should_deliver(
            p_user_id => v_cust_a,
            p_channel => 'PUSH',
            p_event_type => 'RESERVATION_REMINDER',
            p_class => 'REMINDER',
            p_now => '2026-12-16 23:00:00+03'::timestamptz
        );
        IF NOT v_deliver THEN RAISE EXCEPTION 'RESERVATION_REMINDER at 23:00 EAT must NOT be delayed'; END IF;

        -- 07:05 EAT next morning: PROMOTIONAL_CAMPAIGN -> delivers
        SELECT deliver INTO v_deliver
        FROM public._should_deliver(
            p_user_id => v_cust_a,
            p_channel => 'PUSH',
            p_event_type => 'PROMOTIONAL_CAMPAIGN',
            p_class => 'MARKETING',
            p_now => '2026-12-17 07:05:00+03'::timestamptz
        );
        IF NOT v_deliver THEN RAISE EXCEPTION 'PROMOTIONAL_CAMPAIGN at 07:05 EAT should deliver'; END IF;

        INSERT INTO _p62_results VALUES (5, 'Quiet hours defer promo 23:00->07:00 EAT; ORDER_READY & RESERVATION_REMINDER immediate', TRUE, 'all checks passed');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p62_results VALUES (5, 'Quiet hours defer promo 23:00->07:00 EAT; ORDER_READY & RESERVATION_REMINDER immediate', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 6: Customer 360 returns switches + last 10 deliveries without recipient_address
    -- ========================================================================
    BEGIN
        INSERT INTO public.notification_deliveries (
            user_id, channel, recipient_address, provider, status, idempotency_key, error_code
        ) VALUES (
            v_cust_a, 'PUSH', 'ExponentPushToken[secret_p62]', 'PREFERENCE_GUARD', 'SUPPRESSED', 'p62_del_001', 'MASTER_OFF'
        );

        -- FINANCE refused (FINANCE has no support.view; VIEWER does, per the P5-1 matrix)
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_viewer, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.get_admin_customer_360(p_user_id => v_cust_a);
        EXCEPTION WHEN OTHERS THEN
            v_blocked := (SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%');
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Expected FINANCE (no support.view) to be refused get_admin_customer_360'; END IF;

        -- SUPPORT with aal2 succeeds
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_res := public.get_admin_customer_360(p_user_id => v_cust_a);
        RESET ROLE;

        IF jsonb_array_length(v_res->'notification_preferences') = 0 THEN
            RAISE EXCEPTION 'Expected notification_preferences in Customer 360';
        END IF;
        IF jsonb_array_length(v_res->'marketing_consents') = 0 THEN
            RAISE EXCEPTION 'Expected marketing_consents in Customer 360';
        END IF;
        IF jsonb_array_length(v_res->'notification_deliveries') = 0 THEN
            RAISE EXCEPTION 'Expected notification_deliveries in Customer 360';
        END IF;

        v_del_row := (v_res->'notification_deliveries')->0;
        IF v_del_row ? 'recipient_address' THEN
            RAISE EXCEPTION 'Customer 360 must NEVER expose recipient_address in notification_deliveries';
        END IF;
        IF v_del_row->>'reason' <> 'MASTER_OFF' OR v_del_row->>'status' <> 'SUPPRESSED' THEN
            RAISE EXCEPTION 'Unexpected delivery row in Customer 360: %', v_del_row;
        END IF;

        INSERT INTO _p62_results VALUES (6, 'Customer 360 notification switches & last 10 deliveries (no recipient_address)', TRUE, 'all checks passed');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p62_results VALUES (6, 'Customer 360 notification switches & last 10 deliveries (no recipient_address)', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Print summary and fail if any group failed
    -- ========================================================================
    FOR v_failed IN
        SELECT COUNT(*) FROM _p62_results WHERE NOT passed
    LOOP
        NULL;
    END LOOP;

    DECLARE r RECORD;
    BEGIN
        FOR r IN SELECT * FROM _p62_results ORDER BY grp LOOP
            IF r.passed THEN
                RAISE NOTICE 'PASS [%]: % — %', r.grp, r.name, r.detail;
            ELSE
                RAISE NOTICE 'FAIL [%]: % — %', r.grp, r.name, r.detail;
            END IF;
        END LOOP;
    END;

    SELECT COUNT(*) INTO v_failed FROM _p62_results WHERE NOT passed;
    IF v_failed > 0 THEN
        RAISE EXCEPTION '% group(s) failed in p62_preferences_quiet_hours_consent.sql', v_failed;
    END IF;
END $$;

ROLLBACK;
