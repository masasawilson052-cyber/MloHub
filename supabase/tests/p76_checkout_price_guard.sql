\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P7-6 SQL Test Pack: Checkout Price Guard & Short-Lock Contention
--
-- Authoritative Enum & CHECK Constraint Reference (Rule I):
--   user_role_enum      : CUSTOMER, RESTAURANT_OWNER, RESTAURANT_STAFF, ADMIN,
--                         SUPER_ADMIN, FINANCE, OPERATIONS, SUPPORT, MODERATOR,
--                         ONBOARDING, VIEWER
--   order_status_enum   : PENDING, ACCEPTED, PREPARING, READY, OUT_FOR_DELIVERY, COMPLETED, CANCELLED
--   payment_status_enum : PENDING, SUCCESS, FAILED, CANCELLED, REFUNDED, EXPIRED, PENDING_CASH
--   payment_method_enum : M_PESA, AIRTEL_MONEY, MIXX_BY_YAS, HALOPESA, CARD, CASH, CRDB, NMB
-- ============================================================================

CREATE TEMP TABLE _p76_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_cust_1     UUID := '11111111-7600-7600-8500-000000000001';
    v_cust_2     UUID := '11111111-7600-7600-8500-000000000002';
    v_owner      UUID := '11111111-7600-7600-8500-000000000003';

    v_rest       VARCHAR(80) := 'rest_p76_main';
    v_branch     UUID := '22222222-7600-7600-8500-000000000001';
    v_item       VARCHAR(80) := 'item_p76_pilau';

    v_prev       JSONB;
    v_ord        JSONB;
    v_exp_total  INTEGER;
    v_full_total INTEGER;
    v_cnt        INTEGER;
    v_refused    BOOLEAN;
    v_spent      BIGINT;
    v_plat_sum   BIGINT;
    v_rec        RECORD;
    v_failed     INTEGER := 0;
