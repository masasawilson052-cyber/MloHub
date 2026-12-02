-- Migration: 20261202000008_restore_application_approval_guards.sql
-- Description:
--   Restores all admin/AAL2 authorization checks, document gates, and audit logging
--   that were inadvertently stripped when 20261030000001_supabase_october_data_api_grants.sql
--   recreated 6 SECURITY DEFINER admin RPCs:
--     1. approve_restaurant_application         (restored from 20260928000600)
--     2. request_restaurant_application_changes (restored from 20260928000100)
--     3. archive_restaurant_secure              (restored from 20260927000400)
--     4. unarchive_restaurant_secure            (restored from 20260923000003)
--     5. suspend_restaurant_secure              (restored from 20260927000200)
--     6. reactivate_restaurant_secure           (restored from 20260929000100; 1-arg overload dropped)
--   Also:
--     7. Recreates public.branch_menu_item_overrides without daily_limit (keeps grants).
--     8. Updates create_order_secure (from 20261202000006) to read daily_limit directly
--        from public.branch_menu_items instead of the public view.

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. RESTORE: public.approve_restaurant_application (exact from 20260928000600)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.approve_restaurant_application(p_application_id VARCHAR(80))
RETURNS JSONB AS $$
DECLARE
    v_app RECORD;
    v_rest_id VARCHAR(80);
    v_applicant UUID;
