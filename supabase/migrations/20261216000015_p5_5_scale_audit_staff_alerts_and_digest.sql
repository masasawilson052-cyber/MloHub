-- ============================================================================
-- P5-5 Migration 2: Scale indexes, server pagination, audit viewer,
-- staff notifications, SLA breach cron, and 08:00 EAT daily digest
-- ============================================================================

-- 1. Scale indexes (IF NOT EXISTS; avoiding existing profiles(role) & orders partial index)
CREATE INDEX IF NOT EXISTS idx_profiles_created_id
    ON public.profiles (created_at DESC, id);

CREATE INDEX IF NOT EXISTS idx_orders_created_at_desc
    ON public.orders (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at_desc
    ON public.audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_admin_created
    ON public.audit_logs (admin_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_rest_apps_status_created
    ON public.restaurant_applications (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_data_reports_status_created
    ON public.data_reports (status, created_at DESC);

-- 2. SLA breach alert tracking on support_cases
ALTER TABLE public.support_cases
    ADD COLUMN IF NOT EXISTS sla_breach_alerted_at TIMESTAMPTZ NULL;

-- 3. Staff notification preferences (writes only via RPC; SELECT own rows only)
CREATE TABLE IF NOT EXISTS public.staff_notification_preferences (
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    event_type VARCHAR(60) NOT NULL,
    in_app_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    push_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (user_id, event_type)
);

ALTER TABLE public.staff_notification_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS staff_notif_prefs_select_own ON public.staff_notification_preferences;
CREATE POLICY staff_notif_prefs_select_own
    ON public.staff_notification_preferences
    FOR SELECT
    TO authenticated
    USING (user_id = auth.uid());

-- Non-blocking alert failure log
CREATE TABLE IF NOT EXISTS public.staff_alert_failures (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_type VARCHAR(60) NOT NULL,
    dedupe_key TEXT NULL,
    error_message TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

-- 4. Internal permission & alert helpers (no AAL required for background/trigger delivery)
CREATE OR REPLACE FUNCTION public._admin_user_has_permission(
    p_user_id UUID,
    p_permission TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles p
        JOIN public.admin_role_permissions arp
          ON (arp.role = p.role OR arp.role = ANY(COALESCE(p.roles, '{}'::public.user_role_enum[])))
        WHERE p.id = p_user_id
          AND p.status = 'ACTIVE'
          AND arp.permission = p_permission
    );
$$;

REVOKE ALL ON FUNCTION public._admin_user_has_permission(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._admin_user_has_permission(UUID, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public._staff_alert_permissions(p_event_type TEXT)
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE p_event_type
        WHEN 'ADMIN_NEW_APPLICATION'        THEN ARRAY['restaurants.approve']
        WHEN 'ADMIN_SLA_BREACH'             THEN ARRAY['support.view']
        WHEN 'ADMIN_PAYOUTS_PAUSED'         THEN ARRAY['finance.view']
        WHEN 'ADMIN_KITCHEN_OFFLINE'        THEN ARRAY['ops.view']
        WHEN 'ADMIN_CASH_LIMIT_REACHED'     THEN ARRAY['finance.view', 'ops.act']
        WHEN 'ADMIN_RECONCILIATION_MISMATCH' THEN ARRAY['finance.view']
        WHEN 'ADMIN_DAILY_DIGEST'           THEN ARRAY['ops.view']
        ELSE '{}'::TEXT[]
    END;
$$;

CREATE OR REPLACE FUNCTION public._emit_staff_alert_internal(
    p_event_type TEXT,
    p_dedupe_key TEXT,
    p_title_en TEXT,
    p_title_sw TEXT,
    p_body_en TEXT,
    p_body_sw TEXT,
    p_data JSONB DEFAULT '{}'::jsonb,
    p_target_user_id UUID DEFAULT NULL,
    p_restaurant_id VARCHAR(80) DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_perms TEXT[] := public._staff_alert_permissions(p_event_type);
    v_staff RECORD;
    v_pref RECORD;
    v_in_app BOOLEAN;
    v_push BOOLEAN;
    v_notif_id VARCHAR(80);
    v_token RECORD;
    v_count INTEGER := 0;
    v_any_push BOOLEAN := FALSE;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    IF array_length(v_perms, 1) IS NULL THEN
        RETURN 0;
    END IF;

    FOR v_staff IN
        SELECT DISTINCT p.id,
               CASE WHEN lower(COALESCE(p.language, 'en')) = 'sw' THEN 'sw' ELSE 'en' END AS lang
        FROM public.profiles p
        WHERE p.status = 'ACTIVE'
          AND (p_target_user_id IS NULL OR p.id = p_target_user_id)
          AND EXISTS (
              SELECT 1 FROM unnest(v_perms) perm
              WHERE public._admin_user_has_permission(p.id, perm)
          )
    LOOP
        SELECT in_app_enabled, push_enabled INTO v_pref
        FROM public.staff_notification_preferences
        WHERE user_id = v_staff.id AND event_type = p_event_type;

        v_in_app := COALESCE(v_pref.in_app_enabled, TRUE);
        v_push   := COALESCE(v_pref.push_enabled, TRUE);

        IF v_in_app THEN
            v_notif_id := NULL;
            INSERT INTO public.notifications (
                user_id, type, category, title_en, title_sw, message_en, message_sw,
                restaurant_id, action_type, data, communication_class, priority, locale, dedupe_key, is_read, created_at
            ) VALUES (
                v_staff.id, p_event_type, 'SYSTEM'::public.notification_category_enum,
                p_title_en, p_title_sw, p_body_en, p_body_sw,
                p_restaurant_id, 'OPEN_ADMIN', COALESCE(p_data, '{}'::jsonb),
                'OPERATIONAL'::public.communication_class_enum, 'HIGH'::public.notification_priority_enum,
                v_staff.lang, p_dedupe_key, FALSE, v_now
            )
            ON CONFLICT (user_id, dedupe_key) DO NOTHING
            RETURNING id INTO v_notif_id;

            IF v_notif_id IS NOT NULL THEN
                v_count := v_count + 1;
            END IF;
        END IF;

        IF v_push THEN
            v_any_push := TRUE;
            IF v_notif_id IS NOT NULL THEN
                FOR v_token IN
                    SELECT id, expo_token FROM public.push_tokens
                    WHERE user_id = v_staff.id AND revoked_at IS NULL AND expo_token IS NOT NULL AND trim(expo_token) <> ''
                LOOP
                    INSERT INTO public.notification_deliveries (
                        notification_id, user_id, channel, recipient_address, provider, status,
                        idempotency_key, locale, rendered_title, rendered_body
                    ) VALUES (
                        v_notif_id, v_staff.id, 'PUSH'::public.notification_channel_enum,
                        v_token.expo_token, 'EXPO_PUSH', 'PENDING'::public.notification_delivery_status_enum,
                        p_dedupe_key || ':push:' || v_token.id, v_staff.lang,
                        CASE WHEN v_staff.lang = 'sw' THEN p_title_sw ELSE p_title_en END,
                        CASE WHEN v_staff.lang = 'sw' THEN p_body_sw ELSE p_body_en END
                    )
                    ON CONFLICT (idempotency_key) DO NOTHING;
                END LOOP;
            END IF;
        END IF;
    END LOOP;

    IF v_any_push THEN
        INSERT INTO public.notification_event_outbox (
            event_type, aggregate_type, aggregate_id, payload, idempotency_key,
            priority, communication_class, processing_status, created_at
        ) VALUES (
            p_event_type::public.notification_event_type_enum,
            'ADMIN_ALERT',
            p_dedupe_key,
            COALESCE(p_data, '{}'::jsonb) || jsonb_build_object(
                'title_en', p_title_en, 'title_sw', p_title_sw,
                'body_en', p_body_en, 'body_sw', p_body_sw,
                'target_user_id', p_target_user_id
            ),
            p_dedupe_key,
            'HIGH'::public.notification_priority_enum,
            'OPERATIONAL'::public.communication_class_enum,
            'PENDING',
            v_now
        )
        ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;

    RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public._emit_staff_alert_internal(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, UUID, VARCHAR) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._emit_staff_alert_internal(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, UUID, VARCHAR) TO service_role;

-- 5. Recreate resolve_event_recipients from 20261216000011_p5_3_kitchen_offline_outbox_and_fix.sql
--    Diff: add ADMIN_* staff alert recipient resolution honoring staff_notification_preferences.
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

-- 6. Recreate detect_offline_kitchens_job from 20261216000011_p5_3_kitchen_offline_outbox_and_fix.sql
--    Diff: replace inline staff notification loop with _emit_staff_alert_internal('ADMIN_KITCHEN_OFFLINE', ...).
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

            PERFORM public._emit_staff_alert_internal(
                'ADMIN_KITCHEN_OFFLINE',
                'kitchen_offline:' || v_alert_id::TEXT,
                'Kitchen offline: ' || v_rec.restaurant_name,
                'Jiko halijibu: ' || v_rec.restaurant_name,
                v_rec.branch_name || ' has ' || v_rec.waiting_cnt || ' order(s) waiting and no heartbeat for 3+ min.',
                v_rec.branch_name || ' lina oda ' || v_rec.waiting_cnt || ' zinazosubiri bila mawasiliano kwa dakika 3+.',
                jsonb_build_object('branch_id', v_rec.branch_id, 'waiting_orders', v_rec.waiting_cnt),
                NULL,
                v_rec.restaurant_id
            );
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

-- 7. Recreate run_daily_money_reconciliation_job from 20261215000002_p5_0_hotfix_definer_guard_bypass.sql
--    Diff: send ADMIN_RECONCILIATION_MISMATCH via _emit_staff_alert_internal so finance.view holders (not only ADMIN/SUPER_ADMIN) receive it.
CREATE OR REPLACE FUNCTION public.run_daily_money_reconciliation_job(
    p_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_date DATE := COALESCE(p_date, ((clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE - 1));
    v_existing RECORD;
    v_report JSONB;
    v_status TEXT;
    v_all_balanced BOOLEAN;
    v_total_diff BIGINT;
    v_dedupe TEXT;
    v_notified_count INTEGER := 0;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_title_en TEXT;
    v_title_sw TEXT;
    v_body_en TEXT;
    v_body_sw TEXT;
BEGIN
    IF NOT public.is_service_or_scheduler() THEN
        RAISE EXCEPTION '403 Forbidden: Service role required for reconciliation cron.';
    END IF;

    SELECT * INTO v_existing
    FROM public.daily_money_reconciliations
    WHERE reconciliation_date = v_date
    FOR UPDATE;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'success', TRUE,
            'idempotent', TRUE,
            'reconciliation_date', v_date,
            'status', v_existing.status,
            'all_balanced', v_existing.all_balanced,
            'total_discrepancy_tzs', v_existing.total_discrepancy_tzs,
            'notified_admins', 0
        );
    END IF;

    v_report := public._compute_daily_money_reconciliation(v_date);
    v_status := v_report->>'status';
    v_all_balanced := COALESCE((v_report->>'all_balanced')::BOOLEAN, FALSE);
    v_total_diff := COALESCE((v_report->>'total_discrepancy_tzs')::BIGINT, 0);

    INSERT INTO public.daily_money_reconciliations (
        reconciliation_date, status, all_balanced, total_discrepancy_tzs,
        lines, report, run_count, first_run_at, last_run_at
    ) VALUES (
        v_date, v_status, v_all_balanced, v_total_diff,
        v_report->'lines', v_report, 1, v_now, v_now
    )
    ON CONFLICT (reconciliation_date) DO NOTHING;

    IF NOT v_all_balanced THEN
        v_dedupe := 'daily_money_check:' || v_date::TEXT;
        v_title_en := 'Money check mismatch (' || v_date::TEXT || ')';
        v_title_sw := 'Tofauti ya hesabu za pesa (' || v_date::TEXT || ')';
        v_body_en := 'Daily money reconciliation for ' || v_date::TEXT || ' found TZS ' || v_total_diff::TEXT || ' discrepancy. Open MloHub Admin to review.';
        v_body_sw := 'Uhakiki wa pesa wa ' || v_date::TEXT || ' umegundua tofauti ya TZS ' || v_total_diff::TEXT || '. Fungua MloHub Admin kukagua.';

        v_notified_count := public._emit_staff_alert_internal(
            'ADMIN_RECONCILIATION_MISMATCH',
            v_dedupe,
            v_title_en,
            v_title_sw,
            v_body_en,
            v_body_sw,
            jsonb_build_object('reconciliation_date', v_date, 'total_discrepancy_tzs', v_total_diff),
            NULL,
            NULL
        );

        UPDATE public.daily_money_reconciliations
        SET notified_admins_at = v_now
        WHERE reconciliation_date = v_date AND notified_admins_at IS NULL;
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'idempotent', FALSE,
        'reconciliation_date', v_date,
        'status', v_status,
        'all_balanced', v_all_balanced,
        'total_discrepancy_tzs', v_total_diff,
        'notified_admins', v_notified_count
    );
END;
$$;

-- 8. Non-blocking staff alert triggers (application SUBMITTED, payouts paused, cash debt limit)
CREATE OR REPLACE FUNCTION public._trg_staff_alert_new_application()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.status = 'SUBMITTED' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'SUBMITTED') THEN
        BEGIN
            PERFORM public._emit_staff_alert_internal(
                'ADMIN_NEW_APPLICATION',
                'app_submitted_staff:' || NEW.id,
                'New restaurant application: ' || COALESCE(NEW.business_name, NEW.id),
                'Ombi jipya la mgahawa: ' || COALESCE(NEW.business_name, NEW.id),
                COALESCE(NEW.business_name, 'Restaurant') || ' submitted an application for review.',
                COALESCE(NEW.business_name, 'Mgahawa') || ' limewasilisha ombi la ukaguzi.',
                jsonb_build_object('application_id', NEW.id)
            );
        EXCEPTION WHEN OTHERS THEN
            INSERT INTO public.staff_alert_failures (event_type, dedupe_key, error_message)
            VALUES ('ADMIN_NEW_APPLICATION', 'app_submitted_staff:' || NEW.id, SQLERRM);
        END;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_staff_alert_new_application ON public.restaurant_applications;
CREATE TRIGGER trg_staff_alert_new_application
    AFTER INSERT OR UPDATE OF status ON public.restaurant_applications
    FOR EACH ROW
    EXECUTE FUNCTION public._trg_staff_alert_new_application();

CREATE OR REPLACE FUNCTION public._trg_staff_alert_payouts_paused()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF COALESCE(OLD.payouts_paused_for_reconciliation, FALSE) = FALSE
       AND NEW.payouts_paused_for_reconciliation = TRUE THEN
        BEGIN
            PERFORM public._emit_staff_alert_internal(
                'ADMIN_PAYOUTS_PAUSED',
                'payouts_paused:' || to_char(clock_timestamp(), 'YYYYMMDDHH24MI'),
                'Payouts paused for reconciliation',
                'Malipo yamesitishwa kwa uhakiki',
                COALESCE(NEW.payouts_paused_reason, 'Automatic reconciliation safety pause triggered.'),
                COALESCE(NEW.payouts_paused_reason, 'Usitishaji wa usalama wa malipo umewashwa.'),
                jsonb_build_object('reason', NEW.payouts_paused_reason)
            );
        EXCEPTION WHEN OTHERS THEN
            INSERT INTO public.staff_alert_failures (event_type, dedupe_key, error_message)
            VALUES ('ADMIN_PAYOUTS_PAUSED', 'payouts_paused', SQLERRM);
        END;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_staff_alert_payouts_paused ON public.platform_financial_settings;
CREATE TRIGGER trg_staff_alert_payouts_paused
    AFTER UPDATE OF payouts_paused_for_reconciliation ON public.platform_financial_settings
    FOR EACH ROW
    EXECUTE FUNCTION public._trg_staff_alert_payouts_paused();

CREATE OR REPLACE FUNCTION public._trg_staff_alert_cash_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF COALESCE(OLD.cash_suspended_for_debt, FALSE) = FALSE
       AND NEW.cash_suspended_for_debt = TRUE THEN
        BEGIN
            PERFORM public._emit_staff_alert_internal(
                'ADMIN_CASH_LIMIT_REACHED',
                'cash_limit:' || NEW.id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24'),
                'Cash debt limit reached: ' || COALESCE(NEW.name, NEW.id),
                'Kikomo cha deni la taslimu kimefikiwa: ' || COALESCE(NEW.name, NEW.id),
                COALESCE(NEW.name, NEW.id) || ' has been suspended from cash orders due to debt limit.',
                COALESCE(NEW.name, NEW.id) || ' kimesimamishwa kwa oda za taslimu kutokana na deni.',
                jsonb_build_object('restaurant_id', NEW.id),
                NULL,
                NEW.id
            );
        EXCEPTION WHEN OTHERS THEN
            INSERT INTO public.staff_alert_failures (event_type, dedupe_key, error_message)
            VALUES ('ADMIN_CASH_LIMIT_REACHED', 'cash_limit:' || NEW.id, SQLERRM);
        END;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_staff_alert_cash_limit ON public.restaurants;
CREATE TRIGGER trg_staff_alert_cash_limit
    AFTER UPDATE OF cash_suspended_for_debt ON public.restaurants
    FOR EACH ROW
    EXECUTE FUNCTION public._trg_staff_alert_cash_limit();

-- 9. SLA breach cron job (every 5 min, unschedule first)
CREATE OR REPLACE FUNCTION public.check_support_sla_breaches_job()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_sc RECORD;
    v_alerted INTEGER := 0;
BEGIN
    IF NOT public.is_service_or_scheduler() THEN
        RAISE EXCEPTION '403 Forbidden: Service role required.';
    END IF;

    FOR v_sc IN
        SELECT id, case_number, subject, assigned_to
        FROM public.support_cases
        WHERE status NOT IN ('RESOLVED', 'CLOSED')
          AND sla_paused_at IS NULL
          AND sla_breach_alerted_at IS NULL
          AND (
              (first_response_due_at < v_now AND first_responded_at IS NULL)
              OR resolution_due_at < v_now
          )
        ORDER BY created_at ASC
        LIMIT 100
    LOOP
        PERFORM public._emit_staff_alert_internal(
            'ADMIN_SLA_BREACH',
            'sla_breach:' || v_sc.id::TEXT,
            'SLA breach: ' || v_sc.case_number,
            'Ukiukaji wa SLA: ' || v_sc.case_number,
            'Support case ' || v_sc.case_number || ' (' || COALESCE(v_sc.subject, '') || ') breached SLA.',
            'Kesi ya msaada ' || v_sc.case_number || ' imevuka muda wa SLA.',
            jsonb_build_object('case_id', v_sc.id, 'case_number', v_sc.case_number),
            v_sc.assigned_to,
            NULL
        );

        UPDATE public.support_cases
        SET sla_breach_alerted_at = v_now
        WHERE id = v_sc.id;

        v_alerted := v_alerted + 1;
    END LOOP;

    RETURN jsonb_build_object('success', TRUE, 'alerted_cases', v_alerted);
END;
$$;

REVOKE ALL ON FUNCTION public.check_support_sla_breaches_job() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_support_sla_breaches_job() TO service_role;

DO $$
DECLARE r RECORD;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
        FOR r IN SELECT jobid FROM cron.job WHERE jobname = 'check-support-sla-breaches' LOOP
            PERFORM cron.unschedule(r.jobid);
        END LOOP;
        PERFORM cron.schedule(
            'check-support-sla-breaches',
            '*/5 * * * *',
            'SELECT public.check_support_sla_breaches_job();'
        );
    END IF;
END $$;

-- 10. Daily staff digest (08:00 EAT = 05:00 UTC, unschedule first)
CREATE OR REPLACE FUNCTION public._compute_staff_daily_digest(p_date DATE)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_start TIMESTAMPTZ := (p_date::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_end   TIMESTAMPTZ := ((p_date + 1)::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_orders INTEGER := 0;
    v_missed INTEGER := 0;
    v_cases_opened INTEGER := 0;
    v_cases_resolved INTEGER := 0;
    v_sla_breaches INTEGER := 0;
    v_open_cases INTEGER := 0;
    v_open_apps INTEGER := 0;
    v_payouts_cnt INTEGER := 0;
    v_payouts_tzs BIGINT := 0;
BEGIN
    SELECT
        COUNT(*) FILTER (WHERE status <> 'CANCELLED'::public.order_status_enum)::INTEGER,
        COUNT(*) FILTER (WHERE status = 'CANCELLED'::public.order_status_enum AND cancellation_source::TEXT = 'SYSTEM' AND accepted_at IS NULL)::INTEGER
    INTO v_orders, v_missed
    FROM public.orders
    WHERE created_at >= v_start AND created_at < v_end;

    SELECT
        COUNT(*) FILTER (WHERE created_at >= v_start AND created_at < v_end)::INTEGER,
        COUNT(*) FILTER (WHERE resolved_at >= v_start AND resolved_at < v_end)::INTEGER,
        COUNT(*) FILTER (WHERE sla_breach_alerted_at >= v_start AND sla_breach_alerted_at < v_end)::INTEGER,
        COUNT(*) FILTER (WHERE status NOT IN ('RESOLVED', 'CLOSED'))::INTEGER
    INTO v_cases_opened, v_cases_resolved, v_sla_breaches, v_open_cases
    FROM public.support_cases;

    SELECT COUNT(*)::INTEGER INTO v_open_apps
    FROM public.restaurant_applications
    WHERE status IN ('PENDING', 'SUBMITTED', 'UNDER_REVIEW');

    SELECT COUNT(*)::INTEGER, COALESCE(SUM(amount_tzs), 0)::BIGINT
    INTO v_payouts_cnt, v_payouts_tzs
    FROM public.merchant_payouts
    WHERE completed_at >= v_start AND completed_at < v_end
      AND status = 'SUCCESS'::public.merchant_payout_status_enum;

    RETURN jsonb_build_object(
        'digest_date', p_date,
        'orders_count', v_orders,
        'missed_count', v_missed,
        'cases_opened', v_cases_opened,
        'cases_resolved', v_cases_resolved,
        'sla_breaches', v_sla_breaches,
        'open_cases', v_open_cases,
        'open_applications', v_open_apps,
        'payouts_count', v_payouts_cnt,
        'payouts_total_tzs', v_payouts_tzs
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_staff_daily_digest_job(
    p_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_date DATE := COALESCE(p_date, ((clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE - 1));
    v_d JSONB;
    v_dedupe TEXT := 'DIGEST:' || v_date::TEXT;
    v_staff RECORD;
    v_has_fin BOOLEAN;
    v_body_en TEXT;
    v_body_sw TEXT;
    v_notified INTEGER := 0;
BEGIN
    IF NOT public.is_service_or_scheduler() THEN
        RAISE EXCEPTION '403 Forbidden: Service role required.';
    END IF;

    v_d := public._compute_staff_daily_digest(v_date);

    FOR v_staff IN
        SELECT DISTINCT p.id
        FROM public.profiles p
        WHERE p.status = 'ACTIVE'
          AND public._admin_user_has_permission(p.id, 'ops.view')
    LOOP
        v_has_fin := public._admin_user_has_permission(v_staff.id, 'finance.view');

        v_body_en := 'Yesterday (' || v_date::TEXT || '): '
            || (v_d->>'orders_count') || ' orders, '
            || (v_d->>'missed_count') || ' missed, '
            || (v_d->>'cases_opened') || '/' || (v_d->>'cases_resolved') || ' cases opened/resolved, '
            || (v_d->>'sla_breaches') || ' SLA breaches, '
            || (v_d->>'open_cases') || ' open cases, '
            || (v_d->>'open_applications') || ' pending apps'
            || CASE WHEN v_has_fin THEN ', payouts: ' || (v_d->>'payouts_count') || ' (TZS ' || (v_d->>'payouts_total_tzs') || ').'
                    ELSE ', payouts: ' || (v_d->>'payouts_count') || '.' END;

        v_body_sw := 'Jana (' || v_date::TEXT || '): oda '
            || (v_d->>'orders_count') || ', zilizokosekana ' || (v_d->>'missed_count')
            || ', kesi zilizofunguliwa/kutatuliwa ' || (v_d->>'cases_opened') || '/' || (v_d->>'cases_resolved')
            || ', SLA ' || (v_d->>'sla_breaches')
            || ', kesi wazi ' || (v_d->>'open_cases')
            || ', maombi ' || (v_d->>'open_applications')
            || CASE WHEN v_has_fin THEN ', malipo: ' || (v_d->>'payouts_count') || ' (TZS ' || (v_d->>'payouts_total_tzs') || ').'
                    ELSE ', malipo: ' || (v_d->>'payouts_count') || '.' END;

        v_notified := v_notified + public._emit_staff_alert_internal(
            'ADMIN_DAILY_DIGEST',
            v_dedupe,
            'Daily staff digest (' || v_date::TEXT || ')',
            'Muhtasari wa siku (' || v_date::TEXT || ')',
            v_body_en,
            v_body_sw,
            CASE WHEN v_has_fin THEN v_d ELSE v_d - 'payouts_total_tzs' END,
            v_staff.id,
            NULL
        );
    END LOOP;

    RETURN jsonb_build_object('success', TRUE, 'digest_date', v_date, 'notified', v_notified, 'summary', v_d);
END;
$$;

REVOKE ALL ON FUNCTION public.generate_staff_daily_digest_job(DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_staff_daily_digest_job(DATE) TO service_role;

DO $$
DECLARE r RECORD;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
        FOR r IN SELECT jobid FROM cron.job WHERE jobname = 'staff-daily-digest-08eat' LOOP
            PERFORM cron.unschedule(r.jobid);
        END LOOP;
        PERFORM cron.schedule(
            'staff-daily-digest-08eat',
            '0 5 * * *',
            'SELECT public.generate_staff_daily_digest_job();'
        );
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.get_admin_daily_digest(p_date DATE DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_date DATE := COALESCE(p_date, ((clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE - 1));
    v_d JSONB;
BEGIN
    PERFORM public.require_admin_permission_aal2('ops.view');
    v_d := public._compute_staff_daily_digest(v_date);
    IF NOT public.has_admin_permission('finance.view') THEN
        v_d := v_d - 'payouts_total_tzs';
    END IF;
    RETURN v_d;
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_daily_digest(DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_daily_digest(DATE) TO authenticated, service_role;

-- 11. Staff notification preferences RPCs
CREATE OR REPLACE FUNCTION public.get_my_staff_notification_preferences()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_events TEXT[] := ARRAY[
        'ADMIN_NEW_APPLICATION',
        'ADMIN_SLA_BREACH',
        'ADMIN_PAYOUTS_PAUSED',
        'ADMIN_KITCHEN_OFFLINE',
        'ADMIN_CASH_LIMIT_REACHED',
        'ADMIN_RECONCILIATION_MISMATCH',
        'ADMIN_DAILY_DIGEST'
    ];
    v_ev TEXT;
    v_perms TEXT[];
    v_allowed BOOLEAN;
    v_pref RECORD;
    v_out JSONB := '[]'::jsonb;
BEGIN
    PERFORM public.require_admin_aal2();

    FOREACH v_ev IN ARRAY v_events LOOP
        v_perms := public._staff_alert_permissions(v_ev);
        SELECT EXISTS (
            SELECT 1 FROM unnest(v_perms) perm WHERE public.has_admin_permission(perm)
        ) INTO v_allowed;

        IF v_allowed THEN
            SELECT in_app_enabled, push_enabled INTO v_pref
            FROM public.staff_notification_preferences
            WHERE user_id = v_uid AND event_type = v_ev;

            v_out := v_out || jsonb_build_object(
                'event_type', v_ev,
                'in_app_enabled', COALESCE(v_pref.in_app_enabled, TRUE),
                'push_enabled', COALESCE(v_pref.push_enabled, TRUE)
            );
        END IF;
    END LOOP;

    RETURN v_out;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_staff_notification_preferences() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_staff_notification_preferences() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.update_my_staff_notification_preference_secure(
    p_event_type TEXT,
    p_in_app_enabled BOOLEAN,
    p_push_enabled BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_perms TEXT[] := public._staff_alert_permissions(p_event_type);
    v_allowed BOOLEAN := FALSE;
BEGIN
    PERFORM public.require_admin_aal2();

    IF array_length(v_perms, 1) IS NULL THEN
        RAISE EXCEPTION '400 INVALID_EVENT_TYPE: Unknown staff notification event type %.', p_event_type;
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM unnest(v_perms) perm WHERE public.has_admin_permission(perm)
    ) INTO v_allowed;

    IF NOT v_allowed THEN
        RAISE EXCEPTION '403 EVENT_NOT_PERMITTED: Caller lacks permission for event type %.', p_event_type;
    END IF;

    INSERT INTO public.staff_notification_preferences (
        user_id, event_type, in_app_enabled, push_enabled, updated_at
    ) VALUES (
        v_uid, p_event_type, COALESCE(p_in_app_enabled, TRUE), COALESCE(p_push_enabled, TRUE), clock_timestamp()
    )
    ON CONFLICT (user_id, event_type) DO UPDATE SET
        in_app_enabled = EXCLUDED.in_app_enabled,
        push_enabled = EXCLUDED.push_enabled,
        updated_at = clock_timestamp();

    RETURN jsonb_build_object('success', TRUE, 'event_type', p_event_type, 'in_app_enabled', p_in_app_enabled, 'push_enabled', p_push_enabled);
END;
$$;

REVOKE ALL ON FUNCTION public.update_my_staff_notification_preference_secure(TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_staff_notification_preference_secure(TEXT, BOOLEAN, BOOLEAN) TO authenticated, service_role;

-- 12. Server-paginated admin list RPCs (page size 1..100, created_at DESC, id DESC, escaped LIKE)
CREATE OR REPLACE FUNCTION public._escape_ilike(p_text TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT replace(replace(replace(COALESCE(p_text, ''), '\', '\\'), '%', '\%'), '_', '\_');
$$;

CREATE OR REPLACE FUNCTION public.admin_list_applications_page(
    p_status TEXT DEFAULT NULL,
    p_search TEXT DEFAULT NULL,
    p_page INTEGER DEFAULT 1,
    p_page_size INTEGER DEFAULT 25
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_page INTEGER := GREATEST(1, COALESCE(p_page, 1));
    v_size INTEGER := GREATEST(1, LEAST(COALESCE(p_page_size, 25), 100));
    v_offset INTEGER := (v_page - 1) * v_size;
    v_q TEXT := NULLIF(trim(public._escape_ilike(p_search)), '');
    v_total BIGINT := 0;
    v_rows JSONB;
BEGIN
    PERFORM public.require_admin_permission_aal2('restaurants.approve');

    SELECT COUNT(*) INTO v_total
    FROM public.restaurant_applications a
    WHERE (NULLIF(trim(COALESCE(p_status, '')), '') IS NULL OR a.status = p_status)
      AND (v_q IS NULL OR a.business_name ILIKE '%' || v_q || '%' ESCAPE '\' OR a.owner_name ILIKE '%' || v_q || '%' ESCAPE '\');

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows
    FROM (
        SELECT a.id, a.business_name, a.owner_name, a.owner_phone, a.owner_email,
               a.cuisine_type, a.neighborhood, a.address, a.has_tin_or_license, a.tin_number,
               a.status, a.notes, a.reviewed_by, a.created_at, a.updated_at
        FROM public.restaurant_applications a
        WHERE (NULLIF(trim(COALESCE(p_status, '')), '') IS NULL OR a.status = p_status)
          AND (v_q IS NULL OR a.business_name ILIKE '%' || v_q || '%' ESCAPE '\' OR a.owner_name ILIKE '%' || v_q || '%' ESCAPE '\')
        ORDER BY a.created_at DESC, a.id DESC
        LIMIT v_size OFFSET v_offset
    ) t;

    RETURN jsonb_build_object('rows', v_rows, 'total', v_total, 'page', v_page, 'page_size', v_size);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_applications_page(TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_applications_page(TEXT, TEXT, INTEGER, INTEGER) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_list_data_reports_page(
    p_status TEXT DEFAULT NULL,
    p_search TEXT DEFAULT NULL,
    p_page INTEGER DEFAULT 1,
    p_page_size INTEGER DEFAULT 25
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_page INTEGER := GREATEST(1, COALESCE(p_page, 1));
    v_size INTEGER := GREATEST(1, LEAST(COALESCE(p_page_size, 25), 100));
    v_offset INTEGER := (v_page - 1) * v_size;
    v_q TEXT := NULLIF(trim(public._escape_ilike(p_search)), '');
    v_total BIGINT := 0;
    v_rows JSONB;
BEGIN
    PERFORM public.require_admin_permission_aal2('moderation.act');

    SELECT COUNT(*) INTO v_total
    FROM public.data_reports dr
    WHERE (NULLIF(trim(COALESCE(p_status, '')), '') IS NULL OR dr.status = p_status)
      AND (v_q IS NULL OR dr.message ILIKE '%' || v_q || '%' ESCAPE '\' OR dr.report_type ILIKE '%' || v_q || '%' ESCAPE '\');

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows
    FROM (
        SELECT dr.id, dr.reporter_user_id, dr.restaurant_id, dr.branch_id, dr.menu_item_id,
               dr.report_type, dr.message, dr.reported_value, dr.status, dr.resolution_notes,
               dr.reviewed_by, dr.reviewed_at, dr.created_at
        FROM public.data_reports dr
        WHERE (NULLIF(trim(COALESCE(p_status, '')), '') IS NULL OR dr.status = p_status)
          AND (v_q IS NULL OR dr.message ILIKE '%' || v_q || '%' ESCAPE '\' OR dr.report_type ILIKE '%' || v_q || '%' ESCAPE '\')
        ORDER BY dr.created_at DESC, dr.id DESC
        LIMIT v_size OFFSET v_offset
    ) t;

    RETURN jsonb_build_object('rows', v_rows, 'total', v_total, 'page', v_page, 'page_size', v_size);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_data_reports_page(TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_data_reports_page(TEXT, TEXT, INTEGER, INTEGER) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_list_profiles_page(
    p_role TEXT DEFAULT NULL,
    p_status TEXT DEFAULT NULL,
    p_search TEXT DEFAULT NULL,
    p_page INTEGER DEFAULT 1,
    p_page_size INTEGER DEFAULT 25
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_page INTEGER := GREATEST(1, COALESCE(p_page, 1));
    v_size INTEGER := GREATEST(1, LEAST(COALESCE(p_page_size, 25), 100));
    v_offset INTEGER := (v_page - 1) * v_size;
    v_q TEXT := NULLIF(trim(public._escape_ilike(p_search)), '');
    v_total BIGINT := 0;
    v_rows JSONB;
BEGIN
    PERFORM public.require_admin_permission_aal2('support.view');

    SELECT COUNT(*) INTO v_total
    FROM public.profiles p
    WHERE (NULLIF(trim(COALESCE(p_role, '')), '') IS NULL OR p.role::TEXT = p_role)
      AND (NULLIF(trim(COALESCE(p_status, '')), '') IS NULL OR p.status = p_status)
      AND (v_q IS NULL OR p.full_name ILIKE '%' || v_q || '%' ESCAPE '\' OR p.email ILIKE '%' || v_q || '%' ESCAPE '\');

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows
    FROM (
        SELECT p.id, p.full_name, public._mask_email(p.email) AS email,
               public._mask_phone(p.phone) AS masked_phone,
               p.role::TEXT AS role, p.roles, p.status, p.language, p.created_at, p.updated_at
        FROM public.profiles p
        WHERE (NULLIF(trim(COALESCE(p_role, '')), '') IS NULL OR p.role::TEXT = p_role)
          AND (NULLIF(trim(COALESCE(p_status, '')), '') IS NULL OR p.status = p_status)
          AND (v_q IS NULL OR p.full_name ILIKE '%' || v_q || '%' ESCAPE '\' OR p.email ILIKE '%' || v_q || '%' ESCAPE '\')
        ORDER BY p.created_at DESC, p.id DESC
        LIMIT v_size OFFSET v_offset
    ) t;

    RETURN jsonb_build_object('rows', v_rows, 'total', v_total, 'page', v_page, 'page_size', v_size);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_profiles_page(TEXT, TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_profiles_page(TEXT, TEXT, TEXT, INTEGER, INTEGER) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_list_audit_logs_page(
    p_admin_user_id TEXT DEFAULT NULL,
    p_action TEXT DEFAULT NULL,
    p_target_type TEXT DEFAULT NULL,
    p_date_from DATE DEFAULT NULL,
    p_date_to DATE DEFAULT NULL,
    p_search TEXT DEFAULT NULL,
    p_page INTEGER DEFAULT 1,
    p_page_size INTEGER DEFAULT 25
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_page INTEGER := GREATEST(1, COALESCE(p_page, 1));
    v_size INTEGER := GREATEST(1, LEAST(COALESCE(p_page_size, 25), 100));
    v_offset INTEGER := (v_page - 1) * v_size;
    v_q TEXT := NULLIF(trim(public._escape_ilike(p_search)), '');
    v_from TIMESTAMPTZ := CASE WHEN p_date_from IS NOT NULL THEN (p_date_from::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam') ELSE NULL END;
    v_to   TIMESTAMPTZ := CASE WHEN p_date_to   IS NOT NULL THEN ((p_date_to + 1)::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam') ELSE NULL END;
    v_total BIGINT := 0;
    v_rows JSONB;
BEGIN
    PERFORM public.require_admin_permission_aal2('audit.view');

    SELECT COUNT(*) INTO v_total
    FROM public.audit_logs al
    WHERE (NULLIF(trim(COALESCE(p_admin_user_id, '')), '') IS NULL OR al.admin_user_id = p_admin_user_id)
      AND (NULLIF(trim(COALESCE(p_action, '')), '') IS NULL OR al.action = p_action)
      AND (NULLIF(trim(COALESCE(p_target_type, '')), '') IS NULL OR al.target_type = p_target_type)
      AND (v_from IS NULL OR al.created_at >= v_from)
      AND (v_to   IS NULL OR al.created_at <  v_to)
      AND (v_q IS NULL OR al.action ILIKE '%' || v_q || '%' ESCAPE '\'
                     OR al.target_id ILIKE '%' || v_q || '%' ESCAPE '\'
                     OR COALESCE(al.admin_name, '') ILIKE '%' || v_q || '%' ESCAPE '\'
                     OR COALESCE(al.details->>'reason', '') ILIKE '%' || v_q || '%' ESCAPE '\');

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rows
    FROM (
        SELECT al.id, al.admin_user_id, al.admin_name, al.action,
               al.target_type, al.target_id, al.details,
               NULLIF(trim(COALESCE(al.details->>'reason', al.details->>'notes', '')), '') AS reason,
               al.created_at
        FROM public.audit_logs al
        WHERE (NULLIF(trim(COALESCE(p_admin_user_id, '')), '') IS NULL OR al.admin_user_id = p_admin_user_id)
          AND (NULLIF(trim(COALESCE(p_action, '')), '') IS NULL OR al.action = p_action)
          AND (NULLIF(trim(COALESCE(p_target_type, '')), '') IS NULL OR al.target_type = p_target_type)
          AND (v_from IS NULL OR al.created_at >= v_from)
          AND (v_to   IS NULL OR al.created_at <  v_to)
          AND (v_q IS NULL OR al.action ILIKE '%' || v_q || '%' ESCAPE '\'
                         OR al.target_id ILIKE '%' || v_q || '%' ESCAPE '\'
                         OR COALESCE(al.admin_name, '') ILIKE '%' || v_q || '%' ESCAPE '\'
                         OR COALESCE(al.details->>'reason', '') ILIKE '%' || v_q || '%' ESCAPE '\')
        ORDER BY al.created_at DESC, al.id DESC
        LIMIT v_size OFFSET v_offset
    ) t;

    RETURN jsonb_build_object('rows', v_rows, 'total', v_total, 'page', v_page, 'page_size', v_size);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_audit_logs_page(TEXT, TEXT, TEXT, DATE, DATE, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_audit_logs_page(TEXT, TEXT, TEXT, DATE, DATE, TEXT, INTEGER, INTEGER) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.log_audit_csv_export_secure(
    p_filters JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT;
BEGIN
    PERFORM public.require_admin_permission_aal2('audit.view');
    SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor;

    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::text,
        COALESCE(v_actor_name, 'Admin'),
        'EXPORT_AUDIT_LOG',
        'AUDIT_LOG',
        'CSV_EXPORT',
        COALESCE(p_filters, '{}'::jsonb),
        clock_timestamp()
    );

    RETURN jsonb_build_object('success', TRUE);
END;
$$;

REVOKE ALL ON FUNCTION public.log_audit_csv_export_secure(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_audit_csv_export_secure(JSONB) TO authenticated, service_role;
