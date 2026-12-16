-- ============================================================================
-- P5-3: KITCHEN_OFFLINE templates, resolve_event_recipients branch,
--       and detect_offline_kitchens_job enum-safe role comparison
-- ============================================================================

-- 1. Notification templates (IN_APP & PUSH in EN/SW)
INSERT INTO public.notification_templates (
    event_type, channel, locale, title_template, body_template, allowlisted_keys, is_active, version
) VALUES
    (
        'KITCHEN_OFFLINE', 'IN_APP', 'en',
        'Kitchen offline: {{restaurant_name}}',
        '{{branch_name}} has {{waiting_orders}} order(s) waiting and no heartbeat for 3+ min. Open MloHub Partner.',
        ARRAY['restaurant_name', 'branch_name', 'waiting_orders'],
        TRUE, 1
    ),
    (
        'KITCHEN_OFFLINE', 'IN_APP', 'sw',
        'Jiko halijibu: {{restaurant_name}}',
        '{{branch_name}} lina oda {{waiting_orders}} zinazosubiri bila mawasiliano kwa dakika 3+. Fungua MloHub Partner.',
        ARRAY['restaurant_name', 'branch_name', 'waiting_orders'],
        TRUE, 1
    ),
    (
        'KITCHEN_OFFLINE', 'PUSH', 'en',
        'Kitchen offline: {{restaurant_name}}',
        '{{branch_name}} has {{waiting_orders}} waiting order(s). Open MloHub Partner now.',
        ARRAY['restaurant_name', 'branch_name', 'waiting_orders'],
        TRUE, 1
    ),
    (
        'KITCHEN_OFFLINE', 'PUSH', 'sw',
        'Jiko halijibu: {{restaurant_name}}',
        '{{branch_name}} lina oda {{waiting_orders}} zinazosubiri. Fungua MloHub Partner sasa.',
        ARRAY['restaurant_name', 'branch_name', 'waiting_orders'],
        TRUE, 1
    )
ON CONFLICT (event_type, channel, locale) DO UPDATE SET
    title_template = EXCLUDED.title_template,
    body_template = EXCLUDED.body_template,
    is_active = TRUE;

-- 2. Recreate resolve_event_recipients from 20261202000013 (adds KITCHEN_OFFLINE branch)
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
    v_applicant UUID;
    v_rest_id VARCHAR(80);
BEGIN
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

    SELECT o.id, o.customer_id, o.restaurant_id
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

        IF p_event_type IN ('ORDER_CREATED', 'ORDER_PAID', 'ORDER_CANCELLED', 'ORDER_AUTO_CANCELLED_NO_ACCEPT', 'ORDER_ISSUE_REPORTED') THEN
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

-- 3. Recreate detect_offline_kitchens_job from 20261216000009:
--    - Compare user_role_enum directly (arp.role = p.role OR arp.role = ANY(p.roles))
--    - Queue event_type 'KITCHEN_OFFLINE' with restaurant_id in payload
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

        IF EXISTS (SELECT 1 FROM public.kitchen_offline_alerts WHERE id = v_alert_id AND staff_notified_at IS NULL) THEN
            v_opened := v_opened + 1;
            UPDATE public.kitchen_offline_alerts SET staff_notified_at = v_now WHERE id = v_alert_id;

            FOR v_staff IN
                SELECT DISTINCT p.id AS user_id
                FROM public.profiles p
                JOIN public.admin_role_permissions arp
                  ON arp.permission = 'ops.view'
                 AND (arp.role = p.role OR arp.role = ANY(p.roles))
                WHERE p.status = 'ACTIVE'
            LOOP
                INSERT INTO public.notifications (
                    user_id, type, category, title_en, title_sw, message_en, message_sw, restaurant_id, is_read, created_at
                ) VALUES (
                    v_staff.user_id,
                    'KITCHEN_OFFLINE',
                    'SYSTEM'::public.notification_category_enum,
                    'Kitchen offline: ' || v_rec.restaurant_name,
                    'Jiko halijibu: ' || v_rec.restaurant_name,
                    v_rec.branch_name || ' has ' || v_rec.waiting_cnt || ' order(s) waiting and no heartbeat for 3+ min.',
                    v_rec.branch_name || ' lina oda ' || v_rec.waiting_cnt || ' zinazosubiri bila mawasiliano kwa dakika 3+.',
                    v_rec.restaurant_id,
                    FALSE,
                    v_now
                );
            END LOOP;
        END IF;

        IF v_rec.owner_id IS NOT NULL THEN
            IF EXISTS (
                SELECT 1 FROM public.kitchen_offline_alerts
                WHERE id = v_alert_id
                  AND (owner_sms_sent_at IS NULL OR owner_sms_sent_at < v_now - INTERVAL '30 minutes')
            ) THEN
                v_dedupe := 'kitchen_offline_sms:' || v_rec.branch_id::TEXT || ':' || v_sms_bucket::TEXT;
                SELECT phone INTO v_owner FROM public.profiles WHERE id = v_rec.owner_id;
                IF COALESCE(NULLIF(trim(v_owner.phone), ''), NULLIF(trim(v_rec.contact_phone), '')) IS NOT NULL THEN
                    INSERT INTO public.notification_event_outbox (
                        event_type, aggregate_type, aggregate_id, payload, idempotency_key,
                        priority, communication_class, processing_status, created_at
                    ) VALUES (
                        'KITCHEN_OFFLINE'::public.notification_event_type_enum,
                        'BRANCH',
                        v_rec.branch_id::TEXT,
                        jsonb_build_object(
                            'restaurant_id', v_rec.restaurant_id,
                            'branch_id', v_rec.branch_id,
                            'restaurant_name', v_rec.restaurant_name,
                            'branch_name', v_rec.branch_name,
                            'waiting_orders', v_rec.waiting_cnt
                        ),
                        v_dedupe,
                        'HIGH'::public.notification_priority_enum,
                        'OPERATIONAL'::public.communication_class_enum,
                        'PENDING',
                        v_now
                    )
                    ON CONFLICT (idempotency_key) DO NOTHING;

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
