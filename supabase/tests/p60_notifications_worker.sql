\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P6-0 SQL Test Pack: Outbox Speed, Routing, Bilingual Templates & Triggers
--
-- Authoritative Enum & CHECK Reference (Rule I):
--   order_status_enum           : PENDING, ACCEPTED, PREPARING, READY, OUT_FOR_DELIVERY, COMPLETED, CANCELLED
--   payment_status_enum         : PENDING, SUCCESS, FAILED, CANCELLED, REFUNDED, EXPIRED, PENDING_CASH
--   payment_method_enum         : M_PESA, AIRTEL_MONEY, MIXX_BY_YAS, HALOPESA, CARD, CASH, CRDB, NMB
--   reservations.status         : PENDING, PENDING_RESTAURANT_APPROVAL, AWAITING_DEPOSIT, CONFIRMED,
--                                 SEATED, COMPLETED, CANCELLED, REJECTED, NO_SHOW, EXPIRED, PAYMENT_REVIEW_REQUIRED
-- ============================================================================

CREATE TEMP TABLE _p60_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_cust       UUID := '11111111-6000-6000-8500-000000000001';
    v_owner      UUID := '11111111-6000-6000-8500-000000000002';
    v_staff      UUID := '11111111-6000-6000-8500-000000000003';
    v_rest       VARCHAR(80) := 'rest_p60_a';
    v_branch     UUID := '22222222-6000-6000-8500-000000000001';
    v_ord_1      VARCHAR(80) := 'ord_p60_001';
    v_pay_1      VARCHAR(80) := 'pay_p60_001';
    v_pay_2      VARCHAR(80) := 'pay_p60_002';
    v_res_1      VARCHAR(80) := 'res_p60_001';

    v_i          INTEGER;
    v_c1         INTEGER;
    v_c2         INTEGER;
    v_overlap    INTEGER;
    v_missing    INTEGER;
    v_cnt        INTEGER;
    v_rec        RECORD;
    v_failed     INTEGER := 0;
