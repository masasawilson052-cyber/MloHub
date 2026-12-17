\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P7-5 SQL Test Pack: Stamp Cards, Offer Report & Reconciliation Guardrails
--
-- Authoritative Enum & CHECK Constraint Reference (Rule I):
--   user_role_enum                     : CUSTOMER, RESTAURANT_OWNER, RESTAURANT_STAFF, ADMIN,
--                                        SUPER_ADMIN, FINANCE, OPERATIONS, SUPPORT, MODERATOR,
--                                        ONBOARDING, VIEWER
--   order_status_enum                  : PENDING, ACCEPTED, PREPARING, READY, OUT_FOR_DELIVERY, COMPLETED, CANCELLED
--   payment_status_enum                : PENDING, SUCCESS, FAILED, CANCELLED, REFUNDED, EXPIRED, PENDING_CASH
--   payment_method_enum                : M_PESA, AIRTEL_MONEY, MIXX_BY_YAS, HALOPESA, CARD, CASH, CRDB, NMB
--   promotions.kind                    : CHECK (kind IN ('SPEND_X_SAVE_Y','FREE_DELIVERY','DISH_DEAL','FIRST_ORDER_AT_RESTAURANT','PLATFORM_VOUCHER','LOYALTY_REWARD'))
--   promotions.status                  : CHECK (status IN ('DRAFT','ACTIVE','PAUSED','ENDED'))
-- ============================================================================

CREATE TEMP TABLE _p75_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_ops        UUID := '11111111-7500-7500-8500-000000000001';
    v_viewer     UUID := '11111111-7500-7500-8500-000000000002';
    v_cust       UUID := '11111111-7500-7500-8500-000000000003';
    v_cust_exp   UUID := '11111111-7500-7500-8500-000000000004';
    v_owner      UUID := '11111111-7500-7500-8500-000000000005';

    v_rest       VARCHAR(80) := 'rest_p75_main';
    v_branch     UUID := '22222222-7500-7500-8500-000000000001';
    v_item       VARCHAR(80) := 'item_p75_pilau';

    v_ord        JSONB;
    v_ord_id     VARCHAR(80);
    v_card       JSONB;
    v_plat_id    UUID;
    v_rest_id    UUID;
    v_recon      JSONB;
    v_prev       JSONB;
    v_rep        JSONB;
    v_cnt        INTEGER;
    v_blocked    BOOLEAN;
    v_rec        RECORD;
    v_failed     INTEGER := 0;
