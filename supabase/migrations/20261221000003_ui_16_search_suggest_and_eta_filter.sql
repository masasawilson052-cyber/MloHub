-- =============================================================================
-- UI-16: Search (p_max_eta_min, total_count on search_food_discovery + search_suggest)
-- =============================================================================

DROP FUNCTION IF EXISTS public.search_food_discovery(
    TEXT, NUMERIC, NUMERIC, TEXT, NUMERIC, INTEGER, INTEGER, NUMERIC,
    BOOLEAN, BOOLEAN, TEXT[], TEXT[], TEXT, INTEGER, INTEGER, BOOLEAN,
    TEXT, BOOLEAN, TEXT, TEXT[]
);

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
    p_category_keywords TEXT[] DEFAULT NULL,
    p_max_eta_min INTEGER DEFAULT NULL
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
    min_price_tzs INTEGER,
    total_count BIGINT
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
            f.most_recent_ver,
            COUNT(*) OVER ()::BIGINT AS total_count
        FROM filtered_dishes f
        WHERE v_entity IN ('DISHES', 'ALL')
          AND (p_max_eta_min IS NULL OR f.calc_eta_max <= p_max_eta_min)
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
          AND (p_max_eta_min IS NULL OR bg.calc_eta_max <= p_max_eta_min)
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
            mb.branch_most_recent_ver AS most_recent_ver,
            COUNT(*) OVER ()::BIGINT AS total_count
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
        u.cover_image_url, u.cover_card_url, u.min_price_tzs, u.total_count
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
    TEXT, BOOLEAN, TEXT, TEXT[], INTEGER
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.search_food_discovery(
    TEXT, NUMERIC, NUMERIC, TEXT, NUMERIC, INTEGER, INTEGER, NUMERIC,
    BOOLEAN, BOOLEAN, TEXT[], TEXT[], TEXT, INTEGER, INTEGER, BOOLEAN,
    TEXT, BOOLEAN, TEXT, TEXT[], INTEGER
) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.search_suggest(
    p_query TEXT,
    p_lat DOUBLE PRECISION DEFAULT NULL,
    p_lng DOUBLE PRECISION DEFAULT NULL,
    p_service TEXT DEFAULT 'DELIVERY',
    p_limit INTEGER DEFAULT 8
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clean TEXT := NULLIF(lower(trim(COALESCE(p_query, ''))), '');
    v_limit INTEGER := GREATEST(1, LEAST(20, COALESCE(p_limit, 8)));
    v_now TIMESTAMPTZ := clock_timestamp();
    v_expanded TEXT[] := ARRAY[]::TEXT[];
    v_canonical TEXT := NULL;
    v_items JSONB := '[]'::jsonb;
    v_dish_groups JSONB := '[]'::jsonb;
    v_all_row JSONB := NULL;
    v_rest_rows JSONB := '[]'::jsonb;
    v_dish_count INTEGER := 0;
BEGIN
    IF v_clean IS NULL OR length(v_clean) < 2 THEN
        RETURN jsonb_build_object('items', '[]'::jsonb);
    END IF;

    SELECT e.expanded_terms, e.matched_canonical
    INTO v_expanded, v_canonical
    FROM public.expand_food_search_terms(v_clean) e
    LIMIT 1;

    IF v_expanded IS NULL OR cardinality(v_expanded) = 0 THEN
        v_expanded := ARRAY[v_clean];
    END IF;

    WITH visible_branches AS (
        SELECT
            r.id AS restaurant_id,
            r.name AS restaurant_name,
            rb.id AS branch_id,
            rb.latitude,
            rb.longitude,
            CASE
                WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL AND rb.latitude IS NOT NULL AND rb.longitude IS NOT NULL
                THEN ROUND((6371000.0 * acos(LEAST(1.0, GREATEST(-1.0,
                    cos(radians(p_lat)) * cos(radians(rb.latitude)) * cos(radians(rb.longitude) - radians(p_lng))
                    + sin(radians(p_lat)) * sin(radians(rb.latitude))
                )))))::INTEGER
                ELSE NULL
            END AS distance_m
        FROM public.restaurants r
        JOIN public.restaurant_branches rb ON rb.restaurant_id = r.id AND rb.is_active = TRUE
        WHERE r.is_active = TRUE
          AND r.is_published = TRUE
          AND (
              COALESCE(public.is_branch_open_at(rb.id, v_now, COALESCE(p_service, 'DELIVERY')), FALSE) = TRUE
              OR public.get_branch_next_open_at(rb.id, v_now, COALESCE(p_service, 'DELIVERY'))::DATE = (v_now AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE
          )
    ),
    matched_dishes AS (
        SELECT
            lower(trim(mi.name_en)) AS norm_name,
            MIN(mi.name_en) AS name_en,
            MIN(COALESCE(mi.name_sw, mi.name_en)) AS name_sw,
            COUNT(DISTINCT vb.branch_id)::INTEGER AS places,
            MAX(
                CASE
                    WHEN lower(mi.name_en) LIKE v_clean || '%' OR lower(COALESCE(mi.name_sw, '')) LIKE v_clean || '%' THEN 100.0
                    WHEN lower(mi.name_en) LIKE '%' || v_clean || '%' OR lower(COALESCE(mi.name_sw, '')) LIKE '%' || v_clean || '%' THEN 85.0
                    WHEN EXISTS (
                        SELECT 1 FROM unnest(v_expanded) t
                        WHERE lower(mi.name_en) LIKE '%' || t || '%' OR lower(COALESCE(mi.name_sw, '')) LIKE '%' || t || '%'
                    ) THEN 75.0
                    ELSE GREATEST(
                        word_similarity(v_clean, lower(mi.name_en)),
                        word_similarity(v_clean, lower(COALESCE(mi.name_sw, '')))
                    ) * 70.0
                END
            ) AS score
        FROM public.menu_items mi
        JOIN visible_branches vb ON vb.restaurant_id = mi.restaurant_id
        WHERE COALESCE(mi.is_archived, FALSE) = FALSE
          AND mi.is_available = TRUE
          AND (
              lower(mi.name_en) LIKE '%' || v_clean || '%'
              OR lower(COALESCE(mi.name_sw, '')) LIKE '%' || v_clean || '%'
              OR EXISTS (
                  SELECT 1 FROM unnest(v_expanded) t
                  WHERE lower(mi.name_en) LIKE '%' || t || '%' OR lower(COALESCE(mi.name_sw, '')) LIKE '%' || t || '%'
              )
              OR word_similarity(v_clean, lower(mi.name_en)) >= 0.45
              OR word_similarity(v_clean, lower(COALESCE(mi.name_sw, ''))) >= 0.45
          )
        GROUP BY lower(trim(mi.name_en))
        ORDER BY score DESC, places DESC, MIN(mi.name_en) ASC
        LIMIT v_limit
    )
    SELECT
        COALESCE(jsonb_agg(
            jsonb_build_object(
                'type', 'DISH',
                'name_en', md.name_en,
                'name_sw', md.name_sw,
                'places', md.places
            )
        ), '[]'::jsonb),
        COUNT(*)::INTEGER
    INTO v_dish_groups, v_dish_count
    FROM matched_dishes md;

    IF v_dish_count >= 2 THEN
        v_all_row := jsonb_build_object(
            'type', 'ALL',
            'term', COALESCE(v_canonical, v_clean)
        );
    END IF;

    WITH matched_rests AS (
        SELECT DISTINCT ON (r.id)
            r.id,
            r.name,
            CASE
                WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL AND rb.latitude IS NOT NULL AND rb.longitude IS NOT NULL
                THEN ROUND((6371000.0 * acos(LEAST(1.0, GREATEST(-1.0,
                    cos(radians(p_lat)) * cos(radians(rb.latitude)) * cos(radians(rb.longitude) - radians(p_lng))
                    + sin(radians(p_lat)) * sin(radians(rb.latitude))
                )))))::INTEGER
                ELSE NULL
            END AS distance_m,
            CASE
                WHEN lower(r.name) LIKE v_clean || '%' THEN 100.0
                WHEN lower(r.name) LIKE '%' || v_clean || '%' THEN 85.0
                ELSE word_similarity(v_clean, lower(r.name)) * 70.0
            END AS score
        FROM public.restaurants r
        JOIN public.restaurant_branches rb ON rb.restaurant_id = r.id AND rb.is_active = TRUE
        WHERE r.is_active = TRUE
          AND r.is_published = TRUE
          AND (
              lower(r.name) LIKE '%' || v_clean || '%'
              OR word_similarity(v_clean, lower(r.name)) >= 0.45
          )
        ORDER BY r.id, score DESC, distance_m ASC NULLS LAST
    ),
    top_rests AS (
        SELECT id, name, distance_m
        FROM matched_rests
        ORDER BY score DESC, distance_m ASC NULLS LAST, name ASC
        LIMIT LEAST(3, v_limit)
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'type', 'RESTAURANT',
                'id', tr.id,
                'name', tr.name,
                'distance_m', tr.distance_m
            )
        ),
        '[]'::jsonb
    )
    INTO v_rest_rows
    FROM top_rests tr;

    SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
    INTO v_items
    FROM (
        SELECT elem FROM jsonb_array_elements(v_dish_groups) AS elem
        UNION ALL
        SELECT v_all_row WHERE v_all_row IS NOT NULL
        UNION ALL
        SELECT elem FROM jsonb_array_elements(v_rest_rows) AS elem
        LIMIT v_limit
    ) combined;

    RETURN jsonb_build_object('items', v_items);
END;
$$;

REVOKE ALL ON FUNCTION public.search_suggest(TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_suggest(TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, INTEGER) TO anon, authenticated, service_role;
