-- =============================================================================
-- UI-19: Waitlists (zone_interest_requests hardening + restaurant_open_alerts)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Part A: Area waitlist hardening & launch_zones open notification trigger
-- -----------------------------------------------------------------------------
ALTER TABLE public.zone_interest_requests
    ADD COLUMN IF NOT EXISTS zone_id UUID REFERENCES public.launch_zones(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS notified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS channel VARCHAR(16);

CREATE UNIQUE INDEX IF NOT EXISTS idx_zone_interest_user_zone
    ON public.zone_interest_requests (user_id, zone_id)
    WHERE user_id IS NOT NULL AND zone_id IS NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'zone_interest_requests' AND policyname = 'zone_interest_own_read'
    ) THEN
        CREATE POLICY zone_interest_own_read
            ON public.zone_interest_requests
            FOR SELECT
            USING (auth.uid() = user_id);
    END IF;
END $$;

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
    v_uid        UUID := auth.uid();
    v_area       TEXT := initcap(trim(COALESCE(p_area_name, '')));
    v_zone_id    UUID;
    v_phone      TEXT;
    v_daily_cnt  INTEGER := 0;
    v_id         UUID;
BEGIN
    IF length(v_area) < 2 THEN
        RAISE EXCEPTION '400 INVALID_AREA_NAME';
    END IF;

    SELECT lz.id INTO v_zone_id
    FROM public.launch_zones lz
    WHERE lower(lz.zone_name) = lower(v_area)
    LIMIT 1;

    -- Anonymous callers: count demand with area + coords only; never store phone/email
    IF v_uid IS NULL THEN
        INSERT INTO public.zone_interest_requests (
            area_name, zone_id, user_id, contact_phone, contact_email, latitude, longitude
        ) VALUES (
            v_area, v_zone_id, NULL, NULL, NULL, p_lat, p_lng
        ) RETURNING id INTO v_id;

        RETURN jsonb_build_object(
            'success', TRUE,
            'request_id', v_id,
            'area_name', v_area,
            'zone_id', v_zone_id,
            'needs_sign_in', TRUE
        );
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_daily_cnt
    FROM public.zone_interest_requests
    WHERE user_id = v_uid
      AND created_at >= now() - INTERVAL '24 hours';

    IF v_daily_cnt >= 5 THEN
        RAISE EXCEPTION '429 RATE_LIMITED: Maximum 5 zone waitlist requests per day.';
    END IF;

    -- Signed-in callers: ignore p_contact_phone/email and use verified account phone
    SELECT NULLIF(trim(COALESCE(p.phone, '')), '')
    INTO v_phone
    FROM public.profiles p
    WHERE p.id = v_uid;

    IF v_zone_id IS NOT NULL THEN
        INSERT INTO public.zone_interest_requests (
            area_name, zone_id, user_id, contact_phone, contact_email, latitude, longitude
        ) VALUES (
            v_area, v_zone_id, v_uid, v_phone, NULL, p_lat, p_lng
        )
        ON CONFLICT (user_id, zone_id) WHERE user_id IS NOT NULL AND zone_id IS NOT NULL
        DO UPDATE SET
            area_name     = EXCLUDED.area_name,
            contact_phone = COALESCE(EXCLUDED.contact_phone, zone_interest_requests.contact_phone),
            latitude      = COALESCE(EXCLUDED.latitude, zone_interest_requests.latitude),
            longitude     = COALESCE(EXCLUDED.longitude, zone_interest_requests.longitude)
        RETURNING id INTO v_id;
    ELSE
        INSERT INTO public.zone_interest_requests (
            area_name, zone_id, user_id, contact_phone, contact_email, latitude, longitude
        ) VALUES (
            v_area, NULL, v_uid, v_phone, NULL, p_lat, p_lng
        ) RETURNING id INTO v_id;
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'request_id', v_id,
        'area_name', v_area,
        'zone_id', v_zone_id,
        'needs_sign_in', FALSE
    );
END;
$$;

