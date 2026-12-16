-- ============================================================================
-- P5-2 (Part 2): Unified Support Inbox RPCs, Order 360, Audience Messaging,
--                SLA Pause/Resume, PII Reveal Audit, CSAT & Self-Help Search
-- ============================================================================

-- Helper: pause/resume SLA clock on status transitions
CREATE OR REPLACE FUNCTION public._apply_support_case_sla_transition(
    p_case_id UUID,
    p_next_status TEXT,
    p_is_staff_reply BOOLEAN DEFAULT FALSE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_sc RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_paused_sec INTEGER := 0;
BEGIN
    SELECT * INTO v_sc FROM public.support_cases WHERE id = p_case_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 CASE_NOT_FOUND: Support case % not found.', p_case_id;
    END IF;

    -- Leaving a paused status -> add paused duration & shift SLA deadlines forward
    IF v_sc.sla_paused_at IS NOT NULL
       AND p_next_status NOT IN ('WAITING_CUSTOMER', 'WAITING_RESTAURANT') THEN
        v_paused_sec := GREATEST(0, EXTRACT(EPOCH FROM (v_now - v_sc.sla_paused_at))::INTEGER);
        UPDATE public.support_cases
        SET sla_paused_seconds = sla_paused_seconds + v_paused_sec,
            sla_paused_at = NULL,
            first_response_due_at = CASE
                WHEN first_responded_at IS NULL THEN first_response_due_at + make_interval(secs => v_paused_sec)
                ELSE first_response_due_at
            END,
            resolution_due_at = resolution_due_at + make_interval(secs => v_paused_sec)
        WHERE id = p_case_id;
    END IF;

    -- Entering a paused status -> record pause timestamp
    IF p_next_status IN ('WAITING_CUSTOMER', 'WAITING_RESTAURANT')
       AND v_sc.status NOT IN ('WAITING_CUSTOMER', 'WAITING_RESTAURANT') THEN
        UPDATE public.support_cases
        SET sla_paused_at = v_now
        WHERE id = p_case_id;
    END IF;

    UPDATE public.support_cases
    SET status = p_next_status,
        first_responded_at = CASE
            WHEN p_is_staff_reply AND first_responded_at IS NULL THEN v_now
            ELSE first_responded_at
        END,
        resolved_at = CASE
            WHEN p_next_status = 'RESOLVED' THEN COALESCE(resolved_at, v_now)
            ELSE resolved_at
        END,
        closed_at = CASE
            WHEN p_next_status = 'CLOSED' THEN COALESCE(closed_at, v_now)
            ELSE closed_at
        END,
        updated_at = v_now
    WHERE id = p_case_id;
END;
$$;

REVOKE ALL ON FUNCTION public._apply_support_case_sla_transition(UUID, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;

-- 1. Admin Inbox List (support.view for general queues, moderation.act for MODERATION queue)
CREATE OR REPLACE FUNCTION public.get_admin_support_inbox(
    p_queue    TEXT DEFAULT 'ALL',
    p_source   TEXT DEFAULT NULL,
    p_priority TEXT DEFAULT NULL,
    p_status   TEXT DEFAULT NULL,
    p_search   TEXT DEFAULT NULL,
    p_limit    INTEGER DEFAULT 50,
    p_offset   INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_now TIMESTAMPTZ := clock_timestamp();
    v_queue TEXT := upper(COALESCE(p_queue, 'ALL'));
    v_search TEXT := lower(trim(COALESCE(p_search, '')));
    v_rows JSONB := '[]'::jsonb;
    v_counts JSONB;
BEGIN
    IF v_queue = 'MODERATION' THEN
        PERFORM public.require_admin_permission_aal2('moderation.act');
    ELSE
        PERFORM public.require_admin_permission_aal2('support.view');
    END IF;

    SELECT jsonb_build_object(
        'unassigned', COUNT(*) FILTER (WHERE source <> 'REVIEW_REPORT' AND assigned_to IS NULL AND status NOT IN ('RESOLVED', 'CLOSED')),
        'mine',       COUNT(*) FILTER (WHERE source <> 'REVIEW_REPORT' AND assigned_to = v_uid AND status NOT IN ('RESOLVED', 'CLOSED')),
        'breaching',  COUNT(*) FILTER (WHERE source <> 'REVIEW_REPORT' AND is_backfilled = FALSE AND status NOT IN ('RESOLVED', 'CLOSED', 'WAITING_CUSTOMER', 'WAITING_RESTAURANT') AND ((first_responded_at IS NULL AND first_response_due_at < v_now) OR resolution_due_at < v_now)),
        'waiting',    COUNT(*) FILTER (WHERE source <> 'REVIEW_REPORT' AND status IN ('WAITING_CUSTOMER', 'WAITING_RESTAURANT')),
        'moderation', COUNT(*) FILTER (WHERE source = 'REVIEW_REPORT' AND status NOT IN ('RESOLVED', 'CLOSED'))
    )
    INTO v_counts
    FROM public.support_cases;

    SELECT COALESCE(jsonb_agg(row_obj), '[]'::jsonb)
    INTO v_rows
    FROM (
        SELECT jsonb_build_object(
            'id', sc.id,
            'case_number', sc.case_number,
            'source', sc.source,
            'source_id', sc.source_id,
            'requester_type', sc.requester_type,
            'requester_name', p.full_name,
            'requester_phone_masked', public._mask_phone_for_receipt(p.phone),
            'order_id', sc.order_id,
            'order_number', o.order_number,
            'restaurant_id', sc.restaurant_id,
            'restaurant_name', r.name,
            'category', sc.category,
            'subject', sc.subject,
            'priority', sc.priority,
            'status', sc.status,
            'assigned_to', sc.assigned_to,
            'assignee_name', ap.full_name,
            'first_response_due_at', sc.first_response_due_at,
            'resolution_due_at', sc.resolution_due_at,
            'first_responded_at', sc.first_responded_at,
            'resolved_at', sc.resolved_at,
            'sla_paused_at', sc.sla_paused_at,
            'is_backfilled', sc.is_backfilled,
            'is_breaching', (
                sc.is_backfilled = FALSE
                AND sc.status NOT IN ('RESOLVED', 'CLOSED', 'WAITING_CUSTOMER', 'WAITING_RESTAURANT')
                AND ((sc.first_responded_at IS NULL AND sc.first_response_due_at < v_now) OR sc.resolution_due_at < v_now)
            ),
            'created_at', sc.created_at
        ) AS row_obj
        FROM public.support_cases sc
        LEFT JOIN public.profiles p ON p.id = sc.requester_user_id
        LEFT JOIN public.profiles ap ON ap.id = sc.assigned_to
        LEFT JOIN public.orders o ON o.id = sc.order_id
        LEFT JOIN public.restaurants r ON r.id = sc.restaurant_id
        WHERE (
            (v_queue = 'MODERATION' AND sc.source = 'REVIEW_REPORT')
            OR (v_queue <> 'MODERATION' AND sc.source <> 'REVIEW_REPORT')
        )
        AND (
            v_queue IN ('ALL', 'MODERATION')
            OR (v_queue = 'UNASSIGNED' AND sc.assigned_to IS NULL AND sc.status NOT IN ('RESOLVED', 'CLOSED'))
            OR (v_queue = 'MINE' AND sc.assigned_to = v_uid AND sc.status NOT IN ('RESOLVED', 'CLOSED'))
            OR (v_queue = 'BREACHING' AND sc.is_backfilled = FALSE AND sc.status NOT IN ('RESOLVED', 'CLOSED', 'WAITING_CUSTOMER', 'WAITING_RESTAURANT') AND ((sc.first_responded_at IS NULL AND sc.first_response_due_at < v_now) OR sc.resolution_due_at < v_now))
            OR (v_queue = 'WAITING' AND sc.status IN ('WAITING_CUSTOMER', 'WAITING_RESTAURANT'))
        )
        AND (p_source IS NULL OR sc.source = p_source)
        AND (p_priority IS NULL OR sc.priority = p_priority)
        AND (p_status IS NULL OR sc.status = p_status)
        AND (
            v_search = ''
            OR lower(sc.case_number) LIKE '%' || v_search || '%'
            OR lower(COALESCE(o.order_number, '')) LIKE '%' || v_search || '%'
            OR lower(COALESCE(sc.subject, '')) LIKE '%' || v_search || '%'
            OR right(regexp_replace(COALESCE(p.phone, ''), '\D', '', 'g'), 4) = right(regexp_replace(v_search, '\D', '', 'g'), 4)
        )
        ORDER BY
            CASE sc.priority WHEN 'P1' THEN 1 WHEN 'P2' THEN 2 WHEN 'P3' THEN 3 ELSE 4 END ASC,
            sc.resolution_due_at ASC
        LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100)
        OFFSET GREATEST(COALESCE(p_offset, 0), 0)
    ) q;

    RETURN jsonb_build_object('cases', v_rows, 'counts', v_counts);
END;
$$;

-- 2. Admin Case Detail + Order 360 (masked phone only; raw phone requires reveal_support_case_pii_secure)
CREATE OR REPLACE FUNCTION public.get_admin_support_case_detail(p_case_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_sc RECORD;
    v_order_360 JSONB := NULL;
    v_messages JSONB := '[]'::jsonb;
    v_prev_cases JSONB := '[]'::jsonb;
    v_saved_replies JSONB := '[]'::jsonb;
    v_req RECORD;
BEGIN
    SELECT * INTO v_sc FROM public.support_cases WHERE id = p_case_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 CASE_NOT_FOUND: Support case % not found.', p_case_id;
    END IF;

    IF v_sc.source = 'REVIEW_REPORT' THEN
        PERFORM public.require_admin_permission_aal2('moderation.act');
    ELSE
        PERFORM public.require_admin_permission_aal2('support.view');
    END IF;

    SELECT full_name, public._mask_phone_for_receipt(phone) AS phone_masked
    INTO v_req
    FROM public.profiles WHERE id = v_sc.requester_user_id;

    IF v_sc.order_id IS NOT NULL THEN
        SELECT jsonb_build_object(
            'order', jsonb_build_object(
                'id', o.id,
                'order_number', o.order_number,
                'status', o.status,
                'payment_status', o.payment_status,
                'payment_method', o.payment_method,
                'dining_option', o.dining_option,
                'subtotal_tzs', o.subtotal_tzs,
                'delivery_fee_tzs', o.delivery_fee_tzs,
                'service_fee_tzs', o.service_fee_tzs,
                'total_tzs', o.total_tzs,
                'created_at', o.created_at,
                'promised_at', o.promised_at
            ),
            'restaurant', (SELECT jsonb_build_object('id', r.id, 'name', r.name) FROM public.restaurants r WHERE r.id = o.restaurant_id),
            'items', COALESCE((
                SELECT jsonb_agg(jsonb_build_object('name', COALESCE(oi.item_name_snapshot, oi.item_name), 'quantity', oi.quantity, 'total_price_tzs', oi.total_price_tzs))
                FROM public.order_items oi WHERE oi.order_id = o.id
            ), '[]'::jsonb),
            'payments', COALESCE((
                SELECT jsonb_agg(jsonb_build_object('id', py.id, 'amount_tzs', py.amount_tzs, 'status', py.status, 'provider', py.provider, 'merchant_reference', py.merchant_reference, 'created_at', py.created_at))
                FROM public.payments py WHERE py.order_id = o.id
            ), '[]'::jsonb),
            'refunds', COALESCE((
                SELECT jsonb_agg(jsonb_build_object('id', rr.id, 'requested_amount_tzs', rr.requested_amount_tzs, 'status', rr.status, 'created_at', rr.created_at))
                FROM public.refund_requests rr WHERE rr.order_id = o.id
            ), '[]'::jsonb)
        )
        INTO v_order_360
        FROM public.orders o
        WHERE o.id = v_sc.order_id;
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', m.id,
            'author_type', m.author_type,
            'author_user_id', m.author_user_id,
            'author_name', mp.full_name,
            'audience', m.audience,
            'body', m.body,
            'attachment_paths', m.attachment_paths,
            'created_at', m.created_at
        ) ORDER BY m.created_at ASC
    ), '[]'::jsonb)
    INTO v_messages
    FROM public.support_case_messages m
    LEFT JOIN public.profiles mp ON mp.id = m.author_user_id
    WHERE m.case_id = p_case_id;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', pc.id, 'case_number', pc.case_number, 'source', pc.source,
            'subject', pc.subject, 'status', pc.status, 'priority', pc.priority, 'created_at', pc.created_at
        ) ORDER BY pc.created_at DESC
    ), '[]'::jsonb)
    INTO v_prev_cases
    FROM public.support_cases pc
    WHERE pc.requester_user_id = v_sc.requester_user_id
      AND pc.id <> p_case_id
      AND pc.source <> 'REVIEW_REPORT'
    LIMIT 10;

    SELECT COALESCE(jsonb_agg(to_jsonb(sr) ORDER BY sr.title_en ASC), '[]'::jsonb)
    INTO v_saved_replies
    FROM public.support_saved_replies sr
    WHERE sr.is_active = TRUE;

    RETURN jsonb_build_object(
        'case', to_jsonb(v_sc) || jsonb_build_object('requester_name', v_req.full_name, 'requester_phone_masked', v_req.phone_masked),
        'order_360', v_order_360,
        'messages', v_messages,
        'previous_cases', v_prev_cases,
        'saved_replies', v_saved_replies
    );
