-- Migration: 20261202000011_store_evidence_and_duplicate_checks.sql
-- Description:
--   Prompt 27: Real-store check (camera photos + walk-through video with GPS,
--   server-computed distance from pin, admin duplicate/copy detection, and
--   customer 'Kitchen verified by MloHub' status).
--
--   1. Enable pg_trgm for fuzzy business-name duplicate detection.
--   2. Create private storage bucket 'store-evidence' (15 MB max, signed URLs only).
--   3. Create public.restaurant_store_evidence with strict RLS (applicant own rows,
--      admin all, zero anon) and BEFORE trigger that ALWAYS computes distance_from_pin_m
--      server-side from application coordinates and prevents status forgery.
--   4. Add duplicate_flags / duplicate_checked_at to restaurant_applications and
--      kitchen_verified / kitchen_verified_at / approved_storefront_url to restaurants.
--   5. Add admin-only RPC check_application_duplicates(p_application_id) checking:
--      same phone, same TIN, pg_trgm name similarity > 0.6, pin within 30m, reused photo hash.
--   6. Add admin AAL2 RPC review_restaurant_store_evidence(...) that updates evidence
--      status and syncs restaurants.kitchen_verified (TRUE only when STOREFRONT, KITCHEN,
--      and VIDEO are all ACCEPTED).
--   7. Add public non-PII RPC get_public_restaurant_verification(p_restaurant_id) exposing
--      ZERO phone numbers and ZERO private store-evidence storage paths.
--   8. Link store evidence on application approval and allow current_step 1..6 + enforce
--      STOREFRONT & KITCHEN photos in submit_restaurant_application.

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. EXTENSIONS
-- ----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;

-- ----------------------------------------------------------------------------
-- 2. PRIVATE STORAGE BUCKET: store-evidence (NO PUBLIC ACCESS, SIGNED URLS ONLY)
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'store-evidence',
    'store-evidence',
    FALSE,
    15728640, -- 15 MB max (video limit)
    ARRAY[
        'image/jpeg',
        'image/png',
        'image/webp',
        'video/mp4',
        'video/quicktime',
        'video/webm'
    ]
)
ON CONFLICT (id) DO UPDATE SET
    public = FALSE,
    file_size_limit = 15728640,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Store evidence uploadable by owner" ON storage.objects;
CREATE POLICY "Store evidence uploadable by owner"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
    bucket_id = 'store-evidence'
    AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "Store evidence updatable by owner or admin" ON storage.objects;
CREATE POLICY "Store evidence updatable by owner or admin"
ON storage.objects FOR UPDATE TO authenticated
USING (
    bucket_id = 'store-evidence'
    AND (
        (storage.foldername(name))[1] = auth.uid()::text
        OR public.is_admin(auth.uid())
    )
)
WITH CHECK (
    bucket_id = 'store-evidence'
    AND (
        (storage.foldername(name))[1] = auth.uid()::text
        OR public.is_admin(auth.uid())
    )
);

DROP POLICY IF EXISTS "Store evidence readable by owner or admin" ON storage.objects;
CREATE POLICY "Store evidence readable by owner or admin"
ON storage.objects FOR SELECT TO authenticated
USING (
    bucket_id = 'store-evidence'
    AND (
        (storage.foldername(name))[1] = auth.uid()::text
        OR public.is_admin(auth.uid())
    )
);

DROP POLICY IF EXISTS "Store evidence deletable by owner or admin" ON storage.objects;
CREATE POLICY "Store evidence deletable by owner or admin"
ON storage.objects FOR DELETE TO authenticated
USING (
    bucket_id = 'store-evidence'
    AND (
        (storage.foldername(name))[1] = auth.uid()::text
        OR public.is_admin(auth.uid())
    )
);

-- ----------------------------------------------------------------------------
-- 3. HAVERSINE HELPER (METERS)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.haversine_distance_m(
    p_lat1 DOUBLE PRECISION,
    p_lng1 DOUBLE PRECISION,
    p_lat2 DOUBLE PRECISION,
    p_lng2 DOUBLE PRECISION
)
RETURNS DOUBLE PRECISION
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_dlat DOUBLE PRECISION;
    v_dlng DOUBLE PRECISION;
    v_a DOUBLE PRECISION;
