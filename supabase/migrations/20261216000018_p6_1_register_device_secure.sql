-- ============================================================================
-- P6-1: Unified device & push token registration + sign-out deactivation
-- Never modifies profiles.language and never writes push_device_tokens.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.register_device_secure(
    p_token VARCHAR(255),
    p_platform VARCHAR(20),
    p_device_fingerprint VARCHAR(100) DEFAULT NULL,
    p_device_model VARCHAR(100) DEFAULT NULL,
    p_app_version VARCHAR(30) DEFAULT NULL,
    p_os_version VARCHAR(30) DEFAULT NULL,
    p_locale VARCHAR(10) DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_fp VARCHAR(100);
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required to register device.';
    END IF;

    IF p_platform NOT IN ('android', 'ios') THEN
        RAISE EXCEPTION '400 INVALID_PLATFORM: Platform must be android or ios.';
    END IF;

    IF p_token IS NULL OR length(trim(p_token)) < 10 THEN
        RAISE EXCEPTION '400 INVALID_TOKEN: Push token is required.';
    END IF;

    INSERT INTO public.push_tokens (
        user_id, expo_token, platform, device_name, last_seen_at, revoked_at
    ) VALUES (
        v_uid, trim(p_token), p_platform, left(p_device_model, 120), clock_timestamp(), NULL
    )
    ON CONFLICT (expo_token) DO UPDATE SET
        user_id = v_uid,
        platform = EXCLUDED.platform,
        device_name = COALESCE(EXCLUDED.device_name, push_tokens.device_name),
        last_seen_at = clock_timestamp(),
        revoked_at = NULL;

    v_fp := NULLIF(trim(COALESCE(p_device_fingerprint, '')), '');
    IF v_fp IS NOT NULL THEN
        INSERT INTO public.push_devices (
            user_id, device_fingerprint, platform, device_model, app_version, os_version, is_active, last_seen_at
        ) VALUES (
            v_uid, left(v_fp, 100), p_platform, left(p_device_model, 100), left(p_app_version, 30), left(p_os_version, 30), TRUE, clock_timestamp()
        )
        ON CONFLICT (user_id, device_fingerprint) DO UPDATE SET
            platform = EXCLUDED.platform,
            device_model = COALESCE(EXCLUDED.device_model, push_devices.device_model),
            app_version = COALESCE(EXCLUDED.app_version, push_devices.app_version),
            os_version = COALESCE(EXCLUDED.os_version, push_devices.os_version),
            is_active = TRUE,
            last_seen_at = clock_timestamp();
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'user_id', v_uid,
        'platform', p_platform,
        'locale', p_locale
    );
END;
$$;

REVOKE ALL ON FUNCTION public.register_device_secure(VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_device_secure(VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.deactivate_device_secure(
    p_token VARCHAR(255) DEFAULT NULL,
    p_device_fingerprint VARCHAR(100) DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_tok TEXT := NULLIF(trim(COALESCE(p_token, '')), '');
    v_fp TEXT := NULLIF(trim(COALESCE(p_device_fingerprint, '')), '');
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF v_tok IS NOT NULL THEN
        UPDATE public.push_tokens
        SET revoked_at = clock_timestamp()
        WHERE user_id = v_uid
          AND expo_token = v_tok
          AND revoked_at IS NULL;
    END IF;

    IF v_fp IS NOT NULL THEN
        UPDATE public.push_devices
        SET is_active = FALSE,
            last_seen_at = clock_timestamp()
        WHERE user_id = v_uid
          AND device_fingerprint = left(v_fp, 100);
    END IF;

    RETURN jsonb_build_object('success', TRUE);
END;
$$;

REVOKE ALL ON FUNCTION public.deactivate_device_secure(VARCHAR, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.deactivate_device_secure(VARCHAR, VARCHAR) TO authenticated, service_role;
