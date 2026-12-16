-- ============================================================================
-- P6-0 Migration 2: Canonical notification routing, 10s outbox claim,
-- payment/order/reservation enriched triggers, bilingual templates, and crons
-- ============================================================================

-- 1. Single canonical routing table function covering every notification_event_type_enum value
CREATE OR REPLACE FUNCTION public._notification_route(p_event_type TEXT)
RETURNS TABLE (
    category TEXT,
    android_channel TEXT,
    url_template TEXT,
    user_can_mute BOOLEAN
)
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT v.category, v.android_channel, v.url_template, v.user_can_mute
    FROM (VALUES
        ('ORDER_CREATED',                  'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE),
        ('ORDER_ACCEPTED',                 'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE),
        ('ORDER_PREPARING',                'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE),
        ('ORDER_READY',                    'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE),
        ('ORDER_OUT_FOR_DELIVERY',         'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE),
        ('ORDER_COMPLETED',                'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE),
        ('ORDER_CANCELLED',                'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE),
        ('ORDER_REJECTED',                 'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE),
        ('ORDER_DELAYED',                  'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE),
        ('ORDER_ISSUE_RESPONDED',          'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE),
        ('ORDER_REMINDER',                 'RESTAURANT',  'kitchen',      '/restaurant-portal?order={{order_number}}', FALSE),
        ('ORDER_REMINDER_REPLY',           'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE),
        ('RESTAURANT_NEW_PAID_ORDER',      'RESTAURANT',  'kitchen',      '/restaurant-portal?order={{order_number}}', FALSE),
        ('RESTAURANT_PAYMENT_CAPTURED',    'PAYMENT',     'payments',     '/restaurant-portal?tab=money',              FALSE),
        ('BRANCH_AUTO_PAUSED',             'RESTAURANT',  'kitchen',      '/restaurant-portal',                        FALSE),
        ('KITCHEN_OFFLINE',                'RESTAURANT',  'kitchen',      '/restaurant-portal',                        FALSE),
        ('FIRST_PAID_ORDER_RECEIVED',      'RESTAURANT',  'kitchen',      '/restaurant-portal',                        TRUE),
        ('NEW_RESTAURANT_MILESTONE',       'RESTAURANT',  'kitchen',      '/restaurant-portal',                        TRUE),
        ('APPLICATION_SUBMITTED',          'RESTAURANT',  'staff',        '/partner/application',                      FALSE),
        ('APPLICATION_APPROVED',           'RESTAURANT',  'staff',        '/restaurant-portal',                        FALSE),
        ('APPLICATION_CHANGES_REQUESTED',  'RESTAURANT',  'staff',        '/partner/application',                      FALSE),
        ('APPLICATION_REJECTED',           'RESTAURANT',  'staff',        '/partner/application',                      FALSE),
        ('RESERVATION_CREATED',            'RESERVATION', 'reservations', '/bookings',                                 FALSE),
        ('RESERVATION_APPROVAL_REQUIRED',  'RESTAURANT',  'reservations', '/restaurant-portal?tab=more',               FALSE),
        ('RESERVATION_AWAITING_DEPOSIT',   'RESERVATION', 'reservations', '/bookings',                                 FALSE),
        ('RESERVATION_CONFIRMED',          'RESERVATION', 'reservations', '/bookings',                                 FALSE),
        ('RESERVATION_REMINDER',           'RESERVATION', 'reservations', '/bookings',                                 FALSE),
        ('RESERVATION_SEATED',             'RESERVATION', 'reservations', '/bookings',                                 FALSE),
        ('RESERVATION_COMPLETED',          'RESERVATION', 'reservations', '/bookings',                                 FALSE),
        ('RESERVATION_CANCELLED',          'RESERVATION', 'reservations', '/bookings',                                 FALSE),
        ('RESERVATION_REJECTED',           'RESERVATION', 'reservations', '/bookings',                                 FALSE),
        ('RESERVATION_NO_SHOW',            'RESERVATION', 'reservations', '/bookings',                                 FALSE),
        ('CUSTOM_MEAL_CREATED',            'QUOTE',       'orders',       '/custom',                                   FALSE),
        ('CUSTOM_MEAL_INVITATION_SENT',    'QUOTE',       'orders',       '/restaurant-portal',                        FALSE),
        ('CUSTOM_MEAL_QUOTE_RECEIVED',     'QUOTE',       'orders',       '/custom',                                   FALSE),
        ('CUSTOM_MEAL_QUOTE_ACCEPTED',     'QUOTE',       'orders',       '/restaurant-portal',                        FALSE),
        ('CUSTOM_MEAL_READY',              'QUOTE',       'orders',       '/custom',                                   FALSE),
        ('PAYMENT_INITIATED',              'PAYMENT',     'payments',     '/payments',                                 FALSE),
        ('PAYMENT_CONFIRMED',              'PAYMENT',     'payments',     '/o/{{order_number}}',                       FALSE),
        ('PAYMENT_FAILED',                 'PAYMENT',     'payments',     '/o/{{order_number}}',                       FALSE),
        ('REFUND_REQUESTED',               'PAYMENT',     'payments',     '/o/{{order_number}}',                       FALSE),
        ('REFUND_PROCESSED',               'PAYMENT',     'payments',     '/o/{{order_number}}',                       FALSE),
        ('SETTLEMENT_GENERATED',           'PAYMENT',     'payments',     '/restaurant-portal?tab=money',              FALSE),
        ('DISPUTE_OPENED',                 'PAYMENT',     'payments',     '/restaurant-portal?tab=money',              FALSE),
        ('REVIEW_SUBMITTED',               'REVIEW',      'staff',        '/restaurant-portal?tab=more',               TRUE),
        ('REVIEW_RESPONSE_PUBLISHED',      'REVIEW',      'orders',       '/orders',                                   TRUE),
        ('REVIEW_MODERATED',               'REVIEW',      'staff',        '/notifications',                            FALSE),
        ('SECURITY_LOGIN_ALERT',           'SECURITY',    'staff',        '/profile',                                  FALSE),
        ('SECURITY_PASSWORD_CHANGED',      'SECURITY',    'staff',        '/profile',                                  FALSE),
        ('SECURITY_DEVICE_LINKED',         'SECURITY',    'staff',        '/profile',                                  FALSE),
        ('PROMOTIONAL_CAMPAIGN',           'PROMOTION',   'promotions',   '/explore',                                  TRUE),
        ('SYSTEM_ANNOUNCEMENT',            'SYSTEM',      'staff',        '/notifications',                            TRUE),
        ('STAFF_INVITATION',               'STAFF',       'staff',        '/auth/staff-invite',                        FALSE),
        ('ADMIN_NEW_APPLICATION',          'STAFF',       'staff',        '/admin',                                    TRUE),
        ('ADMIN_SLA_BREACH',               'STAFF',       'staff',        '/admin',                                    TRUE),
        ('ADMIN_PAYOUTS_PAUSED',           'STAFF',       'staff',        '/admin',                                    TRUE),
        ('ADMIN_KITCHEN_OFFLINE',          'STAFF',       'staff',        '/admin',                                    TRUE),
        ('ADMIN_CASH_LIMIT_REACHED',       'STAFF',       'staff',        '/admin',                                    TRUE),
        ('ADMIN_RECONCILIATION_MISMATCH',  'STAFF',       'staff',        '/admin',                                    TRUE),
        ('ADMIN_DAILY_DIGEST',             'STAFF',       'staff',        '/admin',                                    TRUE)
    ) AS v(event_type, category, android_channel, url_template, user_can_mute)
    WHERE v.event_type = p_event_type;
$$;

CREATE OR REPLACE FUNCTION public.get_notification_route(p_event_type TEXT)
RETURNS TABLE (
    category TEXT,
    android_channel TEXT,
    url_template TEXT,
    user_can_mute BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT category, android_channel, url_template, user_can_mute
    FROM public._notification_route(p_event_type);
$$;

REVOKE ALL ON FUNCTION public.get_notification_route(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_notification_route(TEXT) TO authenticated, service_role;

-- 2. Recreate claim_outbox_events_secure from 20260921000010 (default 100, cap 200)
CREATE OR REPLACE FUNCTION public.claim_outbox_events_secure(
    p_worker_id VARCHAR(80),
    p_batch_size INTEGER DEFAULT 100,
    p_lease_seconds INTEGER DEFAULT 60
)
RETURNS SETOF public.notification_event_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := timezone('utc'::text, now());
    v_batch INTEGER := GREATEST(1, LEAST(COALESCE(p_batch_size, 100), 200));
    v_lease TIMESTAMPTZ := v_now + (p_lease_seconds || ' seconds')::INTERVAL;
BEGIN
    RETURN QUERY
    WITH candidate_events AS (
        SELECT id
        FROM public.notification_event_outbox
        WHERE processing_status IN ('PENDING', 'PROCESSING', 'FAILED')
          AND (lease_until IS NULL OR lease_until < v_now)
          AND (next_retry_at IS NULL OR next_retry_at <= v_now)
          AND retry_count < max_retries
        ORDER BY priority DESC, created_at ASC
        LIMIT v_batch
        FOR UPDATE SKIP LOCKED
    )
    UPDATE public.notification_event_outbox o
    SET processing_status = 'PROCESSING',
        worker_id = p_worker_id,
        claimed_at = v_now,
        lease_until = v_lease
    FROM candidate_events c
    WHERE o.id = c.id
    RETURNING o.*;
END;
$$;

-- 3. Recreate trg_emit_order_notification_event from 20261130000003
--    Diff: enrich payload with restaurant_name, branch_name, ready_time_eat, promised_time_eat (server-formatted EAT HH24:MI).
--    No EXCEPTION wrapper: outbox insert stays atomic with the order status change.
CREATE OR REPLACE FUNCTION public.trg_emit_order_notification_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_evt notification_event_type_enum;
    v_is_new_paid BOOLEAN := FALSE;
    v_rest_name TEXT := 'MloHub';
    v_branch_name TEXT := '';
    v_ready_eat TEXT := '--:--';
    v_promised_eat TEXT := '--:--';
BEGIN
    IF NEW.payment_status = 'SUCCESS' AND (TG_OP = 'INSERT' OR OLD.payment_status IS DISTINCT FROM 'SUCCESS') THEN
        v_is_new_paid := TRUE;
    END IF;

    IF TG_OP = 'INSERT' THEN
        v_evt := 'ORDER_CREATED';
    ELSIF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status THEN
        CASE NEW.status
            WHEN 'ACCEPTED' THEN v_evt := 'ORDER_ACCEPTED';
            WHEN 'PREPARING' THEN v_evt := 'ORDER_PREPARING';
            WHEN 'READY' THEN v_evt := 'ORDER_READY';
            WHEN 'OUT_FOR_DELIVERY' THEN v_evt := 'ORDER_OUT_FOR_DELIVERY';
            WHEN 'COMPLETED' THEN v_evt := 'ORDER_COMPLETED';
            WHEN 'CANCELLED' THEN
                IF NEW.cancellation_source = 'RESTAURANT' AND OLD.status = 'PENDING' THEN
                    v_evt := 'ORDER_REJECTED';
                ELSE
                    v_evt := 'ORDER_CANCELLED';
                END IF;
            ELSE v_evt := NULL;
        END CASE;
    END IF;

    IF v_evt IS NOT NULL OR v_is_new_paid THEN
        SELECT COALESCE(r.name, 'MloHub') INTO v_rest_name
        FROM public.restaurants r
        WHERE r.id = NEW.restaurant_id;
        v_rest_name := COALESCE(v_rest_name, 'MloHub');

        IF NEW.branch_id IS NOT NULL THEN
            SELECT COALESCE(rb.name, '') INTO v_branch_name
            FROM public.restaurant_branches rb
            WHERE rb.id = NEW.branch_id;
        END IF;

        IF NEW.estimated_ready_at IS NOT NULL THEN
            v_ready_eat := to_char(NEW.estimated_ready_at AT TIME ZONE 'Africa/Dar_es_Salaam', 'HH24:MI');
        END IF;
        IF NEW.promised_at IS NOT NULL THEN
            v_promised_eat := to_char(NEW.promised_at AT TIME ZONE 'Africa/Dar_es_Salaam', 'HH24:MI');
        END IF;
    END IF;

    IF v_evt IS NOT NULL THEN
        PERFORM public.emit_notification_event(
            p_event_type := v_evt,
            p_aggregate_type := 'ORDER',
            p_aggregate_id := NEW.id,
            p_payload := jsonb_build_object(
                'order_id', NEW.id,
                'order_number', NEW.order_number,
                'user_id', NEW.user_id,
                'restaurant_id', NEW.restaurant_id,
                'restaurant_name', v_rest_name,
                'branch_name', COALESCE(v_branch_name, ''),
                'status', NEW.status,
                'cancellation_source', NEW.cancellation_source,
                'cancellation_reason', NEW.cancellation_reason,
                'total_tzs', NEW.total_tzs,
                'estimated_ready_at', NEW.estimated_ready_at,
                'promised_at', NEW.promised_at,
                'ready_time_eat', v_ready_eat,
                'promised_time_eat', v_promised_eat
            ),
            p_priority := CASE WHEN v_evt IN ('ORDER_CREATED', 'ORDER_READY', 'ORDER_CANCELLED', 'ORDER_OUT_FOR_DELIVERY', 'ORDER_REJECTED') THEN 'HIGH'::notification_priority_enum ELSE 'NORMAL'::notification_priority_enum END,
            p_communication_class := 'TRANSACTIONAL'::communication_class_enum
        );
    END IF;

    IF v_is_new_paid THEN
        PERFORM public.emit_notification_event(
            p_event_type := 'RESTAURANT_NEW_PAID_ORDER'::notification_event_type_enum,
            p_aggregate_type := 'ORDER',
            p_aggregate_id := NEW.id,
            p_payload := jsonb_build_object(
                'order_id', NEW.id,
                'order_number', NEW.order_number,
                'restaurant_id', NEW.restaurant_id,
                'restaurant_name', v_rest_name,
                'branch_id', NEW.branch_id,
                'branch_name', COALESCE(v_branch_name, ''),
                'total_tzs', NEW.total_tzs,
                'ready_time_eat', v_ready_eat,
                'promised_time_eat', v_promised_eat
            ),
            p_priority := 'HIGH'::notification_priority_enum,
            p_communication_class := 'TRANSACTIONAL'::communication_class_enum
        );
    END IF;

    RETURN NEW;
END;
$$;

-- 4. Recreate trg_emit_reservation_notification_event from 20260918000005
--    Diff: include restaurant_name + handle AWAITING_DEPOSIT, EXPIRED, PAYMENT_REVIEW_REQUIRED on UPDATE.
CREATE OR REPLACE FUNCTION public.trg_emit_reservation_notification_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_evt notification_event_type_enum;
    v_rest_name TEXT := 'MloHub';
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.status = 'PENDING_RESTAURANT_APPROVAL' THEN
            v_evt := 'RESERVATION_APPROVAL_REQUIRED';
        ELSIF NEW.status = 'AWAITING_DEPOSIT' THEN
            v_evt := 'RESERVATION_AWAITING_DEPOSIT';
        ELSIF NEW.status = 'CONFIRMED' THEN
            v_evt := 'RESERVATION_CONFIRMED';
        ELSE
            v_evt := 'RESERVATION_CREATED';
        END IF;
    ELSIF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status THEN
        CASE NEW.status
            WHEN 'PENDING_RESTAURANT_APPROVAL' THEN v_evt := 'RESERVATION_APPROVAL_REQUIRED';
            WHEN 'PAYMENT_REVIEW_REQUIRED' THEN v_evt := 'RESERVATION_APPROVAL_REQUIRED';
            WHEN 'AWAITING_DEPOSIT' THEN v_evt := 'RESERVATION_AWAITING_DEPOSIT';
            WHEN 'CONFIRMED' THEN v_evt := 'RESERVATION_CONFIRMED';
            WHEN 'SEATED' THEN v_evt := 'RESERVATION_SEATED';
            WHEN 'COMPLETED' THEN v_evt := 'RESERVATION_COMPLETED';
            WHEN 'CANCELLED' THEN v_evt := 'RESERVATION_CANCELLED';
            WHEN 'EXPIRED' THEN v_evt := 'RESERVATION_CANCELLED';
            WHEN 'REJECTED' THEN v_evt := 'RESERVATION_REJECTED';
            WHEN 'NO_SHOW' THEN v_evt := 'RESERVATION_NO_SHOW';
            ELSE v_evt := NULL;
        END CASE;
    END IF;

    IF v_evt IS NOT NULL THEN
        SELECT COALESCE(r.name, 'MloHub') INTO v_rest_name
        FROM public.restaurants r
        WHERE r.id = NEW.restaurant_id;
        v_rest_name := COALESCE(v_rest_name, 'MloHub');

        PERFORM public.emit_notification_event(
            p_event_type := v_evt,
            p_aggregate_type := 'RESERVATION',
            p_aggregate_id := NEW.id,
            p_payload := jsonb_build_object(
                'reservation_id', NEW.id,
                'user_id', NEW.user_id,
                'restaurant_id', NEW.restaurant_id,
                'restaurant_name', v_rest_name,
                'party_size', NEW.party_size,
                'reservation_date', NEW.reservation_date,
                'reservation_time', NEW.reservation_time,
                'status', NEW.status
            ),
            p_priority := 'HIGH'::notification_priority_enum,
            p_communication_class := 'TRANSACTIONAL'::communication_class_enum
        );
    END IF;

    RETURN NEW;
END;
$$;

-- 5. Non-blocking payment status trigger (FAILED/EXPIRED -> PAYMENT_FAILED, SUCCESS -> PAYMENT_CONFIRMED, CANCELLED -> nothing)
CREATE OR REPLACE FUNCTION public.trg_emit_payment_notification_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_evt public.notification_event_type_enum;
    v_prio public.notification_priority_enum;
    v_order_num TEXT := '';
BEGIN
    IF OLD.status IS NOT DISTINCT FROM NEW.status THEN
        RETURN NEW;
    END IF;

    IF NEW.status IN ('FAILED'::public.payment_status_enum, 'EXPIRED'::public.payment_status_enum) THEN
        v_evt := 'PAYMENT_FAILED'::public.notification_event_type_enum;
        v_prio := 'HIGH'::public.notification_priority_enum;
    ELSIF NEW.status = 'SUCCESS'::public.payment_status_enum THEN
        v_evt := 'PAYMENT_CONFIRMED'::public.notification_event_type_enum;
        v_prio := CASE WHEN NEW.payment_method = 'CASH'::public.payment_method_enum THEN 'LOW'::public.notification_priority_enum ELSE 'NORMAL'::public.notification_priority_enum END;
    ELSE
        RETURN NEW;
    END IF;

    BEGIN
        IF NEW.order_id IS NOT NULL THEN
            SELECT COALESCE(order_number, '') INTO v_order_num
            FROM public.orders
            WHERE id = NEW.order_id;
        END IF;

        PERFORM public.emit_notification_event(
            p_event_type := v_evt,
            p_aggregate_type := 'PAYMENT',
            p_aggregate_id := NEW.id,
            p_payload := jsonb_build_object(
                'payment_id', NEW.id,
                'order_id', NEW.order_id,
                'order_number', COALESCE(v_order_num, ''),
                'user_id', NEW.user_id,
                'amount_tzs', NEW.amount_tzs,
                'status', NEW.status::TEXT,
                'payment_method', NEW.payment_method::TEXT
            ),
            p_idempotency_key := 'payment:' || NEW.id || ':' || NEW.status::TEXT,
            p_priority := v_prio,
            p_communication_class := 'TRANSACTIONAL'::public.communication_class_enum
        );
    EXCEPTION WHEN OTHERS THEN
        -- Non-blocking: payment state change must never fail due to notification emit
        RAISE WARNING 'trg_emit_payment_notification_event failed: %', SQLERRM;
    END;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payments_notification_event ON public.payments;
CREATE TRIGGER trg_payments_notification_event
    AFTER UPDATE OF status ON public.payments
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_emit_payment_notification_event();

-- 6. Recreate resolve_event_recipients from 20261216000015
--    Diff: add PAYMENT_CONFIRMED / PAYMENT_FAILED, RESERVATION_* (customer vs restaurant OWNER/MANAGER), REVIEW_MODERATED, SECURITY_*.
CREATE OR REPLACE FUNCTION public.resolve_event_recipients(
    p_event_type VARCHAR(50),
    p_aggregate_type VARCHAR(50),
    p_aggregate_id VARCHAR(80),
    p_payload JSONB
)
RETURNS TABLE (
    recipient_user_id UUID,
    recipient_role VARCHAR(50),
    preferred_language VARCHAR(10)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_order RECORD;
    v_res RECORD;
    v_pay RECORD;
    v_applicant UUID;
    v_rest_id VARCHAR(80);
    v_perms TEXT[];
    v_target_uid UUID;
BEGIN
    IF p_event_type LIKE 'ADMIN\_%' ESCAPE '\' THEN
        v_perms := public._staff_alert_permissions(p_event_type);
        v_target_uid := NULLIF(trim(COALESCE(p_payload->>'target_user_id', '')), '')::UUID;
        IF array_length(v_perms, 1) IS NOT NULL THEN
            RETURN QUERY
            SELECT DISTINCT p.id, p.role::VARCHAR(50), COALESCE(p.language, 'sw')::VARCHAR(10)
            FROM public.profiles p
            LEFT JOIN public.staff_notification_preferences sp
              ON sp.user_id = p.id AND sp.event_type = p_event_type
            WHERE p.status = 'ACTIVE'
              AND (v_target_uid IS NULL OR p.id = v_target_uid)
              AND COALESCE(sp.push_enabled, TRUE) = TRUE
              AND EXISTS (
                  SELECT 1 FROM unnest(v_perms) perm
                  WHERE public._admin_user_has_permission(p.id, perm)
              );
        END IF;
        RETURN;
    END IF;

    IF p_event_type IN ('PAYMENT_CONFIRMED', 'PAYMENT_FAILED') THEN
        v_target_uid := NULLIF(trim(COALESCE(p_payload->>'user_id', '')), '')::UUID;
        IF v_target_uid IS NULL THEN
            SELECT p.user_id INTO v_pay FROM public.payments p WHERE p.id = p_aggregate_id;
            v_target_uid := v_pay.user_id;
        END IF;
        IF v_target_uid IS NOT NULL THEN
            RETURN QUERY
            SELECT pr.id, 'CUSTOMER'::VARCHAR(50), COALESCE(pr.language, 'sw')::VARCHAR(10)
            FROM public.profiles pr
            WHERE pr.id = v_target_uid;
        END IF;
        RETURN;
    END IF;

    IF p_event_type LIKE 'RESERVATION\_%' ESCAPE '\' THEN
        SELECT r.id, r.user_id, r.restaurant_id INTO v_res
        FROM public.reservations r
        WHERE r.id = p_aggregate_id;

        IF p_event_type = 'RESERVATION_APPROVAL_REQUIRED' THEN
            v_rest_id := COALESCE(v_res.restaurant_id, NULLIF(trim(COALESCE(p_payload->>'restaurant_id', '')), ''));
            IF v_rest_id IS NOT NULL THEN
                RETURN QUERY
                SELECT DISTINCT rm.user_id, rm.role::VARCHAR(50), COALESCE(pr.language, 'sw')::VARCHAR(10)
                FROM public.restaurant_members rm
                JOIN public.profiles pr ON pr.id = rm.user_id
                WHERE rm.restaurant_id = v_rest_id
                  AND rm.role IN ('OWNER', 'MANAGER')
                  AND rm.is_active = TRUE
                  AND rm.status = 'ACTIVE';
            END IF;
        ELSE
            v_target_uid := COALESCE(v_res.user_id, NULLIF(trim(COALESCE(p_payload->>'user_id', '')), '')::UUID);
            IF v_target_uid IS NOT NULL THEN
                RETURN QUERY
                SELECT pr.id, 'CUSTOMER'::VARCHAR(50), COALESCE(pr.language, 'sw')::VARCHAR(10)
                FROM public.profiles pr
                WHERE pr.id = v_target_uid;
            END IF;
        END IF;
        RETURN;
    END IF;

    IF p_event_type IN ('REVIEW_MODERATED', 'SECURITY_LOGIN_ALERT', 'SECURITY_PASSWORD_CHANGED', 'SECURITY_DEVICE_LINKED') THEN
        v_target_uid := NULLIF(trim(COALESCE(p_payload->>'user_id', '')), '')::UUID;
        IF v_target_uid IS NOT NULL THEN
            RETURN QUERY
            SELECT pr.id, 'CUSTOMER'::VARCHAR(50), COALESCE(pr.language, 'sw')::VARCHAR(10)
            FROM public.profiles pr
            WHERE pr.id = v_target_uid;
        END IF;
        RETURN;
    END IF;

    IF p_event_type = 'KITCHEN_OFFLINE' THEN
        v_rest_id := NULLIF(trim(COALESCE(p_payload->>'restaurant_id', '')), '');
        IF v_rest_id IS NULL AND p_aggregate_type = 'BRANCH' AND p_aggregate_id ~* '^[0-9a-f-]{36}$' THEN
            SELECT rb.restaurant_id INTO v_rest_id
            FROM public.restaurant_branches rb
            WHERE rb.id = p_aggregate_id::UUID;
        END IF;

        IF v_rest_id IS NOT NULL THEN
            RETURN QUERY
            SELECT DISTINCT rm.user_id, rm.role::VARCHAR(50), COALESCE(p.language, 'sw')::VARCHAR(10)
            FROM public.restaurant_members rm
            JOIN public.profiles p ON p.id = rm.user_id
            WHERE rm.restaurant_id = v_rest_id
              AND rm.role IN ('OWNER', 'MANAGER')
              AND rm.is_active = TRUE
              AND rm.status = 'ACTIVE';
        END IF;
        RETURN;
    END IF;

    IF p_event_type IN (
        'APPLICATION_SUBMITTED',
        'APPLICATION_APPROVED',
        'APPLICATION_CHANGES_REQUESTED',
        'APPLICATION_REJECTED'
    ) THEN
        v_applicant := NULLIF(p_payload->>'applicant_user_id', '')::UUID;
        IF v_applicant IS NULL THEN
            SELECT a.applicant_user_id INTO v_applicant
            FROM public.restaurant_applications a
            WHERE a.id = p_aggregate_id;
        END IF;
        IF v_applicant IS NOT NULL THEN
            RETURN QUERY
            SELECT p.id, 'APPLICANT'::VARCHAR(50), COALESCE(p.language, 'sw')::VARCHAR(10)
            FROM public.profiles p
            WHERE p.id = v_applicant;
        END IF;
        RETURN;
    END IF;

    SELECT o.id, o.user_id AS customer_id, o.restaurant_id
    INTO v_order
    FROM public.orders o
    WHERE o.id = p_aggregate_id;

    IF v_order.id IS NOT NULL THEN
        IF p_event_type IN (
            'ORDER_CREATED', 'ORDER_PAID', 'ORDER_CONFIRMED',
            'ORDER_ACCEPTED', 'ORDER_PREPARING', 'ORDER_READY',
            'ORDER_OUT_FOR_DELIVERY', 'ORDER_COMPLETED',
            'ORDER_CANCELLED', 'ORDER_REJECTED', 'ORDER_DELAYED',
            'ORDER_AUTO_CANCELLED_NO_ACCEPT', 'REFUND_REQUESTED',
            'REFUND_APPROVED', 'REFUND_PROCESSED'
        ) THEN
            RETURN QUERY
            SELECT p.id, 'CUSTOMER'::VARCHAR(50), COALESCE(p.language, 'sw')::VARCHAR(10)
            FROM public.profiles p
            WHERE p.id = v_order.customer_id;
        END IF;

        IF p_event_type IN ('ORDER_CREATED', 'ORDER_PAID', 'ORDER_CANCELLED', 'ORDER_AUTO_CANCELLED_NO_ACCEPT', 'ORDER_ISSUE_REPORTED', 'RESTAURANT_NEW_PAID_ORDER') THEN
            RETURN QUERY
            SELECT DISTINCT rm.user_id, rm.role::VARCHAR(50), COALESCE(p.language, 'sw')::VARCHAR(10)
            FROM public.restaurant_members rm
            JOIN public.profiles p ON p.id = rm.user_id
            WHERE rm.restaurant_id = v_order.restaurant_id
              AND rm.is_active = TRUE
              AND rm.status = 'ACTIVE';
        END IF;
    END IF;
END;
$$;

-- 7. Bilingual templates (IN_APP + PUSH for emitted app events; PUSH-only for ADMIN_*)
INSERT INTO public.notification_templates (event_type, channel, locale, title_template, body_template, allowlisted_keys, is_active)
VALUES
    -- ORDER_CANCELLED timeout variant (replaces hardcoded NOT_ACCEPTED_IN_TIME branch)
    ('ORDER_CANCELLED_NOT_ACCEPTED_IN_TIME', 'IN_APP', 'en', 'Order #{{order_number}} cancelled', 'The restaurant did not confirm in time. Your TZS {{total_tzs}} is being refunded.', ARRAY['order_number','total_tzs'], TRUE),
    ('ORDER_CANCELLED_NOT_ACCEPTED_IN_TIME', 'IN_APP', 'sw', 'Oda #{{order_number}} imefutwa', 'Mgahawa haukuthibitisha kwa wakati. TZS {{total_tzs}} yako inarejeshwa.', ARRAY['order_number','total_tzs'], TRUE),
    ('ORDER_CANCELLED_NOT_ACCEPTED_IN_TIME', 'PUSH',   'en', 'Order #{{order_number}} cancelled', 'The restaurant did not confirm in time. Your TZS {{total_tzs}} is being refunded.', ARRAY['order_number','total_tzs'], TRUE),
    ('ORDER_CANCELLED_NOT_ACCEPTED_IN_TIME', 'PUSH',   'sw', 'Oda #{{order_number}} imefutwa', 'Mgahawa haukuthibitisha kwa wakati. TZS {{total_tzs}} yako inarejeshwa.', ARRAY['order_number','total_tzs'], TRUE),

    -- ORDER_READY with restaurant_name and ready_time_eat
    ('ORDER_READY', 'IN_APP', 'en', '{{restaurant_name}}: your order is ready, {{ready_time_eat}}', 'Order #{{order_number}} is packed and ready.', ARRAY['restaurant_name','ready_time_eat','order_number'], TRUE),
    ('ORDER_READY', 'IN_APP', 'sw', '{{restaurant_name}}: oda yako iko tayari, {{ready_time_eat}}', 'Oda #{{order_number}} imefungwa na iko tayari.', ARRAY['restaurant_name','ready_time_eat','order_number'], TRUE),
    ('ORDER_READY', 'PUSH',   'en', '{{restaurant_name}}: your order is ready, {{ready_time_eat}}', 'Order #{{order_number}} is packed and ready.', ARRAY['restaurant_name','ready_time_eat','order_number'], TRUE),
    ('ORDER_READY', 'PUSH',   'sw', '{{restaurant_name}}: oda yako iko tayari, {{ready_time_eat}}', 'Oda #{{order_number}} imefungwa na iko tayari.', ARRAY['restaurant_name','ready_time_eat','order_number'], TRUE),

    -- ORDER_ACCEPTED, ORDER_PREPARING, ORDER_COMPLETED, ORDER_CANCELLED (PUSH en + sw)
    ('ORDER_ACCEPTED',  'PUSH', 'en', '{{restaurant_name}} accepted your order', 'Order #{{order_number}} is confirmed and will be prepared shortly.', ARRAY['restaurant_name','order_number'], TRUE),
    ('ORDER_ACCEPTED',  'PUSH', 'sw', '{{restaurant_name}} imekubali oda yako', 'Oda #{{order_number}} imethibitishwa na itaandaliwa hivi punde.', ARRAY['restaurant_name','order_number'], TRUE),
    ('ORDER_PREPARING', 'PUSH', 'en', '{{restaurant_name}} is preparing your order', 'Order #{{order_number}} is in the kitchen.', ARRAY['restaurant_name','order_number'], TRUE),
    ('ORDER_PREPARING', 'PUSH', 'sw', '{{restaurant_name}} inaandaa oda yako', 'Oda #{{order_number}} iko jikoni.', ARRAY['restaurant_name','order_number'], TRUE),
    ('ORDER_COMPLETED', 'PUSH', 'en', 'Enjoy your meal from {{restaurant_name}}', 'Order #{{order_number}} is complete. Tap to rate it.', ARRAY['restaurant_name','order_number'], TRUE),
    ('ORDER_COMPLETED', 'PUSH', 'sw', 'Furahia mlo wako kutoka {{restaurant_name}}', 'Oda #{{order_number}} imekamilika. Gusa kuipa tathmini.', ARRAY['restaurant_name','order_number'], TRUE),
    ('ORDER_CANCELLED', 'PUSH', 'en', 'Order #{{order_number}} cancelled', '{{restaurant_name}} order was cancelled. Tap for details.', ARRAY['order_number','restaurant_name'], TRUE),
    ('ORDER_CANCELLED', 'PUSH', 'sw', 'Oda #{{order_number}} imeghairiwa', 'Oda ya {{restaurant_name}} imeghairiwa. Gusa kuona maelezo.', ARRAY['order_number','restaurant_name'], TRUE),

    -- RESTAURANT_NEW_PAID_ORDER
    ('RESTAURANT_NEW_PAID_ORDER', 'IN_APP', 'en', 'New paid order #{{order_number}}', 'TZS {{total_tzs}} order waiting for acceptance.', ARRAY['order_number','total_tzs'], TRUE),
    ('RESTAURANT_NEW_PAID_ORDER', 'IN_APP', 'sw', 'Oda mpya iliyolipwa #{{order_number}}', 'Oda ya TZS {{total_tzs}} inasubiri kukubaliwa.', ARRAY['order_number','total_tzs'], TRUE),
    ('RESTAURANT_NEW_PAID_ORDER', 'PUSH',   'en', 'New paid order #{{order_number}}', 'TZS {{total_tzs}} order waiting for acceptance.', ARRAY['order_number','total_tzs'], TRUE),
    ('RESTAURANT_NEW_PAID_ORDER', 'PUSH',   'sw', 'Oda mpya iliyolipwa #{{order_number}}', 'Oda ya TZS {{total_tzs}} inasubiri kukubaliwa.', ARRAY['order_number','total_tzs'], TRUE),

    -- PAYMENT_CONFIRMED & PAYMENT_FAILED
    ('PAYMENT_CONFIRMED', 'IN_APP', 'en', 'Payment confirmed', 'Your payment of TZS {{amount_tzs}} for order #{{order_number}} succeeded.', ARRAY['amount_tzs','order_number'], TRUE),
    ('PAYMENT_CONFIRMED', 'IN_APP', 'sw', 'Malipo yamethibitishwa', 'Malipo yako ya TZS {{amount_tzs}} kwa oda #{{order_number}} yamefanikiwa.', ARRAY['amount_tzs','order_number'], TRUE),
    ('PAYMENT_CONFIRMED', 'PUSH',   'en', 'Payment confirmed', 'Your payment of TZS {{amount_tzs}} for order #{{order_number}} succeeded.', ARRAY['amount_tzs','order_number'], TRUE),
    ('PAYMENT_CONFIRMED', 'PUSH',   'sw', 'Malipo yamethibitishwa', 'Malipo yako ya TZS {{amount_tzs}} kwa oda #{{order_number}} yamefanikiwa.', ARRAY['amount_tzs','order_number'], TRUE),
    ('PAYMENT_FAILED',    'IN_APP', 'en', 'Payment failed', 'Your payment of TZS {{amount_tzs}} did not complete. Please try again.', ARRAY['amount_tzs'], TRUE),
    ('PAYMENT_FAILED',    'IN_APP', 'sw', 'Malipo yameshindikana', 'Malipo yako ya TZS {{amount_tzs}} hayakukamilika. Tafadhali jaribu tena.', ARRAY['amount_tzs'], TRUE),
    ('PAYMENT_FAILED',    'PUSH',   'en', 'Payment failed', 'Your payment of TZS {{amount_tzs}} did not complete. Please try again.', ARRAY['amount_tzs'], TRUE),
    ('PAYMENT_FAILED',    'PUSH',   'sw', 'Malipo yameshindikana', 'Malipo yako ya TZS {{amount_tzs}} hayakukamilika. Tafadhali jaribu tena.', ARRAY['amount_tzs'], TRUE),

    -- RESERVATION_*
    ('RESERVATION_CREATED',           'IN_APP', 'en', 'Booking received at {{restaurant_name}}', 'Table for {{party_size}} on {{reservation_date}} at {{reservation_time}}.', ARRAY['restaurant_name','party_size','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_CREATED',           'IN_APP', 'sw', 'Uhifadhi umepokelewa {{restaurant_name}}', 'Meza ya watu {{party_size}} tarehe {{reservation_date}} saa {{reservation_time}}.', ARRAY['restaurant_name','party_size','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_CREATED',           'PUSH',   'en', 'Booking received at {{restaurant_name}}', 'Table for {{party_size}} on {{reservation_date}} at {{reservation_time}}.', ARRAY['restaurant_name','party_size','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_CREATED',           'PUSH',   'sw', 'Uhifadhi umepokelewa {{restaurant_name}}', 'Meza ya watu {{party_size}} tarehe {{reservation_date}} saa {{reservation_time}}.', ARRAY['restaurant_name','party_size','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_APPROVAL_REQUIRED', 'IN_APP', 'en', 'New booking request', 'Party of {{party_size}} on {{reservation_date}} at {{reservation_time}} awaits approval.', ARRAY['party_size','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_APPROVAL_REQUIRED', 'IN_APP', 'sw', 'Ombi jipya la meza', 'Watu {{party_size}} tarehe {{reservation_date}} saa {{reservation_time}} wanasubiri kibali.', ARRAY['party_size','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_APPROVAL_REQUIRED', 'PUSH',   'en', 'New booking request', 'Party of {{party_size}} on {{reservation_date}} at {{reservation_time}} awaits approval.', ARRAY['party_size','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_APPROVAL_REQUIRED', 'PUSH',   'sw', 'Ombi jipya la meza', 'Watu {{party_size}} tarehe {{reservation_date}} saa {{reservation_time}} wanasubiri kibali.', ARRAY['party_size','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_AWAITING_DEPOSIT',  'IN_APP', 'en', 'Deposit required at {{restaurant_name}}', 'Complete your deposit for {{reservation_date}} at {{reservation_time}}.', ARRAY['restaurant_name','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_AWAITING_DEPOSIT',  'IN_APP', 'sw', 'Amana inahitajika {{restaurant_name}}', 'Kamilisha amana yako ya tarehe {{reservation_date}} saa {{reservation_time}}.', ARRAY['restaurant_name','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_AWAITING_DEPOSIT',  'PUSH',   'en', 'Deposit required at {{restaurant_name}}', 'Complete your deposit for {{reservation_date}} at {{reservation_time}}.', ARRAY['restaurant_name','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_AWAITING_DEPOSIT',  'PUSH',   'sw', 'Amana inahitajika {{restaurant_name}}', 'Kamilisha amana yako ya tarehe {{reservation_date}} saa {{reservation_time}}.', ARRAY['restaurant_name','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_CONFIRMED',         'IN_APP', 'en', 'Booking confirmed at {{restaurant_name}}', 'Confirmed for {{party_size}} on {{reservation_date}} at {{reservation_time}}.', ARRAY['restaurant_name','party_size','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_CONFIRMED',         'IN_APP', 'sw', 'Uhifadhi umethibitishwa {{restaurant_name}}', 'Imethibitishwa kwa watu {{party_size}} tarehe {{reservation_date}} saa {{reservation_time}}.', ARRAY['restaurant_name','party_size','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_CONFIRMED',         'PUSH',   'en', 'Booking confirmed at {{restaurant_name}}', 'Confirmed for {{party_size}} on {{reservation_date}} at {{reservation_time}}.', ARRAY['restaurant_name','party_size','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_CONFIRMED',         'PUSH',   'sw', 'Uhifadhi umethibitishwa {{restaurant_name}}', 'Imethibitishwa kwa watu {{party_size}} tarehe {{reservation_date}} saa {{reservation_time}}.', ARRAY['restaurant_name','party_size','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_REMINDER',          'IN_APP', 'en', 'Upcoming booking at {{restaurant_name}}', 'Reminder: table for {{party_size}} on {{reservation_date}} at {{reservation_time}}.', ARRAY['restaurant_name','party_size','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_REMINDER',          'IN_APP', 'sw', 'Kumbusho la meza {{restaurant_name}}', 'Kumbusho: meza ya watu {{party_size}} tarehe {{reservation_date}} saa {{reservation_time}}.', ARRAY['restaurant_name','party_size','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_REMINDER',          'PUSH',   'en', 'Upcoming booking at {{restaurant_name}}', 'Reminder: table for {{party_size}} on {{reservation_date}} at {{reservation_time}}.', ARRAY['restaurant_name','party_size','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_REMINDER',          'PUSH',   'sw', 'Kumbusho la meza {{restaurant_name}}', 'Kumbusho: meza ya watu {{party_size}} tarehe {{reservation_date}} saa {{reservation_time}}.', ARRAY['restaurant_name','party_size','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_SEATED',            'IN_APP', 'en', 'Seated at {{restaurant_name}}', 'Enjoy your meal!', ARRAY['restaurant_name'], TRUE),
    ('RESERVATION_SEATED',            'IN_APP', 'sw', 'Umepokelewa {{restaurant_name}}', 'Furahia chakula chako!', ARRAY['restaurant_name'], TRUE),
    ('RESERVATION_SEATED',            'PUSH',   'en', 'Seated at {{restaurant_name}}', 'Enjoy your meal!', ARRAY['restaurant_name'], TRUE),
    ('RESERVATION_SEATED',            'PUSH',   'sw', 'Umepokelewa {{restaurant_name}}', 'Furahia chakula chako!', ARRAY['restaurant_name'], TRUE),
    ('RESERVATION_COMPLETED',         'IN_APP', 'en', 'Thanks for dining at {{restaurant_name}}', 'We hope to see you again soon.', ARRAY['restaurant_name'], TRUE),
    ('RESERVATION_COMPLETED',         'IN_APP', 'sw', 'Asante kwa kutembelea {{restaurant_name}}', 'Tunatumai kukuona tena hivi karibuni.', ARRAY['restaurant_name'], TRUE),
    ('RESERVATION_COMPLETED',         'PUSH',   'en', 'Thanks for dining at {{restaurant_name}}', 'We hope to see you again soon.', ARRAY['restaurant_name'], TRUE),
    ('RESERVATION_COMPLETED',         'PUSH',   'sw', 'Asante kwa kutembelea {{restaurant_name}}', 'Tunatumai kukuona tena hivi karibuni.', ARRAY['restaurant_name'], TRUE),
    ('RESERVATION_CANCELLED',         'IN_APP', 'en', 'Booking cancelled at {{restaurant_name}}', 'Your booking for {{reservation_date}} at {{reservation_time}} was cancelled.', ARRAY['restaurant_name','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_CANCELLED',         'IN_APP', 'sw', 'Uhifadhi umefutwa {{restaurant_name}}', 'Uhifadhi wako wa tarehe {{reservation_date}} saa {{reservation_time}} umefutwa.', ARRAY['restaurant_name','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_CANCELLED',         'PUSH',   'en', 'Booking cancelled at {{restaurant_name}}', 'Your booking for {{reservation_date}} at {{reservation_time}} was cancelled.', ARRAY['restaurant_name','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_CANCELLED',         'PUSH',   'sw', 'Uhifadhi umefutwa {{restaurant_name}}', 'Uhifadhi wako wa tarehe {{reservation_date}} saa {{reservation_time}} umefutwa.', ARRAY['restaurant_name','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_REJECTED',          'IN_APP', 'en', 'Booking declined by {{restaurant_name}}', 'The restaurant could not accommodate {{reservation_date}} at {{reservation_time}}.', ARRAY['restaurant_name','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_REJECTED',          'IN_APP', 'sw', 'Uhifadhi umekataliwa na {{restaurant_name}}', 'Mgahawa haukuweza kupokea uhifadhi wa {{reservation_date}} saa {{reservation_time}}.', ARRAY['restaurant_name','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_REJECTED',          'PUSH',   'en', 'Booking declined by {{restaurant_name}}', 'The restaurant could not accommodate {{reservation_date}} at {{reservation_time}}.', ARRAY['restaurant_name','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_REJECTED',          'PUSH',   'sw', 'Uhifadhi umekataliwa na {{restaurant_name}}', 'Mgahawa haukuweza kupokea uhifadhi wa {{reservation_date}} saa {{reservation_time}}.', ARRAY['restaurant_name','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_NO_SHOW',           'IN_APP', 'en', 'Missed booking at {{restaurant_name}}', 'Your booking for {{reservation_date}} at {{reservation_time}} was marked no-show.', ARRAY['restaurant_name','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_NO_SHOW',           'IN_APP', 'sw', 'Hukufika kwenye meza {{restaurant_name}}', 'Uhifadhi wako wa {{reservation_date}} saa {{reservation_time}} uliwekwa hukufika.', ARRAY['restaurant_name','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_NO_SHOW',           'PUSH',   'en', 'Missed booking at {{restaurant_name}}', 'Your booking for {{reservation_date}} at {{reservation_time}} was marked no-show.', ARRAY['restaurant_name','reservation_date','reservation_time'], TRUE),
    ('RESERVATION_NO_SHOW',           'PUSH',   'sw', 'Hukufika kwenye meza {{restaurant_name}}', 'Uhifadhi wako wa {{reservation_date}} saa {{reservation_time}} uliwekwa hukufika.', ARRAY['restaurant_name','reservation_date','reservation_time'], TRUE),

    -- REVIEW_MODERATED & SECURITY_*
    ('REVIEW_MODERATED',          'IN_APP', 'en', 'Review update', 'Your review has been reviewed by MloHub moderation.', ARRAY[]::TEXT[], TRUE),
    ('REVIEW_MODERATED',          'IN_APP', 'sw', 'Taarifa ya maoni', 'Maoni yako yamekaguliwa na usimamizi wa MloHub.', ARRAY[]::TEXT[], TRUE),
    ('REVIEW_MODERATED',          'PUSH',   'en', 'Review update', 'Your review has been reviewed by MloHub moderation.', ARRAY[]::TEXT[], TRUE),
    ('REVIEW_MODERATED',          'PUSH',   'sw', 'Taarifa ya maoni', 'Maoni yako yamekaguliwa na usimamizi wa MloHub.', ARRAY[]::TEXT[], TRUE),
    ('SECURITY_LOGIN_ALERT',      'IN_APP', 'en', 'New sign-in detected', 'A new sign-in to your MloHub account occurred.', ARRAY[]::TEXT[], TRUE),
    ('SECURITY_LOGIN_ALERT',      'IN_APP', 'sw', 'Kuingia kupya kumegunduliwa', 'Akaunti yako ya MloHub imefunguliwa kwenye kifaa kipya.', ARRAY[]::TEXT[], TRUE),
    ('SECURITY_LOGIN_ALERT',      'PUSH',   'en', 'New sign-in detected', 'A new sign-in to your MloHub account occurred.', ARRAY[]::TEXT[], TRUE),
    ('SECURITY_LOGIN_ALERT',      'PUSH',   'sw', 'Kuingia kupya kumegunduliwa', 'Akaunti yako ya MloHub imefunguliwa kwenye kifaa kipya.', ARRAY[]::TEXT[], TRUE),
    ('SECURITY_PASSWORD_CHANGED', 'IN_APP', 'en', 'Password changed', 'Your MloHub password was updated.', ARRAY[]::TEXT[], TRUE),
    ('SECURITY_PASSWORD_CHANGED', 'IN_APP', 'sw', 'Nenosiri limebadilishwa', 'Nenosiri lako la MloHub limebadilishwa.', ARRAY[]::TEXT[], TRUE),
    ('SECURITY_PASSWORD_CHANGED', 'PUSH',   'en', 'Password changed', 'Your MloHub password was updated.', ARRAY[]::TEXT[], TRUE),
    ('SECURITY_PASSWORD_CHANGED', 'PUSH',   'sw', 'Nenosiri limebadilishwa', 'Nenosiri lako la MloHub limebadilishwa.', ARRAY[]::TEXT[], TRUE),
    ('SECURITY_DEVICE_LINKED',    'IN_APP', 'en', 'New device linked', 'A new device was linked to your MloHub account.', ARRAY[]::TEXT[], TRUE),
    ('SECURITY_DEVICE_LINKED',    'IN_APP', 'sw', 'Kifaa kipya kimeunganishwa', 'Kifaa kipya kimeunganishwa na akaunti yako ya MloHub.', ARRAY[]::TEXT[], TRUE),
    ('SECURITY_DEVICE_LINKED',    'PUSH',   'en', 'New device linked', 'A new device was linked to your MloHub account.', ARRAY[]::TEXT[], TRUE),
    ('SECURITY_DEVICE_LINKED',    'PUSH',   'sw', 'Kifaa kipya kimeunganishwa', 'Kifaa kipya kimeunganishwa na akaunti yako ya MloHub.', ARRAY[]::TEXT[], TRUE),

    -- ADMIN_* events: PUSH ONLY (NO IN_APP — _emit_staff_alert_internal already writes notifications row)
    ('ADMIN_NEW_APPLICATION',         'PUSH', 'en', '{{title_en}}', '{{body_en}}', ARRAY['title_en','body_en'], TRUE),
    ('ADMIN_NEW_APPLICATION',         'PUSH', 'sw', '{{title_sw}}', '{{body_sw}}', ARRAY['title_sw','body_sw'], TRUE),
    ('ADMIN_SLA_BREACH',              'PUSH', 'en', '{{title_en}}', '{{body_en}}', ARRAY['title_en','body_en'], TRUE),
    ('ADMIN_SLA_BREACH',              'PUSH', 'sw', '{{title_sw}}', '{{body_sw}}', ARRAY['title_sw','body_sw'], TRUE),
    ('ADMIN_PAYOUTS_PAUSED',          'PUSH', 'en', '{{title_en}}', '{{body_en}}', ARRAY['title_en','body_en'], TRUE),
    ('ADMIN_PAYOUTS_PAUSED',          'PUSH', 'sw', '{{title_sw}}', '{{body_sw}}', ARRAY['title_sw','body_sw'], TRUE),
    ('ADMIN_KITCHEN_OFFLINE',         'PUSH', 'en', '{{title_en}}', '{{body_en}}', ARRAY['title_en','body_en'], TRUE),
    ('ADMIN_KITCHEN_OFFLINE',         'PUSH', 'sw', '{{title_sw}}', '{{body_sw}}', ARRAY['title_sw','body_sw'], TRUE),
    ('ADMIN_CASH_LIMIT_REACHED',      'PUSH', 'en', '{{title_en}}', '{{body_en}}', ARRAY['title_en','body_en'], TRUE),
    ('ADMIN_CASH_LIMIT_REACHED',      'PUSH', 'sw', '{{title_sw}}', '{{body_sw}}', ARRAY['title_sw','body_sw'], TRUE),
    ('ADMIN_RECONCILIATION_MISMATCH', 'PUSH', 'en', '{{title_en}}', '{{body_en}}', ARRAY['title_en','body_en'], TRUE),
    ('ADMIN_RECONCILIATION_MISMATCH', 'PUSH', 'sw', '{{title_sw}}', '{{body_sw}}', ARRAY['title_sw','body_sw'], TRUE),
    ('ADMIN_DAILY_DIGEST',            'PUSH', 'en', '{{title_en}}', '{{body_en}}', ARRAY['title_en','body_en'], TRUE),
    ('ADMIN_DAILY_DIGEST',            'PUSH', 'sw', '{{title_sw}}', '{{body_sw}}', ARRAY['title_sw','body_sw'], TRUE)
ON CONFLICT (event_type, channel, locale) DO UPDATE SET
    title_template = EXCLUDED.title_template,
    body_template = EXCLUDED.body_template,
    allowlisted_keys = EXCLUDED.allowlisted_keys,
    is_active = TRUE;

-- Ensure ADMIN_* has zero IN_APP templates
DELETE FROM public.notification_templates
WHERE event_type LIKE 'ADMIN\_%' ESCAPE '\' AND channel = 'IN_APP';

-- 8. Recreate mlohub_cron_job_definitions from 20261214000017
--    Diff: process-notification-outbox -> '10 seconds' (keep interval_minutes = 1, label 'Every 10 s' / 'Kila sekunde 10')
--          and add check-push-receipts ('*/5 * * * *', interval_minutes = 5).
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
        ('expire-branch-busy-modes', '* * * * *', $cmd$SELECT public.expire_branch_busy_modes();$cmd$, 'Busy Mode Auto-Off', 'Kuzima hali ya shughuli', 'Every 1 min', 1, FALSE),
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
        ('mlohub-new-restaurant-milestones', '0 6 * * *', $cmd$SELECT public.send_new_restaurant_milestone_pushes(NOW());$cmd$, 'New Restaurant Milestones (09:00 EAT)', 'Hatua za migahawa mipya (09:00 EAT)', '09:00 EAT', 1440, FALSE),
        ('mlohub_daily_money_reconciliation_0600_eat', '0 3 * * *', $cmd$SELECT public.run_daily_money_reconciliation_job();$cmd$, 'Daily Reconciliation (06:00 EAT)', 'Uhakiki wa fedha (06:00 EAT)', '06:00 EAT', 1440, FALSE),
        ('mlohub_daily_merchant_settlements_0700_eat', '0 4 * * *', $cmd$SELECT public.run_daily_merchant_settlements_job();$cmd$, 'Daily Settlements (07:00 EAT)', 'Malipo ya migahawa (07:00 EAT)', '07:00 EAT', 1440, FALSE),
        ('mlohub_nightly_restaurant_health', '30 0 * * *', $cmd$SELECT public.run_nightly_restaurant_health_job();$cmd$, 'Nightly Health Score (03:30 EAT)', 'Alama ya afya (03:30 EAT)', '03:30 EAT', 1440, FALSE),
        ('mlohub_nightly_data_retention', '30 23 * * *', $cmd$SELECT public.run_data_retention_cleanup();$cmd$, 'Nightly Data Retention (02:30 EAT)', 'Usafishaji wa data (02:30 EAT)', '02:30 EAT', 1440, FALSE),
        ('mlohub_cron_history_cleanup', '15 0 * * *', $cmd$DELETE FROM cron.job_run_details WHERE end_time < now() - INTERVAL '14 days';$cmd$, 'Cron History Cleanup (03:15 EAT)', 'Usafishaji wa kumbukumbu za cron (03:15 EAT)', '03:15 EAT', 1440, FALSE),
        ('mlohub_monthly_commission_invoices', '0 0 1 * *', $cmd$SELECT public.generate_monthly_commission_invoices_job();$cmd$, 'Monthly Commission Invoices (1st 03:00 EAT)', 'Ankara za kamisheni za mwezi (tarehe 1)', '1st 03:00 EAT', 43200, FALSE)
    ) AS defs(job_name, schedule_utc, command, label_en, label_sw, eat_time_label, interval_minutes, needs_vault);
$$;

-- 9. Recreate ensure_mlohub_cron_jobs from 20261212000002 (diff: include pg_cron_version in return JSONB)
CREATE OR REPLACE FUNCTION public.ensure_mlohub_cron_jobs()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_pg_cron BOOLEAN := FALSE;
    v_pg_cron_ver TEXT := NULL;
    v_pg_net BOOLEAN := FALSE;
    v_has_project_url BOOLEAN := FALSE;
    v_has_worker_secret BOOLEAN := FALSE;
    v_def RECORD;
    v_existing RECORD;
    v_scheduled INTEGER := 0;
    v_expected INTEGER := 0;
    v_missing JSONB := '[]'::jsonb;
BEGIN
    SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
           AND to_regclass('cron.job') IS NOT NULL
    INTO v_pg_cron;

    SELECT extversion INTO v_pg_cron_ver FROM pg_extension WHERE extname = 'pg_cron';

    SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net')
    INTO v_pg_net;

    BEGIN
        IF to_regclass('vault.secrets') IS NOT NULL THEN
            SELECT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'PROJECT_URL')
            INTO v_has_project_url;

            SELECT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'NOTIFICATION_WORKER_SECRET')
            INTO v_has_worker_secret;
        END IF;
    EXCEPTION WHEN OTHERS THEN
        v_has_project_url := FALSE;
        v_has_worker_secret := FALSE;
    END;

    SELECT COUNT(*)::INTEGER INTO v_expected FROM public.mlohub_cron_job_definitions();

    IF v_pg_cron THEN
        FOR v_def IN SELECT * FROM public.mlohub_cron_job_definitions() LOOP
            FOR v_existing IN
                SELECT j.jobid
                FROM cron.job j
                WHERE j.jobname = v_def.job_name
            LOOP
                PERFORM cron.unschedule(v_existing.jobid);
            END LOOP;

            PERFORM cron.schedule(v_def.job_name, v_def.schedule_utc, v_def.command);
        END LOOP;

        SELECT COUNT(*)::INTEGER
        INTO v_scheduled
        FROM public.mlohub_cron_job_definitions() d
        WHERE EXISTS (
            SELECT 1 FROM cron.job j WHERE j.jobname = d.job_name
        );

        SELECT COALESCE(jsonb_agg(d.job_name ORDER BY d.job_name), '[]'::jsonb)
        INTO v_missing
        FROM public.mlohub_cron_job_definitions() d
        WHERE NOT EXISTS (
            SELECT 1 FROM cron.job j WHERE j.jobname = d.job_name
        );
    ELSE
        SELECT COALESCE(jsonb_agg(d.job_name ORDER BY d.job_name), '[]'::jsonb)
        INTO v_missing
        FROM public.mlohub_cron_job_definitions() d;
    END IF;

    RETURN jsonb_build_object(
        'pg_cron', v_pg_cron,
        'pg_cron_version', v_pg_cron_ver,
        'pg_net', v_pg_net,
        'vault', jsonb_build_object(
            'PROJECT_URL', v_has_project_url,
            'NOTIFICATION_WORKER_SECRET', v_has_worker_secret
        ),
        'scheduled', v_scheduled,
        'expected', v_expected,
        'missing', v_missing
    );
END;
$$;

SELECT public.ensure_mlohub_cron_jobs();
