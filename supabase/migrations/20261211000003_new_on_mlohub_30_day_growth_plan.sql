-- Migration: 20261211000003_new_on_mlohub_30_day_growth_plan.sql
-- Description:
--   Prompt 30: 'New on MloHub' 30-day growth plan.
--   1. Protects restaurants.launched_at so clients can never extend the 30-day window;
--      ensures approve_restaurant_launch sets launched_at = COALESCE(launched_at, NOW()).
--   2. Server helpers:
--        - is_restaurant_new_on_mlohub(p_launched_at, p_now)
--        - is_restaurant_eligible_for_new_boost(p_restaurant_id, p_now)
--        - get_public_new_restaurant_badges(p_restaurant_ids)
--   3. Customer discovery RPCs:
--        - get_new_restaurants_near_you(p_lat, p_lng, p_limit) (open now, not paused, ordered by distance)
--        - get_ranked_restaurants_with_new_boost(p_lat, p_lng, p_limit) (small boost capped never above position 3,
--          removed early if rating < 3.8 after 5 reviews OR >= 2 missed orders in a day)
--   4. Restaurant portal RPCs:
--        - get_restaurant_growth_tasks(p_restaurant_id) (7 server-computed tasks + first-order state)
--        - mark_restaurant_shop_link_shared_secure(p_restaurant_id)
--   5. First paid order trigger -> push 'Oda yako ya kwanza imefika!' via notification_event_outbox
--      with dedupe_key = 'first_order:' || restaurant_id.
--   6. Day 7, 14, 25 milestone push job (send_new_restaurant_milestone_pushes) + daily pg_cron
--      via notification_event_outbox with dedupe_key per restaurant and day number.
--   7. Admin cohort RPC: get_admin_new_restaurants_cohort(p_max_days).

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. SCHEMA COLUMNS & IMMUTABLE launched_at GUARD
-- ----------------------------------------------------------------------------
ALTER TABLE public.restaurants
    ADD COLUMN IF NOT EXISTS launched_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS shop_link_shared_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.protect_restaurant_launched_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.is_admin(auth.uid()) THEN
        IF NEW.launched_at IS DISTINCT FROM OLD.launched_at THEN
            NEW.launched_at := OLD.launched_at;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_restaurant_launched_at ON public.restaurants;
CREATE TRIGGER trg_protect_restaurant_launched_at
    BEFORE UPDATE ON public.restaurants
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_restaurant_launched_at();

