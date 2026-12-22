-- ============================================================================
-- UI-06: One Honest Delivery Time, Most Ordered, Order Again Dish Data,
--        Cart Suggestions, Laptop Filters & Drop-off/Utensils
-- ============================================================================

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'order_dropoff_enum') THEN
        CREATE TYPE public.order_dropoff_enum AS ENUM (
            'HAND_TO_ME',
            'MEET_AT_GATE',
            'LEAVE_AT_DOOR'
        );
    END IF;
END
$$;

COMMENT ON TYPE public.order_dropoff_enum IS
    'Customer drop-off instruction for delivery orders: HAND_TO_ME, MEET_AT_GATE, or LEAVE_AT_DOOR.';

ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS eta_window_from TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS eta_window_to TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS dropoff_preference public.order_dropoff_enum,
    ADD COLUMN IF NOT EXISTS wants_utensils BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_orders_branch_status_created
    ON public.orders(branch_id, status, created_at DESC);

-- Rules for mlohub_eta_window:
-- - Delivery: centre = prep + busy_extra + handoff + travel, with handoff = 5.
-- - Pickup: centre = prep + busy_extra (no handoff, no travel).
-- - round_to_5 rounds to nearest 5 minutes so UI always shows clean 5-minute steps.
-- - eta_min = GREATEST(10, round_to_5(centre - 5)).
-- - eta_max = eta_min + width, where width = 10, or 15 when busy_extra > 0.
CREATE OR REPLACE FUNCTION public.mlohub_eta_window(
    p_prep_minutes   NUMERIC,
    p_busy_extra_min INTEGER,
    p_travel_minutes INTEGER,
    p_service        TEXT
)
RETURNS TABLE (
    eta_min INTEGER,
    eta_max INTEGER
)
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_prep   NUMERIC := GREATEST(0, COALESCE(p_prep_minutes, 20));
    v_busy   INTEGER := GREATEST(0, COALESCE(p_busy_extra_min, 0));
    v_travel INTEGER := GREATEST(0, COALESCE(p_travel_minutes, 0));
    v_is_pickup BOOLEAN := upper(trim(COALESCE(p_service, 'DELIVERY'))) IN ('PICKUP', 'TAKEAWAY', 'SELF_PICKUP');
    v_centre NUMERIC;
    v_min    INTEGER;
    v_width  INTEGER;
BEGIN
    IF v_is_pickup THEN
        v_centre := v_prep + v_busy;
    ELSE
        v_centre := v_prep + v_busy + 5 + v_travel;
    END IF;

    v_min := GREATEST(10, (ROUND((v_centre - 5.0) / 5.0)::INTEGER * 5));
    v_width := CASE WHEN v_busy > 0 THEN 15 ELSE 10 END;

    RETURN QUERY SELECT v_min, (v_min + v_width)::INTEGER;
END;
$$;

