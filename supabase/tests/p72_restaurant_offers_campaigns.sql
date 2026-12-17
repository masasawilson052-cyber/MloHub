\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P7-2 SQL Test Pack: Restaurant Offers, Price-Inflation Guard & Admin Campaigns
--
-- Authoritative Enum & CHECK Constraint Reference (Rule I):
--   user_role_enum                     : CUSTOMER, RESTAURANT_OWNER, RESTAURANT_STAFF, ADMIN,
--                                        SUPER_ADMIN, FINANCE, OPERATIONS, SUPPORT, MODERATOR,
--                                        ONBOARDING, VIEWER
--   order_status_enum                  : PENDING, ACCEPTED, PREPARING, READY, OUT_FOR_DELIVERY, COMPLETED, CANCELLED
--   payment_status_enum                : PENDING, SUCCESS, FAILED, CANCELLED, REFUNDED, EXPIRED, PENDING_CASH
--   payment_method_enum                : M_PESA, AIRTEL_MONEY, MIXX_BY_YAS, HALOPESA, CARD, CASH, CRDB, NMB
-- ============================================================================

CREATE TEMP TABLE _p72_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_ops        UUID := '11111111-7200-7200-8500-000000000001';
    v_owner_a    UUID := '11111111-7200-7200-8500-000000000002';
    v_mgr_a      UUID := '11111111-7200-7200-8500-000000000003';
    v_staff_a    UUID := '11111111-7200-7200-8500-000000000004';
    v_cust       UUID := '11111111-7200-7200-8500-000000000005';

    v_rest_a     VARCHAR(80) := 'rest_p72_a';
    v_rest_b     VARCHAR(80) := 'rest_p72_b';
    v_br_a       UUID := '22222222-7200-7200-8500-000000000001';
    v_br_b       UUID := '22222222-7200-7200-8500-000000000002';

    v_dish_ok    VARCHAR(80) := 'item_p72_ok';
    v_dish_raise VARCHAR(80) := 'item_p72_raised';

    v_promo_id   UUID;
    v_promo_b    UUID;
    v_ord        JSONB;
    v_list       JSONB;
    v_cnt        INTEGER;
    v_blocked    BOOLEAN;
    v_rec        RECORD;
    v_failed     INTEGER := 0;