BEGIN
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_ops,      '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ops@p75.test',    'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P75 Ops","phone":"+255712750001"}'::jsonb),
            (v_viewer,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'view@p75.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P75 Viewer","phone":"+255712750002"}'::jsonb),
            (v_cust,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust@p75.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P75 Cust","phone":"+255712750003"}'::jsonb),
            (v_cust_exp, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cexp@p75.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P75 Exp","phone":"+255712750004"}'::jsonb),
            (v_owner,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p75.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P75 Owner","phone":"+255712750005"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
        VALUES
            (v_ops,      'ops@p75.test',   'P75 Ops',    '+255712750001', TRUE, 'OPERATIONS',       ARRAY['OPERATIONS'::public.user_role_enum],       'ACTIVE'),
            (v_viewer,   'view@p75.test',  'P75 Viewer', '+255712750002', TRUE, 'VIEWER',           ARRAY['VIEWER'::public.user_role_enum],           'ACTIVE'),
            (v_cust,     'cust@p75.test',  'P75 Cust',   '+255712750003', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_cust_exp, 'cexp@p75.test',  'P75 Exp',    '+255712750004', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_owner,    'owner@p75.test', 'P75 Owner',  '+255712750005', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE')
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            email = EXCLUDED.email,
            phone = EXCLUDED.phone,
            is_phone_verified = EXCLUDED.is_phone_verified,
            role = EXCLUDED.role,
            roles = EXCLUDED.roles,
            status = 'ACTIVE';

        INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status, launched_at, cash_approved_by_admin)
        VALUES (v_rest, 'P75 Test Kitchen', 'p75-test', 'Swahili', 'Sinza', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '30 days', TRUE)
        ON CONFLICT (id) DO UPDATE SET cash_approved_by_admin = TRUE;

        INSERT INTO public.restaurant_branches (
            id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
            is_active, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled,
            cash_enabled, opening_hours, portal_heartbeat_at
        ) VALUES (
            v_branch, v_rest, 'P75 Main', 'Sinza', 'Sinza', 'Kinondoni', '+255712750020', -6.7790, 39.2250,
            TRUE, 'OPEN', TRUE, TRUE, TRUE, TRUE, '{"mon_fri":"00:00-23:59","sat_sun":"00:00-23:59"}'::jsonb, now()
        ) ON CONFLICT (id) DO UPDATE SET cash_enabled = TRUE;

        INSERT INTO public.restaurant_members (restaurant_id, user_id, role, is_active, permissions)
        VALUES (v_rest, v_owner, 'OWNER', TRUE, ARRAY['ALL'])
        ON CONFLICT DO NOTHING;

        INSERT INTO public.menu_items (id, restaurant_id, name_en, name_sw, price_tzs, is_available, is_archived)
        VALUES (v_item, v_rest, 'P75 Pilau', 'Pilau P75', 10000, TRUE, FALSE)
        ON CONFLICT (id) DO NOTHING;

        UPDATE public.platform_operational_settings
        SET maintenance_mode = FALSE, orders_paused = FALSE, cash_enabled = TRUE, promotions_enabled = TRUE
        WHERE id = TRUE;

        UPDATE public.platform_financial_settings
        SET settlement_engine = 'V2', promotion_daily_cap_tzs = 500000, minimum_order_value_tzs = 2000,
            platform_promotions_paused = FALSE, platform_promotions_paused_reason = NULL
        WHERE id = TRUE;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- ========================================================================
    -- GROUP 1: One stamp per day (max 1 per EAT day; next day adds stamp)
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        PERFORM public.upsert_restaurant_stamp_program_secure(
            p_restaurant_id => v_rest,
            p_target_stamps => 3,
            p_discount_percent => 20,
            p_is_active => TRUE
        );
        RESET ROLE;

        -- Order 1 & Order 2 on same day
        FOR i IN 1..2 LOOP
            SET LOCAL ROLE authenticated;
            PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust, 'role', 'authenticated', 'aal', 'aal1')::text, true);
            v_ord := public.create_order_secure(
                p_branch_id => v_branch,
                p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
                p_fulfillment_type => 'Takeaway',
                p_idempotency_key => 'p75_g1_ord' || i::TEXT,
                p_payment_method => 'M_PESA'::public.payment_method_enum
            );
            RESET ROLE;
            v_ord_id := v_ord->>'order_id';
            UPDATE public.orders SET payment_status = 'SUCCESS' WHERE id = v_ord_id;
            UPDATE public.orders SET status = 'ACCEPTED', accepted_at = now() WHERE id = v_ord_id;
            UPDATE public.orders SET status = 'PREPARING' WHERE id = v_ord_id;
            UPDATE public.orders SET status = 'READY' WHERE id = v_ord_id;
            UPDATE public.orders SET status = 'COMPLETED', completed_at = now() WHERE id = v_ord_id;
        END LOOP;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_card := public.get_my_stamp_card_for_restaurant_secure(v_rest);
        RESET ROLE;

        IF (v_card->>'stamps_count')::INTEGER <> 1 THEN
            RAISE EXCEPTION 'Expected 1 stamp max on same EAT day, got %', v_card;
        END IF;

        -- Positive control: backdate last_stamp_date by 1 day, place 3rd order -> stamps_count = 2
        UPDATE public.customer_stamp_cards SET last_stamp_date = last_stamp_date - 1 WHERE restaurant_id = v_rest AND user_id = v_cust;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_ord := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p75_g1_ord3',
            p_payment_method => 'M_PESA'::public.payment_method_enum
        );
        RESET ROLE;
        v_ord_id := v_ord->>'order_id';
        UPDATE public.orders SET payment_status = 'SUCCESS' WHERE id = v_ord_id;
        UPDATE public.orders SET status = 'ACCEPTED', accepted_at = now() WHERE id = v_ord_id;
        UPDATE public.orders SET status = 'PREPARING' WHERE id = v_ord_id;
        UPDATE public.orders SET status = 'READY' WHERE id = v_ord_id;
        UPDATE public.orders SET status = 'COMPLETED', completed_at = now() WHERE id = v_ord_id;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_card := public.get_my_stamp_card_for_restaurant_secure(v_rest);
        RESET ROLE;

        IF (v_card->>'stamps_count')::INTEGER <> 2 THEN
            RAISE EXCEPTION 'Expected 2 stamps on next day, got %', v_card;
        END IF;

        INSERT INTO _p75_results VALUES (1, 'One stamp per day enforced & next-day stamp increments', TRUE, 'stamps=1->2');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p75_results VALUES (1, 'One stamp per day enforced & next-day stamp increments', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 2: Reward on stamp N (3) applied automatically once via P7-1 engine
    -- ========================================================================
    BEGIN
        UPDATE public.customer_stamp_cards SET last_stamp_date = last_stamp_date - 1 WHERE restaurant_id = v_rest AND user_id = v_cust;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_ord := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p75_g2_stamp3',
            p_payment_method => 'M_PESA'::public.payment_method_enum
        );
        RESET ROLE;
        v_ord_id := v_ord->>'order_id';
        UPDATE public.orders SET payment_status = 'SUCCESS' WHERE id = v_ord_id;
        UPDATE public.orders SET status = 'ACCEPTED', accepted_at = now() WHERE id = v_ord_id;
        UPDATE public.orders SET status = 'PREPARING' WHERE id = v_ord_id;
        UPDATE public.orders SET status = 'READY' WHERE id = v_ord_id;
        UPDATE public.orders SET status = 'COMPLETED', completed_at = now() WHERE id = v_ord_id;

        -- Now reward_available should be TRUE (3 of 3)
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_card := public.get_my_stamp_card_for_restaurant_secure(v_rest);
        IF (v_card->>'reward_available')::BOOLEAN IS NOT TRUE THEN
            RAISE EXCEPTION 'Expected reward_available=TRUE on stamp 3, got %', v_card;
        END IF;

        -- Next order automatically gets 20% off (2,000 TZS) restaurant-funded
        v_ord := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p75_g2_reward_ord',
            p_payment_method => 'M_PESA'::public.payment_method_enum
        );
        RESET ROLE;

        IF (v_ord->>'discount_tzs')::INTEGER <> 2000 OR (v_ord->>'promotion_kind') <> 'LOYALTY_REWARD' THEN
            RAISE EXCEPTION 'Expected 2000 LOYALTY_REWARD discount, got %', v_ord;
        END IF;

        -- Subsequent order gets 0 discount (reward consumed once)
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_prev := public.preview_order_pricing_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_payment_method => 'M_PESA'::public.payment_method_enum
        );
        RESET ROLE;
        IF COALESCE((v_prev->>'discount_tzs')::INTEGER, 0) <> 0 THEN
            RAISE EXCEPTION 'Expected 0 discount after reward consumed, got %', v_prev;
        END IF;

        INSERT INTO _p75_results VALUES (2, 'Reward on stamp N applies once via P7-1 engine', TRUE, 'discount=2000 then 0');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p75_results VALUES (2, 'Reward on stamp N applies once via P7-1 engine', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 3: Expiry after 90 days without an order
    -- ========================================================================
    BEGIN
        INSERT INTO public.customer_stamp_cards (restaurant_id, user_id, stamps_count, reward_available, last_stamp_date, last_order_at)
        VALUES (v_rest, v_cust_exp, 2, FALSE, (now() - INTERVAL '91 days')::DATE, now() - INTERVAL '91 days')
        ON CONFLICT (restaurant_id, user_id) DO UPDATE SET
            stamps_count = 2, last_order_at = now() - INTERVAL '91 days';

        PERFORM public.expire_inactive_stamp_cards_job();

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_exp, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_card := public.get_my_stamp_card_for_restaurant_secure(v_rest);
        RESET ROLE;

        IF (v_card->>'stamps_count')::INTEGER <> 0 THEN
            RAISE EXCEPTION 'Expected 0 stamps after 90d expiry, got %', v_card;
        END IF;

        INSERT INTO _p75_results VALUES (3, 'Stamps expire after 90 days without an order', TRUE, 'expired to 0');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p75_results VALUES (3, 'Stamps expire after 90 days without an order', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 4: Reconciliation mismatch pauses platform offers only & Offer Report RBAC
    -- ========================================================================
    BEGIN
        -- Create one platform offer & one restaurant offer
        INSERT INTO public.promotions (
            owner_type, restaurant_id, kind, audience, min_subtotal_tzs, discount_fixed_tzs,
            restaurant_share_pct, platform_share_pct, per_customer_limit, starts_at, ends_at,
            status, code, title_en, title_sw
        ) VALUES (
            'PLATFORM', NULL, 'PLATFORM_VOUCHER', 'ALL', 5000, 1500,
            0, 100, 5, now() - INTERVAL '1 day', now() + INTERVAL '10 days',
            'ACTIVE', 'P75PLAT15', 'Platform Promo', 'Ofa ya Jukwaa'
        ) RETURNING id INTO v_plat_id;

        INSERT INTO public.promotions (
            owner_type, restaurant_id, kind, audience, min_subtotal_tzs, discount_fixed_tzs,
            restaurant_share_pct, platform_share_pct, per_customer_limit, starts_at, ends_at,
            status, code, title_en, title_sw
        ) VALUES (
            'RESTAURANT', v_rest, 'SPEND_X_SAVE_Y', 'ALL', 5000, 1000,
            100, 0, 5, now() - INTERVAL '1 day', now() + INTERVAL '10 days',
            'ACTIVE', 'P75REST10', 'Restaurant Promo', 'Ofa ya Mgahawa'
        ) RETURNING id INTO v_rest_id;

        -- Simulate an order with discount_tzs = 1500, payment_status = SUCCESS, but NO ledger entry -> mismatch
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_ord := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p75_g4_mismatch',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'P75PLAT15'
        );
        RESET ROLE;
        UPDATE public.orders SET payment_status = 'SUCCESS' WHERE id = (v_ord->>'order_id');

        v_recon := public.run_daily_promo_reconciliation_job((clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE);
        IF (v_recon->>'status') <> 'MISMATCH' OR (v_recon->>'platform_promotions_paused')::BOOLEAN IS NOT TRUE THEN
            RAISE EXCEPTION 'Expected MISMATCH pausing platform promos, got %', v_recon;
        END IF;

        -- Platform offer is now blocked
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_prev := public.preview_order_pricing_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'P75PLAT15'
        );
        IF COALESCE((v_prev->>'discount_tzs')::INTEGER, 0) <> 0 THEN
            RAISE EXCEPTION 'Expected platform offer paused after mismatch, got %', v_prev;
        END IF;

        -- Positive control: restaurant offer still works!
        v_prev := public.preview_order_pricing_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'P75REST10'
        );
        RESET ROLE;
        IF (v_prev->>'discount_tzs')::INTEGER <> 1000 THEN
            RAISE EXCEPTION 'Expected restaurant offer to stay active, got %', v_prev;
        END IF;

        -- Offer Report RBAC: OPERATIONS (promotions.manage) allowed; VIEWER refused
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_rep := public.admin_get_offer_performance_report_secure(p_weeks => 4);
        RESET ROLE;
        IF (v_rep->>'platform_promotions_paused')::BOOLEAN IS NOT TRUE THEN
            RAISE EXCEPTION 'Expected report to show platform_promotions_paused=TRUE, got %', v_rep;
        END IF;

        v_blocked := FALSE;
        BEGIN
            SET LOCAL ROLE authenticated;
            PERFORM set_config('request.jwt.claims', json_build_object('sub', v_viewer, 'role', 'authenticated', 'aal', 'aal2')::text, true);
            PERFORM public.admin_get_offer_performance_report_secure(p_weeks => 4);
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN
            RAISE EXCEPTION 'Expected VIEWER to be refused admin_get_offer_performance_report_secure';
        END IF;

        INSERT INTO _p75_results VALUES (4, 'Reconciliation mismatch pauses platform offers only & report RBAC', TRUE, 'platform paused, rest=1000');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p75_results VALUES (4, 'Reconciliation mismatch pauses platform offers only & report RBAC', FALSE, SQLERRM);
    END;

    FOR v_rec IN SELECT * FROM _p75_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: % — %', v_rec.grp, v_rec.name, COALESCE(v_rec.detail, 'OK');
        ELSE
            RAISE NOTICE 'FAIL [%]: % — %', v_rec.grp, v_rec.name, COALESCE(v_rec.detail, 'FAILED');
            v_failed := v_failed + 1;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P7-5 SQL test suite failed (% group(s))', v_failed;
    END IF;
END $$;

ROLLBACK;
