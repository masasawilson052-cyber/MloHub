-- Migration: 20261212000010_p1_4_get_restaurant_page.sql
-- Prompt P1-4:
--   Single-request restaurant storefront RPC:
--   public.get_restaurant_page(p_restaurant_id, p_lat, p_lng, p_service, p_branch_id)
--   Returns restaurant profile, nearest open active branch, today/week hours via
--   is_branch_open_at, service facts (can_deliver, fee, min order, ETA window, distance),
--   categories with dishes (branch price, availability, sold out today, remaining <= 3 via
--   get_today_item_availability_public, has_modifiers), reviews summary (NULL avg < 3) +
--   3 recent published reviews, reservations_enabled, and custom_meals_enabled.
--   Returns clear NOT_AVAILABLE state when the restaurant has no active branch.

BEGIN;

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
            COALESCE(b.is_primary, FALSE) DESC,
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

    SELECT PERCENTILE_CONT(0.5) WITHIN GROUP (
        ORDER BY EXTRACT(EPOCH FROM (o.ready_at - o.accepted_at)) / 60.0
    )
    INTO v_median_prep
    FROM public.orders o
    WHERE o.branch_id = v_branch.id
      AND o.accepted_at IS NOT NULL
      AND o.ready_at IS NOT NULL
      AND o.ready_at > o.accepted_at
      AND o.created_at >= (v_now - INTERVAL '30 days');

    v_base_eta := GREATEST(
        10,
        ROUND(
            COALESCE(v_median_prep, v_branch.base_prep_minutes::DOUBLE PRECISION, 20.0)
            + CASE WHEN v_is_busy THEN COALESCE(v_branch.busy_delay_minutes, 0) ELSE 0 END
        )::INTEGER
        + CASE
            WHEN v_service = 'DELIVERY' AND v_can_deliver AND v_distance_m IS NOT NULL
            THEN CEIL(v_distance_m::NUMERIC / 300.0)::INTEGER
            ELSE 0
          END
    )::INTEGER;

    v_eta_min := GREATEST(10, v_base_eta - 5);
    v_eta_max := v_eta_min + 10;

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
            'distance_m', v_distance_m
        ),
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

COMMIT;
