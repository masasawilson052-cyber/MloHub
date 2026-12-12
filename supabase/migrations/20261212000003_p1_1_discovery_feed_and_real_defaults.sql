-- Migration: 20261212000003_p1_1_discovery_feed_and_real_defaults.sql
-- Prompt P1-1:
--   1. Real data, no fake defaults on restaurants & profiles; backfill neighborhood,
--      rating (NULL when reviews_count = 0), distance_km (NULL), min/max price + sync triggers.
--   2. Recreate approve_restaurant_application from 20261202000013 without 'Mikocheni' fallback.
--   3. Server-side is_branch_open_at(branch, at, service) & get_branch_next_open_at().
--   4. Bounding-box & discovery indexes for < 300 ms p95 at 500+ restaurants.
--   5. get_discovery_feed(p_lat, p_lng, p_service, p_sort, p_filters, p_cursor, p_limit).
--   6. get_home_feed(p_lat, p_lng, p_service).

BEGIN;

-- ============================================================================
-- 1. DROP FAKE DEFAULTS ON restaurants & profiles + BACKFILL REAL DATA
-- ============================================================================

ALTER TABLE public.restaurants
    ALTER COLUMN rating DROP DEFAULT,
    ALTER COLUMN min_price_tzs DROP DEFAULT,
    ALTER COLUMN min_price_tzs DROP NOT NULL,
    ALTER COLUMN max_price_tzs DROP DEFAULT,
    ALTER COLUMN max_price_tzs DROP NOT NULL,
    ALTER COLUMN neighborhood DROP DEFAULT,
    ALTER COLUMN neighborhood DROP NOT NULL,
    ALTER COLUMN distance_km DROP DEFAULT,
    ALTER COLUMN distance_km DROP NOT NULL,
    ALTER COLUMN estimated_prep_time_minutes DROP DEFAULT,
    ALTER COLUMN is_open SET DEFAULT FALSE,
    ALTER COLUMN is_verified SET DEFAULT FALSE;

ALTER TABLE public.profiles
    ALTER COLUMN location DROP DEFAULT,
    ALTER COLUMN neighborhood DROP DEFAULT;

-- Backfill neighborhood from primary branch ward -> district (never fake 'Mikocheni')
WITH primary_branch AS (
    SELECT DISTINCT ON (rb.restaurant_id)
        rb.restaurant_id,
        COALESCE(NULLIF(trim(rb.ward), ''), NULLIF(trim(rb.district), '')) AS area_label
    FROM public.restaurant_branches rb
    ORDER BY rb.restaurant_id, rb.is_active DESC, rb.created_at ASC
)
UPDATE public.restaurants r
SET neighborhood = pb.area_label
FROM primary_branch pb
WHERE r.id = pb.restaurant_id
  AND pb.area_label IS NOT NULL
  AND r.neighborhood IS DISTINCT FROM pb.area_label;

-- Clear stale 'Mikocheni' default on any restaurant whose branches are not in Mikocheni
UPDATE public.restaurants r
SET neighborhood = NULL
WHERE r.neighborhood = 'Mikocheni'
  AND NOT EXISTS (
      SELECT 1
      FROM public.restaurant_branches rb
      WHERE rb.restaurant_id = r.id
        AND (
            lower(COALESCE(rb.ward, '')) = 'mikocheni'
            OR lower(COALESCE(rb.district, '')) = 'mikocheni'
        )
  );

-- Stop using static distance_km anywhere
UPDATE public.restaurants
SET distance_km = NULL
WHERE distance_km IS NOT NULL;

-- Backfill reviews_count and rating from PUBLISHED reviews (NULL when reviews_count = 0)
WITH pub_reviews AS (
    SELECT
        rv.restaurant_id,
        COUNT(*)::INTEGER AS cnt,
        ROUND(AVG(rv.rating)::NUMERIC, 1) AS avg_rating
    FROM public.reviews rv
    WHERE rv.visibility_status = 'PUBLISHED'
    GROUP BY rv.restaurant_id
)
UPDATE public.restaurants r
SET
    reviews_count = COALESCE(pr.cnt, 0),
    rating = CASE WHEN COALESCE(pr.cnt, 0) > 0 THEN pr.avg_rating ELSE NULL END