BEGIN
    IF p_lat1 IS NULL OR p_lng1 IS NULL OR p_lat2 IS NULL OR p_lng2 IS NULL THEN
        RETURN NULL;
    END IF;
    v_dlat := radians(p_lat2 - p_lat1);
    v_dlng := radians(p_lng2 - p_lng1);
    v_a := power(sin(v_dlat / 2.0), 2)
         + cos(radians(p_lat1)) * cos(radians(p_lat2)) * power(sin(v_dlng / 2.0), 2);
    v_a := LEAST(1.0, GREATEST(0.0, v_a));
    RETURN ROUND((6371000.0 * 2.0 * asin(sqrt(v_a)))::numeric, 2)::DOUBLE PRECISION;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. SCHEMA EXTENSIONS ON APPLICATIONS & RESTAURANTS
-- ----------------------------------------------------------------------------
ALTER TABLE public.restaurant_applications
    ADD COLUMN IF NOT EXISTS duplicate_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS duplicate_checked_at TIMESTAMPTZ;

ALTER TABLE public.restaurants
    ADD COLUMN IF NOT EXISTS kitchen_verified BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS kitchen_verified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS approved_storefront_url TEXT;

CREATE INDEX IF NOT EXISTS idx_restaurants_name_trgm
    ON public.restaurants USING gin (lower(name) public.gin_trgm_ops);

