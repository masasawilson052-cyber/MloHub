-- ============================================================================
-- P5-3 (Part 1): Structured Paused Zones, Distance Helper, Kitchen Offline Alerts,
--                Heartbeat Auto-Resolve & Offline Detection Cron
-- ============================================================================

-- 1. Structured paused_zones table (replaces flat TEXT[] as source of truth)
CREATE TABLE IF NOT EXISTS public.paused_zones (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    service_area_id     UUID NULL REFERENCES public.service_areas(id) ON DELETE SET NULL,
    area_name           VARCHAR(120) NOT NULL,
    scope               VARCHAR(30) NOT NULL DEFAULT 'DELIVERY_INTO_AREA'
                            CHECK (scope IN ('DELIVERY_INTO_AREA', 'RESTAURANTS_IN_AREA', 'BOTH')),
    reason              TEXT NOT NULL CHECK (length(trim(reason)) >= 3),
    customer_message_en TEXT NOT NULL DEFAULT 'Delivery is temporarily paused in this area.',
    customer_message_sw TEXT NOT NULL DEFAULT 'Ufikishaji umesimamishwa kwa muda katika eneo hili.',
    paused_until        TIMESTAMPTZ NULL,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    paused_by           UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    resumed_by          UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    resumed_at          TIMESTAMPTZ NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_paused_zones_active_area
    ON public.paused_zones (lower(trim(area_name)))
    WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_paused_zones_active_until
    ON public.paused_zones (is_active, paused_until);

ALTER TABLE public.paused_zones ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read active paused zones" ON public.paused_zones;
CREATE POLICY "Public read active paused zones"
    ON public.paused_zones
    FOR SELECT
    TO anon, authenticated
    USING (is_active = TRUE OR public.has_admin_permission('ops.view'));

DROP POLICY IF EXISTS "Ops manage paused zones" ON public.paused_zones;
CREATE POLICY "Ops manage paused zones"
    ON public.paused_zones
    FOR ALL
    TO authenticated
    USING (public.has_admin_permission('ops.act'))
    WITH CHECK (public.has_admin_permission('ops.act'));

REVOKE ALL ON FUNCTION public.get_public_platform_switches() FROM PUBLIC;

-- Migrate any existing platform_operational_settings.paused_zones entries idempotently
DO $$
DECLARE
    v_pz TEXT;
    v_sa_id UUID;
BEGIN
    FOR v_pz IN
        SELECT DISTINCT trim(z)
        FROM public.platform_operational_settings pos,
             LATERAL unnest(COALESCE(pos.paused_zones, '{}'::TEXT[])) AS z
        WHERE pos.id = TRUE AND length(trim(z)) > 0
    LOOP
        SELECT id INTO v_sa_id
        FROM public.service_areas
        WHERE lower(trim(name)) = lower(v_pz)
        LIMIT 1;

        INSERT INTO public.paused_zones (
            service_area_id, area_name, scope, reason,
            customer_message_en, customer_message_sw, is_active
        ) VALUES (
            v_sa_id, v_pz, 'DELIVERY_INTO_AREA',
            'Migrated from platform_operational_settings.paused_zones',
            'Ordering is temporarily paused in ' || v_pz || '.',
            'Uagizaji umesimamishwa kwa muda katika eneo la ' || v_pz || '.',
            TRUE
        )
        ON CONFLICT DO NOTHING;
    END LOOP;
END $$;

-- 2. Shared STABLE distance helper reusing public.haversine_distance_m (20261202000011)
CREATE OR REPLACE FUNCTION public._paused_zone_for_point(
    p_lat   DOUBLE PRECISION,
    p_lng   DOUBLE PRECISION,
    p_scope TEXT DEFAULT 'DELIVERY_INTO_AREA'
)
RETURNS TABLE (
    id                  UUID,
    service_area_id     UUID,
    area_name           VARCHAR(120),
    scope               VARCHAR(30),
    customer_message_en TEXT,
    customer_message_sw TEXT,
    paused_until        TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT
        pz.id,
        pz.service_area_id,
        pz.area_name,
        pz.scope,
        pz.customer_message_en,
        pz.customer_message_sw,
        pz.paused_until
    FROM public.paused_zones pz
    JOIN public.service_areas sa ON sa.id = pz.service_area_id
    WHERE p_lat IS NOT NULL
      AND p_lng IS NOT NULL
      AND pz.is_active = TRUE
      AND (pz.paused_until IS NULL OR pz.paused_until > clock_timestamp())
      AND (pz.scope = 'BOTH' OR pz.scope = COALESCE(p_scope, 'DELIVERY_INTO_AREA'))
      AND sa.center_latitude IS NOT NULL
      AND sa.center_longitude IS NOT NULL
      AND public.haversine_distance_m(
              p_lat,
              p_lng,
              sa.center_latitude::DOUBLE PRECISION,
              sa.center_longitude::DOUBLE PRECISION
          ) <= (COALESCE(sa.radius_km, 5.0)::DOUBLE PRECISION * 1000.0)
    ORDER BY pz.created_at DESC
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public._paused_zone_for_point(DOUBLE PRECISION, DOUBLE PRECISION, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._paused_zone_for_point(DOUBLE PRECISION, DOUBLE PRECISION, TEXT) TO anon, authenticated, service_role;

-- Sync helper so legacy platform_operational_settings.paused_zones mirrors active paused_zones rows
CREATE OR REPLACE FUNCTION public._sync_paused_zones_array()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_zones TEXT[];
BEGIN
    SELECT COALESCE(array_agg(area_name ORDER BY created_at ASC), '{}'::TEXT[])
    INTO v_zones
    FROM public.paused_zones
    WHERE is_active = TRUE
      AND (paused_until IS NULL OR paused_until > clock_timestamp());

    UPDATE public.platform_operational_settings
    SET paused_zones = v_zones,
        updated_at = clock_timestamp()
    WHERE id = TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public._sync_paused_zones_array() FROM PUBLIC, anon, authenticated;

-- 3. Kitchen Offline Alerts table (strictly 1 open alert per branch per outage)
CREATE TABLE IF NOT EXISTS public.kitchen_offline_alerts (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    branch_id            UUID NOT NULL REFERENCES public.restaurant_branches(id) ON DELETE CASCADE,
    restaurant_id        VARCHAR(80) NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
    status               VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED')),
    waiting_orders_count INTEGER NOT NULL DEFAULT 0,
    last_heartbeat_at    TIMESTAMPTZ NULL,
    owner_sms_sent_at    TIMESTAMPTZ NULL,
    staff_notified_at    TIMESTAMPTZ NULL,
    opened_at            TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    resolved_at          TIMESTAMPTZ NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_kitchen_offline_alert_open_branch
    ON public.kitchen_offline_alerts (branch_id)
    WHERE status = 'OPEN';

CREATE INDEX IF NOT EXISTS idx_kitchen_offline_alerts_status
    ON public.kitchen_offline_alerts (status, opened_at DESC);

ALTER TABLE public.kitchen_offline_alerts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Ops view kitchen offline alerts" ON public.kitchen_offline_alerts;
CREATE POLICY "Ops view kitchen offline alerts"
    ON public.kitchen_offline_alerts
    FOR SELECT
    TO authenticated
    USING (public.has_admin_permission('ops.view'));

REVOKE ALL ON public.kitchen_offline_alerts FROM PUBLIC;
GRANT SELECT ON public.kitchen_offline_alerts TO authenticated;
GRANT ALL ON public.kitchen_offline_alerts TO service_role;

-- 4. Recreate record_branch_portal_heartbeat_secure from 20261211000005
--    Auto-resolves open kitchen_offline_alerts when heartbeat returns
CREATE OR REPLACE FUNCTION public.record_branch_portal_heartbeat_secure(p_branch_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rest_id VARCHAR(80);
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT restaurant_id INTO v_rest_id
    FROM public.restaurant_branches
    WHERE id = p_branch_id AND is_active = TRUE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Active branch % not found.', p_branch_id;
    END IF;

    IF NOT public.is_admin(auth.uid())
       AND NOT public.is_restaurant_member(v_rest_id) THEN
        RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
    END IF;

    UPDATE public.restaurant_branches
    SET portal_heartbeat_at = v_now
    WHERE id = p_branch_id;

    UPDATE public.kitchen_offline_alerts
    SET status = 'RESOLVED',
        resolved_at = v_now
    WHERE branch_id = p_branch_id
      AND status = 'OPEN';

    RETURN jsonb_build_object(
        'success', TRUE,
        'branch_id', p_branch_id,
        'portal_heartbeat_at', v_now
    );
END;
$$;

-- 5. Kitchen Offline Detection Cron Job (runs every 1 minute)
CREATE OR REPLACE FUNCTION public.detect_offline_kitchens_job()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_resolved INTEGER := 0;
    v_opened INTEGER := 0;
    v_sms_enabled BOOLEAN := FALSE;
    v_rec RECORD;
    v_alert_id UUID;
    v_staff RECORD;
    v_owner RECORD;
    v_sms_bucket BIGINT := floor(extract(epoch FROM v_now) / 1800)::BIGINT;
    v_dedupe TEXT;
BEGIN
    IF NOT public.is_service_or_scheduler() THEN
        RAISE EXCEPTION '403 Forbidden: Service role required.';
    END IF;

    -- Auto-resolve open alerts when heartbeat returned, branch paused/closed, or no waiting orders remain
    UPDATE public.kitchen_offline_alerts ka
    SET status = 'RESOLVED',
        resolved_at = v_now
    WHERE ka.status = 'OPEN'
      AND (
          EXISTS (
              SELECT 1 FROM public.branch_device_sessions bds
              WHERE bds.branch_id = ka.branch_id
                AND bds.last_seen_at >= (v_now - INTERVAL '3 minutes')
          )
          OR EXISTS (
              SELECT 1 FROM public.restaurant_branches rb
              WHERE rb.id = ka.branch_id
                AND (
                    rb.is_active = FALSE
                    OR rb.operational_mode <> 'OPEN'::public.branch_operational_mode_enum
                    OR rb.portal_heartbeat_at >= (v_now - INTERVAL '3 minutes')
                )
          )
          OR NOT EXISTS (
              SELECT 1 FROM public.orders o
              WHERE o.branch_id = ka.branch_id
                AND o.status = 'PENDING'::public.order_status_enum
                AND o.payment_status IN ('SUCCESS'::public.payment_status_enum, 'PENDING_CASH'::public.payment_status_enum)
          )
      );
    GET DIAGNOSTICS v_resolved = ROW_COUNT;

    SELECT COALESCE(sms_notifications_enabled, FALSE)
    INTO v_sms_enabled
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    FOR v_rec IN
        SELECT
            rb.id AS branch_id,
            rb.restaurant_id,
            rb.name AS branch_name,
            r.name AS restaurant_name,
            r.owner_id,
            COALESCE(rb.contact_phone, rb.phone) AS contact_phone,
            GREATEST(
                COALESCE((SELECT MAX(bds.last_seen_at) FROM public.branch_device_sessions bds WHERE bds.branch_id = rb.id), '-infinity'::timestamptz),
                COALESCE(rb.portal_heartbeat_at, '-infinity'::timestamptz)
            ) AS latest_hb,
            COUNT(o.id)::INTEGER AS waiting_cnt
        FROM public.restaurant_branches rb
        JOIN public.restaurants r ON r.id = rb.restaurant_id
        JOIN public.orders o ON o.branch_id = rb.id
        WHERE rb.is_active = TRUE
          AND rb.operational_mode = 'OPEN'::public.branch_operational_mode_enum
          AND o.status = 'PENDING'::public.order_status_enum
          AND o.payment_status IN ('SUCCESS'::public.payment_status_enum, 'PENDING_CASH'::public.payment_status_enum)
        GROUP BY rb.id, rb.restaurant_id, rb.name, r.name, r.owner_id, rb.contact_phone, rb.phone, rb.portal_heartbeat_at
        HAVING GREATEST(
            COALESCE((SELECT MAX(bds.last_seen_at) FROM public.branch_device_sessions bds WHERE bds.branch_id = rb.id), '-infinity'::timestamptz),
            COALESCE(rb.portal_heartbeat_at, '-infinity'::timestamptz)
        ) < (v_now - INTERVAL '3 minutes')
    LOOP
        INSERT INTO public.kitchen_offline_alerts (
            branch_id, restaurant_id, status, waiting_orders_count, last_heartbeat_at
        ) VALUES (
            v_rec.branch_id, v_rec.restaurant_id, 'OPEN', v_rec.waiting_cnt,
            NULLIF(v_rec.latest_hb, '-infinity'::timestamptz)
        )
        ON CONFLICT (branch_id) WHERE status = 'OPEN'
        DO UPDATE SET waiting_orders_count = EXCLUDED.waiting_orders_count
        RETURNING id INTO v_alert_id;

        -- Notify ops.view staff ONCE per alert
        IF EXISTS (SELECT 1 FROM public.kitchen_offline_alerts WHERE id = v_alert_id AND staff_notified_at IS NULL) THEN
            v_opened := v_opened + 1;
            UPDATE public.kitchen_offline_alerts SET staff_notified_at = v_now WHERE id = v_alert_id;

            FOR v_staff IN
                SELECT DISTINCT p.id AS user_id
                FROM public.profiles p
                JOIN public.admin_role_permissions arp
                  ON arp.permission = 'ops.view'
                 AND (arp.role = p.role::TEXT OR arp.role = ANY(SELECT unnest(p.roles)::TEXT))
                WHERE p.status = 'ACTIVE'
            LOOP
                INSERT INTO public.notifications (id, user_id, title, body, type, is_read, created_at)
                VALUES (
                    'notif_' || gen_random_uuid()::TEXT,
                    v_staff.user_id,
                    'Kitchen offline: ' || v_rec.restaurant_name,
                    v_rec.branch_name || ' has ' || v_rec.waiting_cnt || ' order(s) waiting and no heartbeat for 3+ min.',
                    'KITCHEN_OFFLINE',
                    FALSE,
                    v_now
                );
            END LOOP;
        END IF;

        -- Optional owner SMS at most once per 30 minutes per branch
        IF v_sms_enabled AND v_rec.owner_id IS NOT NULL THEN
            IF EXISTS (
                SELECT 1 FROM public.kitchen_offline_alerts
                WHERE id = v_alert_id
                  AND (owner_sms_sent_at IS NULL OR owner_sms_sent_at < v_now - INTERVAL '30 minutes')
            ) THEN
                v_dedupe := 'kitchen_offline_sms:' || v_rec.branch_id::TEXT || ':' || v_sms_bucket::TEXT;
                SELECT phone INTO v_owner FROM public.profiles WHERE id = v_rec.owner_id;
                IF COALESCE(NULLIF(trim(v_owner.phone), ''), NULLIF(trim(v_rec.contact_phone), '')) IS NOT NULL THEN
                    INSERT INTO public.notification_outbox (
                        user_id, channel, event_type, dedupe_key, payload, status, created_at
                    ) VALUES (
                        v_rec.owner_id,
                        'SMS',
                        'KITCHEN_OFFLINE_ALERT',
                        v_dedupe,
                        jsonb_build_object(
                            'phone', COALESCE(NULLIF(trim(v_owner.phone), ''), trim(v_rec.contact_phone)),
                            'branch_id', v_rec.branch_id,
                            'restaurant_name', v_rec.restaurant_name,
                            'branch_name', v_rec.branch_name,
                            'waiting_orders', v_rec.waiting_cnt
                        ),
                        'PENDING',
                        v_now
                    )
                    ON CONFLICT (dedupe_key) DO NOTHING;

                    UPDATE public.kitchen_offline_alerts
                    SET owner_sms_sent_at = v_now
                    WHERE id = v_alert_id;
                END IF;
            END IF;
        END IF;
    END LOOP;

    RETURN jsonb_build_object('success', TRUE, 'opened_alerts', v_opened, 'resolved_alerts', v_resolved);
END;
$$;

REVOKE ALL ON FUNCTION public.detect_offline_kitchens_job() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.detect_offline_kitchens_job() TO service_role;

DO $$
DECLARE
    v_job_id BIGINT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
        FOR v_job_id IN
            SELECT jobid FROM cron.job WHERE jobname = 'mlohub_detect_offline_kitchens'
        LOOP
            PERFORM cron.unschedule(v_job_id);
        END LOOP;
        PERFORM cron.schedule('mlohub_detect_offline_kitchens', '* * * * *', 'SELECT public.detect_offline_kitchens_job();');
    END IF;
END $$;
