\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P7-3 SQL Test Pack: Customer Offers, Smart Home Rails & Feed Sorts
--
-- Authoritative Enum & CHECK Constraint Reference (Rule I):
--   user_role_enum                     : CUSTOMER, RESTAURANT_OWNER, RESTAURANT_STAFF, ADMIN,
--                                        SUPER_ADMIN, FINANCE, OPERATIONS, SUPPORT, MODERATOR,
--                                        ONBOARDING, VIEWER
--   order_status_enum                  : PENDING, ACCEPTED, PREPARING, READY, OUT_FOR_DELIVERY, COMPLETED, CANCELLED
--   payment_status_enum                : PENDING, SUCCESS, FAILED, CANCELLED, REFUNDED, EXPIRED, PENDING_CASH
--   payment_method_enum                : M_PESA, AIRTEL_MONEY, MIXX_BY_YAS, HALOPESA, CARD, CASH, CRDB, NMB
--   restaurant_branches.operational_mode: branch_operational_mode_enum ('OPEN','BUSY','PAUSED','CLOSED')
-- ============================================================================

CREATE TEMP TABLE _p73_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_ops        UUID := '11111111-7300-7300-8500-000000000001';
    v_cust_new   UUID := '11111111-7300-7300-8500-000000000002';
    v_cust_ret   UUID := '11111111-7300-7300-8500-000000000003';
    v_owner      UUID := '11111111-7300-7300-8500-000000000004';

    v_rest_open  VARCHAR(80) := 'rest_p73_open';
    v_rest_closed VARCHAR(80) := 'rest_p73_closed';
    v_rest_risk  VARCHAR(80) := 'rest_p73_risk';

    v_br_open    UUID := '22222222-7300-7300-8500-000000000001';
    v_br_closed  UUID := '22222222-7300-7300-8500-000000000002';
    v_br_risk    UUID := '22222222-7300-7300-8500-000000000003';

    v_item_cheap VARCHAR(80) := 'item_p73_5000';
    v_item_over  VARCHAR(80) := 'item_p73_5001';
    v_item_now   VARCHAR(80) := 'item_p73_now';
    v_item_other VARCHAR(80) := 'item_p73_other';

    v_dp_now_s   TIME := '05:00:00'::TIME;
    v_dp_now_e   TIME := '10:00:00'::TIME;
    v_dp_off_s   TIME := '11:00:00'::TIME;
    v_dp_off_e   TIME := '15:00:00'::TIME;

    v_promo_first UUID;
    v_promo_deal  UUID;
    v_promo_risk  UUID;

    v_feed       JSONB;
    v_offers     JSONB;
    v_cnt        INTEGER;
    v_cnt2       INTEGER;
    v_rec        RECORD;
    v_failed     INTEGER := 0;
