-- ============================================================================
-- UI-16 SQL TESTS: search_food_discovery (p_max_eta_min, total_count) & search_suggest
-- ============================================================================
BEGIN;

CREATE TEMP TABLE _ui16_results (
    grp TEXT,
    status TEXT
);

DO $$
DECLARE
    v_owner   UUID := '11111111-1600-1600-1600-000000000001';
    v_rest1   VARCHAR(80) := 'rest-ui16-open';
    v_rest2   VARCHAR(80) := 'rest-ui16-far';
    v_rest_h  VARCHAR(80) := 'rest-ui16-hidden';
    v_branch1 UUID := '22222222-1600-1600-1600-000000000001';
    v_branch2 UUID := '22222222-1600-1600-1600-000000000002';
    v_branchh UUID := '22222222-1600-1600-1600-000000000003';
    v_cat1    UUID := '33333333-1600-1600-1600-000000000001';
    v_cat2    UUID := '33333333-1600-1600-1600-000000000002';
    v_d1      VARCHAR(80) := 'dish-ui16-pilau1';
    v_d2      VARCHAR(80) := 'dish-ui16-pilau2';
    v_d3      VARCHAR(80) := 'dish-ui16-chipsi';
    v_dh      VARCHAR(80) := 'dish-ui16-hidden';
    v_suggest JSONB;
    v_cnt     INTEGER;
    v_total   BIGINT;
    v_day     INTEGER;
