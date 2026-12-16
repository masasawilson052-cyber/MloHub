-- ============================================================================
-- P5-1: Restaurants Admin RPCs (restaurants.approve, restaurants.suspend, platform.delete)
-- ============================================================================

-- Source: 20261212000003_p1_1_discovery_feed_and_real_defaults.sql -> permission: restaurants.approve
CREATE OR REPLACE FUNCTION public.approve_restaurant_application(p_application_id VARCHAR(80))
RETURNS JSONB AS $$
DECLARE
    v_app RECORD;
    v_rest_id VARCHAR(80);
    v_applicant UUID;
    v_dedupe TEXT;
BEGIN
    PERFORM public.require_admin_permission_aal2('restaurants.approve');

    IF NOT public.has_admin_permission('restaurants.approve')) THEN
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
        NULLIF(trim(COALESCE(v_app.ward, v_app.neighborhood, v_app.district)), ''),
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

-- Source: 20261202000013_application_review_queue_guards_and_sms.sql -> permission: restaurants.approve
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
    PERFORM public.require_admin_permission_aal2('restaurants.approve');

    IF NOT public.has_admin_permission('restaurants.approve')) THEN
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

-- Source: 20261202000013_application_review_queue_guards_and_sms.sql -> permission: restaurants.approve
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
    PERFORM public.require_admin_permission_aal2('restaurants.approve');

    IF NOT public.has_admin_permission('restaurants.approve')) THEN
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