FROM (
    SELECT r2.id AS restaurant_id, pr2.cnt, pr2.avg_rating
    FROM public.restaurants r2
    LEFT JOIN pub_reviews pr2 ON pr2.restaurant_id = r2.id
) pr
WHERE r.id = pr.restaurant_id;

-- Helper to keep restaurants.min_price_tzs and max_price_tzs synced with real available items
CREATE OR REPLACE FUNCTION public.refresh_restaurant_price_bounds(p_restaurant_id VARCHAR(80))
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_min_price INTEGER;
    v_max_price INTEGER;
BEGIN
    IF p_restaurant_id IS NULL THEN
        RETURN;
    END IF;

    WITH effective_prices AS (
        -- Base available menu items (when no active branch override disables them)
        SELECT mi.price_tzs AS eff_price
        FROM public.menu_items mi
        WHERE mi.restaurant_id = p_restaurant_id
          AND mi.is_available = TRUE
          AND mi.is_archived = FALSE
          AND mi.price_tzs > 0
          AND NOT EXISTS (
              SELECT 1
              FROM public.branch_menu_items bmi
              JOIN public.restaurant_branches rb ON rb.id = bmi.branch_id
              WHERE bmi.menu_item_id = mi.id
                AND rb.is_active = TRUE
          )
        UNION ALL
        -- Active branch price overrides for available items
        SELECT COALESCE(bmi.price_tzs, mi.price_tzs) AS eff_price
        FROM public.branch_menu_items bmi
        JOIN public.restaurant_branches rb ON rb.id = bmi.branch_id
        JOIN public.menu_items mi ON mi.id = bmi.menu_item_id
        WHERE mi.restaurant_id = p_restaurant_id
          AND rb.is_active = TRUE
          AND mi.is_available = TRUE
          AND mi.is_archived = FALSE
          AND bmi.is_available = TRUE
          AND COALESCE(bmi.price_tzs, mi.price_tzs) > 0
    )
    SELECT MIN(eff_price), MAX(eff_price)
    INTO v_min_price, v_max_price
    FROM effective_prices;

    UPDATE public.restaurants
    SET
        min_price_tzs = v_min_price,
        max_price_tzs = v_max_price
    WHERE id = p_restaurant_id
      AND (min_price_tzs IS DISTINCT FROM v_min_price OR max_price_tzs IS DISTINCT FROM v_max_price);
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_restaurant_price_bounds(VARCHAR) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_restaurant_price_bounds(VARCHAR) TO service_role;

CREATE OR REPLACE FUNCTION public.trg_sync_restaurant_price_bounds_menu()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM public.refresh_restaurant_price_bounds(OLD.restaurant_id);
        RETURN OLD;
    END IF;
    PERFORM public.refresh_restaurant_price_bounds(NEW.restaurant_id);
    IF TG_OP = 'UPDATE' AND OLD.restaurant_id IS DISTINCT FROM NEW.restaurant_id THEN
        PERFORM public.refresh_restaurant_price_bounds(OLD.restaurant_id);
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_menu_items_sync_price_bounds ON public.menu_items;
CREATE TRIGGER trg_menu_items_sync_price_bounds
    AFTER INSERT OR UPDATE OF price_tzs, is_available, is_archived OR DELETE
    ON public.menu_items
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_sync_restaurant_price_bounds_menu();

CREATE OR REPLACE FUNCTION public.trg_sync_restaurant_price_bounds_branch_menu()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rest_id VARCHAR(80);
BEGIN
    SELECT rb.restaurant_id INTO v_rest_id
    FROM public.restaurant_branches rb
    WHERE rb.id = COALESCE(NEW.branch_id, OLD.branch_id);

    IF v_rest_id IS NOT NULL THEN
        PERFORM public.refresh_restaurant_price_bounds(v_rest_id);
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_branch_menu_items_sync_price_bounds ON public.branch_menu_items;
CREATE TRIGGER trg_branch_menu_items_sync_price_bounds
    AFTER INSERT OR UPDATE OF price_tzs, is_available OR DELETE
    ON public.branch_menu_items
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_sync_restaurant_price_bounds_branch_menu();

-- Backfill min_price_tzs & max_price_tzs for every existing restaurant
DO $$
DECLARE
    v_r RECORD;
BEGIN
    FOR v_r IN SELECT id FROM public.restaurants LOOP
        PERFORM public.refresh_restaurant_price_bounds(v_r.id);
    END LOOP;
