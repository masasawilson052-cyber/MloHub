-- ============================================================================
-- P6-2: Notification Preferences, Quiet Hours, Marketing Consent,
--       Route Delivery Flags, and Customer 360 Visibility
-- ============================================================================

-- 1. Extend _notification_route & get_notification_route with always_deliver and quiet_hours_apply
DROP FUNCTION IF EXISTS public.get_notification_route(TEXT);
DROP FUNCTION IF EXISTS public._notification_route(TEXT);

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
        ('ORDER_COMPLETED',                'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_CANCELLED',                'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_REJECTED',                 'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_DELAYED',                  'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_ISSUE_RESPONDED',          'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_REMINDER',                 'RESTAURANT',  'kitchen',      '/restaurant-portal?order={{order_number}}', FALSE, TRUE,  FALSE),
        ('ORDER_REMINDER_REPLY',           'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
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
        ('ADMIN_DAILY_DIGEST',             'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE)
    ) AS v(event_type, category, android_channel, url_template, user_can_mute, always_deliver, quiet_hours_apply)
    WHERE v.event_type = p_event_type;
$$;

CREATE OR REPLACE FUNCTION public.get_notification_route(p_event_type TEXT)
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
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT r.category, r.android_channel, r.url_template, r.user_can_mute, r.always_deliver, r.quiet_hours_apply
    FROM public._notification_route(p_event_type) r;
$$;

REVOKE ALL ON FUNCTION public.get_notification_route(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_notification_route(TEXT) TO anon, authenticated, service_role;

-- 2. Migrate legacy notification_preferences categories (conflict-safe)
DELETE FROM public.notification_preferences np
WHERE np.category = 'CUSTOM_MEAL'
  AND EXISTS (
      SELECT 1 FROM public.notification_preferences np2
      WHERE np2.user_id = np.user_id AND np2.channel = np.channel AND np2.category = 'QUOTE'
  );
UPDATE public.notification_preferences SET category = 'QUOTE' WHERE category = 'CUSTOM_MEAL';

DELETE FROM public.notification_preferences np
WHERE np.category = 'SUGGESTION'
  AND EXISTS (
      SELECT 1 FROM public.notification_preferences np2
      WHERE np2.user_id = np.user_id AND np2.channel = np.channel AND np2.category = 'PROMOTION'
  );
UPDATE public.notification_preferences SET category = 'PROMOTION' WHERE category = 'SUGGESTION';

-- 3. Index for due QUEUED push deliveries (quiet hours deferral)
CREATE INDEX IF NOT EXISTS idx_deliveries_queued_due
    ON public.notification_deliveries(next_attempt_at)
    WHERE status = 'QUEUED';

-- 4. Single authoritative delivery rule (service_role only)
CREATE OR REPLACE FUNCTION public._should_deliver(
    p_user_id UUID,
    p_channel TEXT,
    p_event_type TEXT,
    p_class TEXT,
    p_now TIMESTAMPTZ DEFAULT now()
)
RETURNS TABLE (
    deliver BOOLEAN,
    reason TEXT,
    deliver_after TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_channel TEXT := UPPER(COALESCE(p_channel, ''));
    v_chan_enum public.notification_channel_enum;
    v_route RECORD;
    v_master_enabled BOOLEAN;
    v_cat_enabled BOOLEAN;
    v_consented BOOLEAN;
    v_qh RECORD;
    v_tz TEXT;
    v_start TIME;
    v_end TIME;
    v_local_ts TIMESTAMP;
    v_local_time TIME;
    v_local_date DATE;
    v_in_quiet BOOLEAN := FALSE;
    v_deliver_after TIMESTAMPTZ;
BEGIN
    SELECT r.category, r.user_can_mute, r.always_deliver, r.quiet_hours_apply
    INTO v_route
    FROM public._notification_route(p_event_type) r;

    IF NOT FOUND THEN
        v_route := ROW('SYSTEM'::TEXT, TRUE, FALSE, TRUE);
    END IF;

    -- 1) IN_APP always delivers so the bell stays complete
    IF v_channel = 'IN_APP' THEN
        RETURN QUERY SELECT TRUE, 'IN_APP_ALWAYS'::TEXT, NULL::TIMESTAMPTZ;
        RETURN;
    END IF;

    -- 2) Critical security & restaurant operations events ignore master and category switches
    IF COALESCE(v_route.always_deliver, FALSE) THEN
        RETURN QUERY SELECT TRUE, 'ALWAYS_DELIVER'::TEXT, NULL::TIMESTAMPTZ;
        RETURN;
    END IF;

    BEGIN
        v_chan_enum := v_channel::public.notification_channel_enum;
    EXCEPTION WHEN invalid_text_representation THEN
        RETURN QUERY SELECT FALSE, 'INVALID_CHANNEL'::TEXT, NULL::TIMESTAMPTZ;
        RETURN;
    END;

    -- 3) Channel master off (category = 'ALL')
    SELECT np.enabled
    INTO v_master_enabled
    FROM public.notification_preferences np
    WHERE np.user_id = p_user_id
      AND np.channel = v_chan_enum
      AND np.category = 'ALL'
    LIMIT 1;

    IF v_master_enabled IS FALSE THEN
        RETURN QUERY SELECT FALSE, 'MASTER_OFF'::TEXT, NULL::TIMESTAMPTZ;
        RETURN;
    END IF;

    -- 4) Category off (only where user_can_mute = TRUE; locked categories ignore legacy rows)
    IF COALESCE(v_route.user_can_mute, TRUE) THEN
        SELECT np.enabled
        INTO v_cat_enabled
        FROM public.notification_preferences np
        WHERE np.user_id = p_user_id
          AND np.channel = v_chan_enum
          AND np.category = v_route.category
        LIMIT 1;

        IF v_cat_enabled IS FALSE THEN
            RETURN QUERY SELECT FALSE, 'CATEGORY_OFF'::TEXT, NULL::TIMESTAMPTZ;
            RETURN;
        END IF;
    END IF;

    -- 5) Marketing consent required for MARKETING class or PROMOTION category
    IF UPPER(COALESCE(p_class, '')) = 'MARKETING' OR v_route.category = 'PROMOTION' THEN
        SELECT mc.consented
        INTO v_consented
        FROM public.marketing_consents mc
        WHERE mc.user_id = p_user_id
          AND mc.channel = v_chan_enum
        LIMIT 1;

        IF v_consented IS DISTINCT FROM TRUE THEN
            RETURN QUERY SELECT FALSE, 'NO_MARKETING_CONSENT'::TEXT, NULL::TIMESTAMPTZ;
            RETURN;
        END IF;
    END IF;

    -- 6) Quiet hours (only where quiet_hours_apply = TRUE; defers delivery instead of dropping)
    IF COALESCE(v_route.quiet_hours_apply, FALSE) THEN
        SELECT np.quiet_hours_enabled,
               np.quiet_hours_start,
               np.quiet_hours_end,
               np.quiet_hours_timezone
        INTO v_qh
        FROM public.notification_preferences np
        WHERE np.user_id = p_user_id
          AND np.channel = v_chan_enum
          AND np.quiet_hours_enabled = TRUE
        ORDER BY CASE WHEN np.category = 'ALL' THEN 0 ELSE 1 END
        LIMIT 1;

        IF FOUND THEN
            v_tz := COALESCE(NULLIF(TRIM(v_qh.quiet_hours_timezone), ''), 'Africa/Dar_es_Salaam');
            v_start := COALESCE(v_qh.quiet_hours_start, '22:00:00'::TIME);
            v_end := COALESCE(v_qh.quiet_hours_end, '07:00:00'::TIME);
            v_local_ts := COALESCE(p_now, now()) AT TIME ZONE v_tz;
            v_local_time := v_local_ts::TIME;
            v_local_date := v_local_ts::DATE;

            IF v_start > v_end THEN
                -- Overnight window (e.g. 22:00 -> 07:00)
                IF v_local_time >= v_start THEN
                    v_in_quiet := TRUE;
                    v_deliver_after := ((v_local_date + 1) + v_end) AT TIME ZONE v_tz;
                ELSIF v_local_time < v_end THEN
                    v_in_quiet := TRUE;
                    v_deliver_after := (v_local_date + v_end) AT TIME ZONE v_tz;
                END IF;
            ELSIF v_start < v_end THEN
                -- Same-day window (e.g. 13:00 -> 15:00)
                IF v_local_time >= v_start AND v_local_time < v_end THEN
                    v_in_quiet := TRUE;
                    v_deliver_after := (v_local_date + v_end) AT TIME ZONE v_tz;
                END IF;
            END IF;

            IF v_in_quiet THEN
                RETURN QUERY SELECT FALSE, 'QUIET_HOURS'::TEXT, v_deliver_after;
                RETURN;
            END IF;
        END IF;
    END IF;

    RETURN QUERY SELECT TRUE, 'OK'::TEXT, NULL::TIMESTAMPTZ;
