-- ============================================================================
-- UI-06 SQL Test Pack: One Honest Delivery Time, Most Ordered, Order Again,
--                      Cart Suggestions, Filters & Drop-off/Utensils
-- ============================================================================

BEGIN;

CREATE TEMP TABLE _ui06_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_cust1       UUID := '11111111-0600-0600-0600-000000000001';
    v_cust2       UUID := '11111111-0600-0600-0600-000000000002';
    v_owner1      UUID := '11111111-0600-0600-0600-000000000003';
    v_owner2      UUID := '11111111-0600-0600-0600-000000000004';

    v_rest1       VARCHAR(80) := 'rest_ui06_main';
    v_rest2       VARCHAR(80) := 'rest_ui06_other';
    v_branch1     UUID := '22222222-0600-0600-0600-000000000001';
    v_branch2     UUID := '22222222-0600-0600-0600-000000000002';
    v_cat1        VARCHAR(80) := 'cat_ui06_1';
    v_item_a      VARCHAR(80) := 'item_ui06_a';
    v_item_b      VARCHAR(80) := 'item_ui06_b';
    v_item_c      VARCHAR(80) := 'item_ui06_c';
    v_item_d      VARCHAR(80) := 'item_ui06_d';
    v_item_unav   VARCHAR(80) := 'item_ui06_unav';
    v_item_other  VARCHAR(80) := 'item_ui06_other';
    v_zone1       UUID := '33333333-0600-0600-0600-000000000001';
    v_quote1      UUID := '44444444-0600-0600-0600-000000000001';
    v_quote2      UUID := '44444444-0600-0600-0600-000000000002';

    v_lat         DOUBLE PRECISION := -6.7700;
    v_lng         DOUBLE PRECISION := 39.2400;
    v_rec         RECORD;
    v_feed_eta    RECORD;
    v_search_eta  RECORD;
    v_page        JSONB;
    v_preview     JSONB;
    v_home        JSONB;
    v_sugg        JSONB;
    v_ord         JSONB;
    v_cnt         INTEGER;
    v_failed      INTEGER := 0;
