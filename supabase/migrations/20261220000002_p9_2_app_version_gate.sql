-- P9-2: App version gate, OTA update analytics tracking, and register_device_secure anon revoke

-- 0. Carried from P9-1 review: explicitly revoke anon execute on register_device_secure
REVOKE ALL ON FUNCTION public.register_device_secure(VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR) FROM PUBLIC, anon;

-- 1. platform_app_versions table (RLS ON)
CREATE TABLE IF NOT EXISTS public.platform_app_versions (
    variant               VARCHAR(20) NOT NULL CHECK (variant IN ('customer', 'partner')),
    platform              VARCHAR(20) NOT NULL CHECK (platform IN ('android', 'ios')),
    min_supported_version VARCHAR(30) NOT NULL DEFAULT '1.0.0',
    latest_version        VARCHAR(30) NOT NULL DEFAULT '1.0.0',
    store_url             TEXT        NOT NULL DEFAULT 'https://play.google.com/store/apps/details?id=com.mlohub.app',
    message_en            TEXT        NOT NULL DEFAULT 'A new version of MloHub is available. Please update to continue.',
    message_sw            TEXT        NOT NULL DEFAULT 'Toleo jipya la MloHub linapatikana. Tafadhali sasisha ili kuendelea.',
    updated_by            UUID        NULL REFERENCES auth.users(id),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (variant, platform)
);

ALTER TABLE public.platform_app_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_app_versions_service_all ON public.platform_app_versions;
CREATE POLICY platform_app_versions_service_all ON public.platform_app_versions
    FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS platform_app_versions_admin_select ON public.platform_app_versions;
CREATE POLICY platform_app_versions_admin_select ON public.platform_app_versions
    FOR SELECT TO authenticated
    USING (public.is_super_admin(auth.uid()) OR public.has_admin_permission('ops.view'));

INSERT INTO public.platform_app_versions (variant, platform, min_supported_version, latest_version, store_url, message_en, message_sw)
VALUES
    (
        'customer', 'android', '1.0.0', '1.0.0',
        'https://play.google.com/store/apps/details?id=com.mlohub.app',
        'A new version of MloHub is available. Please update to continue.',
        'Toleo jipya la MloHub linapatikana. Tafadhali sasisha ili kuendelea.'
    ),
    (
        'partner', 'android', '1.0.0', '1.0.0',
        'https://play.google.com/store/apps/details?id=com.mlohub.partner',
        'A new version of MloHub Partner is available. Please update to continue.',
        'Toleo jipya la MloHub Partner linapatikana. Tafadhali sasisha ili kuendelea.'
    )
ON CONFLICT (variant, platform) DO NOTHING;

