-- P5-3 (Part 3): Zone Pause Enforcement in get_discovery_feed, create_order_secure, set_platform_switch_secure

-- Latest definition of get_discovery_feed
-- File: supabase/migrations/20261212000004_p1_1_discovery_feed_setbased_perf.sql (lines 15-642)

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
            PERCENTILE_CONT(0.5) WITHIN GROUP (
                ORDER BY LEAST(90.0, GREATEST(5.0, EXTRACT(EPOCH FROM (o.ready_at - o.accepted_at)) / 60.0))
            ) AS median_prep_min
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
            GREATEST(
                10,
                ROUND(
                    COALESCE(ps.median_prep_min, bb.base_prep_minutes::DOUBLE PRECISION, 20.0)
                    + CASE
                        WHEN bb.operational_mode = 'BUSY'::public.branch_operational_mode_enum
                             AND (bb.busy_until IS NULL OR bb.busy_until > v_now)
                        THEN COALESCE(bb.busy_delay_minutes, 0)
                        ELSE 0
                      END
                )::INTEGER
                + CASE
                    WHEN v_service = 'DELIVERY' AND bb.distance_m IS NOT NULL
                    THEN CEIL(bb.distance_m::NUMERIC / 300.0)::INTEGER
                    ELSE 0
                  END
            )::INTEGER AS base_eta_min,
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
                    CASE WHEN v_sort = 'FASTEST' THEN f.base_eta_min END ASC,
                    CASE WHEN v_sort = 'CHEAPEST' THEN COALESCE(f.min_price_tzs, 999999999) END ASC,
                    CASE WHEN v_sort = 'TOP_RATED' THEN (CASE WHEN f.reviews_count >= 3 THEN 0 ELSE 1 END) END ASC,
                    CASE WHEN v_sort = 'TOP_RATED' THEN COALESCE(f.rating, 0) END DESC,
                    CASE WHEN v_sort = 'TOP_RATED' THEN f.reviews_count END DESC,
                    COALESCE(f.distance_m, 999999999) ASC,
                    f.branch_id ASC
            ) AS base_pos,
            ROW_NUMBER() OVER (
                PARTITION BY f.group_rank, f.open_now
                ORDER BY
                    (f.base_score + CASE WHEN f.boost_eligible THEN 8.0 ELSE 0.0 END) DESC,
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
                                WHEN br.boost_eligible AND br.base_pos > 3 THEN GREATEST(3, br.boosted_pos)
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
        p.base_eta_min AS eta_min,
        (p.base_eta_min + 10)::INTEGER AS eta_max,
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


-- Latest definition of create_order_secure
-- File: supabase/migrations/20261214000007_p4_2_cash_on_delivery.sql (lines 465-1006)

CREATE OR REPLACE FUNCTION public.create_order_secure(
    p_branch_id             UUID,
    p_items                 JSONB,
    p_fulfillment_type      VARCHAR(30)  DEFAULT 'Delivery',
    p_delivery_address      TEXT         DEFAULT NULL,
    p_special_instructions  TEXT         DEFAULT NULL,
    p_delivery_zone_id      UUID         DEFAULT NULL,
    p_delivery_quote_id     UUID         DEFAULT NULL,
    p_idempotency_key       VARCHAR(120) DEFAULT NULL,
    p_payment_method        public.payment_method_enum DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_restaurant_id VARCHAR(80);
    v_branch RECORD;
    v_existing_order RECORD;
    v_clean_idem_key VARCHAR(120) := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
    v_is_cash BOOLEAN := (p_payment_method = 'CASH'::public.payment_method_enum);
    v_cash_elig JSONB;
    v_cash_service_fee_enabled BOOLEAN := TRUE;
    v_accept_timeout_minutes INTEGER := 10;
    v_order_id VARCHAR(80);
    v_order_number VARCHAR(50);
    v_subtotal INTEGER := 0;
    v_service_fee INTEGER := 0;
    v_delivery_min_order_tzs INTEGER := 5000;
    v_min_order_subtotal INTEGER := 2000;
    v_effective_min_order INTEGER := 2000;
    v_delivery_fee INTEGER := 0;
    v_total INTEGER := 0;
    v_comm_bps INTEGER := 800;
    v_policy_id UUID := NULL;
    v_comm_reason TEXT := 'DEFAULT';
    v_comm_tzs BIGINT := 0;
    v_net_payable_tzs BIGINT := 0;
    v_owner_id UUID := NULL;
    v_rest_name TEXT := '';
    v_item RECORD;
    v_limit_item RECORD;
    v_base_trusted_price INTEGER;
    v_item_name TEXT;
    v_is_available BOOLEAN;
    v_is_archived BOOLEAN;
    v_line_subtotal INTEGER;
    v_items_count INTEGER := 0;
    v_total_units INTEGER := 0;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_dar_day_start TIMESTAMPTZ;
    v_dar_day_end TIMESTAMPTZ;
    v_zone RECORD;
    v_zone_min_order INTEGER := 0;
    v_quote RECORD;
    v_prep_quote INTEGER;
    v_item_stock_status item_stock_status_enum;
    v_item_op_status item_stock_status_enum;
    v_item_unavail_until TIMESTAMPTZ;
    v_item_daily_limit INTEGER;
    v_sold_today INTEGER;
    v_is_expired_temp BOOLEAN := FALSE;
    v_item_daypart_start TIME;
    v_item_daypart_end TIME;
    v_local_time TIMESTAMPTZ;
    v_local_clock TIME;
    v_maintenance BOOLEAN := FALSE;
    v_orders_paused BOOLEAN := FALSE;
    v_paused_zones TEXT[] := '{}'::TEXT[];
    v_matched_zone TEXT := NULL;
    v_pz RECORD;
    v_mod_result JSONB;
    v_mod_delta INTEGER;
    v_mod_snapshot JSONB;
    v_trusted_unit_price INTEGER;
    v_quote_distance INTEGER := NULL;
    v_quote_duration INTEGER := NULL;
    v_quote_dest_lat DOUBLE PRECISION := NULL;
    v_quote_dest_lng DOUBLE PRECISION := NULL;
    v_pricing_mode VARCHAR(30) := 'ROUTE_DISTANCE';
BEGIN
    IF p_fulfillment_type IS NULL OR p_fulfillment_type NOT IN ('Delivery', 'Takeaway', 'Dine-In') THEN
        RAISE EXCEPTION '400 Bad Request: INVALID_FULFILLMENT_TYPE: %', p_fulfillment_type;
    END IF;

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required to place an order.';
    END IF;

    IF NOT public.is_active_profile(v_user_id) THEN
        RAISE EXCEPTION '403 Forbidden: User account is suspended or inactive.';
    END IF;

    -- Idempotency check (atomic per customer + client key)
    IF v_clean_idem_key IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(
            hashtext('order_idem:' || v_user_id::text),
            hashtext(v_clean_idem_key)
        );

        SELECT
            id, order_number, subtotal_tzs, service_fee_tzs,
            delivery_fee_tzs, total_tzs, dining_option,
            payment_method, payment_status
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
                'total_tzs', v_existing_order.total_tzs,
                'fulfillment_type', v_existing_order.dining_option,
                'payment_method', v_existing_order.payment_method,
                'payment_status', v_existing_order.payment_status
            );
        END IF;
    END IF;

    -- Race safety for cash orders: lock customer's profile row before open-order & incident checks
    IF v_is_cash THEN
        PERFORM 1 FROM public.profiles WHERE id = v_user_id FOR UPDATE;
    END IF;

    SELECT
        maintenance_mode,
        COALESCE(orders_paused, FALSE),
        COALESCE(paused_zones, '{}'::TEXT[]),
        COALESCE(cash_service_fee_enabled, TRUE),
        COALESCE(accept_timeout_minutes, 10)
    INTO
        v_maintenance,
        v_orders_paused,
        v_paused_zones,
        v_cash_service_fee_enabled,
        v_accept_timeout_minutes
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    IF v_maintenance IS TRUE THEN
        RAISE EXCEPTION '503 Service Unavailable: Platform is currently undergoing maintenance. New orders are temporarily paused.';
    END IF;

    IF v_orders_paused IS TRUE THEN
        RAISE EXCEPTION '503 Service Unavailable: PLATFORM_ORDERS_PAUSED: New orders are temporarily paused across MloHub.';
    END IF;

    SELECT delivery_min_order_tzs, minimum_order_value_tzs
    INTO v_delivery_min_order_tzs, v_min_order_subtotal
    FROM public.platform_financial_settings
    WHERE id = TRUE;

    v_delivery_min_order_tzs := COALESCE(v_delivery_min_order_tzs, 5000);
    v_min_order_subtotal     := COALESCE(v_min_order_subtotal, 2000);

    SELECT * INTO v_branch
    FROM public.restaurant_branches
    WHERE id = p_branch_id AND is_active = TRUE
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Branch % is inactive or does not exist.', p_branch_id;
    END IF;

    -- Enforce RESTAURANTS_IN_AREA / BOTH paused zones on branch coordinates (all order types)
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
                RAISE EXCEPTION 'DELIVERY_QUOTE_REQUIRED: Route-distance delivery requires a valid route delivery quote.';
            END IF;

            SELECT * INTO v_quote FROM public.delivery_quotes WHERE id = p_delivery_quote_id FOR UPDATE;
            IF NOT FOUND THEN RAISE EXCEPTION '404 Not Found: Delivery quote % not found.', p_delivery_quote_id; END IF;
            IF v_quote.user_id != v_user_id THEN RAISE EXCEPTION '403 Forbidden: Delivery quote does not belong to this customer.'; END IF;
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
        ELSIF v_pricing_mode = 'FIXED_ZONE' THEN
            IF p_delivery_zone_id IS NULL THEN
                RAISE EXCEPTION 'DELIVERY_ZONE_REQUIRED: Fixed-zone delivery requires a valid delivery zone.';
            END IF;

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
        ELSE
            RAISE EXCEPTION 'DELIVERY_PRICING_INVALID: Unsupported branch delivery pricing mode %.', v_pricing_mode;
        END IF;
    ELSE
        v_delivery_fee := 0;
        p_delivery_quote_id := NULL;
    END IF;

    v_order_id     := 'ord_' || substr(md5(random()::text || clock_timestamp()::text), 1, 16);
    v_order_number := 'MLO-' || to_char(NOW(), 'YYMMDD') || '-' || upper(substr(md5(random()::text || clock_timestamp()::text || v_user_id::text), 1, 6));

    v_local_time  := timezone(COALESCE(v_branch.timezone, 'Africa/Dar_es_Salaam'), v_now);
    v_local_clock := v_local_time::time;
    v_dar_day_start := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_dar_day_end   := v_dar_day_start + INTERVAL '1 day';

    -- Daily portion limits (now includes PENDING_CASH as real orders)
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

    IF v_is_cash AND NOT v_cash_service_fee_enabled THEN
        v_service_fee := 0;
    ELSE
        v_service_fee := public.compute_service_fee_tzs(v_subtotal, p_fulfillment_type);
    END IF;

    v_total := v_subtotal + v_service_fee + v_delivery_fee;

    -- Enforce server-side cash eligibility under customer profile FOR UPDATE lock
    IF v_is_cash THEN
        v_cash_elig := public.check_cash_eligibility(p_branch_id, v_total);
        IF COALESCE((v_cash_elig->>'eligible')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION '403 Forbidden: CASH_NOT_ELIGIBLE:%', COALESCE(v_cash_elig->>'reason_code', 'NOT_ELIGIBLE');
        END IF;
    END IF;

    INSERT INTO public.orders (
        id, order_number, user_id, restaurant_id, branch_id,
        status, payment_status, payment_method, accept_by_at,
        subtotal_tzs, service_fee_tzs, total_tzs, delivery_fee_tzs,
        dining_option, delivery_address, special_instructions,
        delivery_quote_id, delivery_distance_meters, delivery_duration_seconds,
        delivery_destination_latitude, delivery_destination_longitude,
        estimated_prep_minutes, idempotency_key, created_at, updated_at
    ) VALUES (
        v_order_id, v_order_number, v_user_id, v_restaurant_id, p_branch_id,
        'PENDING',
        CASE WHEN v_is_cash THEN 'PENDING_CASH'::public.payment_status_enum ELSE 'PENDING'::public.payment_status_enum END,
        p_payment_method,
        CASE WHEN v_is_cash THEN v_now + make_interval(mins => v_accept_timeout_minutes) ELSE NULL END,
        v_subtotal, v_service_fee, v_total, v_delivery_fee,
        p_fulfillment_type, p_delivery_address, p_special_instructions,
        p_delivery_quote_id, v_quote_distance, v_quote_duration,
        v_quote_dest_lat, v_quote_dest_lng,
        v_prep_quote, v_clean_idem_key, v_now, v_now
    );

    IF p_delivery_quote_id IS NOT NULL THEN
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

    -- For CASH orders: freeze commission & service fee snapshot at creation time + emit ORDER_CREATED outbox event
    IF v_is_cash THEN
        SELECT bps, policy_id, reason
        INTO v_comm_bps, v_policy_id, v_comm_reason
        FROM public.resolve_commission_bps(v_restaurant_id, p_fulfillment_type, v_now);

        v_comm_bps := COALESCE(v_comm_bps, 800);
        v_comm_reason := COALESCE(v_comm_reason, 'DEFAULT');
        v_comm_tzs := (v_subtotal * v_comm_bps + 5000) / 10000;
        v_net_payable_tzs := v_subtotal - v_comm_tzs + v_delivery_fee;

        INSERT INTO public.order_financial_snapshots (
            order_id, restaurant_id, payment_id, gross_food_sales_tzs,
            customer_service_fee_tzs, restaurant_delivery_fee_tzs, discount_tzs,
            platform_commission_tzs, restaurant_net_payable_tzs, commission_policy_id,
            commission_basis_points_snapshot, currency, commission_reason
        ) VALUES (
            v_order_id, v_restaurant_id, NULL, v_subtotal,
            v_service_fee, v_delivery_fee, 0,
            v_comm_tzs, v_net_payable_tzs, v_policy_id,
            v_comm_bps, 'TZS', v_comm_reason
        ) ON CONFLICT (order_id) DO NOTHING;

        SELECT owner_id, name INTO v_owner_id, v_rest_name
        FROM public.restaurants WHERE id = v_restaurant_id;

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

    RETURN jsonb_build_object(
        'success', TRUE,
        'idempotent_replay', FALSE,
        'order_id', v_order_id,
        'order_number', v_order_number,
        'subtotal_tzs', v_subtotal,
        'service_fee_tzs', v_service_fee,
        'delivery_fee_tzs', v_delivery_fee,
        'total_tzs', v_total,
        'fulfillment_type', p_fulfillment_type,
        'payment_method', p_payment_method,
        'payment_status', CASE WHEN v_is_cash THEN 'PENDING_CASH' ELSE 'PENDING' END
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;


-- Latest definition of set_platform_switch_secure
-- File: supabase/migrations/20261215000007_p5_1_rpcs_ops.sql (lines 2056-2331)

CREATE OR REPLACE FUNCTION public.set_platform_switch_secure(
    p_switch_key TEXT,
    p_enabled    BOOLEAN,
    p_reason     TEXT,
    p_payload    JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT := 'Admin';
    v_now TIMESTAMPTZ := clock_timestamp();
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_key TEXT := upper(trim(COALESCE(p_switch_key, '')));
    v_row RECORD;
    v_scope TEXT := NULL;
    v_incident_key TEXT;
    v_incident_opens BOOLEAN := FALSE;
    v_incident_id UUID := NULL;
    v_incident_status TEXT := NULL;
    v_zones TEXT[];
    v_methods TEXT[];
    v_zone_name TEXT;
    v_method_code TEXT;
    v_banner_en TEXT;
    v_banner_sw TEXT;
    v_banner_ends TIMESTAMPTZ;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    PERFORM public.require_admin_permission_aal2('ops.act');

    IF NOT public.has_admin_permission('ops.act') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
    END IF;

    IF length(v_reason) < 4 THEN
        RAISE EXCEPTION '400 Bad Request: Reason required (minimum 4 characters).';
    END IF;

    IF v_key NOT IN (
        'ORDERS_PAUSED',
        'PAUSED_ZONES',
        'PAYMENT_METHOD',
        'CUSTOMER_BANNER',
        'RESTAURANT_APPLICATIONS',
        'MAINTENANCE_MODE'
    ) THEN
        RAISE EXCEPTION '400 Bad Request: Unsupported platform switch %.', p_switch_key;
    END IF;

    SELECT COALESCE(NULLIF(trim(full_name), ''), NULLIF(trim(email), ''), 'Admin')
    INTO v_actor_name
    FROM public.profiles
    WHERE id = v_actor;

    SELECT * INTO v_row
    FROM public.platform_operational_settings
    WHERE id = TRUE
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '500 Internal Error: Platform operational settings row missing.';
    END IF;

    IF v_key = 'ORDERS_PAUSED' THEN
        v_incident_key := 'ORDERS_PAUSED';
        v_incident_opens := COALESCE(p_enabled, FALSE);

        UPDATE public.platform_operational_settings
        SET orders_paused = COALESCE(p_enabled, FALSE),
            updated_by = v_actor,
            updated_at = v_now,
            change_reason = v_reason
        WHERE id = TRUE;

    ELSIF v_key = 'MAINTENANCE_MODE' THEN
        v_incident_key := 'MAINTENANCE_MODE';
        v_incident_opens := COALESCE(p_enabled, FALSE);

        UPDATE public.platform_operational_settings
        SET maintenance_mode = COALESCE(p_enabled, FALSE),
            updated_by = v_actor,
            updated_at = v_now,
            change_reason = v_reason
        WHERE id = TRUE;

    ELSIF v_key = 'RESTAURANT_APPLICATIONS' THEN
        -- p_enabled = TRUE means applications ON (normal); FALSE means turned OFF (incident OPEN)
        v_incident_key := 'RESTAURANT_APPLICATIONS_OFF';
        v_incident_opens := NOT COALESCE(p_enabled, TRUE);

        UPDATE public.platform_operational_settings
        SET restaurant_applications_enabled = COALESCE(p_enabled, TRUE),
            updated_by = v_actor,
            updated_at = v_now,
            change_reason = v_reason
        WHERE id = TRUE;

    ELSIF v_key = 'PAUSED_ZONES' THEN
        v_zone_name := trim(COALESCE(p_payload->>'zone', ''));
        IF length(v_zone_name) < 2 THEN
            RAISE EXCEPTION '400 Bad Request: A delivery zone or neighbourhood name is required.';
        END IF;

        v_scope := v_zone_name;
        v_incident_key := 'PAUSED_ZONE:' || upper(v_zone_name);
        v_incident_opens := COALESCE(p_enabled, FALSE);

        -- Remove case-insensitive existing entry first
        SELECT COALESCE(array_agg(z), '{}'::TEXT[])
        INTO v_zones
        FROM unnest(COALESCE(v_row.paused_zones, '{}'::TEXT[])) AS z
        WHERE lower(trim(z)) <> lower(v_zone_name);

        IF v_incident_opens THEN
            v_zones := array_append(v_zones, v_zone_name);
        END IF;

        IF v_incident_opens THEN
            INSERT INTO public.paused_zones (service_area_id, area_name, scope, reason, is_active, paused_by)
            VALUES (
                (SELECT id FROM public.service_areas WHERE lower(trim(name)) = lower(v_zone_name) LIMIT 1),
                v_zone_name, 'DELIVERY_INTO_AREA', v_reason, TRUE, v_actor
            )
            ON CONFLICT DO NOTHING;
        ELSE
            UPDATE public.paused_zones
            SET is_active = FALSE, resumed_by = v_actor, resumed_at = v_now
            WHERE is_active = TRUE AND lower(trim(area_name)) = lower(v_zone_name);
        END IF;

        UPDATE public.platform_operational_settings
        SET paused_zones = v_zones,
            updated_by = v_actor,
            updated_at = v_now,
            change_reason = v_reason
        WHERE id = TRUE;

    ELSIF v_key = 'PAYMENT_METHOD' THEN
        v_method_code := upper(trim(COALESCE(p_payload->>'method', '')));
        IF v_method_code NOT IN ('MPESA', 'MIXX_BY_YAS', 'AIRTEL_MONEY', 'HALOPESA', 'CARD', 'CRDB', 'NMB') THEN
            RAISE EXCEPTION '400 Bad Request: Invalid payment method code %.', v_method_code;
        END IF;

        v_scope := v_method_code;
        v_incident_key := 'PAYMENT_METHOD:' || v_method_code;
        -- p_enabled = TRUE means DISABLE/PAUSE the payment method (switch ON = disruption)
        v_incident_opens := COALESCE(p_enabled, FALSE);

        SELECT COALESCE(array_agg(m), '{}'::TEXT[])
        INTO v_methods
        FROM unnest(COALESCE(v_row.disabled_payment_methods, '{}'::TEXT[])) AS m
        WHERE upper(trim(m)) <> v_method_code;

        IF v_incident_opens THEN
            v_methods := array_append(v_methods, v_method_code);
        END IF;

        UPDATE public.platform_operational_settings
        SET disabled_payment_methods = v_methods,
            updated_by = v_actor,
            updated_at = v_now,
            change_reason = v_reason
        WHERE id = TRUE;

    ELSIF v_key = 'CUSTOMER_BANNER' THEN
        v_incident_key := 'CUSTOMER_BANNER';
        v_incident_opens := COALESCE(p_enabled, FALSE);
        v_banner_en := trim(COALESCE(p_payload->>'text_en', v_row.customer_banner_en, ''));
        v_banner_sw := trim(COALESCE(p_payload->>'text_sw', v_row.customer_banner_sw, ''));

        IF p_payload ? 'ends_at' AND NULLIF(trim(COALESCE(p_payload->>'ends_at', '')), '') IS NOT NULL THEN
            v_banner_ends := (p_payload->>'ends_at')::TIMESTAMPTZ;
        ELSIF v_incident_opens THEN
            v_banner_ends := COALESCE(v_row.customer_banner_ends_at, v_now + INTERVAL '2 hours');
        ELSE
            v_banner_ends := NULL;
        END IF;

        IF v_incident_opens AND (length(v_banner_en) < 3 OR length(v_banner_sw) < 3) THEN
            RAISE EXCEPTION '400 Bad Request: Customer banner requires both English and Swahili text.';
        END IF;

        UPDATE public.platform_operational_settings
        SET customer_banner_enabled = v_incident_opens,
            customer_banner_en = CASE WHEN v_incident_opens THEN v_banner_en ELSE '' END,
            customer_banner_sw = CASE WHEN v_incident_opens THEN v_banner_sw ELSE '' END,
            customer_banner_ends_at = CASE WHEN v_incident_opens THEN v_banner_ends ELSE NULL END,
            updated_by = v_actor,
            updated_at = v_now,
            change_reason = v_reason
        WHERE id = TRUE;
    END IF;

    -- Open or close incident log entry
    IF v_incident_opens THEN
        SELECT id INTO v_incident_id
        FROM public.platform_incidents
        WHERE switch_key = v_incident_key
          AND status = 'OPEN'
        ORDER BY opened_at DESC
        LIMIT 1;

        IF v_incident_id IS NULL THEN
            INSERT INTO public.platform_incidents (
                switch_key,
                scope_value,
                status,
                opened_by,
                opened_by_name,
                opened_at,
                open_reason,
                metadata
            ) VALUES (
                v_incident_key,
                v_scope,
                'OPEN',
                v_actor,
                v_actor_name,
                v_now,
                v_reason,
                COALESCE(p_payload, '{}'::jsonb)
            )
            RETURNING id INTO v_incident_id;
        ELSE
            UPDATE public.platform_incidents
            SET open_reason = v_reason,
                metadata = COALESCE(p_payload, '{}'::jsonb)
            WHERE id = v_incident_id;
        END IF;
        v_incident_status := 'OPEN';
    ELSE
        UPDATE public.platform_incidents
        SET status = 'CLOSED',
            closed_by = v_actor,
            closed_by_name = v_actor_name,
            closed_at = v_now,
            close_note = v_reason
        WHERE switch_key = v_incident_key
          AND status = 'OPEN'
        RETURNING id INTO v_incident_id;

        v_incident_status := CASE WHEN v_incident_id IS NOT NULL THEN 'CLOSED' ELSE 'NONE' END;
    END IF;

    -- Immutable audit log entry
    INSERT INTO public.audit_logs (
        admin_user_id,
        admin_name,
        action,
        target_type,
        target_id,
        details,
        created_at
    ) VALUES (
        v_actor::TEXT,
        v_actor_name,
        'PLATFORM_SWITCH_UPDATED',
        'PLATFORM_SWITCH',
        v_incident_key,
        jsonb_build_object(
            'switch_key', v_key,
            'incident_key', v_incident_key,
            'scope_value', v_scope,
            'enabled', p_enabled,
            'incident_id', v_incident_id,
            'incident_status', v_incident_status,
            'reason', v_reason,
            'payload', COALESCE(p_payload, '{}'::jsonb)
        ),
        v_now
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'switch_key', v_key,
        'incident_key', v_incident_key,
        'incident_id', v_incident_id,
        'incident_status', v_incident_status,
        'switches', public.get_public_platform_switches()
    );
END;
$$;
