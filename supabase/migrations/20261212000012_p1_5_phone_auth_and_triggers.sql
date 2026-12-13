-- ============================================================================
-- PROMPT P1-5: PHONE-FIRST CUSTOMER AUTH, SEND SMS HOOK SUPPORT & TRIGGERS
-- ============================================================================
-- 1. platform_operational_settings.phone_login_enabled (default FALSE; enabled
--    in staging or once SMS sender ID is approved in production).
-- 2. Recreate get_public_platform_switches() from 20261211000011 adding
--    phone_login_enabled.
-- 3. Allow NULL email/phone on profiles for phone-only or email-only accounts.
-- 4. Recreate handle_new_user() from 20260917000009 + add auth.users UPDATE
--    trigger so profiles.phone and profiles.is_phone_verified are ALWAYS set
--    from auth.users.phone and auth.users.phone_confirmed_at, never the app.
-- 5. Guard profiles.is_phone_verified and profiles.phone against direct client
--    spoofing.
-- 6. Helper RPCs:
--    - check_phone_belongs_to_email_account(p_phone) -> { has_email_account }
--    - complete_customer_phone_profile(p_full_name, p_email)
-- ============================================================================

-- 1. Platform switch column (default FALSE for production safety)
ALTER TABLE public.platform_operational_settings
    ADD COLUMN IF NOT EXISTS phone_login_enabled BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. Allow NULL email (for phone-only sign-ups) and NULL phone (for email-only accounts)
ALTER TABLE public.profiles
    ALTER COLUMN email DROP NOT NULL,
    ALTER COLUMN phone DROP NOT NULL;

