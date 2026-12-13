-- ============================================================================
-- Prompt P3-6: Reliable Ticket Printing, 10-Minute Sign-Up Without Waiting
-- for SMS, Admin Call Phone Verification, and Configurable Document Requirements
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. PRINTING SETTINGS & ORDER PRINT COUNT
-- ----------------------------------------------------------------------------
ALTER TABLE public.restaurant_branches
    ADD COLUMN IF NOT EXISTS ticket_paper_width_mm INTEGER NOT NULL DEFAULT 80
        CHECK (ticket_paper_width_mm IN (58, 80)),
    ADD COLUMN IF NOT EXISTS ticket_language VARCHAR(5) NOT NULL DEFAULT 'sw'
        CHECK (ticket_language IN ('en', 'sw')),
    ADD COLUMN IF NOT EXISTS printer_mode VARCHAR(20) NOT NULL DEFAULT 'BROWSER'
        CHECK (printer_mode IN ('BROWSER', 'BLE'));

ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS print_count INTEGER NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.update_branch_printer_settings_secure(
    p_branch_id       UUID,
    p_printer_mode    TEXT DEFAULT NULL,
    p_paper_width_mm  INTEGER DEFAULT NULL,
    p_ticket_language TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_restaurant_id VARCHAR(80);
    v_role TEXT := NULL;
    v_is_admin BOOLEAN := FALSE;
    v_branch RECORD;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION '401 Unauthorized: Authentication required.'; END IF;
    SELECT b.restaurant_id INTO v_restaurant_id FROM public.restaurant_branches b WHERE b.id = p_branch_id;
    IF v_restaurant_id IS NULL THEN RAISE EXCEPTION '404 Not Found: Branch not found.'; END IF;

    v_is_admin := public.is_admin(v_uid);
    SELECT rm.role::TEXT INTO v_role FROM public.restaurant_members rm
    WHERE rm.restaurant_id = v_restaurant_id AND rm.user_id = v_uid AND rm.is_active = TRUE LIMIT 1;
    IF NOT v_is_admin AND v_role IS NULL AND EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id = v_restaurant_id AND r.owner_user_id = v_uid) THEN
        v_role := 'OWNER';
    END IF;
    IF NOT v_is_admin AND COALESCE(v_role, '') NOT IN ('OWNER', 'MANAGER') THEN
        RAISE EXCEPTION '403 Forbidden: Only owner or manager can update printer settings.';
    END IF;

    IF p_printer_mode IS NOT NULL AND p_printer_mode NOT IN ('BROWSER', 'BLE') THEN
        RAISE EXCEPTION '400 Bad Request: printer_mode must be BROWSER or BLE.';
    END IF;
    IF p_paper_width_mm IS NOT NULL AND p_paper_width_mm NOT IN (58, 80) THEN
        RAISE EXCEPTION '400 Bad Request: paper_width_mm must be 58 or 80.';
    END IF;
    IF p_ticket_language IS NOT NULL AND p_ticket_language NOT IN ('en', 'sw') THEN
        RAISE EXCEPTION '400 Bad Request: ticket_language must be en or sw.';
    END IF;

    UPDATE public.restaurant_branches
    SET printer_mode = COALESCE(p_printer_mode, printer_mode),
        ticket_paper_width_mm = COALESCE(p_paper_width_mm, ticket_paper_width_mm),
        ticket_language = COALESCE(p_ticket_language, ticket_language),
        updated_at = clock_timestamp()
    WHERE id = p_branch_id
    RETURNING printer_mode, ticket_paper_width_mm, ticket_language INTO v_branch;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_uid, 'BRANCH_PRINTER_SETTINGS_UPDATED', 'BRANCH', p_branch_id::TEXT,
        jsonb_build_object(
            'printer_mode', v_branch.printer_mode,
            'ticket_paper_width_mm', v_branch.ticket_paper_width_mm,
            'ticket_language', v_branch.ticket_language
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'branch_id', p_branch_id,
        'printer_mode', v_branch.printer_mode,
        'ticket_paper_width_mm', v_branch.ticket_paper_width_mm,
        'ticket_language', v_branch.ticket_language
    );
END;
$$;