BEGIN
    -- Mandatory AAL2 verification for administrative actions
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

    -- Gate A Requirement: 3 required verification documents must be reviewed and verified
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

    -- Update application status to APPROVED
    UPDATE public.restaurant_applications
    SET status = 'APPROVED',
        reviewed_by = auth.uid(),
        reviewed_at = NOW(),
        updated_at = NOW()
    WHERE id = p_application_id;

    -- Stable restaurant identifier
    v_rest_id := 'rest_' || md5(p_application_id);

    -- Gate A Semantics: Merchant approved, store stays in private setup
    INSERT INTO public.restaurants (
        id,
        owner_id,
        name,
        slug,
        cuisine,
        address,
        neighborhood,
        is_verified,
        verification_status,
        launch_status,
        is_active,
        is_published,
        is_open,
        created_at,
        updated_at
    ) VALUES (
        v_rest_id,
        v_applicant,
        v_app.business_name,
        v_rest_id,
        COALESCE(v_app.cuisine_type, 'Swahili'),
        COALESCE(v_app.address, 'Dar es Salaam'),
        COALESCE(v_app.neighborhood, 'Mikocheni'),
        FALSE,                       -- Not verified yet (requires Gate B launch approval)
        'PENDING_VERIFICATION',      -- Two-Gate requirement
        'SETUP_REQUIRED',            -- Two-Gate requirement
        TRUE,
        FALSE,                       -- Must NEVER be published at Gate A
        FALSE,                       -- Closed until approved for launch
        NOW(),
        NOW()
    ) ON CONFLICT (id) DO UPDATE SET
        is_verified = FALSE,
        verification_status = 'PENDING_VERIFICATION',
        launch_status = 'SETUP_REQUIRED',
        is_active = TRUE,
        is_published = FALSE,
        is_open = FALSE,
        updated_at = NOW();

    -- Assign applicant as primary OWNER member
    INSERT INTO public.restaurant_members (
        user_id,
        restaurant_id,
        role,
        is_primary_owner,
        is_active,
        permissions,
        created_at,
        updated_at
    ) VALUES (
        v_applicant,
        v_rest_id,
        'OWNER',
        TRUE,
        TRUE,
        ARRAY['ALL'],
        NOW(),
        NOW()
    ) ON CONFLICT (user_id, restaurant_id) DO UPDATE SET
        role = 'OWNER',
        is_primary_owner = TRUE,
        is_active = TRUE,
        updated_at = NOW();

    -- Update user profile active restaurant & role
    UPDATE public.profiles
    SET role = 'RESTAURANT_OWNER',
        roles = ARRAY['CUSTOMER','RESTAURANT_OWNER']::public.user_role_enum[],
        account_type = 'RESTAURANT',
        active_workspace = 'RESTAURANT_OWNER',
        active_restaurant_id = v_rest_id,
        updated_at = NOW()
    WHERE id = v_applicant AND role = 'CUSTOMER';

    -- Link uploaded verification documents to the new restaurant record
    UPDATE public.restaurant_verification_documents
    SET restaurant_id = v_rest_id
    WHERE application_id = p_application_id;

    -- Audit log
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
            'launch_status', 'SETUP_REQUIRED'
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'restaurant_id', v_rest_id,
        'merchant_approved', TRUE,
        'launch_status', 'SETUP_REQUIRED',
        'is_published', FALSE
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.approve_restaurant_application(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_restaurant_application(VARCHAR) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. RESTORE: public.request_restaurant_application_changes (from 20260928000100)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_restaurant_application_changes(
    p_application_id VARCHAR(80),
    p_reason TEXT
)
RETURNS JSONB AS $$
DECLARE
    v_app RECORD;
BEGIN
    PERFORM public.require_admin_aal2();

    IF NOT public.is_admin(auth.uid()) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN
        RAISE EXCEPTION '400 Bad Request: Correction reason is required.';
    END IF;

    SELECT * INTO v_app FROM public.restaurant_applications WHERE id = p_application_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Application % does not exist.', p_application_id;
    END IF;

    UPDATE public.restaurant_applications
    SET status = 'CHANGES_REQUESTED',
        rejection_reason = trim(p_reason),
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
            'reason', trim(p_reason),
            'applicant_user_id', v_app.applicant_user_id,
            'business_name', v_app.business_name
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'application_id', p_application_id,
        'status', 'CHANGES_REQUESTED',
        'reason', trim(p_reason)
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.request_restaurant_application_changes(VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_restaurant_application_changes(VARCHAR, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. RESTORE: public.archive_restaurant_secure (from 20260927000400)
-- ----------------------------------------------------------------------------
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
    PERFORM public.require_admin_aal2();

    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF NOT public.is_admin(v_actor) THEN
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

REVOKE ALL ON FUNCTION public.archive_restaurant_secure(VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.archive_restaurant_secure(VARCHAR, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. RESTORE: public.unarchive_restaurant_secure (from 20260923000003)
-- ----------------------------------------------------------------------------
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
    IF v_actor IS NULL OR NOT public.is_admin(v_actor) THEN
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

REVOKE ALL ON FUNCTION public.unarchive_restaurant_secure(VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unarchive_restaurant_secure(VARCHAR, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. RESTORE: public.suspend_restaurant_secure (from 20260927000200)
-- ----------------------------------------------------------------------------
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
    PERFORM public.require_admin_aal2();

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

REVOKE ALL ON FUNCTION public.suspend_restaurant_secure(VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.suspend_restaurant_secure(VARCHAR, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 6. RESTORE: public.reactivate_restaurant_secure (from 20260929000100)
--    Drop the 1-arg signature introduced by 20261030000001 to prevent overload ambiguity.
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.reactivate_restaurant_secure(VARCHAR);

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
    PERFORM public.require_admin_aal2();

    IF v_actor IS NULL OR NOT public.is_admin(v_actor) THEN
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

REVOKE ALL ON FUNCTION public.reactivate_restaurant_secure(VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reactivate_restaurant_secure(VARCHAR, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 7. REMOVE daily_limit FROM PUBLIC VIEW public.branch_menu_item_overrides
--    (Keep grants; recreate create_order_secure reading daily_limit directly
--     from public.branch_menu_items so private portion limits stay private.)
-- ----------------------------------------------------------------------------
DROP VIEW IF EXISTS public.branch_menu_item_overrides;

CREATE VIEW public.branch_menu_item_overrides AS
SELECT
    id,
    branch_id,
    menu_item_id,
    price_tzs,
    NULL::TEXT AS item_name,
    is_available,
    NULL::BOOLEAN AS is_archived,
    stock_status::public.item_stock_status_enum AS stock_status,
    unavailable_until,
    updated_at,
    operational_status
FROM public.branch_menu_items;

GRANT SELECT ON public.branch_menu_item_overrides TO authenticated, anon, service_role;

-- ----------------------------------------------------------------------------
-- 8. UPDATE create_order_secure (from 20261202000006):
--    Read daily_limit from public.branch_menu_items instead of the public view.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_order_secure(
    p_branch_id             UUID,
    p_items                 JSONB,
    p_fulfillment_type      VARCHAR(30)  DEFAULT 'Delivery',
    p_delivery_address      TEXT         DEFAULT NULL,
    p_special_instructions  TEXT         DEFAULT NULL,
    p_delivery_zone_id      UUID         DEFAULT NULL,
    p_delivery_quote_id     UUID         DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_restaurant_id VARCHAR(80);
    v_branch RECORD;
    v_order_id VARCHAR(80);
    v_order_number VARCHAR(50);
    v_subtotal INTEGER := 0;
    v_service_fee INTEGER := 0;
    v_delivery_min_order_tzs INTEGER := 5000;
    v_min_order_subtotal INTEGER := 2000;
    v_effective_min_order INTEGER := 2000;
    v_delivery_fee INTEGER := 0;
    v_total INTEGER := 0;
    v_item RECORD;
    v_limit_item RECORD;
    v_base_trusted_price INTEGER;
    v_item_name TEXT;
    v_is_available BOOLEAN;
    v_is_archived BOOLEAN;
    v_line_subtotal INTEGER;
    v_items_count INTEGER := 0;
    v_total_units INTEGER := 0;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_dar_day_start TIMESTAMPTZ;
    v_dar_day_end TIMESTAMPTZ;
    v_zone RECORD;
    v_zone_min_order INTEGER := 0;
    v_quote RECORD;
    v_prep_quote INTEGER;
    v_item_stock_status item_stock_status_enum;
    v_item_op_status item_stock_status_enum;
    v_item_unavail_until TIMESTAMPTZ;
    v_item_daily_limit INTEGER;
    v_sold_today INTEGER;
    v_is_expired_temp BOOLEAN := FALSE;
    v_item_daypart_start TIME;
    v_item_daypart_end TIME;
    v_local_time TIMESTAMPTZ;
    v_local_clock TIME;
    v_maintenance BOOLEAN := FALSE;
    v_mod_result JSONB;
    v_mod_delta INTEGER;
    v_mod_snapshot JSONB;
    v_trusted_unit_price INTEGER;
    v_quote_distance INTEGER := NULL;
    v_quote_duration INTEGER := NULL;
    v_quote_dest_lat DOUBLE PRECISION := NULL;
    v_quote_dest_lng DOUBLE PRECISION := NULL;
    v_pricing_mode VARCHAR(30) := 'ROUTE_DISTANCE';
BEGIN
    IF p_fulfillment_type IS NULL OR p_fulfillment_type NOT IN ('Delivery', 'Takeaway', 'Dine-In') THEN
        RAISE EXCEPTION '400 Bad Request: INVALID_FULFILLMENT_TYPE: %', p_fulfillment_type;
    END IF;

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required to place an order.';
    END IF;

    IF NOT public.is_active_profile(v_user_id) THEN
        RAISE EXCEPTION '403 Forbidden: User account is suspended or inactive.';
    END IF;

    SELECT maintenance_mode INTO v_maintenance
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    IF v_maintenance IS TRUE THEN
        RAISE EXCEPTION '503 Service Unavailable: Platform is currently undergoing maintenance. New orders are temporarily paused.';
    END IF;

    SELECT
        delivery_min_order_tzs,
        minimum_order_value_tzs
    INTO
        v_delivery_min_order_tzs,
        v_min_order_subtotal
    FROM public.platform_financial_settings
    WHERE id = TRUE;

    v_delivery_min_order_tzs := COALESCE(v_delivery_min_order_tzs, 5000);
    v_min_order_subtotal     := COALESCE(v_min_order_subtotal, 2000);

    SELECT * INTO v_branch
    FROM public.restaurant_branches
    WHERE id = p_branch_id AND is_active = TRUE
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Branch % is inactive or does not exist.', p_branch_id;
    END IF;

    IF v_branch.operational_mode = 'CLOSED'
       OR (v_branch.operational_mode = 'PAUSED' AND (v_branch.paused_until IS NULL OR v_branch.paused_until > v_now)) THEN
        RAISE EXCEPTION 'BRANCH_NOT_ACCEPTING_ORDERS: Branch % is not accepting orders right now.', p_branch_id;
    END IF;

    IF NOT public.is_branch_within_opening_hours(p_branch_id, p_fulfillment_type, v_now) THEN
        RAISE EXCEPTION 'BRANCH_CLOSED_NOW: Branch % is outside its opening hours.', p_branch_id;
    END IF;

    v_restaurant_id := v_branch.restaurant_id;

    IF p_fulfillment_type = 'Delivery' THEN
        SELECT pricing_mode INTO v_pricing_mode
        FROM public.branch_delivery_pricing
        WHERE branch_id = p_branch_id;

        v_pricing_mode := COALESCE(v_pricing_mode, 'ROUTE_DISTANCE');

        IF v_pricing_mode = 'ROUTE_DISTANCE' THEN
            IF p_delivery_quote_id IS NULL THEN
                RAISE EXCEPTION 'DELIVERY_QUOTE_REQUIRED: Route-distance delivery requires a valid route delivery quote.';
            END IF;

            SELECT * INTO v_quote
            FROM public.delivery_quotes
            WHERE id = p_delivery_quote_id
            FOR UPDATE;

            IF NOT FOUND THEN
                RAISE EXCEPTION '404 Not Found: Delivery quote % not found.', p_delivery_quote_id;
            END IF;

            IF v_quote.user_id != v_user_id THEN
                RAISE EXCEPTION '403 Forbidden: Delivery quote does not belong to this customer.';
            END IF;

            IF v_quote.branch_id != p_branch_id THEN
                RAISE EXCEPTION '400 Bad Request: Delivery quote branch does not match order branch.';
            END IF;

            IF v_quote.consumed_at IS NOT NULL THEN
                RAISE EXCEPTION '409 Conflict: Delivery quote has already been consumed by order %.', v_quote.consumed_by_order_id;
            END IF;

            IF v_quote.expires_at <= v_now THEN
                RAISE EXCEPTION '410 Gone: Delivery quote has expired. Please refresh your quote.';
            END IF;

            v_delivery_fee := v_quote.delivery_fee_tzs;
            v_quote_distance := v_quote.distance_meters;
            v_quote_duration := v_quote.duration_seconds;
            v_quote_dest_lat := v_quote.destination_latitude;
            v_quote_dest_lng := v_quote.destination_longitude;
        ELSIF v_pricing_mode = 'FIXED_ZONE' THEN
            IF p_delivery_zone_id IS NULL THEN
                RAISE EXCEPTION 'DELIVERY_ZONE_REQUIRED: Fixed-zone delivery requires a valid delivery zone.';
            END IF;

            SELECT * INTO v_zone
            FROM public.branch_delivery_zones
            WHERE id = p_delivery_zone_id
              AND branch_id = p_branch_id
              AND is_active = TRUE;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'DELIVERY_ZONE_UNSUPPORTED: Delivery zone % does not serve branch % or is inactive.',
                    p_delivery_zone_id, p_branch_id;
            END IF;

            v_delivery_fee := v_zone.fee_tzs;
            v_zone_min_order := COALESCE(v_zone.minimum_order_tzs, 0);
        ELSE
            RAISE EXCEPTION 'DELIVERY_PRICING_INVALID: Unsupported branch delivery pricing mode %.', v_pricing_mode;
        END IF;
    ELSE
        v_delivery_fee := 0;
        p_delivery_quote_id := NULL;
    END IF;

    v_order_id     := 'ord_' || substr(md5(random()::text || clock_timestamp()::text), 1, 16);
    v_order_number := 'MLO-' || to_char(NOW(), 'YYMMDD') || '-' || substr(md5(random()::text), 1, 4);

    v_local_time  := timezone(COALESCE(v_branch.timezone, 'Africa/Dar_es_Salaam'), v_now);
    v_local_clock := v_local_time::time;
    v_dar_day_start := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_dar_day_end   := v_dar_day_start + INTERVAL '1 day';

    -- Acquire deterministic advisory locks and enforce per-dish daily portion limits
    -- (reads daily_limit directly from public.branch_menu_items, not the public view)
    FOR v_limit_item IN
        SELECT
            req.menu_item_id,
            SUM(req.quantity)::INTEGER AS requested_qty
        FROM jsonb_to_recordset(p_items)
            AS req(menu_item_id VARCHAR(80), quantity INTEGER)
        GROUP BY req.menu_item_id
        ORDER BY req.menu_item_id ASC
    LOOP
        IF v_limit_item.requested_qty IS NULL OR v_limit_item.requested_qty <= 0 THEN
            RAISE EXCEPTION '400 Bad Request: Quantity must be at least 1.';
        END IF;

        SELECT
            mi.item_name,
            bmi.daily_limit
        INTO
            v_item_name,
            v_item_daily_limit
        FROM public.menu_items mi
        LEFT JOIN public.branch_menu_items bmi
            ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
        WHERE mi.id = v_limit_item.menu_item_id
          AND mi.restaurant_id = v_restaurant_id;

        IF FOUND AND v_item_daily_limit IS NOT NULL THEN
            PERFORM pg_advisory_xact_lock(
                hashtext(p_branch_id::text),
                hashtext(v_limit_item.menu_item_id::text)
            );

            SELECT COALESCE(SUM(oi.quantity), 0)::INTEGER
            INTO v_sold_today
            FROM public.order_items oi
            JOIN public.orders o ON o.id = oi.order_id
            WHERE o.branch_id = p_branch_id
              AND oi.menu_item_id = v_limit_item.menu_item_id
              AND o.created_at >= v_dar_day_start
              AND o.created_at < v_dar_day_end
              AND o.status <> 'CANCELLED'::public.order_status_enum
              AND (
                  o.payment_status = 'SUCCESS'::public.payment_status_enum
                  OR o.created_at > (v_now - INTERVAL '15 minutes')
              );

            IF (v_sold_today + v_limit_item.requested_qty) > v_item_daily_limit THEN
                RAISE EXCEPTION '409 Conflict: DAILY_LIMIT_REACHED: Menu item "%" has only % portion(s) remaining today.',
                    v_item_name, GREATEST(v_item_daily_limit - v_sold_today, 0);
            END IF;
        END IF;
    END LOOP;

    FOR v_item IN
        SELECT * FROM jsonb_to_recordset(p_items)
            AS (menu_item_id VARCHAR(80), quantity INTEGER, special_notes TEXT, selected_modifiers JSONB)
    LOOP
        IF v_item.quantity <= 0 THEN
            RAISE EXCEPTION '400 Bad Request: Quantity must be at least 1.';
        END IF;

        SELECT
            COALESCE(bmi.price_tzs, mi.price_tzs),
            COALESCE(bmi.item_name, mi.item_name),
            COALESCE(bmi.is_available, mi.is_available),
            COALESCE(bmi.is_archived, mi.is_archived, false),
            COALESCE(bmi.stock_status, mi.stock_status, 'IN_STOCK'::item_stock_status_enum),
            COALESCE(bmi.operational_status, 'IN_STOCK'::item_stock_status_enum),
            COALESCE(bmi.unavailable_until, mi.unavailable_until),
            mi.daypart_start,
            mi.daypart_end,
            (
                bmi.unavailable_until IS NOT NULL
                AND bmi.unavailable_until <= v_now
                AND bmi.operational_status IN ('SOLD_OUT_TEMPORARILY'::item_stock_status_enum, 'TEMPORARILY_UNAVAILABLE'::item_stock_status_enum)
            )
        INTO
            v_base_trusted_price, v_item_name, v_is_available, v_is_archived,
            v_item_stock_status, v_item_op_status, v_item_unavail_until,
            v_item_daypart_start, v_item_daypart_end, v_is_expired_temp
        FROM public.menu_items mi
        LEFT JOIN public.branch_menu_item_overrides bmi
            ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
        WHERE mi.id = v_item.menu_item_id
          AND mi.restaurant_id = v_restaurant_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION '404 Not Found: Menu item % not found in this restaurant.', v_item.menu_item_id;
        END IF;

        IF v_is_archived = TRUE THEN
            RAISE EXCEPTION '410 Gone: Menu item "%" has been removed from the menu.', v_item_name;
        END IF;

        IF v_is_expired_temp THEN
            SELECT COALESCE(mi.is_available, TRUE), COALESCE(mi.stock_status, 'IN_STOCK'::item_stock_status_enum)
            INTO v_is_available, v_item_stock_status
            FROM public.menu_items mi
            WHERE mi.id = v_item.menu_item_id;
        END IF;

        IF v_item_unavail_until IS NOT NULL
           AND v_item_unavail_until > v_now
           AND (
               v_item_op_status IN ('SOLD_OUT_TEMPORARILY'::item_stock_status_enum, 'TEMPORARILY_UNAVAILABLE'::item_stock_status_enum)
               OR v_item_stock_status = 'TEMPORARILY_UNAVAILABLE'
           )
        THEN
            RAISE EXCEPTION '409 Conflict: Menu item "%" is temporarily unavailable until %.', v_item_name, v_item_unavail_until;
        END IF;

        IF v_is_available = FALSE THEN
            RAISE EXCEPTION '409 Conflict: Menu item "%" is currently unavailable.', v_item_name;
        END IF;

        IF v_item_stock_status = 'OUT_OF_STOCK' THEN
            RAISE EXCEPTION '409 Conflict: Menu item "%" is out of stock.', v_item_name;
        END IF;

        IF v_item_daypart_start IS NOT NULL AND v_item_daypart_end IS NOT NULL THEN
            IF v_local_clock < v_item_daypart_start OR v_local_clock > v_item_daypart_end THEN
                RAISE EXCEPTION '409 Conflict: Menu item "%" is only served between % and %.',
                    v_item_name, v_item_daypart_start, v_item_daypart_end;
            END IF;
        END IF;

        v_mod_result := public.validate_menu_item_modifiers(v_item.menu_item_id, v_item.selected_modifiers);
        v_mod_delta  := (v_mod_result->>'price_delta_tzs')::integer;
        v_trusted_unit_price := v_base_trusted_price + v_mod_delta;

        v_line_subtotal := v_trusted_unit_price * v_item.quantity;
        v_subtotal      := v_subtotal + v_line_subtotal;
        v_items_count   := v_items_count + 1;
        v_total_units   := v_total_units + v_item.quantity;
    END LOOP;

    IF v_items_count = 0 THEN
        RAISE EXCEPTION '400 Bad Request: Order must contain at least one item.';
    END IF;

    IF p_fulfillment_type = 'Delivery' THEN
        v_effective_min_order := GREATEST(v_delivery_min_order_tzs, v_zone_min_order);
        IF v_subtotal < v_effective_min_order THEN
            RAISE EXCEPTION '400 Bad Request: MIN_ORDER_DELIVERY:% Minimum for delivery is % TZS (current: % TZS).',
                v_effective_min_order, v_effective_min_order, v_subtotal;
        END IF;
    ELSE
        IF v_subtotal < v_min_order_subtotal THEN
            RAISE EXCEPTION '400 Bad Request: MIN_ORDER_GLOBAL:% Minimum order subtotal is % TZS (current: % TZS).',
                v_min_order_subtotal, v_min_order_subtotal, v_subtotal;
        END IF;
    END IF;

    v_service_fee := public.compute_service_fee_tzs(v_subtotal, p_fulfillment_type);

    v_total := v_subtotal + v_service_fee + v_delivery_fee;

    INSERT INTO public.orders (
        id,
        order_number,
        user_id,
        restaurant_id,
        branch_id,
        status,
        payment_status,
        subtotal_tzs,
        service_fee_tzs,
        total_tzs,
        delivery_fee_tzs,
        dining_option,
        delivery_address,
        special_instructions,
        delivery_quote_id,
        delivery_distance_meters,
        delivery_duration_seconds,
        delivery_destination_latitude,
        delivery_destination_longitude,
        estimated_prep_minutes,
        created_at,
        updated_at
    )
    VALUES (
        v_order_id,
        v_order_number,
        v_user_id,
        v_restaurant_id,
        p_branch_id,
        'PENDING',
        'PENDING',
        v_subtotal,
        v_service_fee,
        v_total,
        v_delivery_fee,
        p_fulfillment_type,
        p_delivery_address,
        p_special_instructions,
        p_delivery_quote_id,
        v_quote_distance,
        v_quote_duration,
        v_quote_dest_lat,
        v_quote_dest_lng,
        v_prep_quote,
        v_now,
        v_now
    );

    IF p_delivery_quote_id IS NOT NULL THEN
        UPDATE public.delivery_quotes
        SET consumed_at = v_now,
            consumed_by_order_id = v_order_id
        WHERE id = p_delivery_quote_id;
    END IF;

    FOR v_item IN
        SELECT * FROM jsonb_to_recordset(p_items)
            AS (menu_item_id VARCHAR(80), quantity INTEGER, special_notes TEXT, selected_modifiers JSONB)
    LOOP
        SELECT
            COALESCE(bmi.price_tzs, mi.price_tzs),
            COALESCE(bmi.item_name, mi.item_name)
        INTO v_base_trusted_price, v_item_name
        FROM public.menu_items mi
        LEFT JOIN public.branch_menu_item_overrides bmi
            ON bmi.menu_item_id = mi.id AND bmi.branch_id = p_branch_id
        WHERE mi.id = v_item.menu_item_id;

        v_mod_result := public.validate_menu_item_modifiers(v_item.menu_item_id, v_item.selected_modifiers);
        v_mod_delta  := (v_mod_result->>'price_delta_tzs')::integer;
        v_mod_snapshot := v_mod_result->'snapshot';
        v_trusted_unit_price := v_base_trusted_price + v_mod_delta;

        INSERT INTO public.order_items (
            id,
            order_id,
            menu_item_id,
            item_name,
            item_name_snapshot,
            unit_price_tzs,
            price_snapshot,
            quantity,
            total_price_tzs,
            special_notes,
            selected_modifiers
        )
        VALUES (
            'item_ord_' || substr(md5(random()::text || clock_timestamp()::text), 1, 16),
            v_order_id,
            v_item.menu_item_id,
            v_item_name,
            v_item_name,
            v_trusted_unit_price,
            v_trusted_unit_price,
            v_item.quantity,
            v_trusted_unit_price * v_item.quantity,
            v_item.special_notes,
            v_mod_snapshot
        );
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'order_id', v_order_id,
        'order_number', v_order_number,
        'subtotal_tzs', v_subtotal,
        'service_fee_tzs', v_service_fee,
        'delivery_fee_tzs', v_delivery_fee,
        'total_tzs', v_total,
        'fulfillment_type', p_fulfillment_type
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.create_order_secure(UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_order_secure(UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID) TO authenticated, service_role;

COMMIT;
