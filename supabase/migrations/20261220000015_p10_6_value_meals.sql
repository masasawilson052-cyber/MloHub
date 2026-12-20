-- ============================================================================
-- P10-6: Value Meals ("Mlo wa Bei Nafuu") with a server-enforced price cap.
--        Office lunch group orders and company billing are deferred to P10-6b:
--        they need their own money design (fixed per-person fee, company receivable).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Value Meals settings on platform_financial_settings & menu_items
-- ----------------------------------------------------------------------------
ALTER TABLE public.platform_financial_settings
    ADD COLUMN IF NOT EXISTS value_meal_max_price_tzs INTEGER NOT NULL DEFAULT 6000
        CHECK (value_meal_max_price_tzs > 0),
    ADD COLUMN IF NOT EXISTS value_meal_commission_bps INTEGER NOT NULL DEFAULT 500
        CHECK (value_meal_commission_bps >= 0 AND value_meal_commission_bps <= 10000);

ALTER TABLE public.menu_items
    ADD COLUMN IF NOT EXISTS is_value_meal BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS value_meal_set_description_en TEXT,
    ADD COLUMN IF NOT EXISTS value_meal_set_description_sw TEXT;

CREATE INDEX IF NOT EXISTS idx_menu_items_value_meal
    ON public.menu_items(restaurant_id, is_value_meal, price_tzs)
    WHERE is_value_meal = TRUE;

CREATE OR REPLACE FUNCTION public.handle_value_meal_cap()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_cap_tzs INTEGER := 6000;
BEGIN
    IF COALESCE(NEW.is_value_meal, FALSE) THEN
        SELECT COALESCE(value_meal_max_price_tzs, 6000)
        INTO v_cap_tzs
        FROM public.platform_financial_settings
        WHERE id = TRUE;

        IF NEW.price_tzs > v_cap_tzs THEN
            RAISE EXCEPTION '400 VALUE_MEAL_PRICE_EXCEEDS_CAP: Value meal price % TZS exceeds cap of % TZS.', NEW.price_tzs, v_cap_tzs;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_value_meal_cap ON public.menu_items;
CREATE TRIGGER trg_enforce_value_meal_cap
    BEFORE INSERT OR UPDATE OF is_value_meal, price_tzs ON public.menu_items
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_value_meal_cap();

CREATE OR REPLACE FUNCTION public.set_menu_item_value_meal_secure(
    p_menu_item_id        VARCHAR(80),
    p_is_value_meal       BOOLEAN,
    p_set_description_en  TEXT DEFAULT NULL,
    p_set_description_sw  TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_item RECORD;
    v_cap_tzs INTEGER := 6000;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT id, restaurant_id, price_tzs
    INTO v_item
    FROM public.menu_items
    WHERE id = p_menu_item_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 MENU_ITEM_NOT_FOUND';
    END IF;

    IF NOT (
        public.is_restaurant_member(v_user_id, v_item.restaurant_id)
        OR public.is_admin(v_user_id)
    ) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
    END IF;

    IF COALESCE(p_is_value_meal, FALSE) THEN
        SELECT COALESCE(value_meal_max_price_tzs, 6000)
        INTO v_cap_tzs
        FROM public.platform_financial_settings
        WHERE id = TRUE;

        IF v_item.price_tzs > v_cap_tzs THEN
            RAISE EXCEPTION '400 VALUE_MEAL_PRICE_EXCEEDS_CAP: Value meal price % TZS exceeds cap of % TZS.', v_item.price_tzs, v_cap_tzs;
        END IF;
    END IF;

    UPDATE public.menu_items
    SET is_value_meal = COALESCE(p_is_value_meal, FALSE),
        value_meal_set_description_en = COALESCE(NULLIF(trim(p_set_description_en), ''), value_meal_set_description_en),
        value_meal_set_description_sw = COALESCE(NULLIF(trim(p_set_description_sw), ''), value_meal_set_description_sw),
        updated_at = clock_timestamp()
    WHERE id = p_menu_item_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'menu_item_id', p_menu_item_id,
        'is_value_meal', COALESCE(p_is_value_meal, FALSE),
        'value_meal_max_price_tzs', v_cap_tzs
    );
END;
$$;