BEGIN
    BEGIN
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_cust1,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c1@ui06.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"UI06 Cust1","phone":"+255712060001"}'::jsonb),
            (v_cust2,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c2@ui06.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"UI06 Cust2","phone":"+255712060002"}'::jsonb),
            (v_owner1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'o1@ui06.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"UI06 Owner1","phone":"+255712060003"}'::jsonb),
            (v_owner2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'o2@ui06.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"UI06 Owner2","phone":"+255712060004"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
        VALUES
            (v_cust1,  'c1@ui06.test', 'UI06 Cust1',  '+255712060001', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_cust2,  'c2@ui06.test', 'UI06 Cust2',  '+255712060002', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_owner1, 'o1@ui06.test', 'UI06 Owner1', '+255712060003', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE'),
            (v_owner2, 'o2@ui06.test', 'UI06 Owner2', '+255712060004', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE')
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name, email = EXCLUDED.email, phone = EXCLUDED.phone,
            is_phone_verified = TRUE, role = EXCLUDED.role, roles = EXCLUDED.roles, status = 'ACTIVE';

        INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, is_active, verification_status, launch_status, launched_at, cash_approved_by_admin, settlement_engine)
        VALUES
            (v_rest1, 'UI06 Pilau House',  'ui06-pilau', 'Swahili', 'Sinza', v_owner1, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '60 days', TRUE, 'V2'),
            (v_rest2, 'UI06 Other Place',  'ui06-other', 'Grill',   'Posta', v_owner2, TRUE, TRUE, TRUE, TRUE, 'VERIFIED', 'PUBLISHED', now() - INTERVAL '60 days', TRUE, 'V2')
        ON CONFLICT (id) DO UPDATE SET is_published = TRUE, is_active = TRUE, cash_approved_by_admin = TRUE, settlement_engine = 'V2';

        INSERT INTO public.restaurant_members (restaurant_id, user_id, role, status, is_active)
        VALUES
            (v_rest1, v_owner1, 'OWNER', 'ACTIVE', TRUE),
            (v_rest2, v_owner2, 'OWNER', 'ACTIVE', TRUE)
        ON CONFLICT DO NOTHING;

        INSERT INTO public.restaurant_branches (
            id, restaurant_id, name, ward, district, address, phone, latitude, longitude,
            is_active, operational_mode, delivery_enabled, pickup_enabled, base_prep_minutes, busy_delay_minutes
        ) VALUES
            (v_branch1, v_rest1, 'Sinza Main', 'Sinza', 'Kinondoni', 'Sinza Mori', '+255712060011', -6.7700, 39.2400, TRUE, 'OPEN', TRUE, TRUE, 20, 10),
            (v_branch2, v_rest2, 'Posta Main', 'Posta', 'Ilala',     'Posta Ave',  '+255712060012', -6.8160, 39.2890, TRUE, 'OPEN', TRUE, TRUE, 25, 10)
        ON CONFLICT (id) DO UPDATE SET
            operational_mode = 'OPEN', busy_delay_minutes = 10, base_prep_minutes = EXCLUDED.base_prep_minutes,
            latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude, is_active = TRUE;

        INSERT INTO public.branch_operating_hours (branch_id, service_type, day_of_week, opens_at, closes_at, is_closed)
        SELECT v_branch1, svc, d, '00:00'::TIME, '23:59'::TIME, FALSE
        FROM unnest(ARRAY['RESTAURANT_DELIVERY'::public.branch_service_type_enum, 'PICKUP'::public.branch_service_type_enum]) AS svc
        CROSS JOIN generate_series(0, 6) AS d
        ON CONFLICT (branch_id, service_type, day_of_week) DO UPDATE SET opens_at = '00:00'::TIME, closes_at = '23:59'::TIME, is_closed = FALSE;

        INSERT INTO public.branch_delivery_pricing (
            branch_id, pricing_mode, configuration_confirmed, base_fee_tzs, minimum_fee_tzs, maximum_fee_tzs,
            included_distance_meters, billing_increment_meters, fee_per_increment_tzs, max_delivery_distance_meters
        ) VALUES
            (v_branch1, 'ROUTE_DISTANCE', TRUE, 2000, 2000, 6000, 2000, 1000, 500, 8000),
            (v_branch2, 'ROUTE_DISTANCE', TRUE, 2500, 2500, 7000, 2000, 1000, 500, 8000)
        ON CONFLICT (branch_id) DO UPDATE SET configuration_confirmed = TRUE, max_delivery_distance_meters = 8000;

        INSERT INTO public.menu_categories (id, restaurant_id, name_en, name_sw, display_order, is_active)
        VALUES (v_cat1, v_rest1, 'Mains', 'Vyakula', 1, TRUE)
        ON CONFLICT (id) DO UPDATE SET is_active = TRUE;

        INSERT INTO public.menu_items (id, restaurant_id, category_id, name_en, name_sw, price_tzs, is_available, is_archived, photo_card_url)
        VALUES
            (v_item_a,     v_rest1, v_cat1, 'UI06 Pilau Nyama',   'Pilau Nyama',   12000, TRUE,  FALSE, 'https://cdn.example/pilau.webp'),
            (v_item_b,     v_rest1, v_cat1, 'UI06 Mishkaki',      'Mishkaki',       8000, TRUE,  FALSE, 'https://cdn.example/mish.webp'),
            (v_item_c,     v_rest1, v_cat1, 'UI06 Tamarind Juice','Juisi Ukwaju',   2500, TRUE,  FALSE, 'https://cdn.example/juice.webp'),
            (v_item_d,     v_rest1, v_cat1, 'UI06 Kachumbari',    'Kachumbari',     2000, TRUE,  FALSE, 'https://cdn.example/kachu.webp'),
            (v_item_unav,  v_rest1, v_cat1, 'UI06 Sold Out Dish', 'Haipatikani',    9000, FALSE, FALSE, 'https://cdn.example/unav.webp'),
            (v_item_other, v_rest2, NULL,   'UI06 Other Dish',    'Mwingine',       5000, TRUE,  FALSE, 'https://cdn.example/other.webp')
        ON CONFLICT (id) DO UPDATE SET price_tzs = EXCLUDED.price_tzs, is_available = EXCLUDED.is_available, is_archived = FALSE;

        -- Seed 6 historical completed orders for branch1 with 5 prep samples around 20 min + 1 outlier 300 min
        FOR i IN 1..6 LOOP
            INSERT INTO public.orders (
                id, order_number, user_id, restaurant_id, branch_id,
                status, payment_status, dining_option, subtotal_tzs, service_fee_tzs, delivery_fee_tzs, total_tzs,
                created_at, accepted_at, ready_at, completed_at
            ) VALUES (
                'ord_ui06_hist_' || i,
                'MLO-UI06-' || i,
                v_cust1, v_rest1, v_branch1,
                'COMPLETED', 'SUCCESS', 'Delivery', 12000, 500, 2000, 14500,
                now() - (i || ' days')::INTERVAL,
                now() - (i || ' days')::INTERVAL + INTERVAL '2 minutes',
                now() - (i || ' days')::INTERVAL + CASE WHEN i = 6 THEN INTERVAL '302 minutes' ELSE INTERVAL '22 minutes' END,
                now() - (i || ' days')::INTERVAL + INTERVAL '35 minutes'
            ) ON CONFLICT (id) DO NOTHING;

            -- item_a in all 6 orders (most ordered #1), item_b in 4 orders (co-occurs with item_a 4 times >= 3),
            -- item_c in 2 orders (excluded from most_ordered < 3, but priced <= 3000; wait make item_d 3 orders cheap fallback),
            -- item_unav in 5 orders (excluded because unavailable)
            INSERT INTO public.order_items (order_id, menu_item_id, item_name, item_name_snapshot, quantity, unit_price_tzs, total_price_tzs)
            VALUES ('ord_ui06_hist_' || i, v_item_a, 'UI06 Pilau Nyama', 'UI06 Pilau Nyama', 1, 12000, 12000)
            ON CONFLICT DO NOTHING;

            IF i <= 4 THEN
                INSERT INTO public.order_items (order_id, menu_item_id, item_name, item_name_snapshot, quantity, unit_price_tzs, total_price_tzs)
                VALUES ('ord_ui06_hist_' || i, v_item_b, 'UI06 Mishkaki', 'UI06 Mishkaki', 1, 8000, 8000)
                ON CONFLICT DO NOTHING;
            END IF;
            IF i <= 2 THEN
                INSERT INTO public.order_items (order_id, menu_item_id, item_name, item_name_snapshot, quantity, unit_price_tzs, total_price_tzs)
                VALUES ('ord_ui06_hist_' || i, v_item_c, 'UI06 Tamarind Juice', 'UI06 Tamarind Juice', 5, 2500, 12500)
                ON CONFLICT DO NOTHING;
            END IF;
            IF i <= 3 THEN
                INSERT INTO public.order_items (order_id, menu_item_id, item_name, item_name_snapshot, quantity, unit_price_tzs, total_price_tzs)
                VALUES ('ord_ui06_hist_' || i, v_item_d, 'UI06 Kachumbari', 'UI06 Kachumbari', 1, 2000, 2000)
                ON CONFLICT DO NOTHING;
            END IF;
            IF i <= 5 THEN
                INSERT INTO public.order_items (order_id, menu_item_id, item_name, item_name_snapshot, quantity, unit_price_tzs, total_price_tzs)
                VALUES ('ord_ui06_hist_' || i, v_item_unav, 'UI06 Sold Out Dish', 'UI06 Sold Out Dish', 1, 9000, 9000)
                ON CONFLICT DO NOTHING;
            END IF;
        END LOOP;

        INSERT INTO public.delivery_quotes (
            id, user_id, branch_id, pickup_latitude, pickup_longitude,
            destination_latitude, destination_longitude,
            distance_meters, duration_seconds, delivery_fee_tzs, expires_at
        ) VALUES
            (v_quote1, v_cust1, v_branch1, -6.7700, 39.2400, v_lat, v_lng, 1500, 300, 2000, now() + INTERVAL '1 hour'),
            (v_quote2, v_cust1, v_branch1, -6.7700, 39.2400, v_lat, v_lng, 1500, 300, 2000, now() + INTERVAL '1 hour')
        ON CONFLICT (id) DO UPDATE SET consumed_at = NULL, expires_at = now() + INTERVAL '1 hour';
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- Group 1: mlohub_eta_window table & outlier test
    BEGIN
        SELECT * INTO v_rec FROM public.mlohub_eta_window(20, 0, 5, 'DELIVERY');
        IF v_rec.eta_min <> 25 OR v_rec.eta_max <> 35 THEN
            RAISE EXCEPTION 'Expected normal delivery 25-35, got %-%', v_rec.eta_min, v_rec.eta_max;
        END IF;

        SELECT * INTO v_rec FROM public.mlohub_eta_window(20, 10, 5, 'DELIVERY');
        IF v_rec.eta_min <> 35 OR v_rec.eta_max <> 50 THEN
            RAISE EXCEPTION 'Expected busy delivery 35-50 (width 15), got %-%', v_rec.eta_min, v_rec.eta_max;
        END IF;

        SELECT * INTO v_rec FROM public.mlohub_eta_window(20, 0, 15, 'PICKUP');
        IF v_rec.eta_min <> 15 OR v_rec.eta_max <> 25 THEN
            RAISE EXCEPTION 'Expected pickup 15-25 (no handoff/travel), got %-%', v_rec.eta_min, v_rec.eta_max;
        END IF;

        SELECT * INTO v_rec FROM public.mlohub_eta_window(3, 0, 0, 'PICKUP');
        IF v_rec.eta_min <> 10 OR v_rec.eta_max <> 20 THEN
            RAISE EXCEPTION 'Expected clamped short prep 10-20, got %-%', v_rec.eta_min, v_rec.eta_max;
        END IF;

        IF ABS(public.mlohub_branch_prep_minutes(v_branch1, now()) - 20.0) > 0.5 THEN
            RAISE EXCEPTION 'Expected median prep ~20 ignoring 300-min outlier, got %', public.mlohub_branch_prep_minutes(v_branch1, now());
        END IF;

        INSERT INTO _ui06_results VALUES (1, 'mlohub_eta_window & outlier-resistant prep median', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _ui06_results VALUES (1, 'mlohub_eta_window & outlier-resistant prep median', FALSE, SQLERRM);
    END;

    -- Group 2: Parity test across all 4 endpoints (A4)
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust1::text, 'role', 'authenticated')::text, true);
        PERFORM set_config('request.jwt.claim.sub', v_cust1::text, true);

        SELECT eta_min, eta_max INTO v_feed_eta
        FROM public.get_discovery_feed(v_lat, v_lng, 'DELIVERY', 'RECOMMENDED', jsonb_build_object('query', 'UI06 Pilau House'), NULL, 10)
        WHERE branch_id = v_branch1 LIMIT 1;

        SELECT eta_min, eta_max INTO v_search_eta
        FROM public.search_food_discovery('UI06 Pilau House', v_lat::NUMERIC, v_lng::NUMERIC)
        WHERE branch_id = v_branch1 AND result_type = 'RESTAURANT' LIMIT 1;

        v_page := public.get_restaurant_page(v_rest1, v_lat, v_lng, 'DELIVERY', v_branch1);

        -- Preview using distance = 0 (at branch coords) -> matches branch coords (-6.77, 39.24)
        UPDATE public.delivery_quotes SET distance_meters = 0, duration_seconds = 0 WHERE id = v_quote1;
        v_preview := public.preview_order_pricing_secure(
            v_branch1,
            jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a, 'quantity', 1)),
            'Delivery', v_quote1, NULL, 'CASH', NULL
        );

        IF v_feed_eta.eta_min <> v_search_eta.eta_min
           OR v_feed_eta.eta_min <> (v_page->'service_facts'->>'eta_min')::INTEGER
           OR v_feed_eta.eta_min <> (v_preview->>'eta_min')::INTEGER THEN
            RAISE EXCEPTION 'ETA mismatch: feed=% search=% page=% preview=%',
                v_feed_eta.eta_min, v_search_eta.eta_min, v_page->'service_facts'->>'eta_min', v_preview->>'eta_min';
        END IF;

        IF (v_page->'service_facts'->>'handoff_minutes')::INTEGER <> 5
           OR (v_page->'service_facts'->>'delivery_radius_m')::INTEGER <> 8000
           OR (v_page->'service_facts'->>'pickup_eta_min')::INTEGER <> 15 THEN
            RAISE EXCEPTION 'Unexpected service_facts: %', v_page->'service_facts';
        END IF;

        -- Busy mode widens window to 15
        UPDATE public.restaurant_branches SET operational_mode = 'BUSY', busy_until = now() + INTERVAL '1 hour' WHERE id = v_branch1;
        v_page := public.get_restaurant_page(v_rest1, v_lat, v_lng, 'DELIVERY', v_branch1);
        IF ((v_page->'service_facts'->>'eta_max')::INTEGER - (v_page->'service_facts'->>'eta_min')::INTEGER) <> 15 THEN
            RAISE EXCEPTION 'Expected busy width 15, got %-%', v_page->'service_facts'->>'eta_min', v_page->'service_facts'->>'eta_max';
        END IF;
        UPDATE public.restaurant_branches SET operational_mode = 'OPEN', busy_until = NULL WHERE id = v_branch1;

        INSERT INTO _ui06_results VALUES (2, 'ETA parity across feed, search, page & preview (normal, busy, pickup)', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _ui06_results VALUES (2, 'ETA parity across feed, search, page & preview (normal, busy, pickup)', FALSE, SQLERRM);
    END;

    -- Group 3: Most ordered
    BEGIN
        v_page := public.get_restaurant_page(v_rest1, v_lat, v_lng, 'DELIVERY', v_branch1);
        IF jsonb_array_length(v_page->'most_ordered') <> 3 THEN
            RAISE EXCEPTION 'Expected 3 most_ordered dishes (a, b, d), got %', jsonb_array_length(v_page->'most_ordered');
        END IF;
        IF (v_page->'most_ordered'->0->>'id') <> v_item_a OR (v_page->'most_ordered'->0->>'rank')::INTEGER <> 1 THEN
            RAISE EXCEPTION 'Expected rank 1 = item_a, got %', v_page->'most_ordered'->0;
        END IF;
        IF (v_page->'most_ordered')::TEXT LIKE '%ord_cnt%' OR (v_page->'most_ordered')::TEXT LIKE '%order_count%' THEN
            RAISE EXCEPTION 'Order counts leaked in most_ordered JSON';
        END IF;
        INSERT INTO _ui06_results VALUES (3, 'Most ordered excludes <3 orders & unavailable, ranks by distinct orders, no counts', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _ui06_results VALUES (3, 'Most ordered excludes <3 orders & unavailable, ranks by distinct orders, no counts', FALSE, SQLERRM);
    END;

    -- Group 4: Order again current price & deleted/archived drop
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust1::text, 'role', 'authenticated')::text, true);
        PERFORM set_config('request.jwt.claim.sub', v_cust1::text, true);
        UPDATE public.menu_items SET price_tzs = 13500 WHERE id = v_item_a;
        UPDATE public.menu_items SET is_archived = TRUE WHERE id = v_item_c;
        v_home := public.get_home_feed(v_lat, v_lng, 'DELIVERY', now());
        IF NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(v_home->'order_again'->0->'items') x
            WHERE x->>'menu_item_id' = v_item_a AND (x->>'price_tzs')::INTEGER = 13500
        ) THEN
            RAISE EXCEPTION 'Expected updated price 13500 for item_a, got %', v_home->'order_again'->0->'items';
        END IF;
        IF EXISTS (
            SELECT 1 FROM jsonb_array_elements(v_home->'order_again'->0->'items') x
            WHERE x->>'menu_item_id' = v_item_c
        ) THEN
            RAISE EXCEPTION 'Archived item_c should be excluded from order_again';
        END IF;
        UPDATE public.menu_items SET price_tzs = 12000, is_archived = FALSE WHERE id IN (v_item_a, v_item_c);
        INSERT INTO _ui06_results VALUES (4, 'Order again returns current dish price and excludes archived items', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _ui06_results VALUES (4, 'Order again returns current dish price and excludes archived items', FALSE, SQLERRM);
    END;

    -- Group 5: Cart suggestions
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
        PERFORM set_config('request.jwt.claim.sub', '', true);
        v_sugg := public.get_cart_suggestions(v_branch1, ARRAY[v_item_a]);
        IF jsonb_array_length(v_sugg) < 2 THEN
            RAISE EXCEPTION 'Expected >= 2 suggestions, got %', jsonb_array_length(v_sugg);
        END IF;
        -- Co-occurring item_b (4 orders) must beat cheap fallback item_d (3 orders)
        IF (v_sugg->0->>'id') <> v_item_b THEN
            RAISE EXCEPTION 'Expected co-occurring item_b first, got %', v_sugg->0->>'id';
        END IF;
        IF v_sugg::TEXT LIKE '%' || v_item_a || '%' OR v_sugg::TEXT LIKE '%' || v_item_other || '%' THEN
            RAISE EXCEPTION 'Suggestions included cart item or other branch item';
        END IF;
        INSERT INTO _ui06_results VALUES (5, 'Cart suggestions callable by anon, co-occurrence beats fallback, excludes cart & other branches', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _ui06_results VALUES (5, 'Cart suggestions callable by anon, co-occurrence beats fallback, excludes cart & other branches', FALSE, SQLERRM);
    END;

    -- Group 6: Laptop filters max_eta_min & min_rating with reviews floor
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust1::text, 'role', 'authenticated')::text, true);
        PERFORM set_config('request.jwt.claim.sub', v_cust1::text, true);
        SELECT COUNT(*) INTO v_cnt
        FROM public.get_discovery_feed(v_lat, v_lng, 'DELIVERY', 'RECOMMENDED', jsonb_build_object('query', 'UI06 Pilau House', 'max_eta_min', 15), NULL, 10)
        WHERE branch_id = v_branch1;
        IF v_cnt <> 0 THEN
            RAISE EXCEPTION 'Expected branch1 filtered out by max_eta_min=15';
        END IF;

        -- 1 review of 5 stars must NOT pass min_rating=4.5 because reviews_count < 5
        INSERT INTO public.reviews (id, order_id, user_id, restaurant_id, rating, visibility_status)
        VALUES ('rev_ui06_1', 'ord_ui06_hist_1', v_cust1, v_rest1, 5, 'PUBLISHED')
        ON CONFLICT (id) DO NOTHING;

        SELECT COUNT(*) INTO v_cnt
        FROM public.get_discovery_feed(v_lat, v_lng, 'DELIVERY', 'RECOMMENDED', jsonb_build_object('query', 'UI06 Pilau House', 'min_rating', 4.5), NULL, 10)
        WHERE branch_id = v_branch1;
        IF v_cnt <> 0 THEN
            RAISE EXCEPTION 'Expected branch1 filtered out by reviews_count < 5 floor';
        END IF;

        INSERT INTO _ui06_results VALUES (6, 'Discovery filters max_eta_min & min_rating enforce 5-review floor', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO _ui06_results VALUES (6, 'Discovery filters max_eta_min & min_rating enforce 5-review floor', FALSE, SQLERRM);
    END;

    -- Group 7: Drop-off, utensils, backward compatibility, RLS, idempotency
    BEGIN
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust1::text, 'role', 'authenticated')::text, true);
        PERFORM set_config('request.jwt.claim.sub', v_cust1::text, true);

        -- Old-style call without new args
        v_ord := public.create_order_secure(
            v_branch1,
            jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a, 'quantity', 1)),
            'Takeaway', NULL, NULL, NULL, NULL, 'idem_ui06_old', 'CASH'::public.payment_method_enum, NULL, NULL
        );
        IF (v_ord->>'wants_utensils')::BOOLEAN IS NOT FALSE OR (v_ord->>'dropoff_preference') IS NOT NULL THEN
            RAISE EXCEPTION 'Unexpected defaults on old-style call: %', v_ord;
        END IF;

        -- Pickup with dropoff_preference -> stored as NULL
        v_ord := public.create_order_secure(
            p_branch_id => v_branch1,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'idem_ui06_pickup_drop',
            p_payment_method => 'CASH'::public.payment_method_enum,
            p_dropoff_preference => 'LEAVE_AT_DOOR'::public.order_dropoff_enum,
            p_wants_utensils => TRUE
        );
        IF (v_ord->>'dropoff_preference') IS NOT NULL OR (v_ord->>'wants_utensils')::BOOLEAN IS NOT TRUE THEN
            RAISE EXCEPTION 'Pickup dropoff_preference must be NULL and wants_utensils TRUE: %', v_ord;
        END IF;

        -- Idempotency replay
        v_ord := public.create_order_secure(
            p_branch_id => v_branch1,
            p_items => jsonb_build_array(jsonb_build_object('menu_item_id', v_item_a, 'quantity', 1)),
            p_fulfillment_type => 'Takeaway',
            p_idempotency_key => 'idem_ui06_pickup_drop',
            p_payment_method => 'CASH'::public.payment_method_enum
        );
        IF (v_ord->>'idempotent_replay')::BOOLEAN IS NOT TRUE THEN
            RAISE EXCEPTION 'Expected idempotent replay';
        END IF;

        -- RLS: other restaurant owner cannot read cust1's order
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner2::text, 'role', 'authenticated')::text, true);
        PERFORM set_config('request.jwt.claim.sub', v_owner2::text, true);
        SET LOCAL ROLE authenticated;
        SELECT COUNT(*) INTO v_cnt FROM public.orders WHERE id = (v_ord->>'order_id');
        RESET ROLE;
        IF v_cnt <> 0 THEN
            RAISE EXCEPTION 'RLS leak: owner2 read rest1 order';
        END IF;

        INSERT INTO _ui06_results VALUES (7, 'Drop-off/utensils backward compat, pickup NULL rule, idempotency & RLS', TRUE, NULL);
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _ui06_results VALUES (7, 'Drop-off/utensils backward compat, pickup NULL rule, idempotency & RLS', FALSE, SQLERRM);
    END;

    RAISE NOTICE '--- UI-06 SQL TEST RESULTS ---';
    FOR v_rec IN SELECT * FROM _ui06_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE '  [PASS] Group %: %', v_rec.grp, v_rec.name;
        ELSE
            v_failed := v_failed + 1;
            RAISE NOTICE '  [FAIL] Group %: % -- %', v_rec.grp, v_rec.name, v_rec.detail;
        END IF;
    END LOOP;

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'UI-06 SQL Test Pack failed (% group(s))', v_failed;
    END IF;
END $$;

ROLLBACK;
