-- ============================================================================
-- P5-3 (Part 2): Operations & Service Zones RPCs
--   - get_public_platform_switches (reads active paused_zones table)
--   - pause_service_zone_secure / resume_service_zone_secure (ops.act + incident + audit)
--   - upsert_service_city_secure / upsert_service_area_secure (settings.edit + audit)
--   - get_admin_service_zones_overview (ops.view: map areas, branches, 1d/7d metrics)
--   - get_admin_live_ops (ops.view: adds auto_paused_branches, p1_cases, offline_alerts, kitchens)
--   - get_admin_orders (ops.view: adds zone/dining_option/payment_method filters)
--   - set_platform_switch_secure (syncs PAUSED_ZONES with paused_zones table)
-- ============================================================================

-- 1. Recreate get_public_platform_switches from 20261215000003
--    Diff: reads active paused_zones from public.paused_zones table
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
    v_placeholder_digits TEXT := '255700' || repeat('0', 6);
    v_phone TEXT := '';
    v_whatsapp TEXT := '';
    v_paused_zones TEXT[] := '{}'::TEXT[];
BEGIN
    SELECT COALESCE(array_agg(pz.area_name ORDER BY pz.created_at ASC), '{}'::TEXT[])
    INTO v_paused_zones
    FROM public.paused_zones pz
    WHERE pz.is_active = TRUE
      AND (pz.paused_until IS NULL OR pz.paused_until > v_now);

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
            'paused_zones', to_jsonb(COALESCE(v_paused_zones, '{}'::TEXT[])),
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

    v_phone := COALESCE(trim(v_row.support_phone), '');
    IF regexp_replace(v_phone, '\D', '', 'g') = v_placeholder_digits THEN
        v_phone := '';
    END IF;

    v_whatsapp := COALESCE(trim(v_row.support_whatsapp), '');
    IF regexp_replace(v_whatsapp, '\D', '', 'g') = v_placeholder_digits THEN
        v_whatsapp := '';
    END IF;

    RETURN jsonb_build_object(
        'maintenance_mode', COALESCE(v_row.maintenance_mode, FALSE),
        'orders_paused', COALESCE(v_row.orders_paused, FALSE),
        'paused_zones', to_jsonb(COALESCE(v_paused_zones, '{}'::TEXT[])),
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
            'phone', v_phone,
            'whatsapp', v_whatsapp,
            'email', COALESCE(trim(v_row.support_email), ''),
            'hours', COALESCE(trim(v_row.support_hours), '')
        ),
        'updated_at', v_row.updated_at
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_platform_switches() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_platform_switches() TO anon, authenticated, service_role;