REVOKE ALL ON FUNCTION public.mlohub_eta_window(NUMERIC, INTEGER, INTEGER, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mlohub_eta_window(NUMERIC, INTEGER, INTEGER, TEXT) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.mlohub_branch_prep_minutes(
    p_branch_id UUID,
    p_now       TIMESTAMPTZ DEFAULT now()
)
RETURNS NUMERIC
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
    v_now        TIMESTAMPTZ := COALESCE(p_now, now());
    v_sample_cnt INTEGER := 0;
    v_median     NUMERIC := NULL;
    v_base_prep  NUMERIC := 20.0;
BEGIN
    SELECT
        COUNT(*)::INTEGER,
        PERCENTILE_CONT(0.5) WITHIN GROUP (
            ORDER BY LEAST(90.0, GREATEST(5.0, EXTRACT(EPOCH FROM (o.ready_at - o.accepted_at)) / 60.0))
        )
    INTO v_sample_cnt, v_median
    FROM public.orders o
    WHERE o.branch_id = p_branch_id
      AND o.accepted_at IS NOT NULL
      AND o.ready_at IS NOT NULL
      AND o.ready_at > o.accepted_at
      AND o.created_at >= (v_now - INTERVAL '30 days');

    IF COALESCE(v_sample_cnt, 0) >= 5 AND v_median IS NOT NULL THEN
        RETURN v_median;
    END IF;

    SELECT COALESCE(rb.base_prep_minutes::NUMERIC, 20.0)
    INTO v_base_prep
    FROM public.restaurant_branches rb
    WHERE rb.id = p_branch_id;

    RETURN COALESCE(v_base_prep, 20.0);
END;
$$;

REVOKE ALL ON FUNCTION public.mlohub_branch_prep_minutes(UUID, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mlohub_branch_prep_minutes(UUID, TIMESTAMPTZ) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_cart_suggestions(
    p_branch_id UUID,
    p_item_ids  TEXT[] DEFAULT '{}'::TEXT[]
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now         TIMESTAMPTZ := clock_timestamp();
    v_rest_id     VARCHAR(80);
    v_cart_ids    TEXT[] := COALESCE(p_item_ids, '{}'::TEXT[]);
    v_result      JSONB := '[]'::jsonb;
BEGIN
    IF p_branch_id IS NULL THEN
        RETURN '[]'::jsonb;
    END IF;

    SELECT rb.restaurant_id INTO v_rest_id
    FROM public.restaurant_branches rb
    WHERE rb.id = p_branch_id
      AND rb.is_active = TRUE;

    IF v_rest_id IS NULL THEN
        RETURN '[]'::jsonb;
    END IF;

    WITH pub_avail AS (
        SELECT * FROM public.get_today_item_availability_public(p_branch_id)
    ),
    mod_items AS (
        SELECT DISTINCT g.menu_item_id
        FROM public.menu_modifier_groups g
        JOIN public.menu_items mi ON mi.id = g.menu_item_id
        WHERE mi.restaurant_id = v_rest_id
    ),
    avail_dishes AS (
        SELECT
            mi.id,
            mi.name_en,
            mi.name_sw,
            mi.description_en,
            mi.description_sw,
            COALESCE(bmi.price_tzs, mi.price_tzs) AS price_tzs,
            mi.photo_url,
            COALESCE(mi.photo_card_url, mi.photo_url) AS photo_card_url,
            NOT COALESCE(pa.is_sold_out_today, NOT (COALESCE(mi.is_available, FALSE) AND COALESCE(bmi.is_available, TRUE))) AS is_available,
            COALESCE(pa.is_sold_out_today, NOT (COALESCE(mi.is_available, FALSE) AND COALESCE(bmi.is_available, TRUE))) AS is_sold_out_today,
            pa.remaining_today,
            (md.menu_item_id IS NOT NULL) AS has_modifiers
        FROM public.menu_items mi
        LEFT JOIN public.menu_categories mc ON mc.id = mi.category_id
        LEFT JOIN public.branch_menu_items bmi ON bmi.branch_id = p_branch_id AND bmi.menu_item_id = mi.id
        LEFT JOIN pub_avail pa ON pa.menu_item_id = mi.id
        LEFT JOIN mod_items md ON md.menu_item_id = mi.id
        WHERE mi.restaurant_id = v_rest_id
          AND COALESCE(mi.is_archived, FALSE) = FALSE
          AND COALESCE(mc.is_active, TRUE) = TRUE
          AND COALESCE(bmi.operational_status::TEXT, 'IN_STOCK') = 'IN_STOCK'
          AND NOT COALESCE(pa.is_sold_out_today, NOT (COALESCE(mi.is_available, FALSE) AND COALESCE(bmi.is_available, TRUE)))
          AND COALESCE(bmi.price_tzs, mi.price_tzs, 0) > 0
          AND NOT (mi.id = ANY(v_cart_ids))
    ),
    co_occurring AS (
        SELECT
            oi2.menu_item_id,
            COUNT(DISTINCT o.id)::INTEGER AS co_orders
        FROM public.orders o
        JOIN public.order_items oi1 ON oi1.order_id = o.id
        JOIN public.order_items oi2 ON oi2.order_id = o.id
        WHERE o.branch_id = p_branch_id
          AND o.status = 'COMPLETED'::public.order_status_enum
          AND o.created_at >= (v_now - INTERVAL '60 days')
          AND array_length(v_cart_ids, 1) IS NOT NULL
          AND oi1.menu_item_id = ANY(v_cart_ids)
          AND NOT (oi2.menu_item_id = ANY(v_cart_ids))
        GROUP BY oi2.menu_item_id
        HAVING COUNT(DISTINCT o.id) >= 3
    ),
    most_ordered_cheap AS (
        SELECT
            oi.menu_item_id,
            COUNT(DISTINCT o.id)::INTEGER AS ord_cnt
        FROM public.orders o
        JOIN public.order_items oi ON oi.order_id = o.id
        JOIN avail_dishes ad ON ad.id = oi.menu_item_id
        WHERE o.branch_id = p_branch_id
          AND o.status = 'COMPLETED'::public.order_status_enum
          AND o.created_at >= (v_now - INTERVAL '30 days')
          AND ad.price_tzs <= 3000
        GROUP BY oi.menu_item_id
        HAVING COUNT(DISTINCT o.id) >= 3
    ),
    ranked AS (
        SELECT
            ad.*,
            COALESCE(co.co_orders, 0) AS co_score,
            COALESCE(moc.ord_cnt, 0) AS pop_score,
            CASE WHEN co.co_orders IS NOT NULL THEN 1 ELSE 2 END AS tier
        FROM avail_dishes ad
        LEFT JOIN co_occurring co ON co.menu_item_id = ad.id
        LEFT JOIN most_ordered_cheap moc ON moc.menu_item_id = ad.id
        WHERE co.co_orders IS NOT NULL OR moc.ord_cnt IS NOT NULL
        ORDER BY tier ASC, co_score DESC, pop_score DESC, ad.price_tzs ASC, ad.id ASC
        LIMIT 4
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', r.id,
                'name_en', r.name_en,
                'name_sw', r.name_sw,
                'description_en', r.description_en,
                'description_sw', r.description_sw,
                'price_tzs', r.price_tzs,
                'photo_url', r.photo_url,
                'photo_card_url', r.photo_card_url,
                'is_available', r.is_available,
                'is_sold_out_today', r.is_sold_out_today,
                'remaining_today', r.remaining_today,
                'has_modifiers', r.has_modifiers
            )
            ORDER BY r.tier ASC, r.co_score DESC, r.pop_score DESC, r.price_tzs ASC, r.id ASC
        ),
        '[]'::jsonb
    )
    INTO v_result
    FROM ranked r;

    RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_cart_suggestions(UUID, TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_cart_suggestions(UUID, TEXT[]) TO anon, authenticated, service_role;


CREATE OR REPLACE FUNCTION public.get_discovery_feed(
    p_lat     DOUBLE PRECISION DEFAULT NULL,
    p_lng     DOUBLE PRECISION DEFAULT NULL,
    p_service TEXT DEFAULT 'DELIVERY',
    p_sort    TEXT DEFAULT 'RECOMMENDED',
    p_filters JSONB DEFAULT '{}'::jsonb,
    p_cursor  TEXT DEFAULT NULL,
    p_limit   INTEGER DEFAULT 20
)
RETURNS TABLE (
    branch_id              UUID,
    restaurant_id          VARCHAR(80),
    restaurant_name        TEXT,
    slug                   TEXT,
    cuisine                TEXT,
    cover_image_url        TEXT,
    cover_card_url         TEXT,
    logo_url               TEXT,
    area_label             TEXT,
    branch_name            TEXT,
    branch_lat             DOUBLE PRECISION,
    branch_lng             DOUBLE PRECISION,
    distance_m             INTEGER,
    can_deliver            BOOLEAN,
    delivery_fee_from_tzs  INTEGER,
    eta_min                INTEGER,
    eta_max                INTEGER,
    open_now               BOOLEAN,
    next_open_at           TIMESTAMPTZ,
    operational_mode       TEXT,
    is_paused              BOOLEAN,
    is_busy                BOOLEAN,
    min_price_tzs          INTEGER,
    rating                 NUMERIC(3,1),
    reviews_count          INTEGER,
    is_new                 BOOLEAN,
    kitchen_verified       BOOLEAN,
    health_level           TEXT,
    pickup_enabled         BOOLEAN,
    delivery_enabled       BOOLEAN,
    dine_in_enabled        BOOLEAN,
    result_group           TEXT,
    rank_position          INTEGER,
    next_cursor            TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_service TEXT := CASE upper(trim(COALESCE(p_service, p_filters->>'service', 'DELIVERY')))
        WHEN 'PICKUP'   THEN 'PICKUP'
        WHEN 'TAKEAWAY' THEN 'PICKUP'
        ELSE 'DELIVERY'
    END;
    v_service_enum public.branch_service_type_enum;
    v_sort TEXT := CASE upper(trim(COALESCE(p_sort, 'RECOMMENDED')))
        WHEN 'NEAREST'       THEN 'NEAREST'
        WHEN 'FASTEST'       THEN 'FASTEST'
        WHEN 'CHEAPEST'      THEN 'CHEAPEST'
        WHEN 'PRICE_LOW'     THEN 'CHEAPEST'
        WHEN 'TOP_RATED'     THEN 'TOP_RATED'
        WHEN 'HIGHEST_RATED' THEN 'TOP_RATED'
        ELSE 'RECOMMENDED'
    END;
    v_filters JSONB := COALESCE(p_filters, '{}'::jsonb);
    v_limit INTEGER := GREATEST(1, LEAST(COALESCE(p_limit, 20), 60));
    v_offset INTEGER := 0;
    v_max_price INTEGER := NULL;
    v_max_dist_m INTEGER := NULL;
    v_open_now_only BOOLEAN := FALSE;
    v_verified_kitchen_only BOOLEAN := FALSE;
    v_cuisine_filter TEXT := NULL;
    v_query_filter TEXT := NULL;
    v_ward_filter TEXT := NULL;
    v_has_offer_only BOOLEAN := FALSE;
    v_max_eta_min INTEGER := NULL;
    v_min_rating NUMERIC := NULL;
    v_promotions_enabled BOOLEAN := TRUE;
    v_viewer_id UUID := auth.uid();
    v_box_radius_m DOUBLE PRECISION := 40000.0;
    v_lat_delta DOUBLE PRECISION := NULL;
    v_lng_delta DOUBLE PRECISION := NULL;
    v_free_days INTEGER := 30;
    v_day_start TIMESTAMPTZ;
    v_day_end TIMESTAMPTZ;
    v_local_ts TIMESTAMP;
    v_dow SMALLINT;
    v_yesterday_dow SMALLINT;
    v_clock TIME;
BEGIN
    v_service_enum := CASE WHEN v_service = 'PICKUP'
        THEN 'PICKUP'::public.branch_service_type_enum
        ELSE 'RESTAURANT_DELIVERY'::public.branch_service_type_enum
    END;

    IF p_cursor IS NOT NULL AND trim(p_cursor) ~ '^[0-9]+$' THEN
        v_offset := LEAST(trim(p_cursor)::INTEGER, 10000);
    END IF;

    IF NULLIF(trim(COALESCE(v_filters->>'max_price_tzs', '')), '') IS NOT NULL THEN
        v_max_price := (v_filters->>'max_price_tzs')::INTEGER;
    END IF;
    IF NULLIF(trim(COALESCE(v_filters->>'max_distance_m', '')), '') IS NOT NULL THEN
        v_max_dist_m := (v_filters->>'max_distance_m')::INTEGER;
    ELSIF NULLIF(trim(COALESCE(v_filters->>'max_distance_km', '')), '') IS NOT NULL THEN
        v_max_dist_m := ROUND(((v_filters->>'max_distance_km')::NUMERIC) * 1000.0)::INTEGER;
    END IF;
    v_open_now_only := COALESCE((v_filters->>'open_now')::BOOLEAN, FALSE);
    v_verified_kitchen_only := COALESCE((v_filters->>'verified_kitchen')::BOOLEAN, FALSE);
    v_cuisine_filter := NULLIF(lower(trim(COALESCE(v_filters->>'cuisine', v_filters->>'category', ''))), '');
    v_query_filter := NULLIF(lower(trim(COALESCE(v_filters->>'query', ''))), '');
    v_ward_filter := NULLIF(lower(trim(COALESCE(v_filters->>'ward', ''))), '');
    v_has_offer_only := COALESCE((v_filters->>'has_offer')::BOOLEAN, FALSE);
    IF NULLIF(trim(COALESCE(v_filters->>'max_eta_min', '')), '') IS NOT NULL THEN
        v_max_eta_min := (v_filters->>'max_eta_min')::INTEGER;
    END IF;
    IF NULLIF(trim(COALESCE(v_filters->>'min_rating', '')), '') IS NOT NULL THEN
        v_min_rating := (v_filters->>'min_rating')::NUMERIC;
    END IF;

    SELECT COALESCE(promotions_enabled, TRUE) INTO v_promotions_enabled FROM public.platform_operational_settings WHERE id = TRUE;

    IF v_max_dist_m IS NOT NULL THEN
        v_box_radius_m := GREATEST(v_max_dist_m::DOUBLE PRECISION + 500.0, 1000.0);
    END IF;

    IF p_lat IS NOT NULL AND p_lng IS NOT NULL THEN
        v_lat_delta := v_box_radius_m / 111320.0;
        v_lng_delta := v_box_radius_m / (111320.0 * GREATEST(0.2, cos(radians(p_lat))));
    END IF;

    SELECT GREATEST(1, COALESCE(new_restaurant_free_days, 30))
    INTO v_free_days
    FROM public.platform_financial_settings
    WHERE id = TRUE;

    v_local_ts := v_now AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_dow := EXTRACT(DOW FROM v_local_ts)::SMALLINT;
    v_yesterday_dow := ((v_dow + 6) % 7)::SMALLINT;
    v_clock := v_local_ts::TIME;

    v_day_start := date_trunc('day', v_local_ts) AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_day_end := v_day_start + INTERVAL '1 day';

    RETURN QUERY
    WITH bbox_branches AS MATERIALIZED (
        SELECT
            b.id AS branch_id,
            b.restaurant_id,
            b.name AS branch_name,
            b.ward,
            b.district,
            b.latitude::DOUBLE PRECISION AS b_lat,
            b.longitude::DOUBLE PRECISION AS b_lng,
            b.operational_mode,
            b.paused_until,
            b.busy_until,
            b.busy_delay_minutes,
            b.base_prep_minutes,
            b.opening_hours,
            b.pickup_enabled,
            b.delivery_enabled,
            b.dine_in_enabled,
            r.name::TEXT AS restaurant_name,
            r.slug::TEXT AS slug,
            r.cuisine::TEXT AS cuisine,
            r.tags,
            r.specialist_category,
            COALESCE(r.approved_storefront_url, r.cover_image_url)::TEXT AS cover_image_url,
            r.cover_card_url::TEXT AS cover_card_url,
            r.logo_url::TEXT AS logo_url,
            r.min_price_tzs AS cached_min_price_tzs,
            r.launched_at,
            COALESCE(r.kitchen_verified, FALSE) AS kitchen_verified,
            COALESCE(r.health_level, 'INSUFFICIENT_DATA')::TEXT AS health_level,
            COALESCE(r.health_boost_suppressed, FALSE) AS health_boost_suppressed,
            CASE
                WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL AND b.latitude IS NOT NULL AND b.longitude IS NOT NULL THEN
                    ROUND(
                        6371000.0 * 2.0 * asin(sqrt(
                            LEAST(1.0,
                                power(sin(radians((b.latitude::DOUBLE PRECISION - p_lat) / 2.0)), 2) +
                                cos(radians(p_lat)) * cos(radians(b.latitude::DOUBLE PRECISION)) *
                                power(sin(radians((b.longitude::DOUBLE PRECISION - p_lng) / 2.0)), 2)
                            )
                        ))
                    )::INTEGER
                ELSE NULL
            END AS distance_m
        FROM public.restaurant_branches b
        JOIN public.restaurants r ON r.id = b.restaurant_id
        WHERE b.is_active = TRUE
          AND r.is_active = TRUE
          AND r.is_published = TRUE
          AND r.is_verified = TRUE
          AND r.verification_status = 'VERIFIED'::public.verification_status_enum
          AND r.launch_status = 'PUBLISHED'
          AND r.archived_at IS NULL
          AND r.name NOT ILIKE '[DELETED]%'
          AND (v_service <> 'PICKUP' OR b.pickup_enabled = TRUE)
          AND (v_service <> 'DELIVERY' OR b.delivery_enabled = TRUE OR b.pickup_enabled = TRUE)
          AND (
              p_lat IS NULL OR p_lng IS NULL
              OR (
                  b.latitude IS NOT NULL
                  AND b.longitude IS NOT NULL
                  AND b.latitude BETWEEN (p_lat - v_lat_delta) AND (p_lat + v_lat_delta)
                  AND b.longitude BETWEEN (p_lng - v_lng_delta) AND (p_lng + v_lng_delta)
              )
          )
          AND (NOT v_verified_kitchen_only OR COALESCE(r.kitchen_verified, FALSE) = TRUE)
    ),
    candidate_ids AS MATERIALIZED (
        SELECT DISTINCT bb.branch_id, bb.restaurant_id FROM bbox_branches bb
    ),
    -- Set-based structured hours lookup (exact checkout rules: mapped service -> PICKUP -> legacy JSONB -> open)
    structured_hours AS MATERIALIZED (
        SELECT
            boh.branch_id,
            BOOL_OR(boh.service_type = v_service_enum) AS has_exact_service,
            BOOL_OR(boh.service_type = 'PICKUP'::public.branch_service_type_enum) AS has_pickup_service,
            BOOL_OR(
                boh.service_type = v_service_enum
                AND boh.day_of_week = v_yesterday_dow
                AND NOT boh.is_closed
                AND boh.closes_at < boh.opens_at
                AND v_clock < boh.closes_at
            ) AS exact_y_overnight_open,
            BOOL_OR(
                boh.service_type = v_service_enum
                AND boh.day_of_week = v_dow
                AND NOT boh.is_closed
                AND (
                    (boh.closes_at < boh.opens_at AND v_clock >= boh.opens_at)
                    OR (boh.closes_at >= boh.opens_at AND v_clock >= boh.opens_at AND v_clock < boh.closes_at)
                )
            ) AS exact_today_open,
            BOOL_OR(
                boh.service_type = 'PICKUP'::public.branch_service_type_enum
                AND boh.day_of_week = v_yesterday_dow
                AND NOT boh.is_closed
                AND boh.closes_at < boh.opens_at
                AND v_clock < boh.closes_at
            ) AS pickup_y_overnight_open,
            BOOL_OR(
                boh.service_type = 'PICKUP'::public.branch_service_type_enum
                AND boh.day_of_week = v_dow
                AND NOT boh.is_closed
                AND (
                    (boh.closes_at < boh.opens_at AND v_clock >= boh.opens_at)
                    OR (boh.closes_at >= boh.opens_at AND v_clock >= boh.opens_at AND v_clock < boh.closes_at)
                )
            ) AS pickup_today_open
        FROM public.branch_operating_hours boh
        WHERE boh.branch_id IN (SELECT ci.branch_id FROM candidate_ids ci)
          AND boh.service_type IN (v_service_enum, 'PICKUP'::public.branch_service_type_enum)
        GROUP BY boh.branch_id
    ),
    prep_stats AS MATERIALIZED (
        SELECT
            o.branch_id,
            CASE
                WHEN COUNT(*) >= 5 THEN
                    PERCENTILE_CONT(0.5) WITHIN GROUP (
                        ORDER BY LEAST(90.0, GREATEST(5.0, EXTRACT(EPOCH FROM (o.ready_at - o.accepted_at)) / 60.0))
                    )
                ELSE NULL::DOUBLE PRECISION
            END AS median_prep_min
        FROM public.orders o
        WHERE o.branch_id IN (SELECT ci.branch_id FROM candidate_ids ci)
          AND o.accepted_at IS NOT NULL
          AND o.ready_at IS NOT NULL
          AND o.ready_at > o.accepted_at
          AND o.created_at >= (v_now - INTERVAL '30 days')
        GROUP BY o.branch_id
    ),
    review_stats AS MATERIALIZED (
        SELECT
            rv.restaurant_id,
            COUNT(*)::INTEGER AS pub_reviews_count,
            ROUND(AVG(rv.rating)::NUMERIC, 1) AS pub_avg_rating
        FROM public.reviews rv
        WHERE rv.restaurant_id IN (SELECT ci.restaurant_id FROM candidate_ids ci)
          AND rv.visibility_status = 'PUBLISHED'
        GROUP BY rv.restaurant_id
    ),
    missed_today_stats AS MATERIALIZED (
        SELECT
            o.restaurant_id,
            COUNT(*)::INTEGER AS missed_today
        FROM public.orders o
        WHERE o.restaurant_id IN (SELECT ci.restaurant_id FROM candidate_ids ci)
          AND o.status = 'CANCELLED'::public.order_status_enum
          AND o.cancellation_source = 'SYSTEM'
          AND o.accepted_at IS NULL
          AND o.accept_by_at IS NOT NULL
          AND o.created_at >= v_day_start
          AND o.created_at < v_day_end
        GROUP BY o.restaurant_id
    ),
    latest_health AS MATERIALIZED (
        SELECT DISTINCT ON (hs.restaurant_id)
            hs.restaurant_id,
            hs.late_ready_rate_pct
        FROM public.restaurant_health_snapshots hs
        WHERE hs.restaurant_id IN (SELECT ci.restaurant_id FROM candidate_ids ci)
        ORDER BY hs.restaurant_id, hs.snapshot_date DESC
    ),
    branch_zone_match AS MATERIALIZED (
        SELECT
            bdz.branch_id,
            MIN(bdz.fee_tzs)::INTEGER AS zone_min_fee_tzs
        FROM public.branch_delivery_zones bdz
        WHERE v_ward_filter IS NOT NULL
          AND bdz.is_active = TRUE
          AND bdz.branch_id IN (SELECT ci.branch_id FROM candidate_ids ci)
          AND (
              lower(bdz.zone_name) = v_ward_filter
              OR EXISTS (
                  SELECT 1
                  FROM unnest(bdz.supported_wards) w
                  WHERE lower(trim(w)) = v_ward_filter
              )
          )
        GROUP BY bdz.branch_id
    ),
    legacy_hours_eval AS (
        SELECT
            bb.branch_id,
            CASE WHEN v_yesterday_dow BETWEEN 1 AND 5 THEN bb.opening_hours->>'mon_fri' ELSE bb.opening_hours->>'sat_sun' END AS y_range,
            CASE WHEN v_dow BETWEEN 1 AND 5 THEN bb.opening_hours->>'mon_fri' ELSE bb.opening_hours->>'sat_sun' END AS t_range
        FROM bbox_branches bb
    ),
    evaluated AS (
        SELECT
            bb.branch_id,
            bb.restaurant_id,
            bb.restaurant_name,
            bb.slug,
            bb.cuisine,
            bb.cover_image_url,
            bb.cover_card_url,
            bb.logo_url,
            COALESCE(NULLIF(trim(bb.ward), ''), NULLIF(trim(bb.district), ''))::TEXT AS area_label,
            bb.branch_name::TEXT AS branch_name,
            bb.b_lat AS branch_lat,
            bb.b_lng AS branch_lng,
            bb.distance_m,
            (
                bb.delivery_enabled = TRUE
                AND (
                    (
                        bdp.branch_id IS NOT NULL
                        AND bdp.configuration_confirmed = TRUE
                        AND (bb.distance_m IS NULL OR bb.distance_m <= bdp.max_delivery_distance_meters)
                    )
                    OR (bzm.branch_id IS NOT NULL)
                )
                AND (p_lat IS NULL OR p_lng IS NULL OR NOT EXISTS (SELECT 1 FROM public._paused_zone_for_point(p_lat, p_lng, 'DELIVERY_INTO_AREA')))
            ) AS can_deliver,
            CASE
                WHEN bb.delivery_enabled = TRUE
                     AND bdp.branch_id IS NOT NULL
                     AND bdp.configuration_confirmed = TRUE
                     AND (bb.distance_m IS NULL OR bb.distance_m <= bdp.max_delivery_distance_meters)
                THEN
                    LEAST(
                        bdp.maximum_fee_tzs,
                        GREATEST(
                            bdp.minimum_fee_tzs,
                            bdp.base_fee_tzs + (
                                CASE
                                    WHEN GREATEST(0, CEIL(COALESCE(bb.distance_m, 0) * 1.3) - bdp.included_distance_meters) > 0
                                         AND bdp.billing_increment_meters > 0
                                    THEN CEIL(
                                        GREATEST(0, CEIL(COALESCE(bb.distance_m, 0) * 1.3) - bdp.included_distance_meters)::NUMERIC
                                        / bdp.billing_increment_meters::NUMERIC
                                    )::INTEGER * bdp.fee_per_increment_tzs
                                    ELSE 0
                                END
                            )
                        )
                    )::INTEGER
                WHEN bb.delivery_enabled = TRUE AND bzm.branch_id IS NOT NULL THEN
                    bzm.zone_min_fee_tzs
                ELSE NULL
            END AS delivery_fee_from_tzs,
            ew.eta_min AS calc_eta_min,
            ew.eta_max AS calc_eta_max,
            -- Set-based open_now evaluation (identical rules to is_branch_open_at)
            (
                bb.operational_mode <> 'CLOSED'::public.branch_operational_mode_enum
                AND NOT (
                    bb.operational_mode = 'PAUSED'::public.branch_operational_mode_enum
                    AND (bb.paused_until IS NULL OR bb.paused_until > v_now)
                )
                AND (
                    CASE
                        WHEN sh.has_exact_service THEN (COALESCE(sh.exact_y_overnight_open, FALSE) OR COALESCE(sh.exact_today_open, FALSE))
                        WHEN sh.has_pickup_service THEN (COALESCE(sh.pickup_y_overnight_open, FALSE) OR COALESCE(sh.pickup_today_open, FALSE))
                        WHEN bb.opening_hours IS NULL OR bb.opening_hours = '{}'::jsonb THEN TRUE
                        WHEN NULLIF(trim(COALESCE(lhe.y_range, '')), '') IS NULL AND NULLIF(trim(COALESCE(lhe.t_range, '')), '') IS NULL THEN TRUE
                        WHEN lhe.y_range ~ '^[0-9]{2}:[0-9]{2}-[0-9]{2}:[0-9]{2}$'
                             AND split_part(lhe.y_range, '-', 2)::TIME < split_part(lhe.y_range, '-', 1)::TIME
                             AND v_clock < split_part(lhe.y_range, '-', 2)::TIME
                        THEN TRUE
                        WHEN NULLIF(trim(COALESCE(lhe.t_range, '')), '') IS NULL THEN TRUE
                        WHEN lower(trim(lhe.t_range)) = 'closed' THEN FALSE
                        WHEN lhe.t_range ~ '^[0-9]{2}:[0-9]{2}-[0-9]{2}:[0-9]{2}$' THEN
                            CASE
                                WHEN split_part(lhe.t_range, '-', 2)::TIME < split_part(lhe.t_range, '-', 1)::TIME
                                THEN v_clock >= split_part(lhe.t_range, '-', 1)::TIME
                                ELSE v_clock >= split_part(lhe.t_range, '-', 1)::TIME AND v_clock < split_part(lhe.t_range, '-', 2)::TIME
                            END
                        ELSE TRUE
                    END
                )
            ) AS open_now,
            bb.operational_mode::TEXT AS operational_mode,
            (
                bb.operational_mode = 'PAUSED'::public.branch_operational_mode_enum
                AND (bb.paused_until IS NULL OR bb.paused_until > v_now)
            ) AS is_paused,
            (
                bb.operational_mode = 'BUSY'::public.branch_operational_mode_enum
                AND (bb.busy_until IS NULL OR bb.busy_until > v_now)
            ) AS is_busy,
            bb.cached_min_price_tzs AS min_price_tzs,
            COALESCE(rs.pub_reviews_count, 0)::INTEGER AS reviews_count,
            CASE
                WHEN COALESCE(rs.pub_reviews_count, 0) >= 3 THEN rs.pub_avg_rating::NUMERIC(3,1)
                ELSE NULL
            END AS rating,
            (
                bb.launched_at IS NOT NULL
                AND v_now >= bb.launched_at
                AND v_now < (bb.launched_at + make_interval(days => v_free_days))
            ) AS is_new,
            (
                bb.launched_at IS NOT NULL
                AND v_now >= bb.launched_at
                AND v_now < (bb.launched_at + make_interval(days => v_free_days))
                AND NOT bb.health_boost_suppressed
                AND NOT (COALESCE(rs.pub_reviews_count, 0) >= 5 AND COALESCE(rs.pub_avg_rating, 5.0) < 3.8)
                AND COALESCE(mt.missed_today, 0) < 2
            ) AS boost_eligible,
            bb.kitchen_verified,
            (
                COALESCE(v_promotions_enabled, TRUE)
                AND EXISTS (
                    SELECT 1 FROM public.promotions pr
                    WHERE pr.status = 'ACTIVE'
                      AND pr.starts_at <= v_now
                      AND pr.ends_at > v_now
                      AND (pr.restaurant_id IS NULL OR pr.restaurant_id = bb.restaurant_id)
                      AND (pr.branch_ids IS NULL OR bb.branch_id = ANY(pr.branch_ids))
                      AND public._is_promotion_eligible_for_user(pr, v_viewer_id, v_now)
                )
            ) AS has_active_offer,
            bb.health_level,
            COALESCE(lh.late_ready_rate_pct, 10.0) AS late_ready_rate_pct,
            bb.pickup_enabled,
            bb.delivery_enabled,
            bb.dine_in_enabled
        FROM bbox_branches bb
        LEFT JOIN structured_hours sh ON sh.branch_id = bb.branch_id
        LEFT JOIN legacy_hours_eval lhe ON lhe.branch_id = bb.branch_id
        LEFT JOIN public.branch_delivery_pricing bdp ON bdp.branch_id = bb.branch_id
        LEFT JOIN prep_stats ps ON ps.branch_id = bb.branch_id
        CROSS JOIN LATERAL public.mlohub_eta_window(
            COALESCE(ps.median_prep_min, bb.base_prep_minutes::DOUBLE PRECISION, 20.0)::NUMERIC,
            CASE
                WHEN bb.operational_mode = 'BUSY'::public.branch_operational_mode_enum
                     AND (bb.busy_until IS NULL OR bb.busy_until > v_now)
                THEN COALESCE(bb.busy_delay_minutes, 0)
                ELSE 0
            END,
            CASE
                WHEN v_service = 'DELIVERY' AND bb.distance_m IS NOT NULL
                THEN CEIL(bb.distance_m::NUMERIC / 300.0)::INTEGER
                ELSE 0
            END,
            v_service
        ) ew
        LEFT JOIN review_stats rs ON rs.restaurant_id = bb.restaurant_id
        LEFT JOIN missed_today_stats mt ON mt.restaurant_id = bb.restaurant_id
        LEFT JOIN latest_health lh ON lh.restaurant_id = bb.restaurant_id
        LEFT JOIN branch_zone_match bzm ON bzm.branch_id = bb.branch_id
        WHERE (v_max_dist_m IS NULL OR (bb.distance_m IS NOT NULL AND bb.distance_m <= v_max_dist_m))
          AND (v_max_price IS NULL OR (bb.cached_min_price_tzs IS NOT NULL AND bb.cached_min_price_tzs <= v_max_price))
          AND (
              v_cuisine_filter IS NULL
              OR lower(COALESCE(bb.cuisine, '')) LIKE '%' || v_cuisine_filter || '%'
              OR lower(COALESCE(bb.specialist_category, '')) LIKE '%' || v_cuisine_filter || '%'
              OR EXISTS (
                  SELECT 1 FROM unnest(COALESCE(bb.tags, '{}'::text[])) tg
                  WHERE lower(tg) LIKE '%' || v_cuisine_filter || '%'
              )
              OR EXISTS (
                  SELECT 1
                  FROM public.menu_items mi
                  WHERE mi.restaurant_id = bb.restaurant_id
                    AND mi.is_available = TRUE
                    AND mi.is_archived = FALSE
                    AND (
                        lower(mi.name_en) LIKE '%' || v_cuisine_filter || '%'
                        OR lower(mi.name_sw) LIKE '%' || v_cuisine_filter || '%'
                    )
              )
          )
          AND (
              v_query_filter IS NULL
              OR lower(bb.restaurant_name) LIKE '%' || v_query_filter || '%'
              OR lower(COALESCE(bb.cuisine, '')) LIKE '%' || v_query_filter || '%'
              OR lower(COALESCE(bb.ward, '')) LIKE '%' || v_query_filter || '%'
              OR lower(COALESCE(bb.district, '')) LIKE '%' || v_query_filter || '%'
              OR EXISTS (
                  SELECT 1
                  FROM public.menu_items mi
                  WHERE mi.restaurant_id = bb.restaurant_id
                    AND mi.is_available = TRUE
                    AND mi.is_archived = FALSE
                    AND (
                        lower(mi.name_en) LIKE '%' || v_query_filter || '%'
                        OR lower(mi.name_sw) LIKE '%' || v_query_filter || '%'
                    )
              )
          )
    ),
    filtered AS (
        SELECT
            e.*,
            CASE WHEN v_service = 'DELIVERY' AND NOT e.can_deliver THEN 'FARTHER_AWAY' ELSE 'PRIMARY' END AS result_group,
            CASE WHEN v_service = 'DELIVERY' AND NOT e.can_deliver THEN 1 ELSE 0 END AS group_rank,
            (
                (60.0 / (1.0 + COALESCE(e.distance_m, 5000)::NUMERIC / 2500.0))
                + (
                    CASE
                        WHEN e.reviews_count >= 3 AND e.rating IS NOT NULL
                        THEN ((e.rating - 1.0) / 4.0) * 18.0
                        ELSE 10.0
                    END
                )
                + (((100.0 - LEAST(100.0, GREATEST(0.0, e.late_ready_rate_pct))) / 100.0) * 7.0)
                + (
                    CASE e.health_level
                        WHEN 'GOOD' THEN 5.0
                        WHEN 'INSUFFICIENT_DATA' THEN 3.0
                        WHEN 'WATCH' THEN 1.0
                        ELSE 0.0
                    END
                )
                + (CASE WHEN e.kitchen_verified THEN 3.0 ELSE 0.0 END)
            )::NUMERIC AS base_score
        FROM evaluated e
        WHERE (NOT v_open_now_only OR e.open_now = TRUE)
          AND (NOT v_has_offer_only OR e.has_active_offer = TRUE)
          AND (v_max_eta_min IS NULL OR e.calc_eta_max <= v_max_eta_min)
          AND (v_min_rating IS NULL OR (COALESCE(e.rating, 0) >= v_min_rating AND COALESCE(e.reviews_count, 0) >= 5))
          AND NOT EXISTS (SELECT 1 FROM public._paused_zone_for_point(e.branch_lat, e.branch_lng, 'RESTAURANTS_IN_AREA'))
    ),
    base_ranked AS (
        SELECT
            f.*,
            ROW_NUMBER() OVER (
                PARTITION BY f.group_rank, f.open_now
                ORDER BY
                    CASE WHEN v_sort = 'RECOMMENDED' THEN f.base_score END DESC NULLS LAST,
                    CASE WHEN v_sort = 'NEAREST' THEN COALESCE(f.distance_m, 999999999) END ASC,
                    CASE WHEN v_sort = 'FASTEST' THEN f.calc_eta_min END ASC,
                    CASE WHEN v_sort = 'CHEAPEST' THEN COALESCE(f.min_price_tzs, 999999999) END ASC,
                    CASE WHEN v_sort = 'TOP_RATED' THEN (CASE WHEN f.reviews_count >= 5 THEN 0 ELSE 1 END) END ASC,
                    CASE WHEN v_sort = 'TOP_RATED' THEN COALESCE(f.rating, 0) END DESC,
                    CASE WHEN v_sort = 'TOP_RATED' THEN f.reviews_count END DESC,
                    COALESCE(f.distance_m, 999999999) ASC,
                    f.branch_id ASC
            ) AS base_pos,
            ROW_NUMBER() OVER (
                PARTITION BY f.group_rank, f.open_now
                ORDER BY
                    (f.base_score + CASE WHEN f.boost_eligible OR (f.has_active_offer AND f.health_level NOT IN ('AT_RISK', 'REVIEW')) THEN 8.0 ELSE 0.0 END) DESC,
                    COALESCE(f.distance_m, 999999999) ASC,
                    f.branch_id ASC
            ) AS boosted_pos
        FROM filtered f
    ),
    final_ordered AS (
        SELECT
            br.*,
            ROW_NUMBER() OVER (
                ORDER BY
                    br.group_rank ASC,
                    br.open_now DESC,
                    CASE
                        WHEN v_sort = 'RECOMMENDED' THEN
                            CASE
                                WHEN (br.boost_eligible OR (br.has_active_offer AND br.health_level NOT IN ('AT_RISK', 'REVIEW'))) AND br.base_pos > 3 THEN GREATEST(3, br.boosted_pos)
                                ELSE br.base_pos
                            END
                        ELSE br.base_pos
                    END ASC,
                    br.base_pos ASC,
                    br.branch_id ASC
            )::INTEGER AS final_rank
        FROM base_ranked br
    ),
    paged AS (
        SELECT
            fo.*,
            (COUNT(*) OVER ())::INTEGER AS total_matched
        FROM final_ordered fo
        ORDER BY fo.final_rank ASC
        LIMIT v_limit
        OFFSET v_offset
    )
    SELECT
        p.branch_id,
        p.restaurant_id,
        p.restaurant_name,
        p.slug,
        p.cuisine,
        p.cover_image_url,
        p.cover_card_url,
        p.logo_url,
        p.area_label,
        p.branch_name,
        p.branch_lat,
        p.branch_lng,
        p.distance_m,
        p.can_deliver,
        p.delivery_fee_from_tzs,
        p.calc_eta_min AS eta_min,
        p.calc_eta_max AS eta_max,
        p.open_now,
        -- Compute next_open_at strictly for the <= v_limit paged rows when closed
        CASE
            WHEN NOT p.open_now THEN public.get_branch_next_open_at(p.branch_id, v_now, v_service)
            ELSE NULL
        END AS next_open_at,
        p.operational_mode,
        p.is_paused,
        p.is_busy,
        p.min_price_tzs,
        p.rating,
        p.reviews_count,
        p.is_new,
        p.kitchen_verified,
        p.health_level,
        p.pickup_enabled,
        p.delivery_enabled,
        p.dine_in_enabled,
        p.result_group,
        p.final_rank AS rank_position,
        CASE
            WHEN (v_offset + v_limit) < p.total_matched THEN (v_offset + v_limit)::TEXT
            ELSE NULL
        END AS next_cursor
    FROM paged p
    ORDER BY p.final_rank ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_home_feed(
    p_lat     DOUBLE PRECISION DEFAULT NULL,
    p_lng     DOUBLE PRECISION DEFAULT NULL,
    p_service TEXT DEFAULT 'DELIVERY',
    p_now     TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_dar_day_start TIMESTAMPTZ := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_dar_day_end TIMESTAMPTZ := v_dar_day_start + INTERVAL '1 day';
    v_service TEXT := CASE upper(trim(COALESCE(p_service, 'DELIVERY')))
        WHEN 'PICKUP'   THEN 'PICKUP'
        WHEN 'TAKEAWAY' THEN 'PICKUP'
        ELSE 'DELIVERY'
    END;
    v_restaurants JSONB := '[]'::jsonb;
    v_farther_away JSONB := '[]'::jsonb;
    v_new_near_you JSONB := '[]'::jsonb;
    v_popular_dishes JSONB := '[]'::jsonb;
    v_next_cursor TEXT := NULL;
    v_viewer_id UUID := auth.uid();
    v_local_clock TIME := (COALESCE(p_now, clock_timestamp()) AT TIME ZONE 'Africa/Dar_es_Salaam')::TIME;
    v_promotions_enabled BOOLEAN := TRUE;
    v_order_again JSONB := '[]'::jsonb;
    v_right_now_dishes JSONB := '[]'::jsonb;
    v_under_5000_dishes JSONB := '[]'::jsonb;
    v_offers_near_you JSONB := '[]'::jsonb;
BEGIN
    SELECT COALESCE(promotions_enabled, TRUE) INTO v_promotions_enabled FROM public.platform_operational_settings WHERE id = TRUE;
    WITH feed_pool AS MATERIALIZED (
        SELECT *
        FROM public.get_discovery_feed(p_lat, p_lng, v_service, 'RECOMMENDED', '{}'::jsonb, NULL, 50)
    ),
    feed_page AS (
        SELECT *
        FROM feed_pool
        WHERE rank_position <= 20
    ),
    open_serviceable_pool AS MATERIALIZED (
        SELECT *
        FROM feed_pool f
        WHERE f.open_now = TRUE
          AND (v_service = 'PICKUP' OR f.can_deliver = TRUE)
    ),
    new_dedup AS (
        SELECT DISTINCT ON (osp.restaurant_id)
            osp.*
        FROM open_serviceable_pool osp
        WHERE osp.is_new = TRUE
        ORDER BY osp.restaurant_id, COALESCE(osp.distance_m, 999999999) ASC
    ),
    new_top8 AS (
        SELECT *
        FROM new_dedup
        ORDER BY COALESCE(distance_m, 999999999) ASC, branch_id ASC
        LIMIT 8
    ),
    dish_orders_14d AS MATERIALIZED (
        SELECT
            oi.menu_item_id,
            o.branch_id,
            SUM(oi.quantity)::INTEGER AS orders_14d
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        WHERE o.branch_id IN (SELECT osp.branch_id FROM open_serviceable_pool osp)
          AND o.status <> 'CANCELLED'::public.order_status_enum
          AND o.created_at >= (v_now - INTERVAL '14 days')
          AND oi.menu_item_id IS NOT NULL
        GROUP BY oi.menu_item_id, o.branch_id
    ),
    dish_sold_today AS MATERIALIZED (
        SELECT
            oi.menu_item_id,
            o.branch_id,
            COALESCE(SUM(oi.quantity), 0)::INTEGER AS sold_today
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        WHERE o.branch_id IN (SELECT osp.branch_id FROM open_serviceable_pool osp)
          AND o.created_at >= v_dar_day_start
          AND o.created_at < v_dar_day_end
          AND o.status <> 'CANCELLED'::public.order_status_enum
          AND (
              o.payment_status = 'SUCCESS'::public.payment_status_enum
              OR o.created_at > (v_now - INTERVAL '15 minutes')
          )
          AND oi.menu_item_id IS NOT NULL
        GROUP BY oi.menu_item_id, o.branch_id
    ),
    eligible_dishes AS (
        SELECT DISTINCT ON (mi.id)
            mi.id AS menu_item_id,
            mi.name_en,
            mi.name_sw,
            mi.description_en,
            mi.description_sw,
            mi.daypart_start,
            mi.daypart_end,
            mi.photo_url,
            mi.photo_card_url,
            COALESCE(bmi.price_tzs, mi.price_tzs)::INTEGER AS price_tzs,
            osp.restaurant_id,
            osp.restaurant_name,
            osp.branch_id,
            osp.area_label,
            osp.cuisine,
            osp.distance_m,
            osp.eta_min,
            osp.eta_max,
            osp.delivery_fee_from_tzs,
            osp.rating AS restaurant_rating,
            osp.reviews_count AS restaurant_reviews_count,
            osp.kitchen_verified,
            COALESCE(d14.orders_14d, 0)::INTEGER AS orders_14d,
            CASE
                WHEN bmi.daily_limit IS NULL THEN NULL::INTEGER
                WHEN GREATEST(bmi.daily_limit - COALESCE(dst.sold_today, 0), 0) <= 3
                    THEN GREATEST(bmi.daily_limit - COALESCE(dst.sold_today, 0), 0)::INTEGER
                ELSE NULL::INTEGER
            END AS remaining_today,
            (
                bmi.daily_limit IS NOT NULL
                AND GREATEST(bmi.daily_limit - COALESCE(dst.sold_today, 0), 0) = 0
            ) AS is_sold_out_today,
            NULLIF(
                GREATEST(
                    COALESCE(rb.prices_confirmed_at, '1970-01-01'::timestamptz),
                    COALESCE(bmi.last_price_verified_at, '1970-01-01'::timestamptz),
                    COALESCE(mi.last_price_verified_at, '1970-01-01'::timestamptz)
                ),
                '1970-01-01'::timestamptz
            ) AS price_verified_at,
            (
                NULLIF(
                    GREATEST(
                        COALESCE(rb.prices_confirmed_at, '1970-01-01'::timestamptz),
                        COALESCE(bmi.last_price_verified_at, '1970-01-01'::timestamptz),
                        COALESCE(mi.last_price_verified_at, '1970-01-01'::timestamptz)
                    ),
                    '1970-01-01'::timestamptz
                ) >= (v_now - INTERVAL '14 days')
            ) AS is_price_verified,
            CASE
                WHEN COALESCE(dra.verified_rating_count, 0) >= 3 THEN ROUND(dra.average_rating, 1)
                ELSE osp.rating
            END AS dish_rating,
            (
                (LEAST(40.0, LN(1.0 + COALESCE(d14.orders_14d, 0)::NUMERIC) * 14.0))
                + (
                    CASE
                        WHEN COALESCE(dra.verified_rating_count, 0) >= 3 THEN (dra.average_rating / 5.0) * 25.0
                        WHEN osp.rating IS NOT NULL THEN (osp.rating / 5.0) * 22.0
                        ELSE 14.0
                    END
                )
                + (35.0 / (1.0 + COALESCE(osp.distance_m, 4000)::NUMERIC / 2500.0))
            )::NUMERIC AS dish_score
        FROM open_serviceable_pool osp
        JOIN public.restaurant_branches rb ON rb.id = osp.branch_id
        JOIN public.menu_items mi ON mi.restaurant_id = osp.restaurant_id
        LEFT JOIN public.branch_menu_items bmi
               ON bmi.branch_id = osp.branch_id
              AND bmi.menu_item_id = mi.id
        LEFT JOIN dish_orders_14d d14
               ON d14.menu_item_id = mi.id
              AND d14.branch_id = osp.branch_id
        LEFT JOIN dish_sold_today dst
               ON dst.menu_item_id = mi.id
              AND dst.branch_id = osp.branch_id
        LEFT JOIN public.dish_rating_aggregates dra
               ON dra.menu_item_id = mi.id
        WHERE mi.is_available = TRUE
          AND mi.is_archived = FALSE
          AND COALESCE(mi.stock_status::TEXT, 'IN_STOCK') <> 'OUT_OF_STOCK'
          AND (mi.unavailable_until IS NULL OR mi.unavailable_until <= v_now)
          AND COALESCE(bmi.is_available, TRUE) = TRUE
          AND COALESCE(bmi.stock_status, 'IN_STOCK') <> 'OUT_OF_STOCK'
          AND COALESCE(bmi.operational_status::TEXT, 'IN_STOCK') <> 'OUT_OF_STOCK'
          AND (bmi.unavailable_until IS NULL OR bmi.unavailable_until <= v_now)
          AND (bmi.daily_limit IS NULL OR GREATEST(bmi.daily_limit - COALESCE(dst.sold_today, 0), 0) > 0)
          AND COALESCE(bmi.price_tzs, mi.price_tzs) > 0
        ORDER BY mi.id, COALESCE(osp.distance_m, 999999999) ASC
    ),
    capped_per_restaurant AS (
        SELECT
            ed.*,
            ROW_NUMBER() OVER (
                PARTITION BY ed.restaurant_id
                ORDER BY ed.dish_score DESC, ed.orders_14d DESC, ed.menu_item_id ASC
            ) AS per_rest_rank
        FROM eligible_dishes ed
    ),
    top_dishes AS (
        SELECT *
        FROM capped_per_restaurant
        WHERE per_rest_rank <= 2
        ORDER BY dish_score DESC, orders_14d DESC, COALESCE(distance_m, 999999999) ASC, menu_item_id ASC
        LIMIT 10
    ),
    right_now_top AS (
        SELECT *
        FROM eligible_dishes ed
        WHERE ed.daypart_start IS NOT NULL
          AND ed.daypart_end IS NOT NULL
          AND (
              (ed.daypart_start <= ed.daypart_end AND v_local_clock >= ed.daypart_start AND v_local_clock <= ed.daypart_end)
              OR (ed.daypart_start > ed.daypart_end AND (v_local_clock >= ed.daypart_start OR v_local_clock <= ed.daypart_end))
          )
        ORDER BY ed.dish_score DESC, ed.orders_14d DESC, COALESCE(ed.distance_m, 999999999) ASC, ed.menu_item_id ASC
        LIMIT 10
    ),
    under_5000_top AS (
        SELECT *
        FROM eligible_dishes ed
        WHERE ed.price_tzs <= 5000
        ORDER BY COALESCE(ed.dish_rating, 0) DESC, COALESCE(ed.distance_m, 999999999) ASC, ed.price_tzs ASC, ed.menu_item_id ASC
        LIMIT 10
    ),
    offers_top AS (
        SELECT osp.*
        FROM open_serviceable_pool osp
        WHERE COALESCE(v_promotions_enabled, TRUE)
          AND EXISTS (
              SELECT 1 FROM public.promotions pr
              WHERE pr.status = 'ACTIVE'
                AND pr.starts_at <= v_now
                AND pr.ends_at > v_now
                AND (pr.restaurant_id IS NULL OR pr.restaurant_id = osp.restaurant_id)
                AND (pr.branch_ids IS NULL OR osp.branch_id = ANY(pr.branch_ids))
                AND public._is_promotion_eligible_for_user(pr, v_viewer_id, v_now)
          )
        ORDER BY osp.rank_position ASC
        LIMIT 10
    )
    SELECT
        COALESCE(
            (SELECT jsonb_agg(row_to_json(fp)::jsonb ORDER BY fp.rank_position)
             FROM feed_page fp
             WHERE fp.result_group = 'PRIMARY'),
            '[]'::jsonb
        ),
        COALESCE(
            (SELECT jsonb_agg(row_to_json(fp)::jsonb ORDER BY fp.rank_position)
             FROM feed_page fp
             WHERE fp.result_group = 'FARTHER_AWAY'),
            '[]'::jsonb
        ),
        COALESCE(
            (SELECT jsonb_agg(row_to_json(nt)::jsonb ORDER BY COALESCE(nt.distance_m, 999999999) ASC, nt.branch_id ASC)
             FROM new_top8 nt),
            '[]'::jsonb
        ),
        COALESCE(
            (SELECT jsonb_agg(
                jsonb_build_object(
                    'menu_item_id', td.menu_item_id,
                    'name_en', td.name_en,
                    'name_sw', td.name_sw,
                    'description_en', td.description_en,
                    'description_sw', td.description_sw,
                    'photo_url', td.photo_url,
                    'photo_card_url', td.photo_card_url,
                    'price_tzs', td.price_tzs,
                    'restaurant_id', td.restaurant_id,
                    'restaurant_name', td.restaurant_name,
                    'branch_id', td.branch_id,
                    'area_label', td.area_label,
                    'cuisine', td.cuisine,
                    'distance_m', td.distance_m,
                    'eta_min', td.eta_min,
                    'eta_max', td.eta_max,
                    'delivery_fee_from_tzs', td.delivery_fee_from_tzs,
                    'rating', td.dish_rating,
                    'restaurant_rating', td.restaurant_rating,
                    'restaurant_reviews_count', td.restaurant_reviews_count,
                    'kitchen_verified', td.kitchen_verified,
                    'orders_14d', td.orders_14d,
                    'remaining_today', td.remaining_today,
                    'is_sold_out_today', td.is_sold_out_today,
                    'price_verified_at', td.price_verified_at,
                    'is_price_verified', td.is_price_verified
                )
                ORDER BY td.dish_score DESC, td.orders_14d DESC, td.menu_item_id ASC
             ) FROM top_dishes td),
            '[]'::jsonb
        ),
        CASE
            WHEN (SELECT COUNT(*) FROM feed_pool) > 20 THEN '20'
            ELSE NULL
        END,
        COALESCE(
            (SELECT jsonb_agg(
                jsonb_build_object(
                    'menu_item_id', rn.menu_item_id, 'name_en', rn.name_en, 'name_sw', rn.name_sw,
                    'description_en', rn.description_en, 'description_sw', rn.description_sw,
                    'photo_url', rn.photo_url, 'photo_card_url', rn.photo_card_url,
                    'price_tzs', rn.price_tzs, 'restaurant_id', rn.restaurant_id,
                    'restaurant_name', rn.restaurant_name, 'branch_id', rn.branch_id,
                    'area_label', rn.area_label, 'cuisine', rn.cuisine, 'distance_m', rn.distance_m,
                    'eta_min', rn.eta_min, 'eta_max', rn.eta_max,
                    'delivery_fee_from_tzs', rn.delivery_fee_from_tzs, 'rating', rn.dish_rating,
                    'restaurant_rating', rn.restaurant_rating, 'restaurant_reviews_count', rn.restaurant_reviews_count,
                    'kitchen_verified', rn.kitchen_verified, 'orders_14d', rn.orders_14d,
                    'remaining_today', rn.remaining_today, 'is_sold_out_today', rn.is_sold_out_today,
                    'price_verified_at', rn.price_verified_at, 'is_price_verified', rn.is_price_verified
                ) ORDER BY rn.dish_score DESC, rn.orders_14d DESC, rn.menu_item_id ASC
            ) FROM right_now_top rn),
            '[]'::jsonb
        ),
        COALESCE(
            (SELECT jsonb_agg(
                jsonb_build_object(
                    'menu_item_id', u5.menu_item_id, 'name_en', u5.name_en, 'name_sw', u5.name_sw,
                    'description_en', u5.description_en, 'description_sw', u5.description_sw,
                    'photo_url', u5.photo_url, 'photo_card_url', u5.photo_card_url,
                    'price_tzs', u5.price_tzs, 'restaurant_id', u5.restaurant_id,
                    'restaurant_name', u5.restaurant_name, 'branch_id', u5.branch_id,
                    'area_label', u5.area_label, 'cuisine', u5.cuisine, 'distance_m', u5.distance_m,
                    'eta_min', u5.eta_min, 'eta_max', u5.eta_max,
                    'delivery_fee_from_tzs', u5.delivery_fee_from_tzs, 'rating', u5.dish_rating,
                    'restaurant_rating', u5.restaurant_rating, 'restaurant_reviews_count', u5.restaurant_reviews_count,
                    'kitchen_verified', u5.kitchen_verified, 'orders_14d', u5.orders_14d,
                    'remaining_today', u5.remaining_today, 'is_sold_out_today', u5.is_sold_out_today,
                    'price_verified_at', u5.price_verified_at, 'is_price_verified', u5.is_price_verified
                ) ORDER BY COALESCE(u5.dish_rating, 0) DESC, COALESCE(u5.distance_m, 999999999) ASC, u5.price_tzs ASC, u5.menu_item_id ASC
            ) FROM under_5000_top u5),
            '[]'::jsonb
        ),
        COALESCE(
            (SELECT jsonb_agg(row_to_json(ot)::jsonb ORDER BY ot.rank_position ASC) FROM offers_top ot),
            '[]'::jsonb
        )
    INTO v_restaurants, v_farther_away, v_new_near_you, v_popular_dishes, v_next_cursor, v_right_now_dishes, v_under_5000_dishes, v_offers_near_you;

    IF v_viewer_id IS NOT NULL THEN
        SELECT COALESCE(jsonb_agg(sub.obj ORDER BY sub.created_at DESC), '[]'::jsonb)
        INTO v_order_again
        FROM (
            SELECT DISTINCT ON (o.restaurant_id)
                o.created_at,
                jsonb_build_object(
                    'order_id', o.id,
                    'order_number', o.order_number,
                    'restaurant_id', o.restaurant_id,
                    'restaurant_name', r.name,
                    'branch_id', o.branch_id,
                    'total_tzs', o.total_tzs,
                    'created_at', o.created_at,
                    'items', COALESCE((
                        SELECT jsonb_agg(jsonb_build_object(
                            'menu_item_id', oi.menu_item_id,
                            'item_name', COALESCE(oi.item_name_snapshot, oi.item_name),
                            'quantity', oi.quantity,
                            'price_tzs', COALESCE(bmi.price_tzs, mi.price_tzs),
                            'photo_card_url', COALESCE(mi.photo_card_url, mi.photo_url),
                            'is_available', (
                                COALESCE(mi.is_available, TRUE)
                                AND COALESCE(bmi.operational_status::TEXT, 'IN_STOCK') = 'IN_STOCK'
                            ),
                            'is_sold_out_today', (COALESCE(bmi.operational_status::TEXT, 'IN_STOCK') = 'SOLD_OUT_TODAY'),
                            'has_modifiers', EXISTS (
                                SELECT 1 FROM public.menu_modifier_groups mg WHERE mg.menu_item_id = mi.id
                            )
                        ) ORDER BY oi.id ASC)
                        FROM public.order_items oi
                        JOIN public.menu_items mi ON mi.id = oi.menu_item_id
                        LEFT JOIN public.branch_menu_items bmi ON bmi.branch_id = o.branch_id AND bmi.menu_item_id = mi.id
                        WHERE oi.order_id = o.id
                          AND COALESCE(mi.is_archived, FALSE) = FALSE
                    ), '[]'::jsonb)
                ) AS obj
            FROM public.orders o
            JOIN public.restaurants r ON r.id = o.restaurant_id
            WHERE o.user_id = v_viewer_id
              AND o.status = 'COMPLETED'::public.order_status_enum
              AND o.branch_id IS NOT NULL
              AND public.is_branch_open_at(o.branch_id, v_now, v_service)
            ORDER BY o.restaurant_id, o.created_at DESC
        ) sub
        LIMIT 5;
    END IF;

    RETURN jsonb_build_object(
        'service', v_service,
        'new_near_you', v_new_near_you,
        'popular_dishes', v_popular_dishes,
        'restaurants', v_restaurants,
        'farther_away', v_farther_away,
        'order_again', v_order_again,
        'right_now_dishes', v_right_now_dishes,
        'under_5000_dishes', v_under_5000_dishes,
        'offers_near_you', v_offers_near_you,
        'next_cursor', v_next_cursor,
        'generated_at', v_now
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_restaurant_page(
    p_restaurant_id VARCHAR(80),
    p_lat           DOUBLE PRECISION DEFAULT NULL,
    p_lng           DOUBLE PRECISION DEFAULT NULL,
    p_service       TEXT DEFAULT 'DELIVERY',
    p_branch_id     UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_service TEXT := CASE upper(trim(COALESCE(p_service, 'DELIVERY')))
        WHEN 'PICKUP'   THEN 'PICKUP'
        WHEN 'TAKEAWAY' THEN 'PICKUP'
        ELSE 'DELIVERY'
    END;
    v_service_enum public.branch_service_type_enum;
    v_local_ts TIMESTAMP := v_now AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_today_dow SMALLINT := EXTRACT(DOW FROM v_local_ts)::SMALLINT;
    v_free_days INTEGER := 30;
    v_platform_min_order INTEGER := 0;

    v_rest RECORD;
    v_branch RECORD;
    v_pricing RECORD;
    v_open_now BOOLEAN := FALSE;
    v_next_open_at TIMESTAMPTZ := NULL;
    v_is_paused BOOLEAN := FALSE;
    v_is_busy BOOLEAN := FALSE;
    v_distance_m INTEGER := NULL;
    v_can_deliver BOOLEAN := FALSE;
    v_delivery_fee_from_tzs INTEGER := NULL;
    v_min_order_tzs INTEGER := 0;
    v_median_prep DOUBLE PRECISION := NULL;
    v_base_eta INTEGER := 20;
    v_eta_min INTEGER := 15;
    v_eta_max INTEGER := 25;
    v_pickup_eta_min INTEGER := 15;
    v_pickup_eta_max INTEGER := 25;
    v_busy_extra INTEGER := 0;
    v_travel_min INTEGER := 0;
    v_most_ordered JSONB := '[]'::jsonb;
    v_week_hours JSONB := '[]'::jsonb;
    v_today_hours JSONB := NULL;
    v_categories JSONB := '[]'::jsonb;
    v_review_avg NUMERIC(3,1) := NULL;
    v_review_count INTEGER := 0;
    v_recent_reviews JSONB := '[]'::jsonb;
    v_area_label TEXT := NULL;
    v_is_new BOOLEAN := FALSE;
    v_has_exact_hours BOOLEAN := FALSE;
    v_has_pickup_hours BOOLEAN := FALSE;
BEGIN
    v_service_enum := CASE WHEN v_service = 'PICKUP'
        THEN 'PICKUP'::public.branch_service_type_enum
        ELSE 'RESTAURANT_DELIVERY'::public.branch_service_type_enum
    END;

    SELECT
        GREATEST(1, COALESCE(new_restaurant_free_days, 30)),
        GREATEST(0, COALESCE(minimum_order_value_tzs, 0))
    INTO v_free_days, v_platform_min_order
    FROM public.platform_financial_settings
    WHERE id = TRUE;

    -- 1. Load public restaurant record (enforce published/verified/active guard)
    SELECT
        r.id,
        r.name,
        r.slug,
        COALESCE(r.cuisine, '')::TEXT AS cuisine,
        r.description,
        COALESCE(r.approved_storefront_url, r.cover_image_url)::TEXT AS cover_image_url,
        r.cover_card_url::TEXT AS cover_card_url,
        r.logo_url::TEXT AS logo_url,
        COALESCE(r.is_verified, FALSE) AS is_verified,
        COALESCE(r.kitchen_verified, FALSE) AS kitchen_verified,
        r.launched_at,
        r.neighborhood
    INTO v_rest
    FROM public.restaurants r
    WHERE r.id = p_restaurant_id
      AND r.is_active = TRUE
      AND r.is_published = TRUE
      AND r.launch_status = 'PUBLISHED'
      AND r.is_verified = TRUE
      AND r.verification_status = 'VERIFIED'::public.verification_status_enum
      AND r.archived_at IS NULL
      AND r.name NOT ILIKE '[DELETED]%';

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'status', 'NOT_FOUND',
            'error_code', 'RESTAURANT_NOT_FOUND',
            'generated_at', v_now
        );
    END IF;

    v_is_new := (
        v_rest.launched_at IS NOT NULL
        AND v_rest.launched_at >= (v_now - (v_free_days || ' days')::INTERVAL)
    );

    -- 2. Select requested active branch OR nearest open active branch
    IF p_branch_id IS NOT NULL THEN
        SELECT
            b.*,
            CASE
                WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL AND b.latitude IS NOT NULL AND b.longitude IS NOT NULL THEN
                    ROUND(
                        6371000.0 * 2.0 * asin(sqrt(
                            LEAST(1.0,
                                power(sin(radians((b.latitude::DOUBLE PRECISION - p_lat) / 2.0)), 2) +
                                cos(radians(p_lat)) * cos(radians(b.latitude::DOUBLE PRECISION)) *
                                power(sin(radians((b.longitude::DOUBLE PRECISION - p_lng) / 2.0)), 2)
                            )
                        ))
                    )::INTEGER
                ELSE NULL::INTEGER
            END AS calc_distance_m,
            public.is_branch_open_at(b.id, v_now, v_service) AS calc_open_now
        INTO v_branch
        FROM public.restaurant_branches b
        WHERE b.id = p_branch_id
          AND b.restaurant_id = p_restaurant_id
          AND b.is_active = TRUE;
    ELSE
        SELECT
            b.*,
            CASE
                WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL AND b.latitude IS NOT NULL AND b.longitude IS NOT NULL THEN
                    ROUND(
                        6371000.0 * 2.0 * asin(sqrt(
                            LEAST(1.0,
                                power(sin(radians((b.latitude::DOUBLE PRECISION - p_lat) / 2.0)), 2) +
                                cos(radians(p_lat)) * cos(radians(b.latitude::DOUBLE PRECISION)) *
                                power(sin(radians((b.longitude::DOUBLE PRECISION - p_lng) / 2.0)), 2)
                            )
                        ))
                    )::INTEGER
                ELSE NULL::INTEGER
            END AS calc_distance_m,
            public.is_branch_open_at(b.id, v_now, v_service) AS calc_open_now
        INTO v_branch
        FROM public.restaurant_branches b
        WHERE b.restaurant_id = p_restaurant_id
          AND b.is_active = TRUE
        ORDER BY
            public.is_branch_open_at(b.id, v_now, v_service) DESC,
            CASE
                WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL AND b.latitude IS NOT NULL AND b.longitude IS NOT NULL THEN
                    ROUND(
                        6371000.0 * 2.0 * asin(sqrt(
                            LEAST(1.0,
                                power(sin(radians((b.latitude::DOUBLE PRECISION - p_lat) / 2.0)), 2) +
                                cos(radians(p_lat)) * cos(radians(b.latitude::DOUBLE PRECISION)) *
                                power(sin(radians((b.longitude::DOUBLE PRECISION - p_lng) / 2.0)), 2)
                            )
                        ))
                    )::INTEGER
                ELSE 999999999
            END ASC,
            b.created_at ASC
        LIMIT 1;
    END IF;

    -- Never fall back to restaurant_id as branch_id
    IF NOT FOUND OR v_branch.id IS NULL THEN
        RETURN jsonb_build_object(
            'status', 'NOT_AVAILABLE',
            'error_code', 'NO_ACTIVE_BRANCH',
            'restaurant', jsonb_build_object(
                'id', v_rest.id,
                'name', v_rest.name,
                'cuisine', v_rest.cuisine,
                'cover_image_url', v_rest.cover_image_url,
                'logo_url', v_rest.logo_url
            ),
            'generated_at', v_now
        );
    END IF;

    v_distance_m := v_branch.calc_distance_m;
    v_open_now := COALESCE(v_branch.calc_open_now, FALSE);
    v_is_paused := (
        v_branch.operational_mode = 'PAUSED'::public.branch_operational_mode_enum
        AND (v_branch.paused_until IS NULL OR v_branch.paused_until > v_now)
    );
    v_is_busy := (
        v_branch.operational_mode = 'BUSY'::public.branch_operational_mode_enum
        AND (v_branch.busy_until IS NULL OR v_branch.busy_until > v_now)
    );
    IF NOT v_open_now THEN
        v_next_open_at := public.get_branch_next_open_at(v_branch.id, v_now, v_service);
    END IF;

    v_area_label := COALESCE(
        NULLIF(trim(v_branch.ward), ''),
        NULLIF(trim(v_branch.district), ''),
        NULLIF(trim(v_rest.neighborhood), '')
    );

    -- 3. Service facts: delivery pricing, minimum order, ETA window
    SELECT *
    INTO v_pricing
    FROM public.branch_delivery_pricing bdp
    WHERE bdp.branch_id = v_branch.id;

    SELECT COALESCE(MIN(bdz.minimum_order_tzs), v_platform_min_order, 0)::INTEGER
    INTO v_min_order_tzs
    FROM public.branch_delivery_zones bdz
    WHERE bdz.branch_id = v_branch.id
      AND bdz.is_active = TRUE
      AND bdz.minimum_order_tzs > 0;

    v_min_order_tzs := COALESCE(v_min_order_tzs, v_platform_min_order, 0);

    IF COALESCE(v_branch.delivery_enabled, FALSE) = TRUE
       AND v_pricing.branch_id IS NOT NULL
       AND v_pricing.configuration_confirmed = TRUE
       AND (v_distance_m IS NULL OR v_distance_m <= v_pricing.max_delivery_distance_meters)
    THEN
        v_can_deliver := TRUE;
        v_delivery_fee_from_tzs := LEAST(
            v_pricing.maximum_fee_tzs,
            GREATEST(
                v_pricing.minimum_fee_tzs,
                v_pricing.base_fee_tzs + (
                    CASE
                        WHEN GREATEST(0, CEIL(COALESCE(v_distance_m, 0) * 1.3) - v_pricing.included_distance_meters) > 0
                             AND v_pricing.billing_increment_meters > 0
                        THEN CEIL(
                            GREATEST(0, CEIL(COALESCE(v_distance_m, 0) * 1.3) - v_pricing.included_distance_meters)::NUMERIC
                            / v_pricing.billing_increment_meters::NUMERIC
                        )::INTEGER * v_pricing.fee_per_increment_tzs
                        ELSE 0
                    END
                )
            )
        )::INTEGER;
    END IF;

    v_median_prep := public.mlohub_branch_prep_minutes(v_branch.id, v_now)::DOUBLE PRECISION;
    v_busy_extra := CASE WHEN v_is_busy THEN COALESCE(v_branch.busy_delay_minutes, 0) ELSE 0 END;
    v_travel_min := CASE
        WHEN v_service = 'DELIVERY' AND v_can_deliver AND v_distance_m IS NOT NULL
        THEN CEIL(v_distance_m::NUMERIC / 300.0)::INTEGER
        ELSE 0
    END;

    SELECT ew.eta_min, ew.eta_max
    INTO v_eta_min, v_eta_max
    FROM public.mlohub_eta_window(v_median_prep::NUMERIC, v_busy_extra, v_travel_min, v_service) ew;

    SELECT ew.eta_min, ew.eta_max
    INTO v_pickup_eta_min, v_pickup_eta_max
    FROM public.mlohub_eta_window(v_median_prep::NUMERIC, v_busy_extra, 0, 'PICKUP') ew;

    -- 4. Today & weekly operating hours
    SELECT
        EXISTS (SELECT 1 FROM public.branch_operating_hours WHERE branch_id = v_branch.id AND service_type = v_service_enum),
        EXISTS (SELECT 1 FROM public.branch_operating_hours WHERE branch_id = v_branch.id AND service_type = 'PICKUP'::public.branch_service_type_enum)
    INTO v_has_exact_hours, v_has_pickup_hours;

    IF v_has_exact_hours OR v_has_pickup_hours THEN
        SELECT COALESCE(
            jsonb_agg(
                jsonb_build_object(
                    'day_of_week', h.day_of_week,
                    'opens_at', to_char(h.opens_at, 'HH24:MI'),
                    'closes_at', to_char(h.closes_at, 'HH24:MI'),
                    'is_closed', h.is_closed
                ) ORDER BY h.day_of_week
            ),
            '[]'::jsonb
        )
        INTO v_week_hours
        FROM public.branch_operating_hours h
        WHERE h.branch_id = v_branch.id
          AND h.service_type = CASE
              WHEN v_has_exact_hours THEN v_service_enum
              ELSE 'PICKUP'::public.branch_service_type_enum
          END;

        SELECT elem
        INTO v_today_hours
        FROM jsonb_array_elements(v_week_hours) elem
        WHERE (elem->>'day_of_week')::SMALLINT = v_today_dow
        LIMIT 1;
    ELSIF v_branch.opening_hours IS NOT NULL AND v_branch.opening_hours <> '{}'::jsonb THEN
        SELECT COALESCE(
            jsonb_agg(
                jsonb_build_object(
                    'day_of_week', d.dow,
                    'opens_at', CASE WHEN d.rng ~ '^[0-9]{2}:[0-9]{2}-[0-9]{2}:[0-9]{2}$' THEN split_part(d.rng, '-', 1) ELSE NULL END,
                    'closes_at', CASE WHEN d.rng ~ '^[0-9]{2}:[0-9]{2}-[0-9]{2}:[0-9]{2}$' THEN split_part(d.rng, '-', 2) ELSE NULL END,
                    'is_closed', lower(trim(COALESCE(d.rng, ''))) = 'closed'
                ) ORDER BY d.dow
            ),
            '[]'::jsonb
        )
        INTO v_week_hours
        FROM (
            SELECT
                gs AS dow,
                CASE WHEN gs BETWEEN 1 AND 5 THEN v_branch.opening_hours->>'mon_fri' ELSE v_branch.opening_hours->>'sat_sun' END AS rng
            FROM generate_series(0, 6) gs
        ) d;

        SELECT elem
        INTO v_today_hours
        FROM jsonb_array_elements(v_week_hours) elem
        WHERE (elem->>'day_of_week')::SMALLINT = v_today_dow
        LIMIT 1;
    END IF;

    -- 5. Categories & dishes (using get_today_item_availability_public for sold_out_today & remaining <= 3)
    WITH pub_avail AS MATERIALIZED (
        SELECT *
        FROM public.get_today_item_availability_public(v_branch.id)
    ),
    mod_items AS MATERIALIZED (
        SELECT DISTINCT g.menu_item_id
        FROM public.menu_modifier_groups g
        JOIN public.menu_items mi ON mi.id = g.menu_item_id
        WHERE mi.restaurant_id = p_restaurant_id
    ),
    resolved_items AS (
        SELECT
            mi.id,
            mi.category_id,
            COALESCE(mc.name_en, 'Dishes')::TEXT AS cat_name_en,
            COALESCE(mc.name_sw, mc.name_en, 'Vyakula')::TEXT AS cat_name_sw,
            COALESCE(mc.display_order, 999)::INTEGER AS cat_order,
            mi.name_en::TEXT AS name_en,
            COALESCE(mi.name_sw, mi.name_en)::TEXT AS name_sw,
            mi.description_en::TEXT AS description_en,
            mi.description_sw::TEXT AS description_sw,
            COALESCE(bmi.price_tzs, mi.price_tzs)::INTEGER AS price_tzs,
            mi.photo_url::TEXT AS photo_url,
            mi.photo_card_url::TEXT AS photo_card_url,
            COALESCE(pa.is_sold_out_today, NOT (COALESCE(mi.is_available, FALSE) AND COALESCE(bmi.is_available, TRUE))) AS is_sold_out_today,
            NOT COALESCE(pa.is_sold_out_today, NOT (COALESCE(mi.is_available, FALSE) AND COALESCE(bmi.is_available, TRUE))) AS is_available,
            pa.remaining_today AS remaining_today,
            (md.menu_item_id IS NOT NULL) AS has_modifiers
        FROM public.menu_items mi
        LEFT JOIN public.menu_categories mc ON mc.id = mi.category_id
        LEFT JOIN public.branch_menu_items bmi ON bmi.branch_id = v_branch.id AND bmi.menu_item_id = mi.id
        LEFT JOIN pub_avail pa ON pa.menu_item_id = mi.id
        LEFT JOIN mod_items md ON md.menu_item_id = mi.id
        WHERE mi.restaurant_id = p_restaurant_id
          AND COALESCE(mi.is_archived, FALSE) = FALSE
          AND COALESCE(bmi.operational_status::TEXT, 'IN_STOCK') <> 'HIDDEN'
          AND COALESCE(bmi.price_tzs, mi.price_tzs, 0) > 0
    ),
    grouped_cats AS (
        SELECT
            COALESCE(ri.category_id, 'uncategorized')::TEXT AS cat_id,
            ri.cat_name_en,
            ri.cat_name_sw,
            MIN(ri.cat_order) AS cat_order,
            jsonb_agg(
                jsonb_build_object(
                    'id', ri.id,
                    'name_en', ri.name_en,
                    'name_sw', ri.name_sw,
                    'description_en', ri.description_en,
                    'description_sw', ri.description_sw,
                    'price_tzs', ri.price_tzs,
                    'photo_url', ri.photo_url,
                    'photo_card_url', ri.photo_card_url,
                    'is_available', ri.is_available,
                    'is_sold_out_today', ri.is_sold_out_today,
                    'remaining_today', ri.remaining_today,
                    'has_modifiers', ri.has_modifiers
                ) ORDER BY ri.is_available DESC, ri.name_en ASC
            ) AS dishes
        FROM resolved_items ri
        GROUP BY COALESCE(ri.category_id, 'uncategorized'), ri.cat_name_en, ri.cat_name_sw
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', gc.cat_id,
                'name_en', gc.cat_name_en,
                'name_sw', gc.cat_name_sw,
                'display_order', gc.cat_order,
                'dishes', gc.dishes
            ) ORDER BY gc.cat_order ASC, gc.cat_name_en ASC
        ),
        '[]'::jsonb
    )
    INTO v_categories
    FROM grouped_cats gc;

    -- 5b. Most ordered dishes (top 6, >= 3 distinct completed orders in 30d, available, visible category, no counts)
    WITH pub_avail AS (
        SELECT * FROM public.get_today_item_availability_public(v_branch.id)
    ),
    mod_items AS (
        SELECT DISTINCT g.menu_item_id
        FROM public.menu_modifier_groups g
        JOIN public.menu_items mi ON mi.id = g.menu_item_id
        WHERE mi.restaurant_id = p_restaurant_id
    ),
    most_ordered_ranked AS (
        SELECT
            mi.id,
            mi.name_en,
            mi.name_sw,
            mi.description_en,
            mi.description_sw,
            COALESCE(bmi.price_tzs, mi.price_tzs) AS price_tzs,
            mi.photo_url,
            COALESCE(mi.photo_card_url, mi.photo_url) AS photo_card_url,
            TRUE AS is_available,
            COALESCE(pa.is_sold_out_today, FALSE) AS is_sold_out_today,
            pa.remaining_today,
            (md.menu_item_id IS NOT NULL) AS has_modifiers,
            COUNT(DISTINCT o.id)::INTEGER AS ord_cnt,
            ROW_NUMBER() OVER (
                ORDER BY COUNT(DISTINCT o.id) DESC, mi.name_en ASC, mi.id ASC
            )::INTEGER AS dish_rank
        FROM public.orders o
        JOIN public.order_items oi ON oi.order_id = o.id
        JOIN public.menu_items mi ON mi.id = oi.menu_item_id
        LEFT JOIN public.menu_categories mc ON mc.id = mi.category_id
        LEFT JOIN public.branch_menu_items bmi ON bmi.branch_id = v_branch.id AND bmi.menu_item_id = mi.id
        LEFT JOIN pub_avail pa ON pa.menu_item_id = mi.id
        LEFT JOIN mod_items md ON md.menu_item_id = mi.id
        WHERE o.branch_id = v_branch.id
          AND o.status = 'COMPLETED'::public.order_status_enum
          AND o.created_at >= (v_now - INTERVAL '30 days')
          AND mi.restaurant_id = p_restaurant_id
          AND COALESCE(mi.is_archived, FALSE) = FALSE
          AND COALESCE(mc.is_active, TRUE) = TRUE
          AND NOT COALESCE(pa.is_sold_out_today, NOT (COALESCE(mi.is_available, FALSE) AND COALESCE(bmi.is_available, TRUE)))
          AND COALESCE(bmi.operational_status::TEXT, 'IN_STOCK') = 'IN_STOCK'
          AND COALESCE(bmi.price_tzs, mi.price_tzs, 0) > 0
        GROUP BY
            mi.id, mi.name_en, mi.name_sw, mi.description_en, mi.description_sw,
            bmi.price_tzs, mi.price_tzs, mi.photo_url, mi.photo_card_url,
            pa.is_sold_out_today, pa.remaining_today, md.menu_item_id
        HAVING COUNT(DISTINCT o.id) >= 3
        ORDER BY COUNT(DISTINCT o.id) DESC, mi.name_en ASC, mi.id ASC
        LIMIT 6
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', mor.id,
                'name_en', mor.name_en,
                'name_sw', mor.name_sw,
                'description_en', mor.description_en,
                'description_sw', mor.description_sw,
                'price_tzs', mor.price_tzs,
                'photo_url', mor.photo_url,
                'photo_card_url', mor.photo_card_url,
                'is_available', mor.is_available,
                'is_sold_out_today', mor.is_sold_out_today,
                'remaining_today', mor.remaining_today,
                'has_modifiers', mor.has_modifiers,
                'rank', mor.dish_rank
            )
            ORDER BY mor.dish_rank ASC
        ),
        '[]'::jsonb
    )
    INTO v_most_ordered
    FROM most_ordered_ranked mor;

    -- 6. Reviews summary (average NULL when count < 3) + 3 recent published reviews (public fields only)
    SELECT
        COUNT(*)::INTEGER,
        CASE WHEN COUNT(*) >= 3 THEN ROUND(AVG(rv.rating)::NUMERIC, 1) ELSE NULL::NUMERIC(3,1) END
    INTO v_review_count, v_review_avg
    FROM public.reviews rv
    WHERE rv.restaurant_id = p_restaurant_id
      AND rv.visibility_status = 'PUBLISHED';

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', r3.id,
                'rating', r3.rating,
                'comment', r3.comment,
                'author_name', r3.author_name,
                'created_at', r3.created_at
            ) ORDER BY r3.created_at DESC
        ),
        '[]'::jsonb
    )
    INTO v_recent_reviews
    FROM (
        SELECT
            rv.id,
            rv.rating,
            rv.comment,
            COALESCE(NULLIF(split_part(trim(COALESCE(p.full_name, '')), ' ', 1), ''), 'MloHub Customer')::TEXT AS author_name,
            rv.created_at
        FROM public.reviews rv
        LEFT JOIN public.profiles p ON p.id = rv.user_id
        WHERE rv.restaurant_id = p_restaurant_id
          AND rv.visibility_status = 'PUBLISHED'
        ORDER BY rv.created_at DESC
        LIMIT 3
    ) r3;

    RETURN jsonb_build_object(
        'status', 'OK',
        'restaurant', jsonb_build_object(
            'id', v_rest.id,
            'name', v_rest.name,
            'slug', v_rest.slug,
            'cuisine', v_rest.cuisine,
            'description', v_rest.description,
            'cover_image_url', v_rest.cover_image_url,
            'cover_card_url', v_rest.cover_card_url,
            'logo_url', v_rest.logo_url,
            'is_verified', v_rest.is_verified,
            'kitchen_verified', v_rest.kitchen_verified,
            'is_new', v_is_new,
            'area_label', v_area_label,
            'address', v_branch.address,
            'latitude', v_branch.latitude,
            'longitude', v_branch.longitude
        ),
        'branch', jsonb_build_object(
            'id', v_branch.id,
            'name', v_branch.name,
            'area_label', v_area_label,
            'ward', v_branch.ward,
            'district', v_branch.district,
            'address', v_branch.address,
            'latitude', v_branch.latitude,
            'longitude', v_branch.longitude,
            'operational_mode', v_branch.operational_mode::TEXT,
            'is_paused', v_is_paused,
            'paused_until', v_branch.paused_until,
            'is_busy', v_is_busy,
            'busy_until', v_branch.busy_until,
            'pickup_enabled', COALESCE(v_branch.pickup_enabled, TRUE),
            'delivery_enabled', COALESCE(v_branch.delivery_enabled, FALSE),
            'dine_in_enabled', COALESCE(v_branch.dine_in_enabled, FALSE)
        ),
        'hours', jsonb_build_object(
            'open_now', v_open_now,
            'next_open_at', v_next_open_at,
            'is_paused', v_is_paused,
            'is_busy', v_is_busy,
            'today', v_today_hours,
            'week', v_week_hours
        ),
        'service_facts', jsonb_build_object(
            'service', v_service,
            'can_deliver', v_can_deliver,
            'delivery_fee_from_tzs', v_delivery_fee_from_tzs,
            'min_order_tzs', v_min_order_tzs,
            'eta_min', v_eta_min,
            'eta_max', v_eta_max,
            'distance_m', v_distance_m,
            'busy_extra_minutes', v_busy_extra,
            'handoff_minutes', CASE WHEN v_service = 'DELIVERY' THEN 5 ELSE 0 END,
            'delivery_radius_m', v_pricing.max_delivery_distance_meters,
            'pickup_eta_min', v_pickup_eta_min,
            'pickup_eta_max', v_pickup_eta_max
        ),
        'most_ordered', v_most_ordered,
        'categories', v_categories,
        'reviews', jsonb_build_object(
            'average', v_review_avg,
            'count', v_review_count,
            'recent', v_recent_reviews
        ),
        'reservations_enabled', COALESCE(v_branch.reservations_enabled, FALSE),
        'custom_meals_enabled', COALESCE(v_branch.custom_meals_enabled, FALSE),
        'generated_at', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_restaurant_page(VARCHAR, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_restaurant_page(VARCHAR, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, UUID) TO anon, authenticated, service_role;


CREATE OR REPLACE FUNCTION public.search_food_discovery(
    p_query TEXT DEFAULT NULL,
    p_lat NUMERIC DEFAULT NULL,
    p_lng NUMERIC DEFAULT NULL,
    p_neighborhood TEXT DEFAULT NULL,
    p_max_distance_km NUMERIC DEFAULT NULL,
    p_min_price INTEGER DEFAULT NULL,
    p_max_price INTEGER DEFAULT NULL,
    p_min_rating NUMERIC DEFAULT NULL,
    p_open_now BOOLEAN DEFAULT NULL,
    p_available_only BOOLEAN DEFAULT TRUE,
    p_cuisine_types TEXT[] DEFAULT NULL,
    p_dietary_tags TEXT[] DEFAULT NULL,
    p_sort TEXT DEFAULT 'RECOMMENDED',
    p_limit INTEGER DEFAULT 20,
    p_offset INTEGER DEFAULT 0,
    p_dietary_strict BOOLEAN DEFAULT FALSE,
    p_service TEXT DEFAULT 'DELIVERY',
    p_verified_kitchen BOOLEAN DEFAULT FALSE,
    p_entity TEXT DEFAULT 'ALL',
    p_category_keywords TEXT[] DEFAULT NULL
)
RETURNS TABLE (
    menu_item_id VARCHAR(80),
    dish_name VARCHAR(150),
    dish_name_sw VARCHAR(150),
    description TEXT,
    description_sw TEXT,
    image_url TEXT,
    photo_card_url TEXT,
    restaurant_id VARCHAR(80),
    restaurant_name VARCHAR(150),
    restaurant_logo TEXT,
    cuisine_type VARCHAR(100),
    branch_id UUID,
    branch_name VARCHAR(150),
    neighborhood VARCHAR(100),
    address VARCHAR(255),
    price_tzs INTEGER,
    base_price_tzs INTEGER,
    distance_km NUMERIC,
    restaurant_rating NUMERIC,
    review_count INTEGER,
    is_available BOOLEAN,
    stock_status VARCHAR(30),
    is_open_now BOOLEAN,
    opening_hours_summary TEXT,
    last_menu_verified_at TIMESTAMP WITH TIME ZONE,
    last_price_verified_at TIMESTAMP WITH TIME ZONE,
    last_availability_verified_at TIMESTAMP WITH TIME ZONE,
    freshness_hours INTEGER,
    freshness_tier VARCHAR(20),
    freshness_label TEXT,
    relevance_rank NUMERIC,
    result_type TEXT,
    distance_m INTEGER,
    eta_min INTEGER,
    eta_max INTEGER,
    can_deliver BOOLEAN,
    delivery_fee_from_tzs INTEGER,
    result_group TEXT,
    next_open_at TIMESTAMPTZ,
    kitchen_verified BOOLEAN,
    is_new BOOLEAN,
    matched_term TEXT,
    matched_via TEXT,
    branch_lat DOUBLE PRECISION,
    branch_lng DOUBLE PRECISION,
    cover_image_url TEXT,
    cover_card_url TEXT,
    min_price_tzs INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_clean_query TEXT := NULLIF(lower(trim(COALESCE(p_query, ''))), '');
    v_sort TEXT := upper(trim(COALESCE(p_sort, 'RECOMMENDED')));
    v_service TEXT := CASE upper(trim(COALESCE(p_service, 'DELIVERY')))
        WHEN 'PICKUP'   THEN 'PICKUP'
        WHEN 'TAKEAWAY' THEN 'PICKUP'
        ELSE 'DELIVERY'
    END;
    v_entity TEXT := upper(trim(COALESCE(p_entity, 'ALL')));
    v_limit INTEGER := GREATEST(1, LEAST(COALESCE(p_limit, 20), 100));
    v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
    v_max_dist_m INTEGER := CASE
        WHEN p_max_distance_km IS NOT NULL AND p_max_distance_km > 0
            THEN ROUND(p_max_distance_km * 1000.0)::INTEGER
        ELSE NULL
    END;
    v_ward_filter TEXT := NULLIF(lower(trim(COALESCE(p_neighborhood, ''))), '');
    v_free_days INTEGER := 30;
    v_expanded_terms TEXT[] := ARRAY[]::TEXT[];
    v_matched_canonical TEXT := NULL;
    v_matched_original TEXT := NULL;
    v_used_synonym_or_typo BOOLEAN := FALSE;
    v_cat_keywords TEXT[] := ARRAY[]::TEXT[];
BEGIN
    -- Strict p_sort validation: unknown values raise an explicit error
    IF v_sort NOT IN ('RECOMMENDED', 'NEAREST', 'FASTEST', 'CHEAPEST', 'TOP_RATED', 'FRESHEST') THEN
        RAISE EXCEPTION 'Invalid p_sort value "%". Allowed values: RECOMMENDED, NEAREST, FASTEST, CHEAPEST, TOP_RATED, FRESHEST.', p_sort
            USING ERRCODE = '22023';
    END IF;

    IF v_entity NOT IN ('DISHES', 'RESTAURANTS', 'ALL') THEN
        RAISE EXCEPTION 'Invalid p_entity value "%". Allowed values: DISHES, RESTAURANTS, ALL.', p_entity
            USING ERRCODE = '22023';
    END IF;

    SELECT GREATEST(1, COALESCE(new_restaurant_free_days, 30))
    INTO v_free_days
    FROM public.platform_financial_settings
    WHERE id = TRUE;

    IF v_clean_query IS NOT NULL THEN
        SELECT e.expanded_terms, e.matched_canonical, e.matched_original, e.used_synonym_or_typo
        INTO v_expanded_terms, v_matched_canonical, v_matched_original, v_used_synonym_or_typo
        FROM public.expand_food_search_terms(v_clean_query) e;
    END IF;

    IF p_category_keywords IS NOT NULL AND cardinality(p_category_keywords) > 0 THEN
        SELECT ARRAY(
            SELECT DISTINCT lower(trim(kw))
            FROM unnest(p_category_keywords) kw
            WHERE NULLIF(trim(kw), '') IS NOT NULL
        )
        INTO v_cat_keywords;
    END IF;

    RETURN QUERY
    WITH reviews_agg AS MATERIALIZED (
        SELECT
            r_rev.restaurant_id,
            ROUND(AVG(r_rev.rating)::numeric, 1) AS avg_rating,
            COUNT(*)::integer AS rev_count
        FROM public.reviews r_rev
        WHERE r_rev.visibility_status = 'PUBLISHED'
        GROUP BY r_rev.restaurant_id
    ),
    candidate_branch_ids AS MATERIALIZED (
        SELECT rb.id AS branch_id
        FROM public.restaurant_branches rb
        JOIN public.restaurants r ON r.id = rb.restaurant_id
        WHERE r.is_active = TRUE
          AND rb.is_active = TRUE
          AND r.approval_status = 'APPROVED'
          AND r.launch_status = 'LIVE'
          AND COALESCE(r.suspended, FALSE) = FALSE
          AND COALESCE(r.onboarding_step, 'COMPLETED') = 'COMPLETED'
          AND (
              p_lat IS NULL OR p_lng IS NULL OR rb.latitude IS NULL OR rb.longitude IS NULL
              OR (
                  rb.latitude BETWEEN (p_lat - v_lat_delta) AND (p_lat + v_lat_delta)
                  AND rb.longitude BETWEEN (p_lng - v_lng_delta) AND (p_lng + v_lng_delta)
              )
          )
    ),
    prep_stats AS MATERIALIZED (
        SELECT
            o.branch_id,
            CASE
                WHEN COUNT(*) >= 5 THEN
                    PERCENTILE_CONT(0.5) WITHIN GROUP (
                        ORDER BY LEAST(90.0, GREATEST(5.0, EXTRACT(EPOCH FROM (o.ready_at - o.accepted_at)) / 60.0))
                    )
                ELSE NULL::DOUBLE PRECISION
            END AS median_prep_min
        FROM public.orders o
        WHERE o.branch_id IN (SELECT cbi.branch_id FROM candidate_branch_ids cbi)
          AND o.accepted_at IS NOT NULL
          AND o.ready_at IS NOT NULL
          AND o.ready_at > o.accepted_at
          AND o.created_at >= (v_now - INTERVAL '30 days')
        GROUP BY o.branch_id
    ),
    branch_zone_match AS MATERIALIZED (
        SELECT
            bdz.branch_id,
            MIN(bdz.fee_tzs)::INTEGER AS zone_min_fee_tzs
        FROM public.branch_delivery_zones bdz
        WHERE v_ward_filter IS NOT NULL
          AND bdz.is_active = TRUE
          AND (
              lower(bdz.zone_name) = v_ward_filter
              OR EXISTS (
                  SELECT 1
                  FROM unnest(bdz.supported_wards) w
                  WHERE lower(trim(w)) = v_ward_filter
              )
          )
        GROUP BY bdz.branch_id
    ),
    branch_base AS MATERIALIZED (
        SELECT
            rb.id AS rb_id,
            r.id AS r_id,
            r.name::TEXT AS r_name,
            COALESCE(r.logo_url, '')::TEXT AS r_logo,
            COALESCE(r.cuisine, '')::TEXT AS r_cuisine,
            COALESCE(r.approved_storefront_url, r.cover_image_url)::TEXT AS r_cover_url,
            r.cover_card_url::TEXT AS r_cover_card_url,
            rb.name::TEXT AS rb_name,
            COALESCE(NULLIF(trim(rb.ward), ''), NULLIF(trim(rb.district), ''), NULLIF(trim(r.neighborhood), ''), '')::TEXT AS rb_neighborhood,
            COALESCE(rb.address, '')::TEXT AS rb_address,
            rb.latitude::DOUBLE PRECISION AS b_lat,
            rb.longitude::DOUBLE PRECISION AS b_lng,
            r.last_menu_verified_at AS r_last_menu_ver,
            rb.prices_confirmed_at AS rb_prices_confirmed_at,
            COALESCE(r.kitchen_verified, FALSE) AS r_kitchen_verified,
            (
                r.launched_at IS NOT NULL
                AND r.launched_at >= (v_now - (v_free_days || ' days')::INTERVAL)
            ) AS r_is_new,
            CASE
                WHEN COALESCE(ra.rev_count, 0) >= 3 THEN ra.avg_rating
                ELSE NULL::NUMERIC
            END AS eff_rating,
            COALESCE(ra.rev_count, 0)::INTEGER AS eff_reviews_count,
            CASE
                WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL AND rb.latitude IS NOT NULL AND rb.longitude IS NOT NULL THEN
                    ROUND(
                        6371000.0 * 2.0 * asin(sqrt(
                            LEAST(1.0,
                                power(sin(radians((rb.latitude::DOUBLE PRECISION - p_lat::DOUBLE PRECISION) / 2.0)), 2) +
                                cos(radians(p_lat::DOUBLE PRECISION)) * cos(radians(rb.latitude::DOUBLE PRECISION)) *
                                power(sin(radians((rb.longitude::DOUBLE PRECISION - p_lng::DOUBLE PRECISION) / 2.0)), 2)
                            )
                        ))
                    )::INTEGER
                ELSE NULL::INTEGER
            END AS calc_distance_m,
            -- Exact checkout opening-hours rule via is_branch_open_at
            public.is_branch_open_at(rb.id, v_now, v_service) AS eff_open_now,
            rb.delivery_enabled,
            rb.pickup_enabled,
            rb.base_prep_minutes,
            rb.operational_mode,
            rb.busy_until,
            rb.busy_delay_minutes,
            r.min_price_tzs AS r_min_price_tzs
        FROM public.restaurant_branches rb
        JOIN public.restaurants r ON r.id = rb.restaurant_id
        LEFT JOIN reviews_agg ra ON ra.restaurant_id = r.id
        WHERE rb.is_active = TRUE
          AND r.is_active = TRUE
          AND r.is_published = TRUE
          AND r.launch_status = 'PUBLISHED'
          AND r.is_verified = TRUE
          AND r.verification_status = 'VERIFIED'::public.verification_status_enum
          AND r.archived_at IS NULL
          AND r.name NOT ILIKE '[DELETED]%'
          AND (v_service <> 'PICKUP' OR rb.pickup_enabled = TRUE)
          AND (v_service <> 'DELIVERY' OR rb.delivery_enabled = TRUE OR rb.pickup_enabled = TRUE)
          AND (NOT COALESCE(p_verified_kitchen, FALSE) OR COALESCE(r.kitchen_verified, FALSE) = TRUE)
    ),
    branch_eval AS MATERIALIZED (
        SELECT
            bb.*,
            CASE
                WHEN bb.calc_distance_m IS NOT NULL THEN ROUND((bb.calc_distance_m / 1000.0)::NUMERIC, 1)
                ELSE NULL::NUMERIC
            END AS calc_distance_km,
            (
                bb.delivery_enabled = TRUE
                AND (
                    (
                        bdp.branch_id IS NOT NULL
                        AND bdp.configuration_confirmed = TRUE
                        AND (bb.calc_distance_m IS NULL OR bb.calc_distance_m <= bdp.max_delivery_distance_meters)
                    )
                    OR (bzm.branch_id IS NOT NULL)
                )
            ) AS can_deliver,
            CASE
                WHEN bb.delivery_enabled = TRUE
                     AND bdp.branch_id IS NOT NULL
                     AND bdp.configuration_confirmed = TRUE
                     AND (bb.calc_distance_m IS NULL OR bb.calc_distance_m <= bdp.max_delivery_distance_meters)
                THEN
                    LEAST(
                        bdp.maximum_fee_tzs,
                        GREATEST(
                            bdp.minimum_fee_tzs,
                            bdp.base_fee_tzs + (
                                CASE
                                    WHEN GREATEST(0, CEIL(COALESCE(bb.calc_distance_m, 0) * 1.3) - bdp.included_distance_meters) > 0
                                         AND bdp.billing_increment_meters > 0
                                    THEN CEIL(
                                        GREATEST(0, CEIL(COALESCE(bb.calc_distance_m, 0) * 1.3) - bdp.included_distance_meters)::NUMERIC
                                        / bdp.billing_increment_meters::NUMERIC
                                    )::INTEGER * bdp.fee_per_increment_tzs
                                    ELSE 0
                                END
                            )
                        )
                    )::INTEGER
                WHEN bb.delivery_enabled = TRUE AND bzm.branch_id IS NOT NULL THEN
                    bzm.zone_min_fee_tzs
                ELSE NULL::INTEGER
            END AS delivery_fee_from_tzs,
            ew.eta_min AS ew_eta_min,
            ew.eta_max AS ew_eta_max
        FROM branch_base bb
        LEFT JOIN public.branch_delivery_pricing bdp ON bdp.branch_id = bb.rb_id
        LEFT JOIN prep_stats ps ON ps.branch_id = bb.rb_id
        LEFT JOIN branch_zone_match bzm ON bzm.branch_id = bb.rb_id
        CROSS JOIN LATERAL public.mlohub_eta_window(
            COALESCE(ps.median_prep_min, bb.base_prep_minutes::DOUBLE PRECISION, 20.0)::NUMERIC,
            CASE
                WHEN bb.operational_mode = 'BUSY'::public.branch_operational_mode_enum
                     AND (bb.busy_until IS NULL OR bb.busy_until > v_now)
                THEN COALESCE(bb.busy_delay_minutes, 0)
                ELSE 0
            END,
            CASE
                WHEN v_service = 'DELIVERY' AND bb.calc_distance_m IS NOT NULL
                THEN CEIL(bb.calc_distance_m::NUMERIC / 300.0)::INTEGER
                ELSE 0
            END,
            v_service
        ) ew
        WHERE (v_max_dist_m IS NULL OR bb.calc_distance_m IS NULL OR bb.calc_distance_m <= v_max_dist_m)
          AND (
              (p_lat IS NOT NULL AND p_lng IS NOT NULL)
              OR v_ward_filter IS NULL
              OR lower(bb.rb_neighborhood) LIKE '%' || v_ward_filter || '%'
              OR lower(bb.rb_address) LIKE '%' || v_ward_filter || '%'
          )
    ),
    branch_grouped AS MATERIALIZED (
        SELECT
            be.*,
            be.ew_eta_min AS calc_eta_min,
            be.ew_eta_max AS calc_eta_max,
            CASE
                WHEN v_service = 'PICKUP' OR be.can_deliver = TRUE THEN 'PRIMARY'
                ELSE 'FARTHER_AWAY'
            END AS calc_result_group,
            CASE
                WHEN be.eff_open_now = FALSE THEN public.get_branch_next_open_at(be.rb_id, v_now, v_service)
                ELSE NULL::TIMESTAMPTZ
            END AS calc_next_open_at
        FROM branch_eval be
    ),
    raw_dishes AS (
        SELECT
            mi.id::varchar(80) AS mi_id,
            mi.name_en::varchar(150) AS mi_dish_name,
            COALESCE(mi.name_sw, mi.name_en)::varchar(150) AS mi_dish_name_sw,
            mi.description_en::text AS mi_desc,
            mi.description_sw::text AS mi_desc_sw,
            COALESCE(mi.photo_url, '')::text AS mi_image_url,
            mi.photo_card_url::text AS mi_photo_card_url,
            COALESCE(mc.name_en, '')::text AS cat_en,
            COALESCE(mc.name_sw, '')::text AS cat_sw,
            bg.r_id::varchar(80) AS r_id,
            bg.r_name::varchar(150) AS r_name,
            bg.r_logo::text AS r_logo,
            bg.r_cuisine::varchar(100) AS r_cuisine,
            bg.r_cover_url,
            bg.r_cover_card_url,
            bg.rb_id::uuid AS rb_id,
            bg.rb_name::varchar(150) AS rb_name,
            bg.rb_neighborhood::varchar(100) AS rb_neighborhood,
            bg.rb_address::varchar(255) AS rb_address,
            bg.b_lat,
            bg.b_lng,
            COALESCE(bmi.price_tzs, mi.price_tzs, 0)::integer AS eff_price,
            COALESCE(mi.price_tzs, 0)::integer AS mi_base_price,
            bg.calc_distance_km,
            bg.calc_distance_m,
            bg.calc_eta_min,
            bg.calc_eta_max,
            bg.can_deliver,
            bg.delivery_fee_from_tzs,
            bg.calc_result_group,
            bg.calc_next_open_at,
            bg.r_kitchen_verified,
            bg.r_is_new,
            bg.r_min_price_tzs,
            bg.eff_rating,
            bg.eff_reviews_count,
            (
                COALESCE(mi.is_available, FALSE) = TRUE
                AND COALESCE(mi.stock_status::TEXT, 'IN_STOCK') <> 'OUT_OF_STOCK'
                AND (mi.unavailable_until IS NULL OR mi.unavailable_until <= v_now)
                AND COALESCE(bmi.is_available, TRUE) = TRUE
                AND COALESCE(bmi.stock_status, 'IN_STOCK') <> 'OUT_OF_STOCK'
                AND COALESCE(bmi.operational_status::TEXT, 'IN_STOCK') <> 'OUT_OF_STOCK'
                AND (bmi.unavailable_until IS NULL OR bmi.unavailable_until <= v_now)
            )::boolean AS eff_available,
            COALESCE(bmi.stock_status, 'IN_STOCK')::varchar(30) AS eff_stock_status,
            bg.eff_open_now,
            ''::text AS eff_hours_summary,
            bg.r_last_menu_ver,
            COALESCE(bmi.last_price_verified_at, mi.last_price_verified_at, bg.rb_prices_confirmed_at) AS eff_last_price_ver,
            COALESCE(bmi.last_availability_verified_at, mi.last_availability_verified_at) AS eff_last_avail_ver,
            GREATEST(
                COALESCE(bg.rb_prices_confirmed_at, '1970-01-01'::timestamptz),
                COALESCE(bmi.last_price_verified_at, '1970-01-01'::timestamptz),
                COALESCE(bmi.last_availability_verified_at, '1970-01-01'::timestamptz),
                COALESCE(mi.last_price_verified_at, '1970-01-01'::timestamptz),
                COALESCE(bg.r_last_menu_ver, '1970-01-01'::timestamptz)
            ) AS most_recent_ver,
            -- Text relevance: exact, prefix, substring, synonym expansion, and pg_trgm similarity
            CASE
                WHEN v_clean_query IS NULL THEN 80.0
                WHEN lower(mi.name_en) = v_clean_query OR lower(COALESCE(mi.name_sw, '')) = v_clean_query THEN 100.0
                WHEN lower(mi.name_en) LIKE v_clean_query || '%' OR lower(COALESCE(mi.name_sw, '')) LIKE v_clean_query || '%' THEN 95.0
                WHEN lower(mi.name_en) LIKE '%' || v_clean_query || '%' OR lower(COALESCE(mi.name_sw, '')) LIKE '%' || v_clean_query || '%' THEN 90.0
                WHEN EXISTS (
                    SELECT 1 FROM unnest(v_expanded_terms) term
                    WHERE lower(mi.name_en) LIKE term || '%'
                       OR lower(COALESCE(mi.name_sw, '')) LIKE term || '%'
                       OR lower(mi.name_en) LIKE '%' || term || '%'
                       OR lower(COALESCE(mi.name_sw, '')) LIKE '%' || term || '%'
                ) THEN 86.0
                WHEN GREATEST(
                    word_similarity(v_clean_query, lower(mi.name_en)),
                    word_similarity(v_clean_query, lower(COALESCE(mi.name_sw, ''))),
                    similarity(v_clean_query, lower(mi.name_en)),
                    similarity(v_clean_query, lower(COALESCE(mi.name_sw, '')))
                ) >= 0.62 THEN 82.0 + (GREATEST(word_similarity(v_clean_query, lower(mi.name_en)), word_similarity(v_clean_query, lower(COALESCE(mi.name_sw, '')))) * 10.0)
                WHEN EXISTS (
                    SELECT 1 FROM unnest(v_expanded_terms) term
                    WHERE lower(COALESCE(mc.name_en, '')) LIKE '%' || term || '%'
                       OR lower(COALESCE(mc.name_sw, '')) LIKE '%' || term || '%'
                       OR lower(COALESCE(mi.description_en, '')) LIKE '%' || term || '%'
                       OR lower(COALESCE(mi.description_sw, '')) LIKE '%' || term || '%'
                ) THEN 72.0
                WHEN GREATEST(
                    word_similarity(v_clean_query, lower(COALESCE(mi.description_en, ''))),
                    word_similarity(v_clean_query, lower(COALESCE(mc.name_en, ''))),
                    word_similarity(v_clean_query, lower(bg.r_name)),
                    word_similarity(v_clean_query, lower(bg.r_cuisine))
                ) >= 0.65 THEN 62.0
                WHEN EXISTS (
                    SELECT 1 FROM unnest(v_expanded_terms) term
                    WHERE lower(bg.r_name) LIKE '%' || term || '%'
                       OR lower(bg.r_cuisine) LIKE '%' || term || '%'
                ) THEN 55.0
                ELSE 0.0
            END::NUMERIC AS text_relevance,
            -- Track whether the dish matched via exact text vs synonym/typo
            CASE
                WHEN v_clean_query IS NULL THEN NULL::TEXT
                WHEN v_used_synonym_or_typo AND lower(mi.name_en) NOT LIKE '%' || v_clean_query || '%' THEN 'SYNONYM'
                WHEN lower(mi.name_en) LIKE '%' || v_clean_query || '%'
                     OR lower(COALESCE(mi.name_sw, '')) LIKE '%' || v_clean_query || '%'
                     OR lower(bg.r_name) LIKE '%' || v_clean_query || '%'
                     OR lower(bg.r_cuisine) LIKE '%' || v_clean_query || '%'
                THEN 'EXACT'
                WHEN v_used_synonym_or_typo THEN 'SYNONYM'
                ELSE 'FUZZY'
            END AS row_matched_via,
            CASE
                WHEN p_dietary_tags IS NOT NULL AND cardinality(p_dietary_tags) > 0 AND COALESCE(mi.dietary_tags, '{}') && p_dietary_tags THEN 15.0
                ELSE 0.0
            END::NUMERIC AS dietary_boost,
            mi.dietary_tags AS mi_dietary_tags
        FROM branch_grouped bg
        JOIN public.menu_items mi ON mi.restaurant_id = bg.r_id
        LEFT JOIN public.menu_categories mc ON mc.id = mi.category_id
        LEFT JOIN public.branch_menu_items bmi ON bmi.branch_id = bg.rb_id AND bmi.menu_item_id = mi.id
        WHERE mi.is_archived = FALSE
          AND COALESCE(bmi.price_tzs, mi.price_tzs, 0) > 0
    ),
    filtered_dishes AS MATERIALIZED (
        SELECT
            rd.*,
            GREATEST(0, ROUND(EXTRACT(EPOCH FROM (v_now - rd.most_recent_ver)) / 3600.0)::integer) AS hours_since_ver
        FROM raw_dishes rd
        WHERE
            (p_available_only IS NOT TRUE OR rd.eff_available = TRUE)
            AND (p_min_price IS NULL OR rd.eff_price >= p_min_price)
            AND (p_max_price IS NULL OR rd.eff_price <= p_max_price)
            AND (p_min_rating IS NULL OR (rd.eff_rating IS NOT NULL AND rd.eff_rating >= p_min_rating AND COALESCE(rd.eff_reviews_count, 0) >= 5))
            AND (p_open_now IS NOT TRUE OR rd.eff_open_now = TRUE)
            AND (v_clean_query IS NULL OR rd.text_relevance >= 40.0)
            AND (
                -- Category / cuisine matching: cuisine match OR category keyword match (single server pass!)
                (
                    (p_cuisine_types IS NULL OR cardinality(p_cuisine_types) = 0)
                    AND (v_cat_keywords IS NULL OR cardinality(v_cat_keywords) = 0)
                )
                OR (
                    p_cuisine_types IS NOT NULL
                    AND cardinality(p_cuisine_types) > 0
                    AND EXISTS (
                        SELECT 1 FROM unnest(p_cuisine_types) ct
                        WHERE lower(rd.r_cuisine) = lower(ct)
                           OR lower(rd.r_cuisine) LIKE '%' || lower(ct) || '%'
                    )
                )
                OR (
                    v_cat_keywords IS NOT NULL
                    AND cardinality(v_cat_keywords) > 0
                    AND EXISTS (
                        SELECT 1 FROM unnest(v_cat_keywords) kw
                        WHERE lower(rd.mi_dish_name) LIKE '%' || kw || '%'
                           OR lower(COALESCE(rd.mi_dish_name_sw, '')) LIKE '%' || kw || '%'
                           OR lower(COALESCE(rd.mi_desc, '')) LIKE '%' || kw || '%'
                           OR lower(COALESCE(rd.cat_en, '')) LIKE '%' || kw || '%'
                           OR lower(rd.r_cuisine) LIKE '%' || kw || '%'
                    )
                )
            )
            AND (
                NOT p_dietary_strict
                OR p_dietary_tags IS NULL
                OR cardinality(p_dietary_tags) = 0
                OR COALESCE(rd.mi_dietary_tags, '{}') && p_dietary_tags
            )
    ),
    dish_rows AS (
        SELECT
            f.mi_id AS menu_item_id,
            f.mi_dish_name AS dish_name,
            f.mi_dish_name_sw AS dish_name_sw,
            f.mi_desc AS description,
            f.mi_desc_sw AS description_sw,
            f.mi_image_url AS image_url,
            f.mi_photo_card_url AS photo_card_url,
            f.r_id AS restaurant_id,
            f.r_name AS restaurant_name,
            f.r_logo AS restaurant_logo,
            f.r_cuisine AS cuisine_type,
            f.rb_id AS branch_id,
            f.rb_name AS branch_name,
            f.rb_neighborhood AS neighborhood,
            f.rb_address AS address,
            f.eff_price AS price_tzs,
            f.mi_base_price AS base_price_tzs,
            f.calc_distance_km AS distance_km,
            f.eff_rating AS restaurant_rating,
            f.eff_reviews_count AS review_count,
            f.eff_available AS is_available,
            f.eff_stock_status AS stock_status,
            f.eff_open_now AS is_open_now,
            f.eff_hours_summary AS opening_hours_summary,
            f.r_last_menu_ver AS last_menu_verified_at,
            f.eff_last_price_ver AS last_price_verified_at,
            f.eff_last_avail_ver AS last_availability_verified_at,
            f.hours_since_ver AS freshness_hours,
            CASE
                WHEN f.hours_since_ver <= 24 THEN 'FRESH'::varchar(20)
                WHEN f.hours_since_ver <= 168 THEN 'RECENT'::varchar(20)
                ELSE 'STALE'::varchar(20)
            END AS freshness_tier,
            CASE
                WHEN f.hours_since_ver <= 2 THEN 'Verified just now'
                WHEN f.hours_since_ver <= 24 THEN 'Verified today'
                WHEN f.hours_since_ver <= 48 THEN 'Verified yesterday'
                ELSE 'Verified ' || (f.hours_since_ver / 24)::text || ' days ago'
            END AS freshness_label,
            (
                f.text_relevance
                + f.dietary_boost
                + (COALESCE(f.eff_rating, 3.5) * 4.0)
                + (35.0 / (1.0 + COALESCE(f.calc_distance_m, 4000)::NUMERIC / 2500.0))
            )::numeric AS relevance_rank,
            'DISH'::text AS result_type,
            f.calc_distance_m AS distance_m,
            f.calc_eta_min AS eta_min,
            f.calc_eta_max AS eta_max,
            f.can_deliver,
            f.delivery_fee_from_tzs,
            f.calc_result_group AS result_group,
            f.calc_next_open_at AS next_open_at,
            f.r_kitchen_verified AS kitchen_verified,
            f.r_is_new AS is_new,
            CASE
                WHEN f.row_matched_via = 'SYNONYM' THEN v_matched_canonical
                WHEN f.row_matched_via = 'FUZZY' THEN COALESCE(v_matched_canonical, f.mi_dish_name)
                ELSE NULL::TEXT
            END AS matched_term,
            f.row_matched_via AS matched_via,
            f.b_lat AS branch_lat,
            f.b_lng AS branch_lng,
            f.r_cover_url AS cover_image_url,
            f.r_cover_card_url AS cover_card_url,
            f.r_min_price_tzs AS min_price_tzs,
            f.most_recent_ver
        FROM filtered_dishes f
        WHERE v_entity IN ('DISHES', 'ALL')
        ORDER BY
            CASE WHEN f.calc_result_group = 'PRIMARY' THEN 0 ELSE 1 END ASC,
            CASE WHEN f.eff_open_now THEN 0 ELSE 1 END ASC,
            CASE WHEN v_sort = 'NEAREST'   THEN f.calc_distance_m END ASC NULLS LAST,
            CASE WHEN v_sort = 'FASTEST'   THEN f.calc_eta_min END ASC NULLS LAST,
            CASE WHEN v_sort = 'CHEAPEST'  THEN f.eff_price END ASC,
            CASE WHEN v_sort = 'TOP_RATED' THEN f.eff_rating END DESC NULLS LAST,
            CASE WHEN v_sort = 'FRESHEST'  THEN f.hours_since_ver END ASC NULLS LAST,
            (
                f.text_relevance
                + f.dietary_boost
                + (COALESCE(f.eff_rating, 3.5) * 4.0)
                + (35.0 / (1.0 + COALESCE(f.calc_distance_m, 4000)::NUMERIC / 2500.0))
            ) DESC,
            f.calc_distance_m ASC NULLS LAST,
            f.mi_id ASC
        LIMIT v_limit
        OFFSET v_offset
    ),
    branch_dish_hits AS MATERIALIZED (
        SELECT
            fd.rb_id,
            COUNT(*)::INTEGER AS matching_dishes_count,
            MAX(fd.text_relevance) AS best_dish_rel,
            MIN(fd.eff_price)::INTEGER AS min_matched_price,
            MAX(fd.most_recent_ver) AS latest_dish_ver,
            (ARRAY_AGG(fd.row_matched_via ORDER BY fd.text_relevance DESC))[1] AS top_matched_via
        FROM filtered_dishes fd
        GROUP BY fd.rb_id
    ),
    branch_min_prices AS MATERIALIZED (
        SELECT
            bg.rb_id,
            MIN(COALESCE(bmi.price_tzs, mi.price_tzs))::INTEGER AS computed_min_price
        FROM branch_grouped bg
        JOIN public.menu_items mi ON mi.restaurant_id = bg.r_id AND mi.is_archived = FALSE AND mi.is_available = TRUE
        LEFT JOIN public.branch_menu_items bmi ON bmi.branch_id = bg.rb_id AND bmi.menu_item_id = mi.id
        WHERE COALESCE(bmi.is_available, TRUE) = TRUE
          AND COALESCE(bmi.price_tzs, mi.price_tzs, 0) > 0
        GROUP BY bg.rb_id
    ),
    matched_branches AS (
        SELECT
            bg.*,
            COALESCE(bmp.computed_min_price, bg.r_min_price_tzs, bdh.min_matched_price) AS eff_min_price,
            GREATEST(
                COALESCE(bg.rb_prices_confirmed_at, '1970-01-01'::timestamptz),
                COALESCE(bg.r_last_menu_ver, '1970-01-01'::timestamptz),
                COALESCE(bdh.latest_dish_ver, '1970-01-01'::timestamptz)
            ) AS branch_most_recent_ver,
            GREATEST(
                COALESCE(bdh.best_dish_rel, 0.0),
                CASE
                    WHEN v_clean_query IS NULL THEN 80.0
                    WHEN lower(bg.r_name) = v_clean_query THEN 100.0
                    WHEN lower(bg.r_name) LIKE v_clean_query || '%' THEN 95.0
                    WHEN lower(bg.r_name) LIKE '%' || v_clean_query || '%' THEN 90.0
                    WHEN lower(bg.r_cuisine) LIKE '%' || v_clean_query || '%' THEN 82.0
                    WHEN EXISTS (
                        SELECT 1 FROM unnest(v_expanded_terms) term
                        WHERE lower(bg.r_name) LIKE '%' || term || '%'
                           OR lower(bg.r_cuisine) LIKE '%' || term || '%'
                    ) THEN 78.0
                    WHEN GREATEST(
                        word_similarity(v_clean_query, lower(bg.r_name)),
                        word_similarity(v_clean_query, lower(bg.r_cuisine))
                    ) >= 0.62 THEN 74.0
                    ELSE 0.0
                END
            )::NUMERIC AS branch_rel,
            CASE
                WHEN v_clean_query IS NULL THEN NULL::TEXT
                WHEN lower(bg.r_name) LIKE '%' || v_clean_query || '%'
                     OR lower(bg.r_cuisine) LIKE '%' || v_clean_query || '%'
                THEN 'EXACT'
                WHEN bdh.top_matched_via IS NOT NULL THEN bdh.top_matched_via
                WHEN v_used_synonym_or_typo THEN 'SYNONYM'
                ELSE 'FUZZY'
            END AS branch_matched_via
        FROM branch_grouped bg
        LEFT JOIN branch_dish_hits bdh ON bdh.rb_id = bg.rb_id
        LEFT JOIN branch_min_prices bmp ON bmp.rb_id = bg.rb_id
        WHERE v_entity IN ('RESTAURANTS', 'ALL')
          AND (p_open_now IS NOT TRUE OR bg.eff_open_now = TRUE)
          AND (p_min_rating IS NULL OR (bg.eff_rating IS NOT NULL AND bg.eff_rating >= p_min_rating AND COALESCE(bg.eff_reviews_count, 0) >= 5))
          AND (p_max_price IS NULL OR COALESCE(bmp.computed_min_price, bg.r_min_price_tzs, bdh.min_matched_price) <= p_max_price)
          AND (p_min_price IS NULL OR COALESCE(bmp.computed_min_price, bg.r_min_price_tzs, bdh.min_matched_price) >= p_min_price)
          AND (
              (v_clean_query IS NULL AND (p_cuisine_types IS NULL OR cardinality(p_cuisine_types) = 0) AND (v_cat_keywords IS NULL OR cardinality(v_cat_keywords) = 0))
              OR bdh.matching_dishes_count > 0
              OR (
                  v_clean_query IS NOT NULL AND (
                      lower(bg.r_name) LIKE '%' || v_clean_query || '%'
                      OR lower(bg.r_cuisine) LIKE '%' || v_clean_query || '%'
                      OR EXISTS (SELECT 1 FROM unnest(v_expanded_terms) term WHERE lower(bg.r_name) LIKE '%' || term || '%' OR lower(bg.r_cuisine) LIKE '%' || term || '%')
                      OR word_similarity(v_clean_query, lower(bg.r_name)) >= 0.62
                      OR word_similarity(v_clean_query, lower(bg.r_cuisine)) >= 0.62
                  )
              )
              OR (
                  p_cuisine_types IS NOT NULL AND cardinality(p_cuisine_types) > 0
                  AND EXISTS (SELECT 1 FROM unnest(p_cuisine_types) ct WHERE lower(bg.r_cuisine) LIKE '%' || lower(ct) || '%')
              )
          )
    ),
    restaurant_rows AS (
        SELECT
            NULL::varchar(80) AS menu_item_id,
            mb.r_name::varchar(150) AS dish_name,
            mb.r_name::varchar(150) AS dish_name_sw,
            NULL::text AS description,
            NULL::text AS description_sw,
            COALESCE(mb.r_cover_url, '')::text AS image_url,
            mb.r_cover_card_url::text AS photo_card_url,
            mb.r_id::varchar(80) AS restaurant_id,
            mb.r_name::varchar(150) AS restaurant_name,
            mb.r_logo::text AS restaurant_logo,
            mb.r_cuisine::varchar(100) AS cuisine_type,
            mb.rb_id::uuid AS branch_id,
            mb.rb_name::varchar(150) AS branch_name,
            mb.rb_neighborhood::varchar(100) AS neighborhood,
            mb.rb_address::varchar(255) AS address,
            COALESCE(mb.eff_min_price, 0)::integer AS price_tzs,
            COALESCE(mb.eff_min_price, 0)::integer AS base_price_tzs,
            mb.calc_distance_km AS distance_km,
            mb.eff_rating AS restaurant_rating,
            mb.eff_reviews_count AS review_count,
            TRUE::boolean AS is_available,
            'IN_STOCK'::varchar(30) AS stock_status,
            mb.eff_open_now AS is_open_now,
            ''::text AS opening_hours_summary,
            mb.r_last_menu_ver AS last_menu_verified_at,
            mb.rb_prices_confirmed_at AS last_price_verified_at,
            NULL::timestamptz AS last_availability_verified_at,
            GREATEST(0, ROUND(EXTRACT(EPOCH FROM (v_now - mb.branch_most_recent_ver)) / 3600.0)::integer) AS freshness_hours,
            CASE
                WHEN GREATEST(0, ROUND(EXTRACT(EPOCH FROM (v_now - mb.branch_most_recent_ver)) / 3600.0)::integer) <= 24 THEN 'FRESH'::varchar(20)
                WHEN GREATEST(0, ROUND(EXTRACT(EPOCH FROM (v_now - mb.branch_most_recent_ver)) / 3600.0)::integer) <= 168 THEN 'RECENT'::varchar(20)
                ELSE 'STALE'::varchar(20)
            END AS freshness_tier,
            'Verified'::text AS freshness_label,
            (
                mb.branch_rel
                + (COALESCE(mb.eff_rating, 3.5) * 4.0)
                + (35.0 / (1.0 + COALESCE(mb.calc_distance_m, 4000)::NUMERIC / 2500.0))
            )::numeric AS relevance_rank,
            'RESTAURANT'::text AS result_type,
            mb.calc_distance_m AS distance_m,
            mb.calc_eta_min AS eta_min,
            mb.calc_eta_max AS eta_max,
            mb.can_deliver,
            mb.delivery_fee_from_tzs,
            mb.calc_result_group AS result_group,
            mb.calc_next_open_at AS next_open_at,
            mb.r_kitchen_verified AS kitchen_verified,
            mb.r_is_new AS is_new,
            CASE
                WHEN mb.branch_matched_via = 'SYNONYM' THEN v_matched_canonical
                WHEN mb.branch_matched_via = 'FUZZY' THEN COALESCE(v_matched_canonical, mb.r_name)
                ELSE NULL::TEXT
            END AS matched_term,
            mb.branch_matched_via AS matched_via,
            mb.b_lat AS branch_lat,
            mb.b_lng AS branch_lng,
            mb.r_cover_url AS cover_image_url,
            mb.r_cover_card_url AS cover_card_url,
            mb.eff_min_price AS min_price_tzs,
            mb.branch_most_recent_ver AS most_recent_ver
        FROM matched_branches mb
        ORDER BY
            CASE WHEN mb.calc_result_group = 'PRIMARY' THEN 0 ELSE 1 END ASC,
            CASE WHEN mb.eff_open_now THEN 0 ELSE 1 END ASC,
            CASE WHEN v_sort = 'NEAREST'   THEN mb.calc_distance_m END ASC NULLS LAST,
            CASE WHEN v_sort = 'FASTEST'   THEN mb.calc_eta_min END ASC NULLS LAST,
            CASE WHEN v_sort = 'CHEAPEST'  THEN mb.eff_min_price END ASC NULLS LAST,
            CASE WHEN v_sort = 'TOP_RATED' THEN mb.eff_rating END DESC NULLS LAST,
            CASE WHEN v_sort = 'FRESHEST'  THEN GREATEST(0, ROUND(EXTRACT(EPOCH FROM (v_now - mb.branch_most_recent_ver)) / 3600.0)::integer) END ASC NULLS LAST,
            (
                mb.branch_rel
                + (COALESCE(mb.eff_rating, 3.5) * 4.0)
                + (35.0 / (1.0 + COALESCE(mb.calc_distance_m, 4000)::NUMERIC / 2500.0))
            ) DESC,
            mb.calc_distance_m ASC NULLS LAST,
            mb.rb_id ASC
        LIMIT v_limit
        OFFSET v_offset
    ),
    dish_rows_ranked AS (
        SELECT dr.*, ROW_NUMBER() OVER () AS ord_rank
        FROM dish_rows dr
    ),
    restaurant_rows_ranked AS (
        SELECT rr.*, ROW_NUMBER() OVER () AS ord_rank
        FROM restaurant_rows rr
    )
    SELECT
        u.menu_item_id, u.dish_name, u.dish_name_sw, u.description, u.description_sw,
        u.image_url, u.photo_card_url, u.restaurant_id, u.restaurant_name, u.restaurant_logo,
        u.cuisine_type, u.branch_id, u.branch_name, u.neighborhood, u.address,
        u.price_tzs, u.base_price_tzs, u.distance_km, u.restaurant_rating, u.review_count,
        u.is_available, u.stock_status, u.is_open_now, u.opening_hours_summary,
        u.last_menu_verified_at, u.last_price_verified_at, u.last_availability_verified_at,
        u.freshness_hours, u.freshness_tier, u.freshness_label, u.relevance_rank,
        u.result_type, u.distance_m, u.eta_min, u.eta_max, u.can_deliver,
        u.delivery_fee_from_tzs, u.result_group, u.next_open_at, u.kitchen_verified,
        u.is_new, u.matched_term, u.matched_via, u.branch_lat, u.branch_lng,
        u.cover_image_url, u.cover_card_url, u.min_price_tzs
    FROM (
        SELECT *, 0 AS ord_group FROM dish_rows_ranked
        UNION ALL
        SELECT *, 1 AS ord_group FROM restaurant_rows_ranked
    ) u
    ORDER BY u.ord_group ASC, u.ord_rank ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.search_food_discovery(
    TEXT, NUMERIC, NUMERIC, TEXT, NUMERIC, INTEGER, INTEGER, NUMERIC,
    BOOLEAN, BOOLEAN, TEXT[], TEXT[], TEXT, INTEGER, INTEGER, BOOLEAN,
    TEXT, BOOLEAN, TEXT, TEXT[]
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.search_food_discovery(
    TEXT, NUMERIC, NUMERIC, TEXT, NUMERIC, INTEGER, INTEGER, NUMERIC,
    BOOLEAN, BOOLEAN, TEXT[], TEXT[], TEXT, INTEGER, INTEGER, BOOLEAN,
    TEXT, BOOLEAN, TEXT, TEXT[]
) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public._price_order_internal(
    p_user_id           UUID,
    p_branch_id         UUID,
    p_items             JSONB,
    p_fulfillment_type  VARCHAR(30) DEFAULT 'Delivery',
    p_delivery_quote_id UUID DEFAULT NULL,
    p_delivery_zone_id  UUID DEFAULT NULL,
    p_payment_method    public.payment_method_enum DEFAULT NULL,
    p_promotion_code    VARCHAR(40) DEFAULT NULL,
    p_for_checkout      BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_branch RECORD;
    v_restaurant_id VARCHAR(80);
    v_is_cash BOOLEAN := (p_payment_method = 'CASH'::public.payment_method_enum);
    v_maintenance BOOLEAN := FALSE;
    v_orders_paused BOOLEAN := FALSE;
    v_cash_service_fee_enabled BOOLEAN := TRUE;
    v_promotions_enabled BOOLEAN := TRUE;
    v_accept_timeout_minutes INTEGER := 10;
    v_delivery_min_order_tzs INTEGER := 5000;
    v_min_order_subtotal INTEGER := 2000;
    v_effective_min_order INTEGER := 2000;
    v_promo_daily_cap BIGINT := 0;
    v_plat_promos_paused BOOLEAN := FALSE;
    v_vat_registered BOOLEAN := FALSE;
    v_vat_rate_bps INTEGER := 1800;
    v_vat_inclusive BOOLEAN := TRUE;
    v_vat_effective_from TIMESTAMPTZ := NULL;
    v_vat_tzs BIGINT := 0;
    v_pricing_mode VARCHAR(30) := 'ROUTE_DISTANCE';
    v_quote RECORD;
    v_zone RECORD;
    v_pz RECORD;
    v_matched_zone TEXT := NULL;
    v_delivery_fee INTEGER := 0;
    v_zone_min_order INTEGER := 0;
    v_quote_distance INTEGER := NULL;
    v_quote_duration INTEGER := NULL;
    v_quote_dest_lat DOUBLE PRECISION := NULL;
    v_quote_dest_lng DOUBLE PRECISION := NULL;
    v_eta_prep_min NUMERIC := 20.0;
    v_eta_busy_extra INTEGER := 0;
    v_eta_travel_min INTEGER := 0;
    v_eta_min INTEGER := 15;
    v_eta_max INTEGER := 25;
    v_eta_source TEXT := 'DISTANCE';
    v_arrive_from TIMESTAMPTZ;
    v_arrive_to TIMESTAMPTZ;
    v_local_time TIMESTAMPTZ;
    v_local_clock TIME;
    v_dar_day_start TIMESTAMPTZ;
    v_dar_day_end TIMESTAMPTZ;
    v_item RECORD;
    v_limit_item RECORD;
    v_item_name TEXT;
    v_item_daily_limit INTEGER;
    v_sold_today INTEGER;
    v_base_trusted_price INTEGER;
    v_is_available BOOLEAN;
    v_is_archived BOOLEAN;
    v_item_stock_status item_stock_status_enum;
    v_item_op_status item_stock_status_enum;
    v_item_unavail_until TIMESTAMPTZ;
    v_item_daypart_start TIME;
    v_item_daypart_end TIME;
    v_is_expired_temp BOOLEAN := FALSE;
    v_mod_result JSONB;
    v_mod_delta INTEGER;
    v_trusted_unit_price INTEGER;
    v_line_subtotal INTEGER;
    v_subtotal INTEGER := 0;
    v_items_count INTEGER := 0;
    v_total_units INTEGER := 0;
    v_service_fee INTEGER := 0;
    v_clean_code VARCHAR(40) := NULLIF(upper(trim(COALESCE(p_promotion_code, ''))), '');
    v_user_verified BOOLEAN := FALSE;
    v_user_phone TEXT := NULL;
    v_user_last_phone TEXT := NULL;
    v_today_plat_spent BIGINT := 0;
    v_cand RECORD;
    v_cand_disc INTEGER;
    v_cand_rest_share INTEGER;
    v_cand_plat_share INTEGER;
    v_cand_err_code TEXT;
    v_cand_err_msg TEXT;
    v_cand_missing INTEGER;
    v_eligible_amt INTEGER;
    v_used_cnt INTEGER;
    v_prior_any INTEGER;
    v_prior_rest INTEGER;
    v_prior_60d INTEGER;
    v_in_daypart BOOLEAN;
    v_best_promo_id UUID := NULL;
    v_best_code VARCHAR(40) := NULL;
    v_best_kind VARCHAR(40) := NULL;
    v_best_title_en TEXT := NULL;
    v_best_title_sw TEXT := NULL;
    v_best_disc INTEGER := 0;
    v_best_rest_share INTEGER := 0;
    v_best_plat_share INTEGER := 0;
    v_best_budget BIGINT := NULL;
    v_promo_warning JSONB := NULL;
    v_locked_promo RECORD;
    v_prep_quote INTEGER := NULL;
    v_total INTEGER := 0;
BEGIN
    IF p_fulfillment_type IS NULL OR p_fulfillment_type NOT IN ('Delivery', 'Takeaway', 'Dine-In') THEN
        RAISE EXCEPTION '400 Bad Request: INVALID_FULFILLMENT_TYPE: %', p_fulfillment_type;
    END IF;

    IF p_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required to place an order.';
    END IF;

    IF NOT public.is_active_profile(p_user_id) THEN
        RAISE EXCEPTION '403 Forbidden: User account is suspended or inactive.';
    END IF;

    SELECT
        maintenance_mode,
        COALESCE(orders_paused, FALSE),
        COALESCE(cash_service_fee_enabled, TRUE),
        COALESCE(accept_timeout_minutes, 10),
        COALESCE(promotions_enabled, TRUE)
    INTO
        v_maintenance,
        v_orders_paused,
        v_cash_service_fee_enabled,
        v_accept_timeout_minutes,
        v_promotions_enabled
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    IF v_maintenance IS TRUE THEN
        RAISE EXCEPTION '503 Service Unavailable: Platform is currently undergoing maintenance. New orders are temporarily paused.';
    END IF;

    IF v_orders_paused IS TRUE THEN
        RAISE EXCEPTION '503 Service Unavailable: PLATFORM_ORDERS_PAUSED: New orders are temporarily paused across MloHub.';
    END IF;

    SELECT
        delivery_min_order_tzs,
        minimum_order_value_tzs,
        COALESCE(promotion_daily_cap_tzs, 0),
        COALESCE(platform_promotions_paused, FALSE),
        COALESCE(vat_registered, FALSE),
        COALESCE(vat_rate_bps, 1800),
        COALESCE(vat_prices_inclusive, TRUE),
        vat_effective_from
    INTO
        v_delivery_min_order_tzs,
        v_min_order_subtotal,
        v_promo_daily_cap,
        v_plat_promos_paused,
        v_vat_registered,
        v_vat_rate_bps,
        v_vat_inclusive,
        v_vat_effective_from
    FROM public.platform_financial_settings
    WHERE id = TRUE;

    v_delivery_min_order_tzs := COALESCE(v_delivery_min_order_tzs, 5000);
    v_min_order_subtotal     := COALESCE(v_min_order_subtotal, 2000);

    IF p_for_checkout THEN
        SELECT * INTO v_branch
        FROM public.restaurant_branches
        WHERE id = p_branch_id AND is_active = TRUE
        FOR SHARE;
    ELSE
        SELECT * INTO v_branch
        FROM public.restaurant_branches
        WHERE id = p_branch_id AND is_active = TRUE;
    END IF;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Branch % is inactive or does not exist.', p_branch_id;
    END IF;

    SELECT * INTO v_pz
    FROM public._paused_zone_for_point(v_branch.latitude::DOUBLE PRECISION, v_branch.longitude::DOUBLE PRECISION, 'RESTAURANTS_IN_AREA')
    LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION '503 Service Unavailable: ZONE_ORDERS_PAUSED: Ordering is temporarily paused in %.', v_pz.area_name;
    END IF;

    IF v_branch.operational_mode = 'CLOSED'
       OR (v_branch.operational_mode = 'PAUSED' AND (v_branch.paused_until IS NULL OR v_branch.paused_until > v_now)) THEN
        RAISE EXCEPTION 'BRANCH_NOT_ACCEPTING_ORDERS: Branch % is not accepting orders right now.', p_branch_id;
    END IF;

    IF NOT public.is_branch_within_opening_hours(p_branch_id, p_fulfillment_type, v_now) THEN
        RAISE EXCEPTION 'BRANCH_CLOSED_NOW: Branch % is outside its opening hours.', p_branch_id;
    END IF;

    v_restaurant_id := v_branch.restaurant_id;

    IF p_fulfillment_type = 'Delivery' THEN
        SELECT pricing_mode INTO v_pricing_mode
        FROM public.branch_delivery_pricing
        WHERE branch_id = p_branch_id;

        v_pricing_mode := COALESCE(v_pricing_mode, 'ROUTE_DISTANCE');

        IF v_pricing_mode = 'ROUTE_DISTANCE' THEN
            IF p_delivery_quote_id IS NULL THEN
                IF p_for_checkout THEN
                    RAISE EXCEPTION 'DELIVERY_QUOTE_REQUIRED: Route-distance delivery requires a valid route delivery quote.';
                END IF;
                v_delivery_fee := 0;
            ELSE
                IF p_for_checkout THEN
                    SELECT * INTO v_quote FROM public.delivery_quotes WHERE id = p_delivery_quote_id FOR UPDATE;
                ELSE
                    SELECT * INTO v_quote FROM public.delivery_quotes WHERE id = p_delivery_quote_id;
                END IF;
                IF NOT FOUND THEN RAISE EXCEPTION '404 Not Found: Delivery quote % not found.', p_delivery_quote_id; END IF;
                IF v_quote.user_id != p_user_id THEN RAISE EXCEPTION '403 Forbidden: Delivery quote does not belong to this customer.'; END IF;
                IF v_quote.branch_id != p_branch_id THEN RAISE EXCEPTION '400 Bad Request: Delivery quote branch does not match order branch.'; END IF;
                IF v_quote.consumed_at IS NOT NULL THEN RAISE EXCEPTION '409 Conflict: Delivery quote has already been consumed by order %.', v_quote.consumed_by_order_id; END IF;
                IF v_quote.expires_at <= v_now THEN RAISE EXCEPTION '410 Gone: Delivery quote has expired. Please refresh your quote.'; END IF;

                v_delivery_fee := v_quote.delivery_fee_tzs;
                v_quote_distance := v_quote.distance_meters;
                v_quote_duration := v_quote.duration_seconds;
                v_quote_dest_lat := v_quote.destination_latitude;
                v_quote_dest_lng := v_quote.destination_longitude;

                SELECT * INTO v_pz FROM public._paused_zone_for_point(v_quote_dest_lat, v_quote_dest_lng, 'DELIVERY_INTO_AREA') LIMIT 1;
                IF FOUND THEN
                    RAISE EXCEPTION '503 Service Unavailable: ZONE_ORDERS_PAUSED: Ordering is temporarily paused in %.', v_pz.area_name;
                END IF;
            END IF;
        ELSIF v_pricing_mode = 'FIXED_ZONE' THEN
            IF p_delivery_zone_id IS NULL THEN
                IF p_for_checkout THEN
                    RAISE EXCEPTION 'DELIVERY_ZONE_REQUIRED: Fixed-zone delivery requires a valid delivery zone.';
                END IF;
                v_delivery_fee := 0;
            ELSE
                SELECT * INTO v_zone
                FROM public.branch_delivery_zones
                WHERE id = p_delivery_zone_id AND branch_id = p_branch_id AND is_active = TRUE;

                IF NOT FOUND THEN
                    RAISE EXCEPTION 'DELIVERY_ZONE_UNSUPPORTED: Delivery zone % does not serve branch % or is inactive.', p_delivery_zone_id, p_branch_id;
                END IF;

                SELECT pz.area_name INTO v_matched_zone
                FROM public.paused_zones pz
                WHERE pz.is_active = TRUE
                  AND (pz.paused_until IS NULL OR pz.paused_until > v_now)
                  AND pz.scope IN ('DELIVERY_INTO_AREA', 'BOTH')
                  AND (
                      lower(trim(COALESCE(v_zone.zone_name, ''))) = lower(trim(pz.area_name))
                      OR EXISTS (
                          SELECT 1 FROM unnest(COALESCE(v_zone.supported_wards, '{}'::TEXT[])) AS w
                          WHERE lower(trim(w)) = lower(trim(pz.area_name))
                      )
                  )
                LIMIT 1;
                IF v_matched_zone IS NOT NULL THEN
                    RAISE EXCEPTION '503 Service Unavailable: ZONE_ORDERS_PAUSED: Ordering is temporarily paused in %.', v_matched_zone;
                END IF;

                v_delivery_fee := v_zone.fee_tzs;
                v_zone_min_order := COALESCE(v_zone.minimum_order_tzs, 0);
            END IF;
        ELSE
            RAISE EXCEPTION 'DELIVERY_PRICING_INVALID: Unsupported branch delivery pricing mode %.', v_pricing_mode;
        END IF;
    ELSE
        v_delivery_fee := 0;
    END IF;

    v_local_time  := timezone(COALESCE(v_branch.timezone, 'Africa/Dar_es_Salaam'), v_now);
    v_local_clock := v_local_time::time;
    v_dar_day_start := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_dar_day_end   := v_dar_day_start + INTERVAL '1 day';

    IF p_for_checkout THEN
        FOR v_limit_item IN
            SELECT req.menu_item_id, SUM(req.quantity)::INTEGER AS requested_qty
            FROM jsonb_to_recordset(p_items) AS req(menu_item_id VARCHAR(80), quantity INTEGER)
            GROUP BY req.menu_item_id
            ORDER BY req.menu_item_id ASC
        LOOP
            IF v_limit_item.requested_qty IS NULL OR v_limit_item.requested_qty <= 0 THEN
                RAISE EXCEPTION '400 Bad Request: Quantity must be at least 1.';
            END IF;

            SELECT mi.item_name, bmi.daily_limit
            INTO v_item_name, v_item_daily_limit
            FROM public.menu_items mi
            LEFT JOIN public.branch_menu_items bmi ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
            WHERE mi.id = v_limit_item.menu_item_id AND mi.restaurant_id = v_restaurant_id;

            IF FOUND AND v_item_daily_limit IS NOT NULL THEN
                PERFORM pg_advisory_xact_lock(hashtext(p_branch_id::text), hashtext(v_limit_item.menu_item_id::text));

                SELECT COALESCE(SUM(oi.quantity), 0)::INTEGER
                INTO v_sold_today
                FROM public.order_items oi
                JOIN public.orders o ON o.id = oi.order_id
                WHERE o.branch_id = p_branch_id
                  AND oi.menu_item_id = v_limit_item.menu_item_id
                  AND o.created_at >= v_dar_day_start
                  AND o.created_at < v_dar_day_end
                  AND o.status <> 'CANCELLED'::public.order_status_enum
                  AND (
                      o.payment_status IN ('SUCCESS'::public.payment_status_enum, 'PENDING_CASH'::public.payment_status_enum)
                      OR o.created_at > (v_now - INTERVAL '15 minutes')
                  );

                IF (v_sold_today + v_limit_item.requested_qty) > v_item_daily_limit THEN
                    RAISE EXCEPTION '409 Conflict: DAILY_LIMIT_REACHED: Menu item "%" has only % portion(s) remaining today.',
                        v_item_name, GREATEST(v_item_daily_limit - v_sold_today, 0);
                END IF;
            END IF;
        END LOOP;
    END IF;

    FOR v_item IN
        SELECT * FROM jsonb_to_recordset(p_items)
            AS (menu_item_id VARCHAR(80), quantity INTEGER, special_notes TEXT, selected_modifiers JSONB)
    LOOP
        IF v_item.quantity <= 0 THEN
            RAISE EXCEPTION '400 Bad Request: Quantity must be at least 1.';
        END IF;

        SELECT
            COALESCE(bmi.price_tzs, mi.price_tzs),
            COALESCE(bmi.item_name, mi.item_name),
            COALESCE(bmi.is_available, mi.is_available),
            COALESCE(bmi.is_archived, mi.is_archived, false),
            COALESCE(bmi.stock_status, mi.stock_status, 'IN_STOCK'::item_stock_status_enum),
            COALESCE(bmi.operational_status, 'IN_STOCK'::item_stock_status_enum),
            COALESCE(bmi.unavailable_until, mi.unavailable_until),
            mi.daypart_start,
            mi.daypart_end,
            (
                bmi.unavailable_until IS NOT NULL
                AND bmi.unavailable_until <= v_now
                AND bmi.operational_status IN ('SOLD_OUT_TEMPORARILY'::item_stock_status_enum, 'TEMPORARILY_UNAVAILABLE'::item_stock_status_enum)
            )
        INTO
            v_base_trusted_price, v_item_name, v_is_available, v_is_archived,
            v_item_stock_status, v_item_op_status, v_item_unavail_until,
            v_item_daypart_start, v_item_daypart_end, v_is_expired_temp
        FROM public.menu_items mi
        LEFT JOIN public.branch_menu_item_overrides bmi ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
        WHERE mi.id = v_item.menu_item_id AND mi.restaurant_id = v_restaurant_id;

        IF NOT FOUND THEN RAISE EXCEPTION '404 Not Found: Menu item % not found in this restaurant.', v_item.menu_item_id; END IF;
        IF v_is_archived = TRUE THEN RAISE EXCEPTION '410 Gone: Menu item "%" has been removed from the menu.', v_item_name; END IF;

        IF v_is_expired_temp THEN
            SELECT COALESCE(mi.is_available, TRUE), COALESCE(mi.stock_status, 'IN_STOCK'::item_stock_status_enum)
            INTO v_is_available, v_item_stock_status
            FROM public.menu_items mi WHERE mi.id = v_item.menu_item_id;
        END IF;

        IF v_item_unavail_until IS NOT NULL AND v_item_unavail_until > v_now
           AND (v_item_op_status IN ('SOLD_OUT_TEMPORARILY'::item_stock_status_enum, 'TEMPORARILY_UNAVAILABLE'::item_stock_status_enum)
                OR v_item_stock_status = 'TEMPORARILY_UNAVAILABLE') THEN
            RAISE EXCEPTION '409 Conflict: Menu item "%" is temporarily unavailable until %.', v_item_name, v_item_unavail_until;
        END IF;

        IF v_is_available = FALSE THEN RAISE EXCEPTION '409 Conflict: Menu item "%" is currently unavailable.', v_item_name; END IF;
        IF v_item_stock_status = 'OUT_OF_STOCK' THEN RAISE EXCEPTION '409 Conflict: Menu item "%" is out of stock.', v_item_name; END IF;

        IF v_item_daypart_start IS NOT NULL AND v_item_daypart_end IS NOT NULL THEN
            IF v_local_clock < v_item_daypart_start OR v_local_clock > v_item_daypart_end THEN
                RAISE EXCEPTION '409 Conflict: Menu item "%" is only served between % and %.', v_item_name, v_item_daypart_start, v_item_daypart_end;
            END IF;
        END IF;

        v_mod_result := public.validate_menu_item_modifiers(v_item.menu_item_id, v_item.selected_modifiers);
        v_mod_delta  := (v_mod_result->>'price_delta_tzs')::integer;
        v_trusted_unit_price := v_base_trusted_price + v_mod_delta;

        v_line_subtotal := v_trusted_unit_price * v_item.quantity;
        v_subtotal      := v_subtotal + v_line_subtotal;
        v_items_count   := v_items_count + 1;
        v_total_units   := v_total_units + v_item.quantity;
    END LOOP;

    IF v_items_count = 0 THEN
        RAISE EXCEPTION '400 Bad Request: Order must contain at least one item.';
    END IF;

    IF p_fulfillment_type = 'Delivery' THEN
        v_effective_min_order := GREATEST(v_delivery_min_order_tzs, v_zone_min_order);
        IF v_subtotal < v_effective_min_order THEN
            RAISE EXCEPTION '400 Bad Request: MIN_ORDER_DELIVERY:% Minimum for delivery is % TZS (current: % TZS).',
                v_effective_min_order, v_effective_min_order, v_subtotal;
        END IF;
    ELSE
        IF v_subtotal < v_min_order_subtotal THEN
            RAISE EXCEPTION '400 Bad Request: MIN_ORDER_GLOBAL:% Minimum order subtotal is % TZS (current: % TZS).',
                v_min_order_subtotal, v_min_order_subtotal, v_subtotal;
        END IF;
    END IF;

    -- Service fee ALWAYS computed on subtotal BEFORE discount
    IF v_is_cash AND NOT v_cash_service_fee_enabled THEN
        v_service_fee := 0;
    ELSE
        v_service_fee := public.compute_service_fee_tzs(v_subtotal, p_fulfillment_type);
    END IF;

    IF v_vat_registered AND v_vat_effective_from IS NOT NULL AND v_now >= v_vat_effective_from AND v_service_fee > 0 THEN
        v_vat_tzs := public._compute_vat_tzs(v_service_fee, v_vat_rate_bps, v_vat_inclusive);
    END IF;

    -- Promotion evaluation (single best offer, no stacking; code first if supplied)
    IF NOT v_promotions_enabled THEN
        IF v_clean_code IS NOT NULL THEN
            v_promo_warning := jsonb_build_object(
                'code', '409 PROMO_EXHAUSTED',
                'message', 'Promotions are currently disabled.'
            );
        END IF;
    ELSE
        SELECT
            COALESCE(is_phone_verified, FALSE),
            NULLIF(trim(COALESCE(phone, '')), ''),
            NULLIF(trim(COALESCE(last_payment_phone, '')), '')
        INTO v_user_verified, v_user_phone, v_user_last_phone
        FROM public.profiles
        WHERE id = p_user_id;

        SELECT COALESCE(SUM(pr.platform_funded_tzs), 0)::BIGINT
        INTO v_today_plat_spent
        FROM public.promotion_redemptions pr
        WHERE pr.status = 'APPLIED'
          AND pr.created_at >= v_dar_day_start
          AND pr.created_at < v_dar_day_end;

        SELECT
            COUNT(*) FILTER (WHERE status <> 'CANCELLED'::public.order_status_enum),
            COUNT(*) FILTER (WHERE status <> 'CANCELLED'::public.order_status_enum AND restaurant_id = v_restaurant_id),
            COUNT(*) FILTER (WHERE status <> 'CANCELLED'::public.order_status_enum AND created_at >= v_now - INTERVAL '60 days')
        INTO v_prior_any, v_prior_rest, v_prior_60d
        FROM public.orders
        WHERE user_id = p_user_id;

        IF v_clean_code IS NOT NULL THEN
            SELECT * INTO v_cand
            FROM public.promotions p
            WHERE upper(trim(p.code)) = v_clean_code
            LIMIT 1;

            IF NOT FOUND THEN
                v_promo_warning := jsonb_build_object(
                    'code', '400 PROMO_CODE_INVALID',
                    'message', 'Promotion code is not valid.'
                );
            END IF;
        END IF;

        IF v_promo_warning IS NULL THEN
            FOR v_cand IN
                SELECT p.*
                FROM public.promotions p
                WHERE p.status = 'ACTIVE'
                  AND p.starts_at <= v_now
                  AND p.ends_at > v_now
                  AND (p.restaurant_id IS NULL OR p.restaurant_id = v_restaurant_id)
                  AND (p.branch_ids IS NULL OR p_branch_id = ANY(p.branch_ids))
                  AND (
                      (v_clean_code IS NOT NULL AND upper(trim(p.code)) = v_clean_code)
                      OR (v_clean_code IS NULL AND p.code IS NULL)
                  )
                ORDER BY p.created_at ASC
            LOOP
                v_cand_err_code := NULL;
                v_cand_err_msg  := NULL;
                v_cand_missing  := NULL;
                v_cand_disc     := 0;

                -- Guardrail: platform-funded offers paused (restaurant offers stay active)
                IF v_plat_promos_paused AND (v_cand.platform_share_pct > 0 OR v_cand.owner_type = 'PLATFORM') THEN
                    v_cand_err_code := '409 PROMO_EXHAUSTED';
                    v_cand_err_msg  := 'Platform promotions are temporarily paused.';
                END IF;

                -- Loyalty stamp card reward eligibility
                IF v_cand_err_code IS NULL AND v_cand.kind = 'LOYALTY_REWARD' THEN
                    IF NOT EXISTS (
                        SELECT 1
                        FROM public.customer_stamp_cards c
                        JOIN public.restaurant_stamp_programs sp ON sp.restaurant_id = c.restaurant_id
                        WHERE c.restaurant_id = v_restaurant_id
                          AND c.user_id = p_user_id
                          AND sp.is_active = TRUE
                          AND c.reward_available = TRUE
                          AND (c.last_order_at IS NULL OR c.last_order_at >= v_now - INTERVAL '90 days')
                    ) THEN
                        v_cand_err_code := '400 PROMO_CODE_INVALID';
                        v_cand_err_msg  := 'Loyalty stamp reward is not yet unlocked.';
                    END IF;
                END IF;

                -- Assigned-user voucher check (non-transferable)
                IF v_cand.assigned_user_id IS NOT NULL AND v_cand.assigned_user_id <> p_user_id THEN
                    v_cand_err_code := '403 PROMO_CODE_INVALID';
                    v_cand_err_msg  := 'This voucher is assigned to another account.';
                END IF;

                -- Daypart check
                IF v_cand.daypart_start IS NOT NULL AND v_cand.daypart_end IS NOT NULL THEN
                    IF v_cand.daypart_start <= v_cand.daypart_end THEN
                        v_in_daypart := (v_local_clock >= v_cand.daypart_start AND v_local_clock <= v_cand.daypart_end);
                    ELSE
                        v_in_daypart := (v_local_clock >= v_cand.daypart_start OR v_local_clock <= v_cand.daypart_end);
                    END IF;
                    IF NOT v_in_daypart THEN
                        v_cand_err_code := '400 PROMO_CODE_INVALID';
                        v_cand_err_msg  := 'Promotion is outside its active hours.';
                    END IF;
                END IF;

                -- Phone verification check for NEW_TO_PLATFORM / PLATFORM_VOUCHER
                IF v_cand_err_code IS NULL AND (v_cand.audience = 'NEW_TO_PLATFORM' OR v_cand.kind = 'PLATFORM_VOUCHER') THEN
                    IF NOT v_user_verified THEN
                        v_cand_err_code := '403 PROMO_PHONE_VERIFICATION_REQUIRED';
                        v_cand_err_msg  := 'Verify your phone number to use this promotion.';
                    END IF;
                END IF;

                -- Audience eligibility
                IF v_cand_err_code IS NULL THEN
                    IF v_cand.audience = 'NEW_TO_PLATFORM' AND v_prior_any > 0 THEN
                        v_cand_err_code := '409 PROMO_ALREADY_USED';
                        v_cand_err_msg  := 'This promotion is only for your first MloHub order.';
                    ELSIF (v_cand.audience = 'NEW_TO_RESTAURANT' OR v_cand.kind = 'FIRST_ORDER_AT_RESTAURANT') AND v_prior_rest > 0 THEN
                        v_cand_err_code := '409 PROMO_ALREADY_USED';
                        v_cand_err_msg  := 'This promotion is only for your first order at this restaurant.';
                    ELSIF v_cand.audience = 'LAPSED_60D' AND (v_prior_any = 0 OR v_prior_60d > 0) THEN
                        v_cand_err_code := '400 PROMO_CODE_INVALID';
                        v_cand_err_msg  := 'This promotion is for returning customers after 60 days.';
                    END IF;
                END IF;

                -- Minimum subtotal check
                IF v_cand_err_code IS NULL AND v_subtotal < v_cand.min_subtotal_tzs THEN
                    v_cand_err_code := '400 PROMO_MIN_SUBTOTAL_NOT_MET';
                    v_cand_missing  := v_cand.min_subtotal_tzs - v_subtotal;
                    v_cand_err_msg  := 'Add TZS ' || v_cand_missing::TEXT || ' more to qualify.';
                END IF;

                -- Per-customer limit (by user_id AND by phone/last_payment_phone)
                IF v_cand_err_code IS NULL THEN
                    SELECT COUNT(*)::INTEGER INTO v_used_cnt
                    FROM public.promotion_redemptions pr
                    LEFT JOIN public.profiles up ON up.id = pr.user_id
                    WHERE pr.promotion_id = v_cand.id
                      AND pr.status = 'APPLIED'
                      AND (
                          pr.user_id = p_user_id
                          OR (
                              v_user_phone IS NOT NULL
                              AND (pr.payer_phone = v_user_phone OR up.phone = v_user_phone OR up.last_payment_phone = v_user_phone)
                          )
                          OR (
                              v_user_last_phone IS NOT NULL
                              AND (pr.payer_phone = v_user_last_phone OR up.phone = v_user_last_phone OR up.last_payment_phone = v_user_last_phone)
                          )
                      );

                    IF v_used_cnt >= v_cand.per_customer_limit THEN
                        v_cand_err_code := '409 PROMO_ALREADY_USED';
                        v_cand_err_msg  := 'You have already used this promotion.';
                    END IF;
                END IF;

                -- Discount amount calculation (integer TZS, rounded down)
                IF v_cand_err_code IS NULL THEN
                    IF v_cand.kind = 'FREE_DELIVERY' THEN
                        IF v_cand.discount_percent IS NOT NULL THEN
                            v_cand_disc := (v_delivery_fee * v_cand.discount_percent) / 100;
                        ELSIF v_cand.discount_fixed_tzs IS NOT NULL THEN
                            v_cand_disc := v_cand.discount_fixed_tzs;
                        ELSE
                            v_cand_disc := v_delivery_fee;
                        END IF;
                        IF v_cand.max_discount_tzs IS NOT NULL THEN
                            v_cand_disc := LEAST(v_cand_disc, v_cand.max_discount_tzs);
                        END IF;
                        v_cand_disc := LEAST(v_cand_disc, v_delivery_fee);
                    ELSIF v_cand.kind = 'DISH_DEAL' THEN
                        v_eligible_amt := 0;
                        FOR v_item IN
                            SELECT * FROM jsonb_to_recordset(p_items)
                                AS (menu_item_id VARCHAR(80), quantity INTEGER, selected_modifiers JSONB)
                        LOOP
                            IF v_item.menu_item_id = v_cand.menu_item_id THEN
                                SELECT COALESCE(bmi.price_tzs, mi.price_tzs)
                                INTO v_base_trusted_price
                                FROM public.menu_items mi
                                LEFT JOIN public.branch_menu_item_overrides bmi ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
                                WHERE mi.id = v_item.menu_item_id;
                                v_mod_result := public.validate_menu_item_modifiers(v_item.menu_item_id, v_item.selected_modifiers);
                                v_eligible_amt := v_eligible_amt + ((v_base_trusted_price + (v_mod_result->>'price_delta_tzs')::integer) * v_item.quantity);
                            END IF;
                        END LOOP;
                        IF v_eligible_amt <= 0 THEN
                            v_cand_err_code := '400 PROMO_CODE_INVALID';
                            v_cand_err_msg  := 'Qualifying dish is not in your cart.';
                        ELSE
                            IF v_cand.discount_percent IS NOT NULL THEN
                                v_cand_disc := (v_eligible_amt * v_cand.discount_percent) / 100;
                            ELSE
                                v_cand_disc := v_cand.discount_fixed_tzs;
                            END IF;
                            IF v_cand.max_discount_tzs IS NOT NULL THEN
                                v_cand_disc := LEAST(v_cand_disc, v_cand.max_discount_tzs);
                            END IF;
                            v_cand_disc := LEAST(v_cand_disc, v_eligible_amt, v_subtotal);
                        END IF;
                    ELSE
                        IF v_cand.discount_percent IS NOT NULL THEN
                            v_cand_disc := (v_subtotal * v_cand.discount_percent) / 100;
                        ELSE
                            v_cand_disc := v_cand.discount_fixed_tzs;
                        END IF;
                        IF v_cand.max_discount_tzs IS NOT NULL THEN
                            v_cand_disc := LEAST(v_cand_disc, v_cand.max_discount_tzs);
                        END IF;
                        v_cand_disc := LEAST(v_cand_disc, v_subtotal);
                    END IF;
                END IF;

                -- Funding split & daily platform cap & budget check
                IF v_cand_err_code IS NULL AND v_cand_disc > 0 THEN
                    v_cand_rest_share := (v_cand_disc * v_cand.restaurant_share_pct) / 100;
                    v_cand_plat_share := v_cand_disc - v_cand_rest_share;

                    IF v_cand_plat_share > 0 AND (v_today_plat_spent + v_cand_plat_share) > v_promo_daily_cap THEN
                        v_cand_err_code := '409 PROMO_EXHAUSTED';
                        v_cand_err_msg  := 'Daily platform promotion cap reached.';
                    ELSIF v_cand.budget_tzs IS NOT NULL AND (v_cand.spent_tzs + v_cand_disc) > v_cand.budget_tzs THEN
                        v_cand_err_code := '409 PROMO_EXHAUSTED';
                        v_cand_err_msg  := 'Promotion budget has been exhausted.';
                    END IF;
                END IF;

                IF v_cand_err_code IS NOT NULL THEN
                    IF v_clean_code IS NOT NULL THEN
                        v_promo_warning := jsonb_build_object(
                            'code', v_cand_err_code,
                            'message', v_cand_err_msg,
                            'amount_missing_tzs', v_cand_missing
                        );
                    END IF;
                ELSIF v_cand_disc > v_best_disc THEN
                    v_best_promo_id   := v_cand.id;
                    v_best_code       := v_cand.code;
                    v_best_kind       := v_cand.kind;
                    v_best_title_en   := v_cand.title_en;
                    v_best_title_sw   := v_cand.title_sw;
                    v_best_disc       := v_cand_disc;
                    v_best_rest_share := v_cand_rest_share;
                    v_best_plat_share := v_cand_plat_share;
                    v_best_budget     := v_cand.budget_tzs;
                END IF;
            END LOOP;

            IF v_clean_code IS NOT NULL AND v_best_promo_id IS NULL AND v_promo_warning IS NULL THEN
                v_promo_warning := jsonb_build_object(
                    'code', '400 PROMO_CODE_INVALID',
                    'message', 'Promotion code is inactive, expired, or not valid for this branch.'
                );
            END IF;


        END IF;
    END IF;

    v_total := GREATEST(0, v_subtotal + v_service_fee + v_delivery_fee - v_best_disc);

    v_eta_prep_min := public.mlohub_branch_prep_minutes(p_branch_id, v_now);
    v_eta_busy_extra := CASE
        WHEN v_branch.operational_mode = 'BUSY'::public.branch_operational_mode_enum
             AND (v_branch.busy_until IS NULL OR v_branch.busy_until > v_now)
        THEN COALESCE(v_branch.busy_delay_minutes, 0)
        ELSE 0
    END;
    IF upper(trim(COALESCE(p_fulfillment_type, 'Delivery'))) IN ('PICKUP', 'TAKEAWAY', 'SELF_PICKUP') THEN
        v_eta_travel_min := 0;
        v_eta_source := 'DISTANCE';
    ELSIF v_quote_duration IS NOT NULL AND v_quote_duration > 0 THEN
        v_eta_travel_min := CEIL(v_quote_duration::NUMERIC / 60.0)::INTEGER;
        v_eta_source := 'ROUTE';
    ELSIF v_quote_distance IS NOT NULL AND v_quote_distance >= 0 THEN
        v_eta_travel_min := CEIL(v_quote_distance::NUMERIC / 300.0)::INTEGER;
        v_eta_source := 'DISTANCE';
    ELSE
        v_eta_travel_min := 0;
        v_eta_source := 'DISTANCE';
    END IF;

    SELECT ew.eta_min, ew.eta_max
    INTO v_eta_min, v_eta_max
    FROM public.mlohub_eta_window(
        v_eta_prep_min,
        v_eta_busy_extra,
        v_eta_travel_min,
        CASE WHEN upper(trim(COALESCE(p_fulfillment_type, 'Delivery'))) IN ('PICKUP', 'TAKEAWAY', 'SELF_PICKUP') THEN 'PICKUP' ELSE 'DELIVERY' END
    ) ew;
    v_arrive_from := v_now + make_interval(mins => v_eta_min);
    v_arrive_to   := v_now + make_interval(mins => v_eta_max);

    RETURN jsonb_build_object(
        'restaurant_id', v_restaurant_id,
        'branch_id', p_branch_id,
        'fulfillment_type', p_fulfillment_type,
        'subtotal_tzs', v_subtotal,
        'service_fee_tzs', v_service_fee,
        'delivery_fee_tzs', v_delivery_fee,
        'discount_tzs', v_best_disc,
        'restaurant_funded_discount_tzs', v_best_rest_share,
        'platform_funded_discount_tzs', v_best_plat_share,
        'vat_tzs', v_vat_tzs,
        'total_tzs', v_total,
        'promotion_id', v_best_promo_id,
        'promotion_code', v_best_code,
        'promotion_kind', v_best_kind,
        'promotion_title_en', v_best_title_en,
        'promotion_title_sw', v_best_title_sw,
        'promotion_warning', v_promo_warning,
        'quote_distance_meters', v_quote_distance,
        'quote_duration_seconds', v_quote_duration,
        'quote_dest_lat', v_quote_dest_lat,
        'quote_dest_lng', v_quote_dest_lng,
        'accept_timeout_minutes', v_accept_timeout_minutes,
        'eta_min', v_eta_min,
        'eta_max', v_eta_max,
        'arrive_from', v_arrive_from,
        'arrive_to', v_arrive_to,
        'eta_source', v_eta_source
    );
END;
$$;

REVOKE ALL ON FUNCTION public._price_order_internal(UUID, UUID, JSONB, VARCHAR, UUID, UUID, public.payment_method_enum, VARCHAR, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._price_order_internal(UUID, UUID, JSONB, VARCHAR, UUID, UUID, public.payment_method_enum, VARCHAR, BOOLEAN) TO service_role;

DROP FUNCTION IF EXISTS public.create_order_secure(
    UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID, VARCHAR, public.payment_method_enum, VARCHAR, INTEGER
);

CREATE OR REPLACE FUNCTION public.create_order_secure(
    p_branch_id             UUID,
    p_items                 JSONB,
    p_fulfillment_type      VARCHAR(30)  DEFAULT 'Delivery',
    p_delivery_address      TEXT         DEFAULT NULL,
    p_special_instructions  TEXT         DEFAULT NULL,
    p_delivery_zone_id      UUID         DEFAULT NULL,
    p_delivery_quote_id     UUID         DEFAULT NULL,
    p_idempotency_key       VARCHAR(120) DEFAULT NULL,
    p_payment_method        public.payment_method_enum DEFAULT NULL,
    p_promotion_code        VARCHAR(40)  DEFAULT NULL,
    p_expected_total_tzs    INTEGER      DEFAULT NULL,
    p_dropoff_preference    public.order_dropoff_enum DEFAULT NULL,
    p_wants_utensils        BOOLEAN      DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_existing_order RECORD;
    v_clean_idem_key VARCHAR(120) := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
    v_is_cash BOOLEAN := (p_payment_method = 'CASH'::public.payment_method_enum);
    v_cash_elig JSONB;
    v_pricing JSONB;
    v_restaurant_id VARCHAR(80);
    v_accept_timeout_minutes INTEGER := 10;
    v_order_id VARCHAR(80);
    v_order_number VARCHAR(50);
    v_subtotal INTEGER := 0;
    v_service_fee INTEGER := 0;
    v_delivery_fee INTEGER := 0;
    v_discount_tzs INTEGER := 0;
    v_rest_disc INTEGER := 0;
    v_plat_disc INTEGER := 0;
    v_promo_id UUID := NULL;
    v_total INTEGER := 0;
    v_eta_window_from TIMESTAMPTZ;
    v_eta_window_to TIMESTAMPTZ;
    v_eff_dropoff public.order_dropoff_enum := NULL;
    v_cap_tzs BIGINT := 0;
    v_today_plat_spent BIGINT := 0;
    v_comm_bps INTEGER := 800;
    v_comm_base INTEGER := 0;
    v_policy_id UUID := NULL;
    v_comm_reason TEXT := 'DEFAULT';
    v_comm_tzs BIGINT := 0;
    v_net_payable_tzs BIGINT := 0;
    v_owner_id UUID := NULL;
    v_user_phone TEXT := NULL;
    v_item RECORD;
    v_base_trusted_price INTEGER;
    v_item_name TEXT;
    v_mod_result JSONB;
    v_mod_delta INTEGER;
    v_mod_snapshot JSONB;
    v_trusted_unit_price INTEGER;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_prep_quote INTEGER := NULL;
    v_quote_distance INTEGER := NULL;
    v_quote_duration INTEGER := NULL;
    v_quote_dest_lat DOUBLE PRECISION := NULL;
    v_quote_dest_lng DOUBLE PRECISION := NULL;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required to place an order.';
    END IF;

    IF v_clean_idem_key IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(
            hashtext('order_idem:' || v_user_id::text),
            hashtext(v_clean_idem_key)
        );

        SELECT
            id, order_number, subtotal_tzs, service_fee_tzs,
            delivery_fee_tzs, discount_tzs, restaurant_funded_discount_tzs,
            platform_funded_discount_tzs, promotion_id, total_tzs,
            dining_option, payment_method, payment_status
        INTO v_existing_order
        FROM public.orders
        WHERE user_id = v_user_id
          AND idempotency_key = v_clean_idem_key
        LIMIT 1;

        IF FOUND THEN
    RETURN jsonb_build_object(
                'success', TRUE,
                'idempotent_replay', TRUE,
                'order_id', v_existing_order.id,
                'order_number', v_existing_order.order_number,
                'subtotal_tzs', v_existing_order.subtotal_tzs,
                'service_fee_tzs', v_existing_order.service_fee_tzs,
                'delivery_fee_tzs', v_existing_order.delivery_fee_tzs,
                'discount_tzs', v_existing_order.discount_tzs,
                'restaurant_funded_discount_tzs', v_existing_order.restaurant_funded_discount_tzs,
                'platform_funded_discount_tzs', v_existing_order.platform_funded_discount_tzs,
                'promotion_id', v_existing_order.promotion_id,
                'total_tzs', v_existing_order.total_tzs,
                'fulfillment_type', v_existing_order.dining_option,
                'payment_method', v_existing_order.payment_method,
                'payment_status', v_existing_order.payment_status
            );
        END IF;
    END IF;

    IF v_is_cash THEN
        PERFORM 1 FROM public.profiles WHERE id = v_user_id FOR UPDATE;
    END IF;

    v_pricing := public._price_order_internal(
        p_user_id           => v_user_id,
        p_branch_id         => p_branch_id,
        p_items             => p_items,
        p_fulfillment_type  => p_fulfillment_type,
        p_delivery_quote_id => p_delivery_quote_id,
        p_delivery_zone_id  => p_delivery_zone_id,
        p_payment_method    => p_payment_method,
        p_promotion_code    => p_promotion_code,
        p_for_checkout      => TRUE
    );

    v_restaurant_id          := v_pricing->>'restaurant_id';
    v_subtotal               := (v_pricing->>'subtotal_tzs')::INTEGER;
    v_service_fee            := (v_pricing->>'service_fee_tzs')::INTEGER;
    v_delivery_fee           := (v_pricing->>'delivery_fee_tzs')::INTEGER;
    v_discount_tzs           := (v_pricing->>'discount_tzs')::INTEGER;
    v_rest_disc              := (v_pricing->>'restaurant_funded_discount_tzs')::INTEGER;
    v_plat_disc              := (v_pricing->>'platform_funded_discount_tzs')::INTEGER;
    v_promo_id               := NULLIF(v_pricing->>'promotion_id', '')::UUID;
    v_total                  := (v_pricing->>'total_tzs')::INTEGER;

    IF p_expected_total_tzs IS NOT NULL AND v_total > p_expected_total_tzs THEN
        RAISE EXCEPTION '409 PRICE_CHANGED:%', v_total;
    END IF;
    v_accept_timeout_minutes := COALESCE((v_pricing->>'accept_timeout_minutes')::INTEGER, 10);
    v_quote_distance         := (v_pricing->>'quote_distance_meters')::INTEGER;
    v_quote_duration         := (v_pricing->>'quote_duration_seconds')::INTEGER;
    v_quote_dest_lat         := (v_pricing->>'quote_dest_lat')::DOUBLE PRECISION;
    v_quote_dest_lng         := (v_pricing->>'quote_dest_lng')::DOUBLE PRECISION;
    v_eta_window_from        := (v_pricing->>'arrive_from')::TIMESTAMPTZ;
    v_eta_window_to          := (v_pricing->>'arrive_to')::TIMESTAMPTZ;
    v_eff_dropoff := CASE
        WHEN upper(trim(COALESCE(p_fulfillment_type, 'Delivery'))) IN ('PICKUP', 'TAKEAWAY', 'SELF_PICKUP') THEN NULL
        ELSE p_dropoff_preference
    END;

    IF v_is_cash THEN
        v_cash_elig := public.check_cash_eligibility(p_branch_id, v_total);
        IF COALESCE((v_cash_elig->>'eligible')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION '403 Forbidden: CASH_NOT_ELIGIBLE:%', COALESCE(v_cash_elig->>'reason_code', 'NOT_ELIGIBLE');
        END IF;
    END IF;

    v_order_id     := 'ord_' || substr(md5(random()::text || clock_timestamp()::text), 1, 16);
    v_order_number := 'MLO-' || to_char(NOW(), 'YYMMDD') || '-' || upper(substr(md5(random()::text || clock_timestamp()::text || v_user_id::text), 1, 6));

    INSERT INTO public.orders (
        id, order_number, user_id, restaurant_id, branch_id,
        status, payment_status, payment_method, accept_by_at,
        subtotal_tzs, service_fee_tzs, total_tzs, delivery_fee_tzs,
        discount_tzs, restaurant_funded_discount_tzs, platform_funded_discount_tzs, promotion_id,
        dining_option, delivery_address, special_instructions,
        delivery_quote_id, delivery_distance_meters, delivery_duration_seconds,
        delivery_destination_latitude, delivery_destination_longitude,
        estimated_prep_minutes, idempotency_key, created_at, updated_at,
        eta_window_from, eta_window_to, dropoff_preference, wants_utensils
    ) VALUES (
        v_order_id, v_order_number, v_user_id, v_restaurant_id, p_branch_id,
        'PENDING',
        CASE WHEN v_is_cash THEN 'PENDING_CASH'::public.payment_status_enum ELSE 'PENDING'::public.payment_status_enum END,
        p_payment_method,
        CASE WHEN v_is_cash THEN v_now + make_interval(mins => v_accept_timeout_minutes) ELSE NULL END,
        v_subtotal, v_service_fee, v_total, v_delivery_fee,
        v_discount_tzs, v_rest_disc, v_plat_disc, v_promo_id,
        p_fulfillment_type, p_delivery_address, p_special_instructions,
        CASE WHEN p_fulfillment_type = 'Delivery' THEN p_delivery_quote_id ELSE NULL END,
        v_quote_distance, v_quote_duration,
        v_quote_dest_lat, v_quote_dest_lng,
        v_prep_quote, v_clean_idem_key, v_now, v_now,
        v_eta_window_from, v_eta_window_to, v_eff_dropoff, COALESCE(p_wants_utensils, FALSE)
    );

    IF v_promo_id IS NOT NULL AND v_discount_tzs > 0 THEN
        SELECT COALESCE(NULLIF(trim(last_payment_phone), ''), NULLIF(trim(phone), ''))
        INTO v_user_phone
        FROM public.profiles WHERE id = v_user_id;

        IF (v_pricing->>'promotion_kind') = 'LOYALTY_REWARD' THEN
            UPDATE public.customer_stamp_cards
            SET stamps_count = 0,
                reward_available = FALSE,
                rewards_redeemed_count = rewards_redeemed_count + 1,
                updated_at = v_now
            WHERE restaurant_id = v_restaurant_id
              AND user_id = v_user_id
              AND reward_available = TRUE;
        END IF;

        INSERT INTO public.promotion_redemptions (
            promotion_id, order_id, user_id, payer_phone,
            discount_tzs, restaurant_funded_tzs, platform_funded_tzs, status
        ) VALUES (
            v_promo_id, v_order_id, v_user_id, v_user_phone,
            v_discount_tzs, v_rest_disc, v_plat_disc, 'APPLIED'
        );


    END IF;

    IF p_fulfillment_type = 'Delivery' AND p_delivery_quote_id IS NOT NULL THEN
        UPDATE public.delivery_quotes
        SET consumed_at = v_now, consumed_by_order_id = v_order_id
        WHERE id = p_delivery_quote_id;
    END IF;

    FOR v_item IN
        SELECT * FROM jsonb_to_recordset(p_items)
            AS (menu_item_id VARCHAR(80), quantity INTEGER, special_notes TEXT, selected_modifiers JSONB)
    LOOP
        SELECT COALESCE(bmi.price_tzs, mi.price_tzs), COALESCE(bmi.item_name, mi.item_name)
        INTO v_base_trusted_price, v_item_name
        FROM public.menu_items mi
        LEFT JOIN public.branch_menu_item_overrides bmi ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
        WHERE mi.id = v_item.menu_item_id;

        v_mod_result := public.validate_menu_item_modifiers(v_item.menu_item_id, v_item.selected_modifiers);
        v_mod_delta  := (v_mod_result->>'price_delta_tzs')::integer;
        v_mod_snapshot := v_mod_result->'snapshot';
        v_trusted_unit_price := v_base_trusted_price + v_mod_delta;

        INSERT INTO public.order_items (
            id, order_id, menu_item_id, item_name, item_name_snapshot,
            unit_price_tzs, price_snapshot, quantity, total_price_tzs,
            special_notes, selected_modifiers
        ) VALUES (
            'item_ord_' || substr(md5(random()::text || clock_timestamp()::text), 1, 16),
            v_order_id, v_item.menu_item_id, v_item_name, v_item_name,
            v_trusted_unit_price, v_trusted_unit_price, v_item.quantity,
            v_trusted_unit_price * v_item.quantity, v_item.special_notes, v_mod_snapshot
        );
    END LOOP;

    IF v_is_cash THEN
        SELECT bps, policy_id, reason
        INTO v_comm_bps, v_policy_id, v_comm_reason
        FROM public.resolve_commission_bps(v_restaurant_id, p_fulfillment_type, v_now);

        v_comm_bps := COALESCE(v_comm_bps, 800);
        v_comm_reason := COALESCE(v_comm_reason, 'DEFAULT');
        v_comm_base := GREATEST(0, v_subtotal - v_rest_disc);
        v_comm_tzs := (v_comm_base * v_comm_bps + 5000) / 10000;
        v_net_payable_tzs := GREATEST(0, v_subtotal - v_rest_disc - v_comm_tzs + v_delivery_fee);

        INSERT INTO public.order_financial_snapshots (
            order_id, restaurant_id, payment_id, gross_food_sales_tzs,
            customer_service_fee_tzs, restaurant_delivery_fee_tzs, discount_tzs,
            restaurant_funded_discount_tzs, platform_funded_discount_tzs,
            platform_commission_tzs, restaurant_net_payable_tzs, commission_policy_id,
            commission_basis_points_snapshot, currency, commission_reason
        ) VALUES (
            v_order_id, v_restaurant_id, NULL, v_subtotal,
            v_service_fee, v_delivery_fee, v_discount_tzs,
            v_rest_disc, v_plat_disc,
            v_comm_tzs, v_net_payable_tzs, v_policy_id,
            v_comm_bps, 'TZS', v_comm_reason
        ) ON CONFLICT (order_id) DO NOTHING;

        SELECT owner_id INTO v_owner_id FROM public.restaurants WHERE id = v_restaurant_id;

        INSERT INTO public.notification_event_outbox (
            event_type, aggregate_type, aggregate_id,
            payload, idempotency_key, priority, communication_class
        ) VALUES (
            'ORDER_CREATED'::public.notification_event_type_enum,
            'ORDER',
            v_order_id,
            jsonb_build_object(
                'order_id', v_order_id,
                'order_number', v_order_number,
                'restaurant_id', v_restaurant_id,
                'branch_id', p_branch_id,
                'payment_method', 'CASH',
                'total_tzs', v_total,
                'recipient_user_id', v_owner_id
            ),
            'cash_order_created:' || v_order_id,
            'HIGH'::public.notification_priority_enum,
            'TRANSACTIONAL'::public.communication_class_enum
        ) ON CONFLICT (idempotency_key) DO NOTHING;

        IF v_owner_id IS NOT NULL THEN
            INSERT INTO public.notifications (
                user_id, type, category,
                title_en, title_sw, message_en, message_sw,
                order_id, restaurant_id, action_type, data
            ) VALUES (
                v_owner_id, 'NEW_CASH_ORDER', 'ORDER',
                'New cash order ' || v_order_number,
                'Oda mpya ya taslimu ' || v_order_number,
                'Cash on delivery order for TZS ' || v_total::TEXT || '. Manual acceptance required.',
                'Oda ya malipo ya taslimu ya TZS ' || v_total::TEXT || '. Inahitaji kukubaliwa.',
                v_order_id, v_restaurant_id, 'OPEN_ORDER',
                jsonb_build_object('order_id', v_order_id, 'payment_method', 'CASH', 'total_tzs', v_total)
            );
        END IF;
    END IF;

    -- Short-lock atomic promotion budget & daily platform cap enforcement (last writes before RETURN)
    IF v_promo_id IS NOT NULL AND v_discount_tzs > 0 THEN
        UPDATE public.promotions
        SET spent_tzs = spent_tzs + v_discount_tzs,
            status = CASE
                WHEN budget_tzs IS NOT NULL AND (spent_tzs + v_discount_tzs) >= budget_tzs THEN 'ENDED'
                ELSE status
            END,
            updated_at = v_now
        WHERE id = v_promo_id
          AND status = 'ACTIVE'
          AND (budget_tzs IS NULL OR (spent_tzs + v_discount_tzs) <= budget_tzs);

        IF NOT FOUND THEN
            RAISE EXCEPTION '409 PRICE_CHANGED:%', (v_total + v_discount_tzs);
        END IF;

        IF v_plat_disc > 0 THEN
            SELECT COALESCE(promotion_daily_cap_tzs, 0)
            INTO v_cap_tzs
            FROM public.platform_financial_settings
            WHERE id = TRUE
            FOR UPDATE;

            SELECT COALESCE(SUM(pr.platform_funded_tzs), 0)::BIGINT
            INTO v_today_plat_spent
            FROM public.promotion_redemptions pr
            WHERE pr.status = 'APPLIED'
              AND pr.created_at >= date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam'
              AND pr.created_at < (date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam') + INTERVAL '1 day';

            IF v_today_plat_spent > v_cap_tzs THEN
                RAISE EXCEPTION '409 PRICE_CHANGED:%', (v_total + v_discount_tzs);
            END IF;
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'idempotent_replay', FALSE,
        'order_id', v_order_id,
        'order_number', v_order_number,
        'subtotal_tzs', v_subtotal,
        'service_fee_tzs', v_service_fee,
        'delivery_fee_tzs', v_delivery_fee,
        'discount_tzs', v_discount_tzs,
        'restaurant_funded_discount_tzs', v_rest_disc,
        'platform_funded_discount_tzs', v_plat_disc,
        'promotion_id', v_promo_id,
        'promotion_warning', v_pricing->'promotion_warning',
        'total_tzs', v_total,
        'fulfillment_type', p_fulfillment_type,
        'payment_method', p_payment_method,
        'payment_status', CASE WHEN v_is_cash THEN 'PENDING_CASH' ELSE 'PENDING' END,
        'eta_min', (v_pricing->>'eta_min')::INTEGER,
        'eta_max', (v_pricing->>'eta_max')::INTEGER,
        'arrive_from', v_eta_window_from,
        'arrive_to', v_eta_window_to,
        'eta_source', v_pricing->>'eta_source',
        'dropoff_preference', v_eff_dropoff,
        'wants_utensils', COALESCE(p_wants_utensils, FALSE)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.create_order_secure(UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID, VARCHAR, public.payment_method_enum, VARCHAR, INTEGER, public.order_dropoff_enum, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_order_secure(UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID, VARCHAR, public.payment_method_enum, VARCHAR, INTEGER, public.order_dropoff_enum, BOOLEAN) TO authenticated, service_role;
