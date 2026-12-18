-- P8-3 additions:
-- 1. Platform & app_version attribution for order_* / payment_confirmed via order_submit idempotency_key
-- 2. IP-based rate limit (3000 events / ip_hash / hour) in track_events_secure

-- 1. Add idempotency_key to order_submit allowed_props
UPDATE public.analytics_event_catalog
SET allowed_props = ARRAY['restaurant_id', 'fulfillment_type', 'method_code', 'idempotency_key']
WHERE event_name = 'order_submit';

-- 2. Add ip_hash column & indexes on analytics_events
ALTER TABLE public.analytics_events
    ADD COLUMN IF NOT EXISTS ip_hash TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_analytics_events_ip_received
    ON public.analytics_events (ip_hash, received_at);

CREATE INDEX IF NOT EXISTS idx_analytics_events_order_submit_idem
    ON public.analytics_events ((props->>'idempotency_key'))
    WHERE event_name = 'order_submit' AND (props->>'idempotency_key') IS NOT NULL;

-- 3. Recreate track_events_secure with IP hash rate limit (3000/hour)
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

    -- IP rate limit: max 3000 events per ip_hash per hour (never store raw IP)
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
        v_ip_hash := encode(extensions.digest(v_ip_raw, 'sha256'), 'hex');

        SELECT COUNT(*)::INTEGER
        INTO v_ip_existing
        FROM public.analytics_events
        WHERE ip_hash = v_ip_hash
          AND received_at >= clock_timestamp() - INTERVAL '1 hour';

        IF v_ip_existing + v_count > 3000 THEN
            RAISE EXCEPTION '429 RATE_LIMIT_EXCEEDED: IP exceeded 3000 events/hour';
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

-- 4. Recreate funnel_daily view with order_submit idempotency_key platform attribution
CREATE OR REPLACE VIEW public.funnel_daily AS
WITH attributed AS (
    SELECT
        (e.occurred_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE AS day_eat,
        CASE
            WHEN e.event_name IN ('order_created', 'payment_confirmed', 'order_accepted', 'order_completed')
            THEN COALESCE(sub.platform, 'unknown')
            ELSE e.platform
        END AS platform,
        CASE
            WHEN e.event_name IN ('order_created', 'payment_confirmed', 'order_accepted', 'order_completed')
            THEN COALESCE(sub.app_version, 'unknown')
            ELSE e.app_version
        END AS app_version,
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
)
SELECT
    day_eat,
    platform,
    app_version,
    COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'home_view')::INTEGER AS home_view,
    COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'restaurant_view')::INTEGER AS restaurant_view,
    COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'add_to_cart')::INTEGER AS add_to_cart,
    COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'checkout_start')::INTEGER AS checkout_start,
    COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'order_submit')::INTEGER AS order_submit,
    COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_created')::INTEGER AS order_created,
    COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'payment_confirmed')::INTEGER AS payment_confirmed,
    COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_accepted')::INTEGER AS order_accepted,
    COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_completed')::INTEGER AS order_completed
FROM attributed
GROUP BY 1, 2, 3;

REVOKE ALL ON public.funnel_daily FROM PUBLIC, anon, authenticated;

-- 5. Recreate admin_get_funnel_daily_secure with order_submit idempotency_key platform attribution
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
    v_from       DATE := COALESCE(p_from, (NOW() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE - 29);
    v_to         DATE := COALESCE(p_to, (NOW() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE);
    v_start_ts   TIMESTAMPTZ := (v_from::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_end_ts     TIMESTAMPTZ := ((v_to + 1)::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_totals     JSONB;
    v_by_day     JSONB;
BEGIN
    IF NOT public.has_admin_permission('ops.view') THEN
        RAISE EXCEPTION '403 ADMIN_PERMISSION_REQUIRED: ops.view required';
    END IF;

    WITH attributed AS (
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
          AND (p_restaurant_id IS NULL OR e.restaurant_id = p_restaurant_id)
    ),
    filtered AS (
        SELECT *
        FROM attributed
        WHERE (p_platform IS NULL OR p_platform = 'ALL' OR eff_platform = p_platform)
    )
    SELECT jsonb_build_object(
        'home_view',         COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'home_view'),
        'restaurant_view',   COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'restaurant_view'),
        'add_to_cart',       COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'add_to_cart'),
        'checkout_start',    COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'checkout_start'),
        'order_submit',      COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'order_submit'),
        'order_created',     COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_created'),
        'payment_confirmed', COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'payment_confirmed'),
        'order_accepted',    COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_accepted'),
        'order_completed',   COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_completed')
    )
    INTO v_totals
    FROM filtered;

    WITH attributed AS (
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
          AND (p_restaurant_id IS NULL OR e.restaurant_id = p_restaurant_id)
    ),
    filtered AS (
        SELECT *
        FROM attributed
        WHERE (p_platform IS NULL OR p_platform = 'ALL' OR eff_platform = p_platform)
    )
    SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.day_eat DESC), '[]'::jsonb)
    INTO v_by_day
    FROM (
        SELECT
            day_eat,
            eff_platform AS platform,
            eff_app_version AS app_version,
            COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'home_view')::INTEGER AS home_view,
            COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'restaurant_view')::INTEGER AS restaurant_view,
            COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'add_to_cart')::INTEGER AS add_to_cart,
            COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'checkout_start')::INTEGER AS checkout_start,
            COUNT(DISTINCT session_id) FILTER (WHERE event_name = 'order_submit')::INTEGER AS order_submit,
            COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_created')::INTEGER AS order_created,
            COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'payment_confirmed')::INTEGER AS payment_confirmed,
            COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_accepted')::INTEGER AS order_accepted,
            COUNT(DISTINCT order_id)   FILTER (WHERE event_name = 'order_completed')::INTEGER AS order_completed
        FROM filtered
        GROUP BY 1, 2, 3
        ORDER BY 1 DESC, 2, 3
        LIMIT 200
    ) t;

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
