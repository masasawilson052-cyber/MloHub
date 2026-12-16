-- ============================================================================
-- P5-3 Fix: Recreate detect_offline_kitchens_job from 20261216000006
--   - Remove nonexistent platform_operational_settings.sms_notifications_enabled
--   - Insert staff notifications with real notifications columns (title_en/sw, message_en/sw, category)
--   - Queue owner SMS into real notification_event_outbox (idempotency_key dedupe, 30-min bucket)
-- ============================================================================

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

        -- Queue owner SMS event in notification_event_outbox at most once per 30 minutes per branch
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
                        'SYSTEM_ANNOUNCEMENT'::public.notification_event_type_enum,
                        'BRANCH',
                        v_rec.branch_id::TEXT,
                        jsonb_build_object(
                            'channel', 'SMS',
                            'template', 'KITCHEN_OFFLINE_ALERT',
                            'user_id', v_rec.owner_id,
                            'phone', COALESCE(NULLIF(trim(v_owner.phone), ''), trim(v_rec.contact_phone)),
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
