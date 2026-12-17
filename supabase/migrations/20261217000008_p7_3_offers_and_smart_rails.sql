-- ============================================================================
-- P7-3: Customer offers RPC, smart home rails (Order again, Right now,
-- Under TZS 5,000, Offers near you), PRICE_LOW / TOP_RATED(5+) / has_offer,
-- and capped offer boost (+8, excluded for AT_RISK/REVIEW).
-- ============================================================================

CREATE OR REPLACE FUNCTION public._is_promotion_eligible_for_user(
    p_promo   public.promotions,
    p_user_id UUID,
    p_now     TIMESTAMPTZ DEFAULT clock_timestamp()
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clock TIME := (p_now AT TIME ZONE 'Africa/Dar_es_Salaam')::TIME;
    v_verified BOOLEAN := FALSE;
    v_phone TEXT := NULL;
    v_last_phone TEXT := NULL;
    v_prior_any INTEGER := 0;
    v_prior_rest INTEGER := 0;
    v_prior_60d INTEGER := 0;
    v_used_cnt INTEGER := 0;
BEGIN
    IF p_promo.status <> 'ACTIVE' OR p_promo.starts_at > p_now OR p_promo.ends_at <= p_now THEN
        RETURN FALSE;
    END IF;

    IF p_promo.budget_tzs IS NOT NULL AND p_promo.spent_tzs >= p_promo.budget_tzs THEN
        RETURN FALSE;
    END IF;

    IF p_promo.daypart_start IS NOT NULL AND p_promo.daypart_end IS NOT NULL THEN
        IF p_promo.daypart_start <= p_promo.daypart_end THEN
            IF v_clock < p_promo.daypart_start OR v_clock > p_promo.daypart_end THEN
                RETURN FALSE;
            END IF;
        ELSE
            IF v_clock < p_promo.daypart_start AND v_clock > p_promo.daypart_end THEN
                RETURN FALSE;
            END IF;
        END IF;
    END IF;

    IF p_user_id IS NULL THEN
        RETURN (p_promo.audience = 'ALL' AND p_promo.kind <> 'FIRST_ORDER_AT_RESTAURANT');
    END IF;

    SELECT
        COALESCE(is_phone_verified, FALSE),
        NULLIF(trim(COALESCE(phone, '')), ''),
        NULLIF(trim(COALESCE(last_payment_phone, '')), '')
    INTO v_verified, v_phone, v_last_phone
    FROM public.profiles
    WHERE id = p_user_id;

    IF (p_promo.audience = 'NEW_TO_PLATFORM' OR p_promo.kind = 'PLATFORM_VOUCHER') AND NOT COALESCE(v_verified, FALSE) THEN
        RETURN FALSE;
    END IF;

    SELECT
        COUNT(*) FILTER (WHERE status <> 'CANCELLED'::public.order_status_enum),
        COUNT(*) FILTER (WHERE status <> 'CANCELLED'::public.order_status_enum AND restaurant_id = p_promo.restaurant_id),
        COUNT(*) FILTER (WHERE status <> 'CANCELLED'::public.order_status_enum AND created_at >= p_now - INTERVAL '60 days')
    INTO v_prior_any, v_prior_rest, v_prior_60d
    FROM public.orders
    WHERE user_id = p_user_id;

    IF p_promo.audience = 'NEW_TO_PLATFORM' AND v_prior_any > 0 THEN
        RETURN FALSE;
    END IF;
    IF (p_promo.audience = 'NEW_TO_RESTAURANT' OR p_promo.kind = 'FIRST_ORDER_AT_RESTAURANT') AND v_prior_rest > 0 THEN
        RETURN FALSE;
    END IF;
    IF p_promo.audience = 'LAPSED_60D' AND (v_prior_any = 0 OR v_prior_60d > 0) THEN
        RETURN FALSE;
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_used_cnt
    FROM public.promotion_redemptions pr
    LEFT JOIN public.profiles up ON up.id = pr.user_id
    WHERE pr.promotion_id = p_promo.id
      AND pr.status = 'APPLIED'
      AND (
          pr.user_id = p_user_id
          OR (v_phone IS NOT NULL AND (pr.payer_phone = v_phone OR up.phone = v_phone OR up.last_payment_phone = v_phone))
          OR (v_last_phone IS NOT NULL AND (pr.payer_phone = v_last_phone OR up.phone = v_last_phone OR up.last_payment_phone = v_last_phone))
      );

    IF v_used_cnt >= p_promo.per_customer_limit THEN
        RETURN FALSE;
    END IF;

    RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public._is_promotion_eligible_for_user(public.promotions, UUID, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._is_promotion_eligible_for_user(public.promotions, UUID, TIMESTAMPTZ) TO service_role;

CREATE OR REPLACE FUNCTION public.get_active_offers_for_branches(
    p_branch_ids UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := COALESCE(p_now, clock_timestamp());
    v_user_id UUID := auth.uid();
    v_enabled BOOLEAN := TRUE;
    v_res JSONB := '[]'::jsonb;
BEGIN
    SELECT COALESCE(promotions_enabled, TRUE) INTO v_enabled
    FROM public.platform_operational_settings WHERE id = TRUE;

    IF NOT v_enabled OR p_branch_ids IS NULL OR cardinality(p_branch_ids) = 0 THEN
        RETURN '[]'::jsonb;
    END IF;

    WITH branches AS (
        SELECT rb.id AS branch_id, rb.restaurant_id
        FROM public.restaurant_branches rb
        WHERE rb.id = ANY(p_branch_ids)
          AND rb.is_active = TRUE
    ),
    matched AS (
        SELECT
            b.branch_id,
            p.id AS promotion_id,
            p.restaurant_id,
            p.owner_type,
            p.kind,
            p.audience,
            p.min_subtotal_tzs,
            p.discount_percent,
            p.discount_fixed_tzs,
            p.max_discount_tzs,
            p.menu_item_id,
            p.code,
            p.title_en,
            p.title_sw,
            mi.item_name AS dish_name,
            COALESCE(bmi.price_tzs, mi.price_tzs)::INTEGER AS original_price_tzs,
            CASE
                WHEN p.kind = 'DISH_DEAL' AND mi.id IS NOT NULL THEN
                    GREATEST(0, COALESCE(bmi.price_tzs, mi.price_tzs) - LEAST(
                        COALESCE(p.max_discount_tzs, 999999999),
                        CASE
                            WHEN p.discount_percent IS NOT NULL THEN (COALESCE(bmi.price_tzs, mi.price_tzs) * p.discount_percent) / 100
                            ELSE COALESCE(p.discount_fixed_tzs, 0)
                        END
                    ))::INTEGER
                ELSE NULL::INTEGER
            END AS deal_price_tzs
        FROM branches b
        JOIN public.promotions p
          ON (p.restaurant_id IS NULL OR p.restaurant_id = b.restaurant_id)
         AND (p.branch_ids IS NULL OR b.branch_id = ANY(p.branch_ids))
        LEFT JOIN public.menu_items mi ON mi.id = p.menu_item_id
        LEFT JOIN public.branch_menu_item_overrides bmi ON bmi.menu_item_id = mi.id AND bmi.branch_id = b.branch_id
        WHERE p.status = 'ACTIVE'
          AND p.starts_at <= v_now
          AND p.ends_at > v_now
          AND public._is_promotion_eligible_for_user(p, v_user_id, v_now)
    )
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'branch_id', m.branch_id,
            'promotion_id', m.promotion_id,
            'restaurant_id', m.restaurant_id,
            'owner_type', m.owner_type,
            'kind', m.kind,
            'audience', m.audience,
            'min_subtotal_tzs', m.min_subtotal_tzs,
            'discount_percent', m.discount_percent,
            'discount_fixed_tzs', m.discount_fixed_tzs,
            'max_discount_tzs', m.max_discount_tzs,
            'menu_item_id', m.menu_item_id,
            'original_price_tzs', m.original_price_tzs,
            'deal_price_tzs', m.deal_price_tzs,
            'code', m.code,
            'title_en', m.title_en,
            'title_sw', m.title_sw,
            'label_en', CASE
                WHEN m.kind = 'FREE_DELIVERY' AND m.min_subtotal_tzs > 0 THEN 'Free delivery over TZS ' || to_char(m.min_subtotal_tzs, 'FM999,999,999')
                WHEN m.kind = 'FREE_DELIVERY' THEN 'Free delivery'
                WHEN m.kind = 'DISH_DEAL' AND m.discount_percent IS NOT NULL THEN m.discount_percent::TEXT || '% off ' || COALESCE(m.dish_name, 'dish')
                WHEN m.discount_fixed_tzs IS NOT NULL AND m.min_subtotal_tzs > 0 THEN 'Save TZS ' || to_char(m.discount_fixed_tzs, 'FM999,999,999') || ' over TZS ' || to_char(m.min_subtotal_tzs, 'FM999,999,999')
                WHEN m.discount_fixed_tzs IS NOT NULL THEN 'Save TZS ' || to_char(m.discount_fixed_tzs, 'FM999,999,999')
                WHEN m.discount_percent IS NOT NULL AND m.min_subtotal_tzs > 0 THEN m.discount_percent::TEXT || '% off over TZS ' || to_char(m.min_subtotal_tzs, 'FM999,999,999')
                ELSE COALESCE(m.discount_percent::TEXT || '% off', 'Special offer')
            END,
            'label_sw', CASE
                WHEN m.kind = 'FREE_DELIVERY' AND m.min_subtotal_tzs > 0 THEN 'Usafiri bure juu ya TZS ' || to_char(m.min_subtotal_tzs, 'FM999,999,999')
                WHEN m.kind = 'FREE_DELIVERY' THEN 'Usafiri bure'
                WHEN m.kind = 'DISH_DEAL' AND m.discount_percent IS NOT NULL THEN 'Punguzo ' || m.discount_percent::TEXT || '% ' || COALESCE(m.dish_name, 'mlo')
                WHEN m.discount_fixed_tzs IS NOT NULL AND m.min_subtotal_tzs > 0 THEN 'Okoa TZS ' || to_char(m.discount_fixed_tzs, 'FM999,999,999') || ' juu ya TZS ' || to_char(m.min_subtotal_tzs, 'FM999,999,999')
                WHEN m.discount_fixed_tzs IS NOT NULL THEN 'Okoa TZS ' || to_char(m.discount_fixed_tzs, 'FM999,999,999')
                WHEN m.discount_percent IS NOT NULL AND m.min_subtotal_tzs > 0 THEN 'Punguzo ' || m.discount_percent::TEXT || '% juu ya TZS ' || to_char(m.min_subtotal_tzs, 'FM999,999,999')
                ELSE COALESCE('Punguzo ' || m.discount_percent::TEXT || '%', 'Ofa maalum')
            END
        )
    ), '[]'::jsonb)
    INTO v_res
    FROM matched m;

    RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.get_active_offers_for_branches(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_active_offers_for_branches(UUID[]) TO anon, authenticated, service_role;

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


DROP FUNCTION IF EXISTS public.get_home_feed(DOUBLE PRECISION, DOUBLE PRECISION, TEXT);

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
                            'quantity', oi.quantity
                        ) ORDER BY oi.id ASC)
                        FROM public.order_items oi
                        WHERE oi.order_id = o.id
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