-- 3. Recreate get_public_platform_switches() from 20261211000011 (+ phone_login_enabled)
CREATE OR REPLACE FUNCTION public.get_public_platform_switches()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_row RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_banner_active BOOLEAN := FALSE;
BEGIN
    SELECT
        maintenance_mode,
        orders_paused,
        paused_zones,
        disabled_payment_methods,
        restaurant_applications_enabled,
        phone_login_enabled,
        customer_banner_enabled,
        customer_banner_en,
        customer_banner_sw,
        customer_banner_ends_at,
        support_phone,
        support_whatsapp,
        support_email,
        support_hours,
        updated_at
    INTO v_row
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'maintenance_mode', FALSE,
            'orders_paused', FALSE,
            'paused_zones', '[]'::jsonb,
            'disabled_payment_methods', '[]'::jsonb,
            'restaurant_applications_enabled', TRUE,
            'phone_login_enabled', FALSE,
            'customer_banner', jsonb_build_object(
                'enabled', FALSE, 'text_en', '', 'text_sw', '', 'ends_at', NULL
            ),
            'support_contact', jsonb_build_object(
                'phone', '', 'whatsapp', '', 'email', '', 'hours', ''
            ),
            'updated_at', v_now
        );
    END IF;

    v_banner_active := COALESCE(v_row.customer_banner_enabled, FALSE)
        AND (v_row.customer_banner_ends_at IS NULL OR v_row.customer_banner_ends_at > v_now)
        AND (length(trim(COALESCE(v_row.customer_banner_en, ''))) > 0 OR length(trim(COALESCE(v_row.customer_banner_sw, ''))) > 0);

    RETURN jsonb_build_object(
        'maintenance_mode', COALESCE(v_row.maintenance_mode, FALSE),
        'orders_paused', COALESCE(v_row.orders_paused, FALSE),
        'paused_zones', to_jsonb(COALESCE(v_row.paused_zones, '{}'::TEXT[])),
        'disabled_payment_methods', to_jsonb(COALESCE(v_row.disabled_payment_methods, '{}'::TEXT[])),
        'restaurant_applications_enabled', COALESCE(v_row.restaurant_applications_enabled, TRUE),
        'phone_login_enabled', COALESCE(v_row.phone_login_enabled, FALSE),
        'customer_banner', jsonb_build_object(
            'enabled', v_banner_active,
            'text_en', COALESCE(v_row.customer_banner_en, ''),
            'text_sw', COALESCE(v_row.customer_banner_sw, ''),
            'ends_at', v_row.customer_banner_ends_at
        ),
        'support_contact', jsonb_build_object(
            'phone', COALESCE(NULLIF(trim(v_row.support_phone), '+255 700 000 000'), ''),
            'whatsapp', COALESCE(trim(v_row.support_whatsapp), ''),
            'email', COALESCE(trim(v_row.support_email), ''),
            'hours', COALESCE(trim(v_row.support_hours), '')
        ),
        'updated_at', v_row.updated_at
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_platform_switches() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_platform_switches() TO anon, authenticated, service_role;

-- 4. Normalize E.164 phone helper (internal)
CREATE OR REPLACE FUNCTION public._normalize_e164_phone(p_raw TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_digits TEXT;
BEGIN
    IF p_raw IS NULL OR trim(p_raw) = '' THEN
        RETURN NULL;
    END IF;
    v_digits := regexp_replace(trim(p_raw), '[^0-9]', '', 'g');
    IF v_digits = '' THEN
        RETURN NULL;
    END IF;
    IF left(v_digits, 3) = '255' AND length(v_digits) = 12 THEN
        RETURN '+' || v_digits;
    ELSIF left(v_digits, 1) = '0' AND length(v_digits) = 10 THEN
        RETURN '+255' || substr(v_digits, 2);
    ELSIF length(v_digits) = 9 AND left(v_digits, 1) IN ('6', '7') THEN
        RETURN '+255' || v_digits;
    END IF;
    RETURN '+' || v_digits;
END;
$$;

-- 5. Recreate handle_new_user() from 20260917000009:
--    Derives profiles.phone and profiles.is_phone_verified strictly from
--    auth.users.phone and auth.users.phone_confirmed_at.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
    v_full_name VARCHAR(120);
    v_phone VARCHAR(30);
    v_email VARCHAR(255);
    v_is_phone_verified BOOLEAN;
    v_requested_type TEXT;
    v_account_type VARCHAR(30);
    v_role public.user_role_enum;
    v_lang VARCHAR(10);
BEGIN
    v_email := NULLIF(TRIM(COALESCE(new.email, '')), '');
    v_phone := public._normalize_e164_phone(new.phone);
    v_is_phone_verified := (v_phone IS NOT NULL AND new.phone_confirmed_at IS NOT NULL);

    v_full_name := COALESCE(
        NULLIF(TRIM(new.raw_user_meta_data->>'full_name'), ''),
        NULLIF(TRIM(new.raw_user_meta_data->>'name'), ''),
        CASE WHEN v_email IS NOT NULL THEN split_part(v_email, '@', 1) ELSE '' END
    );

    v_lang := CASE
        WHEN lower(COALESCE(new.raw_user_meta_data->>'language', 'sw')) = 'en' THEN 'en'
        ELSE 'sw'
    END;

    v_requested_type := UPPER(COALESCE(new.raw_user_meta_data->>'account_type', 'CUSTOMER'));

    IF v_requested_type IN ('ADMIN', 'SUPER_ADMIN') THEN
        v_account_type := 'CUSTOMER';
        v_role := 'CUSTOMER'::public.user_role_enum;
    ELSIF v_requested_type = 'RESTAURANT' OR v_requested_type = 'RESTAURANT_OWNER' THEN
        v_account_type := 'RESTAURANT';
        v_role := 'RESTAURANT_OWNER'::public.user_role_enum;
    ELSE
        v_account_type := 'CUSTOMER';
        v_role := 'CUSTOMER'::public.user_role_enum;
    END IF;

    INSERT INTO public.profiles (
        id,
        full_name,
        email,
        phone,
        is_phone_verified,
        phone_verified_at,
        role,
        roles,
        account_type,
        status,
        preferred_language,
        language
    ) VALUES (
        new.id,
        v_full_name,
        v_email,
        v_phone,
        v_is_phone_verified,
        CASE WHEN v_is_phone_verified THEN new.phone_confirmed_at ELSE NULL END,
        v_role,
        ARRAY[v_role],
        v_account_type,
        'ACTIVE',
        v_lang,
        v_lang
    )
    ON CONFLICT (id) DO UPDATE SET
        full_name = CASE WHEN public.profiles.full_name = '' THEN EXCLUDED.full_name ELSE public.profiles.full_name END,
        email = COALESCE(public.profiles.email, EXCLUDED.email),
        phone = COALESCE(EXCLUDED.phone, public.profiles.phone),
        is_phone_verified = EXCLUDED.is_phone_verified,
        phone_verified_at = EXCLUDED.phone_verified_at,
        updated_at = timezone('utc'::text, now());

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- 6. Sync trigger on auth.users UPDATE OF phone, phone_confirmed_at
CREATE OR REPLACE FUNCTION public.sync_auth_user_phone_to_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_phone VARCHAR(30);
    v_verified BOOLEAN;
BEGIN
    v_phone := public._normalize_e164_phone(NEW.phone);
    v_verified := (v_phone IS NOT NULL AND NEW.phone_confirmed_at IS NOT NULL);

    UPDATE public.profiles
    SET
        phone = v_phone,
        is_phone_verified = v_verified,
        phone_verified_at = CASE WHEN v_verified THEN NEW.phone_confirmed_at ELSE NULL END,
        updated_at = timezone('utc'::text, now())
    WHERE id = NEW.id;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_auth_user_phone_to_profile ON auth.users;
CREATE TRIGGER trg_sync_auth_user_phone_to_profile
    AFTER UPDATE OF phone, phone_confirmed_at ON auth.users
    FOR EACH ROW
    WHEN (
        NEW.phone IS DISTINCT FROM OLD.phone
        OR NEW.phone_confirmed_at IS DISTINCT FROM OLD.phone_confirmed_at
    )
    EXECUTE FUNCTION public.sync_auth_user_phone_to_profile();

-- 7. Protect profiles.is_phone_verified & profiles.phone from direct client spoofing
--    (NOT SECURITY DEFINER: checks current_user / is_admin per trigger rule)
CREATE OR REPLACE FUNCTION public.protect_profile_phone_verification()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    IF current_user IN ('postgres', 'supabase_admin', 'supabase_auth_admin', 'service_role')
       OR public.is_admin(auth.uid()) THEN
        RETURN NEW;
    END IF;

    IF NEW.is_phone_verified IS DISTINCT FROM OLD.is_phone_verified
       OR NEW.phone_verified_at IS DISTINCT FROM OLD.phone_verified_at THEN
        RAISE EXCEPTION '403 Forbidden: is_phone_verified can only be set by phone verification.';
    END IF;

    IF NEW.phone IS DISTINCT FROM OLD.phone THEN
        RAISE EXCEPTION '403 Forbidden: phone can only be changed through phone verification.';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_phone_verification ON public.profiles;
CREATE TRIGGER trg_protect_profile_phone_verification
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_profile_phone_verification();

-- 8. Check if a phone already belongs to an existing email-registered account
--    Returns ONLY { has_email_account: boolean } (never leaks email or user_id).
CREATE OR REPLACE FUNCTION public.check_phone_belongs_to_email_account(p_phone TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_e164 TEXT;
    v_digits TEXT;
    v_exists BOOLEAN := FALSE;
BEGIN
    v_e164 := public._normalize_e164_phone(p_phone);
    IF v_e164 IS NULL THEN
        RETURN jsonb_build_object('has_email_account', FALSE);
    END IF;
    v_digits := ltrim(v_e164, '+');

    -- Case A: A profile has this phone AND has an email, while auth.users does NOT have
    --         this phone confirmed (meaning it's an email-password account that hasn't linked phone auth yet).
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles p
        JOIN auth.users u ON u.id = p.id
        WHERE (p.phone = v_e164 OR p.phone = v_digits)
          AND NULLIF(trim(COALESCE(u.email, '')), '') IS NOT NULL
          AND (u.phone IS NULL OR (u.phone <> v_e164 AND u.phone <> v_digits) OR u.phone_confirmed_at IS NULL)
    ) INTO v_exists;

    RETURN jsonb_build_object('has_email_account', v_exists);
END;
$$;

REVOKE ALL ON FUNCTION public.check_phone_belongs_to_email_account(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_phone_belongs_to_email_account(TEXT) TO anon, authenticated, service_role;

-- 9. Complete new phone-user profile (Step 3: name required, email optional)
CREATE OR REPLACE FUNCTION public.complete_customer_phone_profile(
    p_full_name TEXT,
    p_email TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_name TEXT := trim(COALESCE(p_full_name, ''));
    v_email TEXT := NULLIF(lower(trim(COALESCE(p_email, ''))), '');
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;
    IF length(v_name) < 2 THEN
        RAISE EXCEPTION '400 Bad Request: Full name must be at least 2 characters.';
    END IF;
    IF v_email IS NOT NULL AND v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
        RAISE EXCEPTION '400 Bad Request: Invalid email address.';
    END IF;

    UPDATE public.profiles
    SET
        full_name = v_name,
        email = COALESCE(v_email, email),
        updated_at = timezone('utc'::text, now())
    WHERE id = v_uid;

    RETURN jsonb_build_object(
        'success', TRUE,
        'full_name', v_name,
        'email', v_email
    );
END;
$$;

REVOKE ALL ON FUNCTION public.complete_customer_phone_profile(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.complete_customer_phone_profile(TEXT, TEXT) TO authenticated, service_role;