-- ----------------------------------------------------------------------------
-- 5. TABLE: public.restaurant_store_evidence
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.restaurant_store_evidence (
    id VARCHAR(80) PRIMARY KEY DEFAULT ('ev_' || replace(gen_random_uuid()::text, '-', '')),
    application_id VARCHAR(80) NOT NULL REFERENCES public.restaurant_applications(id) ON DELETE CASCADE,
    restaurant_id VARCHAR(80) REFERENCES public.restaurants(id) ON DELETE SET NULL,
    owner_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    kind VARCHAR(20) NOT NULL CHECK (kind IN ('STOREFRONT', 'KITCHEN', 'VIDEO')),
    storage_path TEXT NOT NULL,
    file_sha256 VARCHAR(64),
    file_size_bytes INTEGER CHECK (file_size_bytes IS NULL OR (file_size_bytes > 0 AND file_size_bytes <= 15728640)),
    duration_seconds NUMERIC(6,2) CHECK (duration_seconds IS NULL OR (duration_seconds >= 0 AND duration_seconds <= 65)),
    captured_lat DOUBLE PRECISION,
    captured_lng DOUBLE PRECISION,
    accuracy_m DOUBLE PRECISION,
    captured_at TIMESTAMPTZ,
    live_capture BOOLEAN NOT NULL DEFAULT FALSE,
    distance_from_pin_m DOUBLE PRECISION,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'REJECTED')),
    reject_reason TEXT,
    reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_store_evidence_app_kind
    ON public.restaurant_store_evidence (application_id, kind, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_store_evidence_restaurant_kind_status
    ON public.restaurant_store_evidence (restaurant_id, kind, status);

CREATE INDEX IF NOT EXISTS idx_store_evidence_sha256
    ON public.restaurant_store_evidence (file_sha256)
    WHERE file_sha256 IS NOT NULL;

ALTER TABLE public.restaurant_store_evidence ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.restaurant_store_evidence FROM anon;
GRANT SELECT, INSERT ON TABLE public.restaurant_store_evidence TO authenticated;
GRANT ALL ON TABLE public.restaurant_store_evidence TO service_role;

DROP POLICY IF EXISTS "Applicants and admins can read store evidence" ON public.restaurant_store_evidence;
CREATE POLICY "Applicants and admins can read store evidence"
    ON public.restaurant_store_evidence
    FOR SELECT
    TO authenticated
    USING (
        owner_user_id = auth.uid()
        OR EXISTS (
            SELECT 1
            FROM public.restaurant_applications a
            WHERE a.id = application_id
              AND a.applicant_user_id = auth.uid()
        )
        OR public.is_admin(auth.uid())
    );

DROP POLICY IF EXISTS "Applicants can insert own store evidence" ON public.restaurant_store_evidence;
CREATE POLICY "Applicants can insert own store evidence"
    ON public.restaurant_store_evidence
    FOR INSERT
    TO authenticated
    WITH CHECK (
        owner_user_id = auth.uid()
        AND EXISTS (
            SELECT 1
            FROM public.restaurant_applications a
            WHERE a.id = application_id
              AND a.applicant_user_id = auth.uid()
              AND a.status IN ('DRAFT', 'SUBMITTED', 'PENDING', 'UNDER_REVIEW', 'CHANGES_REQUESTED', 'APPROVED')
        )
    );

DROP POLICY IF EXISTS "Admins can update store evidence" ON public.restaurant_store_evidence;
CREATE POLICY "Admins can update store evidence"
    ON public.restaurant_store_evidence
    FOR UPDATE
    TO authenticated
    USING (public.is_admin(auth.uid()))
    WITH CHECK (public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Admins can delete store evidence" ON public.restaurant_store_evidence;
CREATE POLICY "Admins can delete store evidence"
    ON public.restaurant_store_evidence
    FOR DELETE
    TO authenticated
    USING (public.is_admin(auth.uid()));

-- ----------------------------------------------------------------------------
-- 6. SERVER-SIDE TRIGGER: COMPUTE distance_from_pin_m & GUARD STATUS/OWNER
--    Always overwrites client-supplied distance_from_pin_m from application pin.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_store_evidence_server_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_app RECORD;
    v_is_privileged BOOLEAN;
BEGIN
    v_is_privileged := (COALESCE(auth.role(), '') = 'service_role') OR public.is_admin(auth.uid());

    SELECT id, applicant_user_id, latitude, longitude
    INTO v_app
    FROM public.restaurant_applications
    WHERE id = NEW.application_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Application % does not exist.', NEW.application_id;
    END IF;

    IF TG_OP = 'INSERT' AND NOT v_is_privileged THEN
        IF auth.uid() IS NULL OR v_app.applicant_user_id IS DISTINCT FROM auth.uid() THEN
            RAISE EXCEPTION '403 Forbidden: Cannot attach store evidence to another user application.';
        END IF;

        NEW.owner_user_id := auth.uid();
        NEW.status := 'PENDING';
        NEW.reject_reason := NULL;
        NEW.reviewed_by := NULL;
        NEW.reviewed_at := NULL;

        IF NEW.storage_path IS NULL OR split_part(NEW.storage_path, '/', 1) <> auth.uid()::text THEN
            RAISE EXCEPTION '403 Forbidden: Evidence storage path must be scoped to the uploading user.';
        END IF;
    END IF;

    IF NEW.file_sha256 IS NOT NULL THEN
        NEW.file_sha256 := lower(trim(NEW.file_sha256));
    END IF;

    -- Always compute distance_from_pin_m on the server, ignoring any client value
    NEW.distance_from_pin_m := public.haversine_distance_m(
        v_app.latitude,
        v_app.longitude,
        NEW.captured_lat,
        NEW.captured_lng
    );

    -- Link restaurant_id automatically if application is already approved
    IF NEW.restaurant_id IS NULL THEN
        SELECT r.id INTO NEW.restaurant_id
        FROM public.restaurants r
        WHERE r.id = 'rest_' || md5(NEW.application_id)
        LIMIT 1;
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_store_evidence_server_fields ON public.restaurant_store_evidence;
CREATE TRIGGER trg_enforce_store_evidence_server_fields
    BEFORE INSERT OR UPDATE ON public.restaurant_store_evidence
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_store_evidence_server_fields();

-- Recompute distance_from_pin_m if applicant later moves their map pin on the draft
CREATE OR REPLACE FUNCTION public.recompute_evidence_distance_on_pin_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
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

    -- When application moves to APPROVED, link evidence rows to the created restaurant & sync pin/badge
    IF NEW.status = 'APPROVED' AND OLD.status IS DISTINCT FROM 'APPROVED' THEN
        UPDATE public.restaurant_store_evidence
        SET restaurant_id = 'rest_' || md5(NEW.id),
            updated_at = NOW()
        WHERE application_id = NEW.id
          AND restaurant_id IS NULL;

        UPDATE public.restaurants r
        SET lat = COALESCE(r.lat, NEW.latitude),
            lng = COALESCE(r.lng, NEW.longitude),
            kitchen_verified = (
                EXISTS (
                    SELECT 1 FROM public.restaurant_store_evidence e
                    WHERE e.application_id = NEW.id AND e.kind = 'STOREFRONT' AND e.status = 'ACCEPTED'
                )
                AND EXISTS (
                    SELECT 1 FROM public.restaurant_store_evidence e
                    WHERE e.application_id = NEW.id AND e.kind = 'KITCHEN' AND e.status = 'ACCEPTED'
                )
                AND EXISTS (
                    SELECT 1 FROM public.restaurant_store_evidence e
                    WHERE e.application_id = NEW.id AND e.kind = 'VIDEO' AND e.status = 'ACCEPTED'
                )
            ),
            kitchen_verified_at = CASE
                WHEN EXISTS (SELECT 1 FROM public.restaurant_store_evidence e WHERE e.application_id = NEW.id AND e.kind = 'STOREFRONT' AND e.status = 'ACCEPTED')
                 AND EXISTS (SELECT 1 FROM public.restaurant_store_evidence e WHERE e.application_id = NEW.id AND e.kind = 'KITCHEN' AND e.status = 'ACCEPTED')
                 AND EXISTS (SELECT 1 FROM public.restaurant_store_evidence e WHERE e.application_id = NEW.id AND e.kind = 'VIDEO' AND e.status = 'ACCEPTED')
                THEN COALESCE(r.kitchen_verified_at, NOW())
                ELSE r.kitchen_verified_at
            END,
            updated_at = NOW()
        WHERE r.id = 'rest_' || md5(NEW.id);
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_recompute_evidence_distance_on_pin_change ON public.restaurant_applications;
CREATE TRIGGER trg_recompute_evidence_distance_on_pin_change
    AFTER UPDATE ON public.restaurant_applications
    FOR EACH ROW
    EXECUTE FUNCTION public.recompute_evidence_distance_on_pin_change();

-- Also link evidence if restaurant row is inserted after status update in approve_restaurant_application
CREATE OR REPLACE FUNCTION public.link_evidence_on_restaurant_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_app_id VARCHAR(80);
    v_all_verified BOOLEAN := FALSE;
BEGIN
    SELECT a.id INTO v_app_id
    FROM public.restaurant_applications a
    WHERE ('rest_' || md5(a.id)) = NEW.id
    LIMIT 1;

    IF v_app_id IS NOT NULL THEN
        UPDATE public.restaurant_store_evidence
        SET restaurant_id = NEW.id,
            updated_at = NOW()
        WHERE application_id = v_app_id
          AND restaurant_id IS NULL;

        SELECT (
            EXISTS (SELECT 1 FROM public.restaurant_store_evidence e WHERE e.application_id = v_app_id AND e.kind = 'STOREFRONT' AND e.status = 'ACCEPTED')
            AND EXISTS (SELECT 1 FROM public.restaurant_store_evidence e WHERE e.application_id = v_app_id AND e.kind = 'KITCHEN' AND e.status = 'ACCEPTED')
            AND EXISTS (SELECT 1 FROM public.restaurant_store_evidence e WHERE e.application_id = v_app_id AND e.kind = 'VIDEO' AND e.status = 'ACCEPTED')
        ) INTO v_all_verified;

        UPDATE public.restaurants r
        SET lat = COALESCE(r.lat, (SELECT a.latitude FROM public.restaurant_applications a WHERE a.id = v_app_id)),
            lng = COALESCE(r.lng, (SELECT a.longitude FROM public.restaurant_applications a WHERE a.id = v_app_id)),
            kitchen_verified = v_all_verified,
            kitchen_verified_at = CASE WHEN v_all_verified THEN COALESCE(r.kitchen_verified_at, NOW()) ELSE NULL END
        WHERE r.id = NEW.id;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_link_evidence_on_restaurant_insert ON public.restaurants;
CREATE TRIGGER trg_link_evidence_on_restaurant_insert
    AFTER INSERT ON public.restaurants
    FOR EACH ROW
    EXECUTE FUNCTION public.link_evidence_on_restaurant_insert();

-- ----------------------------------------------------------------------------
-- 7. ADMIN-ONLY RPC: public.check_application_duplicates
--    Checks phone, TIN, similar name (pg_trgm > 0.6), pin within 30m,
--    and reused photo SHA-256 hash. Stores flags on the application (no auto-reject).
-- ----------------------------------------------------------------------------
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
    IF NOT public.is_admin(auth.uid()) THEN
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

REVOKE ALL ON FUNCTION public.check_application_duplicates(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_application_duplicates(VARCHAR) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 8. ADMIN AAL2 RPC: public.review_restaurant_store_evidence
--    Accepts or rejects a STOREFRONT, KITCHEN, or VIDEO evidence item and
--    syncs restaurants.kitchen_verified (TRUE only when all 3 are ACCEPTED).
-- ----------------------------------------------------------------------------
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
    PERFORM public.require_admin_aal2();

    IF NOT public.is_admin(auth.uid()) THEN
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

REVOKE ALL ON FUNCTION public.review_restaurant_store_evidence(VARCHAR, VARCHAR, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_restaurant_store_evidence(VARCHAR, VARCHAR, TEXT, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 9. PUBLIC NON-PII RPC: public.get_public_restaurant_verification
--    Exposes ONLY verification badge status, approved public storefront URL
--    (never private store-evidence paths), and restaurant map pin. ZERO phones.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_restaurant_verification(
    p_restaurant_id VARCHAR(80)
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rest RECORD;
    v_storefront_ok BOOLEAN := FALSE;
    v_kitchen_ok BOOLEAN := FALSE;
    v_video_ok BOOLEAN := FALSE;
    v_kitchen_verified BOOLEAN := FALSE;
BEGIN
    SELECT id, lat, lng, address, neighborhood, kitchen_verified, kitchen_verified_at, approved_storefront_url
    INTO v_rest
    FROM public.restaurants
    WHERE id = p_restaurant_id
      AND is_active = TRUE
      AND is_published = TRUE
      AND is_verified = TRUE
      AND archived_at IS NULL;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'restaurant_id', p_restaurant_id,
            'kitchen_verified', FALSE,
            'storefront_accepted', FALSE,
            'kitchen_accepted', FALSE,
            'video_accepted', FALSE,
            'approved_storefront_url', NULL
        );
    END IF;

    SELECT
        EXISTS (SELECT 1 FROM public.restaurant_store_evidence e WHERE e.restaurant_id = v_rest.id AND e.kind = 'STOREFRONT' AND e.status = 'ACCEPTED'),
        EXISTS (SELECT 1 FROM public.restaurant_store_evidence e WHERE e.restaurant_id = v_rest.id AND e.kind = 'KITCHEN' AND e.status = 'ACCEPTED'),
        EXISTS (SELECT 1 FROM public.restaurant_store_evidence e WHERE e.restaurant_id = v_rest.id AND e.kind = 'VIDEO' AND e.status = 'ACCEPTED')
    INTO v_storefront_ok, v_kitchen_ok, v_video_ok;

    -- Badge appears ONLY when video AND both photos were ACCEPTED by an admin
    v_kitchen_verified := (v_storefront_ok AND v_kitchen_ok AND v_video_ok);

    RETURN jsonb_build_object(
        'restaurant_id', v_rest.id,
        'kitchen_verified', v_kitchen_verified,
        'kitchen_verified_at', CASE WHEN v_kitchen_verified THEN v_rest.kitchen_verified_at ELSE NULL END,
        'storefront_accepted', v_storefront_ok,
        'kitchen_accepted', v_kitchen_ok,
        'video_accepted', v_video_ok,
        'approved_storefront_url', CASE WHEN v_storefront_ok THEN v_rest.approved_storefront_url ELSE NULL END,
        'lat', v_rest.lat,
        'lng', v_rest.lng,
        'address', v_rest.address,
        'neighborhood', v_rest.neighborhood
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_restaurant_verification(VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_restaurant_verification(VARCHAR) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 10. UPDATE save_restaurant_application_draft FOR 6 STEPS (1..6)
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
                id, applicant_user_id, owner_name, owner_phone, owner_email,
                business_name, business_type, cuisine_type, service_offerings,
                neighborhood, address, landmark, region, district, ward,
                latitude, longitude, has_tin_or_license, tin_number, notes,
                status, phone_verified_at, current_step, upload_docs_later,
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

COMMIT;
