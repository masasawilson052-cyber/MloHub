-- P8-5b: Real Guardrails & 'flags' prop on order_submit / order_submit_failed

-- 1. Allow 'flags' array on order_submit and order_submit_failed
UPDATE public.analytics_event_catalog
SET allowed_props = ARRAY['restaurant_id', 'fulfillment_type', 'method_code', 'idempotency_key', 'flags']
WHERE event_name = 'order_submit';

UPDATE public.analytics_event_catalog
SET allowed_props = ARRAY['error_code', 'flags']
WHERE event_name = 'order_submit_failed';

-- 2. Recreate track_events_secure to also accept string arrays for allowed array props (e.g. 'flags')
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
    v_arr_clean   JSONB;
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
                ELSIF v_key = 'flags' AND jsonb_typeof(v_val) = 'array' THEN
                    SELECT COALESCE(jsonb_agg(to_jsonb(left(public._analytics_scrub_text(elem, 40), 40))), '[]'::jsonb)
                    INTO v_arr_clean
                    FROM (
                        SELECT value AS elem
                        FROM jsonb_array_elements_text(v_val)
                        LIMIT 20
                    ) s
                    WHERE NULLIF(trim(elem), '') IS NOT NULL;
                    v_clean_props := v_clean_props || jsonb_build_object('flags', v_arr_clean);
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

-- 3. Drop old signature with p_metrics and replace with real analytics_events comparison (order_submit_failed rate)
DROP FUNCTION IF EXISTS public.check_feature_flag_guardrails_job(JSONB);

CREATE OR REPLACE FUNCTION public.check_feature_flag_guardrails_job()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now            TIMESTAMPTZ := clock_timestamp();
    v_since          TIMESTAMPTZ := v_now - INTERVAL '1 hour';
    v_flag           RECORD;
    v_err_on         NUMERIC;
    v_err_off        NUMERIC;
    v_max_err_delta  NUMERIC;
    v_reason         TEXT;
    v_paused         INTEGER := 0;
    v_checked        INTEGER := 0;
    v_hour_bucket    TEXT := to_char(v_now AT TIME ZONE 'Africa/Dar_es_Salaam', 'YYYY-MM-DD-HH24');
BEGIN
    FOR v_flag IN
        SELECT *
        FROM public.feature_flags
        WHERE enabled = TRUE
          AND paused_at IS NULL
          AND rollout_percent > 0
          AND rollout_percent < 100
        ORDER BY key
    LOOP
        v_checked := v_checked + 1;
        v_max_err_delta := COALESCE((v_flag.guardrails->>'max_error_delta_pct')::NUMERIC, 1.0);

        -- Compare sessions WITH v_flag.key in props->'flags' vs WITHOUT over the last hour
        SELECT
            COALESCE(
                (COUNT(DISTINCT session_id) FILTER (
                    WHERE event_name = 'order_submit_failed'
                      AND COALESCE(props->'flags', '[]'::jsonb) ? v_flag.key
                )::NUMERIC /
                NULLIF(COUNT(DISTINCT session_id) FILTER (
                    WHERE event_name IN ('order_submit', 'order_submit_failed')
                      AND COALESCE(props->'flags', '[]'::jsonb) ? v_flag.key
                ), 0)) * 100.0,
                0
            ),
            COALESCE(
                (COUNT(DISTINCT session_id) FILTER (
                    WHERE event_name = 'order_submit_failed'
                      AND NOT (COALESCE(props->'flags', '[]'::jsonb) ? v_flag.key)
                )::NUMERIC /
                NULLIF(COUNT(DISTINCT session_id) FILTER (
                    WHERE event_name IN ('order_submit', 'order_submit_failed')
                      AND NOT (COALESCE(props->'flags', '[]'::jsonb) ? v_flag.key)
                ), 0)) * 100.0,
                0
            )
        INTO v_err_on, v_err_off
        FROM public.analytics_events
        WHERE received_at >= v_since
          AND event_name IN ('order_submit', 'order_submit_failed');

        v_reason := NULL;
        IF (v_err_on - v_err_off) > v_max_err_delta THEN
            v_reason := format(
                'order_submit_failed rate +%s pp (on=%s%%, off=%s%%)',
                round(v_err_on - v_err_off, 2),
                round(v_err_on, 2),
                round(v_err_off, 2)
            );
        END IF;

        IF v_reason IS NOT NULL THEN
            UPDATE public.feature_flags
            SET paused_at = v_now,
                paused_reason = v_reason,
                updated_at = v_now
            WHERE key = v_flag.key
              AND paused_at IS NULL;

            IF FOUND THEN
                v_paused := v_paused + 1;
                PERFORM public._emit_staff_alert_internal(
                    p_event_type => 'ADMIN_FLAG_PAUSED',
                    p_title_en   => format('Feature flag %s auto-paused', v_flag.key),
                    p_body_en    => v_reason,
                    p_title_sw   => format('Bendera %s imesitishwa kiotomatiki', v_flag.key),
                    p_body_sw    => v_reason,
                    p_dedupe_key => 'flag_paused:' || v_flag.key || ':' || v_hour_bucket,
                    p_data       => jsonb_build_object('flag_key', v_flag.key, 'reason', v_reason, 'url', '/admin')
                );
            END IF;
        END IF;
    END LOOP;

    RETURN jsonb_build_object('checked', v_checked, 'paused', v_paused);
END;
$$;

REVOKE ALL ON FUNCTION public.check_feature_flag_guardrails_job() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_feature_flag_guardrails_job() TO service_role;