-- Ensure Gate B launch approval stamps launched_at once (never overwritten on republish)
CREATE OR REPLACE FUNCTION public.approve_restaurant_launch(
    p_restaurant_id VARCHAR(80),
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_rest RECORD;
    v_readiness JSONB;
    v_now TIMESTAMPTZ := NOW();
BEGIN
    PERFORM public.require_admin_aal2();

    IF NOT public.is_admin(auth.uid()) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    LOCK TABLE public.restaurant_branches, public.branch_operating_hours, public.menu_items,
      public.branch_delivery_pricing, public.restaurant_verification_documents,
      public.merchant_payout_destinations, public.merchant_payout_destination_secrets IN SHARE MODE;

    SELECT * INTO v_rest FROM public.restaurants WHERE id = p_restaurant_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % not found.', p_restaurant_id;
    END IF;

    IF v_rest.owner_id = auth.uid() THEN
        RAISE EXCEPTION '403 Forbidden: An administrator cannot approve launch for their own restaurant.';
    END IF;

    IF v_rest.launch_status IS DISTINCT FROM 'GO_LIVE_REVIEW'
       OR v_rest.verification_status = 'SUSPENDED'
       OR v_rest.archived_at IS NOT NULL THEN
        RAISE EXCEPTION 'Restaurant must be in GO_LIVE_REVIEW and not suspended or archived';
    END IF;

    v_readiness := public.get_restaurant_launch_readiness(p_restaurant_id);
    IF (v_readiness->>'can_submit_for_review')::BOOLEAN IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION 'Launch readiness failed: %', v_readiness->'missing_requirements';
    END IF;

    IF (v_readiness->>'has_verified_payout_destination')::BOOLEAN IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION '400 Bad Request: Payout account name must be verified to match owner or business before launch approval.';
    END IF;

    UPDATE public.restaurants
    SET is_verified = TRUE,
        verification_status = 'VERIFIED',
        launch_status = 'PUBLISHED',
        is_published = TRUE,
        is_active = TRUE,
        is_open = FALSE,
        launched_at = COALESCE(launched_at, v_now),
        updated_at = v_now
    WHERE id = p_restaurant_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        auth.uid(),
        'APPROVE_RESTAURANT_LAUNCH',
        'RESTAURANT',
        p_restaurant_id,
        jsonb_build_object(
            'notes', p_notes,
            'approved_by', auth.uid(),
            'launch_status', 'PUBLISHED',
            'launched_at', COALESCE(v_rest.launched_at, v_now)
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'restaurant_id', p_restaurant_id,
        'launch_status', 'PUBLISHED',
        'is_published', TRUE,
        'is_open', FALSE,
        'launched_at', COALESCE(v_rest.launched_at, v_now)
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.approve_restaurant_launch(VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_restaurant_launch(VARCHAR, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. SERVER-AUTHORITATIVE NEW BADGE & BOOST ELIGIBILITY HELPERS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_restaurant_new_on_mlohub(
    p_launched_at TIMESTAMPTZ,
    p_now TIMESTAMPTZ DEFAULT NOW()
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_free_days INTEGER := 30;
BEGIN
    IF p_launched_at IS NULL THEN
        RETURN FALSE;
    END IF;

    SELECT COALESCE(new_restaurant_free_days, 30)
    INTO v_free_days
    FROM public.platform_financial_settings
    WHERE id = TRUE;

    v_free_days := GREATEST(1, COALESCE(v_free_days, 30));

    RETURN p_now >= p_launched_at
       AND p_now < (p_launched_at + make_interval(days => v_free_days));
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_restaurant_new_on_mlohub(TIMESTAMPTZ, TIMESTAMPTZ) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_restaurant_eligible_for_new_boost(
    p_restaurant_id VARCHAR(80),
    p_now TIMESTAMPTZ DEFAULT NOW()
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_launched_at TIMESTAMPTZ;
    v_review_count INTEGER := 0;
    v_avg_rating NUMERIC := 5.0;
    v_missed_today INTEGER := 0;
    v_day_start TIMESTAMPTZ;
    v_day_end TIMESTAMPTZ;
BEGIN
    SELECT launched_at INTO v_launched_at
    FROM public.restaurants
    WHERE id = p_restaurant_id
      AND is_active = TRUE
      AND is_published = TRUE
      AND is_verified = TRUE
      AND verification_status = 'VERIFIED'
      AND archived_at IS NULL;

    IF NOT FOUND OR NOT public.is_restaurant_new_on_mlohub(v_launched_at, p_now) THEN
        RETURN FALSE;
    END IF;

    -- Remove boost early if rating < 3.8 after at least 5 published reviews
    SELECT COUNT(*)::INTEGER, COALESCE(AVG(rating)::NUMERIC, 5.0)
    INTO v_review_count, v_avg_rating
    FROM public.reviews
    WHERE restaurant_id = p_restaurant_id
      AND visibility_status = 'PUBLISHED';

    IF v_review_count >= 5 AND v_avg_rating < 3.8 THEN
        RETURN FALSE;
    END IF;

    -- Remove boost early if 2 or more missed orders in a single day (Africa/Dar_es_Salaam)
    v_day_start := date_trunc('day', p_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_day_end := v_day_start + INTERVAL '1 day';

    SELECT COUNT(*)::INTEGER
    INTO v_missed_today
    FROM public.orders o
    WHERE o.restaurant_id = p_restaurant_id
      AND o.status = 'CANCELLED'::public.order_status_enum
      AND o.cancellation_source = 'SYSTEM'
      AND o.accepted_at IS NULL
      AND o.accept_by_at IS NOT NULL
      AND o.created_at >= v_day_start
      AND o.created_at < v_day_end;

    IF v_missed_today >= 2 THEN
        RETURN FALSE;
    END IF;

    RETURN TRUE;
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_restaurant_eligible_for_new_boost(VARCHAR, TIMESTAMPTZ) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_public_new_restaurant_badges(
    p_restaurant_ids VARCHAR(80)[] DEFAULT NULL
)
RETURNS TABLE (
    restaurant_id VARCHAR(80),
    is_new BOOLEAN,
    days_since_launch INTEGER,
    boost_eligible BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := NOW();
BEGIN
    RETURN QUERY
    SELECT
        r.id::VARCHAR(80) AS restaurant_id,
        public.is_restaurant_new_on_mlohub(r.launched_at, v_now) AS is_new,
        CASE
            WHEN r.launched_at IS NULL THEN NULL
            ELSE GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_now - r.launched_at)) / 86400.0))::INTEGER
        END AS days_since_launch,
        public.is_restaurant_eligible_for_new_boost(r.id, v_now) AS boost_eligible
    FROM public.restaurants r
    WHERE r.is_active = TRUE
      AND r.is_published = TRUE
      AND r.is_verified = TRUE
      AND r.verification_status = 'VERIFIED'
      AND r.archived_at IS NULL
      AND (p_restaurant_ids IS NULL OR r.id = ANY(p_restaurant_ids));
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_new_restaurant_badges(VARCHAR[]) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. CUSTOMER DISCOVERY: 'NEW NEAR YOU' + CAPPED RANKING BOOST (NEVER ABOVE #3)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_new_restaurants_near_you(
    p_lat DOUBLE PRECISION DEFAULT NULL,
    p_lng DOUBLE PRECISION DEFAULT NULL,
    p_limit INTEGER DEFAULT 12
)
RETURNS TABLE (
    restaurant_id VARCHAR(80),
    restaurant_name TEXT,
    slug TEXT,
    cuisine TEXT,
    neighborhood TEXT,
    logo_url TEXT,
    cover_image_url TEXT,
    cover_card_url TEXT,
    rating NUMERIC,
    reviews_count INTEGER,
    min_price_tzs INTEGER,
    estimated_prep_time_minutes INTEGER,
    branch_id UUID,
    distance_km NUMERIC,
    launched_at TIMESTAMPTZ,
    days_since_launch INTEGER,
    is_new BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := NOW();
    v_lim INTEGER := GREATEST(1, LEAST(30, COALESCE(p_limit, 12)));
BEGIN
    RETURN QUERY
    WITH open_branches AS (
        SELECT DISTINCT ON (rb.restaurant_id)
            rb.restaurant_id,
            rb.id AS branch_id,
            CASE
                WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL
                     AND rb.latitude IS NOT NULL AND rb.longitude IS NOT NULL
                THEN ROUND((public.haversine_distance_m(p_lat, p_lng, rb.latitude, rb.longitude) / 1000.0)::NUMERIC, 2)
                ELSE NULL
            END AS distance_km
        FROM public.restaurant_branches rb
        WHERE rb.is_active = TRUE
          AND COALESCE(rb.operational_mode, 'OPEN') IN ('OPEN', 'BUSY')
          AND (rb.paused_until IS NULL OR rb.paused_until <= v_now)
          AND public.is_branch_within_opening_hours(rb.id, 'Delivery', v_now)
        ORDER BY
            rb.restaurant_id,
            CASE
                WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL
                     AND rb.latitude IS NOT NULL AND rb.longitude IS NOT NULL
                THEN public.haversine_distance_m(p_lat, p_lng, rb.latitude, rb.longitude)
                ELSE 99999999
            END ASC
    )
    SELECT
        r.id::VARCHAR(80) AS restaurant_id,
        r.name::TEXT AS restaurant_name,
        r.slug::TEXT AS slug,
        COALESCE(r.cuisine, '')::TEXT AS cuisine,
        COALESCE(r.neighborhood, '')::TEXT AS neighborhood,
        r.logo_url::TEXT AS logo_url,
        r.cover_image_url::TEXT AS cover_image_url,
        r.cover_card_url::TEXT AS cover_card_url,
        COALESCE(r.rating, 0)::NUMERIC AS rating,
        COALESCE(r.reviews_count, 0)::INTEGER AS reviews_count,
        COALESCE(r.min_price_tzs, 0)::INTEGER AS min_price_tzs,
        COALESCE(r.estimated_prep_time_minutes, 25)::INTEGER AS estimated_prep_time_minutes,
        ob.branch_id,
        ob.distance_km,
        r.launched_at,
        GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_now - r.launched_at)) / 86400.0))::INTEGER AS days_since_launch,
        TRUE AS is_new
    FROM public.restaurants r
    JOIN open_branches ob ON ob.restaurant_id = r.id
    WHERE r.is_active = TRUE
      AND r.is_published = TRUE
      AND r.is_verified = TRUE
      AND r.verification_status = 'VERIFIED'
      AND COALESCE(r.launch_status, 'PUBLISHED') = 'PUBLISHED'
      AND r.archived_at IS NULL
      AND r.is_open = TRUE
      AND public.is_restaurant_new_on_mlohub(r.launched_at, v_now)
    ORDER BY
        ob.distance_km ASC NULLS LAST,
        r.launched_at DESC
    LIMIT v_lim;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_new_restaurants_near_you(DOUBLE PRECISION, DOUBLE PRECISION, INTEGER) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_ranked_restaurants_with_new_boost(
    p_lat DOUBLE PRECISION DEFAULT NULL,
    p_lng DOUBLE PRECISION DEFAULT NULL,
    p_limit INTEGER DEFAULT 30
)
RETURNS TABLE (
    restaurant_id VARCHAR(80),
    restaurant_name TEXT,
    is_new BOOLEAN,
    boost_eligible BOOLEAN,
    boost_applied BOOLEAN,
    organic_score NUMERIC,
    boosted_score NUMERIC,
    organic_rank INTEGER,
    final_rank INTEGER,
    distance_km NUMERIC
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := NOW();
    v_lim INTEGER := GREATEST(1, LEAST(100, COALESCE(p_limit, 30)));
BEGIN
    RETURN QUERY
    WITH base AS (
        SELECT
            r.id::VARCHAR(80) AS rest_id,
            r.name::TEXT AS rest_name,
            public.is_restaurant_new_on_mlohub(r.launched_at, v_now) AS is_new_flag,
            public.is_restaurant_eligible_for_new_boost(r.id, v_now) AS boost_ok,
            (
                SELECT MIN(
                    CASE
                        WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL
                             AND rb.latitude IS NOT NULL AND rb.longitude IS NOT NULL
                        THEN ROUND((public.haversine_distance_m(p_lat, p_lng, rb.latitude, rb.longitude) / 1000.0)::NUMERIC, 2)
                        ELSE NULL
                    END
                )
                FROM public.restaurant_branches rb
                WHERE rb.restaurant_id = r.id AND rb.is_active = TRUE
            ) AS dist_km,
            (
                COALESCE(r.rating, 0)::NUMERIC * 15.0
                + LEAST(COALESCE(r.reviews_count, 0), 50)::NUMERIC * 0.4
                + CASE WHEN r.is_open THEN 10.0 ELSE 0.0 END
            ) AS raw_organic
        FROM public.restaurants r
        WHERE r.is_active = TRUE
          AND r.is_published = TRUE
          AND r.is_verified = TRUE
          AND r.verification_status = 'VERIFIED'
          AND COALESCE(r.launch_status, 'PUBLISHED') = 'PUBLISHED'
          AND r.archived_at IS NULL
    ),
    scored AS (
        SELECT
            b.rest_id,
            b.rest_name,
            b.is_new_flag,
            b.boost_ok,
            b.dist_km,
            ROUND(
                b.raw_organic - COALESCE(LEAST(b.dist_km, 20.0) * 1.5, 0),
                2
            ) AS org_score
        FROM base b
    ),
    organic_ordered AS (
        SELECT
            s.*,
            ROW_NUMBER() OVER (ORDER BY s.org_score DESC, s.rest_id ASC)::INTEGER AS org_rank
        FROM scored s
    ),
    -- Cap boost so a boosted new restaurant can NEVER displace positions 1 or 2
    -- (top 2 organic restaurants stay in slots 1..2; boosted new stores compete from slot 3 onward)
    with_boost AS (
        SELECT
            o.rest_id,
            o.rest_name,
            o.is_new_flag,
            o.boost_ok,
            (o.boost_ok AND o.org_rank > 2) AS did_boost,
            o.dist_km,
            o.org_score,
            CASE
                WHEN o.boost_ok AND o.org_rank > 2 THEN ROUND(o.org_score + 12.0, 2)
                ELSE o.org_score
            END AS b_score,
            o.org_rank,
            CASE WHEN o.org_rank <= 2 THEN 0 ELSE 1 END AS tier_bucket
        FROM organic_ordered o
    ),
    final_ordered AS (
        SELECT
            wb.*,
            ROW_NUMBER() OVER (
                ORDER BY wb.tier_bucket ASC, wb.b_score DESC, wb.org_rank ASC
            )::INTEGER AS fin_rank
        FROM with_boost wb
    )
    SELECT
        f.rest_id,
        f.rest_name,
        f.is_new_flag,
        f.boost_ok,
        f.did_boost,
        f.org_score,
        f.b_score,
        f.org_rank,
        f.fin_rank,
        f.dist_km
    FROM final_ordered f
    ORDER BY f.fin_rank ASC
    LIMIT v_lim;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_ranked_restaurants_with_new_boost(DOUBLE PRECISION, DOUBLE PRECISION, INTEGER) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. RESTAURANT GROWTH TASKS ('30 DAYS TO SUCCESS') & SHARE-LINK RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._compute_restaurant_growth_tasks_internal(
    p_restaurant_id VARCHAR(80),
    p_now TIMESTAMPTZ DEFAULT NOW()
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rest RECORD;
    v_free_days INTEGER := 30;
    v_is_new BOOLEAN := FALSE;
    v_days_since INTEGER := 0;
    v_days_remaining INTEGER := 0;
    v_boost_ok BOOLEAN := FALSE;
    v_boost_reason TEXT := NULL;

    -- Task 1: 60% dish photos
    v_active_dishes INTEGER := 0;
    v_dishes_with_photos INTEGER := 0;
    v_photo_pct INTEGER := 0;
    v_t1 BOOLEAN := FALSE;

    -- Task 2: first 5 orders
    v_paid_orders INTEGER := 0;
    v_t2 BOOLEAN := FALSE;

    -- Task 3: first 5 reviews
    v_reviews_count INTEGER := 0;
    v_avg_rating NUMERIC := 0;
    v_t3 BOOLEAN := FALSE;

    -- Task 4: accept within 3 minutes on 90% of orders
    v_accepted_total INTEGER := 0;
    v_accepted_fast INTEGER := 0;
    v_fast_accept_pct INTEGER := 0;
    v_t4 BOOLEAN := FALSE;

    -- Task 5: zero missed orders in last 7 days
    v_missed_7d INTEGER := 0;
    v_missed_today INTEGER := 0;
    v_t5 BOOLEAN := FALSE;

    -- Task 6: open at least 5 days a week
    v_open_days_count INTEGER := 0;
    v_t6 BOOLEAN := FALSE;

    -- Task 7: share shop link
    v_t7 BOOLEAN := FALSE;

    v_completed_count INTEGER := 0;
    v_first_order RECORD;
    v_day_start TIMESTAMPTZ;
    v_day_end TIMESTAMPTZ;
BEGIN
    SELECT * INTO v_rest FROM public.restaurants WHERE id = p_restaurant_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % not found.', p_restaurant_id;
    END IF;

    SELECT COALESCE(new_restaurant_free_days, 30)
    INTO v_free_days
    FROM public.platform_financial_settings
    WHERE id = TRUE;
    v_free_days := GREATEST(1, COALESCE(v_free_days, 30));

    v_is_new := public.is_restaurant_new_on_mlohub(v_rest.launched_at, p_now);
    IF v_rest.launched_at IS NOT NULL THEN
        v_days_since := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (p_now - v_rest.launched_at)) / 86400.0))::INTEGER;
        v_days_remaining := GREATEST(0, v_free_days - v_days_since);
    END IF;

    -- Task 1: Photos on 60% of active priced dishes
    SELECT
        COUNT(*)::INTEGER,
        COUNT(*) FILTER (WHERE photo_url IS NOT NULL AND length(trim(photo_url)) > 0)::INTEGER
    INTO v_active_dishes, v_dishes_with_photos
    FROM public.menu_items
    WHERE restaurant_id = p_restaurant_id
      AND is_archived = FALSE
      AND is_available = TRUE
      AND price_tzs > 0;

    IF v_active_dishes > 0 THEN
        v_photo_pct := ROUND((v_dishes_with_photos::NUMERIC * 100.0) / v_active_dishes::NUMERIC)::INTEGER;
    END IF;
    v_t1 := (v_active_dishes > 0 AND v_photo_pct >= 60);

    -- Task 2: First 5 paid non-cancelled orders
    SELECT COUNT(*)::INTEGER
    INTO v_paid_orders
    FROM public.orders o
    WHERE o.restaurant_id = p_restaurant_id
      AND o.payment_status = 'SUCCESS'::public.payment_status_enum
      AND o.status <> 'CANCELLED'::public.order_status_enum;
    v_t2 := (v_paid_orders >= 5);

    -- Task 3: First 5 published reviews
    SELECT COUNT(*)::INTEGER, COALESCE(ROUND(AVG(rating)::NUMERIC, 2), 0)
    INTO v_reviews_count, v_avg_rating
    FROM public.reviews
    WHERE restaurant_id = p_restaurant_id
      AND visibility_status = 'PUBLISHED';
    v_t3 := (v_reviews_count >= 5);

    -- Task 4: Accept within 3 minutes (180s) from payment confirmation on >= 90% of orders
    SELECT
        COUNT(*)::INTEGER,
        COUNT(*) FILTER (
            WHERE EXTRACT(EPOCH FROM (o.accepted_at - COALESCE(p.confirmed_at, o.created_at))) <= 180
        )::INTEGER
    INTO v_accepted_total, v_accepted_fast
    FROM public.orders o
    LEFT JOIN LATERAL (
        SELECT pay.confirmed_at
        FROM public.payments pay
        WHERE pay.order_id = o.id AND pay.status = 'SUCCESS'::public.payment_status_enum
        ORDER BY pay.confirmed_at ASC NULLS LAST
        LIMIT 1
    ) p ON TRUE
    WHERE o.restaurant_id = p_restaurant_id
      AND o.payment_status = 'SUCCESS'::public.payment_status_enum
      AND o.accepted_at IS NOT NULL;

    IF v_accepted_total > 0 THEN
        v_fast_accept_pct := ROUND((v_accepted_fast::NUMERIC * 100.0) / v_accepted_total::NUMERIC)::INTEGER;
    END IF;
    v_t4 := (v_accepted_total > 0 AND v_fast_accept_pct >= 90);

    -- Task 5: Zero missed orders in the last 7 days
    SELECT COUNT(*)::INTEGER
    INTO v_missed_7d
    FROM public.orders o
    WHERE o.restaurant_id = p_restaurant_id
      AND o.status = 'CANCELLED'::public.order_status_enum
      AND o.cancellation_source = 'SYSTEM'
      AND o.accepted_at IS NULL
      AND o.accept_by_at IS NOT NULL
      AND o.created_at >= (p_now - INTERVAL '7 days');
    v_t5 := (v_missed_7d = 0);

    v_day_start := date_trunc('day', p_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_day_end := v_day_start + INTERVAL '1 day';
    SELECT COUNT(*)::INTEGER
    INTO v_missed_today
    FROM public.orders o
    WHERE o.restaurant_id = p_restaurant_id
      AND o.status = 'CANCELLED'::public.order_status_enum
      AND o.cancellation_source = 'SYSTEM'
      AND o.accepted_at IS NULL
      AND o.accept_by_at IS NOT NULL
      AND o.created_at >= v_day_start
      AND o.created_at < v_day_end;

    -- Task 6: Shop open at least 5 days a week
    SELECT COUNT(DISTINCT boh.day_of_week)::INTEGER
    INTO v_open_days_count
    FROM public.branch_operating_hours boh
    JOIN public.restaurant_branches rb ON rb.id = boh.branch_id
    WHERE rb.restaurant_id = p_restaurant_id
      AND rb.is_active = TRUE
      AND COALESCE(boh.is_closed, FALSE) = FALSE;

    v_t6 := (v_open_days_count >= 5);

    -- Task 7: Share the shop link
    v_t7 := (v_rest.shop_link_shared_at IS NOT NULL);

    v_completed_count :=
        (CASE WHEN v_t1 THEN 1 ELSE 0 END) +
        (CASE WHEN v_t2 THEN 1 ELSE 0 END) +
        (CASE WHEN v_t3 THEN 1 ELSE 0 END) +
        (CASE WHEN v_t4 THEN 1 ELSE 0 END) +
        (CASE WHEN v_t5 THEN 1 ELSE 0 END) +
        (CASE WHEN v_t6 THEN 1 ELSE 0 END) +
        (CASE WHEN v_t7 THEN 1 ELSE 0 END);

    v_boost_ok := public.is_restaurant_eligible_for_new_boost(p_restaurant_id, p_now);
    IF NOT v_is_new THEN
        v_boost_reason := 'WINDOW_ENDED';
    ELSIF v_reviews_count >= 5 AND v_avg_rating < 3.8 THEN
        v_boost_reason := 'LOW_RATING';
    ELSIF v_missed_today >= 2 THEN
        v_boost_reason := 'MISSED_ORDERS_TODAY';
    END IF;

    -- First ever paid order for first-order checklist & celebration moment
    SELECT o.id, o.order_number, o.status::TEXT AS status, o.accepted_at, o.ready_at, o.created_at
    INTO v_first_order
    FROM public.orders o
    WHERE o.restaurant_id = p_restaurant_id
      AND o.payment_status = 'SUCCESS'::public.payment_status_enum
    ORDER BY o.created_at ASC
    LIMIT 1;

    RETURN jsonb_build_object(
        'restaurant_id', p_restaurant_id,
        'slug', v_rest.slug,
        'launched_at', v_rest.launched_at,
        'is_new', v_is_new,
        'free_days', v_free_days,
        'days_since_launch', v_days_since,
        'days_remaining', v_days_remaining,
        'boost_eligible', v_boost_ok,
        'boost_removal_reason', v_boost_reason,
        'completed_count', v_completed_count,
        'total_tasks', 7,
        'paid_orders_count', v_paid_orders,
        'reviews_count', v_reviews_count,
        'average_rating', v_avg_rating,
        'missed_orders_7d', v_missed_7d,
        'first_paid_order', CASE
            WHEN v_first_order.id IS NULL THEN NULL
            ELSE jsonb_build_object(
                'id', v_first_order.id,
                'order_number', v_first_order.order_number,
                'status', v_first_order.status,
                'accepted_at', v_first_order.accepted_at,
                'ready_at', v_first_order.ready_at,
                'created_at', v_first_order.created_at
            )
        END,
        'tasks', jsonb_build_array(
            jsonb_build_object(
                'key', 'photos_60_pct',
                'completed', v_t1,
                'current', v_photo_pct,
                'target', 60,
                'unit', '%',
                'title_en', 'Add photos to 60% of dishes',
                'title_sw', 'Weka picha kwenye 60% ya vyakula',
                'why_en', 'Dishes with real daylight photos get 3x more taps from hungry customers.',
                'why_sw', 'Vyakula vyenye picha halisi hupata wateja mara 3 zaidi.'
            ),
            jsonb_build_object(
                'key', 'first_5_orders',
                'completed', v_t2,
                'current', LEAST(v_paid_orders, 5),
                'target', 5,
                'unit', 'orders',
                'title_en', 'Complete your first 5 orders',
                'title_sw', 'Kamilisha oda zako 5 za kwanza',
                'why_en', 'Your first 5 orders unlock momentum and repeat regulars in your area.',
                'why_sw', 'Oda 5 za kwanza hujenga uaminifu na kuleta wateja wa kudumu.'
            ),
            jsonb_build_object(
                'key', 'first_5_reviews',
                'completed', v_t3,
                'current', LEAST(v_reviews_count, 5),
                'target', 5,
                'unit', 'reviews',
                'title_en', 'Earn your first 5 customer reviews',
                'title_sw', 'Pata tathmini 5 za kwanza za wateja',
                'why_en', 'High ratings above 3.8 keep your new-store boost active and grow trust.',
                'why_sw', 'Tathmini nzuri (zaidi ya 3.8) hudumisha upendeleo wako na kuongeza imani.'
            ),
            jsonb_build_object(
                'key', 'fast_accept_90_pct',
                'completed', v_t4,
                'current', v_fast_accept_pct,
                'target', 90,
                'unit', '%',
                'title_en', 'Accept within 3 min on 90% of orders',
                'title_sw', 'Kubali ndani ya dakika 3 kwa 90% ya oda',
                'why_en', 'Fast confirmation reassures customers that their food is already cooking.',
                'why_sw', 'Kukubali haraka humpa mteja uhakika chakula chake kimeanza kupikwa.'
            ),
            jsonb_build_object(
                'key', 'zero_missed_7d',
                'completed', v_t5,
                'current', v_missed_7d,
                'target', 0,
                'unit', 'missed',
                'title_en', 'Zero missed orders in the last 7 days',
                'title_sw', 'Usikose oda yoyote kwa siku 7 zilizopita',
                'why_en', 'Never missing paid orders keeps your shop open and protects your boost.',
                'why_sw', 'Kutokosa oda kunalinda duka lisismamishwe na huimarisha nafasi yako.'
            ),
            jsonb_build_object(
                'key', 'open_5_days_week',
                'completed', v_t6,
                'current', v_open_days_count,
                'target', 5,
                'unit', 'days',
                'title_en', 'Stay open at least 5 days a week',
                'title_sw', 'Fungua duka angalau siku 5 kwa wiki',
                'why_en', 'Consistent hours help nearby diners rely on you every weekday.',
                'why_sw', 'Masaa ya uhakika huwafanya wateja wakuzoe na kuagiza mara kwa mara.'
            ),
            jsonb_build_object(
                'key', 'share_shop_link',
                'completed', v_t7,
                'current', CASE WHEN v_t7 THEN 1 ELSE 0 END,
                'target', 1,
                'unit', 'share',
                'title_en', 'Share your MloHub shop link on WhatsApp',
                'title_sw', 'Sambaza kiungo cha duka lako WhatsApp',
                'why_en', 'Your loyal regular customers bring the fastest first orders at 0% commission.',
                'why_sw', 'Wateja wako wa zamani ndio wanakuletea oda za kwanza haraka bila kamisheni.'
            )
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public._compute_restaurant_growth_tasks_internal(VARCHAR, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._compute_restaurant_growth_tasks_internal(VARCHAR, TIMESTAMPTZ) TO service_role;

CREATE OR REPLACE FUNCTION public.get_restaurant_growth_tasks(p_restaurant_id VARCHAR(80))
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.is_admin(auth.uid())
       AND NOT public.is_restaurant_member(p_restaurant_id) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership or admin role required.';
    END IF;

    RETURN public._compute_restaurant_growth_tasks_internal(p_restaurant_id, NOW());
END;
$$;

REVOKE ALL ON FUNCTION public.get_restaurant_growth_tasks(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_restaurant_growth_tasks(VARCHAR) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.mark_restaurant_shop_link_shared_secure(p_restaurant_id VARCHAR(80))
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := NOW();
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF NOT public.is_admin(auth.uid())
       AND NOT public.is_restaurant_member(p_restaurant_id) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
    END IF;

    UPDATE public.restaurants
    SET shop_link_shared_at = COALESCE(shop_link_shared_at, v_now),
        updated_at = v_now
    WHERE id = p_restaurant_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'restaurant_id', p_restaurant_id,
        'shop_link_shared_at', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION public.mark_restaurant_shop_link_shared_secure(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_restaurant_shop_link_shared_secure(VARCHAR) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. FIRST EVER PAID ORDER PUSH ('Oda yako ya kwanza imefika!')
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._enqueue_owner_growth_push(
    p_restaurant_id VARCHAR(80),
    p_event_type public.notification_event_type_enum,
    p_dedupe_key TEXT,
    p_title_en TEXT,
    p_title_sw TEXT,
    p_body_en TEXT,
    p_body_sw TEXT,
    p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_owner RECORD;
    v_notif_id VARCHAR(80);
    v_token RECORD;
    v_sent INTEGER := 0;
BEGIN
    PERFORM public.emit_notification_event(
        p_event_type := p_event_type,
        p_aggregate_type := 'RESTAURANT',
        p_aggregate_id := p_restaurant_id,
        p_payload := COALESCE(p_payload, '{}'::jsonb) || jsonb_build_object(
            'restaurant_id', p_restaurant_id,
            'title_en', p_title_en,
            'title_sw', p_title_sw,
            'body_en', p_body_en,
            'body_sw', p_body_sw,
            'dedupe_key', p_dedupe_key
        ),
        p_idempotency_key := p_dedupe_key,
        p_priority := 'HIGH'::public.notification_priority_enum,
        p_communication_class := 'TRANSACTIONAL'::public.communication_class_enum
    );

    FOR v_owner IN
        SELECT DISTINCT
            rm.user_id,
            CASE WHEN lower(COALESCE(p.language, 'sw')) = 'en' THEN 'en' ELSE 'sw' END AS lang
        FROM public.restaurant_members rm
        JOIN public.profiles p ON p.id = rm.user_id
        WHERE rm.restaurant_id = p_restaurant_id
          AND rm.role = 'OWNER'
          AND rm.is_active = TRUE
    LOOP
        INSERT INTO public.notifications (
            user_id,
            type,
            category,
            title_en,
            title_sw,
            message_en,
            message_sw,
            action_type,
            data,
            communication_class,
            priority,
            locale,
            dedupe_key
        ) VALUES (
            v_owner.user_id,
            p_event_type::TEXT,
            'SYSTEM'::public.notification_category_enum,
            p_title_en,
            p_title_sw,
            p_body_en,
            p_body_sw,
            'OPEN_RESTAURANT_PORTAL',
            COALESCE(p_payload, '{}'::jsonb) || jsonb_build_object('restaurant_id', p_restaurant_id),
            'TRANSACTIONAL'::public.communication_class_enum,
            'HIGH'::public.notification_priority_enum,
            v_owner.lang,
            p_dedupe_key
        )
        ON CONFLICT (user_id, dedupe_key) DO NOTHING
        RETURNING id INTO v_notif_id;

        IF v_notif_id IS NOT NULL THEN
            v_sent := v_sent + 1;
            FOR v_token IN
                SELECT id, expo_token
                FROM public.push_tokens
                WHERE user_id = v_owner.user_id
                  AND revoked_at IS NULL
                  AND expo_token IS NOT NULL
                  AND trim(expo_token) <> ''
            LOOP
                INSERT INTO public.notification_deliveries (
                    notification_id,
                    user_id,
                    channel,
                    recipient_address,
                    provider,
                    status,
                    idempotency_key,
                    locale,
                    rendered_title,
                    rendered_body
                ) VALUES (
                    v_notif_id,
                    v_owner.user_id,
                    'PUSH'::public.notification_channel_enum,
                    v_token.expo_token,
                    'EXPO_PUSH',
                    'PENDING'::public.notification_delivery_status_enum,
                    p_dedupe_key || ':push:' || v_token.id,
                    v_owner.lang,
                    CASE WHEN v_owner.lang = 'en' THEN p_title_en ELSE p_title_sw END,
                    CASE WHEN v_owner.lang = 'en' THEN p_body_en ELSE p_body_sw END
                )
                ON CONFLICT (idempotency_key) DO NOTHING;
            END LOOP;
        END IF;
    END LOOP;

    RETURN v_sent;
END;
$$;

REVOKE ALL ON FUNCTION public._enqueue_owner_growth_push(VARCHAR, public.notification_event_type_enum, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._enqueue_owner_growth_push(VARCHAR, public.notification_event_type_enum, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) TO service_role;

CREATE OR REPLACE FUNCTION public.notify_first_paid_order_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_has_prior BOOLEAN := FALSE;
BEGIN
    IF NEW.payment_status IS DISTINCT FROM 'SUCCESS'::public.payment_status_enum THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' AND OLD.payment_status = 'SUCCESS'::public.payment_status_enum THEN
        RETURN NEW;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext('first_paid_order:' || NEW.restaurant_id));

    SELECT EXISTS (
        SELECT 1
        FROM public.orders o
        WHERE o.restaurant_id = NEW.restaurant_id
          AND o.payment_status = 'SUCCESS'::public.payment_status_enum
          AND o.id <> NEW.id
    ) INTO v_has_prior;

    IF NOT v_has_prior THEN
        PERFORM public._enqueue_owner_growth_push(
            p_restaurant_id := NEW.restaurant_id,
            p_event_type := 'FIRST_PAID_ORDER_RECEIVED'::public.notification_event_type_enum,
            p_dedupe_key := 'first_order:' || NEW.restaurant_id,
            p_title_en := 'Your first order has arrived!',
            p_title_sw := 'Oda yako ya kwanza imefika!',
            p_body_en := 'Your first paid order (' || COALESCE(NEW.order_number, NEW.id) || ') is in! Open MloHub to accept, cook and mark ready on time.',
            p_body_sw := 'Oda yako ya kwanza imefika! (' || COALESCE(NEW.order_number, NEW.id) || ') Fungua MloHub kuikubali, kupika na kuweka tayari kwa wakati.',
            p_payload := jsonb_build_object(
                'order_id', NEW.id,
                'order_number', NEW.order_number,
                'milestone', 'FIRST_ORDER'
            )
        );
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_first_paid_order ON public.orders;
CREATE TRIGGER trg_notify_first_paid_order
    AFTER INSERT OR UPDATE OF payment_status ON public.orders
    FOR EACH ROW
    EXECUTE FUNCTION public.notify_first_paid_order_trigger();

-- ----------------------------------------------------------------------------
-- 6. DAY 7, 14, 25 MILESTONE PUSHES (OUTBOX + DEDUPE PER RESTAURANT & DAY)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.send_new_restaurant_milestone_pushes(
    p_as_of TIMESTAMPTZ DEFAULT NOW()
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rest RECORD;
    v_summary JSONB;
    v_day INTEGER;
    v_done INTEGER;
    v_orders INTEGER;
    v_free_days INTEGER := 30;
    v_deliv_pct NUMERIC := 8;
    v_takeaway_pct NUMERIC := 5;
    v_dinein_pct NUMERIC := 0;
    v_title_en TEXT;
    v_title_sw TEXT;
    v_body_en TEXT;
    v_body_sw TEXT;
    v_processed INTEGER := 0;
    v_notified INTEGER := 0;
    v_as_of_date DATE := (p_as_of AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' THEN
        RAISE EXCEPTION '403 Forbidden: Service role required.';
    END IF;

    SELECT
        COALESCE(new_restaurant_free_days, 30),
        ROUND(COALESCE(commission_bps_delivery, 800)::NUMERIC / 100.0, 2),
        ROUND(COALESCE(commission_bps_takeaway, 500)::NUMERIC / 100.0, 2),
        ROUND(COALESCE(commission_bps_dine_in, 0)::NUMERIC / 100.0, 2)
    INTO v_free_days, v_deliv_pct, v_takeaway_pct, v_dinein_pct
    FROM public.platform_financial_settings
    WHERE id = TRUE;

    FOR v_rest IN
        SELECT
            r.id,
            r.name,
            r.launched_at,
            (v_as_of_date - (r.launched_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE)::INTEGER AS day_num
        FROM public.restaurants r
        WHERE r.is_active = TRUE
          AND r.is_published = TRUE
          AND r.is_verified = TRUE
          AND r.verification_status = 'VERIFIED'
          AND r.archived_at IS NULL
          AND r.launched_at IS NOT NULL
          AND (v_as_of_date - (r.launched_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE) IN (7, 14, 25)
    LOOP
        v_processed := v_processed + 1;
        v_day := v_rest.day_num;
        v_summary := public._compute_restaurant_growth_tasks_internal(v_rest.id, p_as_of);
        v_done := COALESCE((v_summary->>'completed_count')::INTEGER, 0);
        v_orders := COALESCE((v_summary->>'paid_orders_count')::INTEGER, 0);

        IF v_day = 7 THEN
            v_title_en := 'Week 1 on MloHub — your progress';
            v_title_sw := 'Wiki 1 kwenye MloHub — maendeleo yako';
            v_body_en := format('Day 7: %s/7 growth tasks done, %s orders so far. Finish the remaining tasks during your 0%% commission month!', v_done, v_orders);
            v_body_sw := format('Siku ya 7: umekamilisha hatua %s/7 na oda %s hadi sasa. Kamilisha hatua zilizobaki ndani ya mwezi wako wa 0%% kamisheni!', v_done, v_orders);
        ELSIF v_day = 14 THEN
            v_title_en := 'Halfway through your 30-day growth plan';
            v_title_sw := 'Nusu ya mpango wako wa siku 30';
            v_body_en := format('Day 14: %s/7 tasks done, %s orders. Keep fast accepts and dish photos up to maximize your 30-day boost.', v_done, v_orders);
            v_body_sw := format('Siku ya 14: hatua %s/7 zimekamilika, oda %s. Endelea kukubali haraka na kuweka picha za vyakula.', v_done, v_orders);
        ELSE
            v_title_en := 'Day 25: Commission starts on Day ' || (v_free_days + 1);
            v_title_sw := 'Siku ya 25: Kamisheni inaanza siku ya ' || (v_free_days + 1);
            v_body_en := format(
                'Day 25: %s/7 tasks done, %s orders. Your 0%% free month ends on day %s. Starting day %s, commission is %s%% delivery, %s%% takeaway, %s%% dine-in.',
                v_done, v_orders, v_free_days, v_free_days + 1,
                trim(trailing '.' FROM trim(trailing '0' FROM v_deliv_pct::TEXT)),
                trim(trailing '.' FROM trim(trailing '0' FROM v_takeaway_pct::TEXT)),
                trim(trailing '.' FROM trim(trailing '0' FROM v_dinein_pct::TEXT))
            );
            v_body_sw := format(
                'Siku ya 25: hatua %s/7 zimekamilika, oda %s. Mwezi wa bure (0%%) unaisha siku ya %s. Kuanzia siku ya %s kamisheni ni %s%% uwasilishaji, %s%% kuchukua, %s%% kula dukani.',
                v_done, v_orders, v_free_days, v_free_days + 1,
                trim(trailing '.' FROM trim(trailing '0' FROM v_deliv_pct::TEXT)),
                trim(trailing '.' FROM trim(trailing '0' FROM v_takeaway_pct::TEXT)),
                trim(trailing '.' FROM trim(trailing '0' FROM v_dinein_pct::TEXT))
            );
        END IF;

        v_notified := v_notified + public._enqueue_owner_growth_push(
            p_restaurant_id := v_rest.id,
            p_event_type := 'NEW_RESTAURANT_MILESTONE'::public.notification_event_type_enum,
            p_dedupe_key := 'growth_milestone:' || v_rest.id || ':day:' || v_day::TEXT,
            p_title_en := v_title_en,
            p_title_sw := v_title_sw,
            p_body_en := v_body_en,
            p_body_sw := v_body_sw,
            p_payload := jsonb_build_object(
                'milestone_day', v_day,
                'tasks_done', v_done,
                'tasks_total', 7,
                'orders_count', v_orders,
                'commission_starts_day', v_free_days + 1,
                'commission_delivery_pct', v_deliv_pct,
                'commission_takeaway_pct', v_takeaway_pct,
                'commission_dine_in_pct', v_dinein_pct
            )
        );
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'as_of_date', v_as_of_date,
        'restaurants_checked', v_processed,
        'owners_notified', v_notified
    );
END;
$$;

REVOKE ALL ON FUNCTION public.send_new_restaurant_milestone_pushes(TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.send_new_restaurant_milestone_pushes(TIMESTAMPTZ) TO service_role;

-- Safe pg_cron scheduling (06:00 UTC = 09:00 EAT daily), unschedule first
DO $$
DECLARE
    v_job_id BIGINT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        SELECT jobid INTO v_job_id
        FROM cron.job
        WHERE jobname = 'mlohub-new-restaurant-milestones';

        IF v_job_id IS NOT NULL THEN
            PERFORM cron.unschedule(v_job_id);
        END IF;

        PERFORM cron.schedule(
            'mlohub-new-restaurant-milestones',
            '0 6 * * *',
            $cron$SELECT public.send_new_restaurant_milestone_pushes(NOW());$cron$
        );
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'Skipping pg_cron schedule for mlohub-new-restaurant-milestones: %', SQLERRM;
END $$;

-- ----------------------------------------------------------------------------
-- 7. ADMIN COHORT RPC: 'NEW RESTAURANTS' COHORT TABLE
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_new_restaurants_cohort(
    p_max_days INTEGER DEFAULT 35
)
RETURNS TABLE (
    restaurant_id VARCHAR(80),
    restaurant_name TEXT,
    owner_name TEXT,
    owner_phone TEXT,
    neighborhood TEXT,
    launched_at TIMESTAMPTZ,
    days_since_launch INTEGER,
    is_new BOOLEAN,
    boost_eligible BOOLEAN,
    orders_count INTEGER,
    rating NUMERIC,
    reviews_count INTEGER,
    missed_orders_count INTEGER,
    tasks_done INTEGER,
    tasks_total INTEGER,
    needs_outreach BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := NOW();
    v_max_days INTEGER := GREATEST(1, LEAST(90, COALESCE(p_max_days, 35)));
    v_rest RECORD;
    v_summary JSONB;
    v_days INTEGER;
    v_orders INTEGER;
    v_missed INTEGER;
    v_done INTEGER;
    v_rev_cnt INTEGER;
    v_avg_rat NUMERIC;
    v_boost BOOLEAN;
    v_is_new BOOLEAN;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.is_admin(auth.uid()) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    FOR v_rest IN
        SELECT
            r.id,
            r.name,
            r.neighborhood,
            r.launched_at,
            COALESCE(p.full_name, '')::TEXT AS owner_name,
            COALESCE(p.phone, r.payout_phone_number, '')::TEXT AS owner_phone
        FROM public.restaurants r
        LEFT JOIN public.profiles p ON p.id = r.owner_id
        WHERE r.is_active = TRUE
          AND r.is_published = TRUE
          AND r.archived_at IS NULL
          AND r.launched_at IS NOT NULL
          AND r.launched_at >= (v_now - make_interval(days => v_max_days))
        ORDER BY r.launched_at DESC
    LOOP
        v_summary := public._compute_restaurant_growth_tasks_internal(v_rest.id, v_now);
        v_days := COALESCE((v_summary->>'days_since_launch')::INTEGER, 0);
        v_orders := COALESCE((v_summary->>'paid_orders_count')::INTEGER, 0);
        v_rev_cnt := COALESCE((v_summary->>'reviews_count')::INTEGER, 0);
        v_avg_rat := COALESCE((v_summary->>'average_rating')::NUMERIC, 0);
        v_done := COALESCE((v_summary->>'completed_count')::INTEGER, 0);
        v_boost := COALESCE((v_summary->>'boost_eligible')::BOOLEAN, FALSE);
        v_is_new := COALESCE((v_summary->>'is_new')::BOOLEAN, FALSE);

        SELECT COUNT(*)::INTEGER
        INTO v_missed
        FROM public.orders o
        WHERE o.restaurant_id = v_rest.id
          AND o.status = 'CANCELLED'::public.order_status_enum
          AND o.cancellation_source = 'SYSTEM'
          AND o.accepted_at IS NULL
          AND o.accept_by_at IS NOT NULL;

        restaurant_id := v_rest.id;
        restaurant_name := v_rest.name;
        owner_name := v_rest.owner_name;
        owner_phone := v_rest.owner_phone;
        neighborhood := COALESCE(v_rest.neighborhood, '');
        launched_at := v_rest.launched_at;
        days_since_launch := v_days;
        is_new := v_is_new;
        boost_eligible := v_boost;
        orders_count := v_orders;
        rating := v_avg_rat;
        reviews_count := v_rev_cnt;
        missed_orders_count := v_missed;
        tasks_done := v_done;
        tasks_total := 7;
        needs_outreach := (
            (v_days >= 3 AND v_orders = 0)
            OR v_missed >= 2
            OR (v_days >= 7 AND v_done <= 2)
            OR (v_rev_cnt >= 5 AND v_avg_rat < 3.8)
        );
        RETURN NEXT;
    END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_new_restaurants_cohort(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_new_restaurants_cohort(INTEGER) TO authenticated, service_role;

-- Seed EN/SW notification templates for Prompt 30 events
INSERT INTO public.notification_templates (event_type, channel, locale, title_template, body_template, is_active, version)
VALUES
    ('FIRST_PAID_ORDER_RECEIVED', 'IN_APP', 'en', 'Your first order has arrived!', '{{body_en}}', TRUE, 1),
    ('FIRST_PAID_ORDER_RECEIVED', 'IN_APP', 'sw', 'Oda yako ya kwanza imefika!', '{{body_sw}}', TRUE, 1),
    ('FIRST_PAID_ORDER_RECEIVED', 'PUSH', 'en', 'Your first order has arrived!', '{{body_en}}', TRUE, 1),
    ('FIRST_PAID_ORDER_RECEIVED', 'PUSH', 'sw', 'Oda yako ya kwanza imefika!', '{{body_sw}}', TRUE, 1),
    ('NEW_RESTAURANT_MILESTONE', 'IN_APP', 'en', '{{title_en}}', '{{body_en}}', TRUE, 1),
    ('NEW_RESTAURANT_MILESTONE', 'IN_APP', 'sw', '{{title_sw}}', '{{body_sw}}', TRUE, 1),
    ('NEW_RESTAURANT_MILESTONE', 'PUSH', 'en', '{{title_en}}', '{{body_en}}', TRUE, 1),
    ('NEW_RESTAURANT_MILESTONE', 'PUSH', 'sw', '{{title_sw}}', '{{body_sw}}', TRUE, 1)
ON CONFLICT DO NOTHING;

COMMIT;
