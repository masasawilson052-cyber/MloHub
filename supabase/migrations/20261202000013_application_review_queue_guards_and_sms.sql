-- Migration: 20261202000013_application_review_queue_guards_and_sms.sql
-- Description:
--   Prompt 28: Application review queue server guards, structured change-request items,
--   no self-approval, required store photos + documents before approval, and bilingual
--   SMS + push notifications on every admin decision with dedupe_key per application +
--   decision + timestamp bucket.
--
--   1. Add requested_change_items JSONB to public.restaurant_applications.
--   2. Add internal helper _enqueue_application_decision_notification(...) enqueuing
--      1 outbox event + 1 in-app notification + 1 SMS + PUSH per decision bucket.
--   3. Harden approve_restaurant_application(p_application_id):
--      - keeps AAL2, is_admin, 3 verified documents, single restaurant/OWNER, audit_logs
--      - blocks admin from approving their own application (reviewer <> applicant)
--      - requires BOTH STOREFRONT and KITCHEN store evidence ACCEPTED by an admin
--      - enqueues APPROVED SMS + push in owner's language.
--   4. Upgrade request_restaurant_application_changes(p_application_id, p_reason, p_items DEFAULT NULL):
--      - drops old 2-arg signature so 2-arg and 3-arg calls never conflict
--      - blocks self-review, records exact rejected items on requested_change_items
--      - logs to audit_logs with items + reason + admin, enqueues CHANGES_REQUESTED SMS + push.
--   5. Harden reject_restaurant_application(p_application_id, p_reason):
--      - keeps AAL2 + is_admin, requires non-empty reason, blocks self-rejection
--      - logs to audit_logs, enqueues REJECTED SMS + push in owner's language.
--   6. Update resolve_event_recipients & seed EN/SW notification templates.

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. STRUCTURED REJECTED ITEMS LIST FOR SEND-BACK FLOW
-- ----------------------------------------------------------------------------
ALTER TABLE public.restaurant_applications
    ADD COLUMN IF NOT EXISTS requested_change_items JSONB NOT NULL DEFAULT '[]'::jsonb;

-- ----------------------------------------------------------------------------
-- 1b. FIX TRIGGER ORDERING: only link store_evidence AFTER restaurant exists
--     (approve_restaurant_application updates application BEFORE inserting restaurant)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.recompute_evidence_distance_on_pin_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rest_id VARCHAR(80);
BEGIN
    IF NEW.latitude IS DISTINCT FROM OLD.latitude OR NEW.longitude IS DISTINCT FROM OLD.longitude THEN
        UPDATE public.restaurant_store_evidence
        SET distance_from_pin_m = public.haversine_distance_m(
                NEW.latitude,
                NEW.longitude,
                captured_lat,
                captured_lng
            ),
            updated_at = NOW()
        WHERE application_id = NEW.id;
    END IF;

    IF NEW.status = 'APPROVED' AND OLD.status IS DISTINCT FROM 'APPROVED' THEN
        v_rest_id := 'rest_' || md5(NEW.id);
        IF EXISTS (SELECT 1 FROM public.restaurants WHERE id = v_rest_id) THEN
            UPDATE public.restaurant_store_evidence
            SET restaurant_id = v_rest_id,
                updated_at = NOW()
            WHERE application_id = NEW.id
              AND restaurant_id IS NULL;

            UPDATE public.restaurants r
            SET lat = COALESCE(r.lat, NEW.latitude),
                lng = COALESCE(r.lng, NEW.longitude),
                kitchen_verified = (
                    EXISTS (SELECT 1 FROM public.restaurant_store_evidence e WHERE e.application_id = NEW.id AND e.kind = 'STOREFRONT' AND e.status = 'ACCEPTED')
                    AND EXISTS (SELECT 1 FROM public.restaurant_store_evidence e WHERE e.application_id = NEW.id AND e.kind = 'KITCHEN' AND e.status = 'ACCEPTED')
                    AND EXISTS (SELECT 1 FROM public.restaurant_store_evidence e WHERE e.application_id = NEW.id AND e.kind = 'VIDEO' AND e.status = 'ACCEPTED')
                ),
                updated_at = NOW()
            WHERE r.id = v_rest_id;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. INTERNAL HELPER: ENQUEUE DECISION SMS + PUSH + IN-APP (DEDUPED PER BUCKET)
