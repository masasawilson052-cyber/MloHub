-- ============================================================================
-- P10-7: Merchant Growth, Kitchen Trust ("Jiko Letu"), Prep-Time Median ETA,
--        Sponsored Listings ("Imedhaminiwa"), Merchant Self-Sign-Up,
--        and Restaurant Growth Dashboard
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Kitchen Trust ("Jiko Letu")
-- ----------------------------------------------------------------------------
ALTER TABLE public.restaurants
    ADD COLUMN IF NOT EXISTS last_visited_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS hygiene_checked_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS tumetembelea_verified BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.kitchen_photos (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id      VARCHAR(80) NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
    photo_url          TEXT NOT NULL,
    caption_en         TEXT,
    caption_sw         TEXT,
    moderation_status  VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                           CHECK (moderation_status IN ('PENDING', 'APPROVED', 'REJECTED')),
    moderated_by       UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    moderated_at       TIMESTAMPTZ,
    rejection_reason   TEXT,
    created_by         UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_kitchen_photos_rest_status
    ON public.kitchen_photos(restaurant_id, moderation_status, created_at DESC);

ALTER TABLE public.kitchen_photos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS kitchen_photos_select_public_or_member ON public.kitchen_photos;
CREATE POLICY kitchen_photos_select_public_or_member ON public.kitchen_photos
    FOR SELECT TO anon, authenticated
    USING (
        public.is_admin(auth.uid())
        OR public.is_restaurant_member(auth.uid(), restaurant_id)
        OR (
            moderation_status = 'APPROVED'
            AND EXISTS (
                SELECT 1 FROM public.restaurants r
                WHERE r.id = kitchen_photos.restaurant_id
                  AND r.is_published = TRUE
                  AND r.is_active = TRUE
                  AND r.verification_status = 'VERIFIED'
            )
        )
    );

CREATE OR REPLACE FUNCTION public.submit_kitchen_photo_secure(
    p_restaurant_id  VARCHAR(80),
    p_photo_url      TEXT,
    p_caption_en     TEXT DEFAULT NULL,
    p_caption_sw     TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_count INTEGER := 0;
    v_photo_id UUID;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized';
    END IF;
    IF NOT (public.is_restaurant_member(v_user_id, p_restaurant_id) OR public.is_admin(v_user_id)) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
    END IF;
    IF length(trim(COALESCE(p_photo_url, ''))) < 5 THEN
        RAISE EXCEPTION '400 INVALID_PHOTO_URL';
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_count
    FROM public.kitchen_photos
    WHERE restaurant_id = p_restaurant_id
      AND moderation_status <> 'REJECTED';

    IF v_count >= 6 THEN
        RAISE EXCEPTION '400 MAX_KITCHEN_PHOTOS_REACHED: Maximum 6 kitchen photos allowed.';
    END IF;

    INSERT INTO public.kitchen_photos (
        restaurant_id, photo_url, caption_en, caption_sw, moderation_status, created_by
    ) VALUES (
        p_restaurant_id, trim(p_photo_url), p_caption_en, p_caption_sw, 'PENDING', v_user_id
    ) RETURNING id INTO v_photo_id;

    RETURN jsonb_build_object('success', TRUE, 'photo_id', v_photo_id, 'moderation_status', 'PENDING');
END;
$$;

REVOKE ALL ON FUNCTION public.submit_kitchen_photo_secure(VARCHAR, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_kitchen_photo_secure(VARCHAR, TEXT, TEXT, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_moderate_kitchen_photo_secure(
    p_photo_id UUID,
    p_approved BOOLEAN,
    p_reason   TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_status VARCHAR(20) := CASE WHEN COALESCE(p_approved, FALSE) THEN 'APPROVED' ELSE 'REJECTED' END;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized';
    END IF;
    IF NOT (public.has_admin_permission('moderation.act')) THEN
        RAISE EXCEPTION '403 Forbidden: Moderation permission required.';
    END IF;

    UPDATE public.kitchen_photos
    SET moderation_status = v_status,
        moderated_by = v_actor,
        moderated_at = clock_timestamp(),
        rejection_reason = CASE WHEN v_status = 'REJECTED' THEN p_reason ELSE NULL END
    WHERE id = p_photo_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 KITCHEN_PHOTO_NOT_FOUND';
    END IF;

    RETURN jsonb_build_object('success', TRUE, 'photo_id', p_photo_id, 'moderation_status', v_status);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_moderate_kitchen_photo_secure(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_moderate_kitchen_photo_secure(UUID, BOOLEAN, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_record_kitchen_visit_secure(
    p_restaurant_id      VARCHAR(80),
    p_visited_at         TIMESTAMPTZ DEFAULT clock_timestamp(),
    p_hygiene_checked_at TIMESTAMPTZ DEFAULT clock_timestamp()
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized';
    END IF;
    IF NOT (public.has_admin_permission('restaurants.approve')) THEN
        RAISE EXCEPTION '403 Forbidden: Admin permission required.';
    END IF;

    UPDATE public.restaurants
    SET tumetembelea_verified = TRUE,
        last_visited_at = COALESCE(p_visited_at, clock_timestamp()),
        hygiene_checked_at = COALESCE(p_hygiene_checked_at, clock_timestamp()),
        updated_at = clock_timestamp()
    WHERE id = p_restaurant_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 RESTAURANT_NOT_FOUND';
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'restaurant_id', p_restaurant_id,
        'badge', 'Tumetembelea',
        'last_visited_at', COALESCE(p_visited_at, clock_timestamp()),
        'hygiene_checked_at', COALESCE(p_hygiene_checked_at, clock_timestamp())
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_record_kitchen_visit_secure(VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_kitchen_visit_secure(VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_public_kitchen_trust(
    p_restaurant_id VARCHAR(80)
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rest RECORD;
    v_photos JSONB := '[]'::jsonb;
BEGIN
    SELECT id, tumetembelea_verified, last_visited_at, hygiene_checked_at
    INTO v_rest
    FROM public.restaurants
    WHERE id = p_restaurant_id
      AND is_published = TRUE
      AND is_active = TRUE
      AND verification_status = 'VERIFIED'
      AND archived_at IS NULL;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('found', FALSE, 'photos', '[]'::jsonb);
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', kp.id,
            'photo_url', kp.photo_url,
            'caption_en', kp.caption_en,
            'caption_sw', kp.caption_sw
        ) ORDER BY kp.created_at DESC
    ), '[]'::jsonb)
    INTO v_photos
    FROM (
        SELECT id, photo_url, caption_en, caption_sw, created_at
        FROM public.kitchen_photos
        WHERE restaurant_id = p_restaurant_id
          AND moderation_status = 'APPROVED'
        ORDER BY created_at DESC
        LIMIT 6
    ) kp;

    RETURN jsonb_build_object(
        'found', TRUE,
        'restaurant_id', v_rest.id,
        'tumetembelea_verified', v_rest.tumetembelea_verified,
        'badge_label', CASE WHEN v_rest.tumetembelea_verified THEN 'Tumetembelea' ELSE NULL END,
        'last_visited_at', v_rest.last_visited_at,
        'hygiene_checked_at', v_rest.hygiene_checked_at,
        'photos', v_photos
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_kitchen_trust(VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_kitchen_trust(VARCHAR) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. Prep-Time Score & Median ETA (30-day accepted_at -> ready_at)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_restaurant_prep_eta(
    p_restaurant_id  VARCHAR(80),
    p_travel_minutes INTEGER DEFAULT 15
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_median_prep INTEGER;
    v_sample_count INTEGER := 0;
    v_on_time_count INTEGER := 0;
    v_travel INTEGER := GREATEST(0, COALESCE(p_travel_minutes, 15));
    v_on_time_score NUMERIC := 90;
BEGIN
    SELECT
        COUNT(*)::INTEGER,
        ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (
            ORDER BY EXTRACT(EPOCH FROM (o.ready_at - o.accepted_at)) / 60.0
        ))::INTEGER,
        COUNT(*) FILTER (
            WHERE (EXTRACT(EPOCH FROM (o.ready_at - o.accepted_at)) / 60.0) <= COALESCE(o.estimated_prep_minutes, 25)
        )::INTEGER
    INTO v_sample_count, v_median_prep, v_on_time_count
    FROM public.orders o
    WHERE o.restaurant_id = p_restaurant_id
      AND o.accepted_at IS NOT NULL
      AND o.ready_at IS NOT NULL
      AND o.ready_at >= o.accepted_at
      AND o.created_at >= clock_timestamp() - INTERVAL '30 days'
      AND o.status <> 'CANCELLED'::public.order_status_enum
      AND COALESCE(o.is_test_order, FALSE) = FALSE;

    v_median_prep := GREATEST(5, COALESCE(v_median_prep, 20));
    IF v_sample_count > 0 THEN
        v_on_time_score := ROUND((v_on_time_count::NUMERIC * 100.0) / v_sample_count, 1);
    END IF;

    RETURN jsonb_build_object(
        'restaurant_id', p_restaurant_id,
        'median_prep_minutes', v_median_prep,
        'travel_minutes', v_travel,
        'eta_minutes', v_median_prep + v_travel,
        'sample_count', v_sample_count,
        'on_time_score', v_on_time_score
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_restaurant_prep_eta(VARCHAR, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_restaurant_prep_eta(VARCHAR, INTEGER) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. Sponsored Listings (sponsored_slots)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sponsored_slots (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id         VARCHAR(80) NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
    zone_name             VARCHAR(120) NOT NULL,
    week_start            DATE NOT NULL,
    price_tzs             INTEGER NOT NULL CHECK (price_tzs > 0),
    status                VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                              CHECK (status IN ('ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED')),
    billed_against_payout BOOLEAN NOT NULL DEFAULT TRUE,
    created_by            UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (restaurant_id, zone_name, week_start)
);

ALTER TABLE public.sponsored_slots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sponsored_slots_select_public_or_member ON public.sponsored_slots;
CREATE POLICY sponsored_slots_select_public_or_member ON public.sponsored_slots
    FOR SELECT TO anon, authenticated
    USING (
        public.is_admin(auth.uid())
        OR public.is_restaurant_member(auth.uid(), restaurant_id)
        OR (
            status = 'ACTIVE'
            AND EXISTS (
                SELECT 1 FROM public.restaurants r
                WHERE r.id = sponsored_slots.restaurant_id
                  AND r.is_published = TRUE
                  AND r.is_active = TRUE
                  AND r.verification_status = 'VERIFIED'
            )
        )
    );

CREATE OR REPLACE FUNCTION public.purchase_sponsored_slot_secure(
    p_restaurant_id VARCHAR(80),
    p_zone_name     VARCHAR(120),
    p_week_start    DATE,
    p_price_tzs     INTEGER DEFAULT 25000
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_rating NUMERIC := 0;
    v_total_orders INTEGER := 0;
    v_accepted_orders INTEGER := 0;
    v_acceptance_pct NUMERIC := 0;
    v_slot_id UUID;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized';
    END IF;
    -- Paid placement is billed against payouts, so only the owner or a manager may buy it.
    IF NOT EXISTS (
        SELECT 1 FROM public.restaurant_members rm
        WHERE rm.restaurant_id = p_restaurant_id
          AND rm.user_id = v_user_id
          AND rm.is_active = TRUE
          AND rm.role::TEXT IN ('OWNER', 'MANAGER')
    ) THEN
        RAISE EXCEPTION '403 Forbidden: Owner or manager required to buy sponsored slots.';
    END IF;

    SELECT COALESCE(rating, 0) INTO v_rating
    FROM public.restaurants
    WHERE id = p_restaurant_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 RESTAURANT_NOT_FOUND';
    END IF;

    SELECT
        COUNT(*)::INTEGER,
        COUNT(*) FILTER (WHERE accepted_at IS NOT NULL OR status IN ('ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED'))::INTEGER
    INTO v_total_orders, v_accepted_orders
    FROM public.orders
    WHERE restaurant_id = p_restaurant_id
      AND created_at >= clock_timestamp() - INTERVAL '30 days'
      AND COALESCE(is_test_order, FALSE) = FALSE;

    IF v_total_orders > 0 THEN
        v_acceptance_pct := (v_accepted_orders::NUMERIC * 100.0) / v_total_orders;
    END IF;

    IF v_rating < 4.0 OR v_acceptance_pct <= 85.0 THEN
        RAISE EXCEPTION '403 SPONSORED_ELIGIBILITY_NOT_MET: Acceptance (>85%%) and rating (>=4.0) required (got acceptance=% pct, rating=%).',
            ROUND(v_acceptance_pct, 1), ROUND(v_rating, 2);
    END IF;

    INSERT INTO public.sponsored_slots (
        restaurant_id, zone_name, week_start, price_tzs, status, billed_against_payout, created_by
    ) VALUES (
        p_restaurant_id, trim(p_zone_name), p_week_start, GREATEST(1000, COALESCE(p_price_tzs, 25000)),
        'ACTIVE', TRUE, v_user_id
    )
    ON CONFLICT (restaurant_id, zone_name, week_start) DO UPDATE
        SET price_tzs = EXCLUDED.price_tzs,
            status = 'ACTIVE'
    RETURNING id INTO v_slot_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'slot_id', v_slot_id,
        'label', 'Imedhaminiwa',
        'billed_against_payout', TRUE,
        'acceptance_pct', ROUND(v_acceptance_pct, 1),
        'rating', v_rating
    );
END;
$$;

REVOKE ALL ON FUNCTION public.purchase_sponsored_slot_secure(VARCHAR, VARCHAR, DATE, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.purchase_sponsored_slot_secure(VARCHAR, VARCHAR, DATE, INTEGER) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_public_sponsored_slots(
    p_zone_name VARCHAR(120) DEFAULT NULL,
    p_limit     INTEGER DEFAULT 2
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 2), 1), 2);
    v_rows JSONB := '[]'::jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'slot_id', sub.id,
            'restaurant_id', sub.restaurant_id,
            'restaurant_name', sub.restaurant_name,
            'zone_name', sub.zone_name,
            'week_start', sub.week_start,
            'label', 'Imedhaminiwa'
        )
    ), '[]'::jsonb)
    INTO v_rows
    FROM (
        SELECT s.id, s.restaurant_id, r.name AS restaurant_name, s.zone_name, s.week_start
        FROM public.sponsored_slots s
        JOIN public.restaurants r ON r.id = s.restaurant_id
        WHERE s.status = 'ACTIVE'
          AND r.is_published = TRUE
          AND r.is_active = TRUE
          AND r.verification_status = 'VERIFIED'
          AND r.archived_at IS NULL
          AND (p_zone_name IS NULL OR lower(s.zone_name) = lower(trim(p_zone_name)))
        ORDER BY s.created_at DESC
        LIMIT v_limit
    ) sub;

    RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_sponsored_slots(VARCHAR, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_sponsored_slots(VARCHAR, INTEGER) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. Merchant Self-Sign-Up Extensions (TIN, licence, owner ID, pin, menu photos)
-- ----------------------------------------------------------------------------
ALTER TABLE public.restaurant_applications
    ADD COLUMN IF NOT EXISTS business_license_photo_url TEXT,
    ADD COLUMN IF NOT EXISTS owner_id_photo_url TEXT,
    ADD COLUMN IF NOT EXISTS owner_id_verified BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS menu_photo_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS applicant_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS restaurant_id VARCHAR(80) REFERENCES public.restaurants(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.submit_merchant_application_secure(
    p_business_name              VARCHAR(150),
    p_owner_name                 VARCHAR(120),
    p_owner_phone                VARCHAR(30),
    p_cuisine_type               VARCHAR(100),
    p_neighborhood               VARCHAR(100),
    p_address                    VARCHAR(255),
    p_tin_number                 VARCHAR(50),
    p_business_license_photo_url TEXT,
    p_owner_id_photo_url         TEXT,
    p_latitude                   DOUBLE PRECISION,
    p_longitude                  DOUBLE PRECISION,
    p_menu_photo_urls            JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_app_id VARCHAR(80);
    v_rest_id VARCHAR(80);
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized';
    END IF;
    IF length(trim(COALESCE(p_tin_number, ''))) < 3 OR length(trim(COALESCE(p_business_license_photo_url, ''))) < 5 THEN
        RAISE EXCEPTION '400 TIN_AND_LICENSE_REQUIRED';
    END IF;

    -- One open application per person, so the signup cannot be used to create piles of restaurants.
    IF EXISTS (
        SELECT 1 FROM public.restaurant_applications a
        WHERE a.applicant_user_id = v_user_id
          AND a.status IN ('DRAFT', 'PENDING', 'SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED')
    ) THEN
        RAISE EXCEPTION '409 APPLICATION_ALREADY_OPEN';
    END IF;

    v_rest_id := 'rest_app_' || substr(md5(random()::text || clock_timestamp()::text), 1, 12);
    INSERT INTO public.restaurants (
        id, name, slug, cuisine, address, neighborhood, owner_id,
        is_open, is_published, is_verified, is_active, verification_status, launch_status
    ) VALUES (
        v_rest_id, trim(p_business_name), lower(regexp_replace(trim(p_business_name), '[^a-zA-Z0-9]+', '-', 'g')) || '-' || substr(md5(random()::text), 1, 4),
        trim(p_cuisine_type), trim(p_address), trim(p_neighborhood), v_user_id,
        FALSE, FALSE, FALSE, FALSE, 'PENDING_VERIFICATION', 'SETUP_REQUIRED'
    );

    INSERT INTO public.restaurant_applications (
        business_name, owner_name, owner_phone, cuisine_type, neighborhood, address,
        has_tin_or_license, tin_number, status,
        business_license_photo_url, owner_id_photo_url, owner_id_verified,
        latitude, longitude, menu_photo_urls, applicant_user_id, restaurant_id
    ) VALUES (
        trim(p_business_name), trim(p_owner_name), trim(p_owner_phone), trim(p_cuisine_type),
        trim(p_neighborhood), trim(p_address),
        TRUE, trim(p_tin_number), 'PENDING',
        trim(p_business_license_photo_url), trim(p_owner_id_photo_url), FALSE,
        p_latitude, p_longitude, COALESCE(p_menu_photo_urls, '[]'::jsonb), v_user_id, v_rest_id
    ) RETURNING id INTO v_app_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'application_id', v_app_id,
        'restaurant_id', v_rest_id,
        'status', 'PENDING'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_merchant_application_secure(VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_merchant_application_secure(VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, JSONB) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_review_merchant_application_secure(
    p_application_id   VARCHAR(80),
    p_approved         BOOLEAN,
    p_owner_id_checked BOOLEAN DEFAULT TRUE,
    p_notes            TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_app RECORD;
    v_status VARCHAR(30) := CASE WHEN COALESCE(p_approved, FALSE) THEN 'APPROVED' ELSE 'REJECTED' END;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized';
    END IF;
    IF NOT (public.has_admin_permission('restaurants.approve')) THEN
        RAISE EXCEPTION '403 Forbidden: restaurants.approve required.';
    END IF;

    SELECT * INTO v_app FROM public.restaurant_applications WHERE id = p_application_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 APPLICATION_NOT_FOUND';
    END IF;

    IF v_status = 'APPROVED' AND COALESCE(p_owner_id_checked, FALSE) IS NOT TRUE THEN
        RAISE EXCEPTION '400 OWNER_ID_CHECK_REQUIRED';
    END IF;

    UPDATE public.restaurant_applications
    SET status = v_status,
        owner_id_verified = COALESCE(p_owner_id_checked, FALSE),
        notes = COALESCE(p_notes, notes),
        reviewed_by = v_actor,
        updated_at = clock_timestamp()
    WHERE id = p_application_id;

    IF v_app.restaurant_id IS NOT NULL AND v_status = 'APPROVED' THEN
        -- Approval verifies the business only. Going live still goes through the normal launch
        -- review (menu, prices, Merchant Agreement acceptance) in approve_restaurant_launch.
        UPDATE public.restaurants
        SET is_verified = TRUE,
            verification_status = 'VERIFIED',
            is_active = TRUE,
            launch_status = 'SETUP_IN_PROGRESS',
            updated_at = clock_timestamp()
        WHERE id = v_app.restaurant_id;

        INSERT INTO public.restaurant_members (restaurant_id, user_id, role, status, is_active)
        SELECT v_app.restaurant_id, r.owner_id, 'OWNER', 'ACTIVE', TRUE
        FROM public.restaurants r
        WHERE r.id = v_app.restaurant_id AND r.owner_id IS NOT NULL
        ON CONFLICT DO NOTHING;
    END IF;

    RETURN jsonb_build_object('success', TRUE, 'application_id', p_application_id, 'status', v_status);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_review_merchant_application_secure(VARCHAR, BOOLEAN, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_merchant_application_secure(VARCHAR, BOOLEAN, BOOLEAN, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. Restaurant Growth Dashboard (with Swahili tips)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_restaurant_growth_dashboard_secure(
    p_restaurant_id VARCHAR(80),
    p_days          INTEGER DEFAULT 30
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_days INTEGER := GREATEST(1, LEAST(COALESCE(p_days, 30), 90));
    v_since TIMESTAMPTZ := clock_timestamp() - make_interval(days => v_days);
    v_views BIGINT := 0;
    v_menu_views BIGINT := 0;
    v_orders BIGINT := 0;
    v_repeat_customers BIGINT := 0;
    v_conversion_pct NUMERIC := 0;
    v_prep JSONB;
    v_tips_sw JSONB := '[]'::jsonb;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized';
    END IF;
    IF NOT (public.is_restaurant_member(v_user_id, p_restaurant_id) OR public.is_admin(v_user_id)) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
    END IF;

    SELECT
        COUNT(*) FILTER (WHERE event_name IN ('restaurant_view', 'restaurant_open'))::BIGINT,
        COUNT(*) FILTER (WHERE event_name IN ('menu_view', 'dish_view'))::BIGINT
    INTO v_views, v_menu_views
    FROM public.analytics_events
    WHERE occurred_at >= v_since
      AND props->>'restaurant_id' = p_restaurant_id;

    SELECT COUNT(*)::BIGINT
    INTO v_orders
    FROM public.orders
    WHERE restaurant_id = p_restaurant_id
      AND created_at >= v_since
      AND status <> 'CANCELLED'::public.order_status_enum
      AND COALESCE(is_test_order, FALSE) = FALSE;

    SELECT COUNT(*)::BIGINT
    INTO v_repeat_customers
    FROM (
        SELECT user_id
        FROM public.orders
        WHERE restaurant_id = p_restaurant_id
          AND status = 'COMPLETED'::public.order_status_enum
          AND COALESCE(is_test_order, FALSE) = FALSE
        GROUP BY user_id
        HAVING COUNT(*) >= 2
    ) rc;

    IF v_views > 0 THEN
        v_conversion_pct := ROUND((v_orders::NUMERIC * 100.0) / v_views, 2);
    END IF;

    v_prep := public.get_public_restaurant_prep_eta(p_restaurant_id, 15);

    v_tips_sw := jsonb_build_array(
        'Weka picha halisi za jiko lako (Jiko Letu) ili kuongeza imani ya wateja.',
        'Kamilisha maandalizi ndani ya muda uliokubaliwa ili kupanda juu kwenye matokeo ya utafutaji.',
        'Ongeza Mlo wa Bei Nafuu chini ya TZS 6,000 kuvutia wateja wapya wa mchana.'
    );

    RETURN jsonb_build_object(
        'restaurant_id', p_restaurant_id,
        'days', v_days,
        'views', v_views,
        'menu_views', v_menu_views,
        'orders_count', v_orders,
        'conversion_pct', v_conversion_pct,
        'repeat_customers', v_repeat_customers,
        'prep_score', v_prep,
        'tips_sw', v_tips_sw
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_restaurant_growth_dashboard_secure(VARCHAR, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_restaurant_growth_dashboard_secure(VARCHAR, INTEGER) TO authenticated, service_role;