END $$;

-- ============================================================================
-- 2. RECREATE public.approve_restaurant_application (from 20261202000013)
--    ONLY change: remove 'Mikocheni' fallback; use application pin ward -> neighborhood -> district.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.approve_restaurant_application(p_application_id VARCHAR(80))
RETURNS JSONB AS $$
DECLARE
    v_app RECORD;
    v_rest_id VARCHAR(80);
    v_applicant UUID;
    v_dedupe TEXT;
BEGIN
    PERFORM public.require_admin_aal2();

    IF NOT public.is_admin(auth.uid()) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    SELECT * INTO v_app FROM public.restaurant_applications WHERE id = p_application_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Application % does not exist.', p_application_id;
    END IF;

    IF v_app.status = 'APPROVED' THEN
        SELECT details->>'restaurant_id' INTO v_rest_id FROM public.audit_logs
        WHERE action='APPROVE_APPLICATION' AND target_id=p_application_id ORDER BY created_at DESC LIMIT 1;
        IF v_rest_id IS NULL THEN RAISE EXCEPTION 'Approved application needs administrator reconciliation.'; END IF;
        RETURN jsonb_build_object(
            'success', TRUE,
            'restaurant_id', v_rest_id,
            'merchant_approved', TRUE,
            'launch_status', 'SETUP_REQUIRED',
            'is_published', FALSE
        );
    END IF;

    IF v_app.status NOT IN ('PENDING', 'SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED') THEN
        RAISE EXCEPTION 'Only pending or submitted applications can be approved.';
    END IF;

    v_applicant := v_app.applicant_user_id;
    IF v_applicant IS NULL THEN
        RAISE EXCEPTION 'Application has no authenticated owner.';
    END IF;

    -- Self-approval guard: reviewer cannot be the applicant
    IF v_applicant = auth.uid() THEN
        RAISE EXCEPTION '403 Forbidden: An administrator cannot approve their own application.';
    END IF;

    -- Gate A Requirement 1: All 3 legal verification documents must be VERIFIED
    IF (
        SELECT count(DISTINCT document_type)
        FROM public.restaurant_verification_documents
        WHERE application_id = p_application_id
          AND document_type IN ('BUSINESS_LICENSE', 'TIN_DOCUMENT', 'FOOD_OPERATION_DOCUMENT')
          AND verification_status = 'VERIFIED'
          AND reviewed_by IS NOT NULL
          AND reviewed_at IS NOT NULL
    ) <> 3
    THEN
        RAISE EXCEPTION 'Required business verification documents must be verified before merchant approval';
    END IF;

    -- Gate A Requirement 2: Both required store photos (STOREFRONT + KITCHEN) must be ACCEPTED
    IF (
        SELECT count(DISTINCT kind)
        FROM public.restaurant_store_evidence
        WHERE application_id = p_application_id
          AND kind IN ('STOREFRONT', 'KITCHEN')
          AND status = 'ACCEPTED'
          AND reviewed_by IS NOT NULL
          AND reviewed_at IS NOT NULL
    ) <> 2
    THEN
        RAISE EXCEPTION 'Required storefront and kitchen photos must be accepted before merchant approval';
    END IF;

    UPDATE public.restaurant_applications
    SET status = 'APPROVED',
        rejection_reason = NULL,
        requested_change_items = '[]'::jsonb,
        reviewed_by = auth.uid(),
        reviewed_at = NOW(),
        updated_at = NOW()
    WHERE id = p_application_id;

    v_rest_id := 'rest_' || md5(p_application_id);

    INSERT INTO public.restaurants (
        id, owner_id, name, slug, cuisine, address, neighborhood,
        is_verified, verification_status, launch_status, is_active, is_published, is_open,
        created_at, updated_at
    ) VALUES (
        v_rest_id, v_applicant, v_app.business_name, v_rest_id,
        COALESCE(v_app.cuisine_type, 'Swahili'),
        COALESCE(v_app.address, 'Dar es Salaam'),
        NULLIF(trim(COALESCE(v_app.ward, v_app.neighborhood, v_app.district)), ''),
        FALSE, 'PENDING_VERIFICATION', 'SETUP_REQUIRED', TRUE, FALSE, FALSE,
        NOW(), NOW()
    ) ON CONFLICT (id) DO UPDATE SET
        is_verified = FALSE,
        verification_status = 'PENDING_VERIFICATION',
        launch_status = 'SETUP_REQUIRED',
        is_active = TRUE,
        is_published = FALSE,
        is_open = FALSE,
        updated_at = NOW();

    INSERT INTO public.restaurant_members (
        user_id, restaurant_id, role, is_primary_owner, is_active, permissions, created_at, updated_at
    ) VALUES (
        v_applicant, v_rest_id, 'OWNER', TRUE, TRUE, ARRAY['ALL'], NOW(), NOW()
    ) ON CONFLICT (user_id, restaurant_id) DO UPDATE SET
        role = 'OWNER', is_primary_owner = TRUE, is_active = TRUE, updated_at = NOW();

    UPDATE public.profiles
    SET role = 'RESTAURANT_OWNER',
        roles = ARRAY['CUSTOMER','RESTAURANT_OWNER']::public.user_role_enum[],
        account_type = 'RESTAURANT',
        active_workspace = 'RESTAURANT_OWNER',
        active_restaurant_id = v_rest_id,
        updated_at = NOW()
    WHERE id = v_applicant AND role = 'CUSTOMER';

    UPDATE public.restaurant_verification_documents
    SET restaurant_id = v_rest_id
    WHERE application_id = p_application_id;

    UPDATE public.restaurant_store_evidence
    SET restaurant_id = v_rest_id,
        updated_at = NOW()
    WHERE application_id = p_application_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        auth.uid(),
        'APPROVE_APPLICATION',
        'APPLICATION',
        p_application_id,
        jsonb_build_object(
            'restaurant_id', v_rest_id,
            'applicant_user_id', v_applicant,
            'business_name', v_app.business_name,
            'launch_status', 'SETUP_REQUIRED',
            'verified_docs', 3,
            'accepted_store_photos', 2
        )
    );

    v_dedupe := public._enqueue_application_decision_notification(
        p_application_id,
        v_applicant,
        v_app.owner_phone,
        v_app.business_name,
        'APPROVED',
        NULL,
        NULL,
        '[]'::jsonb
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'restaurant_id', v_rest_id,
        'merchant_approved', TRUE,
        'launch_status', 'SETUP_REQUIRED',
        'is_published', FALSE,
        'dedupe_key', v_dedupe
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.approve_restaurant_application(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_restaurant_application(VARCHAR) TO authenticated, service_role;

-- ============================================================================
-- 3. BRANCH OPEN/NEXT-OPEN EVALUATORS (SAME RULE AS CHECKOUT)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_branch_open_at(
    p_branch_id UUID,
    p_at TIMESTAMPTZ,
    p_service TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_mode public.branch_operational_mode_enum;
    v_paused_until TIMESTAMPTZ;
    v_is_active BOOLEAN;
    v_fulfillment TEXT;
BEGIN
    SELECT rb.operational_mode, rb.paused_until, rb.is_active
    INTO v_mode, v_paused_until, v_is_active
    FROM public.restaurant_branches rb
    WHERE rb.id = p_branch_id;

    IF NOT FOUND OR v_is_active IS DISTINCT FROM TRUE THEN
        RETURN FALSE;
    END IF;

    IF v_mode = 'CLOSED'::public.branch_operational_mode_enum THEN
        RETURN FALSE;
    END IF;

    IF v_mode = 'PAUSED'::public.branch_operational_mode_enum
       AND (v_paused_until IS NULL OR v_paused_until > COALESCE(p_at, clock_timestamp())) THEN
        RETURN FALSE;
    END IF;

    v_fulfillment := CASE upper(trim(COALESCE(p_service, 'DELIVERY')))
        WHEN 'PICKUP'   THEN 'Takeaway'
        WHEN 'TAKEAWAY' THEN 'Takeaway'
        WHEN 'DINE_IN'  THEN 'Dine-In'
        WHEN 'DINE-IN'  THEN 'Dine-In'
        ELSE 'Delivery'
    END;

    RETURN public.is_branch_within_opening_hours(p_branch_id, v_fulfillment, COALESCE(p_at, clock_timestamp()));
END;
$$;

REVOKE ALL ON FUNCTION public.is_branch_open_at(UUID, TIMESTAMPTZ, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_branch_open_at(UUID, TIMESTAMPTZ, TEXT) TO anon, authenticated, service_role;

-- Keep legacy 2-arg signature aligned with checkout rules
CREATE OR REPLACE FUNCTION public.is_branch_open_at(
    p_branch_id UUID,
    p_timestamp TIMESTAMPTZ
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT public.is_branch_open_at(p_branch_id, p_timestamp, 'DELIVERY');
$$;

REVOKE ALL ON FUNCTION public.is_branch_open_at(UUID, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_branch_open_at(UUID, TIMESTAMPTZ) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_branch_next_open_at(
    p_branch_id UUID,
    p_at TIMESTAMPTZ DEFAULT clock_timestamp(),
    p_service TEXT DEFAULT 'DELIVERY'
)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_mode public.branch_operational_mode_enum;
    v_paused_until TIMESTAMPTZ;
    v_hours JSONB;
    v_ref_ts TIMESTAMPTZ := COALESCE(p_at, clock_timestamp());
    v_local_ts TIMESTAMP;
    v_today DATE;
    v_clock TIME;
    v_service_type public.branch_service_type_enum;
    v_effective_service public.branch_service_type_enum := NULL;
    v_day_offset INTEGER;
    v_candidate_date DATE;
    v_dow SMALLINT;
    v_open_t TIME;
    v_range TEXT;
BEGIN
    SELECT rb.operational_mode, rb.paused_until, rb.opening_hours
    INTO v_mode, v_paused_until, v_hours
    FROM public.restaurant_branches rb
    WHERE rb.id = p_branch_id;

    IF NOT FOUND OR v_mode = 'CLOSED'::public.branch_operational_mode_enum THEN
        RETURN NULL;
    END IF;

    IF v_mode = 'PAUSED'::public.branch_operational_mode_enum THEN
        IF v_paused_until IS NULL THEN
            RETURN NULL;
        END IF;
        IF v_paused_until > v_ref_ts THEN
            IF public.is_branch_within_opening_hours(
                p_branch_id,
                CASE WHEN upper(trim(COALESCE(p_service, 'DELIVERY'))) IN ('PICKUP', 'TAKEAWAY') THEN 'Takeaway' ELSE 'Delivery' END,
                v_paused_until
            ) THEN
                RETURN v_paused_until;
            END IF;
            v_ref_ts := v_paused_until;
        END IF;
    END IF;

    v_service_type := CASE upper(trim(COALESCE(p_service, 'DELIVERY')))
        WHEN 'PICKUP'   THEN 'PICKUP'::public.branch_service_type_enum
        WHEN 'TAKEAWAY' THEN 'PICKUP'::public.branch_service_type_enum
        WHEN 'DINE_IN'  THEN 'DINE_IN'::public.branch_service_type_enum
        WHEN 'DINE-IN'  THEN 'DINE_IN'::public.branch_service_type_enum
        ELSE 'RESTAURANT_DELIVERY'::public.branch_service_type_enum
    END;

    v_local_ts := v_ref_ts AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_today := v_local_ts::DATE;
    v_clock := v_local_ts::TIME;

    IF EXISTS (
        SELECT 1 FROM public.branch_operating_hours
        WHERE branch_id = p_branch_id AND service_type = v_service_type
    ) THEN
        v_effective_service := v_service_type;
    ELSIF v_service_type <> 'PICKUP'::public.branch_service_type_enum AND EXISTS (
        SELECT 1 FROM public.branch_operating_hours
        WHERE branch_id = p_branch_id AND service_type = 'PICKUP'::public.branch_service_type_enum
    ) THEN
        v_effective_service := 'PICKUP'::public.branch_service_type_enum;
    END IF;

    IF v_effective_service IS NOT NULL THEN
        FOR v_day_offset IN 0..7 LOOP
            v_candidate_date := v_today + v_day_offset;
            v_dow := EXTRACT(DOW FROM v_candidate_date)::SMALLINT;

            SELECT MIN(opens_at)
            INTO v_open_t
            FROM public.branch_operating_hours
            WHERE branch_id = p_branch_id
              AND service_type = v_effective_service
              AND day_of_week = v_dow
              AND is_closed = FALSE
              AND opens_at IS NOT NULL
              AND (v_day_offset > 0 OR opens_at > v_clock);

            IF v_open_t IS NOT NULL THEN
                RETURN (v_candidate_date + v_open_t) AT TIME ZONE 'Africa/Dar_es_Salaam';
            END IF;
        END LOOP;
        RETURN NULL;
    END IF;

    IF v_hours IS NOT NULL AND v_hours <> '{}'::jsonb THEN
        FOR v_day_offset IN 0..7 LOOP
            v_candidate_date := v_today + v_day_offset;
            v_dow := EXTRACT(DOW FROM v_candidate_date)::SMALLINT;
            v_range := CASE WHEN v_dow BETWEEN 1 AND 5 THEN v_hours->>'mon_fri' ELSE v_hours->>'sat_sun' END;

            IF v_range IS NOT NULL AND trim(v_range) <> '' AND lower(trim(v_range)) <> 'closed' AND position('-' IN v_range) > 0 THEN
                BEGIN
                    v_open_t := split_part(v_range, '-', 1)::TIME;
                    IF v_day_offset > 0 OR v_open_t > v_clock THEN
                        RETURN (v_candidate_date + v_open_t) AT TIME ZONE 'Africa/Dar_es_Salaam';
                    END IF;
                EXCEPTION WHEN OTHERS THEN
                    NULL;
                END;
            END IF;
        END LOOP;
    END IF;

    RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.get_branch_next_open_at(UUID, TIMESTAMPTZ, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_branch_next_open_at(UUID, TIMESTAMPTZ, TEXT) TO anon, authenticated, service_role;

-- ============================================================================
-- 4. PERFORMANCE INDEXES FOR BOUNDING-BOX PREFILTER & DISCOVERY FEED
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_branches_active_lat_lng
    ON public.restaurant_branches (latitude, longitude)
    WHERE is_active = TRUE AND latitude IS NOT NULL AND longitude IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_restaurants_public_discovery
    ON public.restaurants (id)
    WHERE is_active = TRUE
      AND is_published = TRUE
      AND is_verified = TRUE
      AND verification_status = 'VERIFIED'
      AND launch_status = 'PUBLISHED'
      AND archived_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_orders_branch_prep_30d
    ON public.orders (branch_id, created_at DESC)
    WHERE accepted_at IS NOT NULL AND ready_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_rest_missed_sys
    ON public.orders (restaurant_id, created_at DESC)
    WHERE status = 'CANCELLED' AND cancellation_source = 'SYSTEM' AND accepted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_orders_branch_noncancel_recent
    ON public.orders (branch_id, created_at DESC)
    WHERE status <> 'CANCELLED';

CREATE INDEX IF NOT EXISTS idx_reviews_rest_published_rating
    ON public.reviews (restaurant_id, rating)
    WHERE visibility_status = 'PUBLISHED';

CREATE INDEX IF NOT EXISTS idx_branch_delivery_pricing_confirmed
    ON public.branch_delivery_pricing (branch_id, max_delivery_distance_meters)
    WHERE configuration_confirmed = TRUE;

-- ============================================================================
-- 5. SERVER-SIDE DISCOVERY FEED: public.get_discovery_feed(...)
--    Safe SECURITY DEFINER returning ONLY public columns, granted to anon & authenticated.
--    One row per branch; bounding-box prefilter + Haversine; honest ETA window;
--    server-side ranking & capped Prompt 30 new-restaurant boost (never above #3);
--    non-deliverable branches strictly in separate FARTHER_AWAY group for DELIVERY.
-- ============================================================================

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
    v_box_radius_m DOUBLE PRECISION := 40000.0; -- 40 km bounding-box prefilter covering greater Dar es Salaam
    v_lat_delta DOUBLE PRECISION := NULL;
    v_lng_delta DOUBLE PRECISION := NULL;
    v_free_days INTEGER := 30;
    v_day_start TIMESTAMPTZ;
    v_day_end TIMESTAMPTZ;
BEGIN
    -- Parse cursor safely as non-negative integer offset
    IF p_cursor IS NOT NULL AND trim(p_cursor) ~ '^[0-9]+$' THEN
        v_offset := LEAST(trim(p_cursor)::INTEGER, 10000);
    END IF;

    -- Parse filters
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

    v_day_start := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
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
          AND (
              v_service <> 'PICKUP'
              OR b.pickup_enabled = TRUE
          )
          AND (
              v_service <> 'DELIVERY'
              OR b.delivery_enabled = TRUE
              OR b.pickup_enabled = TRUE
          )
          AND (
              p_lat IS NULL OR p_lng IS NULL
              OR (
                  b.latitude IS NOT NULL
                  AND b.longitude IS NOT NULL
                  AND b.latitude BETWEEN (p_lat - v_lat_delta) AND (p_lat + v_lat_delta)
                  AND b.longitude BETWEEN (p_lng - v_lng_delta) AND (p_lng + v_lng_delta)
              )
          )
          AND (
              NOT v_verified_kitchen_only
              OR COALESCE(r.kitchen_verified, FALSE) = TRUE
          )
    ),
    candidate_ids AS MATERIALIZED (
        SELECT DISTINCT bb.branch_id, bb.restaurant_id FROM bbox_branches bb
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
            -- Deliverable check: confirmed branch_delivery_pricing radius OR supported zone ward
            (
                bb.delivery_enabled = TRUE
                AND (
                    (
                        bdp.branch_id IS NOT NULL
                        AND bdp.configuration_confirmed = TRUE
                        AND (
                            bb.distance_m IS NULL
                            OR bb.distance_m <= bdp.max_delivery_distance_meters
                        )
                    )
                    OR (bzm.branch_id IS NOT NULL)
                )
            ) AS can_deliver,
            -- "From" delivery fee using straight-line distance * 1.3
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
            -- Typical prep + travel (18 km/h = 300 m/min for delivery; 0 for pickup), 10-minute window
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
            public.is_branch_open_at(bb.branch_id, v_now, v_service) AS open_now,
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
            rs.pub_avg_rating AS raw_avg_rating,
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
            bb.dine_in_enabled,
            bb.tags,
            bb.specialist_category
        FROM bbox_branches bb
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
            CASE
                WHEN NOT e.open_now THEN public.get_branch_next_open_at(e.branch_id, v_now, v_service)
                ELSE NULL
            END AS next_open_at,
            CASE
                WHEN v_service = 'DELIVERY' AND NOT e.can_deliver THEN 'FARTHER_AWAY'
                ELSE 'PRIMARY'
            END AS result_group,
            CASE
                WHEN v_service = 'DELIVERY' AND NOT e.can_deliver THEN 1
                ELSE 0
            END AS group_rank,
            -- Base RECOMMENDED score (distance largest weight 0..60, quality 0..33)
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
                    -- Enforce Prompt 30 cap: boosted new restaurant is never lifted above position 3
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
        p.next_open_at,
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

REVOKE ALL ON FUNCTION public.get_discovery_feed(DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, JSONB, TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_discovery_feed(DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, JSONB, TEXT, INTEGER) TO anon, authenticated, service_role;

-- ============================================================================
-- 6. SERVER-SIDE HOME FEED: public.get_home_feed(p_lat, p_lng, p_service)
--    Returns:
--      - new_near_you (up to 8, open & serviceable, deduplicated by restaurant)
--      - popular_dishes (up to 10, max 2 per restaurant, open & serviceable & in stock,
--        ranked by 14d orders, rating, and distance; zero duplicates)
--      - restaurants (first page PRIMARY from get_discovery_feed)
--      - farther_away (FARTHER_AWAY group from get_discovery_feed for DELIVERY)
-- ============================================================================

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
    WITH feed_page AS MATERIALIZED (
        SELECT *
        FROM public.get_discovery_feed(p_lat, p_lng, v_service, 'RECOMMENDED', '{}'::jsonb, NULL, 20)
    ),
    open_serviceable_pool AS MATERIALIZED (
        SELECT *
        FROM public.get_discovery_feed(p_lat, p_lng, v_service, 'NEAREST', jsonb_build_object('open_now', TRUE), NULL, 40) f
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
        JOIN public.menu_items mi ON mi.restaurant_id = osp.restaurant_id
        LEFT JOIN public.branch_menu_items bmi
               ON bmi.branch_id = osp.branch_id
              AND bmi.menu_item_id = mi.id
        LEFT JOIN dish_orders_14d d14
               ON d14.menu_item_id = mi.id
              AND d14.branch_id = osp.branch_id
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
                    'orders_14d', td.orders_14d
                )
                ORDER BY td.dish_score DESC, td.orders_14d DESC, td.menu_item_id ASC
             ) FROM top_dishes td),
            '[]'::jsonb
        ),
        (SELECT fp.next_cursor FROM feed_page fp WHERE fp.next_cursor IS NOT NULL LIMIT 1)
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
