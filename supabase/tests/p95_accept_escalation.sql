-- ============================================================================
-- P9-5 SQL Test Pack: 2-Minute Paid-Order SMS Escalation & Test Push RPC
-- ============================================================================

BEGIN;

CREATE TEMP TABLE _p95_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_cust         UUID := '11111111-9500-9500-9500-000000000001';
    v_owner        UUID := '11111111-9500-9500-9500-000000000002';
    v_rest         VARCHAR(80) := 'rest_p95_main';
    v_branch       UUID := '22222222-9500-9500-9500-000000000001';

    v_ord_due      VARCHAR(80) := 'ord_p95_due';
    v_ord_accepted VARCHAR(80) := 'ord_p95_acc';
    v_ord_unpaid   VARCHAR(80) := 'ord_p95_unpaid';
    v_ord_fresh    VARCHAR(80) := 'ord_p95_fresh';
    v_ord_test     VARCHAR(80) := 'ord_p95_test';

    v_res          JSONB;
    v_cnt          INTEGER;
    v_rec          RECORD;
    v_failed       INTEGER := 0;
BEGIN
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    VALUES
        (v_cust,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c1@p95.test',    'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P95 Cust","phone":"+255712950001"}'::jsonb),
        (v_owner, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p95.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P95 Owner","phone":"+255712950002"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
    VALUES
        (v_cust,  'c1@p95.test',    'P95 Cust',  '+255712950001', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
        (v_owner, 'owner@p95.test', 'P95 Owner', '+255712950002', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE')
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name, email = EXCLUDED.email, phone = EXCLUDED.phone,
        is_phone_verified = TRUE, role = EXCLUDED.role, roles = EXCLUDED.roles, status = 'ACTIVE';

    INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status, launched_at)
    VALUES (v_rest, 'P95 Kitchen', 'p95-kitchen', 'Swahili', 'Masaki', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '30 days')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.restaurant_branches (
        id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
        is_active, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled,
        cash_enabled, opening_hours, portal_heartbeat_at
    ) VALUES (
        v_branch, v_rest, 'P95 Main', 'Masaki', 'Msasani', 'Kinondoni', '+255712950020', -6.7540, 39.2830,
        TRUE, 'OPEN', TRUE, TRUE, TRUE, TRUE, '{"mon_fri":"00:00-24:00","sat_sun":"00:00-24:00"}'::jsonb, now()
    ) ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.orders (
        id, order_number, user_id, restaurant_id, branch_id, status, payment_status, payment_method,
        subtotal_tzs, service_fee_tzs, delivery_fee_tzs, total_tzs, dining_option,
        created_at, accept_by_at, accepted_at, is_test_order
    ) VALUES
        (v_ord_due,      'MLO-P95-01', v_cust, v_rest, v_branch, 'PENDING',  'SUCCESS', 'M_PESA', 10000, 500, 1500, 12000, 'Takeaway', now() - INTERVAL '3 minutes', now() + INTERVAL '7 minutes', NULL, FALSE),
        (v_ord_accepted, 'MLO-P95-02', v_cust, v_rest, v_branch, 'ACCEPTED', 'SUCCESS', 'M_PESA', 10000, 500, 1500, 12000, 'Takeaway', now() - INTERVAL '3 minutes', now() + INTERVAL '7 minutes', now() - INTERVAL '2 minutes', FALSE),
        (v_ord_unpaid,   'MLO-P95-03', v_cust, v_rest, v_branch, 'PENDING',  'PENDING', 'M_PESA', 10000, 500, 1500, 12000, 'Takeaway', now() - INTERVAL '3 minutes', now() + INTERVAL '7 minutes', NULL, FALSE),
        (v_ord_fresh,    'MLO-P95-04', v_cust, v_rest, v_branch, 'PENDING',  'SUCCESS', 'M_PESA', 10000, 500, 1500, 12000, 'Takeaway', now() - INTERVAL '30 seconds', now() + INTERVAL '9 minutes', NULL, FALSE),
        (v_ord_test,     'MLO-P95-05', v_cust, v_rest, v_branch, 'PENDING',  'SUCCESS', 'M_PESA', 10000, 500, 1500, 12000, 'Takeaway', now() - INTERVAL '3 minutes', now() + INTERVAL '7 minutes', NULL, TRUE)
    ON CONFLICT (id) DO NOTHING;

    -- Group 1: check_order_accept_escalation_job enqueues one SMS per 2-min paid PENDING order and none twice
    BEGIN
        v_res := public.check_order_accept_escalation_job();
        SELECT COUNT(*) INTO v_cnt FROM public.notification_event_outbox WHERE event_type = 'ORDER_ACCEPT_ESCALATION' AND aggregate_id = v_ord_due;
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected 1 escalation for due order, got %', v_cnt; END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.notification_event_outbox WHERE event_type = 'ORDER_ACCEPT_ESCALATION' AND aggregate_id IN (v_ord_accepted, v_ord_unpaid, v_ord_fresh, v_ord_test);
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'Expected 0 escalations for accepted/unpaid/fresh/test orders, got %', v_cnt; END IF;

        -- Second run must not duplicate
        PERFORM public.check_order_accept_escalation_job();
        SELECT COUNT(*) INTO v_cnt FROM public.notification_event_outbox WHERE event_type = 'ORDER_ACCEPT_ESCALATION' AND aggregate_id = v_ord_due;
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected still 1 escalation after repeat run, got %', v_cnt; END IF;

        INSERT INTO _p95_results VALUES (1, 'One SMS escalation per paid PENDING order at 2 min, none for accepted/unpaid/fresh, none twice', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p95_results VALUES (1, 'One SMS escalation per paid PENDING order at 2 min, none for accepted/unpaid/fresh, none twice', FALSE, SQLERRM);
    END;

    -- Group 2: send_test_kitchen_alert_secure enqueues test push for authenticated owner
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::TEXT, 'role', 'authenticated')::TEXT, TRUE);
        v_res := public.send_test_kitchen_alert_secure(v_rest);
        IF (v_res->>'success')::BOOLEAN IS NOT TRUE THEN RAISE EXCEPTION 'send_test_kitchen_alert_secure failed: %', v_res; END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.notification_event_outbox WHERE idempotency_key = (v_res->>'idempotency_key');
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected 1 outbox row for test alert, got %', v_cnt; END IF;

        INSERT INTO _p95_results VALUES (2, 'send_test_kitchen_alert_secure enqueues a real test push', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p95_results VALUES (2, 'send_test_kitchen_alert_secure enqueues a real test push', FALSE, SQLERRM);
    END;

    FOR v_rec IN SELECT * FROM _p95_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE '[PASS] Group %: %', v_rec.grp, v_rec.name;
        ELSE
            RAISE NOTICE '[FAIL] Group %: % -> %', v_rec.grp, v_rec.name, v_rec.detail;
            v_failed := v_failed + 1;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'p95_accept_escalation failed % group(s)', v_failed;
    END IF;
END $$;

ROLLBACK;