END;
$$;

-- 3. Assign, Status, Staff Reply, PII Reveal
CREATE OR REPLACE FUNCTION public.assign_support_case_secure(
    p_case_id     UUID,
    p_assignee_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_sc RECORD;
    v_target UUID := COALESCE(p_assignee_id, auth.uid());
BEGIN
    SELECT * INTO v_sc FROM public.support_cases WHERE id = p_case_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '404 CASE_NOT_FOUND: Support case % not found.', p_case_id; END IF;

    IF v_sc.source = 'REVIEW_REPORT' THEN
        PERFORM public.require_admin_permission_aal2('moderation.act');
    ELSE
        PERFORM public.require_admin_permission_aal2('support.reply');
    END IF;

    UPDATE public.support_cases
    SET assigned_to = v_target,
        status = CASE WHEN status = 'NEW' THEN 'OPEN' ELSE status END,
        updated_at = clock_timestamp()
    WHERE id = p_case_id;

    RETURN jsonb_build_object('success', TRUE, 'case_id', p_case_id, 'assigned_to', v_target);
END;
$$;

CREATE OR REPLACE FUNCTION public.update_support_case_status_secure(
    p_case_id UUID,
    p_status  TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_sc RECORD;
BEGIN
    SELECT * INTO v_sc FROM public.support_cases WHERE id = p_case_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '404 CASE_NOT_FOUND: Support case % not found.', p_case_id; END IF;

    IF v_sc.source = 'REVIEW_REPORT' THEN
        PERFORM public.require_admin_permission_aal2('moderation.act');
    ELSE
        PERFORM public.require_admin_permission_aal2('support.reply');
    END IF;

    IF p_status NOT IN ('NEW', 'OPEN', 'WAITING_CUSTOMER', 'WAITING_RESTAURANT', 'RESOLVED', 'CLOSED') THEN
        RAISE EXCEPTION '400 INVALID_STATUS: Unsupported case status %.', p_status;
    END IF;

    PERFORM public._apply_support_case_sla_transition(p_case_id, p_status, FALSE);

    RETURN jsonb_build_object('success', TRUE, 'case_id', p_case_id, 'status', p_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.reply_support_case_secure(
    p_case_id          UUID,
    p_audience         TEXT,
    p_body             TEXT,
    p_attachment_paths TEXT[] DEFAULT '{}'::TEXT[],
    p_next_status      TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_sc RECORD;
    v_recent_cnt INTEGER := 0;
    v_msg_id UUID;
    v_status TEXT;
    v_owner_id UUID;
BEGIN
    SELECT * INTO v_sc FROM public.support_cases WHERE id = p_case_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '404 CASE_NOT_FOUND: Support case % not found.', p_case_id; END IF;

    IF v_sc.source = 'REVIEW_REPORT' THEN
        PERFORM public.require_admin_permission_aal2('moderation.act');
    ELSE
        PERFORM public.require_admin_permission_aal2('support.reply');
    END IF;

    IF p_audience NOT IN ('CUSTOMER', 'RESTAURANT', 'STAFF') THEN
        RAISE EXCEPTION '400 INVALID_AUDIENCE: Audience must be CUSTOMER, RESTAURANT, or STAFF.';
    END IF;
    IF p_body IS NULL OR length(trim(p_body)) < 1 THEN
        RAISE EXCEPTION '400 BODY_REQUIRED: Message body is required.';
    END IF;
    IF COALESCE(array_length(p_attachment_paths, 1), 0) > 3 THEN
        RAISE EXCEPTION '400 MAX_ATTACHMENTS_EXCEEDED: Maximum 3 attachments per message.';
    END IF;

    IF v_uid IS NOT NULL THEN
        SELECT COUNT(*) INTO v_recent_cnt
        FROM public.support_case_messages
        WHERE author_user_id = v_uid
          AND created_at >= (clock_timestamp() - INTERVAL '1 minute');
        IF v_recent_cnt >= 10 THEN
            RAISE EXCEPTION '429 SUPPORT_RATE_LIMIT: Maximum 10 messages per minute.';
        END IF;
    END IF;

    INSERT INTO public.support_case_messages (
        case_id, author_type, author_user_id, audience, body, attachment_paths
    ) VALUES (
        p_case_id, 'STAFF', v_uid, p_audience, trim(p_body), COALESCE(p_attachment_paths, '{}'::TEXT[])
    ) RETURNING id INTO v_msg_id;

    v_status := COALESCE(
        p_next_status,
        CASE
            WHEN p_audience = 'CUSTOMER' THEN 'WAITING_CUSTOMER'
            WHEN p_audience = 'RESTAURANT' THEN 'WAITING_RESTAURANT'
            WHEN v_sc.status = 'NEW' THEN 'OPEN'
            ELSE v_sc.status
        END
    );

    PERFORM public._apply_support_case_sla_transition(p_case_id, v_status, p_audience <> 'STAFF');

    IF p_audience = 'CUSTOMER' AND v_sc.requester_type = 'CUSTOMER' THEN
        INSERT INTO public.notifications (user_id, type, category, title_en, title_sw, message_en, message_sw, order_id, data)
        VALUES (
            v_sc.requester_user_id, 'SUPPORT_CASE_REPLY', 'SYSTEM',
            'Support replied: ' || v_sc.case_number, 'Msaada umejibu: ' || v_sc.case_number,
            left(trim(p_body), 160), left(trim(p_body), 160),
            v_sc.order_id, jsonb_build_object('case_id', p_case_id, 'case_number', v_sc.case_number)
        );
        INSERT INTO public.notification_event_outbox (event_type, aggregate_type, aggregate_id, payload, idempotency_key)
        VALUES (
            'SYSTEM_ANNOUNCEMENT'::public.notification_event_type_enum, 'SUPPORT_CASE', p_case_id::TEXT,
            jsonb_build_object('recipient_user_id', v_sc.requester_user_id, 'title_en', 'Support replied: ' || v_sc.case_number, 'title_sw', 'Msaada umejibu: ' || v_sc.case_number, 'body', left(trim(p_body), 160)),
            'case_reply:' || v_msg_id::TEXT
        );
    ELSIF p_audience = 'RESTAURANT' AND v_sc.restaurant_id IS NOT NULL THEN
        SELECT owner_id INTO v_owner_id FROM public.restaurants WHERE id = v_sc.restaurant_id;
        IF v_owner_id IS NOT NULL THEN
            INSERT INTO public.notifications (user_id, type, category, title_en, title_sw, message_en, message_sw, restaurant_id, order_id, data)
            VALUES (
                v_owner_id, 'SUPPORT_CASE_REPLY', 'RESTAURANT',
                'MloHub Support: ' || v_sc.case_number, 'Msaada wa MloHub: ' || v_sc.case_number,
                left(trim(p_body), 160), left(trim(p_body), 160),
                v_sc.restaurant_id, v_sc.order_id, jsonb_build_object('case_id', p_case_id, 'case_number', v_sc.case_number)
            );
        END IF;
    END IF;

    RETURN jsonb_build_object('success', TRUE, 'message_id', v_msg_id, 'status', v_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.reveal_support_case_pii_secure(
    p_case_id UUID,
    p_reason  TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_sc RECORD;
    v_phone TEXT;
    v_email TEXT;
BEGIN
    PERFORM public.require_admin_permission_aal2('pii.reveal');

    IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
        RAISE EXCEPTION '400 REASON_REQUIRED: Reason (min 5 chars) is required to reveal PII.';
    END IF;

    SELECT * INTO v_sc FROM public.support_cases WHERE id = p_case_id;
    IF NOT FOUND THEN RAISE EXCEPTION '404 CASE_NOT_FOUND: Support case % not found.', p_case_id; END IF;

    SELECT phone, email INTO v_phone, v_email FROM public.profiles WHERE id = v_sc.requester_user_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'),
        'REVEAL_SUPPORT_CASE_PII',
        'SUPPORT_CASE',
        p_case_id::TEXT,
        jsonb_build_object('case_number', v_sc.case_number, 'reason', trim(p_reason))
    );

    RETURN jsonb_build_object('success', TRUE, 'phone', v_phone, 'email', v_email);
END;
$$;

-- 4. Help Articles & Saved Replies Management + SLA Targets
CREATE OR REPLACE FUNCTION public.upsert_help_article_secure(
    p_id           UUID DEFAULT NULL,
    p_slug         TEXT DEFAULT NULL,
    p_topic        TEXT DEFAULT 'payment',
    p_title_en     TEXT DEFAULT '',
    p_title_sw     TEXT DEFAULT '',
    p_body_en      TEXT DEFAULT '',
    p_body_sw      TEXT DEFAULT '',
    p_is_published BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_id UUID;
BEGIN
    PERFORM public.require_admin_permission_aal2('support.reply');

    IF p_id IS NOT NULL THEN
        UPDATE public.help_articles
        SET topic = p_topic, title_en = p_title_en, title_sw = p_title_sw,
            body_en = p_body_en, body_sw = p_body_sw, is_published = COALESCE(p_is_published, TRUE),
            updated_by = auth.uid(), updated_at = clock_timestamp()
        WHERE id = p_id
        RETURNING id INTO v_id;
    ELSE
        INSERT INTO public.help_articles (slug, topic, title_en, title_sw, body_en, body_sw, is_published, updated_by)
        VALUES (COALESCE(NULLIF(trim(p_slug), ''), 'art-' || substr(gen_random_uuid()::TEXT, 1, 8)), p_topic, p_title_en, p_title_sw, p_body_en, p_body_sw, COALESCE(p_is_published, TRUE), auth.uid())
        RETURNING id INTO v_id;
    END IF;

    RETURN jsonb_build_object('success', TRUE, 'id', v_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_support_saved_reply_secure(
    p_id       UUID DEFAULT NULL,
    p_slug     TEXT DEFAULT NULL,
    p_title_en TEXT DEFAULT '',
    p_title_sw TEXT DEFAULT '',
    p_body_en  TEXT DEFAULT '',
    p_body_sw  TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_id UUID;
BEGIN
    PERFORM public.require_admin_permission_aal2('support.reply');

    IF p_id IS NOT NULL THEN
        UPDATE public.support_saved_replies
        SET title_en = p_title_en, title_sw = p_title_sw, body_en = p_body_en, body_sw = p_body_sw, updated_at = clock_timestamp()
        WHERE id = p_id
        RETURNING id INTO v_id;
    ELSE
        INSERT INTO public.support_saved_replies (slug, title_en, title_sw, body_en, body_sw)
        VALUES (COALESCE(NULLIF(trim(p_slug), ''), 'sr-' || substr(gen_random_uuid()::TEXT, 1, 8)), p_title_en, p_title_sw, p_body_en, p_body_sw)
        RETURNING id INTO v_id;
    END IF;

    RETURN jsonb_build_object('success', TRUE, 'id', v_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.update_support_sla_targets_secure(
    p_fr_p1  INTEGER, p_fr_p2  INTEGER, p_fr_p3  INTEGER, p_fr_p4  INTEGER,
    p_res_p1 INTEGER, p_res_p2 INTEGER, p_res_p3 INTEGER, p_res_p4 INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    PERFORM public.require_admin_permission_aal2('settings.edit');

    UPDATE public.platform_operational_settings
    SET sla_first_response_p1_min = p_fr_p1,
        sla_first_response_p2_min = p_fr_p2,
        sla_first_response_p3_min = p_fr_p3,
        sla_first_response_p4_min = p_fr_p4,
        sla_resolution_p1_min     = p_res_p1,
        sla_resolution_p2_min     = p_res_p2,
        sla_resolution_p3_min     = p_res_p3,
        sla_resolution_p4_min     = p_res_p4,
        updated_by = auth.uid(),
        updated_at = clock_timestamp(),
        change_reason = 'Updated support SLA targets'
    WHERE id = TRUE;

    RETURN jsonb_build_object('success', TRUE);
END;
$$;

-- 5. Customer / Restaurant / Public RPCs
CREATE OR REPLACE FUNCTION public.create_support_case_secure(
    p_source           TEXT,
    p_category         TEXT,
    p_subject          TEXT,
    p_body             TEXT,
    p_order_id         VARCHAR(80) DEFAULT NULL,
    p_restaurant_id    VARCHAR(80) DEFAULT NULL,
    p_attachment_paths TEXT[] DEFAULT '{}'::TEXT[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_req_type TEXT;
    v_open_cnt INTEGER := 0;
    v_case_id UUID;
    v_case_no VARCHAR(30);
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;
    IF p_source NOT IN ('SUPPORT_REQUEST', 'RESTAURANT_HELP') THEN
        RAISE EXCEPTION '400 INVALID_SOURCE: Source must be SUPPORT_REQUEST or RESTAURANT_HELP.';
    END IF;
    IF p_subject IS NULL OR length(trim(p_subject)) < 3 THEN
        RAISE EXCEPTION '400 SUBJECT_REQUIRED: Subject must be at least 3 characters.';
    END IF;
    IF p_body IS NULL OR length(trim(p_body)) < 5 THEN
        RAISE EXCEPTION '400 BODY_REQUIRED: Description must be at least 5 characters.';
    END IF;
    IF COALESCE(array_length(p_attachment_paths, 1), 0) > 3 THEN
        RAISE EXCEPTION '400 MAX_ATTACHMENTS_EXCEEDED: Maximum 3 attachments per message.';
    END IF;

    IF p_source = 'RESTAURANT_HELP' THEN
        IF p_restaurant_id IS NULL OR NOT public.is_restaurant_member(p_restaurant_id) THEN
            RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
        END IF;
        v_req_type := 'RESTAURANT';
        SELECT COUNT(*) INTO v_open_cnt
        FROM public.support_cases
        WHERE requester_type = 'RESTAURANT'
          AND restaurant_id = p_restaurant_id
          AND status NOT IN ('RESOLVED', 'CLOSED');
        IF v_open_cnt >= 10 THEN
            RAISE EXCEPTION '409 TOO_MANY_OPEN_CASES: Maximum 10 open support cases per restaurant.';
        END IF;
    ELSE
        v_req_type := 'CUSTOMER';
        SELECT COUNT(*) INTO v_open_cnt
        FROM public.support_cases
        WHERE requester_type = 'CUSTOMER'
          AND requester_user_id = v_uid
          AND status NOT IN ('RESOLVED', 'CLOSED');
        IF v_open_cnt >= 5 THEN
            RAISE EXCEPTION '409 TOO_MANY_OPEN_CASES: Maximum 5 open support cases per customer.';
        END IF;
    END IF;

    v_case_id := public._create_support_case_internal(
        p_source, NULL, v_req_type, v_uid, p_order_id, p_restaurant_id,
        p_category, trim(p_subject), trim(p_body), clock_timestamp(), FALSE
    );

    IF COALESCE(array_length(p_attachment_paths, 1), 0) > 0 THEN
        UPDATE public.support_case_messages
        SET attachment_paths = p_attachment_paths
        WHERE id = (SELECT id FROM public.support_case_messages WHERE case_id = v_case_id ORDER BY created_at ASC LIMIT 1);
    END IF;

    SELECT case_number INTO v_case_no FROM public.support_cases WHERE id = v_case_id;
    RETURN jsonb_build_object('success', TRUE, 'case_id', v_case_id, 'case_number', v_case_no);
END;
$$;

CREATE OR REPLACE FUNCTION public.list_my_support_cases(
    p_restaurant_id VARCHAR(80) DEFAULT NULL,
    p_limit         INTEGER DEFAULT 30
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_rows JSONB := '[]'::jsonb;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION '401 Unauthorized: Authentication required.'; END IF;

    IF p_restaurant_id IS NOT NULL THEN
        IF NOT public.is_restaurant_member(p_restaurant_id) THEN
            RAISE EXCEPTION '403 Forbidden: Restaurant membership required.';
        END IF;
        SELECT COALESCE(jsonb_agg(to_jsonb(sc) ORDER BY sc.updated_at DESC), '[]'::jsonb)
        INTO v_rows
        FROM (
            SELECT id, case_number, source, category, subject, priority, status, order_id, restaurant_id, csat_rating, resolved_at, created_at, updated_at
            FROM public.support_cases
            WHERE restaurant_id = p_restaurant_id
              AND (requester_type = 'RESTAURANT' OR source IN ('ORDER_ISSUE', 'CASH_INCIDENT', 'DISPUTE'))
            ORDER BY updated_at DESC
            LIMIT LEAST(GREATEST(COALESCE(p_limit, 30), 1), 100)
        ) sc;
    ELSE
        SELECT COALESCE(jsonb_agg(to_jsonb(sc) ORDER BY sc.updated_at DESC), '[]'::jsonb)
        INTO v_rows
        FROM (
            SELECT id, case_number, source, category, subject, priority, status, order_id, restaurant_id, csat_rating, resolved_at, created_at, updated_at
            FROM public.support_cases
            WHERE requester_type = 'CUSTOMER' AND requester_user_id = v_uid
            ORDER BY updated_at DESC
            LIMIT LEAST(GREATEST(COALESCE(p_limit, 30), 1), 100)
        ) sc;
    END IF;

    RETURN jsonb_build_object('cases', v_rows);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_support_case_detail(p_case_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_sc RECORD;
    v_is_customer BOOLEAN := FALSE;
    v_is_restaurant BOOLEAN := FALSE;
    v_audience TEXT;
    v_messages JSONB := '[]'::jsonb;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION '401 Unauthorized: Authentication required.'; END IF;

    SELECT * INTO v_sc FROM public.support_cases WHERE id = p_case_id;
    IF NOT FOUND THEN RAISE EXCEPTION '404 CASE_NOT_FOUND: Support case % not found.', p_case_id; END IF;

    v_is_customer := (v_sc.requester_type = 'CUSTOMER' AND v_sc.requester_user_id = v_uid);
    v_is_restaurant := (v_sc.restaurant_id IS NOT NULL AND public.is_restaurant_member(v_sc.restaurant_id)
                        AND (v_sc.requester_type = 'RESTAURANT' OR v_sc.source IN ('ORDER_ISSUE', 'CASH_INCIDENT', 'DISPUTE')));

    IF NOT v_is_customer AND NOT v_is_restaurant THEN
        RAISE EXCEPTION '403 Forbidden: Access denied to support case.';
    END IF;

    v_audience := CASE WHEN v_is_customer THEN 'CUSTOMER' ELSE 'RESTAURANT' END;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', m.id, 'author_type', m.author_type, 'audience', m.audience,
            'body', m.body, 'attachment_paths', m.attachment_paths, 'created_at', m.created_at
        ) ORDER BY m.created_at ASC
    ), '[]'::jsonb)
    INTO v_messages
    FROM public.support_case_messages m
    WHERE m.case_id = p_case_id AND m.audience = v_audience;

    RETURN jsonb_build_object('case', to_jsonb(v_sc), 'messages', v_messages);
END;
$$;

CREATE OR REPLACE FUNCTION public.post_support_case_reply_secure(
    p_case_id          UUID,
    p_body             TEXT,
    p_attachment_paths TEXT[] DEFAULT '{}'::TEXT[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_sc RECORD;
    v_is_customer BOOLEAN := FALSE;
    v_is_restaurant BOOLEAN := FALSE;
    v_recent_cnt INTEGER := 0;
    v_msg_id UUID;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION '401 Unauthorized: Authentication required.'; END IF;
    IF p_body IS NULL OR length(trim(p_body)) < 1 THEN
        RAISE EXCEPTION '400 BODY_REQUIRED: Message body is required.';
    END IF;
    IF COALESCE(array_length(p_attachment_paths, 1), 0) > 3 THEN
        RAISE EXCEPTION '400 MAX_ATTACHMENTS_EXCEEDED: Maximum 3 attachments per message.';
    END IF;

    SELECT * INTO v_sc FROM public.support_cases WHERE id = p_case_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '404 CASE_NOT_FOUND: Support case % not found.', p_case_id; END IF;
    IF v_sc.status = 'CLOSED' THEN
        RAISE EXCEPTION '409 CASE_CLOSED: Closed cases cannot receive new replies.';
    END IF;

    v_is_customer := (v_sc.requester_type = 'CUSTOMER' AND v_sc.requester_user_id = v_uid);
    v_is_restaurant := (v_sc.restaurant_id IS NOT NULL AND public.is_restaurant_member(v_sc.restaurant_id));

    IF NOT v_is_customer AND NOT v_is_restaurant THEN
        RAISE EXCEPTION '403 Forbidden: Access denied to support case.';
    END IF;

    SELECT COUNT(*) INTO v_recent_cnt
    FROM public.support_case_messages
    WHERE author_user_id = v_uid
      AND created_at >= (clock_timestamp() - INTERVAL '1 minute');
    IF v_recent_cnt >= 10 THEN
        RAISE EXCEPTION '429 SUPPORT_RATE_LIMIT: Maximum 10 messages per minute.';
    END IF;

    INSERT INTO public.support_case_messages (
        case_id, author_type, author_user_id, audience, body, attachment_paths
    ) VALUES (
        p_case_id,
        CASE WHEN v_is_customer THEN 'CUSTOMER' ELSE 'RESTAURANT' END,
        v_uid,
        CASE WHEN v_is_customer THEN 'CUSTOMER' ELSE 'RESTAURANT' END,
        trim(p_body),
        COALESCE(p_attachment_paths, '{}'::TEXT[])
    ) RETURNING id INTO v_msg_id;

    IF v_sc.status IN ('WAITING_CUSTOMER', 'WAITING_RESTAURANT', 'RESOLVED') THEN
        PERFORM public._apply_support_case_sla_transition(p_case_id, 'OPEN', FALSE);
    END IF;

    RETURN jsonb_build_object('success', TRUE, 'message_id', v_msg_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_support_case_csat_secure(
    p_case_id UUID,
    p_rating  SMALLINT,
    p_comment TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_sc RECORD;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION '401 Unauthorized: Authentication required.'; END IF;
    IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN
        RAISE EXCEPTION '400 INVALID_RATING: CSAT rating must be between 1 and 5.';
    END IF;

    SELECT * INTO v_sc FROM public.support_cases WHERE id = p_case_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '404 CASE_NOT_FOUND: Support case % not found.', p_case_id; END IF;

    IF NOT (
        (v_sc.requester_type = 'CUSTOMER' AND v_sc.requester_user_id = v_uid)
        OR (v_sc.requester_type = 'RESTAURANT' AND v_sc.restaurant_id IS NOT NULL AND public.is_restaurant_member(v_sc.restaurant_id))
    ) THEN
        RAISE EXCEPTION '403 Forbidden: Only the case requester can submit satisfaction rating.';
    END IF;

    IF v_sc.status NOT IN ('RESOLVED', 'CLOSED') THEN
        RAISE EXCEPTION '409 CASE_NOT_RESOLVED: CSAT can only be submitted after case resolution.';
    END IF;

    IF v_sc.csat_submitted_at IS NOT NULL THEN
        RAISE EXCEPTION '409 CSAT_ALREADY_SUBMITTED: Satisfaction rating already submitted.';
    END IF;

    UPDATE public.support_cases
    SET csat_rating = p_rating,
        csat_comment = NULLIF(trim(COALESCE(p_comment, '')), ''),
        csat_submitted_at = clock_timestamp(),
        updated_at = clock_timestamp()
    WHERE id = p_case_id;

    RETURN jsonb_build_object('success', TRUE, 'case_id', p_case_id, 'csat_rating', p_rating);
END;
$$;

CREATE OR REPLACE FUNCTION public.search_help_articles(
    p_query TEXT DEFAULT '',
    p_topic TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY a.sort_order ASC, a.title_en ASC), '[]'::jsonb)
    FROM public.help_articles a
    WHERE a.is_published = TRUE
      AND (p_topic IS NULL OR a.topic = p_topic)
      AND (
          COALESCE(trim(p_query), '') = ''
          OR a.title_en ILIKE '%' || trim(p_query) || '%'
          OR a.title_sw ILIKE '%' || trim(p_query) || '%'
          OR a.body_en  ILIKE '%' || trim(p_query) || '%'
          OR a.body_sw  ILIKE '%' || trim(p_query) || '%'
      );
$$;

REVOKE ALL ON FUNCTION public.get_admin_support_inbox(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_support_inbox(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER) TO authenticated;
REVOKE ALL ON FUNCTION public.get_admin_support_case_detail(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_support_case_detail(UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.assign_support_case_secure(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_support_case_secure(UUID, UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.update_support_case_status_secure(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_support_case_status_secure(UUID, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.reply_support_case_secure(UUID, TEXT, TEXT, TEXT[], TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reply_support_case_secure(UUID, TEXT, TEXT, TEXT[], TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.reveal_support_case_pii_secure(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reveal_support_case_pii_secure(UUID, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.upsert_help_article_secure(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_help_article_secure(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;
REVOKE ALL ON FUNCTION public.upsert_support_saved_reply_secure(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_support_saved_reply_secure(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.update_support_sla_targets_secure(INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_support_sla_targets_secure(INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER) TO authenticated;
REVOKE ALL ON FUNCTION public.create_support_case_secure(TEXT, TEXT, TEXT, TEXT, VARCHAR, VARCHAR, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_support_case_secure(TEXT, TEXT, TEXT, TEXT, VARCHAR, VARCHAR, TEXT[]) TO authenticated;
REVOKE ALL ON FUNCTION public.list_my_support_cases(VARCHAR, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_my_support_cases(VARCHAR, INTEGER) TO authenticated;
REVOKE ALL ON FUNCTION public.get_my_support_case_detail(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_support_case_detail(UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.post_support_case_reply_secure(UUID, TEXT, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.post_support_case_reply_secure(UUID, TEXT, TEXT[]) TO authenticated;
REVOKE ALL ON FUNCTION public.submit_support_case_csat_secure(UUID, SMALLINT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_support_case_csat_secure(UUID, SMALLINT, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.search_help_articles(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_help_articles(TEXT, TEXT) TO anon, authenticated;