-- 2. Pause / Resume Service Zone (ops.act + AAL2 + platform_incidents + audit)
CREATE OR REPLACE FUNCTION public.pause_service_zone_secure(
    p_service_area_id     UUID,
    p_scope               TEXT DEFAULT 'DELIVERY_INTO_AREA',
    p_reason              TEXT DEFAULT '',
    p_customer_message_en TEXT DEFAULT '',
    p_customer_message_sw TEXT DEFAULT '',
    p_paused_until        TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT := 'Admin';
    v_area RECORD;
    v_scope TEXT := upper(trim(COALESCE(p_scope, 'DELIVERY_INTO_AREA')));
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_msg_en TEXT := trim(COALESCE(p_customer_message_en, ''));
    v_msg_sw TEXT := trim(COALESCE(p_customer_message_sw, ''));
    v_now TIMESTAMPTZ := clock_timestamp();
    v_pause_id UUID;
    v_inc_key TEXT;
BEGIN
    PERFORM public.require_admin_permission_aal2('ops.act');

    IF v_scope NOT IN ('DELIVERY_INTO_AREA', 'RESTAURANTS_IN_AREA', 'BOTH') THEN
        RAISE EXCEPTION '400 INVALID_PAUSE_SCOPE: Scope must be DELIVERY_INTO_AREA, RESTAURANTS_IN_AREA, or BOTH.';
    END IF;
    IF length(v_reason) < 3 THEN
        RAISE EXCEPTION '400 REASON_REQUIRED: A short reason (3+ chars) is required.';
    END IF;

    SELECT * INTO v_area FROM public.service_areas WHERE id = p_service_area_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 SERVICE_AREA_NOT_FOUND: Service area % not found.', p_service_area_id;
    END IF;

    SELECT COALESCE(NULLIF(trim(full_name), ''), 'Admin') INTO v_actor_name
    FROM public.profiles WHERE id = v_actor;

    IF v_msg_en = '' THEN
        v_msg_en := 'Ordering is temporarily paused in ' || v_area.name || '.';
    END IF;
    IF v_msg_sw = '' THEN
        v_msg_sw := 'Uagizaji umesimamishwa kwa muda katika eneo la ' || v_area.name || '.';
    END IF;

    -- Deactivate any previous active pause for this area
    UPDATE public.paused_zones
    SET is_active = FALSE,
        resumed_by = v_actor,
        resumed_at = v_now
    WHERE is_active = TRUE
      AND (service_area_id = p_service_area_id OR lower(trim(area_name)) = lower(trim(v_area.name)));

    INSERT INTO public.paused_zones (
        service_area_id, area_name, scope, reason,
        customer_message_en, customer_message_sw, paused_until,
        is_active, paused_by
    ) VALUES (
        v_area.id, v_area.name, v_scope, v_reason,
        v_msg_en, v_msg_sw, p_paused_until,
        TRUE, v_actor
    )
    RETURNING id INTO v_pause_id;

    PERFORM public._sync_paused_zones_array();

    v_inc_key := 'PAUSED_ZONE:' || upper(v_area.name);
    IF NOT EXISTS (SELECT 1 FROM public.platform_incidents WHERE switch_key = v_inc_key AND status = 'OPEN') THEN
        INSERT INTO public.platform_incidents (
            switch_key, scope_value, status, opened_by, opened_by_name, opened_at, open_reason, metadata
        ) VALUES (
            v_inc_key, v_area.name, 'OPEN', v_actor, v_actor_name, v_now, v_reason,
            jsonb_build_object('service_area_id', v_area.id, 'scope', v_scope, 'paused_until', p_paused_until)
        );
    END IF;

    INSERT INTO public.audit_logs (admin_user_id, admin_name, action, target_type, target_id, details, created_at)
    VALUES (
        v_actor::TEXT, v_actor_name, 'PAUSE_SERVICE_ZONE', 'SERVICE_AREA', v_area.id::TEXT,
        jsonb_build_object('pause_id', v_pause_id, 'area_name', v_area.name, 'scope', v_scope, 'reason', v_reason, 'paused_until', p_paused_until),
        v_now
    );

    RETURN jsonb_build_object('success', TRUE, 'pause_id', v_pause_id, 'area_name', v_area.name, 'scope', v_scope);
END;
$$;

CREATE OR REPLACE FUNCTION public.resume_service_zone_secure(
    p_service_area_id UUID,
    p_note            TEXT DEFAULT 'Zone resumed'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT := 'Admin';
    v_area RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_note TEXT := COALESCE(NULLIF(trim(p_note), ''), 'Zone resumed');
BEGIN
    PERFORM public.require_admin_permission_aal2('ops.act');

    SELECT * INTO v_area FROM public.service_areas WHERE id = p_service_area_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 SERVICE_AREA_NOT_FOUND: Service area % not found.', p_service_area_id;
    END IF;

    SELECT COALESCE(NULLIF(trim(full_name), ''), 'Admin') INTO v_actor_name
    FROM public.profiles WHERE id = v_actor;

    UPDATE public.paused_zones
    SET is_active = FALSE,
        resumed_by = v_actor,
        resumed_at = v_now
    WHERE is_active = TRUE
      AND (service_area_id = p_service_area_id OR lower(trim(area_name)) = lower(trim(v_area.name)));

    PERFORM public._sync_paused_zones_array();

    UPDATE public.platform_incidents
    SET status = 'CLOSED',
        closed_by = v_actor,
        closed_by_name = v_actor_name,
        closed_at = v_now,
        close_note = v_note
    WHERE switch_key = 'PAUSED_ZONE:' || upper(v_area.name)
      AND status = 'OPEN';

    INSERT INTO public.audit_logs (admin_user_id, admin_name, action, target_type, target_id, details, created_at)
    VALUES (
        v_actor::TEXT, v_actor_name, 'RESUME_SERVICE_ZONE', 'SERVICE_AREA', v_area.id::TEXT,
        jsonb_build_object('area_name', v_area.name, 'note', v_note),
        v_now
    );

    RETURN jsonb_build_object('success', TRUE, 'area_name', v_area.name);
END;
$$;

-- 3. Service Cities & Areas CRUD (settings.edit + AAL2 + audit)
CREATE OR REPLACE FUNCTION public.upsert_service_city_secure(
    p_id        UUID DEFAULT NULL,
    p_name      TEXT DEFAULT '',
    p_region    TEXT DEFAULT 'Tanzania',
    p_is_active BOOLEAN DEFAULT TRUE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_id UUID := p_id;
    v_name TEXT := trim(COALESCE(p_name, ''));
BEGIN
    PERFORM public.require_admin_permission_aal2('settings.edit');
    IF length(v_name) < 2 THEN
        RAISE EXCEPTION '400 INVALID_CITY_NAME: City name is required.';
    END IF;

    IF v_id IS NULL THEN
        INSERT INTO public.service_cities (name, region, is_active)
        VALUES (v_name, COALESCE(NULLIF(trim(p_region), ''), 'Tanzania'), COALESCE(p_is_active, TRUE))
        ON CONFLICT (name) DO UPDATE SET region = EXCLUDED.region, is_active = EXCLUDED.is_active
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.service_cities
        SET name = v_name,
            region = COALESCE(NULLIF(trim(p_region), ''), region),
            is_active = COALESCE(p_is_active, is_active)
        WHERE id = v_id;
    END IF;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (v_actor::TEXT, 'UPSERT_SERVICE_CITY', 'SERVICE_CITY', v_id::TEXT, jsonb_build_object('name', v_name, 'is_active', p_is_active));

    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_service_area_secure(
    p_id               UUID DEFAULT NULL,
    p_city_id          UUID DEFAULT NULL,
    p_name             TEXT DEFAULT '',
    p_center_latitude  DOUBLE PRECISION DEFAULT NULL,
    p_center_longitude DOUBLE PRECISION DEFAULT NULL,
    p_radius_km        NUMERIC DEFAULT 5.0,
    p_is_active        BOOLEAN DEFAULT TRUE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_id UUID := p_id;
    v_name TEXT := trim(COALESCE(p_name, ''));
BEGIN
    PERFORM public.require_admin_permission_aal2('settings.edit');
    IF p_city_id IS NULL OR length(v_name) < 2 THEN
        RAISE EXCEPTION '400 INVALID_SERVICE_AREA: City and area name are required.';
    END IF;

    IF v_id IS NULL THEN
        INSERT INTO public.service_areas (
            city_id, name, center_latitude, center_longitude, radius_km, is_active
        ) VALUES (
            p_city_id, v_name, p_center_latitude, p_center_longitude, GREATEST(0.5, COALESCE(p_radius_km, 5.0)), COALESCE(p_is_active, TRUE)
        )
        ON CONFLICT (city_id, name) DO UPDATE SET
            center_latitude = COALESCE(EXCLUDED.center_latitude, public.service_areas.center_latitude),
            center_longitude = COALESCE(EXCLUDED.center_longitude, public.service_areas.center_longitude),
            radius_km = EXCLUDED.radius_km,
            is_active = EXCLUDED.is_active
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.service_areas
        SET name = v_name,
            center_latitude = COALESCE(p_center_latitude, center_latitude),
            center_longitude = COALESCE(p_center_longitude, center_longitude),
            radius_km = GREATEST(0.5, COALESCE(p_radius_km, radius_km)),
            is_active = COALESCE(p_is_active, is_active)
        WHERE id = v_id;
    END IF;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_actor::TEXT, 'UPSERT_SERVICE_AREA', 'SERVICE_AREA', v_id::TEXT,
        jsonb_build_object('name', v_name, 'lat', p_center_latitude, 'lng', p_center_longitude, 'radius_km', p_radius_km, 'is_active', p_is_active)
    );

    RETURN v_id;
END;
$$;

-- 4. Service Zones Overview + Today & 7-day Zone Metrics (ops.view)
CREATE OR REPLACE FUNCTION public.get_admin_service_zones_overview()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_day_start TIMESTAMPTZ := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_7d_start TIMESTAMPTZ := v_day_start - INTERVAL '6 days';
    v_cities JSONB := '[]'::jsonb;
    v_areas JSONB := '[]'::jsonb;
    v_branch_zones JSONB := '[]'::jsonb;
BEGIN
    PERFORM public.require_admin_permission_aal2('ops.view');

    SELECT COALESCE(jsonb_agg(to_jsonb(sc) ORDER BY sc.name ASC), '[]'::jsonb)
    INTO v_cities
    FROM public.service_cities sc;

    SELECT COALESCE(jsonb_agg(area_obj ORDER BY area_obj->>'city_name' ASC, area_obj->>'name' ASC), '[]'::jsonb)
    INTO v_areas
    FROM (
        SELECT jsonb_build_object(
            'id', sa.id,
            'city_id', sa.city_id,
            'city_name', c.name,
            'name', sa.name,
            'center_latitude', sa.center_latitude,
            'center_longitude', sa.center_longitude,
            'radius_km', sa.radius_km,
            'is_active', sa.is_active,
            'active_pause', (
                SELECT jsonb_build_object(
                    'id', pz.id, 'scope', pz.scope, 'reason', pz.reason,
                    'customer_message_en', pz.customer_message_en,
                    'customer_message_sw', pz.customer_message_sw,
                    'paused_until', pz.paused_until, 'created_at', pz.created_at
                )
                FROM public.paused_zones pz
                WHERE pz.is_active = TRUE
                  AND (pz.paused_until IS NULL OR pz.paused_until > v_now)
                  AND (pz.service_area_id = sa.id OR lower(trim(pz.area_name)) = lower(trim(sa.name)))
                ORDER BY pz.created_at DESC
                LIMIT 1
            ),
            'open_restaurants_count', (
                SELECT COUNT(DISTINCT rb.restaurant_id)
                FROM public.restaurant_branches rb
                JOIN public.restaurants r ON r.id = rb.restaurant_id
                WHERE rb.is_active = TRUE
                  AND r.is_active = TRUE
                  AND rb.operational_mode = 'OPEN'::public.branch_operational_mode_enum
                  AND (
                      lower(trim(COALESCE(rb.ward, ''))) = lower(trim(sa.name))
                      OR (
                          sa.center_latitude IS NOT NULL AND sa.center_longitude IS NOT NULL
                          AND rb.latitude IS NOT NULL AND rb.longitude IS NOT NULL
                          AND public.haversine_distance_m(rb.latitude::DOUBLE PRECISION, rb.longitude::DOUBLE PRECISION, sa.center_latitude::DOUBLE PRECISION, sa.center_longitude::DOUBLE PRECISION)
                              <= (COALESCE(sa.radius_km, 5.0)::DOUBLE PRECISION * 1000.0)
                      )
                  )
            ),
            'today', (
                SELECT jsonb_build_object(
                    'orders_count', COUNT(*) FILTER (WHERE o.payment_status IN ('SUCCESS'::public.payment_status_enum, 'PENDING_CASH'::public.payment_status_enum)),
                    'missed_orders_count', COUNT(*) FILTER (WHERE o.status = 'CANCELLED'::public.order_status_enum AND o.cancellation_reason_code IN ('ACCEPT_TIMEOUT', 'KITCHEN_TOO_BUSY')),
                    'avg_delivery_minutes', ROUND(AVG(EXTRACT(EPOCH FROM (o.completed_at - o.created_at)) / 60.0) FILTER (WHERE o.status = 'COMPLETED'::public.order_status_enum AND o.dining_option = 'Delivery' AND o.completed_at IS NOT NULL))::INTEGER
                )
                FROM public.orders o
                JOIN public.restaurant_branches rb ON rb.id = o.branch_id
                WHERE o.created_at >= v_day_start
                  AND (
                      lower(trim(COALESCE(rb.ward, ''))) = lower(trim(sa.name))
                      OR (
                          sa.center_latitude IS NOT NULL AND sa.center_longitude IS NOT NULL
                          AND rb.latitude IS NOT NULL AND rb.longitude IS NOT NULL
                          AND public.haversine_distance_m(rb.latitude::DOUBLE PRECISION, rb.longitude::DOUBLE PRECISION, sa.center_latitude::DOUBLE PRECISION, sa.center_longitude::DOUBLE PRECISION)
                              <= (COALESCE(sa.radius_km, 5.0)::DOUBLE PRECISION * 1000.0)
                      )
                  )
            ),
            'last_7d', (
                SELECT jsonb_build_object(
                    'orders_count', COUNT(*) FILTER (WHERE o.payment_status IN ('SUCCESS'::public.payment_status_enum, 'PENDING_CASH'::public.payment_status_enum)),
                    'missed_orders_count', COUNT(*) FILTER (WHERE o.status = 'CANCELLED'::public.order_status_enum AND o.cancellation_reason_code IN ('ACCEPT_TIMEOUT', 'KITCHEN_TOO_BUSY')),
                    'avg_delivery_minutes', ROUND(AVG(EXTRACT(EPOCH FROM (o.completed_at - o.created_at)) / 60.0) FILTER (WHERE o.status = 'COMPLETED'::public.order_status_enum AND o.dining_option = 'Delivery' AND o.completed_at IS NOT NULL))::INTEGER
                )
                FROM public.orders o
                JOIN public.restaurant_branches rb ON rb.id = o.branch_id
                WHERE o.created_at >= v_7d_start
                  AND (
                      lower(trim(COALESCE(rb.ward, ''))) = lower(trim(sa.name))
                      OR (
                          sa.center_latitude IS NOT NULL AND sa.center_longitude IS NOT NULL
                          AND rb.latitude IS NOT NULL AND rb.longitude IS NOT NULL
                          AND public.haversine_distance_m(rb.latitude::DOUBLE PRECISION, rb.longitude::DOUBLE PRECISION, sa.center_latitude::DOUBLE PRECISION, sa.center_longitude::DOUBLE PRECISION)
                              <= (COALESCE(sa.radius_km, 5.0)::DOUBLE PRECISION * 1000.0)
                      )
                  )
            )
        ) AS area_obj
        FROM public.service_areas sa
        JOIN public.service_cities c ON c.id = sa.city_id
    ) q;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', bdz.id, 'branch_id', bdz.branch_id, 'branch_name', rb.name,
            'restaurant_name', r.name, 'zone_name', bdz.zone_name,
            'fee_tzs', bdz.fee_tzs, 'minimum_order_tzs', bdz.minimum_order_tzs,
            'estimated_delivery_minutes', bdz.estimated_delivery_minutes,
            'supported_wards', bdz.supported_wards, 'is_active', bdz.is_active
        ) ORDER BY r.name ASC, bdz.zone_name ASC
    ), '[]'::jsonb)
    INTO v_branch_zones
    FROM public.branch_delivery_zones bdz
    JOIN public.restaurant_branches rb ON rb.id = bdz.branch_id
    JOIN public.restaurants r ON r.id = rb.restaurant_id
    WHERE bdz.is_active = TRUE;

    RETURN jsonb_build_object('cities', v_cities, 'areas', v_areas, 'branch_delivery_zones', v_branch_zones);