REVOKE ALL ON FUNCTION public.record_zone_interest_secure(VARCHAR, VARCHAR, VARCHAR, DOUBLE PRECISION, DOUBLE PRECISION) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_zone_interest_secure(VARCHAR, VARCHAR, VARCHAR, DOUBLE PRECISION, DOUBLE PRECISION) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.cancel_my_zone_interest(
    p_zone_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_cnt INTEGER := 0;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized';
    END IF;

    DELETE FROM public.zone_interest_requests
    WHERE user_id = v_uid
      AND zone_id = p_zone_id
      AND notified_at IS NULL;

    GET DIAGNOSTICS v_cnt = ROW_COUNT;
    RETURN v_cnt > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_my_zone_interest(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_my_zone_interest(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.trg_launch_zones_notify_on_open_fn()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now          TIMESTAMPTZ := clock_timestamp();
    v_req          RECORD;
    v_kitchen_cnt  INTEGER := 0;
    v_slug         TEXT := lower(regexp_replace(trim(NEW.zone_name), '\s+', '-', 'g'));
    v_link         TEXT := 'https://mlohub.co.tz/?area=' || v_slug;
    v_has_push     BOOLEAN := FALSE;
    v_channel      TEXT;
    v_title_en     TEXT;
    v_title_sw     TEXT;
    v_body_en      TEXT;
    v_body_sw      TEXT;
BEGIN
    IF NOT (COALESCE(OLD.is_open, FALSE) = FALSE AND COALESCE(NEW.is_open, FALSE) = TRUE) THEN
        RETURN NEW;
    END IF;

    SELECT COUNT(DISTINCT r.id)::INTEGER INTO v_kitchen_cnt
    FROM public.restaurants r
    WHERE r.is_published = TRUE
      AND r.is_active = TRUE;

    v_title_en := format('MloHub is now in %s', NEW.zone_name);
    v_title_sw := format('MloHub sasa iko %s', NEW.zone_name);
    v_body_en  := left(format('MloHub is now in %s. Order from %s kitchens near you: %s', NEW.zone_name, GREATEST(v_kitchen_cnt, 1), v_link), 160);
    v_body_sw  := left(format('MloHub sasa iko %s. Agiza kutoka majiko %s karibu nawe: %s', NEW.zone_name, GREATEST(v_kitchen_cnt, 1), v_link), 160);

    FOR v_req IN
        SELECT zir.id, zir.user_id, zir.contact_phone
        FROM public.zone_interest_requests zir
        WHERE zir.user_id IS NOT NULL
          AND zir.notified_at IS NULL
          AND (zir.zone_id = NEW.id OR lower(zir.area_name) = lower(NEW.zone_name))
    LOOP
        SELECT EXISTS (
            SELECT 1 FROM public.push_tokens pt WHERE pt.user_id = v_req.user_id
            UNION ALL
            SELECT 1 FROM public.web_push_subscriptions wps WHERE wps.user_id = v_req.user_id
        ) INTO v_has_push;

        v_channel := CASE WHEN v_has_push THEN 'PUSH' ELSE 'SMS' END;

        INSERT INTO public.notification_event_outbox (
            event_type, aggregate_type, aggregate_id, payload, idempotency_key
        ) VALUES (
            'ZONE_OPENED'::public.notification_event_type_enum,
            'ZONE',
            NEW.id::TEXT,
            jsonb_build_object(
                'recipient_user_id', v_req.user_id,
                'channel', v_channel,
                'zone_id', NEW.id,
                'area_name', NEW.zone_name,
                'area_slug', v_slug,
                'kitchen_count', GREATEST(v_kitchen_cnt, 1),
                'link', v_link,
                'phone', v_req.contact_phone,
                'title_en', v_title_en,
                'title_sw', v_title_sw,
                'body_en', v_body_en,
                'body_sw', v_body_sw
            ),
            'zone_opened:' || NEW.id::TEXT || ':' || v_req.user_id::TEXT
        )
        ON CONFLICT (idempotency_key) DO NOTHING;

        UPDATE public.zone_interest_requests
        SET notified_at = v_now,
            channel = v_channel
        WHERE id = v_req.id;
    END LOOP;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_launch_zones_notify_on_open ON public.launch_zones;
CREATE TRIGGER trg_launch_zones_notify_on_open
    AFTER UPDATE OF is_open ON public.launch_zones
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_launch_zones_notify_on_open_fn();

-- -----------------------------------------------------------------------------
-- Part B: Restaurant "Tell me when open" alerts
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.restaurant_open_alerts (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    branch_id   UUID NOT NULL REFERENCES public.restaurant_branches(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at  TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '24 hours'),
    notified_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_restaurant_open_alerts_active
    ON public.restaurant_open_alerts (customer_id, branch_id)
    WHERE notified_at IS NULL;

ALTER TABLE public.restaurant_open_alerts ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'restaurant_open_alerts' AND policyname = 'restaurant_open_alerts_own_read'
    ) THEN
        CREATE POLICY restaurant_open_alerts_own_read
            ON public.restaurant_open_alerts
            FOR SELECT
            USING (auth.uid() = customer_id);
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.create_restaurant_open_alert(
    p_branch_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid        UUID := auth.uid();
    v_now        TIMESTAMPTZ := clock_timestamp();
    v_active_cnt INTEGER := 0;
    v_id         UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.restaurant_branches WHERE id = p_branch_id) THEN
        RAISE EXCEPTION '404 BRANCH_NOT_FOUND';
    END IF;

    IF public.is_branch_open_at(p_branch_id, v_now, 'DELIVERY') THEN
        RAISE EXCEPTION '409 BRANCH_ALREADY_OPEN';
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_active_cnt
    FROM public.restaurant_open_alerts
    WHERE customer_id = v_uid
      AND notified_at IS NULL
      AND expires_at > v_now;

    IF v_active_cnt >= 10 AND NOT EXISTS (
        SELECT 1 FROM public.restaurant_open_alerts
        WHERE customer_id = v_uid AND branch_id = p_branch_id AND notified_at IS NULL
    ) THEN
        RAISE EXCEPTION '409 ALERT_LIMIT_REACHED: Maximum 10 active restaurant alerts.';
    END IF;

    INSERT INTO public.restaurant_open_alerts (
        customer_id, branch_id, created_at, expires_at
    ) VALUES (
        v_uid, p_branch_id, v_now, v_now + INTERVAL '24 hours'
    )
    ON CONFLICT (customer_id, branch_id) WHERE notified_at IS NULL
    DO UPDATE SET expires_at = v_now + INTERVAL '24 hours'
    RETURNING id INTO v_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'id', v_id,
        'branch_id', p_branch_id,
        'expires_at', v_now + INTERVAL '24 hours'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.create_restaurant_open_alert(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_restaurant_open_alert(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.cancel_restaurant_open_alert(
    p_branch_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_cnt INTEGER := 0;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized';
    END IF;

    DELETE FROM public.restaurant_open_alerts
    WHERE customer_id = v_uid
      AND branch_id = p_branch_id
      AND notified_at IS NULL;

    GET DIAGNOSTICS v_cnt = ROW_COUNT;
    RETURN v_cnt > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_restaurant_open_alert(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_restaurant_open_alert(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.dispatch_restaurant_open_alerts_job()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now      TIMESTAMPTZ := clock_timestamp();
    v_deleted  INTEGER := 0;
    v_sent     INTEGER := 0;
    v_rec      RECORD;
    v_has_push BOOLEAN := FALSE;
    v_sms_ok   BOOLEAN := FALSE;
    v_channel  TEXT;
BEGIN
    DELETE FROM public.restaurant_open_alerts
    WHERE notified_at IS NULL
      AND expires_at <= v_now;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;

    FOR v_rec IN
        SELECT roa.id, roa.customer_id, roa.branch_id, r.id AS restaurant_id, r.name AS restaurant_name, p.phone
        FROM public.restaurant_open_alerts roa
        JOIN public.restaurant_branches rb ON rb.id = roa.branch_id
        JOIN public.restaurants r ON r.id = rb.restaurant_id
        JOIN public.profiles p ON p.id = roa.customer_id
        WHERE roa.notified_at IS NULL
          AND roa.expires_at > v_now
          AND public.is_branch_open_at(roa.branch_id, v_now, 'DELIVERY') = TRUE
    LOOP
        SELECT EXISTS (
            SELECT 1 FROM public.push_tokens pt WHERE pt.user_id = v_rec.customer_id
            UNION ALL
            SELECT 1 FROM public.web_push_subscriptions wps WHERE wps.user_id = v_rec.customer_id
        ) INTO v_has_push;

        IF v_has_push THEN
            v_channel := 'PUSH';
        ELSE
            SELECT COALESCE(np.sms_orders_enabled, FALSE) INTO v_sms_ok
            FROM public.notification_preferences np
            WHERE np.user_id = v_rec.customer_id;

            v_channel := CASE WHEN COALESCE(v_sms_ok, FALSE) AND v_rec.phone IS NOT NULL THEN 'SMS' ELSE NULL END;
        END IF;

        IF v_channel IS NOT NULL THEN
            INSERT INTO public.notification_event_outbox (
                event_type, aggregate_type, aggregate_id, payload, idempotency_key
            ) VALUES (
                'RESTAURANT_OPENED'::public.notification_event_type_enum,
                'BRANCH',
                v_rec.branch_id::TEXT,
                jsonb_build_object(
                    'recipient_user_id', v_rec.customer_id,
                    'channel', v_channel,
                    'branch_id', v_rec.branch_id,
                    'restaurant_id', v_rec.restaurant_id,
                    'restaurant_name', v_rec.restaurant_name,
                    'tag', 'open-' || v_rec.branch_id::TEXT,
                    'phone', v_rec.phone,
                    'title_en', format('%s is open now', v_rec.restaurant_name),
                    'title_sw', format('%s imefunguliwa sasa', v_rec.restaurant_name),
                    'body_en', 'Order before it gets busy.',
                    'body_sw', 'Agiza kabla haijajaa.'
                ),
                'rest_open:' || v_rec.id::TEXT
            )
            ON CONFLICT (idempotency_key) DO NOTHING;

            v_sent := v_sent + 1;
        END IF;

        UPDATE public.restaurant_open_alerts
        SET notified_at = v_now
        WHERE id = v_rec.id;
    END LOOP;

    RETURN jsonb_build_object('sent', v_sent, 'expired_deleted', v_deleted);
END;
$$;

REVOKE ALL ON FUNCTION public.dispatch_restaurant_open_alerts_job() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_restaurant_open_alerts_job() TO service_role;

-- -----------------------------------------------------------------------------
-- Part C: Notification route + Cron registry (25 jobs) + Account deletion cleanup
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._notification_route(p_event_type TEXT)
RETURNS TABLE (
    category TEXT,
    android_channel TEXT,
    url_template TEXT,
    user_can_mute BOOLEAN,
    always_deliver BOOLEAN,
    quiet_hours_apply BOOLEAN
)
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT v.category, v.android_channel, v.url_template, v.user_can_mute, v.always_deliver, v.quiet_hours_apply
    FROM (VALUES
        ('ORDER_CREATED',                  'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_ACCEPTED',                 'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_PREPARING',                'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_READY',                    'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_OUT_FOR_DELIVERY',         'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_DELIVERY_ARRIVED',         'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_COMPLETED',                'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_CANCELLED',                'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_REJECTED',                 'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_DELAYED',                  'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_ISSUE_RESPONDED',          'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_REMINDER',                 'RESTAURANT',  'kitchen',      '/restaurant-portal?order={{order_number}}', FALSE, TRUE,  FALSE),
        ('ORDER_REMINDER_REPLY',           'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_ACCEPT_ESCALATION',        'RESTAURANT',  'kitchen',      '/restaurant-portal?order={{order_number}}', FALSE, TRUE,  FALSE),
        ('RESTAURANT_NEW_PAID_ORDER',      'RESTAURANT',  'kitchen',      '/restaurant-portal?order={{order_number}}', FALSE, TRUE,  FALSE),
        ('RESTAURANT_PAYMENT_CAPTURED',    'PAYMENT',     'payments',     '/restaurant-portal?tab=money',              FALSE, FALSE, FALSE),
        ('BRANCH_AUTO_PAUSED',             'RESTAURANT',  'kitchen',      '/restaurant-portal',                        FALSE, TRUE,  FALSE),
        ('KITCHEN_OFFLINE',                'RESTAURANT',  'kitchen',      '/restaurant-portal',                        FALSE, TRUE,  FALSE),
        ('FIRST_PAID_ORDER_RECEIVED',      'RESTAURANT',  'kitchen',      '/restaurant-portal',                        TRUE,  FALSE, TRUE),
        ('NEW_RESTAURANT_MILESTONE',       'RESTAURANT',  'kitchen',      '/restaurant-portal',                        TRUE,  FALSE, TRUE),
        ('APPLICATION_SUBMITTED',          'RESTAURANT',  'staff',        '/partner/application',                      FALSE, FALSE, FALSE),
        ('APPLICATION_APPROVED',           'RESTAURANT',  'staff',        '/restaurant-portal',                        FALSE, FALSE, FALSE),
        ('APPLICATION_CHANGES_REQUESTED',  'RESTAURANT',  'staff',        '/partner/application',                      FALSE, FALSE, FALSE),
        ('APPLICATION_REJECTED',           'RESTAURANT',  'staff',        '/partner/application',                      FALSE, FALSE, FALSE),
        ('RESERVATION_CREATED',            'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_APPROVAL_REQUIRED',  'RESTAURANT',  'reservations', '/restaurant-portal?tab=more',               FALSE, TRUE,  FALSE),
        ('RESERVATION_AWAITING_DEPOSIT',   'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_CONFIRMED',          'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_REMINDER',           'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_SEATED',             'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_COMPLETED',          'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_CANCELLED',          'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_REJECTED',           'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_NO_SHOW',            'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('CUSTOM_MEAL_CREATED',            'QUOTE',       'orders',       '/custom',                                   FALSE, FALSE, FALSE),
        ('CUSTOM_MEAL_INVITATION_SENT',    'QUOTE',       'orders',       '/restaurant-portal',                        FALSE, FALSE, FALSE),
        ('CUSTOM_MEAL_QUOTE_RECEIVED',     'QUOTE',       'orders',       '/custom',                                   FALSE, FALSE, FALSE),
        ('CUSTOM_MEAL_QUOTE_ACCEPTED',     'QUOTE',       'orders',       '/restaurant-portal',                        FALSE, FALSE, FALSE),
        ('CUSTOM_MEAL_READY',              'QUOTE',       'orders',       '/custom',                                   FALSE, FALSE, FALSE),
        ('PAYMENT_INITIATED',              'PAYMENT',     'payments',     '/payments',                                 FALSE, FALSE, FALSE),
        ('PAYMENT_CONFIRMED',              'PAYMENT',     'payments',     '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('PAYMENT_FAILED',                 'PAYMENT',     'payments',     '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('REFUND_REQUESTED',               'PAYMENT',     'payments',     '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('REFUND_PROCESSED',               'PAYMENT',     'payments',     '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('SETTLEMENT_GENERATED',           'PAYMENT',     'payments',     '/restaurant-portal?tab=money',              FALSE, FALSE, FALSE),
        ('DISPUTE_OPENED',                 'PAYMENT',     'payments',     '/restaurant-portal?tab=money',              FALSE, FALSE, FALSE),
        ('REVIEW_SUBMITTED',               'REVIEW',      'staff',        '/restaurant-portal?tab=more',               TRUE,  FALSE, TRUE),
        ('REVIEW_RESPONSE_PUBLISHED',      'REVIEW',      'orders',       '/orders',                                   TRUE,  FALSE, TRUE),
        ('REVIEW_MODERATED',               'REVIEW',      'staff',        '/notifications',                            FALSE, FALSE, FALSE),
        ('SECURITY_LOGIN_ALERT',           'SECURITY',    'staff',        '/profile',                                  FALSE, TRUE,  FALSE),
        ('SECURITY_PASSWORD_CHANGED',      'SECURITY',    'staff',        '/profile',                                  FALSE, TRUE,  FALSE),
        ('SECURITY_DEVICE_LINKED',         'SECURITY',    'staff',        '/profile',                                  FALSE, TRUE,  FALSE),
        ('PROMOTIONAL_CAMPAIGN',           'PROMOTION',   'promotions',   '/explore',                                  TRUE,  FALSE, TRUE),
        ('SYSTEM_ANNOUNCEMENT',            'SYSTEM',      'staff',        '/notifications',                            TRUE,  FALSE, TRUE),
        ('STAFF_INVITATION',               'STAFF',       'staff',        '/auth/staff-invite',                        FALSE, FALSE, FALSE),
        ('ADMIN_NEW_APPLICATION',          'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_SLA_BREACH',               'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_PAYOUTS_PAUSED',           'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_KITCHEN_OFFLINE',          'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_CASH_LIMIT_REACHED',       'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_RECONCILIATION_MISMATCH',  'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_DAILY_DIGEST',             'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_NOTIFICATION_BACKLOG',     'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_PROMO_BUDGET_80',          'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_FLAG_PAUSED',              'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_SLO_BURN',                 'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_HANDOFF_LOCKED',           'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_FISCAL_RECEIPT_FAILED',    'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ZONE_OPENED',                    'ORDER',       'orders',       '/?area={{area_slug}}',                      FALSE, FALSE, TRUE),
        ('RESTAURANT_OPENED',              'ORDER',       'orders',       '/restaurant/{{restaurant_id}}',             FALSE, FALSE, FALSE)
    ) AS v(event_type, category, android_channel, url_template, user_can_mute, always_deliver, quiet_hours_apply)
    WHERE v.event_type = p_event_type;
$$;

CREATE OR REPLACE FUNCTION public.mlohub_cron_job_definitions()
RETURNS TABLE (
    job_name         TEXT,
    schedule_utc     TEXT,
    command          TEXT,
    label_en         TEXT,
    label_sw         TEXT,
    eat_time_label   TEXT,
    interval_minutes INTEGER,
    needs_vault      BOOLEAN
)
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
    SELECT * FROM (VALUES
        ('auto-cancel-unaccepted-orders', '* * * * *', $cmd$SELECT public.auto_cancel_unaccepted_orders();$cmd$, 'Accept Timeout Auto-Cancel', 'Kufuta oda zisizokubaliwa', 'Every 1 min', 1, FALSE),
        ('check-order-accept-escalation', '* * * * *', $cmd$SELECT public.check_order_accept_escalation_job();$cmd$, 'Order Accept SMS Escalation', 'Tahadhari ya SMS ya kukubali oda', 'Every 1 min', 1, FALSE),
        ('expire-branch-busy-modes', '* * * * *', $cmd$SELECT public.expire_branch_busy_modes();$cmd$, 'Busy Mode Auto-Off', 'Kuzima hali ya shughuli', 'Every 1 min', 1, FALSE),
        ('check-notification-backlog', '* * * * *', $cmd$SELECT public.check_notification_backlog_alert_job();$cmd$, 'Notification Backlog Alert', 'Tahadhari ya mrundikano wa arifa', 'Every 1 min', 1, FALSE),
        ('mlohub_mark_late_orders', '*/2 * * * *', $cmd$SELECT public.mlohub_mark_late_orders();$cmd$, 'Mark Late Orders (Every 2 min)', 'Kagua oda zilizochelewa', 'Every 2 min', 2, FALSE),
        ('mlohub_restaurant_open_alerts', '*/5 * * * *', $cmd$SELECT public.dispatch_restaurant_open_alerts_job();$cmd$, 'Restaurant Open Alerts (Every 5 min)', 'Arifa za mgahawa kufunguliwa (Kila dak 5)', 'Every 5 min', 5, FALSE),
        ('process-notification-outbox', '10 seconds', $cmd$
        SELECT net.http_post(
          url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'PROJECT_URL') || '/functions/v1/process-notification-outbox',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-worker-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
          ),
          body := '{}'::jsonb
        )
        WHERE EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
          AND EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'PROJECT_URL');
      $cmd$, 'Notification Outbox Worker', 'Kutuma arifa na SMS', 'Every 10 s', 1, TRUE),
        ('check-push-receipts', '*/5 * * * *', $cmd$
        SELECT net.http_post(
          url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'PROJECT_URL') || '/functions/v1/check-push-receipts',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-worker-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
          ),
          body := '{}'::jsonb
        )
        WHERE EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
          AND EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'PROJECT_URL');
      $cmd$, 'Expo Push Receipts Check', 'Uhakiki wa risiti za push', 'Every 5 min', 5, TRUE),
        ('mlohub-daily-owner-summary', '0 18 * * *', $cmd$SELECT public.dispatch_daily_owner_summaries();$cmd$, 'Daily Owner Summary (21:00 EAT)', 'Muhtasari wa siku (21:00 EAT)', '21:00 EAT', 1440, FALSE),
        ('mlohub-pilot-daily-digest', '0 18 * * *', $cmd$SELECT public.dispatch_pilot_daily_digest_job();$cmd$, 'Pilot Daily Digest (21:00 EAT)', 'Muhtasari wa Majaribio (21:00 EAT)', '21:00 EAT', 1440, FALSE),
        ('mlohub-new-restaurant-milestones', '0 6 * * *', $cmd$SELECT public.send_new_restaurant_milestone_pushes(NOW());$cmd$, 'New Restaurant Milestones (09:00 EAT)', 'Hatua za migahawa mipya (09:00 EAT)', '09:00 EAT', 1440, FALSE),
        ('mlohub_daily_money_reconciliation_0600_eat', '0 3 * * *', $cmd$SELECT public.run_daily_money_reconciliation_job();$cmd$, 'Daily Reconciliation (06:00 EAT)', 'Uhakiki wa fedha (06:00 EAT)', '06:00 EAT', 1440, FALSE),
        ('mlohub_daily_merchant_settlements_0700_eat', '0 4 * * *', $cmd$SELECT public.run_daily_merchant_settlements_job();$cmd$, 'Daily Settlements (07:00 EAT)', 'Malipo ya migahawa (07:00 EAT)', '07:00 EAT', 1440, FALSE),
        ('mlohub_nightly_restaurant_health', '30 0 * * *', $cmd$SELECT public.run_nightly_restaurant_health_job();$cmd$, 'Nightly Health Score (03:30 EAT)', 'Alama ya afya (03:30 EAT)', '03:30 EAT', 1440, FALSE),
        ('mlohub_nightly_data_retention', '30 23 * * *', $cmd$SELECT public.run_data_retention_cleanup();$cmd$, 'Nightly Data Retention (02:30 EAT)', 'Usafishaji wa data (02:30 EAT)', '02:30 EAT', 1440, FALSE),
        ('cleanup-notification-data', '30 0 * * *', $cmd$SELECT public.cleanup_notification_data_job();$cmd$, 'Notification PDPC Retention (03:30 EAT)', 'Usafishaji wa taarifa za PDPC (03:30 EAT)', '03:30 EAT', 1440, FALSE),
        ('mlohub_cron_history_cleanup', '15 0 * * *', $cmd$DELETE FROM cron.job_run_details WHERE end_time < now() - INTERVAL '14 days';$cmd$, 'Cron History Cleanup (03:15 EAT)', 'Usafishaji wa kumbukumbu za cron (03:15 EAT)', '03:15 EAT', 1440, FALSE),
        ('mlohub_monthly_commission_invoices', '0 0 1 * *', $cmd$SELECT public.generate_monthly_commission_invoices_job();$cmd$, 'Monthly Commission Invoices (1st 03:00 EAT)', 'Ankara za kamisheni za mwezi (tarehe 1)', '1st 03:00 EAT', 43200, FALSE),
        ('mlohub_daily_stamp_expiry', '45 0 * * *', $cmd$SELECT public.expire_inactive_stamp_cards_job();$cmd$, 'Loyalty Stamp 90d Expiry (03:45 EAT)', 'Kuisha kwa stempu za uaminifu (03:45 EAT)', '03:45 EAT', 1440, FALSE),
        ('mlohub_daily_promo_reconciliation_0615_eat', '15 3 * * *', $cmd$SELECT public.run_daily_promo_reconciliation_job();$cmd$, 'Daily Promo Reconciliation (06:15 EAT)', 'Uhakiki wa ofa za kila siku (06:15 EAT)', '06:15 EAT', 1440, FALSE),
        ('mlohub_process_referral_rewards', '*/15 * * * *', $cmd$SELECT public.process_referral_rewards_job();$cmd$, 'Referral Rewards (Every 15 min)', 'Zawadi za Rufaa (Kila dakika 15)', 'Every 15 min', 15, FALSE),
        ('mlohub_purge_analytics_events_180d', '0 1 * * *', $cmd$SELECT public.purge_old_analytics_events_job();$cmd$, 'Analytics 180d Retention (04:00 EAT)', 'Usafishaji wa takwimu (04:00 EAT)', '04:00 EAT', 1440, FALSE),
        ('mlohub_feature_flag_guardrails', '*/10 * * * *', $cmd$SELECT public.check_feature_flag_guardrails_job();$cmd$, 'Feature Flag Guardrails (Every 10 min)', 'Walinzi wa bendera (Kila dakika 10)', 'Every 10 min', 10, FALSE),
        ('mlohub_slo_burn_alerts', '*/5 * * * *', $cmd$SELECT public.check_slo_burn_alerts_job();$cmd$, 'SLO Burn Alerts (Every 5 min)', 'Tahadhari za SLO (Kila dakika 5)', 'Every 5 min', 5, FALSE),
        ('mlohub_p10_3_pdpc_retention', '15 1 * * *', $cmd$SELECT public.run_p10_3_pdpc_retention_job();$cmd$, 'PDPC Retention (OTP 30d / Guest 2y / Analytics 13m)', 'Uhifadhi wa PDPC (OTP 30d / Oda 2y / Takwimu 13m)', '04:15 EAT', 1440, FALSE)
    ) AS defs(job_name, schedule_utc, command, label_en, label_sw, eat_time_label, interval_minutes, needs_vault);
$$;

SELECT public.ensure_mlohub_cron_jobs();

CREATE OR REPLACE FUNCTION public._finalize_account_anonymization_internal(p_uid UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_old_phone TEXT;
    v_anon_email TEXT;
    v_orders_kept INTEGER := 0;
BEGIN
    IF p_uid IS NULL THEN
        RAISE EXCEPTION '400 Bad Request: User ID required.';
    END IF;

    SELECT phone INTO v_old_phone FROM public.profiles WHERE id = p_uid;
    v_anon_email := 'deleted_' || substr(replace(p_uid::TEXT, '-', ''), 1, 12) || '@anonymized.mlohub.local';

    PERFORM set_config('app.privacy_anonymize_bypass', '1', TRUE);

    UPDATE public.profiles
    SET full_name = 'Deleted User',
        email = v_anon_email,
        phone = NULL,
        location = NULL,
        delivery_address = NULL,
        neighborhood = NULL,
        company_or_group = NULL,
        avatar_url = NULL,
        status = 'DELETED',
        anonymized_at = v_now,
        updated_at = v_now
    WHERE id = p_uid;

    DELETE FROM public.customer_saved_addresses WHERE customer_id = p_uid;
    DELETE FROM public.customer_payment_numbers WHERE customer_id = p_uid;
    DELETE FROM public.customer_favorite_dishes WHERE customer_id = p_uid;
    DELETE FROM public.customer_favorite_restaurants WHERE customer_id = p_uid;
    DELETE FROM public.restaurant_open_alerts WHERE customer_id = p_uid;
    UPDATE public.zone_interest_requests
    SET user_id = NULL,
        contact_phone = NULL,
        contact_email = NULL
    WHERE user_id = p_uid;
    DELETE FROM public.web_push_subscriptions WHERE user_id = p_uid;
    DELETE FROM public.push_device_tokens WHERE user_id = p_uid;
    DELETE FROM public.push_tokens WHERE user_id = p_uid;
    DELETE FROM public.push_devices WHERE user_id = p_uid;

    IF v_old_phone IS NOT NULL AND to_regclass('public.otp_verifications') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.otp_verifications WHERE phone = $1' USING v_old_phone;
    END IF;

    UPDATE public.orders
    SET delivery_address = CASE WHEN delivery_address IS NOT NULL THEN '[anonymized]' ELSE NULL END,
        special_instructions = NULL,
        customer_phone = NULL,
        updated_at = v_now
    WHERE user_id = p_uid;

    GET DIAGNOSTICS v_orders_kept = ROW_COUNT;

    UPDATE public.payments
    SET phone_number = 'REDACTED',
        updated_at = v_now
    WHERE user_id = p_uid;

    UPDATE public.support_tickets
    SET contact_info = NULL
    WHERE user_id = p_uid;

    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        p_uid::TEXT,
        'Self-Service User',
        'ACCOUNT_ANONYMIZED',
        'USER_ACCOUNT',
        p_uid::TEXT,
        jsonb_build_object('orders_retained_anonymized', v_orders_kept, 'anonymized_at', v_now),
        v_now
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'status', 'DELETED',
        'anonymized_at', v_now,
        'orders_retained', v_orders_kept
    );
END;
$$;

REVOKE ALL ON FUNCTION public._finalize_account_anonymization_internal(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._finalize_account_anonymization_internal(UUID) TO service_role;