BEGIN
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_cust_1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c1@p76.test',    'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P76 C1","phone":"+255712760001"}'::jsonb),
            (v_cust_2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c2@p76.test',    'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P76 C2","phone":"+255712760002"}'::jsonb),
            (v_owner,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p76.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P76 Owner","phone":"+255712760003"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
        VALUES
            (v_cust_1, 'c1@p76.test',    'P76 C1',    '+255712760001', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_cust_2, 'c2@p76.test',    'P76 C2',    '+255712760002', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_owner,  'owner@p76.test', 'P76 Owner', '+255712760003', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE')
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            email = EXCLUDED.email,
            phone = EXCLUDED.phone,
            is_phone_verified = EXCLUDED.is_phone_verified,
            role = EXCLUDED.role,
            roles = EXCLUDED.roles,
            status = 'ACTIVE';

        INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status, launched_at, cash_approved_by_admin)
        VALUES (v_rest, 'P76 Test Kitchen', 'p76-test', 'Swahili', 'Sinza', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '30 days', TRUE)
        ON CONFLICT (id) DO UPDATE SET cash_approved_by_admin = TRUE;

        INSERT INTO public.restaurant_branches (
            id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
            is_active, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled,
            cash_enabled, opening_hours, portal_heartbeat_at
        ) VALUES (
            v_branch, v_rest, 'P76 Main', 'Sinza', 'Sinza', 'Kinondoni', '+255712760020', -6.7790, 39.2250,
            TRUE, 'OPEN', TRUE, TRUE, TRUE, TRUE, '{"mon_fri":"00:00-24:00","sat_sun":"00:00-24:00"}'::jsonb, now()
        ) ON CONFLICT (id) DO UPDATE SET cash_enabled = TRUE;

        INSERT INTO public.restaurant_members (restaurant_id, user_id, role, is_active, permissions)
        VALUES (v_rest, v_owner, 'OWNER', TRUE, ARRAY['ALL'])
        ON CONFLICT DO NOTHING;

        INSERT INTO public.menu_items (id, restaurant_id, name_en, name_sw, price_tzs, is_available, is_archived)
        VALUES (v_item, v_rest, 'P76 Pilau', 'Pilau P76', 10000, TRUE, FALSE)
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
    -- GROUP 1: Expected total lower than server total -> 409 PRICE_CHANGED & no order row
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_1, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_prev := public.preview_order_pricing_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_payment_method => 'M_PESA'::public.payment_method_enum
        );
        v_full_total := (v_prev->>'total_tzs')::INTEGER;

        v_refused := FALSE;
        BEGIN
            PERFORM public.create_order_secure(
                p_branch_id => v_branch,
                p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
                p_fulfillment_type => 'Takeaway',
                p_idempotency_key => 'p76_g1_low',
                p_payment_method => 'M_PESA'::public.payment_method_enum,
                p_expected_total_tzs => v_full_total - 500
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '409 PRICE_CHANGED:' || v_full_total::TEXT THEN
                v_refused := TRUE;
            END IF;
        END;
        RESET ROLE;

        SELECT COUNT(*) INTO v_cnt FROM public.orders WHERE idempotency_key = 'p76_g1_low';
        IF NOT v_refused OR v_cnt <> 0 THEN
            RAISE EXCEPTION 'Expected 409 PRICE_CHANGED:% and 0 orders, refused=%, cnt=%', v_full_total, v_refused, v_cnt;
        END IF;

        -- Positive control: exact expected total succeeds
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_1, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_ord := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p76_g1_ok',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_expected_total_tzs => v_full_total
        );
        RESET ROLE;

        IF (v_ord->>'total_tzs')::INTEGER <> v_full_total THEN
            RAISE EXCEPTION 'Expected positive control total %, got %', v_full_total, v_ord;
        END IF;

        INSERT INTO _p76_results VALUES (1, 'Expected total < server total refused (409 PRICE_CHANGED) with 0 orders', TRUE, 'total=' || v_full_total);
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p76_results VALUES (1, 'Expected total < server total refused (409 PRICE_CHANGED) with 0 orders', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 2: Budget exhaustion refuses expected-total checkout, allows NULL at full price, spent <= budget
    -- ========================================================================
    BEGIN
        INSERT INTO public.promotions (
            owner_type, restaurant_id, kind, audience, min_subtotal_tzs, discount_fixed_tzs,
            restaurant_share_pct, platform_share_pct, budget_tzs, per_customer_limit,
            starts_at, ends_at, status, code, title_en, title_sw
        ) VALUES (
            'RESTAURANT', v_rest, 'SPEND_X_SAVE_Y', 'ALL', 5000, 2000,
            100, 0, 2000, 5,
            now() - INTERVAL '1 day', now() + INTERVAL '5 days', 'ACTIVE', 'P76BUDGET', 'Budget 2000', 'Bajeti 2000'
        );

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_1, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_prev := public.preview_order_pricing_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'P76BUDGET'
        );
        v_exp_total := (v_prev->>'total_tzs')::INTEGER;

        -- Order 1 consumes exact budget (2000)
        v_ord := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p76_g2_ord1',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'P76BUDGET',
            p_expected_total_tzs => v_exp_total
        );
        RESET ROLE;

        -- Order 2 WITH expected discounted total -> refused 409 PRICE_CHANGED
        v_refused := FALSE;
        BEGIN
            SET LOCAL ROLE authenticated;
            PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_2, 'role', 'authenticated', 'aal', 'aal1')::text, true);
            PERFORM public.create_order_secure(
                p_branch_id => v_branch,
                p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
                p_fulfillment_type => 'Takeaway',
                p_idempotency_key => 'p76_g2_ord2_exp',
                p_payment_method => 'M_PESA'::public.payment_method_enum,
                p_promotion_code => 'P76BUDGET',
                p_expected_total_tzs => v_exp_total
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '409 PRICE_CHANGED%' THEN v_refused := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_refused THEN
            RAISE EXCEPTION 'Expected exhausted promo with expected total to raise 409 PRICE_CHANGED';
        END IF;

        -- Order 2 WITHOUT expected total -> goes through at full price (discount_tzs = 0)
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_2, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_ord := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p76_g2_ord2_null',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'P76BUDGET',
            p_expected_total_tzs => NULL
        );
        RESET ROLE;

        -- Idempotent replay of order 1 must return the same order and must NOT spend budget again
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_1, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        PERFORM public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p76_g2_ord1',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'P76BUDGET',
            p_expected_total_tzs => v_exp_total
        );
        RESET ROLE;

        SELECT spent_tzs INTO v_spent FROM public.promotions WHERE code = 'P76BUDGET';
        IF (v_ord->>'discount_tzs')::INTEGER <> 0 OR v_spent <> 2000 THEN
            RAISE EXCEPTION 'Expected full price (disc=0) and spent_tzs=2000, got ord=%, spent=%', v_ord, v_spent;
        END IF;

        INSERT INTO _p76_results VALUES (2, 'Budget exhaustion blocks expected-total checkout, allows NULL at full price', TRUE, 'spent=2000');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p76_results VALUES (2, 'Budget exhaustion blocks expected-total checkout, allows NULL at full price', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 3: Daily platform cap holds across two different promotions
    -- ========================================================================
    BEGIN
        UPDATE public.platform_financial_settings SET promotion_daily_cap_tzs = 1500 WHERE id = TRUE;

        INSERT INTO public.promotions (
            owner_type, restaurant_id, kind, audience, min_subtotal_tzs, discount_fixed_tzs,
            restaurant_share_pct, platform_share_pct, budget_tzs, per_customer_limit,
            starts_at, ends_at, status, code, title_en, title_sw
        ) VALUES
            ('PLATFORM', NULL, 'PLATFORM_VOUCHER', 'ALL', 5000, 1000, 0, 100, 5000, 5, now() - INTERVAL '1 day', now() + INTERVAL '5 days', 'ACTIVE', 'P76CAP1', 'Cap 1', 'Cap 1'),
            ('PLATFORM', NULL, 'PLATFORM_VOUCHER', 'ALL', 5000, 1000, 0, 100, 5000, 5, now() - INTERVAL '1 day', now() + INTERVAL '5 days', 'ACTIVE', 'P76CAP2', 'Cap 2', 'Cap 2');

        -- Promo 1 uses 1000 (within 1500 cap)
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_1, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_ord := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p76_g3_p1',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'P76CAP1'
        );
        IF (v_ord->>'discount_tzs')::INTEGER <> 1000 THEN
            RAISE EXCEPTION 'Expected P76CAP1 discount 1000, got %', v_ord;
        END IF;

        -- Promo 2 tries 1000 -> total 2000 > 1500 cap -> 0 discount (or PRICE_CHANGED if expected total given)
        v_ord := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p76_g3_p2',
            p_payment_method => 'M_PESA'::public.payment_method_enum,
            p_promotion_code => 'P76CAP2'
        );
        RESET ROLE;

        SELECT COALESCE(SUM(platform_funded_tzs), 0) INTO v_plat_sum
        FROM public.promotion_redemptions
        WHERE status = 'APPLIED';

        IF (v_ord->>'discount_tzs')::INTEGER <> 0 OR v_plat_sum > 1500 THEN
            RAISE EXCEPTION 'Expected P76CAP2 refused (disc=0) and plat_sum <= 1500, got disc=%, sum=%', v_ord->>'discount_tzs', v_plat_sum;
        END IF;

        INSERT INTO _p76_results VALUES (3, 'Daily platform cap holds across two different promotions', TRUE, 'plat_sum=' || v_plat_sum);
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p76_results VALUES (3, 'Daily platform cap holds across two different promotions', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 4: Order without promotion unaffected & single create_order_secure in pg_proc
    -- ========================================================================
    BEGIN
        SELECT COUNT(*) INTO v_cnt
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'create_order_secure';

        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'Expected exactly 1 create_order_secure in pg_proc, found %', v_cnt;
        END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_2, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_ord := public.create_order_secure(
            p_branch_id => v_branch,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p76_g4_nopromo',
            p_payment_method => 'M_PESA'::public.payment_method_enum
        );
        RESET ROLE;

        IF (v_ord->>'discount_tzs')::INTEGER <> 0 OR COALESCE((v_ord->>'success')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'Expected no-promo order to succeed cleanly, got %', v_ord;
        END IF;

        INSERT INTO _p76_results VALUES (4, 'Order without promotion unaffected & single create_order_secure', TRUE, 'pg_proc=1');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p76_results VALUES (4, 'Order without promotion unaffected & single create_order_secure', FALSE, SQLERRM);
    END;

    FOR v_rec IN SELECT * FROM _p76_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: % — %', v_rec.grp, v_rec.name, COALESCE(v_rec.detail, 'OK');
        ELSE
            RAISE NOTICE 'FAIL [%]: % — %', v_rec.grp, v_rec.name, COALESCE(v_rec.detail, 'FAILED');
            v_failed := v_failed + 1;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'P7-6 SQL test suite failed (% group(s))', v_failed;
    END IF;
END $$;

ROLLBACK;
