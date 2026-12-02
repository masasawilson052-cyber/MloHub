-- Migration: 20261202000010_restaurant_signup_drafts_and_submit.sql
-- Description:
--   1. Extend public.restaurant_applications with server-draft columns
--      (business_type, service_offerings, latitude, longitude, landmark,
--       region, district, ward, phone_verified_at, submitted_at, current_step,
--       upload_docs_later) and allow nullable fields while status = 'DRAFT'.
--   2. Tighten restaurant_applications RLS so rows are readable ONLY by
--      the applicant and platform admins (removes anon insert/read).
--   3. Add RPC save_restaurant_application_draft(p_application_id, p_fields JSONB):
--      only the applicant can call, and only while status is DRAFT or CHANGES_REQUESTED.
--   4. Add RPC submit_restaurant_application(p_application_id):
--      verifies phone OTP, map pin inside Dar es Salaam service area, and required fields;
--      sets SUBMITTED + submitted_at; enqueues SMS + push notification with
--      dedupe_key = 'app_submitted:' || id.
--   5. Update resolve_event_recipients & seed APPLICATION_SUBMITTED templates.

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. SCHEMA EXTENSIONS FOR SERVER-SIDE SIGNUP DRAFTS
-- ----------------------------------------------------------------------------
ALTER TABLE public.restaurant_applications
    ALTER COLUMN business_name DROP NOT NULL,
    ALTER COLUMN cuisine_type DROP NOT NULL,
    ALTER COLUMN neighborhood DROP NOT NULL,
    ALTER COLUMN address DROP NOT NULL;

ALTER TABLE public.restaurant_applications
    ADD COLUMN IF NOT EXISTS business_type VARCHAR(40) DEFAULT 'RESTAURANT',
    ADD COLUMN IF NOT EXISTS service_offerings TEXT[] DEFAULT ARRAY['DELIVERY', 'PICKUP']::TEXT[],
    ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS landmark TEXT,
    ADD COLUMN IF NOT EXISTS region VARCHAR(80),
    ADD COLUMN IF NOT EXISTS district VARCHAR(80),
    ADD COLUMN IF NOT EXISTS ward VARCHAR(80),
    ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS current_step SMALLINT DEFAULT 1,
    ADD COLUMN IF NOT EXISTS upload_docs_later BOOLEAN DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_restaurant_applications_applicant_status
    ON public.restaurant_applications (applicant_user_id, status);

-- ----------------------------------------------------------------------------
-- 2. TIGHTEN RLS: APPLICANT + ADMIN ONLY (NO ANON READ/WRITE)
-- ----------------------------------------------------------------------------
ALTER TABLE public.restaurant_applications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.restaurant_applications FROM anon;

DROP POLICY IF EXISTS "Applicants can insert applications" ON public.restaurant_applications;
CREATE POLICY "Applicants can insert applications"
    ON public.restaurant_applications
    FOR INSERT
    TO authenticated
    WITH CHECK (
        (auth.uid() IS NOT NULL AND auth.uid() = applicant_user_id AND status IN ('DRAFT', 'PENDING', 'SUBMITTED'))
        OR public.is_admin(auth.uid())
    );

DROP POLICY IF EXISTS "Applicants can view their own applications and Admins view all" ON public.restaurant_applications;
CREATE POLICY "Applicants can view their own applications and Admins view all"
    ON public.restaurant_applications
    FOR SELECT
    TO authenticated
    USING (
        auth.uid() = applicant_user_id
        OR public.is_admin(auth.uid())
    );

