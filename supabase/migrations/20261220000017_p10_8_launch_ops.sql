-- ============================================================================
-- P10-8: Launch Ops — Public Status, Launch Zones & Interest Capture,
--        Closed-Zone Order Block, 15 Support Macros (EN/SW), Launch Metrics
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Launch Zones & Area Interest ("Coming soon, notify me")
-- ----------------------------------------------------------------------------
ALTER TABLE public.platform_operational_settings
    ADD COLUMN IF NOT EXISTS launch_zones JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS public.launch_zones (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    zone_name   VARCHAR(120) UNIQUE NOT NULL,
    city        VARCHAR(80) NOT NULL DEFAULT 'Dar es Salaam',
    is_open     BOOLEAN NOT NULL DEFAULT FALSE,
    opened_at   TIMESTAMPTZ,
    updated_by  UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE IF NOT EXISTS public.zone_interest_requests (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    area_name     VARCHAR(160) NOT NULL,
    user_id       UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    contact_phone VARCHAR(40),
    contact_email VARCHAR(160),
    latitude      DOUBLE PRECISION,
    longitude     DOUBLE PRECISION,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.launch_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.zone_interest_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS launch_zones_select_public ON public.launch_zones;
CREATE POLICY launch_zones_select_public ON public.launch_zones
    FOR SELECT TO anon, authenticated
    USING (TRUE);

DROP POLICY IF EXISTS zone_interest_admin_select ON public.zone_interest_requests;
CREATE POLICY zone_interest_admin_select ON public.zone_interest_requests
    FOR SELECT TO authenticated
    USING (public.has_admin_permission('ops.view') OR public.is_admin(auth.uid()));

CREATE OR REPLACE FUNCTION public.admin_set_launch_zone_secure(
    p_zone_name VARCHAR(120),
    p_is_open   BOOLEAN,
    p_city      VARCHAR(80) DEFAULT 'Dar es Salaam'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_now TIMESTAMPTZ := clock_timestamp();
    v_zones JSONB;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized';
    END IF;
    IF NOT (public.has_admin_permission('ops.manage') OR public.is_admin(v_actor)) THEN
        RAISE EXCEPTION '403 Forbidden: ops.manage required.';
    END IF;

    INSERT INTO public.launch_zones (zone_name, city, is_open, opened_at, updated_by, updated_at)
    VALUES (
        trim(p_zone_name),
        COALESCE(NULLIF(trim(p_city), ''), 'Dar es Salaam'),
        COALESCE(p_is_open, FALSE),
        CASE WHEN COALESCE(p_is_open, FALSE) THEN v_now ELSE NULL END,
        v_actor,
        v_now
    )
    ON CONFLICT (zone_name) DO UPDATE
        SET is_open = EXCLUDED.is_open,
            opened_at = CASE WHEN EXCLUDED.is_open THEN COALESCE(launch_zones.opened_at, v_now) ELSE NULL END,
            updated_by = v_actor,
            updated_at = v_now;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object('zone_name', lz.zone_name, 'city', lz.city, 'is_open', lz.is_open)
        ORDER BY lz.zone_name ASC
    ), '[]'::jsonb)
    INTO v_zones
    FROM public.launch_zones lz;

    UPDATE public.platform_operational_settings
    SET launch_zones = v_zones,
        updated_at = v_now
    WHERE id = TRUE;

    RETURN jsonb_build_object('success', TRUE, 'zone_name', trim(p_zone_name), 'is_open', COALESCE(p_is_open, FALSE));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_launch_zone_secure(VARCHAR, BOOLEAN, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_launch_zone_secure(VARCHAR, BOOLEAN, VARCHAR) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.record_zone_interest_secure(
    p_area_name     VARCHAR(160),
    p_contact_phone VARCHAR(40) DEFAULT NULL,
    p_contact_email VARCHAR(160) DEFAULT NULL,
    p_lat           DOUBLE PRECISION DEFAULT NULL,
    p_lng           DOUBLE PRECISION DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_id UUID;
BEGIN
    IF length(trim(COALESCE(p_area_name, ''))) < 2 THEN
        RAISE EXCEPTION '400 INVALID_AREA_NAME';
    END IF;

    INSERT INTO public.zone_interest_requests (
        area_name, user_id, contact_phone, contact_email, latitude, longitude
    ) VALUES (
        trim(p_area_name), auth.uid(), NULLIF(trim(COALESCE(p_contact_phone, '')), ''),
        NULLIF(trim(COALESCE(p_contact_email, '')), ''), p_lat, p_lng
    ) RETURNING id INTO v_id;

    RETURN jsonb_build_object('success', TRUE, 'request_id', v_id, 'area_name', trim(p_area_name));
END;
$$;

REVOKE ALL ON FUNCTION public.record_zone_interest_secure(VARCHAR, VARCHAR, VARCHAR, DOUBLE PRECISION, DOUBLE PRECISION) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_zone_interest_secure(VARCHAR, VARCHAR, VARCHAR, DOUBLE PRECISION, DOUBLE PRECISION) TO anon, authenticated, service_role;

-- Enforce closed launch zones on order creation (server-side guard)
CREATE OR REPLACE FUNCTION public.handle_order_closed_launch_zone()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ward TEXT;
    v_district TEXT;
    v_closed_zone TEXT;
BEGIN
    SELECT rb.ward, rb.district
    INTO v_ward, v_district
    FROM public.restaurant_branches rb
    WHERE rb.id = NEW.branch_id;

    SELECT lz.zone_name
    INTO v_closed_zone
    FROM public.launch_zones lz
    WHERE lz.is_open = FALSE
      AND (
          lower(lz.zone_name) = lower(COALESCE(v_ward, ''))
          OR lower(lz.zone_name) = lower(COALESCE(v_district, ''))
          OR (
              NEW.delivery_address IS NOT NULL
              AND lower(NEW.delivery_address) LIKE '%' || lower(lz.zone_name) || '%'
          )
      )
    LIMIT 1;

    IF v_closed_zone IS NOT NULL THEN
        RAISE EXCEPTION '403 LAUNCH_ZONE_CLOSED: Zone "%" is not open for orders yet.', v_closed_zone;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_open_launch_zone ON public.orders;
CREATE TRIGGER trg_enforce_open_launch_zone
    BEFORE INSERT ON public.orders
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_order_closed_launch_zone();

-- ----------------------------------------------------------------------------
-- 2. Public Status Summary (NO secrets, NO internal user IDs/emails/metadata)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_status_summary()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_maint BOOLEAN := FALSE;
    v_incidents JSONB := '[]'::jsonb;
    v_workers JSONB := '[]'::jsonb;
    v_overall TEXT := 'OPERATIONAL';
BEGIN
    SELECT COALESCE(maintenance_mode, FALSE)
    INTO v_maint
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', pi.id,
            'component', pi.switch_key,
            'scope', pi.scope_value,
            'summary', pi.open_reason,
            'started_at', pi.opened_at
        ) ORDER BY pi.opened_at DESC
    ), '[]'::jsonb)
    INTO v_incidents
    FROM public.platform_incidents pi
    WHERE pi.status = 'OPEN';

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'service', wh.worker_name,
            'status', wh.status,
            'last_seen_at', wh.last_heartbeat
        ) ORDER BY wh.worker_name ASC
    ), '[]'::jsonb)
    INTO v_workers
    FROM public.system_worker_heartbeats wh;

    IF v_maint THEN
        v_overall := 'MAINTENANCE';
    ELSIF jsonb_array_length(v_incidents) > 0 THEN
        v_overall := 'DEGRADED';
    END IF;

    RETURN jsonb_build_object(
        'overall_status', v_overall,
        'maintenance_mode', v_maint,
        'active_incidents', v_incidents,
        'services', v_workers,
        'generated_at', clock_timestamp()
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_status_summary() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_status_summary() TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. Support Macros (15 most common cases, EN + SW, 5-min first-response SLA)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.support_macros (
    id                            VARCHAR(60) PRIMARY KEY,
    category                      VARCHAR(60) NOT NULL,
    title_en                      TEXT NOT NULL,
    title_sw                      TEXT NOT NULL,
    body_en                       TEXT NOT NULL,
    body_sw                       TEXT NOT NULL,
    first_response_target_minutes INTEGER NOT NULL DEFAULT 5,
    is_active                     BOOLEAN NOT NULL DEFAULT TRUE
);

ALTER TABLE public.support_macros ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS support_macros_admin_select ON public.support_macros;
CREATE POLICY support_macros_admin_select ON public.support_macros
    FOR SELECT TO authenticated
    USING (public.has_admin_permission('support.view') OR public.is_admin(auth.uid()));

INSERT INTO public.support_macros (id, category, title_en, title_sw, body_en, body_sw, first_response_target_minutes) VALUES
    ('late_order',       'DELIVERY',  'Late order update',          'Oda imechelewa',              'Sorry for the delay. We have contacted the kitchen and your order is being prioritized.', 'Samahani kwa kuchelewa. Tumewasiliana na jiko na oda yako inapewa kipaumbele.', 5),
    ('missing_item',     'QUALITY',   'Missing item in order',      'Kuna bidhaa imepungua',       'Sorry an item was missing. We have logged a partial refund or replacement for your order.', 'Samahani bidhaa moja haikuwepo. Tumeanzisha marejesho ya sehemu au mbadala.', 5),
    ('refund_status',    'PAYMENTS',  'Refund status update',       'Hali ya marejesho ya pesa',   'Your refund has been initiated and typically reflects on your mobile wallet within 24 hours.', 'Marejesho yako yameanzishwa na hufika kwenye pochi yako ndani ya saa 24.', 5),
    ('wrong_address',    'DELIVERY',  'Wrong delivery address',     'Anuani isiyo sahihi',          'Please share your exact landmark or pin so we can update the rider immediately.', 'Tafadhali tuma alama ya karibu au pini sahihi ili tumjulishe dereva mara moja.', 5),
    ('payment_pending',  'PAYMENTS',  'Payment pending / USSD',     'Malipo bado yanasubiri',      'If you already approved the USSD prompt, wait 60 seconds and tap Verify Status.', 'Kama tayari umethibitisha USSD, subiri sekunde 60 kisha bonyeza Hakiki Malipo.', 5),
    ('restaurant_closed','ORDERS',    'Restaurant closed early',    'Mgahawa umefunga mapema',     'This kitchen closed before accepting your order. A full refund is being processed.', 'Jiko hili lilifunga kabla ya kukubali oda yako. Marejesho kamili yanashughulikiwa.', 5),
    ('cold_food',        'QUALITY',   'Food arrived cold',          'Chakula kimefika kikiwa baridi','We apologize for the food temperature. We have escalated this to the kitchen manager.', 'Tunaomba radhi kwa hali ya chakula. Tumelifikisha hili kwa meneja wa jiko.', 5),
    ('wrong_item',       'QUALITY',   'Wrong item delivered',       'Bidhaa isiyo sahihi',         'Sorry you received the wrong dish. Please share a quick photo so we can resolve it fast.', 'Samahani umepokea chakula tofauti. Tuma picha fupi ili turekebishe haraka.', 5),
    ('cancel_request',   'ORDERS',    'Order cancellation request', 'Ombi la kufuta oda',          'Orders can be cancelled before kitchen acceptance. Let us check your order stage now.', 'Oda inaweza kufutwa kabla jiko halijaikubali. Tunaangalia hatua ya oda yako sasa.', 5),
    ('rider_unreachable','DELIVERY',  'Rider unreachable',          'Dereva hapatikani',           'We are calling the restaurant delivery contact now and will update you within 3 minutes.', 'Tunampigia msimamizi wa usafiri wa mgahawa sasa na tutakujibu ndani ya dakika 3.', 5),
    ('promo_code_issue', 'PROMOS',    'Promo / referral code issue','Tatizo la kodi ya ofa',       'Promo vouchers apply automatically when minimum spend and expiry conditions are met.', 'Vocha za ofa hutumika moja kwa moja vigezo vya kiwango cha chini vikikamilika.', 5),
    ('duplicate_charge', 'PAYMENTS',  'Duplicate payment check',    'Malipo yamekatwa mara mbili', 'Please share both transaction references; any duplicate capture is refunded automatically.', 'Tafadhali tuma namba zote mbili za muamala; malipo ya ziada hurejeshwa.', 5),
    ('allergy_note',     'QUALITY',   'Special instructions missed','Maelekezo maalum hayakufuatwa','Sorry your preparation note was missed. We have flagged this with the kitchen.', 'Samahani maelekezo yako maalum hayakufuatwa. Tumeliripoti kwa jiko.', 5),
    ('tra_receipt',      'FISCAL',    'TRA receipt request',        'Ombi la risiti ya TRA',       'Your TRA verification code and receipt link are available inside your Order Details page.', 'Namba yako ya uthibitisho wa TRA na kiungo cha risiti vipo ndani ya Oda Yako.', 5),
    ('account_access',   'ACCOUNT',   'OTP / login assistance',     'Msaada wa kuingia / OTP',     'Ensure your phone number starts with +255 or 07/06 and request a fresh OTP after 60s.', 'Hakikisha namba yako ni ya Tanzania na omba OTP mpya baada ya sekunde 60.', 5)
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 4. Launch Metrics Dashboard (orders/day by zone, new vs repeat, acceptance,
--    on-time, cancellations by reason, refund rate, contribution per order)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_launch_metrics_secure(
    p_days INTEGER DEFAULT 7
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_days INTEGER := GREATEST(1, LEAST(COALESCE(p_days, 7), 90));
    v_since TIMESTAMPTZ := clock_timestamp() - make_interval(days => v_days);
    v_orders_by_zone JSONB := '[]'::jsonb;
    v_cancellations JSONB := '[]'::jsonb;
    v_total_orders BIGINT := 0;
    v_accepted_orders BIGINT := 0;
    v_on_time_orders BIGINT := 0;
    v_prep_samples BIGINT := 0;
    v_paid_orders BIGINT := 0;
    v_refunded_orders BIGINT := 0;
    v_new_customers BIGINT := 0;
    v_repeat_customers BIGINT := 0;
    v_contrib_per_order NUMERIC := 0;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized';
    END IF;
    IF NOT (public.has_admin_permission('ops.view') OR public.is_admin(v_actor)) THEN
        RAISE EXCEPTION '403 Forbidden: ops.view required.';
    END IF;

    SELECT COALESCE(jsonb_agg(row_to_json(z)::jsonb), '[]'::jsonb)
    INTO v_orders_by_zone
    FROM (
        SELECT
            to_char(o.created_at AT TIME ZONE 'Africa/Dar_es_Salaam', 'YYYY-MM-DD') AS day_eat,
            COALESCE(NULLIF(rb.district, ''), NULLIF(rb.ward, ''), 'Dar es Salaam') AS zone_name,
            COUNT(*)::INTEGER AS orders_count
        FROM public.orders o
        LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
        WHERE o.created_at >= v_since
          AND COALESCE(o.is_test_order, FALSE) = FALSE
        GROUP BY 1, 2
        ORDER BY 1 DESC, 3 DESC
    ) z;

    SELECT
        COUNT(*)::BIGINT,
        COUNT(*) FILTER (WHERE o.accepted_at IS NOT NULL OR o.status IN ('ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED'))::BIGINT,
        COUNT(*) FILTER (WHERE o.accepted_at IS NOT NULL AND o.ready_at IS NOT NULL AND o.ready_at >= o.accepted_at)::BIGINT,
        COUNT(*) FILTER (WHERE o.accepted_at IS NOT NULL AND o.ready_at IS NOT NULL AND (EXTRACT(EPOCH FROM (o.ready_at - o.accepted_at)) / 60.0) <= COALESCE(o.estimated_prep_minutes, 25))::BIGINT,
        COUNT(*) FILTER (WHERE o.payment_status = 'SUCCESS'::public.payment_status_enum)::BIGINT,
        COUNT(*) FILTER (WHERE o.payment_status = 'REFUNDED'::public.payment_status_enum)::BIGINT
    INTO v_total_orders, v_accepted_orders, v_prep_samples, v_on_time_orders, v_paid_orders, v_refunded_orders
    FROM public.orders o
    WHERE o.created_at >= v_since
      AND COALESCE(o.is_test_order, FALSE) = FALSE;

    SELECT
        COUNT(*) FILTER (WHERE cnt = 1)::BIGINT,
        COUNT(*) FILTER (WHERE cnt >= 2)::BIGINT
    INTO v_new_customers, v_repeat_customers
    FROM (
        SELECT user_id, COUNT(*)::INTEGER AS cnt
        FROM public.orders
        WHERE created_at >= v_since
          AND status <> 'CANCELLED'::public.order_status_enum
          AND COALESCE(is_test_order, FALSE) = FALSE
        GROUP BY user_id
    ) cu;

    SELECT COALESCE(jsonb_agg(row_to_json(c)::jsonb), '[]'::jsonb)
    INTO v_cancellations
    FROM (
        SELECT COALESCE(cancellation_reason_code, 'UNSPECIFIED') AS reason_code, COUNT(*)::INTEGER AS count
        FROM public.orders
        WHERE created_at >= v_since
          AND status = 'CANCELLED'::public.order_status_enum
          AND COALESCE(is_test_order, FALSE) = FALSE
        GROUP BY 1
        ORDER BY 2 DESC
    ) c;

    SELECT COALESCE(ROUND(AVG(
        COALESCE(o.service_fee_tzs, 0) + COALESCE(ofs.platform_commission_tzs, 0) - COALESCE(o.platform_funded_discount_tzs, 0)
    ), 0), 0)
    INTO v_contrib_per_order
    FROM public.orders o
    LEFT JOIN public.order_financial_snapshots ofs ON ofs.order_id = o.id
    WHERE o.created_at >= v_since
      AND o.status = 'COMPLETED'::public.order_status_enum
      AND COALESCE(o.is_test_order, FALSE) = FALSE;

    RETURN jsonb_build_object(
        'days', v_days,
        'total_orders', v_total_orders,
        'orders_per_day_by_zone', v_orders_by_zone,
        'new_customers', v_new_customers,
        'repeat_customers', v_repeat_customers,
        'acceptance_rate_pct', CASE WHEN v_total_orders > 0 THEN ROUND((v_accepted_orders::NUMERIC * 100.0) / v_total_orders, 1) ELSE 100 END,
        'on_time_rate_pct', CASE WHEN v_prep_samples > 0 THEN ROUND((v_on_time_orders::NUMERIC * 100.0) / v_prep_samples, 1) ELSE 100 END,
        'cancellations_by_reason', v_cancellations,
        'refund_rate_pct', CASE WHEN (v_paid_orders + v_refunded_orders) > 0 THEN ROUND((v_refunded_orders::NUMERIC * 100.0) / (v_paid_orders + v_refunded_orders), 2) ELSE 0 END,
        'contribution_per_order_tzs', v_contrib_per_order
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_launch_metrics_secure(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_launch_metrics_secure(INTEGER) TO authenticated, service_role;