-- Source: 20261202000011_store_evidence_and_duplicate_checks.sql -> permission: restaurants.approve
CREATE OR REPLACE FUNCTION public.check_application_duplicates(
    p_application_id VARCHAR(80)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_app public.restaurant_applications%ROWTYPE;
    v_norm_phone TEXT;
    v_norm_tin TEXT;
    v_flags JSONB := '[]'::jsonb;
    v_rec RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    IF NOT public.has_admin_permission('restaurants.approve')) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator access required to run duplicate checks.';
    END IF;

    SELECT * INTO v_app
    FROM public.restaurant_applications
    WHERE id = p_application_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Application % does not exist.', p_application_id;
    END IF;

    v_norm_phone := COALESCE(public.normalize_tz_phone(v_app.owner_phone), NULLIF(trim(COALESCE(v_app.owner_phone, '')), ''));
    v_norm_tin := NULLIF(regexp_replace(COALESCE(v_app.tin_number, ''), '[^0-9A-Za-z]', '', 'g'), '');

    -- 1a. Same phone as another application
    IF v_norm_phone IS NOT NULL THEN
        FOR v_rec IN
            SELECT id, business_name, status
            FROM public.restaurant_applications
            WHERE id <> v_app.id
              AND status <> 'REJECTED'
              AND COALESCE(public.normalize_tz_phone(owner_phone), NULLIF(trim(COALESCE(owner_phone, '')), '')) = v_norm_phone
            LIMIT 10
        LOOP
            v_flags := v_flags || jsonb_build_object(
                'type', 'DUPLICATE_PHONE',
                'source', 'APPLICATION',
                'match_id', v_rec.id,
                'match_name', COALESCE(v_rec.business_name, v_rec.id),
                'detail', 'Same owner phone number used on another application (' || v_rec.status || ')'
            );
        END LOOP;

        -- 1b. Same phone as an existing restaurant (payout phone, branch phone, or owner profile phone)
        FOR v_rec IN
            SELECT DISTINCT r.id, r.name
            FROM public.restaurants r
            LEFT JOIN public.profiles p ON p.id = r.owner_id
            LEFT JOIN public.restaurant_branches b ON b.restaurant_id = r.id
            WHERE r.archived_at IS NULL
              AND r.name NOT ILIKE '[DELETED]%'
              AND r.id <> ('rest_' || md5(v_app.id))
              AND (
                  COALESCE(public.normalize_tz_phone(r.payout_phone_number), NULLIF(trim(COALESCE(r.payout_phone_number, '')), '')) = v_norm_phone
                  OR COALESCE(public.normalize_tz_phone(p.phone), NULLIF(trim(COALESCE(p.phone, '')), '')) = v_norm_phone
                  OR COALESCE(public.normalize_tz_phone(b.phone), NULLIF(trim(COALESCE(b.phone, '')), '')) = v_norm_phone
              )
            LIMIT 10
        LOOP
            v_flags := v_flags || jsonb_build_object(
                'type', 'DUPLICATE_PHONE',
                'source', 'RESTAURANT',
                'match_id', v_rec.id,
                'match_name', v_rec.name,
                'detail', 'Same phone number belongs to existing restaurant ' || v_rec.name
            );
        END LOOP;
    END IF;

    -- 2a. Same TIN as another application
    IF v_norm_tin IS NOT NULL THEN
        FOR v_rec IN
            SELECT id, business_name, status
            FROM public.restaurant_applications
            WHERE id <> v_app.id
              AND status <> 'REJECTED'
              AND NULLIF(regexp_replace(COALESCE(tin_number, ''), '[^0-9A-Za-z]', '', 'g'), '') = v_norm_tin
            LIMIT 10
        LOOP
            v_flags := v_flags || jsonb_build_object(
                'type', 'DUPLICATE_TIN',
                'source', 'APPLICATION',
                'match_id', v_rec.id,
                'match_name', COALESCE(v_rec.business_name, v_rec.id),
                'detail', 'Same TIN number used on another application (' || v_rec.status || ')'
            );
        END LOOP;

        -- 2b. Same TIN as an existing restaurant
        FOR v_rec IN
            SELECT id, name
            FROM public.restaurants
            WHERE archived_at IS NULL
              AND name NOT ILIKE '[DELETED]%'
              AND id <> ('rest_' || md5(v_app.id))
              AND NULLIF(regexp_replace(COALESCE(tin_number, ''), '[^0-9A-Za-z]', '', 'g'), '') = v_norm_tin
            LIMIT 10
        LOOP
            v_flags := v_flags || jsonb_build_object(
                'type', 'DUPLICATE_TIN',
                'source', 'RESTAURANT',
                'match_id', v_rec.id,
                'match_name', v_rec.name,
                'detail', 'Same TIN number belongs to existing restaurant ' || v_rec.name
            );
        END LOOP;
    END IF;

    -- 3. Similar business name to an existing live restaurant (pg_trgm similarity > 0.6)
    IF NULLIF(trim(COALESCE(v_app.business_name, '')), '') IS NOT NULL THEN
        FOR v_rec IN
            SELECT
                r.id,
                r.name,
                ROUND(public.similarity(lower(trim(v_app.business_name)), lower(trim(r.name)))::numeric, 3) AS sim_score
            FROM public.restaurants r
            WHERE r.archived_at IS NULL
              AND r.is_active = TRUE
              AND r.name NOT ILIKE '[DELETED]%'
              AND r.id <> ('rest_' || md5(v_app.id))
              AND public.similarity(lower(trim(v_app.business_name)), lower(trim(r.name))) > 0.6
            ORDER BY sim_score DESC
            LIMIT 10
        LOOP
            v_flags := v_flags || jsonb_build_object(
                'type', 'SIMILAR_BUSINESS_NAME',
                'source', 'RESTAURANT',
                'match_id', v_rec.id,
                'match_name', v_rec.name,
                'similarity', v_rec.sim_score,
                'detail', 'Business name closely matches live restaurant "' || v_rec.name || '" (similarity ' || v_rec.sim_score || ')'
            );
        END LOOP;
    END IF;

    -- 4. Pin within 30 m of another existing restaurant or branch
    IF v_app.latitude IS NOT NULL AND v_app.longitude IS NOT NULL THEN
        FOR v_rec IN
            SELECT DISTINCT ON (match_id) match_id, match_name, dist_m
            FROM (
                SELECT
                    r.id AS match_id,
                    r.name AS match_name,
                    public.haversine_distance_m(v_app.latitude, v_app.longitude, r.lat::DOUBLE PRECISION, r.lng::DOUBLE PRECISION) AS dist_m
                FROM public.restaurants r
                WHERE r.archived_at IS NULL
                  AND r.is_active = TRUE
                  AND r.name NOT ILIKE '[DELETED]%'
                  AND r.id <> ('rest_' || md5(v_app.id))
                  AND r.lat IS NOT NULL AND r.lng IS NOT NULL
                UNION ALL
                SELECT
                    b.restaurant_id AS match_id,
                    COALESCE(r.name, b.name) AS match_name,
                    public.haversine_distance_m(v_app.latitude, v_app.longitude, b.latitude::DOUBLE PRECISION, b.longitude::DOUBLE PRECISION) AS dist_m
                FROM public.restaurant_branches b
                JOIN public.restaurants r ON r.id = b.restaurant_id
                WHERE r.archived_at IS NULL
                  AND r.is_active = TRUE
                  AND r.name NOT ILIKE '[DELETED]%'
                  AND r.id <> ('rest_' || md5(v_app.id))
                  AND b.latitude IS NOT NULL AND b.longitude IS NOT NULL
            ) sub
            WHERE dist_m IS NOT NULL AND dist_m <= 30.0
            ORDER BY match_id, dist_m ASC
            LIMIT 10
        LOOP
            v_flags := v_flags || jsonb_build_object(
                'type', 'NEARBY_PIN_30M',
                'source', 'RESTAURANT',
                'match_id', v_rec.match_id,
                'match_name', v_rec.match_name,
                'distance_m', v_rec.dist_m,
                'detail', 'Map pin is ' || v_rec.dist_m || ' m from existing restaurant "' || v_rec.match_name || '"'
            );
        END LOOP;
    END IF;

    -- 5. Reused photo/media SHA-256 hash used on another application
    FOR v_rec IN
        SELECT
            e1.kind,
            e1.file_sha256,
            e2.application_id AS other_app_id,
            COALESCE(a2.business_name, e2.application_id) AS other_name
        FROM public.restaurant_store_evidence e1
        JOIN public.restaurant_store_evidence e2
          ON e1.file_sha256 = e2.file_sha256
         AND e1.application_id <> e2.application_id
        LEFT JOIN public.restaurant_applications a2 ON a2.id = e2.application_id
        WHERE e1.application_id = v_app.id
          AND e1.file_sha256 IS NOT NULL
          AND trim(e1.file_sha256) <> ''
        LIMIT 10
    LOOP
        v_flags := v_flags || jsonb_build_object(
            'type', 'REUSED_PHOTO_HASH',
            'source', 'STORE_EVIDENCE',
            'match_id', v_rec.other_app_id,
            'match_name', v_rec.other_name,
            'kind', v_rec.kind,
            'file_sha256', v_rec.file_sha256,
            'detail', 'Same ' || v_rec.kind || ' file hash was already submitted by "' || v_rec.other_name || '"'
        );
    END LOOP;

    -- Store flags on application (NEVER auto-reject)
    UPDATE public.restaurant_applications
    SET duplicate_flags = v_flags,
        duplicate_checked_at = v_now,
        updated_at = v_now
    WHERE id = v_app.id;

    RETURN jsonb_build_object(
        'application_id', v_app.id,
        'flag_count', jsonb_array_length(v_flags),
        'flags', v_flags,
        'checked_at', v_now
    );
