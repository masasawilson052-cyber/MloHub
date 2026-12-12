-- Migration: 20261212000001_p0_safety_phone_limits_prices.sql
-- Prompt P0-1: Safety fixes before new features:
--   1. Phone swap protection:
--      - Track verified_at & verified_by_user_id on otp_challenges, and verified_phone on restaurant_applications.
--      - Recreate save_restaurant_application_draft (from 20261202000011): when owner_phone changes
--        from stored value, reset phone_verified_at & verified_phone to NULL unless that exact new
--        phone has a verified OTP for this same user within the last 30 minutes.
--      - Recreate submit_restaurant_application (from 20261202000010): require phone_verified_at IS NOT NULL
--        AND normalized verified_phone = normalized owner_phone.
--   2. Daily limits private:
--      - REVOKE SELECT ON public.branch_menu_items FROM PUBLIC, anon, authenticated;
--        GRANT SELECT on every column EXCEPT daily_limit to anon and authenticated.
--   3. Prices only through audited paths:
--      - Add update_menu_item_base_price_secure(p_menu_item_id, p_price_tzs, p_confirm_large_change)
--        with MANAGE_MENU check, >50% confirmation guard, single-branch sync, and menu_verifications audit.
--      - Lock price_tzs against direct UPDATE from authenticated on menu_items and branch_menu_items
--        (INSERT of new dishes stays allowed).

BEGIN;

-- ============================================================================
-- 1. PHONE SWAP PROTECTION SCHEMA + FUNCTIONS
-- ============================================================================

ALTER TABLE public.otp_challenges
    ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS verified_by_user_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_otp_challenges_phone_user_verified
    ON public.otp_challenges (phone, verified_by_user_id, verified_at DESC)
    WHERE is_verified = TRUE;

ALTER TABLE public.restaurant_applications
    ADD COLUMN IF NOT EXISTS verified_phone VARCHAR(30) NULL;

-- Backfill existing verified applications so already-verified drafts/applications stay valid
UPDATE public.restaurant_applications
SET verified_phone = public.normalize_tz_phone(owner_phone)
WHERE phone_verified_at IS NOT NULL
  AND verified_phone IS NULL
  AND owner_phone IS NOT NULL
  AND trim(owner_phone) <> '';