DROP POLICY IF EXISTS "Admins can update applications" ON public.restaurant_applications;
CREATE POLICY "Admins can update applications"
    ON public.restaurant_applications
    FOR UPDATE
    TO authenticated
    USING (public.is_admin(auth.uid()))
    WITH CHECK (public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Admins can delete applications" ON public.restaurant_applications;
CREATE POLICY "Admins can delete applications"
    ON public.restaurant_applications
    FOR DELETE
    TO authenticated
    USING (public.is_admin(auth.uid()));

-- ----------------------------------------------------------------------------
-- 3. RPC: public.save_restaurant_application_draft
--    Creates (when p_application_id IS NULL) or updates an applicant's server draft.
--    Only the applicant may call, and only while status is DRAFT or CHANGES_REQUESTED.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_restaurant_application_draft(
    p_application_id VARCHAR(80),
    p_fields         JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_fields JSONB := COALESCE(p_fields, '{}'::jsonb);
    v_app public.restaurant_applications%ROWTYPE;
    v_app_id VARCHAR(80);
    v_now TIMESTAMPTZ := clock_timestamp();
    v_profile RECORD;
    v_raw_phone TEXT;
    v_norm_phone TEXT;
    v_phone_verified_at TIMESTAMPTZ := NULL;
    v_offerings TEXT[];
    v_step SMALLINT;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required to save application draft.';
    END IF;

    SELECT id, full_name, phone, email, is_phone_verified, phone_verified_at
    INTO v_profile
    FROM public.profiles
    WHERE id = v_actor;

    IF p_application_id IS NULL OR trim(p_application_id) = '' THEN
        -- Resume any existing active DRAFT or CHANGES_REQUESTED owned by this applicant
        SELECT * INTO v_app
        FROM public.restaurant_applications
        WHERE applicant_user_id = v_actor
          AND status IN ('DRAFT', 'CHANGES_REQUESTED')
        ORDER BY updated_at DESC
        LIMIT 1
        FOR UPDATE;

        IF NOT FOUND THEN
            v_app_id := 'app_' || substr(md5(v_actor::text || v_now::text || random()::text), 1, 16);
            v_raw_phone := NULLIF(trim(COALESCE(v_fields->>'owner_phone', v_profile.phone, '')), '');
            v_norm_phone := COALESCE(public.normalize_tz_phone(v_raw_phone), v_raw_phone, '');

            IF v_profile.is_phone_verified IS TRUE AND v_norm_phone <> ''
               AND COALESCE(public.normalize_tz_phone(v_profile.phone), v_profile.phone) = v_norm_phone THEN
                v_phone_verified_at := COALESCE(v_profile.phone_verified_at, v_now);
            ELSIF v_norm_phone <> '' THEN
                SELECT MAX(oc.created_at) INTO v_phone_verified_at
                FROM public.otp_challenges oc
                WHERE public.normalize_tz_phone(oc.phone) = v_norm_phone
                  AND oc.is_verified = TRUE
                  AND oc.purpose IN ('RESTAURANT_SIGNUP', 'VENDOR_ACTIVATION', 'CUSTOMER_REGISTRATION', 'CUSTOMER_VERIFICATION');
            END IF;

            INSERT INTO public.restaurant_applications (
                id,
                applicant_user_id,
                owner_name,
                owner_phone,
                owner_email,
                business_name,
                business_type,
                cuisine_type,
                service_offerings,
                neighborhood,
                address,
                landmark,
                region,
                district,
                ward,
                latitude,
                longitude,
                has_tin_or_license,
                tin_number,
                notes,
                status,
                phone_verified_at,
                current_step,
                upload_docs_later,
                created_at,
                updated_at
            ) VALUES (
                v_app_id,
                v_actor,
                COALESCE(NULLIF(trim(v_fields->>'owner_name'), ''), v_profile.full_name, ''),
                v_norm_phone,
                COALESCE(NULLIF(lower(trim(v_fields->>'owner_email')), ''), v_profile.email),
                NULLIF(trim(v_fields->>'business_name'), ''),
                COALESCE(NULLIF(upper(trim(v_fields->>'business_type')), ''), 'RESTAURANT'),
                NULLIF(trim(v_fields->>'cuisine_type'), ''),
                CASE
                    WHEN v_fields ? 'service_offerings' AND jsonb_typeof(v_fields->'service_offerings') = 'array'
                    THEN ARRAY(SELECT upper(trim(x)) FROM jsonb_array_elements_text(v_fields->'service_offerings') AS x WHERE upper(trim(x)) IN ('DELIVERY', 'PICKUP', 'DINE_IN'))
                    ELSE ARRAY['DELIVERY', 'PICKUP']::TEXT[]
                END,
                NULLIF(trim(v_fields->>'neighborhood'), ''),
                NULLIF(trim(v_fields->>'address'), ''),
                NULLIF(trim(v_fields->>'landmark'), ''),
                NULLIF(trim(v_fields->>'region'), ''),
                NULLIF(trim(v_fields->>'district'), ''),
                NULLIF(trim(v_fields->>'ward'), ''),
                CASE WHEN v_fields ? 'latitude' AND NULLIF(v_fields->>'latitude', '') IS NOT NULL THEN (v_fields->>'latitude')::DOUBLE PRECISION ELSE NULL END,
                CASE WHEN v_fields ? 'longitude' AND NULLIF(v_fields->>'longitude', '') IS NOT NULL THEN (v_fields->>'longitude')::DOUBLE PRECISION ELSE NULL END,
                COALESCE((v_fields->>'has_tin_or_license')::BOOLEAN, FALSE),
                NULLIF(trim(v_fields->>'tin_number'), ''),
                NULLIF(trim(v_fields->>'notes'), ''),
                'DRAFT',
                v_phone_verified_at,
                LEAST(5, GREATEST(1, COALESCE((v_fields->>'current_step')::SMALLINT, 1))),
                COALESCE((v_fields->>'upload_docs_later')::BOOLEAN, FALSE),
                v_now,
                v_now
            )
            RETURNING * INTO v_app;

            IF v_phone_verified_at IS NOT NULL AND v_norm_phone <> '' THEN
                UPDATE public.profiles
                SET phone = COALESCE(NULLIF(phone, ''), v_norm_phone),
                    updated_at = v_now
                WHERE id = v_actor AND (phone IS NULL OR trim(phone) = '');
            END IF;

            RETURN to_jsonb(v_app);
        END IF;
    ELSE
        SELECT * INTO v_app
        FROM public.restaurant_applications
        WHERE id = p_application_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION '404 Not Found: Application % does not exist.', p_application_id;
        END IF;

        IF v_app.applicant_user_id IS DISTINCT FROM v_actor THEN
            RAISE EXCEPTION '403 Forbidden: Only the applicant can edit this application draft.';
        END IF;

        IF v_app.status NOT IN ('DRAFT', 'CHANGES_REQUESTED') THEN
            RAISE EXCEPTION '409 Conflict: Application can only be edited while DRAFT or CHANGES_REQUESTED (current: %).', v_app.status;
        END IF;
    END IF;

    -- Resolve updated phone + verification timestamp
    v_raw_phone := CASE
        WHEN v_fields ? 'owner_phone' THEN NULLIF(trim(COALESCE(v_fields->>'owner_phone', '')), '')
        ELSE v_app.owner_phone
    END;
    v_norm_phone := COALESCE(public.normalize_tz_phone(v_raw_phone), v_raw_phone, v_app.owner_phone);

    v_phone_verified_at := v_app.phone_verified_at;
    IF v_phone_verified_at IS NULL AND v_norm_phone IS NOT NULL AND v_norm_phone <> '' THEN
        IF v_profile.is_phone_verified IS TRUE
           AND COALESCE(public.normalize_tz_phone(v_profile.phone), v_profile.phone) = v_norm_phone THEN
            v_phone_verified_at := COALESCE(v_profile.phone_verified_at, v_now);
        ELSE
            SELECT MAX(oc.created_at) INTO v_phone_verified_at
            FROM public.otp_challenges oc
            WHERE public.normalize_tz_phone(oc.phone) = v_norm_phone
              AND oc.is_verified = TRUE
              AND oc.purpose IN ('RESTAURANT_SIGNUP', 'VENDOR_ACTIVATION', 'CUSTOMER_REGISTRATION', 'CUSTOMER_VERIFICATION');
        END IF;
    END IF;

    IF v_fields ? 'service_offerings' AND jsonb_typeof(v_fields->'service_offerings') = 'array' THEN
        v_offerings := ARRAY(
            SELECT DISTINCT upper(trim(x))
            FROM jsonb_array_elements_text(v_fields->'service_offerings') AS x
            WHERE upper(trim(x)) IN ('DELIVERY', 'PICKUP', 'DINE_IN')
        );
    ELSE
        v_offerings := v_app.service_offerings;
    END IF;

    IF v_fields ? 'current_step' AND NULLIF(v_fields->>'current_step', '') IS NOT NULL THEN
        v_step := LEAST(5, GREATEST(1, (v_fields->>'current_step')::SMALLINT));
    ELSE
        v_step := v_app.current_step;
    END IF;

    UPDATE public.restaurant_applications
    SET
        owner_name = CASE WHEN v_fields ? 'owner_name' THEN COALESCE(NULLIF(trim(v_fields->>'owner_name'), ''), owner_name) ELSE owner_name END,
        owner_phone = COALESCE(v_norm_phone, owner_phone),
        owner_email = CASE WHEN v_fields ? 'owner_email' THEN NULLIF(lower(trim(COALESCE(v_fields->>'owner_email', ''))), '') ELSE owner_email END,
        business_name = CASE WHEN v_fields ? 'business_name' THEN NULLIF(trim(COALESCE(v_fields->>'business_name', '')), '') ELSE business_name END,
        business_type = CASE
            WHEN v_fields ? 'business_type' AND upper(trim(COALESCE(v_fields->>'business_type', ''))) IN ('MAMA_LISHE', 'RESTAURANT', 'CAFE', 'FAST_FOOD', 'BAKERY')
            THEN upper(trim(v_fields->>'business_type'))
            ELSE business_type
        END,
        cuisine_type = CASE WHEN v_fields ? 'cuisine_type' THEN NULLIF(trim(COALESCE(v_fields->>'cuisine_type', '')), '') ELSE cuisine_type END,
        service_offerings = v_offerings,
        neighborhood = CASE WHEN v_fields ? 'neighborhood' THEN NULLIF(trim(COALESCE(v_fields->>'neighborhood', '')), '') ELSE neighborhood END,
        address = CASE WHEN v_fields ? 'address' THEN NULLIF(trim(COALESCE(v_fields->>'address', '')), '') ELSE address END,
        landmark = CASE WHEN v_fields ? 'landmark' THEN NULLIF(trim(COALESCE(v_fields->>'landmark', '')), '') ELSE landmark END,
        region = CASE WHEN v_fields ? 'region' THEN NULLIF(trim(COALESCE(v_fields->>'region', '')), '') ELSE region END,
        district = CASE WHEN v_fields ? 'district' THEN NULLIF(trim(COALESCE(v_fields->>'district', '')), '') ELSE district END,
        ward = CASE WHEN v_fields ? 'ward' THEN NULLIF(trim(COALESCE(v_fields->>'ward', '')), '') ELSE ward END,
        latitude = CASE WHEN v_fields ? 'latitude' THEN CASE WHEN NULLIF(v_fields->>'latitude', '') IS NULL THEN NULL ELSE (v_fields->>'latitude')::DOUBLE PRECISION END ELSE latitude END,
        longitude = CASE WHEN v_fields ? 'longitude' THEN CASE WHEN NULLIF(v_fields->>'longitude', '') IS NULL THEN NULL ELSE (v_fields->>'longitude')::DOUBLE PRECISION END ELSE longitude END,
        has_tin_or_license = CASE WHEN v_fields ? 'has_tin_or_license' THEN COALESCE((v_fields->>'has_tin_or_license')::BOOLEAN, FALSE) ELSE has_tin_or_license END,
        tin_number = CASE WHEN v_fields ? 'tin_number' THEN NULLIF(trim(COALESCE(v_fields->>'tin_number', '')), '') ELSE tin_number END,
        notes = CASE WHEN v_fields ? 'notes' THEN NULLIF(trim(COALESCE(v_fields->>'notes', '')), '') ELSE notes END,
        upload_docs_later = CASE WHEN v_fields ? 'upload_docs_later' THEN COALESCE((v_fields->>'upload_docs_later')::BOOLEAN, FALSE) ELSE upload_docs_later END,
        phone_verified_at = v_phone_verified_at,
        current_step = v_step,
        updated_at = v_now
    WHERE id = v_app.id
    RETURNING * INTO v_app;

    IF v_phone_verified_at IS NOT NULL AND v_norm_phone IS NOT NULL AND v_norm_phone <> '' THEN
        UPDATE public.profiles
        SET phone = COALESCE(NULLIF(phone, ''), v_norm_phone),
            updated_at = v_now
        WHERE id = v_actor AND (phone IS NULL OR trim(phone) = '');
    END IF;

    RETURN to_jsonb(v_app);
END;
$$;

REVOKE ALL ON FUNCTION public.save_restaurant_application_draft(VARCHAR, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_restaurant_application_draft(VARCHAR, JSONB) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. RPC: public.submit_restaurant_application
--    Validates verified phone, map pin inside Dar es Salaam service area, and
--    required fields; transitions DRAFT/CHANGES_REQUESTED -> SUBMITTED; enqueues
--    deduplicated SMS + push + in-app confirmation ('app_submitted:' || id).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_restaurant_application(
    p_application_id VARCHAR(80)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_app public.restaurant_applications%ROWTYPE;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_norm_phone TEXT;
    v_phone_ok BOOLEAN := FALSE;
    v_dedupe TEXT;
    v_lang TEXT := 'sw';
    v_title_en TEXT := 'Application received';
    v_title_sw TEXT := 'Ombi limepokelewa';
    v_body_en TEXT := 'We have received your application. We will get back to you within 1 working day.';
    v_body_sw TEXT := 'Tumepokea ombi lako. Tutakujibu ndani ya siku 1 ya kazi.';
    v_notif_id VARCHAR(80);
    v_token RECORD;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required to submit application.';
    END IF;

    SELECT * INTO v_app
    FROM public.restaurant_applications
    WHERE id = p_application_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Application % does not exist.', p_application_id;
    END IF;

    IF v_app.applicant_user_id IS DISTINCT FROM v_actor THEN
        RAISE EXCEPTION '403 Forbidden: Only the applicant can submit this application.';
    END IF;

    v_dedupe := 'app_submitted:' || v_app.id;

    -- Idempotent re-submission: never send a second SMS/push
    IF v_app.status = 'SUBMITTED' THEN
        RETURN jsonb_build_object(
            'success', TRUE,
            'already_submitted', TRUE,
            'application_id', v_app.id,
            'status', 'SUBMITTED',
            'submitted_at', v_app.submitted_at,
            'dedupe_key', v_dedupe
        );
    END IF;

    IF v_app.status NOT IN ('DRAFT', 'CHANGES_REQUESTED') THEN
        RAISE EXCEPTION '409 Conflict: Application cannot be submitted from status %.', v_app.status;
    END IF;

    -- 1. Required fields check
    IF NULLIF(trim(COALESCE(v_app.owner_name, '')), '') IS NULL THEN
        RAISE EXCEPTION '400 Bad Request: OWNER_NAME_REQUIRED: Owner full name is required.';
    END IF;

    v_norm_phone := public.normalize_tz_phone(v_app.owner_phone);
    IF v_norm_phone IS NULL THEN
        RAISE EXCEPTION '400 Bad Request: OWNER_PHONE_INVALID: A valid Tanzanian phone number is required.';
    END IF;

    -- 2. Verify phone OTP completed
    IF v_app.phone_verified_at IS NOT NULL THEN
        v_phone_ok := TRUE;
    ELSE
        SELECT EXISTS (
            SELECT 1 FROM public.profiles pr
            WHERE pr.id = v_actor
              AND pr.is_phone_verified = TRUE
              AND public.normalize_tz_phone(pr.phone) = v_norm_phone
        ) INTO v_phone_ok;

        IF NOT v_phone_ok THEN
            SELECT EXISTS (
                SELECT 1 FROM public.otp_challenges oc
                WHERE public.normalize_tz_phone(oc.phone) = v_norm_phone
                  AND oc.is_verified = TRUE
                  AND oc.purpose IN ('RESTAURANT_SIGNUP', 'VENDOR_ACTIVATION', 'CUSTOMER_REGISTRATION', 'CUSTOMER_VERIFICATION')
            ) INTO v_phone_ok;
        END IF;
    END IF;

    IF NOT v_phone_ok THEN
        RAISE EXCEPTION '400 Bad Request: PHONE_NOT_VERIFIED: Verify your phone number with OTP before submitting.';
    END IF;

    IF NULLIF(trim(COALESCE(v_app.business_name, '')), '') IS NULL THEN
        RAISE EXCEPTION '400 Bad Request: BUSINESS_NAME_REQUIRED: Restaurant name is required.';
    END IF;

    IF NULLIF(trim(COALESCE(v_app.business_type, '')), '') IS NULL THEN
        RAISE EXCEPTION '400 Bad Request: BUSINESS_TYPE_REQUIRED: Business type is required.';
    END IF;

    IF NULLIF(trim(COALESCE(v_app.cuisine_type, '')), '') IS NULL THEN
        RAISE EXCEPTION '400 Bad Request: CUISINE_REQUIRED: Cuisine type is required.';
    END IF;

    IF v_app.service_offerings IS NULL OR COALESCE(array_length(v_app.service_offerings, 1), 0) = 0 THEN
        RAISE EXCEPTION '400 Bad Request: SERVICE_OFFERINGS_REQUIRED: Select at least one service offering.';
    END IF;

    IF NULLIF(trim(COALESCE(v_app.landmark, v_app.address, '')), '') IS NULL THEN
        RAISE EXCEPTION '400 Bad Request: LANDMARK_REQUIRED: Enter a nearby landmark or address.';
    END IF;

    -- 3. Map pin required & inside Dar es Salaam service area
    IF v_app.latitude IS NULL OR v_app.longitude IS NULL THEN
        RAISE EXCEPTION '400 Bad Request: LOCATION_PIN_REQUIRED: Pin your restaurant on the map before submitting.';
    END IF;

    IF NOT (v_app.latitude BETWEEN -7.25 AND -6.45 AND v_app.longitude BETWEEN 38.85 AND 39.65) THEN
        RAISE EXCEPTION '400 Bad Request: OUTSIDE_SERVICE_AREA: Selected map pin is outside MloHub service area (Dar es Salaam).';
    END IF;

    -- Transition to SUBMITTED
    UPDATE public.restaurant_applications
    SET
        status = 'SUBMITTED',
        owner_phone = v_norm_phone,
        phone_verified_at = COALESCE(phone_verified_at, v_now),
        submitted_at = COALESCE(submitted_at, v_now),
        address = COALESCE(NULLIF(trim(address), ''), NULLIF(trim(landmark), ''), 'Dar es Salaam'),
        neighborhood = COALESCE(NULLIF(trim(neighborhood), ''), NULLIF(trim(ward), ''), NULLIF(trim(district), ''), 'Dar es Salaam'),
        current_step = 5,
        updated_at = v_now
    WHERE id = v_app.id
    RETURNING * INTO v_app;

    -- Backfill applicant profile phone if blank (is_phone_verified stays strictly service_role-governed)
    UPDATE public.profiles
    SET phone = COALESCE(NULLIF(phone, ''), v_norm_phone),
        updated_at = v_now
    WHERE id = v_actor AND (phone IS NULL OR trim(phone) = '');

    SELECT CASE WHEN lower(COALESCE(language, 'sw')) = 'en' THEN 'en' ELSE 'sw' END
    INTO v_lang
    FROM public.profiles
    WHERE id = v_actor;

    -- Enqueue outbox event with strict dedupe_key = 'app_submitted:' || id
    PERFORM public.emit_notification_event(
        p_event_type := 'APPLICATION_SUBMITTED'::public.notification_event_type_enum,
        p_aggregate_type := 'APPLICATION',
        p_aggregate_id := v_app.id,
        p_payload := jsonb_build_object(
            'application_id', v_app.id,
            'applicant_user_id', v_actor,
            'business_name', v_app.business_name,
            'owner_phone', v_norm_phone,
            'dedupe_key', v_dedupe
        ),
        p_idempotency_key := v_dedupe,
        p_priority := 'HIGH'::public.notification_priority_enum,
        p_communication_class := 'TRANSACTIONAL'::public.communication_class_enum
    );

    -- Create deduplicated in-app notification + queued PUSH & SMS delivery intents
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
        v_actor,
        'APPLICATION_SUBMITTED',
        'SYSTEM'::public.notification_category_enum,
        v_title_en,
        v_title_sw,
        v_body_en,
        v_body_sw,
        'OPEN_APPLICATION_STATUS',
        jsonb_build_object('application_id', v_app.id, 'business_name', v_app.business_name),
        'TRANSACTIONAL'::public.communication_class_enum,
        'HIGH'::public.notification_priority_enum,
        v_lang,
        v_dedupe
    )
    ON CONFLICT (user_id, dedupe_key) DO NOTHING
    RETURNING id INTO v_notif_id;

    IF v_notif_id IS NOT NULL THEN
        -- Queue deduplicated SMS delivery record (dispatched by worker behind SMS_ORDER_UPDATES_ENABLED + SMS_TEST_ALLOWLIST)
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
            v_actor,
            'SMS'::public.notification_channel_enum,
            v_norm_phone,
            'BEEM_NEXTSMS',
            'PENDING'::public.notification_delivery_status_enum,
            v_dedupe,
            'sw',
            v_title_sw,
            v_body_sw
        )
        ON CONFLICT (idempotency_key) DO NOTHING;

        -- Queue deduplicated PUSH deliveries for any registered Expo tokens
        FOR v_token IN
            SELECT id, expo_token
            FROM public.push_tokens
            WHERE user_id = v_actor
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
                v_actor,
                'PUSH'::public.notification_channel_enum,
                v_token.expo_token,
                'EXPO_PUSH',
                'PENDING'::public.notification_delivery_status_enum,
                v_dedupe || ':push:' || v_token.id,
                v_lang,
                CASE WHEN v_lang = 'en' THEN v_title_en ELSE v_title_sw END,
                CASE WHEN v_lang = 'en' THEN v_body_en ELSE v_body_sw END
            )
            ON CONFLICT (idempotency_key) DO NOTHING;
        END LOOP;
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'already_submitted', FALSE,
        'application_id', v_app.id,
        'status', v_app.status,
        'submitted_at', v_app.submitted_at,
        'dedupe_key', v_dedupe
    );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_restaurant_application(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_restaurant_application(VARCHAR) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. UPDATE resolve_event_recipients (from 20261202000003) + TEMPLATES
--    Adds APPLICATION_SUBMITTED routing to the applicant user.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolve_event_recipients(
    p_event_type VARCHAR(50),
    p_aggregate_type VARCHAR(50),
    p_aggregate_id VARCHAR(80),
    p_payload JSONB
)
RETURNS TABLE (
    recipient_user_id UUID,
    recipient_role VARCHAR(50),
    preferred_language VARCHAR(10)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF p_event_type = 'APPLICATION_SUBMITTED' OR p_aggregate_type = 'APPLICATION' THEN
        RETURN QUERY
        SELECT
            ra.applicant_user_id AS recipient_user_id,
            'RESTAURANT_OWNER'::VARCHAR(50),
            COALESCE(pr.language, 'sw')::VARCHAR(10)
        FROM public.restaurant_applications ra
        LEFT JOIN public.profiles pr ON pr.id = ra.applicant_user_id
        WHERE ra.id = p_aggregate_id
          AND ra.applicant_user_id IS NOT NULL;
        RETURN;
    END IF;

    IF p_event_type = 'BRANCH_AUTO_PAUSED' THEN
        RETURN QUERY
        SELECT DISTINCT
            COALESCE(r.owner_id, rm_owner.user_id) AS recipient_user_id,
            'RESTAURANT_OWNER'::VARCHAR(50),
            COALESCE(pr.language, 'sw')::VARCHAR(10)
        FROM public.restaurant_branches rb
        JOIN public.restaurants r ON r.id = rb.restaurant_id
        LEFT JOIN LATERAL (
            SELECT rm.user_id
            FROM public.restaurant_members rm
            WHERE rm.restaurant_id = r.id
              AND rm.role = 'OWNER'
              AND rm.is_active = TRUE
            ORDER BY rm.is_primary_owner DESC NULLS LAST, rm.created_at ASC
            LIMIT 1
        ) rm_owner ON TRUE
        LEFT JOIN public.profiles pr ON pr.id = COALESCE(r.owner_id, rm_owner.user_id)
        WHERE rb.id::TEXT = p_aggregate_id
          AND COALESCE(r.owner_id, rm_owner.user_id) IS NOT NULL;
        RETURN;
    END IF;

    IF p_event_type = 'RESTAURANT_NEW_PAID_ORDER' THEN
        RETURN QUERY
        SELECT DISTINCT
            rm.user_id,
            'RESTAURANT_STAFF'::VARCHAR(50),
            COALESCE(pr.language, 'sw')::VARCHAR(10)
        FROM public.orders o
        JOIN public.restaurant_members rm ON rm.restaurant_id = o.restaurant_id
        LEFT JOIN public.profiles pr ON pr.id = rm.user_id
        WHERE o.id = p_aggregate_id
          AND rm.is_active = TRUE
          AND COALESCE(rm.status, 'ACTIVE') = 'ACTIVE'
          AND public.has_restaurant_permission(rm.user_id, o.restaurant_id, 'VIEW_ORDERS');
        RETURN;
    END IF;

    IF p_event_type = 'RESTAURANT_PAYMENT_CAPTURED' THEN
        RETURN QUERY
        SELECT DISTINCT rm.user_id, 'RESTAURANT_STAFF'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.orders o
        JOIN public.restaurant_members rm ON rm.restaurant_id = o.restaurant_id
        WHERE o.id = p_aggregate_id
          AND rm.is_active = TRUE
          AND (
              rm.role = 'OWNER'
              OR (rm.role = 'MANAGER' AND (
                  'ALL' = ANY(rm.permissions)
                  OR 'FINANCE' = ANY(rm.permissions)
                  OR 'MANAGE_FINANCE' = ANY(rm.permissions)
                  OR 'VIEW_FINANCE' = ANY(rm.permissions)
              ))
          );
        RETURN;
    END IF;

    IF p_aggregate_type = 'ORDER' THEN
        RETURN QUERY
        SELECT o.user_id, 'CUSTOMER'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.orders o
        WHERE o.id = p_aggregate_id;

        RETURN QUERY
        SELECT rm.user_id, 'RESTAURANT_STAFF'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.orders o
        JOIN public.restaurant_members rm ON rm.restaurant_id = o.restaurant_id
        WHERE o.id = p_aggregate_id
          AND rm.is_active = TRUE
          AND ('ALL' = ANY(rm.permissions) OR 'ORDERS' = ANY(rm.permissions) OR rm.role IN ('OWNER', 'MANAGER'));

    ELSIF p_aggregate_type = 'RESERVATION' THEN
        RETURN QUERY
        SELECT r.user_id, 'CUSTOMER'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.reservations r
        WHERE r.id = p_aggregate_id;

        RETURN QUERY
        SELECT rm.user_id, 'RESTAURANT_STAFF'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.reservations r
        JOIN public.restaurant_members rm ON rm.restaurant_id = r.restaurant_id
        WHERE r.id = p_aggregate_id
          AND rm.is_active = TRUE
          AND ('ALL' = ANY(rm.permissions) OR 'RESERVATIONS' = ANY(rm.permissions) OR rm.role IN ('OWNER', 'MANAGER'));

    ELSIF p_aggregate_type = 'CUSTOM_MEAL' THEN
        RETURN QUERY
        SELECT cmr.user_id, 'CUSTOMER'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.custom_meal_requests cmr
        WHERE cmr.id = p_aggregate_id;

        IF p_payload ? 'target_restaurant_id' THEN
            RETURN QUERY
            SELECT rm.user_id, 'RESTAURANT_STAFF'::VARCHAR(50), 'sw'::VARCHAR(10)
            FROM public.restaurant_members rm
            WHERE rm.restaurant_id = (p_payload->>'target_restaurant_id')::VARCHAR(80)
              AND rm.is_active = TRUE
              AND ('ALL' = ANY(rm.permissions) OR 'CUSTOM_MEALS' = ANY(rm.permissions) OR rm.role IN ('OWNER', 'MANAGER'));
        END IF;

    ELSIF p_aggregate_type = 'SETTLEMENT' THEN
        RETURN QUERY
        SELECT rm.user_id, 'RESTAURANT_STAFF'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.merchant_settlements ms
        JOIN public.restaurant_members rm ON rm.restaurant_id = ms.restaurant_id
        WHERE ms.id = p_aggregate_id::UUID
          AND rm.is_active = TRUE
          AND (rm.role = 'OWNER' OR 'ALL' = ANY(rm.permissions) OR 'FINANCE' = ANY(rm.permissions));

    ELSIF p_aggregate_type = 'PAYMENT' THEN
        RETURN QUERY
        SELECT p.user_id, 'CUSTOMER'::VARCHAR(50), 'sw'::VARCHAR(10)
        FROM public.payments p
        WHERE p.id = p_aggregate_id;

    ELSIF p_aggregate_type = 'USER' THEN
        RETURN QUERY
        SELECT p_aggregate_id::UUID, 'CUSTOMER'::VARCHAR(50), 'sw'::VARCHAR(10);
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_event_recipients(VARCHAR, VARCHAR, VARCHAR, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_event_recipients(VARCHAR, VARCHAR, VARCHAR, JSONB) TO service_role;

INSERT INTO public.notification_templates (event_type, channel, locale, title_template, body_template, allowlisted_keys, is_active)
VALUES
('APPLICATION_SUBMITTED', 'IN_APP', 'sw',
 'Ombi limepokelewa',
 'Tumepokea ombi lako. Tutakujibu ndani ya siku 1 ya kazi.',
 ARRAY['application_id', 'business_name'], TRUE),
('APPLICATION_SUBMITTED', 'IN_APP', 'en',
 'Application received',
 'We have received your application. We will get back to you within 1 working day.',
 ARRAY['application_id', 'business_name'], TRUE),
('APPLICATION_SUBMITTED', 'PUSH', 'sw',
 'Ombi limepokelewa',
 'Tumepokea ombi lako. Tutakujibu ndani ya siku 1 ya kazi.',
 ARRAY['application_id', 'business_name'], TRUE),
('APPLICATION_SUBMITTED', 'PUSH', 'en',
 'Application received',
 'We have received your application. We will get back to you within 1 working day.',
 ARRAY['application_id', 'business_name'], TRUE)
ON CONFLICT (event_type, channel, locale) DO UPDATE
SET title_template = EXCLUDED.title_template,
    body_template = EXCLUDED.body_template,
    allowlisted_keys = EXCLUDED.allowlisted_keys,
    is_active = TRUE;

COMMIT;