END;
$$;

-- 5. Recreate get_admin_live_ops from 20261215000007 (adds auto_paused_branches, p1_cases, offline_alerts, kitchens)
CREATE OR REPLACE FUNCTION public.get_admin_live_ops()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_day_start TIMESTAMPTZ;
    v_day_end TIMESTAMPTZ;
    v_counts JSONB;
    v_problems JSONB;
    v_silent_branches JSONB;
    v_open_incidents JSONB;
    v_auto_paused JSONB;
    v_p1_cases JSONB;
    v_offline_alerts JSONB;
    v_kitchens JSONB;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT (auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin', 'service_role'))
       AND NOT public.has_admin_permission('ops.view') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    v_day_start := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_day_end := v_day_start + INTERVAL '1 day';

    SELECT jsonb_build_object(
        'waiting_for_payment', COUNT(*) FILTER (
            WHERE o.status NOT IN ('CANCELLED'::public.order_status_enum, 'COMPLETED'::public.order_status_enum)
              AND o.payment_status = 'PENDING'::public.payment_status_enum
        ),
        'waiting_for_restaurant', COUNT(*) FILTER (
            WHERE o.status = 'PENDING'::public.order_status_enum
              AND o.payment_status IN ('SUCCESS'::public.payment_status_enum, 'PENDING_CASH'::public.payment_status_enum)
        ),
        'cooking', COUNT(*) FILTER (
            WHERE o.status IN ('ACCEPTED'::public.order_status_enum, 'PREPARING'::public.order_status_enum)
        ),
        'ready', COUNT(*) FILTER (
            WHERE o.status = 'READY'::public.order_status_enum
        ),
        'on_the_way', COUNT(*) FILTER (
            WHERE o.status = 'OUT_FOR_DELIVERY'::public.order_status_enum
        ),
        'completed_today', COUNT(*) FILTER (
            WHERE o.status = 'COMPLETED'::public.order_status_enum
              AND COALESCE(o.completed_at, o.updated_at) >= v_day_start
              AND COALESCE(o.completed_at, o.updated_at) < v_day_end
        ),
        'cancelled_today', COUNT(*) FILTER (
            WHERE o.status = 'CANCELLED'::public.order_status_enum
              AND COALESCE(o.cancelled_at, o.updated_at) >= v_day_start
              AND COALESCE(o.cancelled_at, o.updated_at) < v_day_end
        )
    )
    INTO v_counts
    FROM public.orders o;

    WITH raw_problems AS (
        SELECT
            'PAYMENT_STUCK:' || o.id AS problem_id,
            'PAYMENT_STUCK'::TEXT AS problem_type,
            CASE WHEN EXTRACT(EPOCH FROM (v_now - o.created_at)) / 60.0 >= 20 THEN 'RED' ELSE 'ORANGE' END AS severity,
            CASE WHEN EXTRACT(EPOCH FROM (v_now - o.created_at)) / 60.0 >= 20 THEN 2 ELSE 1 END AS severity_rank,
            GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - o.created_at)) / 60.0))::INTEGER AS minutes,
            o.id AS order_id, o.order_number, o.status::TEXT AS order_status, o.payment_status::TEXT AS payment_status,
            o.dining_option, o.total_tzs, o.restaurant_id, COALESCE(r.name, '')::TEXT AS restaurant_name,
            o.branch_id, COALESCE(rb.name, '')::TEXT AS branch_name,
            COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), ''))::TEXT AS branch_contact_phone,
            NULL::UUID AS issue_id, NULL::TEXT AS issue_type, NULL::UUID AS refund_id, o.created_at
        FROM public.orders o
        LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        WHERE o.status NOT IN ('CANCELLED'::public.order_status_enum, 'COMPLETED'::public.order_status_enum)
          AND o.payment_status = 'PENDING'::public.payment_status_enum
          AND o.created_at < (v_now - INTERVAL '10 minutes')

        UNION ALL

        SELECT
            'ACCEPT_OVERDUE:' || o.id, 'ACCEPT_OVERDUE'::TEXT, 'RED'::TEXT, 3,
            GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - o.accept_by_at)) / 60.0))::INTEGER,
            o.id, o.order_number, o.status::TEXT, o.payment_status::TEXT,
            o.dining_option, o.total_tzs, o.restaurant_id, COALESCE(r.name, '')::TEXT,
            o.branch_id, COALESCE(rb.name, '')::TEXT,
            COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), ''))::TEXT,
            NULL::UUID, NULL::TEXT, NULL::UUID, o.created_at
        FROM public.orders o
        LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        WHERE o.status = 'PENDING'::public.order_status_enum
          AND o.payment_status IN ('SUCCESS'::public.payment_status_enum, 'PENDING_CASH'::public.payment_status_enum)
          AND o.accept_by_at IS NOT NULL
          AND o.accept_by_at < v_now

        UNION ALL

        SELECT
            'READY_OVERDUE:' || o.id, 'READY_OVERDUE'::TEXT,
            CASE WHEN EXTRACT(EPOCH FROM (v_now - o.estimated_ready_at)) / 60.0 >= 15 THEN 'RED' ELSE 'ORANGE' END,
            CASE WHEN EXTRACT(EPOCH FROM (v_now - o.estimated_ready_at)) / 60.0 >= 15 THEN 2 ELSE 1 END,
            GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - o.estimated_ready_at)) / 60.0))::INTEGER,
            o.id, o.order_number, o.status::TEXT, o.payment_status::TEXT,
            o.dining_option, o.total_tzs, o.restaurant_id, COALESCE(r.name, '')::TEXT,
            o.branch_id, COALESCE(rb.name, '')::TEXT,
            COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), ''))::TEXT,
            NULL::UUID, NULL::TEXT, NULL::UUID, o.created_at
        FROM public.orders o
        LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        WHERE o.status IN ('ACCEPTED'::public.order_status_enum, 'PREPARING'::public.order_status_enum)
          AND o.estimated_ready_at IS NOT NULL
          AND o.estimated_ready_at < v_now

        UNION ALL

        SELECT
            'ISSUE:' || oi.id::TEXT, 'ORDER_ISSUE_OPEN'::TEXT,
            CASE WHEN oi.status = 'ESCALATED' THEN 'RED' ELSE 'ORANGE' END,
            CASE WHEN oi.status = 'ESCALATED' THEN 2 ELSE 1 END,
            GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - oi.created_at)) / 60.0))::INTEGER,
            oi.order_id, COALESCE(o.order_number, oi.order_id), COALESCE(o.status::TEXT, 'OPEN'),
            COALESCE(o.payment_status::TEXT, 'SUCCESS'), COALESCE(o.dining_option, 'Delivery'),
            COALESCE(o.total_tzs, oi.claim_amount_tzs), oi.restaurant_id, COALESCE(r.name, '')::TEXT,
            o.branch_id, COALESCE(rb.name, '')::TEXT,
            COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), ''))::TEXT,
            oi.id, oi.issue_type::TEXT, NULL::UUID, oi.created_at
        FROM public.order_issues oi
        LEFT JOIN public.orders o ON o.id = oi.order_id
        LEFT JOIN public.restaurants r ON r.id = oi.restaurant_id
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        WHERE oi.status IN ('OPEN', 'ESCALATED')
          AND oi.created_at < (v_now - INTERVAL '30 minutes')

        UNION ALL

        SELECT
            'REFUND_STUCK:' || rr.id::TEXT, 'REFUND_STUCK'::TEXT, 'RED'::TEXT, 2,
            GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - rr.requested_at)) / 60.0))::INTEGER,
            o.id, o.order_number, o.status::TEXT, o.payment_status::TEXT,
            o.dining_option, COALESCE(rr.requested_amount_tzs::INTEGER, o.total_tzs),
            COALESCE(rr.restaurant_id, o.restaurant_id), COALESCE(r.name, '')::TEXT,
            o.branch_id, COALESCE(rb.name, '')::TEXT,
            COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), ''))::TEXT,
            NULL::UUID, rr.reason_code::TEXT, rr.id, rr.requested_at
        FROM public.refund_requests rr
        JOIN public.orders o ON o.id = rr.order_id
        LEFT JOIN public.restaurants r ON r.id = COALESCE(rr.restaurant_id, o.restaurant_id)
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        WHERE rr.status NOT IN (
            'REFUNDED'::public.refund_status_enum,
            'PARTIALLY_REFUNDED'::public.refund_status_enum,
            'REJECTED'::public.refund_status_enum,
            'CANCELLED'::public.refund_status_enum
        )
          AND rr.completed_at IS NULL
          AND rr.requested_at < (v_now - INTERVAL '24 hours')
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'problem_id', rp.problem_id, 'problem_type', rp.problem_type, 'severity', rp.severity,
                'minutes', rp.minutes, 'order_id', rp.order_id, 'order_number', rp.order_number,
                'order_status', rp.order_status, 'payment_status', rp.payment_status,
                'dining_option', rp.dining_option, 'total_tzs', rp.total_tzs,
                'restaurant_id', rp.restaurant_id, 'restaurant_name', rp.restaurant_name,
                'branch_id', rp.branch_id, 'branch_name', rp.branch_name,
                'branch_contact_phone', rp.branch_contact_phone,
                'issue_id', rp.issue_id, 'issue_type', rp.issue_type,
                'refund_id', rp.refund_id, 'created_at', rp.created_at
            )
            ORDER BY rp.severity_rank DESC, rp.minutes DESC, rp.created_at ASC
        ),
        '[]'::jsonb
    )
    INTO v_problems
    FROM raw_problems rp;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'branch_id', rb.id, 'branch_name', rb.name, 'restaurant_id', r.id, 'restaurant_name', r.name,
                'contact_phone', COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), '')),
                'operational_mode', rb.operational_mode::TEXT, 'portal_heartbeat_at', rb.portal_heartbeat_at,
                'minutes_silent', CASE
                    WHEN rb.portal_heartbeat_at IS NULL THEN NULL
                    ELSE GREATEST(3, FLOOR(EXTRACT(EPOCH FROM (v_now - rb.portal_heartbeat_at)) / 60.0))::INTEGER
                END
            )
            ORDER BY rb.portal_heartbeat_at ASC NULLS FIRST, r.name ASC
        ),
        '[]'::jsonb
    )
    INTO v_silent_branches
    FROM public.restaurant_branches rb
    JOIN public.restaurants r ON r.id = rb.restaurant_id
    WHERE rb.is_active = TRUE
      AND r.is_active = TRUE
      AND r.is_published = TRUE
      AND r.is_verified = TRUE
      AND r.archived_at IS NULL
      AND COALESCE(rb.operational_mode, 'OPEN'::public.branch_operational_mode_enum) = 'OPEN'::public.branch_operational_mode_enum
      AND (rb.paused_until IS NULL OR rb.paused_until <= v_now)
      AND public.is_branch_within_opening_hours(rb.id, 'Delivery', v_now)
      AND (rb.portal_heartbeat_at IS NULL OR rb.portal_heartbeat_at < (v_now - INTERVAL '3 minutes'));

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', pi.id, 'switch_key', pi.switch_key, 'scope_value', pi.scope_value,
            'status', pi.status, 'opened_by_name', pi.opened_by_name, 'opened_at', pi.opened_at,
            'open_reason', pi.open_reason, 'metadata', pi.metadata
        ) ORDER BY pi.opened_at DESC
    ), '[]'::jsonb)
    INTO v_open_incidents
    FROM public.platform_incidents pi
    WHERE pi.status = 'OPEN';

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'branch_id', rb.id, 'branch_name', rb.name, 'restaurant_id', r.id, 'restaurant_name', r.name,
            'paused_until', rb.paused_until, 'pause_reason', rb.pause_reason, 'updated_at', rb.updated_at
        ) ORDER BY rb.updated_at DESC
    ), '[]'::jsonb)
    INTO v_auto_paused
    FROM public.restaurant_branches rb
    JOIN public.restaurants r ON r.id = rb.restaurant_id
    WHERE rb.is_active = TRUE
      AND rb.operational_mode = 'PAUSED'::public.branch_operational_mode_enum
      AND (rb.paused_until IS NULL OR rb.paused_until > v_now);

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', sc.id, 'case_number', sc.case_number, 'source', sc.source, 'subject', sc.subject,
            'status', sc.status, 'order_id', sc.order_id, 'created_at', sc.created_at
        ) ORDER BY sc.created_at DESC
    ), '[]'::jsonb)
    INTO v_p1_cases
    FROM public.support_cases sc
    WHERE sc.priority = 'P1'
      AND sc.status NOT IN ('RESOLVED', 'CLOSED');

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', ka.id, 'branch_id', ka.branch_id, 'restaurant_id', ka.restaurant_id,
            'branch_name', rb.name, 'restaurant_name', r.name,
            'waiting_orders_count', ka.waiting_orders_count, 'last_heartbeat_at', ka.last_heartbeat_at,
            'opened_at', ka.opened_at
        ) ORDER BY ka.opened_at DESC
    ), '[]'::jsonb)
    INTO v_offline_alerts
    FROM public.kitchen_offline_alerts ka
    JOIN public.restaurant_branches rb ON rb.id = ka.branch_id
    JOIN public.restaurants r ON r.id = ka.restaurant_id
    WHERE ka.status = 'OPEN';

    SELECT COALESCE(jsonb_agg(k_row ORDER BY (k_row->>'is_online')::BOOLEAN ASC, k_row->>'restaurant_name' ASC), '[]'::jsonb)
    INTO v_kitchens
    FROM (
        SELECT jsonb_build_object(
            'branch_id', rb.id,
            'branch_name', rb.name,
            'restaurant_id', r.id,
            'restaurant_name', r.name,
            'ward', rb.ward,
            'operational_mode', rb.operational_mode::TEXT,
            'paused_until', rb.paused_until,
            'busy_until', rb.busy_until,
            'last_seen_at', COALESCE(
                (SELECT MAX(bds.last_seen_at) FROM public.branch_device_sessions bds WHERE bds.branch_id = rb.id),
                rb.portal_heartbeat_at
            ),
            'is_online', COALESCE(
                (SELECT MAX(bds.last_seen_at) FROM public.branch_device_sessions bds WHERE bds.branch_id = rb.id),
                rb.portal_heartbeat_at
            ) >= (v_now - INTERVAL '3 minutes'),
            'open_orders_count', (
                SELECT COUNT(*) FROM public.orders o
                WHERE o.branch_id = rb.id
                  AND o.status NOT IN ('COMPLETED'::public.order_status_enum, 'CANCELLED'::public.order_status_enum)
                  AND o.payment_status IN ('SUCCESS'::public.payment_status_enum, 'PENDING_CASH'::public.payment_status_enum)
            )
        ) AS k_row
        FROM public.restaurant_branches rb
        JOIN public.restaurants r ON r.id = rb.restaurant_id
        WHERE rb.is_active = TRUE
          AND r.is_active = TRUE
    ) q;

    RETURN jsonb_build_object(
        'generated_at', v_now,
        'counts', v_counts,
        'problems', v_problems,
        'unresponsive_branches', v_silent_branches,
        'open_incidents', v_open_incidents,
        'auto_paused_branches', v_auto_paused,
        'p1_cases', v_p1_cases,
        'offline_alerts', v_offline_alerts,
        'kitchens', v_kitchens
    );