-- Recreate save_restaurant_application_draft from LATEST definition (20261202000011)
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
    v_stored_phone TEXT;
    v_phone_changed BOOLEAN := FALSE;
    v_phone_verified_at TIMESTAMPTZ := NULL;
    v_verified_phone VARCHAR(30) := NULL;
    v_otp_rec RECORD;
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
                v_verified_phone := v_norm_phone;
            ELSIF v_norm_phone <> '' THEN
                SELECT oc.id, COALESCE(oc.verified_at, oc.created_at) AS verified_ts, oc.verified_by_user_id
                INTO v_otp_rec
                FROM public.otp_challenges oc
                WHERE public.normalize_tz_phone(oc.phone) = v_norm_phone
                  AND oc.is_verified = TRUE
                  AND oc.invalidated_at IS NULL
                  AND COALESCE(oc.verified_at, oc.created_at) >= v_now - INTERVAL '30 minutes'
                  AND (oc.verified_by_user_id = v_actor OR oc.verified_by_user_id IS NULL)
                  AND oc.purpose IN ('RESTAURANT_SIGNUP', 'VENDOR_ACTIVATION', 'CUSTOMER_REGISTRATION', 'CUSTOMER_VERIFICATION')
                ORDER BY COALESCE(oc.verified_at, oc.created_at) DESC
                LIMIT 1;

                IF FOUND THEN
                    v_phone_verified_at := v_otp_rec.verified_ts;
                    v_verified_phone := v_norm_phone;
                    IF v_otp_rec.verified_by_user_id IS NULL THEN
                        UPDATE public.otp_challenges
                        SET verified_by_user_id = v_actor
                        WHERE id = v_otp_rec.id AND verified_by_user_id IS NULL;
                    END IF;
                END IF;
            END IF;

            INSERT INTO public.restaurant_applications (
                id, applicant_user_id, owner_name, owner_phone, owner_email,
                business_name, business_type, cuisine_type, service_offerings,
                neighborhood, address, landmark, region, district, ward,
                latitude, longitude, has_tin_or_license, tin_number, notes,
                status, phone_verified_at, verified_phone, current_step, upload_docs_later,
                created_at, updated_at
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
                v_verified_phone,
                LEAST(6, GREATEST(1, COALESCE((v_fields->>'current_step')::SMALLINT, 1))),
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

    v_stored_phone := COALESCE(
        public.normalize_tz_phone(v_app.owner_phone),
        NULLIF(trim(COALESCE(v_app.owner_phone, '')), '')
    );

    v_raw_phone := CASE
        WHEN v_fields ? 'owner_phone' THEN NULLIF(trim(COALESCE(v_fields->>'owner_phone', '')), '')
        ELSE v_app.owner_phone
    END;
    v_norm_phone := COALESCE(public.normalize_tz_phone(v_raw_phone), v_raw_phone, v_app.owner_phone);

    v_phone_changed := (v_fields ? 'owner_phone') AND (v_norm_phone IS DISTINCT FROM v_stored_phone);

    IF v_phone_changed THEN
        -- Phone swap guard: changing owner_phone clears verification UNLESS the exact new phone
        -- has a verified OTP for this same user within the last 30 minutes.
        v_phone_verified_at := NULL;
        v_verified_phone := NULL;

        IF v_norm_phone IS NOT NULL AND v_norm_phone <> '' THEN
            SELECT oc.id, COALESCE(oc.verified_at, oc.created_at) AS verified_ts
            INTO v_otp_rec
            FROM public.otp_challenges oc
            WHERE public.normalize_tz_phone(oc.phone) = v_norm_phone
              AND oc.is_verified = TRUE
              AND oc.invalidated_at IS NULL
              AND oc.verified_by_user_id = v_actor
              AND COALESCE(oc.verified_at, oc.created_at) >= v_now - INTERVAL '30 minutes'
              AND oc.purpose IN ('RESTAURANT_SIGNUP', 'VENDOR_ACTIVATION', 'CUSTOMER_REGISTRATION', 'CUSTOMER_VERIFICATION')
            ORDER BY COALESCE(oc.verified_at, oc.created_at) DESC
            LIMIT 1;

            IF FOUND THEN
                v_phone_verified_at := v_otp_rec.verified_ts;
                v_verified_phone := v_norm_phone;
            END IF;
        END IF;
    ELSE
        -- Phone did not change: keep verification ONLY if verified_phone matches owner_phone
        IF v_app.phone_verified_at IS NOT NULL
           AND COALESCE(public.normalize_tz_phone(v_app.verified_phone), NULLIF(trim(COALESCE(v_app.verified_phone, '')), '')) = v_norm_phone THEN
            v_phone_verified_at := v_app.phone_verified_at;
            v_verified_phone := v_norm_phone;
        ELSE
            v_phone_verified_at := NULL;
            v_verified_phone := NULL;

            IF v_norm_phone IS NOT NULL AND v_norm_phone <> '' THEN
                SELECT oc.id, COALESCE(oc.verified_at, oc.created_at) AS verified_ts
                INTO v_otp_rec
                FROM public.otp_challenges oc
                WHERE public.normalize_tz_phone(oc.phone) = v_norm_phone
                  AND oc.is_verified = TRUE
                  AND oc.invalidated_at IS NULL
                  AND oc.verified_by_user_id = v_actor
                  AND COALESCE(oc.verified_at, oc.created_at) >= v_now - INTERVAL '30 minutes'
                  AND oc.purpose IN ('RESTAURANT_SIGNUP', 'VENDOR_ACTIVATION', 'CUSTOMER_REGISTRATION', 'CUSTOMER_VERIFICATION')
                ORDER BY COALESCE(oc.verified_at, oc.created_at) DESC
                LIMIT 1;

                IF FOUND THEN
                    v_phone_verified_at := v_otp_rec.verified_ts;
                    v_verified_phone := v_norm_phone;
                END IF;
            END IF;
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
        v_step := LEAST(6, GREATEST(1, (v_fields->>'current_step')::SMALLINT));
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
        verified_phone = v_verified_phone,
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

-- Recreate submit_restaurant_application from LATEST definition (20261202000010)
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

    -- 2. Strict phone verification check: phone_verified_at must be set AND verified_phone must equal owner_phone
    v_phone_ok := (
        v_app.phone_verified_at IS NOT NULL
        AND COALESCE(public.normalize_tz_phone(v_app.verified_phone), NULLIF(trim(COALESCE(v_app.verified_phone, '')), '')) = v_norm_phone
    );

    IF NOT v_phone_ok THEN
        RAISE EXCEPTION '400 Bad Request: PHONE_NOT_VERIFIED: Verify your phone number with OTP before submitting. / Thibitisha namba yako ya simu kwa OTP kabla ya kuwasilisha.';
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
        phone_verified_at = v_app.phone_verified_at,
        verified_phone = v_norm_phone,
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

-- ============================================================================
-- 2. DAILY LIMITS PRIVATE (COLUMN-LEVEL SELECT ON public.branch_menu_items)
--    Staff read daily_limit ONLY via get_today_item_availability (SECURITY DEFINER,
--    guarded by MANAGE_MENU / VIEW_ORDERS / admin).
--    Public customers keep using branch_menu_item_overrides + get_today_item_availability_public.
-- ============================================================================

REVOKE SELECT ON public.branch_menu_items FROM PUBLIC, anon, authenticated;

GRANT SELECT (
    id,
    branch_id,
    menu_item_id,
    price_tzs,
    is_available,
    stock_status,
    last_price_verified_at,
    last_availability_verified_at,
    updated_at,
    operational_status,
    unavailable_until,
    unavailable_reason,
    daypart_start,
    daypart_end
) ON public.branch_menu_items TO anon, authenticated;

GRANT SELECT ON public.branch_menu_items TO service_role;

-- ============================================================================
-- 3. PRICES ONLY THROUGH AUDITED PATHS
--    - New RPC: update_menu_item_base_price_secure(p_menu_item_id, p_price_tzs, p_confirm_large_change)
--    - Lock UPDATE on price_tzs for authenticated on menu_items and branch_menu_items
-- ============================================================================

CREATE OR REPLACE FUNCTION public.update_menu_item_base_price_secure(
    p_menu_item_id         VARCHAR(80),
    p_price_tzs            INTEGER,
    p_confirm_large_change BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_is_admin BOOLEAN := FALSE;
    v_item RECORD;
    v_old_price INTEGER := 0;
    v_active_branch_count INTEGER := 0;
    v_single_branch_id UUID := NULL;
    v_synced_branch BOOLEAN := FALSE;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF p_price_tzs IS NULL OR p_price_tzs <= 0 THEN
        RAISE EXCEPTION '400 Bad Request: Price must be a positive integer in TZS.';
    END IF;

    SELECT id, restaurant_id, price_tzs
    INTO v_item
    FROM public.menu_items
    WHERE id = p_menu_item_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Menu item % does not exist.', p_menu_item_id;
    END IF;

    v_is_admin := public.is_admin(v_actor);

    IF NOT v_is_admin AND NOT public.has_restaurant_permission(v_actor, v_item.restaurant_id, 'MANAGE_MENU') THEN
        RAISE EXCEPTION '403 Forbidden: MANAGE_MENU permission required to update menu prices.';
    END IF;

    v_old_price := COALESCE(v_item.price_tzs, 0);

    IF v_old_price > 0
       AND ABS(p_price_tzs - v_old_price)::NUMERIC / v_old_price::NUMERIC > 0.50
       AND NOT COALESCE(p_confirm_large_change, FALSE) THEN
        RAISE EXCEPTION '409 Conflict: LARGE_PRICE_CHANGE_CONFIRMATION_REQUIRED: Price change (% -> % TZS) exceeds 50%%. Confirm to proceed.', v_old_price, p_price_tzs;
    END IF;

    UPDATE public.menu_items
    SET price_tzs = p_price_tzs,
        last_price_verified_at = v_now,
        updated_at = v_now
    WHERE id = p_menu_item_id;

    SELECT COUNT(*)::INTEGER INTO v_active_branch_count
    FROM public.restaurant_branches
    WHERE restaurant_id = v_item.restaurant_id
      AND is_active = TRUE;

    IF v_active_branch_count = 1 THEN
        SELECT id INTO v_single_branch_id
        FROM public.restaurant_branches
        WHERE restaurant_id = v_item.restaurant_id
          AND is_active = TRUE
        ORDER BY created_at ASC
        LIMIT 1;

        INSERT INTO public.branch_menu_items (
            branch_id,
            menu_item_id,
            price_tzs,
            last_price_verified_at,
            updated_at
        ) VALUES (
            v_single_branch_id,
            p_menu_item_id,
            p_price_tzs,
            v_now,
            v_now
        )
        ON CONFLICT (branch_id, menu_item_id) DO UPDATE
        SET price_tzs = EXCLUDED.price_tzs,
            last_price_verified_at = v_now,
            updated_at = v_now;

        v_synced_branch := TRUE;
    END IF;

    INSERT INTO public.menu_verifications (
        restaurant_id,
        branch_id,
        menu_item_id,
        verification_type,
        verified_by,
        verification_source,
        previous_value,
        verified_value,
        created_at
    ) VALUES (
        v_item.restaurant_id,
        v_single_branch_id,
        p_menu_item_id,
        'PRICE',
        v_actor,
        CASE WHEN v_is_admin THEN 'ADMIN' ELSE 'RESTAURANT' END,
        jsonb_build_object(
            'price_tzs', v_old_price
        ),
        jsonb_build_object(
            'price_tzs', p_price_tzs,
            'synced_single_branch', v_synced_branch,
            'confirmed_large_change', COALESCE(p_confirm_large_change, FALSE)
        ),
        v_now
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'menu_item_id', p_menu_item_id,
        'previous_price_tzs', v_old_price,
        'price_tzs', p_price_tzs,
        'synced_single_branch', v_synced_branch,
        'verified_at', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION public.update_menu_item_base_price_secure(VARCHAR, INTEGER, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_menu_item_base_price_secure(VARCHAR, INTEGER, BOOLEAN) TO authenticated, service_role;

-- Lock price_tzs against direct client UPDATE on menu_items and branch_menu_items.
-- PostgreSQL requires revoking table-level UPDATE before granting column-level UPDATE on
-- allowed non-price columns. INSERT remains permitted so new dishes can still be created.
REVOKE UPDATE ON public.menu_items FROM PUBLIC, anon, authenticated;

GRANT UPDATE (
    category_id,
    name_en,
    name_sw,
    description_en,
    description_sw,
    photo_url,
    photo_card_url,
    stock_quantity,
    is_available,
    is_archived,
    estimated_prep_time_minutes,
    dietary_tags,
    spice_level,
    updated_at,
    last_availability_verified_at,
    item_name,
    stock_status,
    unavailable_until,
    daypart_start,
    daypart_end
) ON public.menu_items TO authenticated;

GRANT UPDATE ON public.menu_items TO service_role;

REVOKE UPDATE ON public.branch_menu_items FROM PUBLIC, anon, authenticated;

GRANT UPDATE (
    is_available,
    stock_status,
    last_availability_verified_at,
    updated_at,
    operational_status,
    unavailable_until,
    unavailable_reason,
    daypart_start,
    daypart_end
) ON public.branch_menu_items TO authenticated;

GRANT UPDATE ON public.branch_menu_items TO service_role;

COMMIT;
