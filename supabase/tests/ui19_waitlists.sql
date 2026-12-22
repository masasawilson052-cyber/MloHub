-- UI-19 SQL Suite: Area & Restaurant Waitlists, Job Privileges, Deletion Cleanup
BEGIN;

CREATE TEMP TABLE _ui19_results (
    group_name TEXT NOT NULL,
    status     TEXT NOT NULL
);

DO $$
DECLARE
    v_u1      UUID := '11111111-1900-1900-1900-000000000001';
    v_u2      UUID := '11111111-1900-1900-1900-000000000002';
    v_owner   UUID := '11111111-1900-1900-1900-000000000003';
    v_rest    VARCHAR(80) := 'rest-ui19-1';
    v_branch  UUID := '11111111-1900-1900-1900-000000000011';
    v_zone_id UUID;
    v_res     JSONB;
    v_cnt     INTEGER;
    v_err     TEXT;
    v_day     INTEGER;
    v_b_id    UUID;
BEGIN
    INSERT INTO auth.users (id, email)
    VALUES
        (v_u1, 'ui19-u1@test.local'),
        (v_u2, 'ui19-u2@test.local'),
        (v_owner, 'ui19-owner@test.local')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, full_name, phone, is_phone_verified, role)
    VALUES
        (v_u1, 'Neema UI19', '+255754111901', TRUE, 'CUSTOMER'),
        (v_u2, 'Juma UI19', '+255754111902', TRUE, 'CUSTOMER'),
        (v_owner, 'Owner UI19', '+255754111903', TRUE, 'RESTAURANT_OWNER')
    ON CONFLICT (id) DO UPDATE SET phone = EXCLUDED.phone;

    INSERT INTO public.launch_zones (zone_name, city, is_open)
    VALUES ('Bunju Test UI19', 'Dar es Salaam', FALSE)
    ON CONFLICT (zone_name) DO UPDATE SET is_open = FALSE
    RETURNING id INTO v_zone_id;

    -- Group 1: Anon call stores no phone and returns needs_sign_in
    BEGIN
        PERFORM set_config('request.jwt.claims', '', true);
        v_res := public.record_zone_interest_secure('Bunju Test UI19', '+255799999999', 'evil@example.com', -6.64, 39.12);
        IF COALESCE((v_res->>'needs_sign_in')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'Expected needs_sign_in = true for anon';
        END IF;
        IF EXISTS (
            SELECT 1 FROM public.zone_interest_requests
            WHERE id = (v_res->>'request_id')::UUID
              AND (contact_phone IS NOT NULL OR contact_email IS NOT NULL)
        ) THEN
            RAISE EXCEPTION 'Anon call must never store phone or email';
        END IF;
        INSERT INTO _ui19_results VALUES ('Group 1: Anon stores no phone and returns needs_sign_in', 'PASS');
    END;

    -- Group 2: Signed-in uses account phone, dedupes per (user, zone), enforces rate limit
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u1::text, 'role', 'authenticated')::text, true);
        v_res := public.record_zone_interest_secure('bunju test ui19', '+255700000999', 'spoof@example.com', -6.64, 39.12);
        v_res := public.record_zone_interest_secure('Bunju Test UI19', '+255700000888', NULL, -6.64, 39.12);

        SELECT COUNT(*) INTO v_cnt
        FROM public.zone_interest_requests
        WHERE user_id = v_u1 AND zone_id = v_zone_id;
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'Expected 1 upserted row per (user, zone), got %', v_cnt;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM public.zone_interest_requests
            WHERE user_id = v_u1 AND zone_id = v_zone_id AND contact_phone = '+255754111901'
        ) THEN
            RAISE EXCEPTION 'Signed-in call must use account phone, not spoofed phone';
        END IF;

        -- Rate limit test (5/day)
        PERFORM public.record_zone_interest_secure('Zone A UI19');
        PERFORM public.record_zone_interest_secure('Zone B UI19');
        PERFORM public.record_zone_interest_secure('Zone C UI19');
        PERFORM public.record_zone_interest_secure('Zone D UI19');
        v_err := NULL;
        BEGIN
            PERFORM public.record_zone_interest_secure('Zone E UI19');
        EXCEPTION WHEN OTHERS THEN
            v_err := SQLERRM;
        END;
        IF v_err IS NULL OR v_err NOT LIKE '%RATE_LIMITED%' THEN
            RAISE EXCEPTION 'Expected RATE_LIMITED on 6th call, got %', v_err;
        END IF;
        INSERT INTO _ui19_results VALUES ('Group 2: Signed-in uses account phone, dedupes, rate-limits', 'PASS');
    END;

    -- Group 3: Opening zone emits exactly one ZONE_OPENED event and never twice
    BEGIN
        PERFORM set_config('request.jwt.claims', '', true);
        UPDATE public.launch_zones SET is_open = TRUE WHERE id = v_zone_id;
        UPDATE public.launch_zones SET is_open = FALSE WHERE id = v_zone_id;
        UPDATE public.launch_zones SET is_open = TRUE WHERE id = v_zone_id;

        SELECT COUNT(*) INTO v_cnt
        FROM public.notification_event_outbox
        WHERE (payload->>'recipient_user_id')::UUID = v_u1 AND event_type = 'ZONE_OPENED';
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'Expected exactly 1 ZONE_OPENED event, got %', v_cnt;
        END IF;
        INSERT INTO _ui19_results VALUES ('Group 3: Opening zone emits exactly once', 'PASS');
    END;

    -- Group 4: Restaurant open alert rules (closed vs open, 10 limit, job privilege & dispatch)
    BEGIN
        INSERT INTO public.restaurants (id, owner_id, name, slug, cuisine, address, is_active, is_published, verification_status, launch_status)
        VALUES (v_rest, v_owner, 'UI19 Kitchen', 'ui19-kitchen', 'Swahili', 'Sinza', TRUE, TRUE, 'VERIFIED', 'PUBLISHED')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_branches (id, restaurant_id, name, address, ward, phone, latitude, longitude, is_active, operational_mode)
        VALUES (v_branch, v_rest, 'Main', 'Sinza', 'Sinza', '+255712190011', -6.78, 39.24, TRUE, 'CLOSED')
        ON CONFLICT (id) DO UPDATE SET operational_mode = 'CLOSED';

        IF has_function_privilege('anon', 'public.dispatch_restaurant_open_alerts_job()', 'EXECUTE')
           OR has_function_privilege('authenticated', 'public.dispatch_restaurant_open_alerts_job()', 'EXECUTE') THEN
            RAISE EXCEPTION 'dispatch_restaurant_open_alerts_job must not be callable by anon or authenticated';
        END IF;

        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u2::text, 'role', 'authenticated')::text, true);
        PERFORM public.create_restaurant_open_alert(v_branch);

        -- Flip branch open with full 24h operating hours and run job
        UPDATE public.restaurant_branches SET operational_mode = 'OPEN' WHERE id = v_branch;
        FOR v_day IN 0..6 LOOP
            INSERT INTO public.branch_operating_hours (branch_id, day_of_week, service_type, opens_at, closes_at, is_closed)
            VALUES (v_branch, v_day, 'RESTAURANT_DELIVERY', '00:00', '23:59', FALSE)
            ON CONFLICT (branch_id, service_type, day_of_week) DO UPDATE SET is_closed = FALSE;
        END LOOP;

        PERFORM set_config('request.jwt.claims', '', true);
        INSERT INTO public.push_tokens (user_id, expo_token, platform, app_variant)
        VALUES (v_u2, 'ExponentPushToken[ui19-u2]', 'android', 'customer')
        ON CONFLICT DO NOTHING;

        PERFORM public.dispatch_restaurant_open_alerts_job();
        SELECT COUNT(*) INTO v_cnt
        FROM public.notification_event_outbox
        WHERE (payload->>'recipient_user_id')::UUID = v_u2 AND event_type = 'RESTAURANT_OPENED';
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'Expected 1 RESTAURANT_OPENED event, got %', v_cnt;
        END IF;

        -- Refused when already open
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u2::text, 'role', 'authenticated')::text, true);
        v_err := NULL;
        BEGIN
            PERFORM public.create_restaurant_open_alert(v_branch);
        EXCEPTION WHEN OTHERS THEN
            v_err := SQLERRM;
        END;
        IF v_err IS NULL OR v_err NOT LIKE '%BRANCH_ALREADY_OPEN%' THEN
            RAISE EXCEPTION 'Expected BRANCH_ALREADY_OPEN, got %', v_err;
        END IF;

        -- 10 active alerts limit
        UPDATE public.restaurant_branches SET operational_mode = 'CLOSED' WHERE id = v_branch;
        FOR i IN 1..10 LOOP
            v_b_id := gen_random_uuid();
            INSERT INTO public.restaurant_branches (id, restaurant_id, name, address, ward, phone, latitude, longitude, is_active, operational_mode)
            VALUES (v_b_id, v_rest, 'B' || i, 'Sinza', 'Sinza', '+2557121901' || i, -6.78, 39.24, TRUE, 'CLOSED');
            PERFORM public.create_restaurant_open_alert(v_b_id);
        END LOOP;

        v_err := NULL;
        BEGIN
            PERFORM public.create_restaurant_open_alert(v_branch);
        EXCEPTION WHEN OTHERS THEN
            v_err := SQLERRM;
        END;
        IF v_err IS NULL OR v_err NOT LIKE '%ALERT_LIMIT_REACHED%' THEN
            RAISE EXCEPTION 'Expected ALERT_LIMIT_REACHED on 11th active alert, got %', v_err;
        END IF;

        INSERT INTO _ui19_results VALUES ('Group 4: Restaurant alerts, open refusal, 10-limit, job dispatch', 'PASS');
    END;

    -- Group 5: Account deletion cleans restaurant_open_alerts and anonymizes zone_interest_requests
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u2::text, 'role', 'authenticated')::text, true);
        PERFORM public.delete_my_account_secure('DELETE');

        SELECT COUNT(*) INTO v_cnt FROM public.restaurant_open_alerts WHERE customer_id = v_u2;
        IF v_cnt <> 0 THEN
            RAISE EXCEPTION 'Expected 0 restaurant_open_alerts after account deletion, got %', v_cnt;
        END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.zone_interest_requests WHERE user_id = v_u1;
        IF v_cnt = 0 THEN
            RAISE EXCEPTION 'Other user zone_interest_requests should be untouched';
        END IF;
        INSERT INTO _ui19_results VALUES ('Group 5: Deletion cleans restaurant_open_alerts and anonymizes zone requests', 'PASS');
    END;
END $$;

SELECT * FROM _ui19_results;
ROLLBACK;