--    dedupe_key = 'app_decision:' || p_app_id || ':' || p_decision || ':' || minute_bucket
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._enqueue_application_decision_notification(
    p_app_id VARCHAR(80),
    p_applicant_id UUID,
    p_owner_phone TEXT,
    p_business_name TEXT,
    p_decision VARCHAR(30), -- 'APPROVED' | 'CHANGES_REQUESTED' | 'REJECTED'
    p_reason_en TEXT DEFAULT NULL,
    p_reason_sw TEXT DEFAULT NULL,
    p_items JSONB DEFAULT '[]'::jsonb
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_bucket BIGINT := floor(extract(epoch FROM v_now) / 60)::BIGINT;
    v_dedupe TEXT := 'app_decision:' || p_app_id || ':' || upper(p_decision) || ':' || v_bucket::TEXT;
    v_event_type public.notification_event_type_enum;
    v_lang TEXT := 'sw';
    v_norm_phone TEXT;
    v_name TEXT := COALESCE(NULLIF(trim(COALESCE(p_business_name, '')), ''), 'MloHub');
    v_reason_en TEXT := COALESCE(NULLIF(trim(COALESCE(p_reason_en, '')), ''), 'review notes');
    v_reason_sw TEXT := COALESCE(NULLIF(trim(COALESCE(p_reason_sw, '')), ''), v_reason_en);
    v_title_en TEXT;
    v_title_sw TEXT;
    v_body_en TEXT;
    v_body_sw TEXT;
    v_notif_id VARCHAR(80);
    v_token RECORD;
BEGIN
    IF p_applicant_id IS NULL THEN
        RETURN v_dedupe;
    END IF;

    SELECT CASE WHEN lower(COALESCE(language, 'sw')) = 'en' THEN 'en' ELSE 'sw' END,
           COALESCE(public.normalize_tz_phone(NULLIF(trim(COALESCE(p_owner_phone, '')), '')),
                    public.normalize_tz_phone(phone),
                    NULLIF(trim(COALESCE(p_owner_phone, '')), ''))
    INTO v_lang, v_norm_phone
    FROM public.profiles
    WHERE id = p_applicant_id;

    v_lang := COALESCE(v_lang, 'sw');
    v_norm_phone := COALESCE(v_norm_phone, public.normalize_tz_phone(p_owner_phone), p_owner_phone);

    IF upper(p_decision) = 'APPROVED' THEN
        v_event_type := 'APPLICATION_APPROVED'::public.notification_event_type_enum;
        v_title_en := 'Application approved!';
        v_title_sw := 'Ombi limeidhinishwa!';
        v_body_en := 'Congratulations! Your MloHub application for ' || v_name || ' is approved. Open MloHub to complete setup.';
        v_body_sw := 'Hongera! Ombi lako la ' || v_name || ' limeidhinishwa. Fungua MloHub kukamilisha maandalizi.';
    ELSIF upper(p_decision) = 'CHANGES_REQUESTED' THEN
        v_event_type := 'APPLICATION_CHANGES_REQUESTED'::public.notification_event_type_enum;
        v_title_en := 'Action needed on your application';
        v_title_sw := 'Ombi lako limerudishwa';
        v_body_en := 'Your application was sent back: ' || v_reason_en || '. Open MloHub to fix.';
        v_body_sw := 'Ombi lako limerudishwa: ' || v_reason_sw || '. Fungua MloHub kurekebisha.';
    ELSE
        v_event_type := 'APPLICATION_REJECTED'::public.notification_event_type_enum;
        v_title_en := 'Application not approved';
        v_title_sw := 'Ombi halijaidhinishwa';
        v_body_en := 'Your application was not approved: ' || v_reason_en || '.';
        v_body_sw := 'Ombi lako halijaidhinishwa: ' || v_reason_sw || '.';
    END IF;

    PERFORM public.emit_notification_event(
        p_event_type := v_event_type,
        p_aggregate_type := 'APPLICATION',
        p_aggregate_id := p_app_id,
        p_payload := jsonb_build_object(
            'application_id', p_app_id,
            'applicant_user_id', p_applicant_id,
            'business_name', v_name,
            'owner_phone', v_norm_phone,
            'decision', upper(p_decision),
            'reason_en', v_reason_en,
            'reason_sw', v_reason_sw,
            'body_en', v_body_en,
            'body_sw', v_body_sw,
            'items', COALESCE(p_items, '[]'::jsonb),
            'dedupe_key', v_dedupe
        ),
        p_idempotency_key := v_dedupe,
        p_priority := 'HIGH'::public.notification_priority_enum,
        p_communication_class := 'TRANSACTIONAL'::public.communication_class_enum
    );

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
        p_applicant_id,
        v_event_type::TEXT,
        'SYSTEM'::public.notification_category_enum,
        v_title_en,
        v_title_sw,
        v_body_en,
        v_body_sw,
        'OPEN_APPLICATION_STATUS',
        jsonb_build_object(
            'application_id', p_app_id,
            'decision', upper(p_decision),
            'items', COALESCE(p_items, '[]'::jsonb)
        ),
        'TRANSACTIONAL'::public.communication_class_enum,
        'HIGH'::public.notification_priority_enum,
        v_lang,
        v_dedupe
    )
    ON CONFLICT (user_id, dedupe_key) DO NOTHING
    RETURNING id INTO v_notif_id;

    IF v_notif_id IS NOT NULL THEN
        IF v_norm_phone IS NOT NULL AND trim(v_norm_phone) <> '' THEN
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
                p_applicant_id,
                'SMS'::public.notification_channel_enum,
                v_norm_phone,
                'BEEM_NEXTSMS',
                'PENDING'::public.notification_delivery_status_enum,
                v_dedupe,
                v_lang,
                CASE WHEN v_lang = 'en' THEN v_title_en ELSE v_title_sw END,
                CASE WHEN v_lang = 'en' THEN v_body_en ELSE v_body_sw END
            )
            ON CONFLICT (idempotency_key) DO NOTHING;
        END IF;

        FOR v_token IN
            SELECT id, expo_token
            FROM public.push_tokens
            WHERE user_id = p_applicant_id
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
                p_applicant_id,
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

    RETURN v_dedupe;