END;
$$;

-- 6. Recreate get_admin_orders from 20261215000007 (adds zone, dining_option, payment_method filters)
CREATE OR REPLACE FUNCTION public.get_admin_orders(
    p_filter JSONB DEFAULT '{}'::jsonb,
    p_cursor TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_search TEXT := lower(trim(COALESCE(p_filter->>'search', '')));
    v_status TEXT := upper(trim(COALESCE(p_filter->>'status', '')));
    v_pay_status TEXT := upper(trim(COALESCE(p_filter->>'payment_status', '')));
    v_dining TEXT := lower(trim(COALESCE(p_filter->>'dining_option', '')));
    v_pay_method TEXT := upper(trim(COALESCE(p_filter->>'payment_method', '')));
    v_zone TEXT := lower(trim(COALESCE(p_filter->>'zone', '')));
    v_limit INTEGER := GREATEST(1, LEAST(50, COALESCE((p_filter->>'limit')::INTEGER, 25)));
    v_rows JSONB;
    v_next_cursor TIMESTAMPTZ := NULL;
    v_has_more BOOLEAN := FALSE;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.has_admin_permission('ops.view') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    WITH matched AS (
        SELECT
            o.id,
            o.order_number,
            o.restaurant_id,
            COALESCE(r.name, '')::TEXT AS restaurant_name,
            o.branch_id,
            COALESCE(rb.name, '')::TEXT AS branch_name,
            rb.ward AS zone_name,
            public.mask_phone_number(COALESCE(NULLIF(trim(o.customer_phone), ''), p.phone)) AS customer_phone_masked,
            o.status::TEXT AS status,
            o.payment_status::TEXT AS payment_status,
            o.payment_method::TEXT AS payment_method,
            o.dining_option,
            o.subtotal_tzs,
            o.delivery_fee_tzs,
            o.service_fee_tzs,
            o.total_tzs,
            o.cancellation_source,
            o.cancellation_reason,
            o.accept_by_at,
            o.estimated_ready_at,
            o.created_at,
            o.updated_at
        FROM public.orders o
        LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        LEFT JOIN public.profiles p ON p.id = o.user_id
        WHERE (p_cursor IS NULL OR o.created_at < p_cursor)
          AND (v_status = '' OR v_status = 'ALL' OR o.status::TEXT = v_status)
          AND (v_pay_status = '' OR v_pay_status = 'ALL' OR o.payment_status::TEXT = v_pay_status)
          AND (v_dining = '' OR v_dining = 'all' OR lower(COALESCE(o.dining_option, '')) = v_dining)
          AND (v_pay_method = '' OR v_pay_method = 'ALL' OR UPPER(COALESCE(o.payment_method::TEXT, '')) = v_pay_method)
          AND (v_zone = '' OR v_zone = 'all' OR lower(COALESCE(rb.ward, '')) = v_zone OR lower(COALESCE(rb.district, '')) = v_zone)
          AND (
              v_search = ''
              OR lower(COALESCE(o.order_number, '')) LIKE '%' || v_search || '%'
              OR lower(o.id) LIKE '%' || v_search || '%'
              OR lower(COALESCE(r.name, '')) LIKE '%' || v_search || '%'
              OR lower(COALESCE(o.customer_phone, '')) LIKE '%' || v_search || '%'
              OR lower(COALESCE(p.phone, '')) LIKE '%' || v_search || '%'
              OR (
                  length(regexp_replace(v_search, '\D', '', 'g')) >= 7
                  AND (
                      regexp_replace(COALESCE(o.customer_phone, ''), '\D', '', 'g') LIKE '%' || right(regexp_replace(v_search, '\D', '', 'g'), 9) || '%'
                      OR regexp_replace(COALESCE(p.phone, ''), '\D', '', 'g') LIKE '%' || right(regexp_replace(v_search, '\D', '', 'g'), 9) || '%'
                  )
              )
          )
        ORDER BY o.created_at DESC
        LIMIT v_limit + 1
    ),
    page AS (
        SELECT * FROM matched LIMIT v_limit
    )
    SELECT
        COALESCE(jsonb_agg(to_jsonb(pg) ORDER BY pg.created_at DESC), '[]'::jsonb),
        (SELECT COUNT(*) > v_limit FROM matched),
        (SELECT MIN(pg2.created_at) FROM page pg2)
    INTO v_rows, v_has_more, v_next_cursor
    FROM page pg;

    RETURN jsonb_build_object(
        'orders', v_rows,
        'has_more', COALESCE(v_has_more, FALSE),
        'next_cursor', CASE WHEN COALESCE(v_has_more, FALSE) THEN v_next_cursor ELSE NULL END
    );
END;
$$;

REVOKE ALL ON FUNCTION public.pause_service_zone_secure(UUID, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pause_service_zone_secure(UUID, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) TO authenticated;
REVOKE ALL ON FUNCTION public.resume_service_zone_secure(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resume_service_zone_secure(UUID, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.upsert_service_city_secure(UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_service_city_secure(UUID, TEXT, TEXT, BOOLEAN) TO authenticated;
REVOKE ALL ON FUNCTION public.upsert_service_area_secure(UUID, UUID, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, NUMERIC, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_service_area_secure(UUID, UUID, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, NUMERIC, BOOLEAN) TO authenticated;
REVOKE ALL ON FUNCTION public.get_admin_service_zones_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_service_zones_overview() TO authenticated;