BEGIN
    INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data, aud, role, created_at, updated_at)
    VALUES (v_owner, 'ui16own@test.local', '{}'::jsonb, '{}'::jsonb, 'authenticated', 'authenticated', now(), now())
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, full_name, phone, role, language, is_phone_verified)
    VALUES (v_owner, 'UI16 Owner', '+255754160001', 'RESTAURANT_OWNER'::public.user_role_enum, 'en', TRUE)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status, launched_at, cash_approved_by_admin)
    VALUES
        (v_rest1, 'Pilau Palace UI16', 'pilau-palace-ui16', 'Swahili', 'Sinza', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '10 days', TRUE),
        (v_rest2, 'Slow Pilau UI16', 'slow-pilau-ui16', 'Swahili', 'Kigamboni', v_owner, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '10 days', TRUE),
        (v_rest_h, 'Hidden Pilau UI16', 'hidden-pilau-ui16', 'Swahili', 'Sinza', v_owner, TRUE, FALSE, TRUE, FALSE, 'VERIFIED', 'PUBLISHED', NULL, TRUE)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.restaurant_branches (id, restaurant_id, name, ward, district, address, phone, latitude, longitude, is_active, operational_mode, delivery_enabled, pickup_enabled, base_prep_minutes, busy_delay_minutes)
    VALUES
        (v_branch1, v_rest1, 'Sinza', 'Sinza', 'Kinondoni', 'Sinza Mori', '+255712160011', -6.7700, 39.2400, TRUE, 'OPEN', TRUE, TRUE, 10, 0),
        (v_branch2, v_rest2, 'Slow', 'Kigamboni', 'Kigamboni', 'Ferry', '+255712160012', -6.8200, 39.3100, TRUE, 'BUSY', TRUE, TRUE, 55, 20),
        (v_branchh, v_rest_h, 'Hidden', 'Sinza', 'Kinondoni', 'Sinza', '+255712160013', -6.7700, 39.2400, TRUE, 'OPEN', TRUE, TRUE, 15, 0)
    ON CONFLICT (id) DO NOTHING;

    FOR v_day IN 0..6 LOOP
        INSERT INTO public.branch_operating_hours (branch_id, day_of_week, service_type, opens_at, closes_at, is_closed)
        VALUES
            (v_branch1, v_day, 'RESTAURANT_DELIVERY', '00:00', '23:59', FALSE),
            (v_branch2, v_day, 'RESTAURANT_DELIVERY', '00:00', '23:59', FALSE),
            (v_branchh, v_day, 'RESTAURANT_DELIVERY', '00:00', '23:59', FALSE)
        ON CONFLICT DO NOTHING;
    END LOOP;

    INSERT INTO public.menu_categories (id, restaurant_id, name_en, name_sw, display_order, is_active)
    VALUES
        (v_cat1, v_rest1, 'Mains', 'Vyakula', 1, TRUE),
        (v_cat2, v_rest2, 'Mains', 'Vyakula', 1, TRUE)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.menu_items (id, restaurant_id, category_id, name_en, name_sw, price_tzs, is_available, is_archived)
    VALUES
        (v_d1, v_rest1, v_cat1, 'Pilau ya kuku UI16', 'Pilau ya kuku UI16', 12000, TRUE, FALSE),
        (v_d2, v_rest2, v_cat2, 'Pilau ya nyama UI16', 'Pilau ya nyama UI16', 14000, TRUE, FALSE),
        (v_d3, v_rest1, v_cat1, 'Chipsi mayai UI16', 'Chipsi mayai UI16', 5000, TRUE, FALSE),
        (v_dh, v_rest_h, NULL, 'Pilau Secret UI16', 'Pilau Secret UI16', 9000, TRUE, FALSE)
    ON CONFLICT (id) DO NOTHING;

    -- Group 1: Anon privileges & typo ("pilua") + hidden filtering + no order counts
    BEGIN
        IF NOT has_function_privilege('anon', 'public.search_suggest(text, double precision, double precision, text, integer)', 'EXECUTE') THEN
            RAISE EXCEPTION 'anon must have EXECUTE on search_suggest';
        END IF;
        IF NOT has_function_privilege('anon', 'public.search_food_discovery(text, numeric, numeric, text, numeric, integer, integer, numeric, boolean, boolean, text[], text[], text, integer, integer, boolean, text, boolean, text, text[], integer)', 'EXECUTE') THEN
            RAISE EXCEPTION 'anon must have EXECUTE on search_food_discovery';
        END IF;

        PERFORM set_config('request.jwt.claims', '', true);
        v_suggest := public.search_suggest('pilua', -6.77, 39.24, 'DELIVERY', 8);
        IF v_suggest::TEXT NOT LIKE '%Pilau%' THEN
            RAISE EXCEPTION 'Expected pilua typo to suggest Pilau: %', v_suggest;
        END IF;
        IF v_suggest::TEXT LIKE '%Hidden%' THEN
            RAISE EXCEPTION 'Hidden restaurant must never appear in suggestions: %', v_suggest;
        END IF;
        IF v_suggest::TEXT LIKE '%orders_14d%' OR v_suggest::TEXT LIKE '%order_count%' THEN
            RAISE EXCEPTION 'Suggestions must never expose order counts: %', v_suggest;
        END IF;

        INSERT INTO _ui16_results VALUES ('Group 1: Anon access, typo matching, hidden filter, no order counts', 'PASS');
    END;

    -- Group 2: search_food_discovery total_count with offset & p_max_eta_min filter
    BEGIN
        SELECT COUNT(*)::INTEGER, MAX(total_count)
        INTO v_cnt, v_total
        FROM public.search_food_discovery(
            p_query => 'pilau',
            p_lat => -6.77,
            p_lng => 39.24,
            p_service => 'DELIVERY',
            p_entity => 'DISHES',
            p_limit => 1,
            p_offset => 1
        );
        IF v_cnt <> 1 OR COALESCE(v_total, 0) < 2 THEN
            RAISE EXCEPTION 'Expected 1 paged row with total_count >= 2, got cnt=%, total=%', v_cnt, v_total;
        END IF;

        -- p_max_eta_min = 35 excludes slow branch (base_prep 55 + busy 20)
        SELECT COUNT(*)::INTEGER
        INTO v_cnt
        FROM public.search_food_discovery(
            p_query => 'pilau',
            p_lat => -6.77,
            p_lng => 39.24,
            p_service => 'DELIVERY',
            p_entity => 'DISHES',
            p_max_eta_min => 35
        )
        WHERE restaurant_id = v_rest2;
        IF v_cnt <> 0 THEN
            RAISE EXCEPTION 'Expected p_max_eta_min=35 to exclude slow branch, got % rows', v_cnt;
        END IF;

        -- Synonym / Swahili check ("chips")
        SELECT COUNT(*)::INTEGER
        INTO v_cnt
        FROM public.search_food_discovery(
            p_query => 'chips',
            p_lat => -6.77,
            p_lng => 39.24,
            p_service => 'DELIVERY',
            p_entity => 'DISHES'
        )
        WHERE restaurant_id = v_rest1;
        IF v_cnt < 1 THEN
            RAISE EXCEPTION 'Expected chips synonym to find Chipsi mayai';
        END IF;

        INSERT INTO _ui16_results VALUES ('Group 2: total_count with offset, p_max_eta_min filter, synonyms', 'PASS');
    END;
END $$;

SELECT grp, status FROM _ui16_results;
ROLLBACK;