-- 2. Semver comparator (major.minor.patch)
CREATE OR REPLACE FUNCTION public._compare_semver(p_a TEXT, p_b TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_a_clean TEXT := split_part(split_part(COALESCE(trim(p_a), '0.0.0'), '+', 1), '-', 1);
    v_b_clean TEXT := split_part(split_part(COALESCE(trim(p_b), '0.0.0'), '+', 1), '-', 1);
    v_a_parts TEXT[] := string_to_array(v_a_clean, '.');
    v_b_parts TEXT[] := string_to_array(v_b_clean, '.');
    v_i       INTEGER;
    v_na      INTEGER;
    v_nb      INTEGER;
BEGIN
    FOR v_i IN 1..3 LOOP
        v_na := COALESCE(NULLIF(regexp_replace(COALESCE(v_a_parts[v_i], '0'), '[^0-9]', '', 'g'), ''), '0')::INTEGER;
        v_nb := COALESCE(NULLIF(regexp_replace(COALESCE(v_b_parts[v_i], '0'), '[^0-9]', '', 'g'), ''), '0')::INTEGER;
        IF v_na < v_nb THEN RETURN -1; END IF;
        IF v_na > v_nb THEN RETURN 1; END IF;
    END LOOP;
    RETURN 0;
END;
$$;

-- 3. Public version policy RPC (callable by anon + authenticated)
CREATE OR REPLACE FUNCTION public.get_app_version_policy(
    p_variant  TEXT,
    p_platform TEXT,
    p_version  TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_variant  TEXT := lower(trim(COALESCE(p_variant, 'customer')));
    v_platform TEXT := lower(trim(COALESCE(p_platform, 'android')));
    v_version  TEXT := trim(COALESCE(p_version, '1.0.0'));
    v_row      RECORD;
    v_status   TEXT := 'OK';
BEGIN
    SELECT *
    INTO v_row
    FROM public.platform_app_versions
    WHERE variant = v_variant
      AND platform = v_platform;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'status', 'OK',
            'variant', v_variant,
            'platform', v_platform,
            'min_supported_version', NULL,
            'latest_version', NULL,
            'store_url', NULL,
            'message_en', NULL,
            'message_sw', NULL
        );
    END IF;

    IF public._compare_semver(v_version, v_row.min_supported_version) < 0 THEN
        v_status := 'BLOCK';
    ELSIF public._compare_semver(v_version, v_row.latest_version) < 0 THEN
        v_status := 'SOFT';
    ELSE
        v_status := 'OK';
    END IF;

    RETURN jsonb_build_object(
        'status', v_status,
        'variant', v_row.variant,
        'platform', v_row.platform,
        'min_supported_version', v_row.min_supported_version,
        'latest_version', v_row.latest_version,
        'store_url', v_row.store_url,
        'message_en', v_row.message_en,
        'message_sw', v_row.message_sw
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_app_version_policy(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_app_version_policy(TEXT, TEXT, TEXT) TO anon, authenticated, service_role;

-- 4. Admin RPCs (SUPER_ADMIN + AAL2 + audited)
CREATE OR REPLACE FUNCTION public.admin_list_app_versions_secure()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT (public.is_super_admin(auth.uid()) OR public.has_admin_permission('ops.view')) THEN
        RAISE EXCEPTION '403 ADMIN_PERMISSION_REQUIRED: SUPER_ADMIN or ops.view required';
    END IF;

    RETURN COALESCE((
        SELECT jsonb_agg(row_to_json(v) ORDER BY v.variant, v.platform)
        FROM (
            SELECT variant, platform, min_supported_version, latest_version, store_url, message_en, message_sw, updated_by, updated_at
            FROM public.platform_app_versions
        ) v
    ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_app_versions_secure() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_app_versions_secure() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_upsert_app_version_secure(
    p_variant               TEXT,
    p_platform              TEXT,
    p_min_supported_version TEXT,
    p_latest_version        TEXT,
    p_store_url             TEXT,
    p_message_en            TEXT,
    p_message_sw            TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid      UUID := auth.uid();
    v_aal      TEXT := COALESCE(auth.jwt() ->> 'aal', current_setting('request.jwt.claim.aal', true));
    v_variant  TEXT := lower(trim(COALESCE(p_variant, '')));
    v_platform TEXT := lower(trim(COALESCE(p_platform, '')));
BEGIN
    IF v_uid IS NULL OR NOT public.is_super_admin(v_uid) THEN
        RAISE EXCEPTION '403 SUPER_ADMIN_REQUIRED: Only SUPER_ADMIN may update app version policy.';
    END IF;
    IF v_aal IS DISTINCT FROM 'aal2' THEN
        RAISE EXCEPTION '403 AAL2_REQUIRED: MFA verification required.';
    END IF;
    IF v_variant NOT IN ('customer', 'partner') OR v_platform NOT IN ('android', 'ios') THEN
        RAISE EXCEPTION '400 INVALID_TARGET: variant must be customer|partner and platform android|ios.';
    END IF;
    IF public._compare_semver(p_min_supported_version, p_latest_version) > 0 THEN
        RAISE EXCEPTION '400 INVALID_VERSION_ORDER: min_supported_version cannot exceed latest_version.';
    END IF;

    INSERT INTO public.platform_app_versions (
        variant, platform, min_supported_version, latest_version, store_url, message_en, message_sw, updated_by, updated_at
    ) VALUES (
        v_variant, v_platform, trim(p_min_supported_version), trim(p_latest_version), trim(p_store_url), trim(p_message_en), trim(p_message_sw), v_uid, now()
    )
    ON CONFLICT (variant, platform) DO UPDATE SET
        min_supported_version = EXCLUDED.min_supported_version,
        latest_version        = EXCLUDED.latest_version,
        store_url             = EXCLUDED.store_url,
        message_en            = EXCLUDED.message_en,
        message_sw            = EXCLUDED.message_sw,
        updated_by            = v_uid,
        updated_at            = now();

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_uid,
        'UPDATE_APP_VERSION_POLICY',
        'PLATFORM_APP_VERSION',
        v_variant || ':' || v_platform,
        jsonb_build_object(
            'min_supported_version', trim(p_min_supported_version),
            'latest_version', trim(p_latest_version),
            'store_url', trim(p_store_url)
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'variant', v_variant,
        'platform', v_platform,
        'min_supported_version', trim(p_min_supported_version),
        'latest_version', trim(p_latest_version)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_upsert_app_version_secure(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_upsert_app_version_secure(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

-- 5. Record OTA update_id alongside app_version in analytics_events
ALTER TABLE public.analytics_events
    ADD COLUMN IF NOT EXISTS update_id TEXT NULL;

CREATE OR REPLACE FUNCTION public.track_events_secure(p_events jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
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
            app_variant, app_version, update_id, platform, route, lang, network,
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
            NULLIF(left(trim(COALESCE(v_item->>'update_id', '')), 80), ''),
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
$function$;