REVOKE ALL ON FUNCTION public.set_menu_item_value_meal_secure(VARCHAR, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_menu_item_value_meal_secure(VARCHAR, BOOLEAN, TEXT, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_public_value_meals_lane(
    p_lat     DOUBLE PRECISION DEFAULT NULL,
    p_lng     DOUBLE PRECISION DEFAULT NULL,
    p_service TEXT DEFAULT 'DELIVERY',
    p_limit   INTEGER DEFAULT 12
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
-- DEFINER: customers and guests cannot read platform_financial_settings directly. The function
-- only returns published, active restaurants' available value meals.
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_cap_tzs INTEGER := 6000;
    v_limit INTEGER := GREATEST(1, LEAST(COALESCE(p_limit, 12), 50));
    v_rows JSONB := '[]'::jsonb;
BEGIN
    v_cap_tzs := COALESCE(
        (SELECT value_meal_max_price_tzs FROM public.platform_financial_settings WHERE id = TRUE),
        6000
    );

    WITH branch_pool AS (
        SELECT
            rb.id AS branch_id,
            rb.restaurant_id,
            r.name AS restaurant_name,
            COALESCE(NULLIF(r.neighborhood, ''), NULLIF(rb.district, ''), rb.name) AS area_label,
            r.cuisine,
            r.rating::DOUBLE PRECISION AS restaurant_rating,
            CASE
                WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL AND rb.latitude IS NOT NULL AND rb.longitude IS NOT NULL
                THEN (6371000 * acos(LEAST(1.0, GREATEST(-1.0,
                    cos(radians(p_lat)) * cos(radians(rb.latitude)) * cos(radians(rb.longitude) - radians(p_lng))
                    + sin(radians(p_lat)) * sin(radians(rb.latitude))
                ))))::INTEGER
                ELSE NULL
            END AS distance_m
        FROM public.restaurant_branches rb
        JOIN public.restaurants r ON r.id = rb.restaurant_id
        WHERE rb.is_active = TRUE
          AND r.is_published = TRUE
          AND (upper(COALESCE(p_service, 'DELIVERY')) <> 'DELIVERY' OR COALESCE(rb.delivery_enabled, TRUE))
          AND (upper(COALESCE(p_service, 'DELIVERY')) <> 'PICKUP' OR COALESCE(rb.pickup_enabled, TRUE))
          AND r.archived_at IS NULL
          AND COALESCE(r.is_demo_data, FALSE) = FALSE
    )
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'menu_item_id', sub.id,
            'name_en', sub.name_en,
            'name_sw', COALESCE(NULLIF(sub.name_sw, ''), sub.name_en),
            'set_description_en', sub.value_meal_set_description_en,
            'set_description_sw', COALESCE(sub.value_meal_set_description_sw, sub.value_meal_set_description_en),
            'price_tzs', sub.price_tzs,
            'photo_url', sub.photo_url,
            'restaurant_id', sub.restaurant_id,
            'restaurant_name', sub.restaurant_name,
            'branch_id', sub.branch_id,
            'area_label', sub.area_label,
            'cuisine', sub.cuisine,
            'distance_m', sub.distance_m,
            'restaurant_rating', sub.restaurant_rating,
            'is_value_meal', TRUE
        )
        ORDER BY COALESCE(sub.distance_m, 999999999) ASC, sub.price_tzs ASC, sub.id ASC
    ), '[]'::jsonb)
    INTO v_rows
    FROM (
    SELECT * FROM (
        SELECT DISTINCT ON (mi.id)
            mi.id,
            mi.name_en,
            mi.name_sw,
            mi.value_meal_set_description_en,
            mi.value_meal_set_description_sw,
            mi.price_tzs,
            mi.photo_url,
            bp.restaurant_id,
            bp.restaurant_name,
            bp.branch_id,
            bp.area_label,
            bp.cuisine,
            bp.distance_m,
            bp.restaurant_rating
        FROM public.menu_items mi
        JOIN branch_pool bp ON bp.restaurant_id = mi.restaurant_id
        WHERE mi.is_value_meal = TRUE
          AND mi.is_available = TRUE
          AND COALESCE(mi.is_archived, FALSE) = FALSE
          AND mi.price_tzs <= v_cap_tzs
        ORDER BY mi.id, COALESCE(bp.distance_m, 999999999) ASC
    ) dedup
    ORDER BY COALESCE(dedup.distance_m, 999999999) ASC, dedup.price_tzs ASC, dedup.id ASC
    LIMIT v_limit
    ) sub;

    RETURN jsonb_build_object(
        'max_price_tzs', v_cap_tzs,
        'items', v_rows
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_value_meals_lane(DOUBLE PRECISION, DOUBLE PRECISION, TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_value_meals_lane(DOUBLE PRECISION, DOUBLE PRECISION, TEXT, INTEGER) TO anon, authenticated, service_role;