END;
$$;

REVOKE ALL ON FUNCTION public._enqueue_application_decision_notification(VARCHAR, UUID, TEXT, TEXT, VARCHAR, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._enqueue_application_decision_notification(VARCHAR, UUID, TEXT, TEXT, VARCHAR, TEXT, TEXT, JSONB) TO service_role;

-- ----------------------------------------------------------------------------
-- 3. HARDEN: public.approve_restaurant_application
--    - AAL2 + is_admin
--    - Reviewer MUST NOT be the applicant (no self-approval)
--    - All 3 legal documents VERIFIED + both required store photos (STOREFRONT,
--      KITCHEN) ACCEPTED by an admin
--    - Enqueues deduplicated APPROVED SMS + push in owner's language
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.approve_restaurant_application(p_application_id VARCHAR(80))
RETURNS JSONB AS $$
DECLARE
    v_app RECORD;
    v_rest_id VARCHAR(80);
    v_applicant UUID;
    v_dedupe TEXT;
BEGIN
    PERFORM public.require_admin_aal2();

    IF NOT public.is_admin(auth.uid()) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    SELECT * INTO v_app FROM public.restaurant_applications WHERE id = p_application_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Application % does not exist.', p_application_id;
    END IF;

    IF v_app.status = 'APPROVED' THEN
        SELECT details->>'restaurant_id' INTO v_rest_id FROM public.audit_logs
        WHERE action='APPROVE_APPLICATION' AND target_id=p_application_id ORDER BY created_at DESC LIMIT 1;
        IF v_rest_id IS NULL THEN RAISE EXCEPTION 'Approved application needs administrator reconciliation.'; END IF;
        RETURN jsonb_build_object(
            'success', TRUE,
            'restaurant_id', v_rest_id,
            'merchant_approved', TRUE,
            'launch_status', 'SETUP_REQUIRED',
            'is_published', FALSE
        );
    END IF;

    IF v_app.status NOT IN ('PENDING', 'SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED') THEN
        RAISE EXCEPTION 'Only pending or submitted applications can be approved.';
    END IF;

    v_applicant := v_app.applicant_user_id;
    IF v_applicant IS NULL THEN
        RAISE EXCEPTION 'Application has no authenticated owner.';
    END IF;

    -- Self-approval guard: reviewer cannot be the applicant
    IF v_applicant = auth.uid() THEN
        RAISE EXCEPTION '403 Forbidden: An administrator cannot approve their own application.';
    END IF;

    -- Gate A Requirement 1: All 3 legal verification documents must be VERIFIED
    IF (
        SELECT count(DISTINCT document_type)
        FROM public.restaurant_verification_documents
        WHERE application_id = p_application_id
          AND document_type IN ('BUSINESS_LICENSE', 'TIN_DOCUMENT', 'FOOD_OPERATION_DOCUMENT')
          AND verification_status = 'VERIFIED'
          AND reviewed_by IS NOT NULL
          AND reviewed_at IS NOT NULL
    ) <> 3
    THEN
        RAISE EXCEPTION 'Required business verification documents must be verified before merchant approval';
    END IF;

    -- Gate A Requirement 2: Both required store photos (STOREFRONT + KITCHEN) must be ACCEPTED
    IF (
        SELECT count(DISTINCT kind)
        FROM public.restaurant_store_evidence
        WHERE application_id = p_application_id
          AND kind IN ('STOREFRONT', 'KITCHEN')
          AND status = 'ACCEPTED'
          AND reviewed_by IS NOT NULL
          AND reviewed_at IS NOT NULL
    ) <> 2
    THEN
        RAISE EXCEPTION 'Required storefront and kitchen photos must be accepted before merchant approval';
    END IF;

    UPDATE public.restaurant_applications
    SET status = 'APPROVED',
        rejection_reason = NULL,
        requested_change_items = '[]'::jsonb,
        reviewed_by = auth.uid(),
        reviewed_at = NOW(),
        updated_at = NOW()
    WHERE id = p_application_id;

    v_rest_id := 'rest_' || md5(p_application_id);

    INSERT INTO public.restaurants (
        id, owner_id, name, slug, cuisine, address, neighborhood,
        is_verified, verification_status, launch_status, is_active, is_published, is_open,
        created_at, updated_at
    ) VALUES (
        v_rest_id, v_applicant, v_app.business_name, v_rest_id,
        COALESCE(v_app.cuisine_type, 'Swahili'),
        COALESCE(v_app.address, 'Dar es Salaam'),
        COALESCE(v_app.neighborhood, 'Mikocheni'),
        FALSE, 'PENDING_VERIFICATION', 'SETUP_REQUIRED', TRUE, FALSE, FALSE,
        NOW(), NOW()
    ) ON CONFLICT (id) DO UPDATE SET
        is_verified = FALSE,
        verification_status = 'PENDING_VERIFICATION',
        launch_status = 'SETUP_REQUIRED',
        is_active = TRUE,
        is_published = FALSE,
        is_open = FALSE,
        updated_at = NOW();

    INSERT INTO public.restaurant_members (
        user_id, restaurant_id, role, is_primary_owner, is_active, permissions, created_at, updated_at
    ) VALUES (
        v_applicant, v_rest_id, 'OWNER', TRUE, TRUE, ARRAY['ALL'], NOW(), NOW()
    ) ON CONFLICT (user_id, restaurant_id) DO UPDATE SET
        role = 'OWNER', is_primary_owner = TRUE, is_active = TRUE, updated_at = NOW();

    UPDATE public.profiles
    SET role = 'RESTAURANT_OWNER',
        roles = ARRAY['CUSTOMER','RESTAURANT_OWNER']::public.user_role_enum[],
        account_type = 'RESTAURANT',
        active_workspace = 'RESTAURANT_OWNER',
        active_restaurant_id = v_rest_id,
        updated_at = NOW()
    WHERE id = v_applicant AND role = 'CUSTOMER';

    UPDATE public.restaurant_verification_documents
    SET restaurant_id = v_rest_id
    WHERE application_id = p_application_id;

    UPDATE public.restaurant_store_evidence
    SET restaurant_id = v_rest_id,
        updated_at = NOW()
    WHERE application_id = p_application_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        auth.uid(),
        'APPROVE_APPLICATION',
        'APPLICATION',
        p_application_id,
        jsonb_build_object(
            'restaurant_id', v_rest_id,
            'applicant_user_id', v_applicant,
            'business_name', v_app.business_name,
            'launch_status', 'SETUP_REQUIRED',
            'verified_docs', 3,
            'accepted_store_photos', 2
        )
    );

    v_dedupe := public._enqueue_application_decision_notification(
        p_application_id,
        v_applicant,
        v_app.owner_phone,
        v_app.business_name,
        'APPROVED',
        NULL,
        NULL,
        '[]'::jsonb
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'restaurant_id', v_rest_id,
        'merchant_approved', TRUE,
        'launch_status', 'SETUP_REQUIRED',
        'is_published', FALSE,
        'dedupe_key', v_dedupe
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.approve_restaurant_application(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_restaurant_application(VARCHAR) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. UPGRADE: public.request_restaurant_application_changes
--    Drops old 2-arg signature to prevent overload ambiguity; accepts optional
--    p_items JSONB listing ONLY the rejected items (auto-derived if omitted).
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.request_restaurant_application_changes(VARCHAR, TEXT);

CREATE OR REPLACE FUNCTION public.request_restaurant_application_changes(
    p_application_id VARCHAR(80),
    p_reason TEXT,
    p_items JSONB DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_app RECORD;
    v_items JSONB := COALESCE(p_items, '[]'::jsonb);
    v_reason_en TEXT;
    v_reason_sw TEXT;
    v_dedupe TEXT;
BEGIN
    PERFORM public.require_admin_aal2();

    IF NOT public.is_admin(auth.uid()) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    SELECT * INTO v_app FROM public.restaurant_applications WHERE id = p_application_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Application % does not exist.', p_application_id;
    END IF;

    IF v_app.applicant_user_id = auth.uid() THEN
        RAISE EXCEPTION '403 Forbidden: An administrator cannot review their own application.';
    END IF;

    -- Auto-collect currently rejected docs & store evidence if p_items not explicitly passed
    IF jsonb_typeof(v_items) <> 'array' OR jsonb_array_length(v_items) = 0 THEN
        SELECT COALESCE(jsonb_agg(item), '[]'::jsonb)
        INTO v_items
        FROM (
            SELECT jsonb_build_object(
                'kind', 'DOCUMENT',
                'key', d.document_type,
                'item_id', d.id::TEXT,
                'reason', COALESCE(d.rejection_reason, trim(COALESCE(p_reason, '')))
            ) AS item
            FROM public.restaurant_verification_documents d
            WHERE d.application_id = p_application_id
              AND d.verification_status = 'REJECTED'
            UNION ALL
            SELECT jsonb_build_object(
                'kind', 'EVIDENCE',
                'key', e.kind,
                'item_id', e.id::TEXT,
                'reason', COALESCE(e.reject_reason, trim(COALESCE(p_reason, '')))
            ) AS item
            FROM public.restaurant_store_evidence e
            WHERE e.application_id = p_application_id
              AND e.status = 'REJECTED'
        ) sub;
    END IF;

    v_reason_en := NULLIF(trim(COALESCE(p_reason, '')), '');
    IF v_reason_en IS NULL THEN
        SELECT string_agg(COALESCE(x->>'label_en', x->>'key') || ': ' || COALESCE(x->>'reason_en', x->>'reason', ''), '; ')
        INTO v_reason_en
        FROM jsonb_array_elements(v_items) AS x;
    END IF;

    IF v_reason_en IS NULL OR length(trim(v_reason_en)) = 0 THEN
        RAISE EXCEPTION '400 Bad Request: Correction reason or at least one rejected item is required.';
    END IF;

    SELECT string_agg(COALESCE(x->>'label_sw', x->>'label_en', x->>'key') || ' (' || COALESCE(x->>'reason_sw', x->>'reason_en', x->>'reason', '') || ')', '; ')
    INTO v_reason_sw
    FROM jsonb_array_elements(v_items) AS x;
    v_reason_sw := COALESCE(NULLIF(trim(COALESCE(v_reason_sw, '')), ''), v_reason_en);

    UPDATE public.restaurant_applications
    SET status = 'CHANGES_REQUESTED',
        rejection_reason = v_reason_en,
        requested_change_items = v_items,
        reviewed_by = auth.uid(),
        reviewed_at = NOW(),
        updated_at = NOW()
    WHERE id = p_application_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        auth.uid(),
        'REQUEST_APPLICATION_CHANGES',
        'APPLICATION',
        p_application_id,
        jsonb_build_object(
            'reason', v_reason_en,
            'reason_sw', v_reason_sw,
            'items', v_items,
            'applicant_user_id', v_app.applicant_user_id,
            'business_name', v_app.business_name
        )
    );

    v_dedupe := public._enqueue_application_decision_notification(
        p_application_id,
        v_app.applicant_user_id,
        v_app.owner_phone,
        v_app.business_name,
        'CHANGES_REQUESTED',
        v_reason_en,
        v_reason_sw,
        v_items
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'application_id', p_application_id,
        'status', 'CHANGES_REQUESTED',
        'reason', v_reason_en,
        'items', v_items,
        'dedupe_key', v_dedupe
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.request_restaurant_application_changes(VARCHAR, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_restaurant_application_changes(VARCHAR, TEXT, JSONB) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. HARDEN: public.reject_restaurant_application
--    Keeps AAL2 + is_admin, requires non-empty reason, blocks self-rejection,
--    logs to audit_logs, enqueues REJECTED SMS + push in owner's language.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reject_restaurant_application(
    p_application_id VARCHAR(80),
    p_reason TEXT
)
RETURNS JSONB AS $$
DECLARE
    v_app RECORD;
    v_reason TEXT := NULLIF(trim(COALESCE(p_reason, '')), '');
    v_dedupe TEXT;
BEGIN
    PERFORM public.require_admin_aal2();

    IF NOT public.is_admin(auth.uid()) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    IF v_reason IS NULL THEN
        RAISE EXCEPTION '400 Bad Request: A rejection reason is required.';
    END IF;

    SELECT * INTO v_app FROM public.restaurant_applications WHERE id = p_application_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Application % does not exist.', p_application_id;
    END IF;

    IF v_app.applicant_user_id = auth.uid() THEN
        RAISE EXCEPTION '403 Forbidden: An administrator cannot reject their own application.';
    END IF;

    UPDATE public.restaurant_applications
    SET status = 'REJECTED',
        rejection_reason = v_reason,
        reviewed_by = auth.uid(),
        reviewed_at = NOW(),
        updated_at = NOW()
    WHERE id = p_application_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        auth.uid(),
        'REJECT_APPLICATION',
        'APPLICATION',
        p_application_id,
        jsonb_build_object(
            'reason', v_reason,
            'applicant_user_id', v_app.applicant_user_id,
            'business_name', v_app.business_name
        )
    );

    v_dedupe := public._enqueue_application_decision_notification(
        p_application_id,
        v_app.applicant_user_id,
        v_app.owner_phone,
        v_app.business_name,
        'REJECTED',
        v_reason,
        v_reason,
        '[]'::jsonb
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'application_id', p_application_id,
        'status', 'REJECTED',
        'reason', v_reason,
        'dedupe_key', v_dedupe
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.reject_restaurant_application(VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_restaurant_application(VARCHAR, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 6. UPDATE resolve_event_recipients + SEED DECISION TEMPLATES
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
DECLARE
    v_order RECORD;
    v_applicant UUID;
BEGIN
    IF p_event_type IN (
        'APPLICATION_SUBMITTED',
        'APPLICATION_APPROVED',
        'APPLICATION_CHANGES_REQUESTED',
        'APPLICATION_REJECTED'
    ) THEN
        v_applicant := NULLIF(p_payload->>'applicant_user_id', '')::UUID;
        IF v_applicant IS NULL THEN
            SELECT a.applicant_user_id INTO v_applicant
            FROM public.restaurant_applications a
            WHERE a.id = p_aggregate_id;
        END IF;
        IF v_applicant IS NOT NULL THEN
            RETURN QUERY
            SELECT p.id, 'APPLICANT'::VARCHAR(50), COALESCE(p.language, 'sw')::VARCHAR(10)
            FROM public.profiles p
            WHERE p.id = v_applicant;
        END IF;
        RETURN;
    END IF;

    SELECT o.id, o.customer_id, o.restaurant_id
    INTO v_order
    FROM public.orders o
    WHERE o.id = p_aggregate_id;

    IF v_order.id IS NOT NULL THEN
        IF p_event_type IN (
            'ORDER_CREATED', 'ORDER_PAID', 'ORDER_CONFIRMED',
            'ORDER_ACCEPTED', 'ORDER_PREPARING', 'ORDER_READY',
            'ORDER_OUT_FOR_DELIVERY', 'ORDER_COMPLETED',
            'ORDER_CANCELLED', 'ORDER_REJECTED', 'ORDER_DELAYED',
            'ORDER_AUTO_CANCELLED_NO_ACCEPT', 'REFUND_REQUESTED',
            'REFUND_APPROVED', 'REFUND_PROCESSED'
        ) THEN
            RETURN QUERY
            SELECT p.id, 'CUSTOMER'::VARCHAR(50), COALESCE(p.language, 'sw')::VARCHAR(10)
            FROM public.profiles p
            WHERE p.id = v_order.customer_id;
        END IF;

        IF p_event_type IN ('ORDER_CREATED', 'ORDER_PAID', 'ORDER_CANCELLED', 'ORDER_AUTO_CANCELLED_NO_ACCEPT', 'ORDER_ISSUE_REPORTED') THEN
            RETURN QUERY
            SELECT DISTINCT rm.user_id, rm.role::VARCHAR(50), COALESCE(p.language, 'sw')::VARCHAR(10)
            FROM public.restaurant_members rm
            JOIN public.profiles p ON p.id = rm.user_id
            WHERE rm.restaurant_id = v_order.restaurant_id
              AND rm.is_active = TRUE
              AND rm.status = 'ACTIVE';
        END IF;
    END IF;
END;
$$;

INSERT INTO public.notification_templates (event_type, channel, locale, title_template, body_template, is_active, version)
VALUES
    ('APPLICATION_APPROVED', 'IN_APP', 'en', 'Application approved!', '{{body_en}}', TRUE, 1),
    ('APPLICATION_APPROVED', 'IN_APP', 'sw', 'Ombi limeidhinishwa!', '{{body_sw}}', TRUE, 1),
    ('APPLICATION_APPROVED', 'PUSH', 'en', 'Application approved!', '{{body_en}}', TRUE, 1),
    ('APPLICATION_APPROVED', 'PUSH', 'sw', 'Ombi limeidhinishwa!', '{{body_sw}}', TRUE, 1),
    ('APPLICATION_CHANGES_REQUESTED', 'IN_APP', 'en', 'Action needed on your application', '{{body_en}}', TRUE, 1),
    ('APPLICATION_CHANGES_REQUESTED', 'IN_APP', 'sw', 'Ombi lako limerudishwa', '{{body_sw}}', TRUE, 1),
    ('APPLICATION_CHANGES_REQUESTED', 'PUSH', 'en', 'Action needed on your application', '{{body_en}}', TRUE, 1),
    ('APPLICATION_CHANGES_REQUESTED', 'PUSH', 'sw', 'Ombi lako limerudishwa', '{{body_sw}}', TRUE, 1),
    ('APPLICATION_REJECTED', 'IN_APP', 'en', 'Application not approved', '{{body_en}}', TRUE, 1),
    ('APPLICATION_REJECTED', 'IN_APP', 'sw', 'Ombi halijaidhinishwa', '{{body_sw}}', TRUE, 1),
    ('APPLICATION_REJECTED', 'PUSH', 'en', 'Application not approved', '{{body_en}}', TRUE, 1),
    ('APPLICATION_REJECTED', 'PUSH', 'sw', 'Ombi halijaidhinishwa', '{{body_sw}}', TRUE, 1)
ON CONFLICT DO NOTHING;

COMMIT;
