-- Migration: 20261211000001_setup_wizard_readiness_and_ai_quota.sql
-- Description:
--   Prompt 29: Setup wizard ('Fungua duka lako') after approval.
--   1. Add AI menu-import daily rate-limit table & service_role RPC
--      consume_ai_menu_import_quota (20 calls / restaurant / day in Africa/Dar_es_Salaam).
--   2. Add payout_name_confirmed_by_owner & payout_name_lookup_source columns on
--      merchant_payout_destinations so owners confirm registered wallet/bank names
--      and admins verify ownership at Gate B launch review (never pay mismatched names).
--   3. Refine get_restaurant_launch_readiness so readiness_percent reaches 100% ONLY
--      when all real launch requirements are met (branch + coords, cover + logo,
--      opening hours, priced menu item, confirmed delivery pricing, encrypted payout
--      destination, 3 verified docs) and returns menu_photo_percent (60% soft goal).
--   4. Add secure member RPC confirm_branch_delivery_pricing_secure so the setup
--      wizard can confirm delivery pricing without direct table bypasses.
--   5. Harden approve_restaurant_launch to require a VERIFIED payout destination
--      (confirming name matches owner or business) before publishing.

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. AI MENU IMPORT DAILY QUOTA (20 CALLS / RESTAURANT / DAY EAT)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_menu_import_usage (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id VARCHAR(80) NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    mode VARCHAR(20) NOT NULL CHECK (mode IN ('PHOTO', 'DESCRIBE')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_menu_import_usage_rest_day
    ON public.ai_menu_import_usage (restaurant_id, created_at DESC);

ALTER TABLE public.ai_menu_import_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ai_menu_import_usage FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.ai_menu_import_usage TO service_role;

CREATE OR REPLACE FUNCTION public.consume_ai_menu_import_quota(
    p_restaurant_id VARCHAR(80),
    p_user_id UUID,
    p_mode VARCHAR(20),
    p_daily_limit INTEGER DEFAULT 20
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_day_start TIMESTAMPTZ;
    v_used INTEGER := 0;
    v_limit INTEGER := GREATEST(1, COALESCE(p_daily_limit, 20));
    v_is_allowed BOOLEAN := FALSE;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' THEN
        RAISE EXCEPTION '403 Forbidden: Service role required for AI quota metering.';
    END IF;

    -- Verify p_user_id is platform admin (direct profiles check, never service_role bypass)
    -- or an active restaurant member with OWNER / MANAGER / MANAGE_MENU permission
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = p_user_id
          AND (
              p.role IN ('ADMIN'::public.user_role_enum, 'SUPER_ADMIN'::public.user_role_enum)
              OR 'ADMIN'::public.user_role_enum = ANY(COALESCE(p.roles, ARRAY[]::public.user_role_enum[]))
              OR 'SUPER_ADMIN'::public.user_role_enum = ANY(COALESCE(p.roles, ARRAY[]::public.user_role_enum[]))
          )
    ) INTO v_is_allowed;

    IF NOT v_is_allowed THEN
        SELECT EXISTS (
            SELECT 1
            FROM public.restaurant_members rm
            WHERE rm.restaurant_id = p_restaurant_id
              AND rm.user_id = p_user_id
              AND rm.is_active = TRUE
              AND (
                  rm.role IN ('OWNER', 'MANAGER')
                  OR 'ALL' = ANY(rm.permissions)
                  OR 'MANAGE_MENU' = ANY(rm.permissions)
              )
        ) INTO v_is_allowed;
    END IF;

    IF NOT v_is_allowed THEN
        RAISE EXCEPTION '403 Forbidden: Only active restaurant menu managers can use AI menu tools.';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext('ai_menu_quota:' || p_restaurant_id));

    v_day_start := date_trunc('day', NOW() AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';

    SELECT COUNT(*)::INTEGER
    INTO v_used
    FROM public.ai_menu_import_usage
    WHERE restaurant_id = p_restaurant_id
      AND created_at >= v_day_start;

    IF v_used >= v_limit THEN
        RETURN jsonb_build_object(
            'allowed', FALSE,
            'used_today', v_used,
            'daily_limit', v_limit,
            'remaining_today', 0
        );
    END IF;

    INSERT INTO public.ai_menu_import_usage (restaurant_id, user_id, mode)
    VALUES (p_restaurant_id, p_user_id, upper(COALESCE(p_mode, 'PHOTO')));

    RETURN jsonb_build_object(
        'allowed', TRUE,
        'used_today', v_used + 1,
        'daily_limit', v_limit,
        'remaining_today', GREATEST(0, v_limit - (v_used + 1))
    );
END;
$$;

REVOKE ALL ON FUNCTION public.consume_ai_menu_import_quota(VARCHAR, UUID, VARCHAR, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_ai_menu_import_quota(VARCHAR, UUID, VARCHAR, INTEGER) TO service_role;

-- ----------------------------------------------------------------------------
-- 2. PAYOUT DESTINATION NAME CONFIRMATION METADATA
-- ----------------------------------------------------------------------------
ALTER TABLE public.merchant_payout_destinations
    ADD COLUMN IF NOT EXISTS payout_name_confirmed_by_owner BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS payout_name_lookup_source VARCHAR(30) NOT NULL DEFAULT 'MANUAL';

-- ----------------------------------------------------------------------------
-- 3. SECURE DELIVERY PRICING CONFIRMATION RPC (FOR SETUP WIZARD)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.confirm_branch_delivery_pricing_secure(
    p_branch_id UUID,
    p_pricing_mode VARCHAR(30) DEFAULT 'ROUTE_DISTANCE',
    p_base_fee_tzs INTEGER DEFAULT 2000,
    p_minimum_fee_tzs INTEGER DEFAULT 2000,
    p_max_delivery_distance_meters INTEGER DEFAULT 15000
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rest_id VARCHAR(80);
    v_mode VARCHAR(30) := CASE WHEN upper(trim(COALESCE(p_pricing_mode, ''))) = 'FIXED_ZONE' THEN 'FIXED_ZONE' ELSE 'ROUTE_DISTANCE' END;
    v_base INTEGER := GREATEST(0, COALESCE(p_base_fee_tzs, 2000));
    v_min INTEGER := GREATEST(0, COALESCE(p_minimum_fee_tzs, 2000));
    v_max_dist INTEGER := GREATEST(1000, LEAST(50000, COALESCE(p_max_delivery_distance_meters, 15000)));
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT restaurant_id INTO v_rest_id
    FROM public.restaurant_branches
    WHERE id = p_branch_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Branch % does not exist.', p_branch_id;
    END IF;

    IF NOT public.is_admin(auth.uid())
       AND NOT public.has_restaurant_permission(auth.uid(), v_rest_id, 'MANAGE_RESTAURANT') THEN
        RAISE EXCEPTION '403 Forbidden: MANAGE_RESTAURANT permission required.';
    END IF;

    INSERT INTO public.branch_delivery_pricing (
        branch_id,
        pricing_mode,
        base_fee_tzs,
        minimum_fee_tzs,
        max_delivery_distance_meters,
        configuration_confirmed,
        updated_at
    ) VALUES (
        p_branch_id,
        v_mode,
        v_base,
        v_min,
        v_max_dist,
        TRUE,
        NOW()
    )
    ON CONFLICT (branch_id) DO UPDATE SET
        pricing_mode = EXCLUDED.pricing_mode,
        base_fee_tzs = EXCLUDED.base_fee_tzs,
        minimum_fee_tzs = EXCLUDED.minimum_fee_tzs,
        max_delivery_distance_meters = EXCLUDED.max_delivery_distance_meters,
        configuration_confirmed = TRUE,
        updated_at = NOW();

    RETURN jsonb_build_object(
        'success', TRUE,
        'branch_id', p_branch_id,
        'pricing_mode', v_mode,
        'base_fee_tzs', v_base,
        'minimum_fee_tzs', v_min,
        'max_delivery_distance_meters', v_max_dist,
        'configuration_confirmed', TRUE
    );
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_branch_delivery_pricing_secure(UUID, VARCHAR, INTEGER, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_branch_delivery_pricing_secure(UUID, VARCHAR, INTEGER, INTEGER, INTEGER) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. REFINE get_restaurant_launch_readiness
--    Reaches 100% ONLY when all real requirements are met; exposes soft 60%
--    menu photo goal without making it a launch blocker.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_restaurant_launch_readiness(p_restaurant_id VARCHAR(80))
RETURNS JSONB AS $$
DECLARE
    v_rest RECORD;
    v_has_active_branch BOOLEAN := FALSE;
    v_branch_has_coords BOOLEAN := FALSE;
    v_has_opening_hours BOOLEAN := FALSE;
    v_has_logo BOOLEAN := FALSE;
    v_has_cover_image BOOLEAN := FALSE;
    v_has_storefront_image BOOLEAN := FALSE;
    v_has_verified_contact BOOLEAN := FALSE;
    v_has_menu BOOLEAN := FALSE;
    v_menu_item_count INTEGER := 0;
    v_menu_items_with_images INTEGER := 0;
    v_menu_photo_pct INTEGER := 0;
    v_has_payout_destination BOOLEAN := FALSE;
    v_has_verified_payout BOOLEAN := FALSE;
    v_delivery_configured BOOLEAN := FALSE;
    v_business_verified BOOLEAN := FALSE;
    v_readiness_score NUMERIC := 0;
    v_missing TEXT[] := ARRAY[]::TEXT[];
    v_can_submit BOOLEAN := TRUE;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.is_admin(auth.uid())
       AND NOT public.is_restaurant_member(p_restaurant_id) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership or admin role required.';
    END IF;

    SELECT * INTO v_rest FROM public.restaurants WHERE id = p_restaurant_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % not found.', p_restaurant_id;
    END IF;

    -- 1. Active branch
    SELECT EXISTS (
        SELECT 1 FROM public.restaurant_branches
        WHERE restaurant_id = p_restaurant_id AND is_active = TRUE
    ) INTO v_has_active_branch;
    IF NOT v_has_active_branch THEN
        v_missing := array_append(v_missing, 'At least one active branch is required');
        v_can_submit := FALSE;
    END IF;

    -- 2. Branch coordinates & address
    SELECT EXISTS (
        SELECT 1 FROM public.restaurant_branches
        WHERE restaurant_id = p_restaurant_id AND is_active = TRUE
          AND latitude BETWEEN -90 AND 90
          AND longitude BETWEEN -180 AND 180
          AND length(trim(COALESCE(address, ''))) > 0
    ) INTO v_branch_has_coords;
    IF NOT v_branch_has_coords THEN
        v_missing := array_append(v_missing, 'Branch must have valid map coordinates');
        v_can_submit := FALSE;
    END IF;

    -- 3. Opening hours
    SELECT EXISTS (
        SELECT 1 FROM public.branch_operating_hours boh
        JOIN public.restaurant_branches rb ON rb.id = boh.branch_id
        WHERE rb.restaurant_id = p_restaurant_id AND rb.is_active = TRUE
    ) INTO v_has_opening_hours;
    IF NOT v_has_opening_hours THEN
        v_missing := array_append(v_missing, 'Branch operating hours must be configured');
        v_can_submit := FALSE;
    END IF;

    -- 4. Cover photo & Logo
    v_has_logo := (v_rest.logo_url IS NOT NULL AND length(trim(v_rest.logo_url)) > 0);
    v_has_cover_image := (v_rest.cover_image_url IS NOT NULL AND length(trim(v_rest.cover_image_url)) > 0);
    v_has_storefront_image := (
        v_has_cover_image
        OR (v_rest.food_spot_photos IS NOT NULL AND array_length(v_rest.food_spot_photos, 1) > 0)
    );
    IF NOT v_has_cover_image THEN
        v_missing := array_append(v_missing, 'Cover photo is required');
        v_can_submit := FALSE;
    END IF;
    IF NOT v_has_logo THEN
        v_missing := array_append(v_missing, 'Restaurant logo is required');
        v_can_submit := FALSE;
    END IF;

    -- 5. Verified owner contact (supports Prompt 26 OTP verification as well as auth phone_confirmed_at)
    SELECT (
        EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = v_rest.owner_id AND p.is_phone_verified = TRUE
        )
        OR EXISTS (
            SELECT 1 FROM public.restaurant_applications a
            WHERE ('rest_' || md5(a.id)) = p_restaurant_id
              AND a.phone_verified_at IS NOT NULL
        )
        OR EXISTS (
            SELECT 1 FROM auth.users u
            WHERE u.id = v_rest.owner_id AND u.phone_confirmed_at IS NOT NULL
        )
    ) INTO v_has_verified_contact;

    -- 6. Menu items & 60% soft photo goal
    SELECT COUNT(*)::INTEGER INTO v_menu_item_count
    FROM public.menu_items
    WHERE restaurant_id = p_restaurant_id
      AND is_archived = FALSE
      AND is_available = TRUE
      AND price_tzs > 0;

    v_has_menu := (v_menu_item_count > 0);
    IF NOT v_has_menu THEN
        v_missing := array_append(v_missing, 'At least one priced, active menu item is required');
        v_can_submit := FALSE;
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_menu_items_with_images
    FROM public.menu_items
    WHERE restaurant_id = p_restaurant_id
      AND is_archived = FALSE
      AND is_available = TRUE
      AND price_tzs > 0
      AND (photo_url IS NOT NULL AND length(trim(photo_url)) > 0);

    IF v_menu_item_count > 0 THEN
        v_menu_photo_pct := ROUND((v_menu_items_with_images::NUMERIC * 100.0) / v_menu_item_count::NUMERIC)::INTEGER;
    END IF;

    -- 7. Delivery pricing configuration
    SELECT EXISTS (
        SELECT 1 FROM public.branch_delivery_pricing bdp
        JOIN public.restaurant_branches rb ON rb.id = bdp.branch_id
        WHERE rb.restaurant_id = p_restaurant_id
          AND rb.is_active = TRUE
          AND bdp.configuration_confirmed = TRUE
    ) INTO v_delivery_configured;
    IF NOT v_delivery_configured THEN
        v_missing := array_append(v_missing, 'Confirmed delivery configuration required');
        v_can_submit := FALSE;
    END IF;

    -- 8. Payout destination (encrypted row submitted by owner; admin verifies name match at launch review)
    SELECT EXISTS (
        SELECT 1
        FROM public.merchant_payout_destinations d
        JOIN public.merchant_payout_destination_secrets s ON s.destination_id = d.id
        WHERE d.restaurant_id = p_restaurant_id
          AND d.verification_status IN ('PENDING_VERIFICATION', 'VERIFIED')
          AND length(trim(COALESCE(d.account_name, ''))) > 0
          AND s.encrypted_account_reference LIKE 'pgp:v1:%'
    ) INTO v_has_payout_destination;

    SELECT EXISTS (
        SELECT 1
        FROM public.merchant_payout_destinations d
        JOIN public.merchant_payout_destination_secrets s ON s.destination_id = d.id
        WHERE d.restaurant_id = p_restaurant_id
          AND d.verification_status = 'VERIFIED'
          AND length(trim(COALESCE(d.account_name, ''))) > 0
          AND s.encrypted_account_reference LIKE 'pgp:v1:%'
    ) INTO v_has_verified_payout;

    IF NOT v_has_payout_destination THEN
        v_missing := array_append(v_missing, 'Encrypted payout destination with registered account name required');
        v_can_submit := FALSE;
    END IF;

    -- 9. Business verification documents (3 verified docs from Gate A)
    SELECT (count(DISTINCT document_type) = 3) INTO v_business_verified
    FROM public.restaurant_verification_documents
    WHERE restaurant_id = p_restaurant_id
      AND document_type IN ('BUSINESS_LICENSE', 'TIN_DOCUMENT', 'FOOD_OPERATION_DOCUMENT')
      AND verification_status = 'VERIFIED'
      AND reviewed_by IS NOT NULL
      AND public.is_admin(reviewed_by)
      AND reviewed_at IS NOT NULL
      AND length(trim(storage_path)) > 0;

    IF NOT COALESCE(v_business_verified, FALSE) THEN
        v_missing := array_append(v_missing, 'Reviewed business, tax and food-operation documents required');
        v_can_submit := FALSE;
    END IF;

    -- Exact 100% weight sum across all real launch criteria
    IF v_has_active_branch THEN v_readiness_score := v_readiness_score + 10; END IF;
    IF v_branch_has_coords THEN v_readiness_score := v_readiness_score + 10; END IF;
    IF v_has_cover_image THEN v_readiness_score := v_readiness_score + 10; END IF;
    IF v_has_logo THEN v_readiness_score := v_readiness_score + 5; END IF;
    IF v_has_opening_hours THEN v_readiness_score := v_readiness_score + 15; END IF;
    IF v_has_menu THEN v_readiness_score := v_readiness_score + 20; END IF;
    IF v_delivery_configured THEN v_readiness_score := v_readiness_score + 15; END IF;
    IF v_has_payout_destination THEN v_readiness_score := v_readiness_score + 10; END IF;
    IF v_business_verified THEN v_readiness_score := v_readiness_score + 5; END IF;

    RETURN jsonb_build_object(
        'restaurant_id', p_restaurant_id,
        'business_verified', v_business_verified,
        'has_active_branch', v_has_active_branch,
        'branch_has_coordinates', v_branch_has_coords,
        'has_opening_hours', v_has_opening_hours,
        'has_logo', v_has_logo,
        'has_cover_image', v_has_cover_image,
        'has_storefront_image', v_has_storefront_image,
        'has_verified_contact', v_has_verified_contact,
        'has_menu', v_has_menu,
        'menu_item_count', v_menu_item_count,
        'menu_items_with_images', v_menu_items_with_images,
        'menu_photo_percent', v_menu_photo_pct,
        'menu_photo_soft_goal_met', (v_menu_photo_pct >= 60),
        'has_payout_destination', v_has_payout_destination,
        'has_verified_payout_destination', v_has_verified_payout,
        'delivery_configured', v_delivery_configured,
        'readiness_percent', LEAST(100, ROUND(v_readiness_score)),
        'missing_requirements', v_missing,
        'can_submit_for_review', v_can_submit
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.get_restaurant_launch_readiness(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_restaurant_launch_readiness(VARCHAR) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. HARDEN approve_restaurant_launch:
--    Never publish until admin has verified the payout destination account name
--    matches the owner or business (has_verified_payout_destination = TRUE).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.approve_restaurant_launch(
    p_restaurant_id VARCHAR(80),
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_rest RECORD;
    v_readiness JSONB;
BEGIN
    PERFORM public.require_admin_aal2();

    IF NOT public.is_admin(auth.uid()) THEN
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
        updated_at = NOW()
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
            'launch_status', 'PUBLISHED'
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'restaurant_id', p_restaurant_id,
        'launch_status', 'PUBLISHED',
        'is_published', TRUE,
        'is_open', FALSE
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.approve_restaurant_launch(VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_restaurant_launch(VARCHAR, TEXT) TO authenticated, service_role;

COMMIT;
