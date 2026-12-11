-- =============================================================================
-- Migration: 20261211000010_platform_switches_incidents_and_system_health.sql
-- Prompt 35: Platform switches for bad days, incident log, system health telemetry,
--            server-enforced order & payment switches, and server-side overview metrics.
-- =============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. EXTEND platform_operational_settings WITH BAD-DAY SWITCHES
--    (RLS stays admin-only SELECT; direct client writes remain revoked.)
-- ----------------------------------------------------------------------------
ALTER TABLE public.platform_operational_settings
    ADD COLUMN IF NOT EXISTS orders_paused BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS paused_zones TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
    ADD COLUMN IF NOT EXISTS disabled_payment_methods TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
    ADD COLUMN IF NOT EXISTS customer_banner_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS customer_banner_en TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS customer_banner_sw TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS customer_banner_ends_at TIMESTAMPTZ;

-- Re-lock direct table writes (defends against broad API grant migrations)
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.platform_operational_settings FROM PUBLIC, anon, authenticated;
REVOKE SELECT ON public.platform_operational_settings FROM anon;

-- ----------------------------------------------------------------------------
-- 2. PLATFORM INCIDENT LOG (opened when a switch turns on, closed on turn off)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_incidents (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    switch_key      TEXT NOT NULL,
    scope_value     TEXT,
    status          TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
    opened_by       UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    opened_by_name  TEXT NOT NULL DEFAULT 'Admin',
    opened_at       TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    open_reason     TEXT NOT NULL,
    closed_by       UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    closed_by_name  TEXT,
    closed_at       TIMESTAMPTZ,
    close_note      TEXT,
    metadata        JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_platform_incidents_status_opened
    ON public.platform_incidents (status, opened_at DESC);

CREATE INDEX IF NOT EXISTS idx_platform_incidents_switch_status
    ON public.platform_incidents (switch_key, status);

ALTER TABLE public.platform_incidents ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.platform_incidents FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "Admins can read platform incidents" ON public.platform_incidents;
CREATE POLICY "Admins can read platform incidents"
    ON public.platform_incidents
    FOR SELECT
    TO authenticated
    USING (public.is_admin(auth.uid()));

GRANT SELECT ON public.platform_incidents TO authenticated, service_role;
GRANT ALL ON public.platform_incidents TO service_role;

-- ----------------------------------------------------------------------------
-- 3. PUBLIC SAFE READ RPC: public.get_public_platform_switches()
--    Returns only public customer/checkout-safe switch states (cached <= 30s).
-- ----------------------------------------------------------------------------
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
BEGIN
    SELECT
        maintenance_mode,
        orders_paused,
        paused_zones,
        disabled_payment_methods,
        restaurant_applications_enabled,
        customer_banner_enabled,
        customer_banner_en,
        customer_banner_sw,
        customer_banner_ends_at,
        updated_at
    INTO v_row
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'maintenance_mode', FALSE,
            'orders_paused', FALSE,
            'paused_zones', '[]'::jsonb,
            'disabled_payment_methods', '[]'::jsonb,
            'restaurant_applications_enabled', TRUE,
            'customer_banner', jsonb_build_object(
                'enabled', FALSE,
                'text_en', '',
                'text_sw', '',
                'ends_at', NULL
            ),
            'updated_at', v_now
        );
    END IF;

    v_banner_active := COALESCE(v_row.customer_banner_enabled, FALSE)
        AND (v_row.customer_banner_ends_at IS NULL OR v_row.customer_banner_ends_at > v_now)
        AND (length(trim(COALESCE(v_row.customer_banner_en, ''))) > 0 OR length(trim(COALESCE(v_row.customer_banner_sw, ''))) > 0);

    RETURN jsonb_build_object(
        'maintenance_mode', COALESCE(v_row.maintenance_mode, FALSE),
        'orders_paused', COALESCE(v_row.orders_paused, FALSE),
        'paused_zones', to_jsonb(COALESCE(v_row.paused_zones, '{}'::TEXT[])),
        'disabled_payment_methods', to_jsonb(COALESCE(v_row.disabled_payment_methods, '{}'::TEXT[])),
        'restaurant_applications_enabled', COALESCE(v_row.restaurant_applications_enabled, TRUE),
        'customer_banner', jsonb_build_object(
            'enabled', v_banner_active,
            'text_en', COALESCE(v_row.customer_banner_en, ''),
            'text_sw', COALESCE(v_row.customer_banner_sw, ''),
            'ends_at', v_row.customer_banner_ends_at
        ),
        'updated_at', v_row.updated_at
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_platform_switches() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_platform_switches() TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. ADMIN SWITCH + INCIDENT RPC: public.set_platform_switch_secure(...)
--    Admin + AAL2 required, reason mandatory (>= 4 chars), audited,
--    opens incident when disruption turns ON and closes with note when OFF.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_platform_switch_secure(
    p_switch_key TEXT,
    p_enabled    BOOLEAN,
    p_reason     TEXT,
    p_payload    JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT := 'Admin';
    v_now TIMESTAMPTZ := clock_timestamp();
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_key TEXT := upper(trim(COALESCE(p_switch_key, '')));
    v_row RECORD;
    v_scope TEXT := NULL;
    v_incident_key TEXT;
    v_incident_opens BOOLEAN := FALSE;
    v_incident_id UUID := NULL;
    v_incident_status TEXT := NULL;
    v_zones TEXT[];
    v_methods TEXT[];
    v_zone_name TEXT;
    v_method_code TEXT;
    v_banner_en TEXT;
    v_banner_sw TEXT;
    v_banner_ends TIMESTAMPTZ;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    PERFORM public.require_admin_aal2();

    IF NOT public.is_admin(v_actor) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
    END IF;

    IF length(v_reason) < 4 THEN
        RAISE EXCEPTION '400 Bad Request: Reason required (minimum 4 characters).';
    END IF;

    IF v_key NOT IN (
        'ORDERS_PAUSED',
        'PAUSED_ZONES',
        'PAYMENT_METHOD',
        'CUSTOMER_BANNER',
        'RESTAURANT_APPLICATIONS',
        'MAINTENANCE_MODE'
    ) THEN
        RAISE EXCEPTION '400 Bad Request: Unsupported platform switch %.', p_switch_key;
    END IF;

    SELECT COALESCE(NULLIF(trim(full_name), ''), NULLIF(trim(email), ''), 'Admin')
    INTO v_actor_name
    FROM public.profiles
    WHERE id = v_actor;

    SELECT * INTO v_row
    FROM public.platform_operational_settings
    WHERE id = TRUE
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '500 Internal Error: Platform operational settings row missing.';
    END IF;

    IF v_key = 'ORDERS_PAUSED' THEN
        v_incident_key := 'ORDERS_PAUSED';
        v_incident_opens := COALESCE(p_enabled, FALSE);

        UPDATE public.platform_operational_settings
        SET orders_paused = COALESCE(p_enabled, FALSE),
            updated_by = v_actor,
            updated_at = v_now,
            change_reason = v_reason
        WHERE id = TRUE;

    ELSIF v_key = 'MAINTENANCE_MODE' THEN
        v_incident_key := 'MAINTENANCE_MODE';
        v_incident_opens := COALESCE(p_enabled, FALSE);

        UPDATE public.platform_operational_settings
        SET maintenance_mode = COALESCE(p_enabled, FALSE),
            updated_by = v_actor,
            updated_at = v_now,
            change_reason = v_reason
        WHERE id = TRUE;

    ELSIF v_key = 'RESTAURANT_APPLICATIONS' THEN
        -- p_enabled = TRUE means applications ON (normal); FALSE means turned OFF (incident OPEN)
        v_incident_key := 'RESTAURANT_APPLICATIONS_OFF';
        v_incident_opens := NOT COALESCE(p_enabled, TRUE);

        UPDATE public.platform_operational_settings
        SET restaurant_applications_enabled = COALESCE(p_enabled, TRUE),
            updated_by = v_actor,
            updated_at = v_now,
            change_reason = v_reason
        WHERE id = TRUE;

    ELSIF v_key = 'PAUSED_ZONES' THEN
        v_zone_name := trim(COALESCE(p_payload->>'zone', ''));
        IF length(v_zone_name) < 2 THEN
            RAISE EXCEPTION '400 Bad Request: A delivery zone or neighbourhood name is required.';
        END IF;

        v_scope := v_zone_name;
        v_incident_key := 'PAUSED_ZONE:' || upper(v_zone_name);
        v_incident_opens := COALESCE(p_enabled, FALSE);

        -- Remove case-insensitive existing entry first
        SELECT COALESCE(array_agg(z), '{}'::TEXT[])
        INTO v_zones
        FROM unnest(COALESCE(v_row.paused_zones, '{}'::TEXT[])) AS z
        WHERE lower(trim(z)) <> lower(v_zone_name);

        IF v_incident_opens THEN
            v_zones := array_append(v_zones, v_zone_name);
        END IF;

        UPDATE public.platform_operational_settings
        SET paused_zones = v_zones,
            updated_by = v_actor,
            updated_at = v_now,
            change_reason = v_reason
        WHERE id = TRUE;

    ELSIF v_key = 'PAYMENT_METHOD' THEN
        v_method_code := upper(trim(COALESCE(p_payload->>'method', '')));
        IF v_method_code NOT IN ('MPESA', 'MIXX_BY_YAS', 'AIRTEL_MONEY', 'HALOPESA', 'CARD', 'CRDB', 'NMB') THEN
            RAISE EXCEPTION '400 Bad Request: Invalid payment method code %.', v_method_code;
        END IF;

        v_scope := v_method_code;
        v_incident_key := 'PAYMENT_METHOD:' || v_method_code;
        -- p_enabled = TRUE means DISABLE/PAUSE the payment method (switch ON = disruption)
        v_incident_opens := COALESCE(p_enabled, FALSE);

        SELECT COALESCE(array_agg(m), '{}'::TEXT[])
        INTO v_methods
        FROM unnest(COALESCE(v_row.disabled_payment_methods, '{}'::TEXT[])) AS m
        WHERE upper(trim(m)) <> v_method_code;

        IF v_incident_opens THEN
            v_methods := array_append(v_methods, v_method_code);
        END IF;

        UPDATE public.platform_operational_settings
        SET disabled_payment_methods = v_methods,
            updated_by = v_actor,
            updated_at = v_now,
            change_reason = v_reason
        WHERE id = TRUE;

    ELSIF v_key = 'CUSTOMER_BANNER' THEN
        v_incident_key := 'CUSTOMER_BANNER';
        v_incident_opens := COALESCE(p_enabled, FALSE);
        v_banner_en := trim(COALESCE(p_payload->>'text_en', v_row.customer_banner_en, ''));
        v_banner_sw := trim(COALESCE(p_payload->>'text_sw', v_row.customer_banner_sw, ''));

        IF p_payload ? 'ends_at' AND NULLIF(trim(COALESCE(p_payload->>'ends_at', '')), '') IS NOT NULL THEN
            v_banner_ends := (p_payload->>'ends_at')::TIMESTAMPTZ;
        ELSIF v_incident_opens THEN
            v_banner_ends := COALESCE(v_row.customer_banner_ends_at, v_now + INTERVAL '2 hours');
        ELSE
            v_banner_ends := NULL;
        END IF;

        IF v_incident_opens AND (length(v_banner_en) < 3 OR length(v_banner_sw) < 3) THEN
            RAISE EXCEPTION '400 Bad Request: Customer banner requires both English and Swahili text.';
        END IF;

        UPDATE public.platform_operational_settings
        SET customer_banner_enabled = v_incident_opens,
            customer_banner_en = CASE WHEN v_incident_opens THEN v_banner_en ELSE '' END,
            customer_banner_sw = CASE WHEN v_incident_opens THEN v_banner_sw ELSE '' END,
            customer_banner_ends_at = CASE WHEN v_incident_opens THEN v_banner_ends ELSE NULL END,
            updated_by = v_actor,
            updated_at = v_now,
            change_reason = v_reason
        WHERE id = TRUE;
    END IF;

    -- Open or close incident log entry
    IF v_incident_opens THEN
        SELECT id INTO v_incident_id
        FROM public.platform_incidents
        WHERE switch_key = v_incident_key
          AND status = 'OPEN'
        ORDER BY opened_at DESC
        LIMIT 1;

        IF v_incident_id IS NULL THEN
            INSERT INTO public.platform_incidents (
                switch_key,
                scope_value,
                status,
                opened_by,
                opened_by_name,
                opened_at,
                open_reason,
                metadata
            ) VALUES (
                v_incident_key,
                v_scope,
                'OPEN',
                v_actor,
                v_actor_name,
                v_now,
                v_reason,
                COALESCE(p_payload, '{}'::jsonb)
            )
            RETURNING id INTO v_incident_id;
        ELSE
            UPDATE public.platform_incidents
            SET open_reason = v_reason,
                metadata = COALESCE(p_payload, '{}'::jsonb)
            WHERE id = v_incident_id;
        END IF;
        v_incident_status := 'OPEN';
    ELSE
        UPDATE public.platform_incidents
        SET status = 'CLOSED',
            closed_by = v_actor,
            closed_by_name = v_actor_name,
            closed_at = v_now,
            close_note = v_reason
        WHERE switch_key = v_incident_key
          AND status = 'OPEN'
        RETURNING id INTO v_incident_id;

        v_incident_status := CASE WHEN v_incident_id IS NOT NULL THEN 'CLOSED' ELSE 'NONE' END;
    END IF;

    -- Immutable audit log entry
    INSERT INTO public.audit_logs (
        admin_user_id,
        admin_name,
        action,
        target_type,
        target_id,
        details,
        created_at
    ) VALUES (
        v_actor::TEXT,
        v_actor_name,
        'PLATFORM_SWITCH_UPDATED',
        'PLATFORM_SWITCH',
        v_incident_key,
        jsonb_build_object(
            'switch_key', v_key,
            'incident_key', v_incident_key,
            'scope_value', v_scope,
            'enabled', p_enabled,
            'incident_id', v_incident_id,
            'incident_status', v_incident_status,
            'reason', v_reason,
            'payload', COALESCE(p_payload, '{}'::jsonb)
        ),
        v_now
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'switch_key', v_key,
        'incident_key', v_incident_key,
        'incident_id', v_incident_id,
        'incident_status', v_incident_status,
        'switches', public.get_public_platform_switches()
    );
END;
$$;

REVOKE ALL ON FUNCTION public.set_platform_switch_secure(TEXT, BOOLEAN, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_platform_switch_secure(TEXT, BOOLEAN, TEXT, JSONB) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. ADMIN INCIDENTS LIST RPC: public.get_admin_incidents(p_status, p_limit)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_incidents(
    p_status TEXT DEFAULT 'ALL',
    p_limit  INTEGER DEFAULT 50
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_items JSONB;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT (v_actor IS NULL AND session_user IN ('postgres', 'supabase_admin', 'service_role'))
       AND NOT public.is_admin(v_actor) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', i.id,
                'switch_key', i.switch_key,
                'scope_value', i.scope_value,
                'status', i.status,
                'opened_by', i.opened_by,
                'opened_by_name', i.opened_by_name,
                'opened_at', i.opened_at,
                'open_reason', i.open_reason,
                'closed_by', i.closed_by,
                'closed_by_name', i.closed_by_name,
                'closed_at', i.closed_at,
                'close_note', i.close_note,
                'metadata', i.metadata
            )
            ORDER BY CASE WHEN i.status = 'OPEN' THEN 0 ELSE 1 END, i.opened_at DESC
        ),
        '[]'::jsonb
    )
    INTO v_items
    FROM (
        SELECT *
        FROM public.platform_incidents
        WHERE UPPER(COALESCE(p_status, 'ALL')) = 'ALL'
           OR status = UPPER(p_status)
        ORDER BY CASE WHEN status = 'OPEN' THEN 0 ELSE 1 END, opened_at DESC
        LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200)
    ) i;

    RETURN jsonb_build_object('incidents', v_items);
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_incidents(TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_incidents(TEXT, INTEGER) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 6. RECREATE create_order_secure FROM LATEST (20261202000008)
--    ONLY change: enforce orders_paused (global) and paused_zones (neighbourhood/
--    delivery zone) from platform_operational_settings on the server.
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
    v_orders_paused BOOLEAN := FALSE;
    v_paused_zones TEXT[] := '{}'::TEXT[];
    v_matched_zone TEXT := NULL;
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

    SELECT
        maintenance_mode,
        COALESCE(orders_paused, FALSE),
        COALESCE(paused_zones, '{}'::TEXT[])
    INTO
        v_maintenance,
        v_orders_paused,
        v_paused_zones
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    IF v_maintenance IS TRUE THEN
        RAISE EXCEPTION '503 Service Unavailable: Platform is currently undergoing maintenance. New orders are temporarily paused.';
    END IF;

    IF v_orders_paused IS TRUE THEN
        RAISE EXCEPTION '503 Service Unavailable: PLATFORM_ORDERS_PAUSED: New orders are temporarily paused across MloHub.';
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

    -- Enforce paused neighbourhoods / delivery zones on the server
    IF array_length(v_paused_zones, 1) IS NOT NULL THEN
        SELECT pz INTO v_matched_zone
        FROM unnest(v_paused_zones) AS pz
        WHERE length(trim(pz)) > 0
          AND (
              lower(COALESCE(v_branch.ward, '')) = lower(trim(pz))
              OR lower(COALESCE(v_branch.district, '')) = lower(trim(pz))
              OR lower(COALESCE(v_branch.region, '')) = lower(trim(pz))
              OR lower(COALESCE(v_branch.address, '')) LIKE '%' || lower(trim(pz)) || '%'
              OR lower(COALESCE(p_delivery_address, '')) LIKE '%' || lower(trim(pz)) || '%'
          )
        LIMIT 1;

        IF v_matched_zone IS NOT NULL THEN
            RAISE EXCEPTION '503 Service Unavailable: ZONE_ORDERS_PAUSED: Ordering is temporarily paused in %.', v_matched_zone;
        END IF;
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

            IF array_length(v_paused_zones, 1) IS NOT NULL THEN
                SELECT pz INTO v_matched_zone
                FROM unnest(v_paused_zones) AS pz
                WHERE length(trim(pz)) > 0
                  AND (
                      lower(COALESCE(v_zone.zone_name, '')) = lower(trim(pz))
                      OR lower(COALESCE(v_zone.zone_name, '')) LIKE '%' || lower(trim(pz)) || '%'
                      OR EXISTS (
                          SELECT 1 FROM unnest(COALESCE(v_zone.supported_wards, '{}'::TEXT[])) AS w
                          WHERE lower(trim(w)) = lower(trim(pz))
                      )
                  )
                LIMIT 1;

                IF v_matched_zone IS NOT NULL THEN
                    RAISE EXCEPTION '503 Service Unavailable: ZONE_ORDERS_PAUSED: Ordering is temporarily paused in %.', v_matched_zone;
                END IF;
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

-- ----------------------------------------------------------------------------
-- 7. UPDATE get_admin_live_ops() TO INCLUDE OPEN PLATFORM INCIDENTS
-- ----------------------------------------------------------------------------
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
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT (auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin', 'service_role'))
       AND NOT public.is_admin(auth.uid()) THEN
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
              AND o.payment_status = 'SUCCESS'::public.payment_status_enum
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
          AND o.payment_status = 'SUCCESS'::public.payment_status_enum
          AND o.accept_by_at IS NOT NULL
          AND o.accept_by_at < v_now

        UNION ALL

        SELECT
            'READY_LATE:' || o.id, 'READY_LATE'::TEXT,
            CASE WHEN EXTRACT(EPOCH FROM (v_now - COALESCE(o.estimated_ready_at, o.accepted_at + make_interval(mins => COALESCE(o.estimated_prep_minutes, 30))))) / 60.0 >= 10 THEN 'RED' ELSE 'ORANGE' END,
            CASE WHEN EXTRACT(EPOCH FROM (v_now - COALESCE(o.estimated_ready_at, o.accepted_at + make_interval(mins => COALESCE(o.estimated_prep_minutes, 30))))) / 60.0 >= 10 THEN 3 ELSE 2 END,
            GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - COALESCE(o.estimated_ready_at, o.accepted_at + make_interval(mins => COALESCE(o.estimated_prep_minutes, 30))))) / 60.0))::INTEGER,
            o.id, o.order_number, o.status::TEXT, o.payment_status::TEXT,
            o.dining_option, o.total_tzs, o.restaurant_id, COALESCE(r.name, '')::TEXT,
            o.branch_id, COALESCE(rb.name, '')::TEXT,
            COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), ''))::TEXT,
            NULL::UUID, NULL::TEXT, NULL::UUID, o.created_at
        FROM public.orders o
        LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        WHERE o.status IN ('ACCEPTED'::public.order_status_enum, 'PREPARING'::public.order_status_enum)
          AND COALESCE(o.estimated_ready_at, o.accepted_at + make_interval(mins => COALESCE(o.estimated_prep_minutes, 30))) IS NOT NULL
          AND COALESCE(o.estimated_ready_at, o.accepted_at + make_interval(mins => COALESCE(o.estimated_prep_minutes, 30))) < v_now

        UNION ALL

        SELECT
            'PICKUP_WAITING:' || o.id, 'PICKUP_WAITING'::TEXT,
            CASE WHEN EXTRACT(EPOCH FROM (v_now - COALESCE(o.ready_at, o.updated_at))) / 60.0 >= 35 THEN 'RED' ELSE 'ORANGE' END,
            CASE WHEN EXTRACT(EPOCH FROM (v_now - COALESCE(o.ready_at, o.updated_at))) / 60.0 >= 35 THEN 3 ELSE 2 END,
            GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - COALESCE(o.ready_at, o.updated_at))) / 60.0))::INTEGER,
            o.id, o.order_number, o.status::TEXT, o.payment_status::TEXT,
            o.dining_option, o.total_tzs, o.restaurant_id, COALESCE(r.name, '')::TEXT,
            o.branch_id, COALESCE(rb.name, '')::TEXT,
            COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), ''))::TEXT,
            NULL::UUID, NULL::TEXT, NULL::UUID, o.created_at
        FROM public.orders o
        LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        WHERE o.status = 'READY'::public.order_status_enum
          AND lower(COALESCE(o.dining_option, 'delivery')) IN ('delivery', 'takeaway', 'pickup')
          AND COALESCE(o.ready_at, o.updated_at) < (v_now - INTERVAL '20 minutes')

        UNION ALL

        SELECT
            'ISSUE_OPEN:' || oi.id::TEXT, 'ISSUE_OPEN'::TEXT, 'RED'::TEXT, 3,
            GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - oi.created_at)) / 60.0))::INTEGER,
            o.id, o.order_number, o.status::TEXT, o.payment_status::TEXT,
            o.dining_option, o.total_tzs, o.restaurant_id, COALESCE(r.name, '')::TEXT,
            o.branch_id, COALESCE(rb.name, '')::TEXT,
            COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), ''))::TEXT,
            oi.id, oi.issue_type::TEXT, NULL::UUID, oi.created_at
        FROM public.order_issues oi
        JOIN public.orders o ON o.id = oi.order_id
        LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        WHERE oi.status IN ('OPEN', 'ESCALATED')
          AND oi.admin_resolved_at IS NULL
          AND o.status NOT IN ('CANCELLED'::public.order_status_enum, 'COMPLETED'::public.order_status_enum)

        UNION ALL

        SELECT
            'REFUND_STUCK:' || rr.id::TEXT, 'REFUND_STUCK'::TEXT, 'RED'::TEXT, 3,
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
                'problem_id', rp.problem_id,
                'problem_type', rp.problem_type,
                'severity', rp.severity,
                'minutes', rp.minutes,
                'order_id', rp.order_id,
                'order_number', rp.order_number,
                'order_status', rp.order_status,
                'payment_status', rp.payment_status,
                'dining_option', rp.dining_option,
                'total_tzs', rp.total_tzs,
                'restaurant_id', rp.restaurant_id,
                'restaurant_name', rp.restaurant_name,
                'branch_id', rp.branch_id,
                'branch_name', rp.branch_name,
                'branch_contact_phone', rp.branch_contact_phone,
                'issue_id', rp.issue_id,
                'issue_type', rp.issue_type,
                'refund_id', rp.refund_id,
                'created_at', rp.created_at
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
                'branch_id', rb.id,
                'branch_name', rb.name,
                'restaurant_id', r.id,
                'restaurant_name', r.name,
                'contact_phone', COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), '')),
                'operational_mode', rb.operational_mode::TEXT,
                'portal_heartbeat_at', rb.portal_heartbeat_at,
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

    -- Open platform incidents shown on the Live board while open
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', pi.id,
                'switch_key', pi.switch_key,
                'scope_value', pi.scope_value,
                'status', pi.status,
                'opened_by_name', pi.opened_by_name,
                'opened_at', pi.opened_at,
                'open_reason', pi.open_reason,
                'metadata', pi.metadata
            )
            ORDER BY pi.opened_at DESC
        ),
        '[]'::jsonb
    )
    INTO v_open_incidents
    FROM public.platform_incidents pi
    WHERE pi.status = 'OPEN';

    RETURN jsonb_build_object(
        'generated_at', v_now,
        'counts', v_counts,
        'problems', v_problems,
        'unresponsive_branches', v_silent_branches,
        'open_incidents', v_open_incidents
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_live_ops() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_live_ops() TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 8. SYSTEM HEALTH TELEMETRY RPC: public.get_admin_system_health_telemetry()
--    Last successful run of every tracked cron (RED if missed >= 2 runs),
--    outbox backlog & SMS failures in last 1h, payment provider error rate in
--    last 30m, and active open incidents.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_system_health_telemetry()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_now TIMESTAMPTZ := clock_timestamp();
    v_crons JSONB := '[]'::jsonb;
    v_cron_rec RECORD;
    v_last_cron_success TIMESTAMPTZ;
    v_last_hb TIMESTAMPTZ;
    v_last_success TIMESTAMPTZ;
    v_last_error TEXT;
    v_missed_runs INTEGER;
    v_cron_status TEXT;
    v_outbox JSONB;
    v_payments_30m JSONB;
    v_open_incidents JSONB;
    v_has_cron_red BOOLEAN := FALSE;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT (v_actor IS NULL AND session_user IN ('postgres', 'supabase_admin', 'service_role'))
       AND NOT public.is_admin(v_actor) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
    END IF;

    -- Evaluate each critical cron job: merge cron.job_run_details with system_worker_heartbeats
    FOR v_cron_rec IN
        SELECT * FROM (VALUES
            ('auto-cancel-unaccepted-orders',              'Accept Timeout Auto-Cancel',   'Kufuta oda zisizokubaliwa',  1),
            ('process-notification-outbox',                'Notification Outbox Worker',   'Kutuma arifa na SMS',        1),
            ('expire-branch-busy-modes',                   'Busy Mode Auto-Off',           'Kuzima hali ya shughuli',    1),
            ('mlohub-daily-owner-summary',                 'Daily Owner Summary (21:00)',  'Muhtasari wa siku (21:00)',  1440),
            ('mlohub_daily_money_reconciliation_0600_eat', 'Daily Reconciliation (06:00)', 'Uhakiki wa fedha (06:00)',   1440),
            ('mlohub_daily_merchant_settlements_0700_eat', 'Daily Settlements (07:00)',    'Malipo ya migahawa (07:00)', 1440),
            ('mlohub_nightly_restaurant_health',           'Nightly Health Score (03:30)', 'Alama ya afya (03:30)',      1440)
        ) AS t(job_name, label_en, label_sw, interval_minutes)
    LOOP
        v_last_cron_success := NULL;
        v_last_hb := NULL;
        v_last_error := NULL;

        -- 1. Check pg_cron run history if cron schema is installed
        BEGIN
            SELECT MAX(d.end_time)
            INTO v_last_cron_success
            FROM cron.job j
            JOIN cron.job_run_details d ON d.jobid = j.jobid
            WHERE j.jobname = v_cron_rec.job_name
              AND d.status = 'succeeded';

            SELECT d.return_message
            INTO v_last_error
            FROM cron.job j
            JOIN cron.job_run_details d ON d.jobid = j.jobid
            WHERE j.jobname = v_cron_rec.job_name
              AND d.status <> 'succeeded'
            ORDER BY d.start_time DESC
            LIMIT 1;
        EXCEPTION WHEN OTHERS THEN
            v_last_cron_success := NULL;
        END;

        -- 2. Check system_worker_heartbeats fallback/mirror
        SELECT
            CASE WHEN swh.status IN ('HEALTHY', 'OK') THEN swh.last_heartbeat ELSE NULL END,
            COALESCE(v_last_error, swh.details->>'last_error')
        INTO v_last_hb, v_last_error
        FROM public.system_worker_heartbeats swh
        WHERE swh.worker_name = v_cron_rec.job_name;

        v_last_success := GREATEST(v_last_cron_success, v_last_hb);
        IF v_last_success IS NULL THEN
            v_last_success := COALESCE(v_last_cron_success, v_last_hb);
        END IF;

        IF v_last_success IS NULL THEN
            v_missed_runs := 2;
            v_cron_status := 'RED';
        ELSE
            v_missed_runs := GREATEST(
                0,
                FLOOR(EXTRACT(EPOCH FROM (v_now - v_last_success)) / 60.0 / v_cron_rec.interval_minutes)::INTEGER
            );
            IF v_missed_runs >= 2 THEN
                v_cron_status := 'RED';
            ELSIF v_missed_runs = 1 THEN
                v_cron_status := 'AMBER';
            ELSE
                v_cron_status := 'GREEN';
            END IF;
        END IF;

        IF v_cron_status = 'RED' THEN
            v_has_cron_red := TRUE;
        END IF;

        v_crons := v_crons || jsonb_build_array(
            jsonb_build_object(
                'job_name', v_cron_rec.job_name,
                'label_en', v_cron_rec.label_en,
                'label_sw', v_cron_rec.label_sw,
                'expected_interval_minutes', v_cron_rec.interval_minutes,
                'last_success_at', v_last_success,
                'missed_runs', v_missed_runs,
                'status', v_cron_status,
                'last_error', v_last_error
            )
        );
    END LOOP;

    -- Outbox backlog & SMS failures in the last hour
    SELECT jsonb_build_object(
        'pending_count', (
            SELECT COUNT(*)::INTEGER FROM public.notification_event_outbox
            WHERE processing_status = 'PENDING'
        ),
        'processing_count', (
            SELECT COUNT(*)::INTEGER FROM public.notification_event_outbox
            WHERE processing_status = 'PROCESSING'
        ),
        'failed_last_hour', (
            SELECT COUNT(*)::INTEGER FROM public.notification_event_outbox
            WHERE processing_status IN ('FAILED', 'DEAD_LETTER')
              AND created_at >= (v_now - INTERVAL '1 hour')
        ),
        'dead_letter_count', (
            SELECT COUNT(*)::INTEGER FROM public.notification_event_outbox
            WHERE processing_status = 'DEAD_LETTER'
        ),
        'sms_failures_last_hour', (
            SELECT
                (SELECT COUNT(*)::INTEGER FROM public.sms_logs
                 WHERE UPPER(COALESCE(status, '')) IN ('FAILED', 'ERROR', 'UNDELIVERED')
                   AND created_at >= (v_now - INTERVAL '1 hour'))
                +
                (SELECT COUNT(*)::INTEGER FROM public.notification_deliveries
                 WHERE channel::TEXT = 'SMS'
                   AND status::TEXT IN ('FAILED', 'PERMANENTLY_FAILED')
                   AND created_at >= (v_now - INTERVAL '1 hour'))
        )
    )
    INTO v_outbox;

    -- Payment provider error rate in the last 30 minutes
    WITH recent_payments AS (
        SELECT
            COALESCE(NULLIF(trim(method_code), ''), payment_method::TEXT, 'UNKNOWN') AS method_key,
            status::TEXT AS pay_status
        FROM public.payments
        WHERE created_at >= (v_now - INTERVAL '30 minutes')
    ),
    by_method AS (
        SELECT
            method_key,
            COUNT(*)::INTEGER AS total_attempts,
            COUNT(*) FILTER (WHERE pay_status IN ('FAILED', 'CANCELLED', 'EXPIRED'))::INTEGER AS failed_count
        FROM recent_payments
        GROUP BY method_key
    )
    SELECT jsonb_build_object(
        'total_attempts', COALESCE((SELECT COUNT(*)::INTEGER FROM recent_payments), 0),
        'failed_count', COALESCE((SELECT COUNT(*)::INTEGER FROM recent_payments WHERE pay_status IN ('FAILED', 'CANCELLED', 'EXPIRED')), 0),
        'error_rate_pct', CASE
            WHEN (SELECT COUNT(*) FROM recent_payments) = 0 THEN 0
            ELSE ROUND(
                ((SELECT COUNT(*) FROM recent_payments WHERE pay_status IN ('FAILED', 'CANCELLED', 'EXPIRED'))::NUMERIC
                 / (SELECT COUNT(*) FROM recent_payments)::NUMERIC) * 100.0,
                1
            )
        END,
        'by_method', COALESCE(
            (SELECT jsonb_agg(
                jsonb_build_object(
                    'method', bm.method_key,
                    'total_attempts', bm.total_attempts,
                    'failed_count', bm.failed_count,
                    'error_rate_pct', CASE
                        WHEN bm.total_attempts = 0 THEN 0
                        ELSE ROUND((bm.failed_count::NUMERIC / bm.total_attempts::NUMERIC) * 100.0, 1)
                    END
                )
                ORDER BY bm.failed_count DESC, bm.method_key ASC
            ) FROM by_method bm),
            '[]'::jsonb
        )
    )
    INTO v_payments_30m;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', pi.id,
                'switch_key', pi.switch_key,
                'scope_value', pi.scope_value,
                'opened_by_name', pi.opened_by_name,
                'opened_at', pi.opened_at,
                'open_reason', pi.open_reason
            )
            ORDER BY pi.opened_at DESC
        ),
        '[]'::jsonb
    )
    INTO v_open_incidents
    FROM public.platform_incidents pi
    WHERE pi.status = 'OPEN';

    RETURN jsonb_build_object(
        'checked_at', v_now,
        'has_cron_red', v_has_cron_red,
        'crons', v_crons,
        'outbox', v_outbox,
        'payments_30m', v_payments_30m,
        'open_incidents', v_open_incidents
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_system_health_telemetry() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_system_health_telemetry() TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 9. SERVER-AUTHORITATIVE ADMIN OVERVIEW METRICS (no client .reduce() over lists)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_overview_metrics()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_now TIMESTAMPTZ := clock_timestamp();
    v_fresh_days INTEGER := 7;
    v_total_rests INTEGER := 0;
    v_fresh_rests INTEGER := 0;
    v_metrics JSONB;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT (v_actor IS NULL AND session_user IN ('postgres', 'supabase_admin', 'service_role')) THEN
        PERFORM public.require_admin_aal2();
        IF NOT public.is_admin(v_actor) THEN
            RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
        END IF;
    END IF;

    SELECT COALESCE(fresh_days, 7) INTO v_fresh_days
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    SELECT
        COUNT(*)::INTEGER,
        COUNT(*) FILTER (WHERE last_menu_verified_at >= (v_now - make_interval(days => v_fresh_days)))::INTEGER
    INTO v_total_rests, v_fresh_rests
    FROM public.restaurants;

    SELECT jsonb_build_object(
        'total_restaurants', v_total_rests,
        'basic_sellers',
            (SELECT COUNT(*)::INTEGER FROM public.restaurants WHERE seller_tier::TEXT = 'BASIC_SELLER' AND COALESCE(verification_status::TEXT, '') <> 'SUSPENDED' AND is_active = TRUE),
        'verified_sellers',
            (SELECT COUNT(*)::INTEGER FROM public.restaurants WHERE seller_tier::TEXT IN ('VERIFIED_RESTAURANT', 'VERIFIED_SELLER') AND COALESCE(verification_status::TEXT, '') <> 'SUSPENDED' AND is_active = TRUE),
        'suspended_restaurants',
            (SELECT COUNT(*)::INTEGER FROM public.restaurants WHERE COALESCE(verification_status::TEXT, '') = 'SUSPENDED' OR is_active = FALSE),
        'pending_applications',
            (SELECT COUNT(*)::INTEGER FROM public.restaurant_applications WHERE status::TEXT IN ('PENDING', 'SUBMITTED', 'UNDER_REVIEW')),
        'open_reports',
            (SELECT COUNT(*)::INTEGER FROM public.data_reports WHERE status::TEXT = 'OPEN'),
        'total_orders',
            (SELECT COUNT(*)::INTEGER FROM public.orders),
        'completed_orders',
            (SELECT COUNT(*)::INTEGER FROM public.orders WHERE status::TEXT = 'COMPLETED'),
        'gross_volume_tzs',
            COALESCE((SELECT SUM(amount_tzs)::BIGINT FROM public.payments WHERE status::TEXT = 'SUCCESS'), 0),
        'captured_volume_tzs',
            COALESCE((SELECT SUM(amount_tzs)::BIGINT FROM public.payments WHERE status::TEXT = 'SUCCESS'), 0),
        'platform_revenue_tzs',
            COALESCE((SELECT SUM(platform_commission_tzs)::BIGINT FROM public.payments WHERE status::TEXT = 'SUCCESS'), 0),
        'pending_refunds',
            (SELECT COUNT(*)::INTEGER FROM public.refund_requests WHERE status::TEXT IN ('REQUESTED', 'APPROVED')),
        'pending_settlements',
            (SELECT COUNT(*)::INTEGER FROM public.merchant_settlements WHERE status::TEXT IN ('CALCULATED', 'UNDER_REVIEW', 'PENDING_APPROVAL')),
        'stale_payments',
            (SELECT COUNT(*)::INTEGER FROM public.payments WHERE status::TEXT = 'PENDING' AND created_at < (v_now - INTERVAL '15 minutes')),
        'failed_outbox',
            (SELECT COUNT(*)::INTEGER FROM public.notification_event_outbox WHERE processing_status IN ('FAILED', 'DEAD_LETTER')),
        'freshness_score_pct',
            CASE WHEN v_total_rests > 0 THEN ROUND((v_fresh_rests::NUMERIC / v_total_rests::NUMERIC) * 100.0)::INTEGER ELSE 100 END,
        'open_incidents_count',
            (SELECT COUNT(*)::INTEGER FROM public.platform_incidents WHERE status = 'OPEN'),
        'generated_at', v_now
    )
    INTO v_metrics;

    RETURN v_metrics;
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_overview_metrics() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_overview_metrics() TO authenticated, service_role;

COMMIT;