END;
$$;

-- Source: 20261202000011_store_evidence_and_duplicate_checks.sql -> permission: restaurants.approve
CREATE OR REPLACE FUNCTION public.review_restaurant_store_evidence(
    p_evidence_id VARCHAR(80),
    p_decision VARCHAR(20),
    p_reason TEXT DEFAULT NULL,
    p_public_storefront_url TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ev public.restaurant_store_evidence%ROWTYPE;
    v_decision VARCHAR(20) := upper(trim(COALESCE(p_decision, '')));
    v_rest_id VARCHAR(80);
    v_all_verified BOOLEAN := FALSE;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.require_admin_permission_aal2('restaurants.approve');

    IF NOT public.has_admin_permission('restaurants.approve')) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    IF v_decision NOT IN ('ACCEPTED', 'REJECTED') THEN
        RAISE EXCEPTION '400 Bad Request: Decision must be ACCEPTED or REJECTED.';
    END IF;

    IF v_decision = 'REJECTED' AND NULLIF(trim(COALESCE(p_reason, '')), '') IS NULL THEN
        RAISE EXCEPTION '400 Bad Request: A rejection reason is required.';
    END IF;

    SELECT * INTO v_ev
    FROM public.restaurant_store_evidence
    WHERE id = p_evidence_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Store evidence % does not exist.', p_evidence_id;
    END IF;

    v_rest_id := COALESCE(
        v_ev.restaurant_id,
        (SELECT r.id FROM public.restaurants r WHERE r.id = 'rest_' || md5(v_ev.application_id) LIMIT 1)
    );

    UPDATE public.restaurant_store_evidence
    SET status = v_decision,
        reject_reason = CASE WHEN v_decision = 'REJECTED' THEN trim(p_reason) ELSE NULL END,
        reviewed_by = auth.uid(),
        reviewed_at = v_now,
        restaurant_id = COALESCE(restaurant_id, v_rest_id),
        updated_at = v_now
    WHERE id = p_evidence_id
    RETURNING * INTO v_ev;

    IF v_rest_id IS NOT NULL THEN
        SELECT (
            EXISTS (
                SELECT 1 FROM public.restaurant_store_evidence e
                WHERE (e.restaurant_id = v_rest_id OR e.application_id = v_ev.application_id)
                  AND e.kind = 'STOREFRONT' AND e.status = 'ACCEPTED'
            )
            AND EXISTS (
                SELECT 1 FROM public.restaurant_store_evidence e
                WHERE (e.restaurant_id = v_rest_id OR e.application_id = v_ev.application_id)
                  AND e.kind = 'KITCHEN' AND e.status = 'ACCEPTED'
            )
            AND EXISTS (
                SELECT 1 FROM public.restaurant_store_evidence e
                WHERE (e.restaurant_id = v_rest_id OR e.application_id = v_ev.application_id)
                  AND e.kind = 'VIDEO' AND e.status = 'ACCEPTED'
            )
        ) INTO v_all_verified;

        UPDATE public.restaurants
        SET kitchen_verified = v_all_verified,
            kitchen_verified_at = CASE WHEN v_all_verified THEN COALESCE(kitchen_verified_at, v_now) ELSE NULL END,
            approved_storefront_url = CASE
                WHEN v_ev.kind = 'STOREFRONT' AND v_decision = 'ACCEPTED' AND NULLIF(trim(COALESCE(p_public_storefront_url, '')), '') IS NOT NULL
                THEN trim(p_public_storefront_url)
                ELSE approved_storefront_url
            END,
            updated_at = v_now
        WHERE id = v_rest_id;
    END IF;

    INSERT INTO public.audit_logs (
        admin_user_id,
        action,
        target_type,
        target_id,
        details
    ) VALUES (
        auth.uid(),
        'REVIEW_STORE_EVIDENCE',
        'STORE_EVIDENCE',
        v_ev.id,
        jsonb_build_object(
            'application_id', v_ev.application_id,
            'restaurant_id', v_rest_id,
            'kind', v_ev.kind,
            'decision', v_decision,
            'reason', p_reason,
            'kitchen_verified', v_all_verified
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'evidence_id', v_ev.id,
        'status', v_ev.status,
        'restaurant_id', v_rest_id,
        'kitchen_verified', v_all_verified
    );
END;
$$;

-- Source: 20260928000600_restaurant_authority_verification_closure.sql -> permission: restaurants.approve
CREATE OR REPLACE FUNCTION public.review_restaurant_verification_document(
    p_document_id UUID,
    p_decision TEXT,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_doc RECORD;
    v_status TEXT;
BEGIN
    PERFORM public.require_admin_permission_aal2('restaurants.approve');

    IF p_decision NOT IN ('VERIFIED', 'REJECTED') THEN
        RAISE EXCEPTION 'Decision must be VERIFIED or REJECTED';
    END IF;

    SELECT *
    INTO v_doc
    FROM public.restaurant_verification_documents
    WHERE id = p_document_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Verification document not found';
    END IF;

    IF p_decision = 'REJECTED'
       AND (
         p_reason IS NULL
         OR length(trim(p_reason)) < 3
       ) THEN
        RAISE EXCEPTION 'Rejection reason is required';
    END IF;

    UPDATE public.restaurant_verification_documents
    SET
        verification_status = p_decision,
        rejection_reason =
            CASE
              WHEN p_decision = 'REJECTED'
                THEN trim(p_reason)
              ELSE NULL
            END,
        reviewed_at = clock_timestamp(),
        reviewed_by = auth.uid()
    WHERE id = p_document_id;

    INSERT INTO public.audit_logs (
        admin_user_id,
        action,
        target_type,
        target_id,
        details
    )
    VALUES (
        auth.uid(),
        'REVIEW_RESTAURANT_DOCUMENT',
        'RESTAURANT_VERIFICATION_DOCUMENT',
        p_document_id::TEXT,
        jsonb_build_object(
            'decision', p_decision,
            'document_type', v_doc.document_type,
            'application_id', v_doc.application_id,
            'restaurant_id', v_doc.restaurant_id,
            'reason', p_reason
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'document_id', p_document_id,
        'verification_status', p_decision
    );
END;
$$;

-- Source: 20261213000016_p3_6_printing_and_fast_signup.sql -> permission: restaurants.approve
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
    IF v_admin IS NULL OR NOT public.has_admin_permission('restaurants.approve') THEN
        RAISE EXCEPTION '403 Forbidden: Admin privileges required.';
    END IF;
    PERFORM public.require_admin_permission_aal2('restaurants.approve');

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

-- Source: 20261211000003_new_on_mlohub_30_day_growth_plan.sql -> permission: restaurants.approve
CREATE OR REPLACE FUNCTION public.approve_restaurant_launch(
    p_restaurant_id VARCHAR(80),
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_rest RECORD;
    v_readiness JSONB;
    v_now TIMESTAMPTZ := NOW();
BEGIN
    PERFORM public.require_admin_permission_aal2('restaurants.approve');

    IF NOT public.has_admin_permission('restaurants.approve')) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    LOCK TABLE public.restaurant_branches, public.branch_operating_hours, public.menu_items,
      public.branch_delivery_pricing, public.restaurant_verification_documents,
      public.merchant_payout_destinations, public.merchant_payout_destination_secrets IN SHARE MODE;

    SELECT * INTO v_rest FROM public.restaurants WHERE id = p_restaurant_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % not found.', p_restaurant_id;
    END IF;

    IF v_rest.owner_id = auth.uid() THEN
        RAISE EXCEPTION '403 Forbidden: An administrator cannot approve launch for their own restaurant.';
    END IF;

    IF v_rest.launch_status IS DISTINCT FROM 'GO_LIVE_REVIEW'
       OR v_rest.verification_status = 'SUSPENDED'
       OR v_rest.archived_at IS NOT NULL THEN
        RAISE EXCEPTION 'Restaurant must be in GO_LIVE_REVIEW and not suspended or archived';
    END IF;

    v_readiness := public.get_restaurant_launch_readiness(p_restaurant_id);
    IF (v_readiness->>'can_submit_for_review')::BOOLEAN IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION 'Launch readiness failed: %', v_readiness->'missing_requirements';
    END IF;

    IF (v_readiness->>'has_verified_payout_destination')::BOOLEAN IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION '400 Bad Request: Payout account name must be verified to match owner or business before launch approval.';
    END IF;

    UPDATE public.restaurants
    SET is_verified = TRUE,
        verification_status = 'VERIFIED',
        launch_status = 'PUBLISHED',
        is_published = TRUE,
        is_active = TRUE,
        is_open = FALSE,
        launched_at = COALESCE(launched_at, v_now),
        updated_at = v_now
    WHERE id = p_restaurant_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        auth.uid(),
        'APPROVE_RESTAURANT_LAUNCH',
        'RESTAURANT',
        p_restaurant_id,
        jsonb_build_object(
            'notes', p_notes,
            'approved_by', auth.uid(),
            'launch_status', 'PUBLISHED',
            'launched_at', COALESCE(v_rest.launched_at, v_now)
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'restaurant_id', p_restaurant_id,
        'launch_status', 'PUBLISHED',
        'is_published', TRUE,
        'is_open', FALSE,
        'launched_at', COALESCE(v_rest.launched_at, v_now)
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Source: 20260928000100_restaurant_two_gate_lifecycle.sql -> permission: restaurants.approve
CREATE OR REPLACE FUNCTION public.request_restaurant_launch_corrections(
    p_restaurant_id VARCHAR(80),
    p_reason TEXT
)
RETURNS JSONB AS $$
DECLARE
    v_rest RECORD;
BEGIN
    PERFORM public.require_admin_permission_aal2('restaurants.approve');

    IF NOT public.has_admin_permission('restaurants.approve')) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN
        RAISE EXCEPTION '400 Bad Request: Correction reason is required.';
    END IF;

    SELECT * INTO v_rest FROM public.restaurants WHERE id = p_restaurant_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % not found.', p_restaurant_id;
    END IF;

    UPDATE public.restaurants
    SET launch_status = 'CORRECTIONS_REQUIRED',
        is_published = FALSE,
        is_open = FALSE,
        updated_at = NOW()
    WHERE id = p_restaurant_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        auth.uid(),
        'REQUEST_RESTAURANT_LAUNCH_CORRECTIONS',
        'RESTAURANT',
        p_restaurant_id,
        jsonb_build_object(
            'reason', trim(p_reason),
            'admin_id', auth.uid()
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'restaurant_id', p_restaurant_id,
        'launch_status', 'CORRECTIONS_REQUIRED',
        'reason', trim(p_reason)
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Source: 20260929000100_admin_financial_governance_closure.sql -> permission: restaurants.approve
CREATE OR REPLACE FUNCTION public.verify_restaurant_secure(
  p_restaurant_id VARCHAR(80),
  p_tin_number TEXT,
  p_business_license_number TEXT,
  p_reason TEXT DEFAULT 'Legacy compatibility check'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_verified_count INTEGER := 0;
BEGIN
  PERFORM public.require_admin_permission_aal2('restaurants.approve');

  IF NOT public.has_admin_permission('restaurants.approve')) THEN
    RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
  END IF;

  SELECT COUNT(DISTINCT document_type)
  INTO v_verified_count
  FROM public.restaurant_verification_documents
  WHERE
    restaurant_id = p_restaurant_id
    AND document_type IN (
      'BUSINESS_LICENSE',
      'TIN_DOCUMENT',
      'FOOD_OPERATION_DOCUMENT'
    )
    AND verification_status = 'VERIFIED'
    AND reviewed_by IS NOT NULL
    AND reviewed_at IS NOT NULL;

  IF v_verified_count <> 3 THEN
    RAISE EXCEPTION 'Restaurant cannot be verified through legacy credentials. Required verification documents must be reviewed first.';
  END IF;

  UPDATE public.restaurants
  SET
    is_verified = TRUE,
    verification_status = 'VERIFIED',
    seller_tier = 'VERIFIED_SELLER',
    updated_at = clock_timestamp()
  WHERE id = p_restaurant_id;

  INSERT INTO public.audit_logs (
    admin_user_id,
    action,
    target_type,
    target_id,
    details,
    created_at
  )
  VALUES (
    auth.uid()::text,
    'VERIFY_RESTAURANT_FROM_REVIEWED_DOCUMENTS',
    'RESTAURANT',
    p_restaurant_id,
    jsonb_build_object(
      'reason', p_reason,
      'required_documents_verified', TRUE
    ),
    clock_timestamp()
  );

  RETURN jsonb_build_object(
    'success', TRUE,
    'restaurant_id', p_restaurant_id,
    'verification_status', 'VERIFIED'
  );
END;
$$;

-- Source: 20260927000200_security_aal2_ratelimits.sql -> permission: restaurants.suspend
CREATE OR REPLACE FUNCTION public.suspend_restaurant(p_restaurant_id VARCHAR(80), p_reason TEXT)
RETURNS JSONB AS $$
BEGIN
    PERFORM public.require_admin_permission_aal2('restaurants.suspend');

    UPDATE public.restaurants
    SET is_open = FALSE, is_verified = FALSE, verification_status = 'SUSPENDED', updated_at = NOW()
    WHERE id = p_restaurant_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (auth.uid(), 'SUSPEND_RESTAURANT', 'RESTAURANT', p_restaurant_id, jsonb_build_object('reason', p_reason));

    RETURN jsonb_build_object('success', TRUE, 'restaurant_id', p_restaurant_id, 'status', 'SUSPENDED');
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Source: 20261202000008_restore_application_approval_guards.sql -> permission: restaurants.suspend
CREATE OR REPLACE FUNCTION public.suspend_restaurant_secure(
    p_restaurant_id VARCHAR(80),
    p_reason TEXT DEFAULT 'Administrative suspension'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT;
    v_rest RECORD;
BEGIN
    PERFORM public.require_admin_permission_aal2('restaurants.suspend');

    SELECT * INTO v_rest FROM public.restaurants WHERE id = p_restaurant_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % not found.', p_restaurant_id;
    END IF;

    UPDATE public.restaurants
    SET is_active = FALSE,
        is_published = FALSE,
        verification_status = 'SUSPENDED',
        updated_at = clock_timestamp()
    WHERE id = p_restaurant_id;

    SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor;

    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::text,
        COALESCE(v_actor_name, 'Admin'),
        'SUSPEND_RESTAURANT',
        'RESTAURANT',
        p_restaurant_id,
        jsonb_build_object('reason', p_reason, 'previous_status', v_rest.verification_status),
        clock_timestamp()
    );

    RETURN jsonb_build_object('success', TRUE, 'restaurant_id', p_restaurant_id, 'status', 'SUSPENDED');
END;
$$;

-- Source: 20260916000003_stage3_security_hardening.sql -> permission: restaurants.suspend
CREATE OR REPLACE FUNCTION public.reactivate_restaurant(p_restaurant_id VARCHAR(80))
RETURNS JSONB AS $$
BEGIN
    IF NOT public.has_admin_permission('restaurants.suspend')) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    UPDATE public.restaurants
    SET is_open = TRUE, is_verified = TRUE, verification_status = 'VERIFIED', updated_at = NOW()
    WHERE id = p_restaurant_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (auth.uid(), 'REACTIVATE_RESTAURANT', 'RESTAURANT', p_restaurant_id, jsonb_build_object('action', 'reactivated'));

    RETURN jsonb_build_object('success', TRUE, 'restaurant_id', p_restaurant_id, 'status', 'VERIFIED');
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Promote platform role (Super Admin only for Super Admin role)

-- Source: 20261202000008_restore_application_approval_guards.sql -> permission: restaurants.suspend
CREATE OR REPLACE FUNCTION public.reactivate_restaurant_secure(
    p_restaurant_id VARCHAR(80),
    p_reason TEXT DEFAULT 'Administrative reactivation'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT;
    v_rest RECORD;
    v_verified_count INTEGER := 0;
BEGIN
    PERFORM public.require_admin_permission_aal2('restaurants.suspend');

    IF v_actor IS NULL OR NOT public.has_admin_permission('restaurants.suspend') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
    END IF;

    SELECT * INTO v_rest FROM public.restaurants WHERE id = p_restaurant_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % not found.', p_restaurant_id;
    END IF;

    SELECT COUNT(DISTINCT document_type)
    INTO v_verified_count
    FROM public.restaurant_verification_documents
    WHERE
        restaurant_id = p_restaurant_id
        AND document_type IN (
            'BUSINESS_LICENSE',
            'TIN_DOCUMENT',
            'FOOD_OPERATION_DOCUMENT'
        )
        AND verification_status = 'VERIFIED'
        AND reviewed_by IS NOT NULL
        AND reviewed_at IS NOT NULL;

    UPDATE public.restaurants
    SET
        is_active = TRUE,
        is_verified = (v_verified_count = 3),
        verification_status =
            CASE
                WHEN v_verified_count = 3 THEN 'VERIFIED'
                ELSE 'PENDING_VERIFICATION'
            END,
        seller_tier =
            CASE
                WHEN v_verified_count = 3 THEN 'VERIFIED_SELLER'
                ELSE 'BASIC_SELLER'
            END,
        updated_at = clock_timestamp()
    WHERE id = p_restaurant_id;

    SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor;

    INSERT INTO public.audit_logs (
        admin_user_id,
        admin_name,
        action,
        target_type,
        target_id,
        details,
        created_at
    ) VALUES (
        v_actor::text,
        COALESCE(v_actor_name, 'Admin'),
        'REACTIVATE_RESTAURANT',
        'RESTAURANT',
        p_restaurant_id,
        jsonb_build_object(
            'reason', p_reason,
            'documents_verified_count', v_verified_count,
            'is_verified', (v_verified_count = 3)
        ),
        clock_timestamp()
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'restaurant_id', p_restaurant_id,
        'is_verified', (v_verified_count = 3),
        'verification_status', CASE WHEN v_verified_count = 3 THEN 'VERIFIED' ELSE 'PENDING_VERIFICATION' END
    );
END;
$$;

-- Source: 20261202000008_restore_application_approval_guards.sql -> permission: restaurants.suspend
CREATE OR REPLACE FUNCTION public.archive_restaurant_secure(
    p_restaurant_id VARCHAR(80),
    p_archive_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT;
    v_rest_name TEXT;
BEGIN
    PERFORM public.require_admin_permission_aal2('restaurants.suspend');

    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF NOT public.has_admin_permission('restaurants.suspend') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required to archive restaurants.';
    END IF;

    IF length(trim(COALESCE(p_archive_reason, ''))) < 4 THEN
        RAISE EXCEPTION '400 Bad Request: An archive reason of at least 4 characters is required.';
    END IF;

    SELECT name INTO v_rest_name FROM public.restaurants WHERE id = p_restaurant_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % does not exist.', p_restaurant_id;
    END IF;

    SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor;

    -- Update restaurant to archived status, closed and delisted
    UPDATE public.restaurants
    SET
        archived_at = clock_timestamp(),
        archived_by = v_actor,
        archive_reason = trim(p_archive_reason),
        is_open = FALSE,
        is_published = FALSE,
        verification_status = 'SUSPENDED',
        updated_at = clock_timestamp()
    WHERE id = p_restaurant_id;

    -- Deactivate associated branches
    UPDATE public.restaurant_branches
    SET is_active = FALSE, updated_at = clock_timestamp()
    WHERE restaurant_id = p_restaurant_id;

    -- Atomic audit log insertion
    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::text,
        COALESCE(v_actor_name, 'Admin'),
        'ARCHIVE_RESTAURANT',
        'RESTAURANT',
        p_restaurant_id,
        jsonb_build_object(
            'restaurant_name', v_rest_name,
            'reason', p_archive_reason,
            'archived_at', clock_timestamp()
        ),
        clock_timestamp()
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'restaurant_id', p_restaurant_id,
        'archived_at', clock_timestamp()
    );
END;
$$;

-- Source: 20261202000008_restore_application_approval_guards.sql -> permission: restaurants.suspend
CREATE OR REPLACE FUNCTION public.unarchive_restaurant_secure(
    p_restaurant_id VARCHAR(80),
    p_reason TEXT DEFAULT 'Reinstated by platform administrator'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT;
BEGIN
    IF v_actor IS NULL OR NOT public.has_admin_permission('restaurants.suspend') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor;

    UPDATE public.restaurants
    SET
        archived_at = NULL,
        archived_by = NULL,
        archive_reason = NULL,
        verification_status = 'PENDING_VERIFICATION',
        updated_at = clock_timestamp()
    WHERE id = p_restaurant_id;

    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::text,
        COALESCE(v_actor_name, 'Admin'),
        'UNARCHIVE_RESTAURANT',
        'RESTAURANT',
        p_restaurant_id,
        jsonb_build_object('reason', p_reason),
        clock_timestamp()
    );

    RETURN jsonb_build_object('success', TRUE, 'restaurant_id', p_restaurant_id);
END;
$$;

-- Source: 20260927000200_security_aal2_ratelimits.sql -> permission: platform.delete
CREATE OR REPLACE FUNCTION public.admin_delete_restaurant(p_restaurant_id VARCHAR(80))
RETURNS JSONB AS $$
BEGIN
    PERFORM public.require_admin_permission_aal2('platform.delete');
    RAISE EXCEPTION 'Physical deletion of restaurants is strictly prohibited to preserve financial ledger, tax, and order history. Use archive_restaurant_secure instead.';
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;