END;
$$;

REVOKE ALL ON FUNCTION public._should_deliver(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._should_deliver(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ) TO service_role;

-- 5. Batch evaluator for the outbox worker (service_role only)
CREATE OR REPLACE FUNCTION public._evaluate_outbox_deliveries(
    p_checks JSONB,
    p_now TIMESTAMPTZ DEFAULT now()
)
RETURNS TABLE (
    user_id UUID,
    channel TEXT,
    event_type TEXT,
    deliver BOOLEAN,
    reason TEXT,
    deliver_after TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT x.user_id, x.channel, x.event_type, s.deliver, s.reason, s.deliver_after
    FROM jsonb_to_recordset(COALESCE(p_checks, '[]'::jsonb)) AS x(
        user_id UUID,
        channel TEXT,
        event_type TEXT,
        communication_class TEXT
    )
    CROSS JOIN LATERAL public._should_deliver(x.user_id, x.channel, x.event_type, x.communication_class, p_now) s;
$$;

REVOKE ALL ON FUNCTION public._evaluate_outbox_deliveries(JSONB, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._evaluate_outbox_deliveries(JSONB, TIMESTAMPTZ) TO service_role;

-- 6. Recreate get_admin_customer_360 byte-for-byte from 20261216000013 + notification switches & last 10 deliveries
CREATE OR REPLACE FUNCTION public.get_admin_customer_360(
    p_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_prof RECORD;
    v_orders JSONB;
    v_payments JSONB;
    v_refunds JSONB;
    v_cases JSONB;
    v_incidents JSONB;
    v_notes JSONB;
    v_devices_cnt INTEGER := 0;
    v_notif_prefs JSONB;
    v_marketing_consents JSONB;
    v_notif_deliveries JSONB;
BEGIN
    PERFORM public.require_admin_permission_aal2('support.view');

    SELECT id, full_name, phone, email, status, is_phone_verified, cash_blocked_until, created_at
    INTO v_prof
    FROM public.profiles
    WHERE id = p_user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Customer % not found.', p_user_id;
    END IF;

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_orders
    FROM (
        SELECT o.id, o.order_number, o.restaurant_id, r.name AS restaurant_name,
               o.status::TEXT AS status, o.payment_method::TEXT AS payment_method,
               o.payment_status::TEXT AS payment_status, o.total_tzs, o.created_at
        FROM public.orders o
        LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
        WHERE o.user_id = p_user_id
        ORDER BY o.created_at DESC
        LIMIT 30
    ) t;

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_payments
    FROM (
        SELECT p.id, p.order_id, p.amount_tzs, p.provider, p.status::TEXT AS status,
               pr.receipt_number, p.created_at
        FROM public.payments p
        LEFT JOIN public.payment_receipts pr ON pr.payment_id = p.id
        WHERE p.user_id = p_user_id
        ORDER BY p.created_at DESC
        LIMIT 30
    ) t;

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_refunds
    FROM (
        SELECT rr.id, rr.order_id, rr.requested_amount_tzs, rr.approved_amount_tzs,
               rr.reason_code, rr.status::TEXT AS status, rr.requested_at
        FROM public.refund_requests rr
        WHERE rr.customer_user_id = p_user_id
        ORDER BY rr.requested_at DESC
        LIMIT 20
    ) t;

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_cases
    FROM (
        SELECT sc.id, sc.case_number, sc.source, sc.subject, sc.status, sc.created_at
        FROM public.support_cases sc
        WHERE sc.requester_user_id = p_user_id
        ORDER BY sc.created_at DESC
        LIMIT 20
    ) t;

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_incidents
    FROM (
        SELECT cci.id, cci.order_id, cci.reason_code, cci.admin_waived, cci.reported_at
        FROM public.customer_cash_incidents cci
        WHERE cci.customer_user_id = p_user_id
        ORDER BY cci.reported_at DESC
        LIMIT 20
    ) t;

    SELECT COUNT(DISTINCT pd.device_fingerprint)::INTEGER INTO v_devices_cnt
    FROM public.push_devices pd
    WHERE pd.user_id = p_user_id;

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_notes
    FROM (
        SELECT n.id, n.note, n.created_at, COALESCE(ap.full_name, 'Staff') AS author_name
        FROM public.admin_internal_notes n
        LEFT JOIN public.profiles ap ON ap.id = n.author_user_id
        WHERE n.target_type = 'CUSTOMER' AND n.target_id = p_user_id::TEXT
        ORDER BY n.created_at DESC
        LIMIT 30
    ) t;

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_notif_prefs
    FROM (
        SELECT np.channel::TEXT AS channel, np.category, np.enabled,
               np.quiet_hours_enabled, np.quiet_hours_start, np.quiet_hours_end,
               np.quiet_hours_timezone, np.updated_at
        FROM public.notification_preferences np
        WHERE np.user_id = p_user_id
        ORDER BY np.channel, np.category
    ) t;

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_marketing_consents
    FROM (
        SELECT mc.channel::TEXT AS channel, mc.consented, mc.consent_policy_version,
               mc.consented_at, mc.withdrawn_at
        FROM public.marketing_consents mc
        WHERE mc.user_id = p_user_id
        ORDER BY mc.channel
    ) t;

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_notif_deliveries
    FROM (
        SELECT nd.id, nd.channel::TEXT AS channel, nd.status::TEXT AS status,
               nd.error_code AS reason, nd.created_at
        FROM public.notification_deliveries nd
        WHERE nd.user_id = p_user_id
        ORDER BY nd.created_at DESC
        LIMIT 10
    ) t;

    RETURN jsonb_build_object(
        'profile', jsonb_build_object(
            'id', v_prof.id,
            'full_name', v_prof.full_name,
            'masked_phone', public._mask_phone(v_prof.phone),
            'masked_email', public._mask_email(v_prof.email),
            'status', v_prof.status,
            'is_phone_verified', COALESCE(v_prof.is_phone_verified, FALSE),
            'cash_blocked_until', v_prof.cash_blocked_until,
            'created_at', v_prof.created_at
        ),
        'orders', v_orders,
        'payments', v_payments,
        'refunds', v_refunds,
        'support_cases', v_cases,
        'cash_incidents', v_incidents,
        'devices_count', v_devices_cnt,
        'internal_notes', v_notes,
        'notification_preferences', v_notif_prefs,
        'marketing_consents', v_marketing_consents,
        'notification_deliveries', v_notif_deliveries
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_customer_360(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_customer_360(UUID) TO authenticated, service_role;