REVOKE ALL ON FUNCTION public.update_branch_printer_settings_secure(UUID, TEXT, INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_branch_printer_settings_secure(UUID, TEXT, INTEGER, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.increment_order_print_count_secure(p_order_id VARCHAR(80))
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_rest_id VARCHAR(80);
    v_new_count INTEGER;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION '401 Unauthorized: Authentication required.'; END IF;
    SELECT o.restaurant_id INTO v_rest_id FROM public.orders o WHERE o.id = p_order_id;
    IF v_rest_id IS NULL THEN RAISE EXCEPTION '404 Not Found: Order not found.'; END IF;
    IF NOT public.is_admin(v_uid) AND NOT public.is_restaurant_member(v_rest_id) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
    END IF;

    UPDATE public.orders
    SET print_count = COALESCE(print_count, 0) + 1
    WHERE id = p_order_id
    RETURNING print_count INTO v_new_count;

    RETURN jsonb_build_object('success', TRUE, 'order_id', p_order_id, 'print_count', v_new_count);
END;
$$;

REVOKE ALL ON FUNCTION public.increment_order_print_count_secure(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.increment_order_print_count_secure(VARCHAR) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. PHONE VERIFICATION WITHOUT WAITING FOR SMS + ADMIN CALL VERIFICATION
-- ----------------------------------------------------------------------------
ALTER TABLE public.restaurant_applications
    ADD COLUMN IF NOT EXISTS phone_verified_by_admin_id UUID NULL REFERENCES auth.users(id),
    ADD COLUMN IF NOT EXISTS phone_verified_method VARCHAR(20) NULL
        CHECK (phone_verified_method IS NULL OR phone_verified_method IN ('SMS_OTP', 'ADMIN_CALL')),
    ADD COLUMN IF NOT EXISTS phone_verification_note TEXT NULL;

-- Recreate submit_restaurant_application from 20261212000001_p0_safety_phone_limits_prices.sql
-- Diff: allows submitting when SMS verification is unavailable (phone_login_enabled = FALSE);
-- keeps strict P0-1 phone verification when SMS is active and never sets verified_phone if unverified.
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
    v_sms_required BOOLEAN := FALSE;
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

    IF v_app.status = 'SUBMITTED' THEN
        RETURN jsonb_build_object(
            'success', TRUE,
            'already_submitted', TRUE,
            'application_id', v_app.id,
            'status', 'SUBMITTED',
            'submitted_at', v_app.submitted_at,
            'phone_verified', (v_app.phone_verified_at IS NOT NULL),
            'dedupe_key', v_dedupe
        );
    END IF;

    IF v_app.status NOT IN ('DRAFT', 'CHANGES_REQUESTED') THEN
        RAISE EXCEPTION '409 Conflict: Application cannot be submitted from status %.', v_app.status;
    END IF;

    IF NULLIF(trim(COALESCE(v_app.owner_name, '')), '') IS NULL THEN
        RAISE EXCEPTION '400 Bad Request: OWNER_NAME_REQUIRED: Owner full name is required.';
    END IF;

    v_norm_phone := public.normalize_tz_phone(v_app.owner_phone);
    IF v_norm_phone IS NULL THEN
        RAISE EXCEPTION '400 Bad Request: OWNER_PHONE_INVALID: A valid Tanzanian phone number is required.';
    END IF;

    -- Check if SMS OTP verification is currently enabled on the platform
    BEGIN
        SELECT COALESCE(phone_login_enabled, FALSE) INTO v_sms_required
        FROM public.platform_operational_settings
        LIMIT 1;
    EXCEPTION WHEN OTHERS THEN
        v_sms_required := FALSE;
    END;

    v_phone_ok := (
        v_app.phone_verified_at IS NOT NULL
        AND COALESCE(public.normalize_tz_phone(v_app.verified_phone), NULLIF(trim(COALESCE(v_app.verified_phone, '')), '')) = v_norm_phone
    );

    IF v_sms_required AND NOT v_phone_ok THEN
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

    IF v_app.latitude IS NULL OR v_app.longitude IS NULL THEN
        RAISE EXCEPTION '400 Bad Request: LOCATION_PIN_REQUIRED: Pin your restaurant on the map before submitting.';
    END IF;

    IF NOT (v_app.latitude BETWEEN -7.25 AND -6.45 AND v_app.longitude BETWEEN 38.85 AND 39.65) THEN
        RAISE EXCEPTION '400 Bad Request: OUTSIDE_SERVICE_AREA: Selected map pin is outside MloHub service area (Dar es Salaam).';
    END IF;

    UPDATE public.restaurant_applications
    SET
        status = 'SUBMITTED',
        owner_phone = v_norm_phone,
        phone_verified_at = CASE WHEN v_phone_ok THEN v_app.phone_verified_at ELSE NULL END,
        verified_phone = CASE WHEN v_phone_ok THEN v_norm_phone ELSE NULL END,
        phone_verified_method = CASE WHEN v_phone_ok THEN COALESCE(v_app.phone_verified_method, 'SMS_OTP') ELSE NULL END,
        submitted_at = COALESCE(submitted_at, v_now),
        address = COALESCE(NULLIF(trim(address), ''), NULLIF(trim(landmark), ''), 'Dar es Salaam'),
        neighborhood = COALESCE(NULLIF(trim(neighborhood), ''), NULLIF(trim(ward), ''), NULLIF(trim(district), ''), 'Dar es Salaam'),
        current_step = 4,
        updated_at = v_now
    WHERE id = v_app.id
    RETURNING * INTO v_app;

    UPDATE public.profiles
    SET phone = COALESCE(NULLIF(phone, ''), v_norm_phone),
        updated_at = v_now
    WHERE id = v_actor AND (phone IS NULL OR trim(phone) = '');

    SELECT CASE WHEN lower(COALESCE(language, 'sw')) = 'en' THEN 'en' ELSE 'sw' END
    INTO v_lang
    FROM public.profiles
    WHERE id = v_actor;

    PERFORM public.emit_notification_event(
        p_event_type := 'APPLICATION_SUBMITTED'::public.notification_event_type_enum,
        p_aggregate_type := 'APPLICATION',
        p_aggregate_id := v_app.id,
        p_payload := jsonb_build_object(
            'application_id', v_app.id,
            'applicant_user_id', v_actor,
            'business_name', v_app.business_name,
            'owner_phone', v_norm_phone,
            'phone_verified', v_phone_ok,
            'dedupe_key', v_dedupe
        ),
        p_idempotency_key := v_dedupe,
        p_priority := 'HIGH'::public.notification_priority_enum,
        p_communication_class := 'TRANSACTIONAL'::public.communication_class_enum
    );

    INSERT INTO public.notifications (
        user_id, type, category, title_en, title_sw, message_en, message_sw,
        action_type, data, communication_class, priority, locale, dedupe_key
    ) VALUES (
        v_actor, 'APPLICATION_SUBMITTED', 'SYSTEM'::public.notification_category_enum,
        v_title_en, v_title_sw, v_body_en, v_body_sw,
        'OPEN_APPLICATION_STATUS',
        jsonb_build_object('application_id', v_app.id, 'business_name', v_app.business_name),
        'TRANSACTIONAL'::public.communication_class_enum, 'HIGH'::public.notification_priority_enum,
        v_lang, v_dedupe
    )
    ON CONFLICT (user_id, dedupe_key) DO NOTHING
    RETURNING id INTO v_notif_id;

    IF v_notif_id IS NOT NULL THEN
        INSERT INTO public.notification_deliveries (
            notification_id, user_id, channel, recipient_address, provider, status,
            idempotency_key, locale, rendered_title, rendered_body
        ) VALUES (
            v_notif_id, v_actor, 'SMS'::public.notification_channel_enum, v_norm_phone,
            'BEEM_NEXTSMS', 'PENDING'::public.notification_delivery_status_enum,
            v_dedupe, 'sw', v_title_sw, v_body_sw
        )
        ON CONFLICT (idempotency_key) DO NOTHING;

        FOR v_token IN
            SELECT id, expo_token FROM public.push_tokens
            WHERE user_id = v_actor AND revoked_at IS NULL AND expo_token IS NOT NULL AND trim(expo_token) <> ''
        LOOP
            INSERT INTO public.notification_deliveries (
                notification_id, user_id, channel, recipient_address, provider, status,
                idempotency_key, locale, rendered_title, rendered_body
            ) VALUES (
                v_notif_id, v_actor, 'PUSH'::public.notification_channel_enum, v_token.expo_token,
                'EXPO_PUSH', 'PENDING'::public.notification_delivery_status_enum,
                v_dedupe || ':push:' || v_token.id, v_lang,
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
        'phone_verified', v_phone_ok,
        'dedupe_key', v_dedupe
    );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_restaurant_application(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_restaurant_application(VARCHAR) TO authenticated, service_role;

-- Admin call phone verification RPC (admin + AAL2, audited)
CREATE OR REPLACE FUNCTION public.record_application_admin_phone_verification_secure(
    p_application_id VARCHAR(80),
    p_note           TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_admin UUID := auth.uid();
    v_app public.restaurant_applications%ROWTYPE;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_norm_phone TEXT;
BEGIN
    IF v_admin IS NULL OR NOT public.is_admin(v_admin) THEN
        RAISE EXCEPTION '403 Forbidden: Admin privileges required.';
    END IF;
    PERFORM public.require_admin_aal2();

    IF NULLIF(trim(COALESCE(p_note, '')), '') IS NULL THEN
        RAISE EXCEPTION '400 Bad Request: A verification call note is required.';
    END IF;

    SELECT * INTO v_app FROM public.restaurant_applications WHERE id = p_application_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Application % not found.', p_application_id;
    END IF;

    IF v_app.applicant_user_id = v_admin THEN
        RAISE EXCEPTION '403 Forbidden: Admin cannot verify their own application.';
    END IF;

    v_norm_phone := COALESCE(public.normalize_tz_phone(v_app.owner_phone), trim(v_app.owner_phone));

    UPDATE public.restaurant_applications
    SET phone_verified_at = v_now,
        verified_phone = v_norm_phone,
        phone_verified_by_admin_id = v_admin,
        phone_verified_method = 'ADMIN_CALL',
        phone_verification_note = trim(p_note),
        updated_at = v_now
    WHERE id = p_application_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_admin, 'APPLICATION_PHONE_VERIFIED_BY_CALL', 'APPLICATION', p_application_id,
        jsonb_build_object(
            'verified_phone', v_norm_phone,
            'verified_at', v_now,
            'note', trim(p_note)
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'application_id', p_application_id,
        'verified_phone', v_norm_phone,
        'phone_verified_method', 'ADMIN_CALL',
        'phone_verified_at', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION public.record_application_admin_phone_verification_secure(VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_application_admin_phone_verification_secure(VARCHAR, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. CONFIGURABLE DOCUMENT REQUIREMENTS (admin-editable, audited)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.document_requirement_configs (
    document_type  VARCHAR(60) PRIMARY KEY,
    required_stage VARCHAR(30) NOT NULL CHECK (required_stage IN ('SUBMIT', 'GO_LIVE', 'FIRST_PAYOUT', 'OPTIONAL')),
    label_en       TEXT NOT NULL,
    label_sw       TEXT NOT NULL,
    help_en        TEXT NULL,
    help_sw        TEXT NULL,
    updated_by     UUID NULL REFERENCES auth.users(id),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.document_requirement_configs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read document requirement configs" ON public.document_requirement_configs;
CREATE POLICY "Public can read document requirement configs"
    ON public.document_requirement_configs FOR SELECT
    TO anon, authenticated
    USING (TRUE);

INSERT INTO public.document_requirement_configs (document_type, required_stage, label_en, label_sw, help_en, help_sw)
VALUES
    ('BUSINESS_LICENSE', 'GO_LIVE', 'Business licence', 'Leseni ya biashara', 'Municipal council or BRELA licence', 'Leseni ya halmashauri au BRELA'),
    ('TIN_DOCUMENT', 'GO_LIVE', 'TIN certificate', 'Cheti cha TIN', 'TRA Tax Identification Number', 'Namba ya mlipakodi (TRA)'),
    ('FOOD_OPERATION_DOCUMENT', 'GO_LIVE', 'Food premises permit', 'Kibali cha chakula', 'TBS or municipal health permit', 'Kibali cha afya au TBS'),
    ('STOREFRONT_PHOTO', 'GO_LIVE', 'Storefront photo', 'Picha ya mbele ya duka', 'Clear photo showing your signboard', 'Picha wazi ikionyesha bango la duka'),
    ('KITCHEN_PHOTO', 'GO_LIVE', 'Kitchen photo', 'Picha ya jiko', 'Photo of your cooking area', 'Picha ya eneo lako la kupikia'),
    ('KITCHEN_VIDEO', 'OPTIONAL', 'Kitchen walk-through video', 'Video ya jikoni (hiari)', 'Optional 20-60s video for Verified Kitchen badge', 'Video ya sekunde 20-60 kwa beji ya Jiko Lililothibitishwa')
ON CONFLICT (document_type) DO NOTHING;

CREATE OR REPLACE FUNCTION public.update_document_requirement_config_secure(
    p_document_type  VARCHAR(60),
    p_required_stage VARCHAR(30)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_admin UUID := auth.uid();
    v_old_stage VARCHAR(30);
BEGIN
    IF v_admin IS NULL OR NOT public.is_admin(v_admin) THEN
        RAISE EXCEPTION '403 Forbidden: Admin privileges required.';
    END IF;
    PERFORM public.require_admin_aal2();

    IF p_required_stage NOT IN ('SUBMIT', 'GO_LIVE', 'FIRST_PAYOUT', 'OPTIONAL') THEN
        RAISE EXCEPTION '400 Bad Request: Invalid required_stage %.', p_required_stage;
    END IF;

    SELECT required_stage INTO v_old_stage
    FROM public.document_requirement_configs
    WHERE document_type = p_document_type;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Document type % not configured.', p_document_type;
    END IF;

    UPDATE public.document_requirement_configs
    SET required_stage = p_required_stage,
        updated_by = v_admin,
        updated_at = clock_timestamp()
    WHERE document_type = p_document_type;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_admin, 'DOCUMENT_REQUIREMENT_CONFIG_UPDATED', 'DOCUMENT_CONFIG', p_document_type,
        jsonb_build_object('old_stage', v_old_stage, 'new_stage', p_required_stage)
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'document_type', p_document_type,
        'old_stage', v_old_stage,
        'new_stage', p_required_stage
    );
END;
$$;

REVOKE ALL ON FUNCTION public.update_document_requirement_config_secure(VARCHAR, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_document_requirement_config_secure(VARCHAR, VARCHAR) TO authenticated, service_role;

COMMIT;