BEGIN
    -- ========================================================================
    -- 0. Deterministic Fixtures (Rule H, I & N)
    -- ========================================================================
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_ops,      '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ops@p73.test',     'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P73 Ops","phone":"+255712730001"}'::jsonb),
            (v_cust_new, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'custnew@p73.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P73 New","phone":"+255712730002"}'::jsonb),
            (v_cust_ret, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'custret@p73.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P73 Ret","phone":"+255712730003"}'::jsonb),
            (v_owner,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p73.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P73 Owner","phone":"+255712730004"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
        VALUES
            (v_ops,      'ops@p73.test',     'P73 Ops',   '+255712730001', TRUE, 'OPERATIONS',       ARRAY['OPERATIONS'::public.user_role_enum],       'ACTIVE'),
            (v_cust_new, 'custnew@p73.test', 'P73 New',   '+255712730002', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_cust_ret, 'custret@p73.test', 'P73 Ret',   '+255712730003', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_owner,    'owner@p73.test',   'P73 Owner', '+255712730004', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE')
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name, email = EXCLUDED.email, phone = EXCLUDED.phone,
            is_phone_verified = EXCLUDED.is_phone_verified, role = EXCLUDED.role, roles = EXCLUDED.roles, status = 'ACTIVE';

        INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status, launched_at, health_level)
        VALUES
            (v_rest_open,   'P73 Open Grill',   'p73-open',   'Swahili', 'Sinza', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '60 days', 'GOOD'),
            (v_rest_closed, 'P73 Closed Grill', 'p73-closed', 'Swahili', 'Sinza', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '60 days', 'GOOD'),
            (v_rest_risk,   'P73 Risk Grill',   'p73-risk',   'Swahili', 'Sinza', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '60 days', 'AT_RISK')
        ON CONFLICT (id) DO UPDATE SET health_level = EXCLUDED.health_level;

        INSERT INTO public.restaurant_branches (
            id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
            is_active, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled,
            opening_hours, portal_heartbeat_at
        ) VALUES
            (v_br_open,   v_rest_open,   'Open Main',   'Sinza', 'Sinza', 'Kinondoni', '+255712730010', -6.7790, 39.2250, TRUE, 'OPEN',   TRUE, TRUE, TRUE, '{"mon_fri":"00:00-23:59","sat_sun":"00:00-23:59"}'::jsonb, now()),
            (v_br_closed, v_rest_closed, 'Closed Main', 'Sinza', 'Sinza', 'Kinondoni', '+255712730011', -6.7791, 39.2251, TRUE, 'CLOSED', TRUE, TRUE, TRUE, '{"mon_fri":"00:00-23:59","sat_sun":"00:00-23:59"}'::jsonb, now()),
            (v_br_risk,   v_rest_risk,   'Risk Main',   'Sinza', 'Sinza', 'Kinondoni', '+255712730012', -6.7792, 39.2252, TRUE, 'OPEN',   TRUE, TRUE, TRUE, '{"mon_fri":"00:00-23:59","sat_sun":"00:00-23:59"}'::jsonb, now())
        ON CONFLICT (id) DO UPDATE SET operational_mode = EXCLUDED.operational_mode;

        INSERT INTO public.restaurant_members (restaurant_id, user_id, role, is_active, permissions)
        VALUES
            (v_rest_open, v_owner, 'OWNER', TRUE, ARRAY['ALL']),
            (v_rest_closed, v_owner, 'OWNER', TRUE, ARRAY['ALL']),
            (v_rest_risk, v_owner, 'OWNER', TRUE, ARRAY['ALL'])
        ON CONFLICT DO NOTHING;

        INSERT INTO public.menu_items (id, restaurant_id, name_en, name_sw, price_tzs, is_available, is_archived, daypart_start, daypart_end)
        VALUES
            (v_item_cheap, v_rest_open, 'P73 Budget Wali', 'Wali Nafuu', 5000, TRUE, FALSE, NULL, NULL),
            (v_item_over,  v_rest_open, 'P73 Over 5K',     'Zaidi 5K',   5001, TRUE, FALSE, NULL, NULL),
            (v_item_now,   v_rest_open, 'P73 Right Now',   'Sasa Hivi',  7000, TRUE, FALSE, v_dp_now_s, v_dp_now_e),
            (v_item_other, v_rest_open, 'P73 Off Hour',    'Muda Mwingine', 7000, TRUE, FALSE, v_dp_off_s, v_dp_off_e)
        ON CONFLICT (id) DO UPDATE SET daypart_start = EXCLUDED.daypart_start, daypart_end = EXCLUDED.daypart_end, price_tzs = EXCLUDED.price_tzs;

        INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, dining_option, status, payment_status, payment_method, subtotal_tzs, service_fee_tzs, delivery_fee_tzs, total_tzs, created_at)
        VALUES
            ('ord_p73_comp_open',   'MLO-P73-001', v_cust_ret, v_rest_open,   v_br_open,   'Takeaway', 'COMPLETED', 'SUCCESS', 'M_PESA', 5000, 200, 0, 5200, now() - INTERVAL '2 days'),
            ('ord_p73_comp_closed', 'MLO-P73-002', v_cust_ret, v_rest_closed, v_br_closed, 'Takeaway', 'COMPLETED', 'SUCCESS', 'M_PESA', 5000, 200, 0, 5200, now() - INTERVAL '1 day'),
            ('ord_p73_pend_open',   'MLO-P73-003', v_cust_ret, v_rest_open,   v_br_open,   'Takeaway', 'PENDING',   'PENDING', 'M_PESA', 5000, 200, 0, 5200, now() - INTERVAL '1 hour')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.order_items (id, order_id, menu_item_id, item_name, item_name_snapshot, unit_price_tzs, price_snapshot, quantity, total_price_tzs)
        VALUES
            ('oi_p73_1', 'ord_p73_comp_open',   v_item_cheap, 'P73 Budget Wali', 'P73 Budget Wali', 5000, 5000, 1, 5000),
            ('oi_p73_2', 'ord_p73_comp_closed', v_item_cheap, 'P73 Budget Wali', 'P73 Budget Wali', 5000, 5000, 1, 5000)
        ON CONFLICT (id) DO NOTHING;

        UPDATE public.platform_operational_settings SET maintenance_mode = FALSE, orders_paused = FALSE, promotions_enabled = TRUE WHERE id = TRUE;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- ========================================================================
    -- GROUP 1: Order again lists only own COMPLETED orders & skips closed restaurants
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_ret, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_feed := public.get_home_feed(p_lat => -6.7790, p_lng => 39.2250, p_service => 'PICKUP');
        RESET ROLE;

        SELECT COUNT(*) INTO v_cnt
        FROM jsonb_array_elements(v_feed->'order_again') elem
        WHERE elem->>'order_id' = 'ord_p73_comp_open';

        SELECT COUNT(*) INTO v_cnt2
        FROM jsonb_array_elements(v_feed->'order_again') elem
        WHERE elem->>'order_id' IN ('ord_p73_comp_closed', 'ord_p73_pend_open');

        IF v_cnt <> 1 OR v_cnt2 <> 0 THEN
            RAISE EXCEPTION 'Expected only open completed order (got open=%, closed/pend=%)', v_cnt, v_cnt2;
        END IF;

        -- Positive control: cust_new has 0 orders -> empty order_again
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_new, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_feed := public.get_home_feed(p_lat => -6.7790, p_lng => 39.2250, p_service => 'PICKUP');
        RESET ROLE;
        IF jsonb_array_length(v_feed->'order_again') <> 0 THEN
            RAISE EXCEPTION 'cust_new should have 0 order_again entries';
        END IF;

        INSERT INTO _p73_results VALUES (1, 'Order again: own COMPLETED open-branch orders only', TRUE, 'open=1, closed/pending=0');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p73_results VALUES (1, 'Order again: own COMPLETED open-branch orders only', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 2: Right now daypart rail (08:00 & 13:00 EAT) & Under TZS 5,000 budget rail
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_new, 'role', 'authenticated', 'aal', 'aal1')::text, true);

        -- 08:00 EAT -> breakfast (05:00-10:00) shown, lunch (11:00-15:00) hidden
        v_feed := public.get_home_feed(
            p_lat => -6.7790, p_lng => 39.2250, p_service => 'PICKUP',
            p_now => '2026-12-17 08:00:00+03'::timestamptz
        );
        SELECT COUNT(*) INTO v_cnt FROM jsonb_array_elements(v_feed->'right_now_dishes') e WHERE e->>'menu_item_id' = v_item_now;
        SELECT COUNT(*) INTO v_cnt2 FROM jsonb_array_elements(v_feed->'right_now_dishes') e WHERE e->>'menu_item_id' = v_item_other;
        IF v_cnt <> 1 OR v_cnt2 <> 0 THEN
            RAISE EXCEPTION '08:00 EAT daypart mismatch: breakfast=%, lunch=%', v_cnt, v_cnt2;
        END IF;

        -- 13:00 EAT -> lunch (11:00-15:00) shown, breakfast (05:00-10:00) hidden
        v_feed := public.get_home_feed(
            p_lat => -6.7790, p_lng => 39.2250, p_service => 'PICKUP',
            p_now => '2026-12-17 13:00:00+03'::timestamptz
        );
        SELECT COUNT(*) INTO v_cnt FROM jsonb_array_elements(v_feed->'right_now_dishes') e WHERE e->>'menu_item_id' = v_item_other;
        SELECT COUNT(*) INTO v_cnt2 FROM jsonb_array_elements(v_feed->'right_now_dishes') e WHERE e->>'menu_item_id' = v_item_now;
        RESET ROLE;
        IF v_cnt <> 1 OR v_cnt2 <> 0 THEN
            RAISE EXCEPTION '13:00 EAT daypart mismatch: lunch=%, breakfast=%', v_cnt, v_cnt2;
        END IF;

        -- Under TZS 5,000: v_item_cheap (5000) included, v_item_over (5001) excluded
        SELECT COUNT(*) INTO v_cnt FROM jsonb_array_elements(v_feed->'under_5000_dishes') e WHERE e->>'menu_item_id' = v_item_cheap;
        SELECT COUNT(*) INTO v_cnt2 FROM jsonb_array_elements(v_feed->'under_5000_dishes') e WHERE e->>'menu_item_id' = v_item_over;
        IF v_cnt <> 1 OR v_cnt2 <> 0 THEN
            RAISE EXCEPTION 'Under 5000 rail mismatch: cheap=%, over=%', v_cnt, v_cnt2;
        END IF;

        INSERT INTO _p73_results VALUES (2, 'Right now daypart (08:00 & 13:00 EAT) & Under TZS 5,000 rails', TRUE, '08:00=breakfast, 13:00=lunch, <=5000 OK');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p73_results VALUES (2, 'Right now daypart (08:00 & 13:00 EAT) & Under TZS 5,000 rails', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 3: Offer eligibility (FIRST_ORDER hidden from returning), DISH_DEAL, has_offer & AT_RISK boost exclusion
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_promo_first := (public.create_promotion_secure(
            p_owner_type => 'RESTAURANT',
            p_restaurant_id => v_rest_open,
            p_kind => 'FIRST_ORDER_AT_RESTAURANT',
            p_audience => 'NEW_TO_RESTAURANT',
            p_starts_at => now() - INTERVAL '1 hour',
            p_ends_at => now() + INTERVAL '1 day',
            p_discount_fixed_tzs => 1500,
            p_restaurant_share_pct => 100,
            p_platform_share_pct => 0
        ))->>'promotion_id';

        v_promo_deal := (public.create_promotion_secure(
            p_owner_type => 'RESTAURANT',
            p_restaurant_id => v_rest_open,
            p_kind => 'DISH_DEAL',
            p_menu_item_id => v_item_cheap,
            p_starts_at => now() - INTERVAL '1 hour',
            p_ends_at => now() + INTERVAL '1 day',
            p_discount_percent => 20,
            p_restaurant_share_pct => 100,
            p_platform_share_pct => 0
        ))->>'promotion_id';

        v_promo_risk := (public.create_promotion_secure(
            p_owner_type => 'RESTAURANT',
            p_restaurant_id => v_rest_risk,
            p_kind => 'SPEND_X_SAVE_Y',
            p_starts_at => now() - INTERVAL '1 hour',
            p_ends_at => now() + INTERVAL '1 day',
            p_discount_fixed_tzs => 1000,
            p_restaurant_share_pct => 100,
            p_platform_share_pct => 0
        ))->>'promotion_id';
        RESET ROLE;

        -- Returning customer (cust_ret) MUST NOT see FIRST_ORDER_AT_RESTAURANT, MUST see DISH_DEAL (5000 -> 4000)
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_ret, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_offers := public.get_active_offers_for_branches(ARRAY[v_br_open]);
        RESET ROLE;

        SELECT COUNT(*) INTO v_cnt FROM jsonb_array_elements(v_offers) o WHERE o->>'promotion_id' = v_promo_first::TEXT;
        SELECT COUNT(*) INTO v_cnt2 FROM jsonb_array_elements(v_offers) o WHERE o->>'promotion_id' = v_promo_deal::TEXT AND (o->>'original_price_tzs')::INTEGER = 5000 AND (o->>'deal_price_tzs')::INTEGER = 4000;
        IF v_cnt <> 0 OR v_cnt2 <> 1 THEN
            RAISE EXCEPTION 'Returning customer offer mismatch: first=%, deal=%', v_cnt, v_cnt2;
        END IF;

        -- New customer (cust_new) MUST see FIRST_ORDER_AT_RESTAURANT (positive control) and no budget_tzs/spent_tzs leaked
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust_new, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_offers := public.get_active_offers_for_branches(ARRAY[v_br_open]);
        RESET ROLE;
        SELECT COUNT(*) INTO v_cnt FROM jsonb_array_elements(v_offers) o WHERE o->>'promotion_id' = v_promo_first::TEXT AND NOT (o ? 'budget_tzs') AND NOT (o ? 'spent_tzs');
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'New customer should see FIRST_ORDER without budget/spent columns';
        END IF;

        -- Discovery feed: has_offer filter & PRICE_LOW sort
        SELECT COUNT(*) INTO v_cnt
        FROM public.get_discovery_feed(-6.7790, 39.2250, 'PICKUP', 'PRICE_LOW', '{"has_offer":true}'::jsonb, NULL, 20)
        WHERE branch_id = v_br_open;
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'Expected open branch in has_offer + PRICE_LOW discovery feed';
        END IF;

        -- AT_RISK restaurant (v_br_risk) stays ranked below GOOD restaurant (v_br_open) even with an active offer
        SELECT MIN(CASE WHEN branch_id = v_br_open THEN rank_position END),
               MIN(CASE WHEN branch_id = v_br_risk THEN rank_position END)
        INTO v_cnt, v_cnt2
        FROM public.get_discovery_feed(-6.7790, 39.2250, 'PICKUP', 'RECOMMENDED', '{}'::jsonb, NULL, 20);
        IF v_cnt IS NULL OR v_cnt2 IS NULL OR v_cnt >= v_cnt2 THEN
            RAISE EXCEPTION 'AT_RISK restaurant (%) must not outrank GOOD restaurant (%) via offer boost', v_cnt2, v_cnt;
        END IF;

        INSERT INTO _p73_results VALUES (3, 'Offer badge eligibility, DISH_DEAL prices, has_offer & AT_RISK boost guard', TRUE, 'All checks passed');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p73_results VALUES (3, 'Offer badge eligibility, DISH_DEAL prices, has_offer & AT_RISK boost guard', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Print summary and fail transaction if any group failed
    -- ========================================================================
    FOR v_rec IN SELECT * FROM _p73_results ORDER BY grp LOOP
        RAISE NOTICE '% [%]: % — %',
            CASE WHEN v_rec.passed THEN 'PASS' ELSE 'FAIL' END,
            v_rec.grp,
            v_rec.name,
            COALESCE(v_rec.detail, '');
        IF NOT v_rec.passed THEN
            v_failed := v_failed + 1;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION '% P7-3 test group(s) failed', v_failed;
    END IF;
END $$;

ROLLBACK;
