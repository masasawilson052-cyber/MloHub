-- Migration: 20261212000006_p1_2_home_popular_dish_scarcity_trust.sql
-- Prompt P1-2:
--   Recreate get_home_feed from 20261212000005 adding privacy-safe scarcity
--   (remaining_today ONLY when <= 3, NULL otherwise; never exposing daily_limit
--   or sold_today) and price-verification trust metadata to popular_dishes.

BEGIN;

CREATE OR REPLACE FUNCTION public.get_home_feed(
    p_lat     DOUBLE PRECISION DEFAULT NULL,
    p_lng     DOUBLE PRECISION DEFAULT NULL,
    p_service TEXT DEFAULT 'DELIVERY'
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
BEGIN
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
        END
    INTO v_restaurants, v_farther_away, v_new_near_you, v_popular_dishes, v_next_cursor;

    RETURN jsonb_build_object(
        'service', v_service,
        'new_near_you', v_new_near_you,
        'popular_dishes', v_popular_dishes,
        'restaurants', v_restaurants,
        'farther_away', v_farther_away,
        'next_cursor', v_next_cursor,
        'generated_at', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_home_feed(DOUBLE PRECISION, DOUBLE PRECISION, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_home_feed(DOUBLE PRECISION, DOUBLE PRECISION, TEXT) TO anon, authenticated, service_role;

COMMIT;
