-- ============================================================================
-- P3-4 Follow-up: Fix nested aggregate in get_portal_workspace aspects subquery
-- Recreated from 20261213000011_p3_4_server_numbers_truth.sql
-- Diff: wraps review_aspect_ratings GROUP BY in a derived table before jsonb_agg.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_portal_workspace(
    p_restaurant_id VARCHAR(80),
    p_branch_id     UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_now TIMESTAMPTZ := clock_timestamp();
    v_today_start TIMESTAMPTZ := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_today_date DATE := (v_now AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE;
    v_restaurant JSONB;
    v_branches JSONB;
    v_active_orders JSONB;
    v_counts JSONB;
    v_today_summary JSONB := NULL;
    v_rating_summary JSONB := NULL;
    v_verification_summary JSONB := NULL;
    v_last_updated_at TIMESTAMPTZ;
    v_active_branch_count INTEGER := 0;
    v_non_owner_staff_count INTEGER := 0;
    v_online_devices_count INTEGER := 0;
    v_open_disputes_count INTEGER := 0;
    v_can_view_finance BOOLEAN := FALSE;
    v_docs_approved BOOLEAN := FALSE;
    v_photos_approved BOOLEAN := FALSE;
    v_video_status TEXT := 'NONE';
    v_rest_is_verified BOOLEAN := FALSE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF NOT public.is_admin(v_uid) AND NOT public.is_restaurant_member(p_restaurant_id) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
    END IF;

    IF p_branch_id IS NOT NULL THEN
        PERFORM 1
        FROM public.restaurant_branches
        WHERE id = p_branch_id AND restaurant_id = p_restaurant_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION '404 Not Found: Branch % does not belong to restaurant %.', p_branch_id, p_restaurant_id;
        END IF;
    END IF;

    v_can_view_finance := public._caller_can_view_restaurant_finance(p_restaurant_id, v_uid);

    SELECT COUNT(*)::INTEGER INTO v_active_branch_count
    FROM public.restaurant_branches b
    WHERE b.restaurant_id = p_restaurant_id AND COALESCE(b.is_active, TRUE) = TRUE;

    SELECT COUNT(*)::INTEGER INTO v_non_owner_staff_count
    FROM public.restaurant_members rm
    WHERE rm.restaurant_id = p_restaurant_id
      AND rm.is_active = TRUE
      AND rm.role::TEXT <> 'OWNER';

    SELECT COUNT(*)::INTEGER INTO v_online_devices_count
    FROM public.branch_device_sessions s
    JOIN public.restaurant_branches b ON b.id = s.branch_id
    WHERE b.restaurant_id = p_restaurant_id
      AND (p_branch_id IS NULL OR s.branch_id = p_branch_id)
      AND s.last_seen_at >= (v_now - INTERVAL '3 minutes');

    SELECT (
        (
            SELECT COUNT(*)::INTEGER FROM public.refund_requests rr
            WHERE rr.restaurant_id = p_restaurant_id
              AND rr.status::TEXT IN ('PENDING', 'REQUESTED', 'UNDER_REVIEW', 'FAILED')
        ) + (
            SELECT COUNT(*)::INTEGER FROM public.financial_disputes fd
            WHERE fd.restaurant_id = p_restaurant_id
              AND fd.status::TEXT IN ('OPEN', 'UNDER_REVIEW', 'PENDING')
        )
    ) INTO v_open_disputes_count;

    SELECT COALESCE(r.is_verified, FALSE) INTO v_rest_is_verified
    FROM public.restaurants r WHERE r.id = p_restaurant_id;

    SELECT (
        COUNT(DISTINCT d.document_type) FILTER (
            WHERE d.document_type::TEXT IN ('BUSINESS_LICENSE', 'TIN_DOCUMENT', 'FOOD_OPERATION_DOCUMENT')
              AND d.verification_status::TEXT = 'APPROVED'
        ) >= 3
    ) INTO v_docs_approved
    FROM public.restaurant_verification_documents d
    WHERE d.restaurant_id = p_restaurant_id;

    BEGIN
        SELECT
            (
                COUNT(DISTINCT e.kind) FILTER (
                    WHERE e.kind IN ('STOREFRONT', 'KITCHEN') AND e.status = 'ACCEPTED'
                ) >= 2
            ),
            COALESCE(
                (
                    SELECT CASE
                        WHEN e2.status = 'ACCEPTED' THEN 'APPROVED'
                        WHEN e2.status = 'PENDING' THEN 'PENDING'
                        ELSE 'NONE'
                    END
                    FROM public.restaurant_store_evidence e2
                    JOIN public.restaurant_applications ra2 ON ra2.id = e2.application_id
                    WHERE ra2.restaurant_id = p_restaurant_id AND e2.kind = 'VIDEO'
                    ORDER BY e2.created_at DESC
                    LIMIT 1
                ),
                'NONE'
            )
        INTO v_photos_approved, v_video_status
        FROM public.restaurant_store_evidence e
        JOIN public.restaurant_applications ra ON ra.id = e.application_id
        WHERE ra.restaurant_id = p_restaurant_id;
    EXCEPTION WHEN OTHERS THEN
        v_photos_approved := v_rest_is_verified;
        v_video_status := 'NONE';
    END;

    v_verification_summary := jsonb_build_object(
        'documents_approved', COALESCE(v_docs_approved, FALSE) OR v_rest_is_verified,
        'photos_approved', COALESCE(v_photos_approved, FALSE) OR v_rest_is_verified,
        'is_verified', v_rest_is_verified OR (COALESCE(v_docs_approved, FALSE) AND COALESCE(v_photos_approved, FALSE)),
        'kitchen_video_status', COALESCE(v_video_status, 'NONE')
    );

    -- Canonical rating summary from restaurant_rating_aggregates + real review_aspect_ratings (>= 3 only)
    SELECT jsonb_build_object(
        'average', CASE
            WHEN COALESCE(agg.verified_review_count, 0) >= 3 THEN ROUND(agg.average_rating::NUMERIC, 1)
            ELSE NULL
        END,
        'raw_average', CASE
            WHEN COALESCE(agg.verified_review_count, 0) > 0 THEN ROUND(agg.average_rating::NUMERIC, 2)
            ELSE NULL
        END,
        'count', COALESCE(agg.verified_review_count, 0),
        'is_new', COALESCE(agg.verified_review_count, 0) < 3,
        'star_counts', jsonb_build_object(
            '1', COALESCE(agg.rating_1_count, 0),
            '2', COALESCE(agg.rating_2_count, 0),
            '3', COALESCE(agg.rating_3_count, 0),
            '4', COALESCE(agg.rating_4_count, 0),
            '5', COALESCE(agg.rating_5_count, 0)
        ),
        'aspects', COALESCE(
            (
                SELECT jsonb_agg(asp.row_json ORDER BY asp.aspect_type)
                FROM (
                    SELECT
                        a.aspect_type::TEXT AS aspect_type,
                        jsonb_build_object(
                            'aspect_type', a.aspect_type::TEXT,
                            'average', ROUND(AVG(a.rating_value)::NUMERIC, 1),
                            'count', COUNT(*)::INTEGER
                        ) AS row_json
                    FROM public.review_aspect_ratings a
                    JOIN public.reviews rev ON rev.id = a.review_id
                    WHERE rev.restaurant_id = p_restaurant_id
                      AND COALESCE(rev.moderation_status::TEXT, 'PUBLISHED') = 'PUBLISHED'
                    GROUP BY a.aspect_type
                    HAVING COUNT(*) >= 3
                ) asp
            ),
            '[]'::JSONB
        )
    )
    INTO v_rating_summary
    FROM public.restaurants r
    LEFT JOIN public.restaurant_rating_aggregates agg ON agg.restaurant_id = r.id
    WHERE r.id = p_restaurant_id;

    SELECT jsonb_build_object(
        'id', r.id,
        'name', r.name,
        'slug', r.slug,
        'cuisine_type', r.cuisine,
        'business_type', r.business_type,
        'portal_simple_mode_override', r.portal_simple_mode,
        'portal_simple_mode', COALESCE(
            r.portal_simple_mode,
            (
                upper(COALESCE(r.business_type, '')) = 'MAMA_LISHE'
                OR (v_active_branch_count <= 1 AND v_non_owner_staff_count = 0)
            )
        ),
        'simple_mode_default_reason', CASE
            WHEN r.portal_simple_mode IS NOT NULL THEN 'MANUAL'
            WHEN upper(COALESCE(r.business_type, '')) = 'MAMA_LISHE' THEN 'MAMA_LISHE'
            WHEN v_active_branch_count <= 1 AND v_non_owner_staff_count = 0 THEN 'SOLO_SINGLE_BRANCH'
            ELSE NULL
        END,
        'is_open', COALESCE(r.is_open, FALSE),
        'is_published', COALESCE(r.is_published, FALSE),
        'is_verified', (v_verification_summary->>'is_verified')::BOOLEAN,
        'launch_status', r.launch_status,
        'verification_status', r.verification_status,
        'rating', (v_rating_summary->>'average')::NUMERIC,
        'reviews_count', COALESCE((v_rating_summary->>'count')::INTEGER, 0),
        'neighborhood', r.neighborhood,
        'cover_image_url', r.cover_image_url,
        'logo_url', r.logo_url,
        'launched_at', r.launched_at
    )
    INTO v_restaurant
    FROM public.restaurants r
    WHERE r.id = p_restaurant_id;

    IF v_restaurant IS NULL THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % not found.', p_restaurant_id;
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', b.id,
                'restaurant_id', b.restaurant_id,
                'name', b.name,
                'address', b.address,
                'ward', b.ward,
                'district', b.district,
                'region', b.region,
                'phone', b.phone,
                'operational_mode', COALESCE(b.operational_mode, 'OPEN'),
                'paused_until', b.paused_until,
                'pause_reason', b.pause_reason,
                'busy_delay_minutes', COALESCE(b.busy_delay_minutes, 0),
                'base_prep_minutes', COALESCE(b.base_prep_minutes, 20),
                'usual_prep_minutes', COALESCE(b.usual_prep_minutes, b.base_prep_minutes, 20),
                'min_prep_minutes', COALESCE(b.min_prep_minutes, 10),
                'max_prep_minutes', COALESCE(b.max_prep_minutes, 60),
                'auto_accept_enabled', COALESCE(b.auto_accept_enabled, FALSE),
                'auto_accept_max_tzs', COALESCE(b.auto_accept_max_tzs, 150000),
                'auto_accept_max_items', COALESCE(b.auto_accept_max_items, 15),
                'kitchen_staff_can_accept', COALESCE(b.kitchen_staff_can_accept, TRUE),
                'prices_confirmed_at', b.prices_confirmed_at,
                'portal_heartbeat_at', b.portal_heartbeat_at,
                'kitchen_online', (
                    (b.portal_heartbeat_at IS NOT NULL AND b.portal_heartbeat_at >= (v_now - INTERVAL '3 minutes'))
                    OR EXISTS (
                        SELECT 1 FROM public.branch_device_sessions s
                        WHERE s.branch_id = b.id
                          AND s.last_seen_at >= (v_now - INTERVAL '3 minutes')
                    )
                ),
                'is_active', COALESCE(b.is_active, TRUE),
                'latitude', b.latitude,
                'longitude', b.longitude,
                'opening_hours', b.opening_hours,
                'created_at', b.created_at,
                'updated_at', b.updated_at
            )
            ORDER BY b.created_at ASC
        ),
        '[]'::JSONB
    )
    INTO v_branches
    FROM public.restaurant_branches b
    WHERE b.restaurant_id = p_restaurant_id;

    SELECT
        COALESCE(jsonb_agg(public._portal_order_card_json(o.id) ORDER BY o.created_at DESC), '[]'::JSONB),
        MAX(o.updated_at)
    INTO v_active_orders, v_last_updated_at
    FROM public.orders o
    WHERE o.restaurant_id = p_restaurant_id
      AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
      AND (
          o.status IN ('PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY')
          OR (o.status IN ('COMPLETED', 'CANCELLED') AND o.created_at >= v_today_start)
      );

    SELECT jsonb_build_object(
        'pending_orders', (
            SELECT COUNT(*)::INTEGER FROM public.orders o
            WHERE o.restaurant_id = p_restaurant_id
              AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
              AND o.status = 'PENDING'
        ),
        'kitchen_orders', (
            SELECT COUNT(*)::INTEGER FROM public.orders o
            WHERE o.restaurant_id = p_restaurant_id
              AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
              AND o.status IN ('ACCEPTED', 'PREPARING', 'READY')
        ),
        'active_orders', (
            SELECT COUNT(*)::INTEGER FROM public.orders o
            WHERE o.restaurant_id = p_restaurant_id
              AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)
              AND o.status IN ('PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY')
        ),
        'menu_items', (
            SELECT COUNT(*)::INTEGER FROM public.menu_items m
            WHERE m.restaurant_id = p_restaurant_id
        ),
        'pending_reservations', (
            SELECT COUNT(*)::INTEGER FROM public.reservations res
            WHERE res.restaurant_id = p_restaurant_id AND res.status::TEXT = 'PENDING'
        ),
        'open_custom_meals', (
            SELECT COUNT(*)::INTEGER FROM public.custom_meal_invitations inv
            WHERE inv.restaurant_id = p_restaurant_id AND inv.status::TEXT IN ('INVITED', 'PENDING', 'OPEN')
        ),
        'reviews_count', COALESCE((v_rating_summary->>'count')::INTEGER, 0),
        'staff_count', (
            SELECT COUNT(*)::INTEGER FROM public.restaurant_members rm
            WHERE rm.restaurant_id = p_restaurant_id AND rm.is_active = TRUE
        ),
        'open_disputes_count', v_open_disputes_count,
        'online_devices_count', v_online_devices_count
    )
    INTO v_counts;

    v_today_summary := public._compute_day_summary_internal(p_restaurant_id, p_branch_id, v_today_date, v_can_view_finance);

    RETURN jsonb_build_object(
        'restaurant', v_restaurant,
        'branches', v_branches,
        'counts', v_counts,
        'active_orders', v_active_orders,
        'today_summary', v_today_summary,
        'rating_summary', v_rating_summary,
        'verification_summary', v_verification_summary,
        'last_updated_at', COALESCE(v_last_updated_at, v_now),
        'server_now', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_portal_workspace(VARCHAR, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_portal_workspace(VARCHAR, UUID) TO authenticated, service_role;
