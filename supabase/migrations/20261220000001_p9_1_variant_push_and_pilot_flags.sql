-- P9-1: Device app_variant on push_tokens + pilot scope flags (custom_meals, reservations)

-- 1. Add app_variant to push_tokens
ALTER TABLE public.push_tokens
    ADD COLUMN IF NOT EXISTS app_variant VARCHAR(20) NOT NULL DEFAULT 'customer'
    CHECK (app_variant IN ('customer', 'partner', 'unified'));

CREATE INDEX IF NOT EXISTS idx_push_tokens_user_variant_active
    ON public.push_tokens (user_id, app_variant)
    WHERE revoked_at IS NULL;

-- 2. Recreate register_device_secure (drop old 7-arg signature, add p_app_variant)
DROP FUNCTION IF EXISTS public.register_device_secure(VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR);

CREATE OR REPLACE FUNCTION public.register_device_secure(
    p_token              VARCHAR,
    p_platform           VARCHAR,
    p_device_fingerprint VARCHAR DEFAULT NULL,
    p_device_model       VARCHAR DEFAULT NULL,
    p_app_version        VARCHAR DEFAULT NULL,
    p_os_version         VARCHAR DEFAULT NULL,
    p_locale             VARCHAR DEFAULT NULL,
    p_app_variant        VARCHAR DEFAULT 'customer'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid     UUID := auth.uid();
    v_fp      VARCHAR(100);
    v_variant VARCHAR(20);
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

    v_variant := lower(trim(COALESCE(p_app_variant, 'customer')));
    IF v_variant NOT IN ('customer', 'partner', 'unified') THEN
        v_variant := 'customer';
    END IF;

    INSERT INTO public.push_tokens (
        user_id, expo_token, platform, device_name, app_variant, last_seen_at, revoked_at
    ) VALUES (
        v_uid, trim(p_token), p_platform, left(p_device_model, 120), v_variant, clock_timestamp(), NULL
    )
    ON CONFLICT (expo_token) DO UPDATE SET
        user_id      = v_uid,
        platform     = EXCLUDED.platform,
        device_name  = COALESCE(EXCLUDED.device_name, push_tokens.device_name),
        app_variant  = EXCLUDED.app_variant,
        last_seen_at = clock_timestamp(),
        revoked_at   = NULL;

    v_fp := NULLIF(trim(COALESCE(p_device_fingerprint, '')), '');
    IF v_fp IS NOT NULL THEN
        INSERT INTO public.push_devices (
            user_id, device_fingerprint, platform, device_model, app_version, os_version, is_active, last_seen_at
        ) VALUES (
            v_uid, left(v_fp, 100), p_platform, left(p_device_model, 100), left(p_app_version, 30), left(p_os_version, 30), TRUE, clock_timestamp()
        )
        ON CONFLICT (user_id, device_fingerprint) DO UPDATE SET
            platform     = EXCLUDED.platform,
            device_model = COALESCE(EXCLUDED.device_model, push_devices.device_model),
            app_version  = COALESCE(EXCLUDED.app_version, push_devices.app_version),
            os_version   = COALESCE(EXCLUDED.os_version, push_devices.os_version),
            is_active    = TRUE,
            last_seen_at = clock_timestamp();
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'user_id', v_uid,
        'platform', p_platform,
        'app_variant', v_variant,
        'locale', p_locale
    );
END;
$$;

REVOKE ALL ON FUNCTION public.register_device_secure(VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_device_secure(VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR) TO authenticated, service_role;

-- 3. Seed pilot scope flags (default OFF)
INSERT INTO public.feature_flags (key, description, enabled, rollout_percent)
VALUES
    ('custom_meals', 'Enable Custom Meals tab & flow for customers (pilot scope)', FALSE, 0),
    ('reservations', 'Enable Table Reservations (Bookings) tab & flow for customers (pilot scope)', FALSE, 0)
ON CONFLICT (key) DO NOTHING;