BEGIN
    -- ========================================================================
    -- 0. Fixtures (Rule H, I & N)
    -- ========================================================================
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_cust,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust@p60.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P60 Cust","phone":"+255712600001"}'::jsonb),
            (v_owner, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p60.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P60 Owner","phone":"+255712600002"}'::jsonb),
            (v_staff, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sup@p60.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P60 Support","phone":"+255712600003"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status, language)
        VALUES
            (v_cust,  'cust@p60.test',  'P60 Cust',    '+255712600001', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE', 'sw'),
            (v_owner, 'owner@p60.test', 'P60 Owner',   '+255712600002', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE', 'en'),
            (v_staff, 'sup@p60.test',   'P60 Support', '+255712600003', TRUE, 'SUPPORT',          ARRAY['SUPPORT'::public.user_role_enum],          'ACTIVE', 'en')
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            email = EXCLUDED.email,
            phone = EXCLUDED.phone,
            is_phone_verified = EXCLUDED.is_phone_verified,
            role = EXCLUDED.role,
            roles = EXCLUDED.roles,
            status = 'ACTIVE',
            language = EXCLUDED.language;

        INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status)
        VALUES (v_rest, 'Mama Ntilie P60', 'mama-ntilie-p60', 'Swahili', 'Sinza', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_branches (id, restaurant_id, name, address, ward, district, phone, latitude, longitude, is_active)
        VALUES (v_branch, v_rest, 'Sinza', 'Sinza', 'Sinza', 'Kinondoni', '+255712600020', -6.7790, 39.2250, TRUE)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_members (restaurant_id, user_id, role, is_active, status, permissions)
        VALUES (v_rest, v_owner, 'OWNER', TRUE, 'ACTIVE', ARRAY['ALL'])
        ON CONFLICT DO NOTHING;

        INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, status, payment_method, payment_status, subtotal_tzs, total_tzs, delivery_fee_tzs, service_fee_tzs, dining_option, estimated_ready_at)
        VALUES (v_ord_1, 'MLO-P60-001', v_cust, v_rest, v_branch, 'PREPARING', 'M_PESA', 'PENDING', 10000, 12000, 1500, 500, 'DELIVERY', '2026-12-16 10:40:00+00'::timestamptz)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.payments (
            id, order_id, user_id, restaurant_id,
            amount_tzs, platform_commission_tzs, net_restaurant_payout_tzs,
            payment_method, method_code, provider, payment_type, phone_number,
            merchant_reference, idempotency_key, status, metadata
        )
        VALUES
            (v_pay_1, v_ord_1, v_cust, v_rest, 12000, 800, 11200, 'M_PESA', 'MPESA', 'selcom', 'ORDER_FULL', '+255712600001', 'REF-P60-1', 'idem-p60-1', 'PENDING', '{}'::jsonb),
            (v_pay_2, v_ord_1, v_cust, v_rest, 12000, 800, 11200, 'M_PESA', 'MPESA', 'selcom', 'ORDER_FULL', '+255712600001', 'REF-P60-2', 'idem-p60-2', 'PENDING', '{}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.reservations (id, user_id, restaurant_id, party_size, reservation_date, reservation_time, status)
        VALUES (v_res_1, v_cust, v_rest, 4, DATE '2026-12-20', TIME '19:30:00', 'PENDING_RESTAURANT_APPROVAL')
        ON CONFLICT (id) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- ========================================================================
    -- Group 1: claim_outbox_events_secure claims 100 & two workers get disjoint sets
    -- ========================================================================
    BEGIN
        FOR v_i IN 1..120 LOOP
            INSERT INTO public.notification_event_outbox (
                event_type, aggregate_type, aggregate_id, payload, idempotency_key, priority, communication_class, processing_status
            ) VALUES (
                'SYSTEM_ANNOUNCEMENT', 'TEST', 'p60_' || v_i, jsonb_build_object('i', v_i), 'p60_claim_' || v_i, 'NORMAL', 'OPERATIONAL', 'PENDING'
            );
        END LOOP;

        CREATE TEMP TABLE _w1 ON COMMIT DROP AS
        SELECT id FROM public.claim_outbox_events_secure('worker-a', 100, 60);

        CREATE TEMP TABLE _w2 ON COMMIT DROP AS
        SELECT id FROM public.claim_outbox_events_secure('worker-b', 100, 60);

        SELECT COUNT(*) INTO v_c1 FROM _w1;
        SELECT COUNT(*) INTO v_c2 FROM _w2;
        SELECT COUNT(*) INTO v_overlap FROM _w1 a JOIN _w2 b ON a.id = b.id;

        IF v_c1 <> 100 THEN RAISE EXCEPTION 'Expected worker-a to claim 100, got %', v_c1; END IF;
        IF v_c2 < 20 THEN RAISE EXCEPTION 'Expected worker-b to claim remaining >= 20, got %', v_c2; END IF;
        IF v_overlap <> 0 THEN RAISE EXCEPTION 'Workers claimed overlapping events: %', v_overlap; END IF;

        INSERT INTO _p60_results VALUES (1, 'Claim 100 & disjoint concurrent workers', TRUE, '100 + remaining disjoint');
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p60_results VALUES (1, 'Claim 100 & disjoint concurrent workers', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 2: _notification_route covers every enum value & templates complete
    -- ========================================================================
    BEGIN
        SELECT COUNT(*) INTO v_missing
        FROM pg_enum e
        JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = 'notification_event_type_enum'
          AND NOT EXISTS (SELECT 1 FROM public._notification_route(e.enumlabel));

        IF v_missing <> 0 THEN
            RAISE EXCEPTION '% enum value(s) missing from _notification_route', v_missing;
        END IF;

        -- Verify IN_APP & PUSH in en & sw for emitted customer/payment/reservation/review/security events
        FOR v_rec IN
            SELECT unnest(ARRAY[
                'ORDER_CREATED','ORDER_ACCEPTED','ORDER_PREPARING','ORDER_READY','ORDER_OUT_FOR_DELIVERY',
                'ORDER_COMPLETED','ORDER_CANCELLED','ORDER_REJECTED','ORDER_CANCELLED_NOT_ACCEPTED_IN_TIME',
                'RESTAURANT_NEW_PAID_ORDER','PAYMENT_CONFIRMED','PAYMENT_FAILED',
                'RESERVATION_CREATED','RESERVATION_APPROVAL_REQUIRED','RESERVATION_AWAITING_DEPOSIT',
                'RESERVATION_CONFIRMED','RESERVATION_REMINDER','RESERVATION_SEATED','RESERVATION_COMPLETED',
                'RESERVATION_CANCELLED','RESERVATION_REJECTED','RESERVATION_NO_SHOW',
                'REVIEW_MODERATED','SECURITY_LOGIN_ALERT','SECURITY_PASSWORD_CHANGED','SECURITY_DEVICE_LINKED'
            ]) AS ev
        LOOP
            SELECT COUNT(*) INTO v_cnt
            FROM public.notification_templates
            WHERE event_type = v_rec.ev AND is_active = TRUE
              AND ((channel = 'IN_APP' AND locale IN ('en','sw')) OR (channel = 'PUSH' AND locale IN ('en','sw')));
            IF v_cnt <> 4 THEN
                RAISE EXCEPTION 'Missing IN_APP/PUSH en/sw templates for % (found %)', v_rec.ev, v_cnt;
            END IF;
        END LOOP;

        -- ADMIN_* must have 0 IN_APP templates
        SELECT COUNT(*) INTO v_cnt
        FROM public.notification_templates
        WHERE event_type LIKE 'ADMIN\_%' ESCAPE '\' AND channel = 'IN_APP';
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'Expected 0 IN_APP templates for ADMIN_*'; END IF;

        INSERT INTO _p60_results VALUES (2, 'Canonical route covers all enums & templates complete', TRUE, 'all enums routed + bilingual templates present');
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p60_results VALUES (2, 'Canonical route covers all enums & templates complete', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 3: Payment trigger (PAYMENT_FAILED, PAYMENT_CONFIRMED, non-blocking)
    -- ========================================================================
    BEGIN
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}'::text, true);
        UPDATE public.payments SET status = 'FAILED' WHERE id = v_pay_1;
        SELECT COUNT(*) INTO v_cnt FROM public.notification_event_outbox WHERE idempotency_key = 'payment:' || v_pay_1 || ':FAILED' AND event_type = 'PAYMENT_FAILED';
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected PAYMENT_FAILED outbox event'; END IF;

        -- Positive control: SUCCESS emits PAYMENT_CONFIRMED
        UPDATE public.payments SET status = 'SUCCESS' WHERE id = v_pay_2;
        SELECT COUNT(*) INTO v_cnt FROM public.notification_event_outbox WHERE idempotency_key = 'payment:' || v_pay_2 || ':SUCCESS' AND event_type = 'PAYMENT_CONFIRMED';
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected PAYMENT_CONFIRMED outbox event'; END IF;

        -- Non-blocking positive control inside inner block (forced emit failure)
        BEGIN
            CREATE OR REPLACE FUNCTION public.emit_notification_event(
                p_event_type public.notification_event_type_enum,
                p_aggregate_type VARCHAR,
                p_aggregate_id VARCHAR,
                p_payload JSONB DEFAULT '{}'::jsonb,
                p_idempotency_key VARCHAR DEFAULT NULL,
                p_priority public.notification_priority_enum DEFAULT 'NORMAL',
                p_communication_class public.communication_class_enum DEFAULT 'TRANSACTIONAL'
            ) RETURNS VARCHAR LANGUAGE plpgsql AS $f$
            BEGIN
                RAISE EXCEPTION 'FORCED_PAYMENT_EMIT_FAILURE';
            END;
            $f$;

            UPDATE public.payments SET status = 'EXPIRED' WHERE id = v_pay_1;
            SELECT COUNT(*) INTO v_cnt FROM public.payments WHERE id = v_pay_1 AND status = 'EXPIRED';
            IF v_cnt <> 1 THEN RAISE EXCEPTION 'Payment status update should have succeeded'; END IF;
            RAISE EXCEPTION 'P60_NONBLOCK_OK';
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM <> 'P60_NONBLOCK_OK' THEN
                RAISE EXCEPTION 'Payment update aborted on forced emit error: %', SQLERRM;
            END IF;
        END;

        INSERT INTO _p60_results VALUES (3, 'Payment trigger emits FAILED/CONFIRMED & non-blocking', TRUE, 'FAILED + SUCCESS + non-blocking verified');
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p60_results VALUES (3, 'Payment trigger emits FAILED/CONFIRMED & non-blocking', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Group 4: Enriched order/reservation payloads, recipients & ADMIN_SLA_BREACH dedupe
    -- ========================================================================
    BEGIN
        UPDATE public.orders SET status = 'READY' WHERE id = v_ord_1;
        SELECT COUNT(*) INTO v_cnt
        FROM public.notification_event_outbox
        WHERE aggregate_id = v_ord_1 AND event_type = 'ORDER_READY'
          AND payload->>'restaurant_name' = 'Mama Ntilie P60'
          AND payload->>'ready_time_eat' = '13:40';
        IF v_cnt < 1 THEN RAISE EXCEPTION 'Expected ORDER_READY payload with restaurant_name & ready_time_eat=13:40'; END IF;

        -- Reservation approval goes to owner; customer events go to customer
        SELECT COUNT(*) INTO v_cnt
        FROM public.resolve_event_recipients('RESERVATION_APPROVAL_REQUIRED', 'RESERVATION', v_res_1, '{}'::jsonb)
        WHERE recipient_user_id = v_owner;
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected RESERVATION_APPROVAL_REQUIRED to resolve to owner'; END IF;

        SELECT COUNT(*) INTO v_cnt
        FROM public.resolve_event_recipients('RESERVATION_CONFIRMED', 'RESERVATION', v_res_1, '{}'::jsonb)
        WHERE recipient_user_id = v_cust;
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected RESERVATION_CONFIRMED to resolve to customer'; END IF;

        -- ADMIN_SLA_BREACH -> 1 notification row per staff member
        PERFORM public._emit_staff_alert_internal('ADMIN_SLA_BREACH', 'p60_sla_1', 'SLA', 'SLA', 'Body', 'Body', '{}'::jsonb, v_staff, NULL);
        SELECT COUNT(*) INTO v_cnt FROM public.notifications WHERE user_id = v_staff AND dedupe_key = 'p60_sla_1';
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected 1 notification row for ADMIN_SLA_BREACH, got %', v_cnt; END IF;

        INSERT INTO _p60_results VALUES (4, 'Order/reservation enrichment, recipients & SLA dedupe', TRUE, '13:40 EAT + reservation + 1 row per staff');
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _p60_results VALUES (4, 'Order/reservation enrichment, recipients & SLA dedupe', FALSE, SQLERRM);
    END;

    FOR v_rec IN SELECT * FROM _p60_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        ELSE
            v_failed := v_failed + 1;
            RAISE NOTICE 'FAIL [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P6-0 SQL test suite failed (% group(s) failed).', v_failed;
    END IF;
END $$;

ROLLBACK;