BEGIN
    -- ========================================================================
    -- 0. Deterministic Fixtures (Rule H, I & N)
    -- ========================================================================
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_ops,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ops@p72.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P72 Ops","phone":"+255712720001"}'::jsonb),
            (v_owner_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'own@p72.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P72 Owner","phone":"+255712720002"}'::jsonb),
            (v_mgr_a,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr@p72.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P72 Mgr","phone":"+255712720003"}'::jsonb),
            (v_staff_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'stf@p72.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P72 Staff","phone":"+255712720004"}'::jsonb),
            (v_cust,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust@p72.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P72 Cust","phone":"+255712720005"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
        VALUES
            (v_ops,     'ops@p72.test',   'P72 Ops',   '+255712720001', TRUE, 'OPERATIONS',       ARRAY['OPERATIONS'::public.user_role_enum],       'ACTIVE'),
            (v_owner_a, 'own@p72.test',   'P72 Owner', '+255712720002', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE'),
            (v_mgr_a,   'mgr@p72.test',   'P72 Mgr',   '+255712720003', TRUE, 'RESTAURANT_STAFF', ARRAY['RESTAURANT_STAFF'::public.user_role_enum], 'ACTIVE'),
            (v_staff_a, 'stf@p72.test',   'P72 Staff', '+255712720004', TRUE, 'RESTAURANT_STAFF', ARRAY['RESTAURANT_STAFF'::public.user_role_enum], 'ACTIVE'),
            (v_cust,    'cust@p72.test',  'P72 Cust',  '+255712720005', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE')
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name, email = EXCLUDED.email, phone = EXCLUDED.phone,
            is_phone_verified = EXCLUDED.is_phone_verified, role = EXCLUDED.role, roles = EXCLUDED.roles, status = 'ACTIVE';

        INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status, launched_at, health_level)
        VALUES
            (v_rest_a, 'P72 Good Kitchen', 'p72-a', 'Swahili', 'Sinza', v_owner_a, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '30 days', 'GOOD'),
            (v_rest_b, 'P72 Risk Kitchen', 'p72-b', 'Swahili', 'Sinza', v_owner_a, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '30 days', 'AT_RISK')
        ON CONFLICT (id) DO UPDATE SET health_level = EXCLUDED.health_level;

        INSERT INTO public.restaurant_branches (
            id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
            is_active, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled,
            opening_hours, portal_heartbeat_at
        ) VALUES
            (v_br_a, v_rest_a, 'Branch A', 'Sinza', 'Sinza', 'Kinondoni', '+255712720010', -6.7790, 39.2250, TRUE, 'OPEN', TRUE, TRUE, TRUE, '{"mon_fri":"00:00-23:59","sat_sun":"00:00-23:59"}'::jsonb, now()),
            (v_br_b, v_rest_b, 'Branch B', 'Sinza', 'Sinza', 'Kinondoni', '+255712720011', -6.7791, 39.2251, TRUE, 'OPEN', TRUE, TRUE, TRUE, '{"mon_fri":"00:00-23:59","sat_sun":"00:00-23:59"}'::jsonb, now())
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_members (restaurant_id, user_id, role, is_active, status, permissions)
        VALUES
            (v_rest_a, v_owner_a, 'OWNER',   TRUE, 'ACTIVE', ARRAY['ALL']),
            (v_rest_a, v_mgr_a,   'MANAGER', TRUE, 'ACTIVE', ARRAY['MANAGE_MENU','MANAGE_ORDERS']),
            (v_rest_a, v_staff_a, 'STAFF',   TRUE, 'ACTIVE', ARRAY['VIEW_ORDERS']),
            (v_rest_b, v_owner_a, 'OWNER',   TRUE, 'ACTIVE', ARRAY['ALL'])
        ON CONFLICT DO NOTHING;

        INSERT INTO public.menu_items (id, restaurant_id, name_en, name_sw, price_tzs, is_available, is_archived)
        VALUES
            (v_dish_ok,    v_rest_a, 'P72 Pilau',   'Pilau',   10000, TRUE, FALSE),
            (v_dish_raise, v_rest_a, 'P72 Biryani', 'Biriani', 10000, TRUE, FALSE)
        ON CONFLICT (id) DO NOTHING;

        UPDATE public.platform_operational_settings SET maintenance_mode = FALSE, orders_paused = FALSE, promotions_enabled = TRUE WHERE id = TRUE;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- ========================================================================
    -- GROUP 1: RBAC (MANAGER allowed, STAFF refused), invalid branch, 51% refused, max 5 active refused
    -- ========================================================================
    BEGIN
        -- STAFF refused
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_staff_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.create_restaurant_promotion_secure(
                p_restaurant_id => v_rest_a, p_kind => 'SPEND_X_SAVE_Y',
                p_starts_at => now(), p_ends_at => now() + INTERVAL '7 days',
                p_discount_fixed_tzs => 1000
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%OWNER_OR_MANAGER_REQUIRED%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'STAFF must be refused create_restaurant_promotion_secure'; END IF;

        -- MANAGER allowed (positive control)
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_promo_id := (public.create_restaurant_promotion_secure(
            p_restaurant_id => v_rest_a, p_kind => 'SPEND_X_SAVE_Y',
            p_starts_at => now() - INTERVAL '1 hour', p_ends_at => now() + INTERVAL '7 days',
            p_min_subtotal_tzs => 5000, p_discount_fixed_tzs => 1000
        ))->>'promotion_id';

        -- Branch of another restaurant refused
        v_blocked := FALSE;
        BEGIN
            PERFORM public.create_restaurant_promotion_secure(
                p_restaurant_id => v_rest_a, p_kind => 'SPEND_X_SAVE_Y',
                p_starts_at => now(), p_ends_at => now() + INTERVAL '7 days',
                p_branch_ids => ARRAY[v_br_b], p_discount_fixed_tzs => 1000
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%INVALID_BRANCH%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Foreign branch_id must be refused'; END IF;

        -- 51% refused
        v_blocked := FALSE;
        BEGIN
            PERFORM public.create_restaurant_promotion_secure(
                p_restaurant_id => v_rest_a, p_kind => 'DISH_DEAL',
                p_starts_at => now(), p_ends_at => now() + INTERVAL '7 days',
                p_menu_item_id => v_dish_ok, p_discount_percent => 51
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%INVALID_DISCOUNT_PERCENT%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION '51%% discount must be refused'; END IF;

        -- Create 4 more active offers (total = 5), then 6th MUST be refused
        FOR i IN 2..5 LOOP
            PERFORM public.create_restaurant_promotion_secure(
                p_restaurant_id => v_rest_a, p_kind => 'FREE_DELIVERY',
                p_starts_at => now(), p_ends_at => now() + INTERVAL '7 days',
                p_min_subtotal_tzs => 10000
            );
        END LOOP;
        v_blocked := FALSE;
        BEGIN
            PERFORM public.create_restaurant_promotion_secure(
                p_restaurant_id => v_rest_a, p_kind => 'FREE_DELIVERY',
                p_starts_at => now(), p_ends_at => now() + INTERVAL '7 days',
                p_min_subtotal_tzs => 10000
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%MAX_ACTIVE_PROMOS_REACHED%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION '6th active offer must be refused'; END IF;

        -- End the 4 extra promos so later groups have room
        UPDATE public.promotions SET status = 'ENDED' WHERE restaurant_id = v_rest_a AND id <> v_promo_id;
        INSERT INTO _p72_results VALUES (1, 'RBAC (MANAGER vs STAFF), branch guard, 51% guard & max 5 active', TRUE, 'All checks passed');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p72_results VALUES (1, 'RBAC (MANAGER vs STAFF), branch guard, 51% guard & max 5 active', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 2: Price-inflation guard (raised price refused; unchanged accepted) & COMPLETED-only results
    -- ========================================================================
    BEGIN
        -- Raise price on v_dish_raise -> trigger logs menu_item_price_history
        UPDATE public.menu_items SET price_tzs = 12000 WHERE id = v_dish_raise;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.create_restaurant_promotion_secure(
                p_restaurant_id => v_rest_a, p_kind => 'DISH_DEAL',
                p_starts_at => now(), p_ends_at => now() + INTERVAL '7 days',
                p_menu_item_id => v_dish_raise, p_discount_percent => 20
            );
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%PROMO_PRICE_RECENTLY_RAISED%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Recently raised dish must be refused with PROMO_PRICE_RECENTLY_RAISED'; END IF;

        -- Positive control: unchanged dish accepted
        v_promo_id := (public.create_restaurant_promotion_secure(
            p_restaurant_id => v_rest_a, p_kind => 'DISH_DEAL',
            p_starts_at => now() - INTERVAL '1 hour', p_ends_at => now() + INTERVAL '7 days',
            p_menu_item_id => v_dish_ok, p_discount_percent => 20
        ))->>'promotion_id';
        RESET ROLE;

        -- Place an order with v_promo_id (COMPLETED) and verify list_restaurant_promotions_secure results
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_ord := public.create_order_secure(
            p_branch_id => v_br_a,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_dish_ok, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'p72_g2_ord1',
            p_payment_method => 'M_PESA'::public.payment_method_enum
        );
        RESET ROLE;
        UPDATE public.orders SET status = 'ACCEPTED', accepted_at = now() WHERE id = (v_ord->>'order_id');
        UPDATE public.orders SET status = 'PREPARING' WHERE id = (v_ord->>'order_id');
        UPDATE public.orders SET status = 'READY' WHERE id = (v_ord->>'order_id');
        UPDATE public.orders SET status = 'COMPLETED', completed_at = now() WHERE id = (v_ord->>'order_id');

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_list := public.list_restaurant_promotions_secure(v_rest_a);
        RESET ROLE;

        SELECT COUNT(*) INTO v_cnt
        FROM jsonb_array_elements(v_list) elem
        WHERE elem->>'id' = v_promo_id::TEXT
          AND (elem->'results'->>'orders_count')::INTEGER = 1
          AND (elem->'results'->>'new_customers_count')::INTEGER = 1;
        IF v_cnt <> 1 THEN
            RAISE EXCEPTION 'Expected COMPLETED results orders=1, new_cust=1, got %', v_list;
        END IF;

        INSERT INTO _p72_results VALUES (2, 'Price-inflation guard & COMPLETED-only offer results', TRUE, 'raised refused, unchanged accepted, results=1');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p72_results VALUES (2, 'Price-inflation guard & COMPLETED-only offer results', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 3: Admin pause (audited + notifies owner) & Boost refused for AT_RISK restaurant
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_promo_b := (public.create_restaurant_promotion_secure(
            p_restaurant_id => v_rest_b, p_kind => 'SPEND_X_SAVE_Y',
            p_starts_at => now() - INTERVAL '1 hour', p_ends_at => now() + INTERVAL '7 days',
            p_discount_fixed_tzs => 1000
        ))->>'promotion_id';
        RESET ROLE;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);

        -- Boost refused for AT_RISK restaurant
        v_blocked := FALSE;
        BEGIN
            PERFORM public.admin_boost_promotion_secure(p_promotion_id => v_promo_b, p_platform_share_pct => 50);
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM LIKE '%PROMO_BOOST_INELIGIBLE_HEALTH%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Boost must be refused for AT_RISK restaurant'; END IF;

        -- Positive control: boost succeeds for GOOD restaurant
        PERFORM public.admin_boost_promotion_secure(p_promotion_id => v_promo_id, p_platform_share_pct => 50);

        -- Admin pause audited + notifies owner
        PERFORM public.admin_pause_promotion_secure(p_promotion_id => v_promo_b, p_reason => 'Misleading terms');
        RESET ROLE;

        SELECT COUNT(*) INTO v_cnt FROM public.audit_logs WHERE action = 'ADMIN_PAUSE_PROMOTION' AND target_id = v_promo_b::TEXT;
        IF v_cnt <> 1 THEN RAISE EXCEPTION 'Expected audit_logs row for ADMIN_PAUSE_PROMOTION'; END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.notifications WHERE user_id = v_owner_a AND type = 'PROMOTION_PAUSED_BY_ADMIN';
        IF v_cnt < 1 THEN RAISE EXCEPTION 'Expected owner notification on admin pause'; END IF;

        INSERT INTO _p72_results VALUES (3, 'Admin pause (audit + owner notif) & AT_RISK boost refusal', TRUE, 'All checks passed');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p72_results VALUES (3, 'Admin pause (audit + owner notif) & AT_RISK boost refusal', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- Print summary and fail transaction if any group failed
    -- ========================================================================
    FOR v_rec IN SELECT * FROM _p72_results ORDER BY grp LOOP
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
        RAISE EXCEPTION '% P7-2 test group(s) failed', v_failed;
    END IF;
END $$;

ROLLBACK;
