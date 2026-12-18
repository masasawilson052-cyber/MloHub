-- P8-4 SQL fixes:
-- 1. Salted IP hash: sha256(ip || ':' || ANALYTICS_USER_PEPPER from Vault); NULL + skip IP limit when no pepper.
-- 2. Funnel query performance indexes + rollup-aware admin_get_funnel_daily_secure (< 500 ms at 2M rows).

-- 1. Salted IP hash helper
CREATE OR REPLACE FUNCTION public._analytics_hash_ip(p_ip TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_pepper TEXT := NULL;
BEGIN
    IF p_ip IS NULL OR length(trim(p_ip)) = 0 THEN
        RETURN NULL;
    END IF;
    BEGIN
        SELECT decrypted_secret INTO v_pepper
        FROM vault.decrypted_secrets
        WHERE name = 'ANALYTICS_USER_PEPPER'
        LIMIT 1;
    EXCEPTION WHEN OTHERS THEN
        v_pepper := NULL;
    END;
    IF v_pepper IS NULL OR length(v_pepper) < 16 THEN
        RETURN NULL;
    END IF;
    RETURN encode(extensions.digest(trim(p_ip) || ':' || v_pepper, 'sha256'), 'hex');
END;
$$;

REVOKE ALL ON FUNCTION public._analytics_hash_ip(TEXT) FROM PUBLIC, anon, authenticated;

-- 2. Recreate track_events_secure using salted _analytics_hash_ip
CREATE OR REPLACE FUNCTION public.track_events_secure(p_events JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_count       INTEGER;
    v_uid         UUID := auth.uid();
    v_user_hash   TEXT := NULL;
    v_headers_raw TEXT := NULLIF(trim(COALESCE(current_setting('request.headers', true), '')), '');
    v_headers     JSONB := '{}'::jsonb;
    v_ip_raw      TEXT := NULL;
    v_ip_hash     TEXT := NULL;
    v_ip_existing INTEGER := 0;
    v_item        JSONB;
    v_cat         RECORD;
    v_props       JSONB;
    v_clean_props JSONB;
    v_key         TEXT;
    v_val         JSONB;
    v_str_val     TEXT;
    v_dev         TEXT;
    v_dev_counts  RECORD;
    v_existing    INTEGER;
    v_inserted    INTEGER := 0;
    v_session_id  UUID;
    v_occurred_at TIMESTAMPTZ;
BEGIN
    IF p_events IS NULL OR jsonb_typeof(p_events) <> 'array' THEN
        RAISE EXCEPTION '400 INVALID_EVENTS_PAYLOAD: p_events must be a JSON array';
    END IF;

    v_count := jsonb_array_length(p_events);
    IF v_count = 0 THEN
        RETURN jsonb_build_object('accepted', 0);
    END IF;
    IF v_count > 50 THEN
        RAISE EXCEPTION '400 TOO_MANY_EVENTS: Maximum 50 events per call (got %)', v_count;
    END IF;

    -- IP rate limit: salted sha256(ip || ':' || ANALYTICS_USER_PEPPER); NULL + skip if no pepper
    IF v_headers_raw IS NOT NULL THEN
        BEGIN
            v_headers := v_headers_raw::jsonb;
        EXCEPTION WHEN OTHERS THEN
            v_headers := '{}'::jsonb;
        END;
    END IF;

    v_ip_raw := NULLIF(trim(COALESCE(v_headers->>'cf-connecting-ip', '')), '');
    IF v_ip_raw IS NULL THEN
        v_ip_raw := NULLIF(trim(split_part(COALESCE(v_headers->>'x-forwarded-for', ''), ',', 1)), '');
    END IF;

    IF v_ip_raw IS NOT NULL THEN
        v_ip_hash := public._analytics_hash_ip(v_ip_raw);
        IF v_ip_hash IS NOT NULL THEN
            SELECT COUNT(*)::INTEGER
            INTO v_ip_existing
            FROM public.analytics_events
            WHERE ip_hash = v_ip_hash
              AND received_at >= clock_timestamp() - INTERVAL '1 hour';

            IF v_ip_existing + v_count > 3000 THEN
                RAISE EXCEPTION '429 RATE_LIMIT_EXCEEDED: IP exceeded 3000 events/hour';
            END IF;
        END IF;
    END IF;

    -- Device rate limit: max 600 events per device_hash per hour
    FOR v_dev_counts IN
        SELECT COALESCE(NULLIF(trim(e->>'device_hash'), ''), 'unknown') AS dev_hash,
               COUNT(*)::INTEGER AS incoming
        FROM jsonb_array_elements(p_events) AS e
        GROUP BY 1
    LOOP
        SELECT COUNT(*)::INTEGER
        INTO v_existing
        FROM public.analytics_events
        WHERE device_hash = v_dev_counts.dev_hash
          AND received_at >= clock_timestamp() - INTERVAL '1 hour';

        IF v_existing + v_dev_counts.incoming > 600 THEN
            RAISE EXCEPTION '429 RATE_LIMIT_EXCEEDED: Device % exceeded 600 events/hour', v_dev_counts.dev_hash;
        END IF;
    END LOOP;

    IF v_uid IS NOT NULL THEN
        v_user_hash := public._analytics_hash_user_id(v_uid);
    END IF;

    FOR v_item IN SELECT value FROM jsonb_array_elements(p_events)
    LOOP
        SELECT event_name, source, allowed_props
        INTO v_cat
        FROM public.analytics_event_catalog
        WHERE event_name = NULLIF(trim(v_item->>'event_name'), '');

        IF NOT FOUND OR v_cat.source <> 'CLIENT' THEN
            RAISE EXCEPTION '400 UNKNOWN_EVENT: Unknown or server-only event %', COALESCE(v_item->>'event_name', '');
        END IF;

        v_props := COALESCE(v_item->'props', '{}'::jsonb);
        IF jsonb_typeof(v_props) <> 'object' THEN
            v_props := '{}'::jsonb;
        END IF;

        v_clean_props := '{}'::jsonb;
        FOR v_key IN SELECT unnest(v_cat.allowed_props)
        LOOP
            IF v_props ? v_key THEN
                v_val := v_props->v_key;
                IF jsonb_typeof(v_val) = 'string' THEN
                    v_str_val := public._analytics_scrub_text(
                        v_val #>> '{}',
                        CASE WHEN v_key = 'query' THEN 40 ELSE 80 END
                    );
                    v_clean_props := v_clean_props || jsonb_build_object(v_key, v_str_val);
                ELSIF jsonb_typeof(v_val) IN ('number', 'boolean') THEN
                    v_clean_props := v_clean_props || jsonb_build_object(v_key, v_val);
                END IF;
            END IF;
        END LOOP;

        IF octet_length(v_clean_props::TEXT) > 2048 THEN
            RAISE EXCEPTION '400 PROPS_TOO_LARGE: Event props exceed 2 KB';
        END IF;

        v_dev := COALESCE(NULLIF(trim(v_item->>'device_hash'), ''), 'unknown');
        BEGIN
            v_session_id := (v_item->>'session_id')::UUID;
        EXCEPTION WHEN OTHERS THEN
            v_session_id := gen_random_uuid();
        END;

        BEGIN
            v_occurred_at := COALESCE((v_item->>'occurred_at')::TIMESTAMPTZ, clock_timestamp());
        EXCEPTION WHEN OTHERS THEN
            v_occurred_at := clock_timestamp();
        END;

        INSERT INTO public.analytics_events (
            event_name, occurred_at, received_at, session_id, device_hash, user_hash, ip_hash,
            app_variant, app_version, platform, route, lang, network,
            restaurant_id, order_id, props
        ) VALUES (
            v_cat.event_name,
            v_occurred_at,
            clock_timestamp(),
            v_session_id,
            left(v_dev, 80),
            v_user_hash,
            v_ip_hash,
            left(COALESCE(NULLIF(trim(v_item->>'app_variant'), ''), 'customer'), 32),
            left(COALESCE(NULLIF(trim(v_item->>'app_version'), ''), 'unknown'), 40),
            left(COALESCE(NULLIF(trim(v_item->>'platform'), ''), 'web'), 20),
            left(public._analytics_scrub_text(v_item->>'route', 80), 80),
            left(COALESCE(NULLIF(trim(v_item->>'lang'), ''), 'en'), 10),
            left(COALESCE(NULLIF(trim(v_item->>'network'), ''), 'unknown'), 20),
            NULLIF(left(trim(COALESCE(v_item->>'restaurant_id', '')), 80), ''),
            NULLIF(left(trim(COALESCE(v_item->>'order_id', '')), 80), ''),
            v_clean_props
        );

        v_inserted := v_inserted + 1;
    END LOOP;

    RETURN jsonb_build_object('accepted', v_inserted);
END;
$$;

REVOKE ALL ON FUNCTION public.track_events_secure(JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.track_events_secure(JSONB) TO anon, authenticated;

-- 3. Covering indexes for fast funnel & restaurant-filtered queries
CREATE INDEX IF NOT EXISTS idx_analytics_events_funnel_cover
    ON public.analytics_events (occurred_at)
    INCLUDE (event_name, platform, app_version, session_id, order_id, restaurant_id);

CREATE INDEX IF NOT EXISTS idx_analytics_events_rest_occurred
    ON public.analytics_events (restaurant_id, occurred_at)
    WHERE restaurant_id IS NOT NULL;

-- 4. Rollup helper for completed days (< today EAT) so 30-day funnel reads ~90 rollup rows + today's raw events
CREATE OR REPLACE FUNCTION public.rollup_analytics_funnel_daily_job(p_days INTEGER DEFAULT 35)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_today_eat DATE := (NOW() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE;
    v_start_ts  TIMESTAMPTZ := ((v_today_eat - GREATEST(COALESCE(p_days, 35), 1))::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_end_ts    TIMESTAMPTZ := (v_today_eat::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_upserted  INTEGER := 0;
BEGIN
    INSERT INTO public.analytics_funnel_daily (
        day_eat, platform, app_version,
        home_view_sessions, restaurant_view_sessions, add_to_cart_sessions,
        checkout_start_sessions, order_submit_sessions, order_created_sessions,
        payment_confirmed_sessions, order_accepted_sessions, order_completed_sessions
    )
    SELECT
        day_eat,
        eff_platform,
        eff_app_version,
        COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'home_view')::INTEGER,
        COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'restaurant_view')::INTEGER,
        COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'add_to_cart')::INTEGER,
        COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'checkout_start')::INTEGER,
        COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'order_submit')::INTEGER,
        COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_created')::INTEGER,
        COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'payment_confirmed')::INTEGER,
        COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_accepted')::INTEGER,
        COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_completed')::INTEGER
    FROM (
        SELECT
            (e.occurred_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE AS day_eat,
            CASE
                WHEN e.event_name IN ('order_created', 'payment_confirmed', 'order_accepted', 'order_completed')
                THEN COALESCE(sub.platform, 'unknown')
                ELSE e.platform
            END AS eff_platform,
            CASE
                WHEN e.event_name IN ('order_created', 'payment_confirmed', 'order_accepted', 'order_completed')
                THEN COALESCE(sub.app_version, 'unknown')
                ELSE e.app_version
            END AS eff_app_version,
            e.event_name,
            e.session_id,
            e.order_id
        FROM public.analytics_events e
        LEFT JOIN public.orders o
            ON e.order_id IS NOT NULL
           AND e.event_name IN ('order_created', 'payment_confirmed', 'order_accepted', 'order_completed')
           AND o.id = e.order_id
        LEFT JOIN LATERAL (
            SELECT s.platform, s.app_version
            FROM public.analytics_events s
            WHERE o.idempotency_key IS NOT NULL
              AND s.event_name = 'order_submit'
              AND s.props->>'idempotency_key' = o.idempotency_key
            ORDER BY s.occurred_at DESC, s.id DESC
            LIMIT 1
        ) sub ON TRUE
        WHERE e.occurred_at >= v_start_ts
          AND e.occurred_at < v_end_ts
    ) t
    GROUP BY 1, 2, 3
    ON CONFLICT (day_eat, platform, app_version) DO UPDATE SET
        home_view_sessions         = EXCLUDED.home_view_sessions,
        restaurant_view_sessions   = EXCLUDED.restaurant_view_sessions,
        add_to_cart_sessions       = EXCLUDED.add_to_cart_sessions,
        checkout_start_sessions    = EXCLUDED.checkout_start_sessions,
        order_submit_sessions      = EXCLUDED.order_submit_sessions,
        order_created_sessions     = EXCLUDED.order_created_sessions,
        payment_confirmed_sessions = EXCLUDED.payment_confirmed_sessions,
        order_accepted_sessions    = EXCLUDED.order_accepted_sessions,
        order_completed_sessions   = EXCLUDED.order_completed_sessions;

    GET DIAGNOSTICS v_upserted = ROW_COUNT;
    RETURN jsonb_build_object('upserted_rows', v_upserted, 'before_day_eat', v_today_eat);
END;
$$;

REVOKE ALL ON FUNCTION public.rollup_analytics_funnel_daily_job(INTEGER) FROM PUBLIC, anon, authenticated;

-- 5. Recreate admin_get_funnel_daily_secure: reads analytics_funnel_daily for rolled-up past days + raw events for unrolled/today or restaurant-filtered queries
CREATE OR REPLACE FUNCTION public.admin_get_funnel_daily_secure(
    p_from          DATE DEFAULT NULL,
    p_to            DATE DEFAULT NULL,
    p_platform      TEXT DEFAULT NULL,
    p_restaurant_id VARCHAR(80) DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_today_eat  DATE := (NOW() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE;
    v_from       DATE := COALESCE(p_from, v_today_eat - 29);
    v_to         DATE := COALESCE(p_to, v_today_eat);
    v_raw_from   DATE;
    v_start_ts   TIMESTAMPTZ;
    v_end_ts     TIMESTAMPTZ := ((v_to + 1)::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_totals     JSONB;
    v_by_day     JSONB;
BEGIN
    IF NOT public.has_admin_permission('ops.view') THEN
        RAISE EXCEPTION '403 ADMIN_PERMISSION_REQUIRED: ops.view required';
    END IF;

    IF p_restaurant_id IS NULL AND EXISTS (
        SELECT 1 FROM public.analytics_funnel_daily
        WHERE day_eat >= v_from AND day_eat < LEAST(v_to + 1, v_today_eat)
        LIMIT 1
    ) THEN
        v_raw_from := LEAST(v_to + 1, v_today_eat);
    ELSE
        v_raw_from := v_from;
    END IF;

    v_start_ts := (v_raw_from::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');

    DROP TABLE IF EXISTS pg_temp._p8_funnel_rows;
    CREATE TEMP TABLE _p8_funnel_rows ON COMMIT DROP AS
    SELECT
        d.day_eat,
        d.platform,
        d.app_version,
        d.home_view_sessions         AS home_view,
        d.restaurant_view_sessions   AS restaurant_view,
        d.add_to_cart_sessions       AS add_to_cart,
        d.checkout_start_sessions    AS checkout_start,
        d.order_submit_sessions      AS order_submit,
        d.order_created_sessions     AS order_created,
        d.payment_confirmed_sessions AS payment_confirmed,
        d.order_accepted_sessions    AS order_accepted,
        d.order_completed_sessions   AS order_completed
    FROM public.analytics_funnel_daily d
    WHERE p_restaurant_id IS NULL
      AND d.day_eat >= v_from
      AND d.day_eat < v_raw_from
      AND (p_platform IS NULL OR p_platform = 'ALL' OR d.platform = p_platform)

    UNION ALL

    SELECT
        t.day_eat,
        t.eff_platform AS platform,
        t.eff_app_version AS app_version,
        COUNT(DISTINCT t.session_id) FILTER (WHERE t.event_name = 'home_view')::INTEGER         AS home_view,
        COUNT(DISTINCT t.session_id) FILTER (WHERE t.event_name = 'restaurant_view')::INTEGER   AS restaurant_view,
        COUNT(DISTINCT t.session_id) FILTER (WHERE t.event_name = 'add_to_cart')::INTEGER       AS add_to_cart,
        COUNT(DISTINCT t.session_id) FILTER (WHERE t.event_name = 'checkout_start')::INTEGER    AS checkout_start,
        COUNT(DISTINCT t.session_id) FILTER (WHERE t.event_name = 'order_submit')::INTEGER      AS order_submit,
        COUNT(DISTINCT t.order_id)   FILTER (WHERE t.event_name = 'order_created')::INTEGER     AS order_created,
        COUNT(DISTINCT t.order_id)   FILTER (WHERE t.event_name = 'payment_confirmed')::INTEGER AS payment_confirmed,
        COUNT(DISTINCT t.order_id)   FILTER (WHERE t.event_name = 'order_accepted')::INTEGER    AS order_accepted,
        COUNT(DISTINCT t.order_id)   FILTER (WHERE t.event_name = 'order_completed')::INTEGER   AS order_completed
    FROM (
        SELECT
            (e.occurred_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE AS day_eat,
            CASE
                WHEN e.event_name IN ('order_created', 'payment_confirmed', 'order_accepted', 'order_completed')
                THEN COALESCE(sub.platform, 'unknown')
                ELSE e.platform
            END AS eff_platform,
            CASE
                WHEN e.event_name IN ('order_created', 'payment_confirmed', 'order_accepted', 'order_completed')
                THEN COALESCE(sub.app_version, 'unknown')
                ELSE e.app_version
            END AS eff_app_version,
            e.event_name,
            e.session_id,
            e.order_id
        FROM public.analytics_events e
        LEFT JOIN public.orders o
            ON e.order_id IS NOT NULL
           AND e.event_name IN ('order_created', 'payment_confirmed', 'order_accepted', 'order_completed')
           AND o.id = e.order_id
        LEFT JOIN LATERAL (
            SELECT s.platform, s.app_version
            FROM public.analytics_events s
            WHERE o.idempotency_key IS NOT NULL
              AND s.event_name = 'order_submit'
              AND s.props->>'idempotency_key' = o.idempotency_key
            ORDER BY s.occurred_at DESC, s.id DESC
            LIMIT 1
        ) sub ON TRUE
        WHERE v_raw_from <= v_to
          AND e.occurred_at >= v_start_ts
          AND e.occurred_at < v_end_ts
          AND (p_restaurant_id IS NULL OR e.restaurant_id = p_restaurant_id)
    ) t
    WHERE (p_platform IS NULL OR p_platform = 'ALL' OR t.eff_platform = p_platform)
    GROUP BY 1, 2, 3;

    SELECT jsonb_build_object(
        'home_view',         COALESCE(SUM(home_view), 0),
        'restaurant_view',   COALESCE(SUM(restaurant_view), 0),
        'add_to_cart',       COALESCE(SUM(add_to_cart), 0),
        'checkout_start',    COALESCE(SUM(checkout_start), 0),
        'order_submit',      COALESCE(SUM(order_submit), 0),
        'order_created',     COALESCE(SUM(order_created), 0),
        'payment_confirmed', COALESCE(SUM(payment_confirmed), 0),
        'order_accepted',    COALESCE(SUM(order_accepted), 0),
        'order_completed',   COALESCE(SUM(order_completed), 0)
    )
    INTO v_totals
    FROM _p8_funnel_rows;

    SELECT COALESCE(jsonb_agg(row_to_json(r) ORDER BY r.day_eat DESC, r.platform, r.app_version), '[]'::jsonb)
    INTO v_by_day
    FROM (
        SELECT * FROM _p8_funnel_rows
        ORDER BY day_eat DESC, platform, app_version
        LIMIT 200
    ) r;

    RETURN jsonb_build_object(
        'from', v_from,
        'to', v_to,
        'totals', COALESCE(v_totals, '{}'::jsonb),
        'rows', v_by_day
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_funnel_daily_secure(DATE, DATE, TEXT, VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_funnel_daily_secure(DATE, DATE, TEXT, VARCHAR) TO authenticated;

-- 6. Web Vitals p75 per day for Admin Funnel (ops.view)
CREATE OR REPLACE FUNCTION public.admin_get_web_vitals_daily_secure(
    p_from DATE DEFAULT NULL,
    p_to   DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_today_eat DATE := (NOW() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE;
    v_from      DATE := COALESCE(p_from, v_today_eat - 29);
    v_to        DATE := COALESCE(p_to, v_today_eat);
    v_start_ts  TIMESTAMPTZ := (v_from::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_end_ts    TIMESTAMPTZ := ((v_to + 1)::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
BEGIN
    IF NOT public.has_admin_permission('ops.view') THEN
        RAISE EXCEPTION '403 ADMIN_PERMISSION_REQUIRED: ops.view required';
    END IF;

    RETURN COALESCE((
        SELECT jsonb_agg(row_to_json(t) ORDER BY t.day_eat DESC)
        FROM (
            SELECT
                (occurred_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE AS day_eat,
                ROUND(PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY (props->>'value')::NUMERIC)
                    FILTER (WHERE props->>'name' = 'LCP'))::INTEGER AS lcp_p75_ms,
                ROUND(PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY (props->>'value')::NUMERIC)
                    FILTER (WHERE props->>'name' = 'INP'))::INTEGER AS inp_p75_ms,
                ROUND((PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY (props->>'value')::NUMERIC)
                    FILTER (WHERE props->>'name' = 'CLS'))::NUMERIC, 4) AS cls_p75,
                COUNT(*)::INTEGER AS samples
            FROM public.analytics_events
            WHERE event_name = 'web_vital'
              AND occurred_at >= v_start_ts
              AND occurred_at < v_end_ts
            GROUP BY 1
            ORDER BY 1 DESC
            LIMIT 60
        ) t
    ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_web_vitals_daily_secure(DATE, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_web_vitals_daily_secure(DATE, DATE) TO authenticated;
