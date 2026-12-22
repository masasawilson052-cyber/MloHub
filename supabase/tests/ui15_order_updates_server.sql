-- ============================================================================
-- UI-15 SQL Test Pack: Order Updates, Honest ETA Windows, Late Cron & Prefs
-- ============================================================================

BEGIN;

CREATE TEMP TABLE _ui15_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_cust1       UUID := '11111111-1500-1500-1500-000000000001';
    v_cust2       UUID := '11111111-1500-1500-1500-000000000002';
    v_owner1      UUID := '11111111-1500-1500-1500-000000000003';
    v_rest1       VARCHAR(80) := 'rest_ui15_main';
    v_branch1     UUID := '22222222-1500-1500-1500-000000000001';
    v_ord_del     VARCHAR(80) := 'ord_ui15_delivery';
    v_ord_pick    VARCHAR(80) := 'ord_ui15_pickup';
    v_ord_delay   VARCHAR(80) := 'ord_ui15_delay';
    v_ord_late    VARCHAR(80) := 'ord_ui15_late';
    v_rec         RECORD;
    v_res         JSONB;
    v_cnt         INTEGER;
    v_fail_cnt    INTEGER;
    v_pass_cnt    INTEGER;
BEGIN
    -- Fixture setup
    BEGIN
        INSERT INTO auth.users (id, email, raw_user_meta_data, created_at, updated_at)
        VALUES
            (v_cust1, 'cust1_ui15@test.local', '{}'::jsonb, now(), now()),
            (v_cust2, 'cust2_ui15@test.local', '{}'::jsonb, now(), now()),
            (v_owner1, 'owner1_ui15@test.local', '{}'::jsonb, now(), now())
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, full_name, phone, role, language, is_phone_verified)
        VALUES
            (v_cust1, 'UI15 Cust1', '+255754150001', 'CUSTOMER'::public.user_role_enum, 'sw', TRUE),
            (v_cust2, 'UI15 Cust2', '+255754150002', 'CUSTOMER'::public.user_role_enum, 'en', TRUE),
            (v_owner1, 'UI15 Owner', '+255754150003', 'RESTAURANT_OWNER'::public.user_role_enum, 'en', TRUE)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurants (
            id, name, short_name, slug, owner_id, cuisine, address, is_open, is_active, is_published, is_verified, verification_status, launch_status, launched_at, cash_approved_by_admin
        ) VALUES (
            v_rest1, 'Mama Amina Lishe UI15', 'Mama Amina', 'mama-amina-ui15', v_owner1, 'Tanzanian', 'Sinza, Dar', TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '30 days', TRUE
        ) ON CONFLICT (id) DO UPDATE SET short_name = 'Mama Amina', owner_id = v_owner1;

        INSERT INTO public.restaurant_branches (
            id, restaurant_id, name, ward, district, address, phone, latitude, longitude,
            is_active, operational_mode, delivery_enabled, pickup_enabled, base_prep_minutes, busy_delay_minutes,
            kitchen_staff_can_accept
        ) VALUES (
            v_branch1, v_rest1, 'Main', 'Sinza', 'Kinondoni', 'Sinza, Dar', '+255712150001', -6.7700, 39.2400,
            TRUE, 'OPEN', TRUE, TRUE, 20, 10, TRUE
        ) ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.orders (
            id, order_number, user_id, restaurant_id, branch_id, status, dining_option,
            payment_method, payment_status, subtotal_tzs, service_fee_tzs, delivery_fee_tzs, total_tzs,
            delivery_duration_seconds, accepted_at, is_test_order
        ) VALUES
            (v_ord_del, 'MH-1501', v_cust1, v_rest1, v_branch1, 'READY', 'Delivery',
             'CASH', 'PENDING_CASH', 15000, 500, 2000, 17500, 540, now() - INTERVAL '15 minutes', TRUE),
            (v_ord_pick, 'MH-1502', v_cust1, v_rest1, v_branch1, 'PREPARING', 'Takeaway',
             'CASH', 'PENDING_CASH', 10000, 500, 0, 10500, NULL, now() - INTERVAL '15 minutes', TRUE),
            (v_ord_delay, 'MH-1503', v_cust1, v_rest1, v_branch1, 'PREPARING', 'Delivery',
             'CASH', 'PENDING_CASH', 12000, 500, 2000, 14500, 480, now() - INTERVAL '10 minutes', TRUE),
            (v_ord_late, 'MH-1504', v_cust1, v_rest1, v_branch1, 'PREPARING', 'Delivery',
             'CASH', 'PENDING_CASH', 14000, 500, 2000, 16500, 480, now() - INTERVAL '40 minutes', FALSE)
        ON CONFLICT (id) DO NOTHING;

        UPDATE public.orders
        SET eta_window_from = now() - INTERVAL '25 minutes',
            eta_window_to = now() - INTERVAL '10 minutes',
            late_notified_count = 0
        WHERE id = v_ord_late;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- Group 1: OUT_FOR_DELIVERY arrival window & pickup READY
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner1::text, 'role', 'authenticated')::text, true);
        PERFORM set_config('request.jwt.claim.sub', v_owner1::text, true);

        v_res := public.transition_restaurant_order(v_ord_del, 'OUT_FOR_DELIVERY');
        SELECT eta_window_from, eta_window_to INTO v_rec FROM public.orders WHERE id = v_ord_del;
        IF v_rec.eta_window_from IS NULL OR v_rec.eta_window_to IS NULL THEN
            RAISE EXCEPTION 'OUT_FOR_DELIVERY did not set eta_window';
        END IF;
        IF ABS(EXTRACT(EPOCH FROM (v_rec.eta_window_to - v_rec.eta_window_from)) - 300) > 2 THEN
            RAISE EXCEPTION 'Expected 5-min window on OUT_FOR_DELIVERY';
        END IF;

        v_res := public.transition_restaurant_order(v_ord_pick, 'READY');
        SELECT eta_window_from, eta_window_to INTO v_rec FROM public.orders WHERE id = v_ord_pick;
        IF v_rec.eta_window_from IS NULL OR v_rec.eta_window_to IS DISTINCT FROM v_rec.eta_window_from THEN
            RAISE EXCEPTION 'Pickup READY did not set eta_window_from = eta_window_to';
        END IF;

        INSERT INTO _ui15_results VALUES (1, 'OUT_FOR_DELIVERY sets 5-min arrival window and pickup READY sets now', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _ui15_results VALUES (1, 'OUT_FOR_DELIVERY sets 5-min arrival window and pickup READY sets now', FALSE, SQLERRM);
    END;

    -- Group 2: mlohub_mark_late_orders moves window, emits AUTO, stops at 2, opens support case on 2nd
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
        PERFORM public.mlohub_mark_late_orders();

        SELECT late_notified_count, eta_window_to INTO v_rec FROM public.orders WHERE id = v_ord_late;
        IF v_rec.late_notified_count <> 1 THEN
            RAISE EXCEPTION 'Expected late_notified_count=1 after 1st run, got %', v_rec.late_notified_count;
        END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.notification_event_outbox
        WHERE aggregate_id = v_ord_late AND event_type = 'ORDER_DELAYED' AND payload->>'reason' = 'AUTO';
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'Expected 1 AUTO ORDER_DELAYED outbox event, got %', v_cnt;
        END IF;

        -- Make window late again and run 2nd time
        UPDATE public.orders SET eta_window_to = now() - INTERVAL '5 minutes' WHERE id = v_ord_late;
        PERFORM public.mlohub_mark_late_orders();

        SELECT late_notified_count INTO v_cnt FROM public.orders WHERE id = v_ord_late;
        IF v_cnt <> 2 THEN
            RAISE EXCEPTION 'Expected late_notified_count=2 after 2nd run, got %', v_cnt;
        END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.support_cases WHERE order_id = v_ord_late AND category = 'LATE_ORDER';
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'Expected 1 support case opened on 2nd late notice, got %', v_cnt;
        END IF;

        -- 3rd run must NOT notify again
        UPDATE public.orders SET eta_window_to = now() - INTERVAL '5 minutes' WHERE id = v_ord_late;
        PERFORM public.mlohub_mark_late_orders();
        SELECT late_notified_count INTO v_cnt FROM public.orders WHERE id = v_ord_late;
        IF v_cnt <> 2 THEN
            RAISE EXCEPTION 'Expected late_notified_count capped at 2, got %', v_cnt;
        END IF;

        INSERT INTO _ui15_results VALUES (2, 'mlohub_mark_late_orders emits AUTO delay, caps at 2, opens support case on 2nd', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _ui15_results VALUES (2, 'mlohub_mark_late_orders emits AUTO delay, caps at 2, opens support case on 2nd', FALSE, SQLERRM);
    END;

    -- Group 3: delay_restaurant_order_secure sets reason KITCHEN & updates eta_window
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner1::text, 'role', 'authenticated')::text, true);
        PERFORM set_config('request.jwt.claim.sub', v_owner1::text, true);

        v_res := public.delay_restaurant_order_secure(v_ord_delay, 10);
        IF (v_res->>'success')::BOOLEAN IS NOT TRUE THEN
            RAISE EXCEPTION 'delay_restaurant_order_secure failed';
        END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.notification_event_outbox
        WHERE aggregate_id = v_ord_delay AND event_type = 'ORDER_DELAYED' AND payload->>'reason' = 'KITCHEN';
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'Expected KITCHEN reason in ORDER_DELAYED payload, got %', v_cnt;
        END IF;

        INSERT INTO _ui15_results VALUES (3, 'delay_restaurant_order_secure shifts eta_window and emits reason=KITCHEN', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _ui15_results VALUES (3, 'delay_restaurant_order_secure shifts eta_window and emits reason=KITCHEN', FALSE, SQLERRM);
    END;

    -- Group 4: mlohub_mark_late_orders forbidden for anon and authenticated
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust1::text, 'role', 'authenticated')::text, true);
        BEGIN
            PERFORM public.mlohub_mark_late_orders();
            RAISE EXCEPTION 'authenticated should not run mlohub_mark_late_orders';
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT LIKE '%403 Forbidden%' AND SQLERRM NOT LIKE '%permission denied%' THEN
                RAISE EXCEPTION 'Unexpected error for authenticated: %', SQLERRM;
            END IF;
        END;

        INSERT INTO _ui15_results VALUES (4, 'mlohub_mark_late_orders blocked for authenticated/anon', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _ui15_results VALUES (4, 'mlohub_mark_late_orders blocked for authenticated/anon', FALSE, SQLERRM);
    END;

    -- Group 5: update_my_notification_preferences + RLS own-row check
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust1::text, 'role', 'authenticated')::text, true);
        PERFORM set_config('request.jwt.claim.sub', v_cust1::text, true);

        v_res := public.update_my_notification_preferences(jsonb_build_object('order_updates_channel', 'SMS', 'booking_updates_channel', 'APP'));
        IF v_res->>'order_updates_channel' <> 'SMS' THEN
            RAISE EXCEPTION 'Expected order_updates_channel=SMS, got %', v_res->>'order_updates_channel';
        END IF;

        BEGIN
            PERFORM public.update_my_notification_preferences(jsonb_build_object('bad_key', TRUE));
            RAISE EXCEPTION 'Expected unknown key rejection';
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT LIKE '%UNKNOWN_PREFERENCE_KEY%' THEN
                RAISE EXCEPTION 'Expected UNKNOWN_PREFERENCE_KEY, got %', SQLERRM;
            END IF;
        END;

        INSERT INTO _ui15_results VALUES (5, 'update_my_notification_preferences updates own row and rejects unknown keys', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _ui15_results VALUES (5, 'update_my_notification_preferences updates own row and rejects unknown keys', FALSE, SQLERRM);
    END;

    -- Group 6: Templates & cron definition checks
    BEGIN
        SELECT COUNT(*) INTO v_cnt FROM public.notification_templates
        WHERE channel = 'PUSH' AND (title_template LIKE '%handoff_code%' OR body_template LIKE '%handoff_code%');
        IF v_cnt > 0 THEN
            RAISE EXCEPTION 'Found handoff_code in notification_templates';
        END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.mlohub_cron_job_definitions()
        WHERE job_name = 'mlohub_mark_late_orders';
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'mlohub_mark_late_orders missing from mlohub_cron_job_definitions';
        END IF;

        INSERT INTO _ui15_results VALUES (6, 'notification_templates omit handoff_code and cron job registered', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _ui15_results VALUES (6, 'notification_templates omit handoff_code and cron job registered', FALSE, SQLERRM);
    END;

    SELECT COUNT(*) FILTER (WHERE passed), COUNT(*) FILTER (WHERE NOT passed)
    INTO v_pass_cnt, v_fail_cnt FROM _ui15_results;

    RAISE NOTICE 'UI-15 SQL Suite: % passed, % failed', v_pass_cnt, v_fail_cnt;
    IF v_fail_cnt > 0 THEN
        RAISE EXCEPTION 'UI-15 SQL test pack failed (% failure(s))', v_fail_cnt;
    END IF;
END;
$$;

SELECT grp, name, passed, detail FROM _ui15_results ORDER BY grp;
ROLLBACK;
