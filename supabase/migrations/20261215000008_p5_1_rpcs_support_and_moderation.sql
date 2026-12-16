-- ============================================================================
-- P5-1: Support & Moderation Admin RPCs
-- ============================================================================

-- Source: 20261211000005_admin_live_ops_board_and_paginated_orders.sql -> permission: pii.reveal
CREATE OR REPLACE FUNCTION public.admin_inspect_order_pii_secure(
    p_order_id VARCHAR(80)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_order RECORD;
    v_items JSONB;
    v_issues JSONB;
    v_refunds JSONB;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.has_admin_permission('pii.reveal') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    SELECT
        o.*,
        r.name AS restaurant_name,
        rb.name AS branch_name,
        COALESCE(NULLIF(trim(rb.contact_phone), ''), NULLIF(trim(rb.phone), '')) AS branch_contact_phone,
        p.full_name AS customer_name,
        COALESCE(NULLIF(trim(o.customer_phone), ''), NULLIF(trim(p.phone), '')) AS resolved_customer_phone
    INTO v_order
    FROM public.orders o
    LEFT JOIN public.restaurants r ON r.id = o.restaurant_id
    LEFT JOIN public.restaurant_branches rb ON rb.id = o.branch_id
    LEFT JOIN public.profiles p ON p.id = o.user_id
    WHERE o.id = p_order_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Order % not found.', p_order_id;
    END IF;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', oi.id,
        'name', COALESCE(oi.item_name_snapshot, oi.item_name),
        'quantity', oi.quantity,
        'unit_price_tzs', oi.unit_price_tzs,
        'total_price_tzs', oi.total_price_tzs
    )), '[]'::jsonb)
    INTO v_items
    FROM public.order_items oi
    WHERE oi.order_id = p_order_id;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', iss.id,
        'issue_type', iss.issue_type,
        'status', iss.status,
        'description', iss.description,
        'created_at', iss.created_at
    ) ORDER BY iss.created_at DESC), '[]'::jsonb)
    INTO v_issues
    FROM public.order_issues iss
    WHERE iss.order_id = p_order_id;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', rr.id,
        'status', rr.status::TEXT,
        'requested_amount_tzs', rr.requested_amount_tzs,
        'reason_code', rr.reason_code,
        'requested_at', rr.requested_at
    ) ORDER BY rr.requested_at DESC), '[]'::jsonb)
    INTO v_refunds
    FROM public.refund_requests rr
    WHERE rr.order_id = p_order_id;

    IF v_actor IS NOT NULL THEN
        INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
        VALUES (
            v_actor,
            'ADMIN_VIEW_ORDER_PII',
            'ORDER',
            p_order_id,
            jsonb_build_object(
                'order_number', v_order.order_number,
                'viewed_fields', ARRAY['customer_name', 'customer_phone', 'delivery_address']
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'order_id', v_order.id,
        'order_number', v_order.order_number,
        'status', v_order.status::TEXT,
        'payment_status', v_order.payment_status::TEXT,
        'dining_option', v_order.dining_option,
        'subtotal_tzs', v_order.subtotal_tzs,
        'delivery_fee_tzs', v_order.delivery_fee_tzs,
        'service_fee_tzs', v_order.service_fee_tzs,
        'total_tzs', v_order.total_tzs,
        'restaurant_id', v_order.restaurant_id,
        'restaurant_name', v_order.restaurant_name,
        'branch_id', v_order.branch_id,
        'branch_name', v_order.branch_name,
        'branch_contact_phone', v_order.branch_contact_phone,
        'customer_name', v_order.customer_name,
        'customer_phone', v_order.resolved_customer_phone,
        'delivery_address', v_order.delivery_address,
        'special_instructions', v_order.special_instructions,
        'cancellation_source', v_order.cancellation_source,
        'cancellation_reason', v_order.cancellation_reason,
        'accept_by_at', v_order.accept_by_at,
        'estimated_ready_at', v_order.estimated_ready_at,
        'created_at', v_order.created_at,
        'items', v_items,
        'issues', v_issues,
        'refunds', v_refunds
    );
END;
$$;

-- Source: 20261130000005_order_issues_safe_cancel_and_photos.sql -> permission: support.reply
CREATE OR REPLACE FUNCTION public.resolve_issue_admin_secure(
    p_issue_id UUID,
    p_action VARCHAR(30),
    p_amount_tzs BIGINT DEFAULT NULL,
    p_responsibility VARCHAR(20) DEFAULT 'PLATFORM',
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_issue RECORD;
    v_order RECORD;
    v_payment RECORD;
    v_snapshot RECORD;
    v_prior_refunds BIGINT := 0;
    v_delivery_share BIGINT := 0;
    v_max_allowed BIGINT := 0;
    v_refund_amount BIGINT := 0;
    v_refund_id UUID := NULL;
    v_idempotency_key TEXT;
    v_new_status VARCHAR(30);
    v_resp_enum public.refund_responsibility_enum;
BEGIN
    IF v_actor IS NULL AND auth.role() <> 'service_role' THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    IF auth.role() <> 'service_role' AND NOT public.has_admin_permission('support.reply') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator role required.';
    END IF;

    SELECT * INTO v_issue
    FROM public.order_issues
    WHERE id = p_issue_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Issue % not found.', p_issue_id;
    END IF;

    IF v_issue.status NOT IN ('OPEN', 'ESCALATED') THEN
        RAISE EXCEPTION '400 Bad Request: Cannot resolve issue in status %.', v_issue.status;
    END IF;

    IF p_action NOT IN ('REFUND_FULL', 'REFUND_PARTIAL', 'REJECT') THEN
        RAISE EXCEPTION '400 Bad Request: Invalid admin action %.', p_action;
    END IF;

    -- Responsibility strictly PLATFORM or RESTAURANT (SHARED dropped for pilot)
    IF p_action IN ('REFUND_FULL', 'REFUND_PARTIAL') THEN
        IF p_responsibility NOT IN ('PLATFORM', 'RESTAURANT') THEN
            RAISE EXCEPTION '400 Bad Request: Responsibility must be PLATFORM or RESTAURANT.';
        END IF;
        v_resp_enum := p_responsibility::public.refund_responsibility_enum;
    END IF;

    IF p_action = 'REJECT' THEN
        UPDATE public.order_issues
        SET status = 'DECLINED',
            admin_resolution_action = 'REJECT',
            admin_note = p_note,
            admin_resolved_at = clock_timestamp(),
            admin_resolved_by = v_actor,
            updated_at = clock_timestamp()
        WHERE id = p_issue_id;

        v_new_status := 'DECLINED';
    ELSE
        SELECT * INTO v_order FROM public.orders WHERE id = v_issue.order_id;

        SELECT * INTO v_payment
        FROM public.payments
        WHERE order_id = v_issue.order_id
          AND status = 'SUCCESS'
        ORDER BY paid_at DESC NULLS LAST, created_at DESC
        LIMIT 1;

        IF NOT FOUND THEN
            RAISE EXCEPTION '400 Bad Request: Order has no successful payment to refund.';
        END IF;

        SELECT COALESCE(SUM(COALESCE(approved_amount_tzs, requested_amount_tzs)), 0)
        INTO v_prior_refunds
        FROM public.refund_requests
        WHERE order_id = v_issue.order_id
          AND status IN ('APPROVED', 'PROVIDER_PROCESSING', 'REFUNDED', 'PARTIALLY_REFUNDED');

        IF p_responsibility = 'RESTAURANT' THEN
            SELECT * INTO v_snapshot
            FROM public.order_financial_snapshots
            WHERE order_id = v_issue.order_id;

            IF FOUND THEN
                v_delivery_share := COALESCE(v_snapshot.restaurant_delivery_fee_tzs, 0);
            END IF;

            v_max_allowed := GREATEST(0, (v_order.subtotal_tzs + v_delivery_share) - v_prior_refunds);
        ELSE
            -- PLATFORM can refund up to total captured payment minus earlier refunds (including service fee)
            v_max_allowed := GREATEST(0, v_payment.amount_tzs - v_prior_refunds);
        END IF;

        IF p_action = 'REFUND_FULL' THEN
            v_refund_amount := v_max_allowed;
        ELSE
            v_refund_amount := COALESCE(p_amount_tzs, v_issue.claim_amount_tzs);
            IF v_refund_amount > v_max_allowed THEN
                RAISE EXCEPTION '400 Bad Request: Requested refund % TZS exceeds allowable max % TZS for responsibility %.',
                    v_refund_amount, v_max_allowed, p_responsibility;
            END IF;
        END IF;

        IF v_refund_amount <= 0 THEN
            RAISE EXCEPTION '400 Bad Request: Maximum available refund is 0 TZS.';
        END IF;

        v_idempotency_key := 'admin_resolve_' || p_issue_id || '_' || p_action;
        v_refund_id := public._create_approved_refund_request(
            v_payment.id,
            v_issue.order_id,
            v_issue.customer_id,
            v_issue.restaurant_id,
            v_refund_amount,
            v_resp_enum,
            'ADMIN_' || p_action,
            COALESCE(p_note, 'Admin resolved issue: ' || p_action),
            v_idempotency_key,
            v_issue.items,
            v_actor
        );

        UPDATE public.order_issues
        SET status = 'RESOLVED',
            admin_resolution_action = p_action,
            admin_resolution_amount_tzs = v_refund_amount,
            admin_resolution_responsibility = p_responsibility,
            admin_note = p_note,
            refund_request_id = v_refund_id,
            admin_resolved_at = clock_timestamp(),
            admin_resolved_by = v_actor,
            updated_at = clock_timestamp()
        WHERE id = p_issue_id;

        v_new_status := 'RESOLVED';
    END IF;

    -- Emit notification outbox event for customer
    INSERT INTO public.notification_event_outbox (
        event_type,
        aggregate_type,
        aggregate_id,
        priority,
        communication_class,
        idempotency_key,
        payload
    ) VALUES (
        'ORDER_ISSUE_RESPONDED',
        'ORDER',
        v_issue.order_id,
        'HIGH',
        'TRANSACTIONAL',
        'notif_admin_resolve_' || p_issue_id || '_' || v_new_status,
        jsonb_build_object(
            'order_id', v_issue.order_id,
            'issue_id', p_issue_id,
            'action', p_action,
            'responsibility', p_responsibility,
            'note', p_note,
            'status', v_new_status,
            'refund_id', v_refund_id,
            'refund_amount_tzs', v_refund_amount
        )
    ) ON CONFLICT (idempotency_key) DO NOTHING;

    RETURN jsonb_build_object(
        'success', TRUE,
        'issue_id', p_issue_id,
        'status', v_new_status,
        'action', p_action,
        'refund_request_id', v_refund_id,
        'refund_amount_tzs', v_refund_amount
    );
END;
$$;

-- Source: 20261214000007_p4_2_cash_on_delivery.sql -> permission: support.reply
CREATE OR REPLACE FUNCTION public.admin_waive_cash_incident_secure(
    p_incident_id UUID,
    p_note TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_inc RECORD;
BEGIN
    PERFORM public.require_admin_permission_aal2('support.reply');

    IF p_note IS NULL OR length(trim(p_note)) < 5 THEN
        RAISE EXCEPTION '400 Bad Request: Waiver note (min 5 chars) is required.';
    END IF;

    SELECT * INTO v_inc FROM public.customer_cash_incidents WHERE id = p_incident_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Cash incident % does not exist.', p_incident_id;
    END IF;

    UPDATE public.customer_cash_incidents
    SET admin_waived = TRUE,
        admin_reviewed_at = clock_timestamp(),
        admin_reviewed_by = v_uid,
        admin_note = trim(p_note)
    WHERE id = p_incident_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'),
        'WAIVE_CASH_INCIDENT',
        'CUSTOMER_CASH_INCIDENT',
        p_incident_id::TEXT,
        jsonb_build_object('customer_user_id', v_inc.customer_user_id, 'order_id', v_inc.order_id, 'note', trim(p_note))
    );

    RETURN jsonb_build_object('success', TRUE, 'incident_id', p_incident_id, 'admin_waived', TRUE);
END;
$$;

-- Source: 20260927000200_security_aal2_ratelimits.sql -> permission: support.refund_request
CREATE OR REPLACE FUNCTION public.request_refund_admin_secure(
    p_payment_id           VARCHAR(80),
    p_requested_amount_tzs BIGINT,
    p_reason_code          VARCHAR(50),
    p_reason_detail        TEXT,
    p_idempotency_key      TEXT,
    p_admin_user_id        UUID,
    p_affected_items       JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_payment RECORD;
    v_existing_refund RECORD;
    v_already_refunded BIGINT := 0;
    v_refund_id UUID := gen_random_uuid();
BEGIN
    PERFORM public.require_admin_permission_aal2('support.refund_request');

    IF p_admin_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Admin user ID required.';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = p_admin_user_id
          AND (role IN ('ADMIN','SUPER_ADMIN') OR roles && ARRAY['ADMIN'::public.user_role_enum, 'SUPER_ADMIN'::public.user_role_enum])
    ) THEN
        RAISE EXCEPTION '403 Forbidden: Only platform admins may use request_refund_admin_secure.';
    END IF;

    SELECT id, status INTO v_existing_refund
    FROM public.refund_requests
    WHERE idempotency_key = p_idempotency_key
    LIMIT 1;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'success',           true,
            'refund_request_id', v_existing_refund.id,
            'status',            v_existing_refund.status,
            'idempotent',        true
        );
    END IF;

    SELECT * INTO v_payment
    FROM public.payments
    WHERE id = p_payment_id
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Payment % does not exist.', p_payment_id;
    END IF;

    IF v_payment.status NOT IN ('SUCCESS','CAPTURED','PAID','REFUNDED','PARTIALLY_REFUNDED') THEN
        RAISE EXCEPTION '400 Bad Request: Cannot refund payment in status %.', v_payment.status;
    END IF;

    SELECT COALESCE(SUM(requested_amount_tzs), 0) INTO v_already_refunded
    FROM public.refund_requests
    WHERE payment_id = p_payment_id
      AND status IN ('APPROVED','PROVIDER_PROCESSING','REFUNDED','PARTIALLY_REFUNDED','REQUESTED');

    IF (v_already_refunded + p_requested_amount_tzs) > v_payment.amount_tzs THEN
        RAISE EXCEPTION '400 Bad Request: Requested refund (%) would exceed payment amount (%). Already requested/refunded: %.',
            p_requested_amount_tzs, v_payment.amount_tzs, v_already_refunded;
    END IF;

    IF p_requested_amount_tzs <= 0 THEN
        RAISE EXCEPTION '400 Bad Request: Refund amount must be positive.';
    END IF;

    INSERT INTO public.refund_requests (
        payment_id,
        order_id,
        customer_user_id,
        restaurant_id,
        requested_amount_tzs,
        reason_code,
        reason_detail,
        status,
        requested_by,
        idempotency_key,
        affected_items
    ) VALUES (
        p_payment_id,
        v_payment.order_id,
        v_payment.user_id,
        v_payment.restaurant_id,
        p_requested_amount_tzs,
        p_reason_code,
        p_reason_detail,
        'REQUESTED',
        p_admin_user_id,
        p_idempotency_key,
        p_affected_items
    )
    RETURNING id INTO v_refund_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        p_admin_user_id, 'ADMIN_REFUND_REQUEST', 'PAYMENT', p_payment_id,
        jsonb_build_object(
            'refund_request_id',    v_refund_id,
            'requested_amount_tzs', p_requested_amount_tzs,
            'reason_code',          p_reason_code,
            'idempotency_key',      p_idempotency_key
        )
    );

    RETURN jsonb_build_object(
        'success',           true,
        'refund_request_id', v_refund_id,
        'status',            'REQUESTED',
        'requested_amount_tzs', p_requested_amount_tzs
    );
END;
$$;

-- Source: 20260927000200_security_aal2_ratelimits.sql -> permission: users.suspend
CREATE OR REPLACE FUNCTION public.suspend_user_profile_secure(
    p_user_id UUID,
    p_should_suspend BOOLEAN,
    p_reason TEXT DEFAULT 'Terms of service review'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT;
    v_target_role TEXT;
    v_new_status TEXT;
BEGIN
    PERFORM public.require_admin_permission_aal2('users.suspend');

    SELECT role INTO v_target_role FROM public.profiles WHERE id = p_user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: User profile % not found.', p_user_id;
    END IF;

    IF v_target_role IN ('ADMIN', 'SUPER_ADMIN') AND NOT public.has_admin_permission('users.suspend') THEN
        RAISE EXCEPTION '403 Forbidden: Only SUPER_ADMIN can suspend platform administrators.';
    END IF;

    v_new_status := CASE WHEN p_should_suspend THEN 'SUSPENDED' ELSE 'ACTIVE' END;

    UPDATE public.profiles
    SET
        status = v_new_status,
        updated_at = clock_timestamp()
    WHERE id = p_user_id;

    SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor;

    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::text,
        COALESCE(v_actor_name, 'Admin'),
        CASE WHEN p_should_suspend THEN 'SUSPEND_USER' ELSE 'UNSUSPEND_USER' END,
        'USER',
        p_user_id::text,
        jsonb_build_object(
            'target_user_id', p_user_id,
            'target_role', v_target_role,
            'reason', p_reason,
            'new_status', v_new_status
        ),
        clock_timestamp()
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'user_id', p_user_id,
        'status', v_new_status
    );
END;
$$;

-- Source: 20260923000004_admin_final_truth_security_closure.sql -> permission: moderation.act
CREATE OR REPLACE FUNCTION public.resolve_data_report_secure(
    p_report_id UUID,
    p_status VARCHAR(30),
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT;
    v_rep RECORD;
BEGIN
    IF v_actor IS NULL OR NOT public.has_admin_permission('moderation.act') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
    END IF;

    IF p_status NOT IN ('INVESTIGATING', 'RESOLVED', 'REJECTED') THEN
        RAISE EXCEPTION '400 Bad Request: Invalid report status %.', p_status;
    END IF;

    SELECT * INTO v_rep FROM public.data_reports WHERE id = p_report_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Data report % not found.', p_report_id;
    END IF;

    UPDATE public.data_reports
    SET status = p_status,
        resolution_notes = p_notes,
        resolved_by = v_actor,
        resolved_at = clock_timestamp(),
        updated_at = clock_timestamp()
    WHERE id = p_report_id;

    SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor;

    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::text,
        COALESCE(v_actor_name, 'Admin'),
        'RESOLVE_DATA_REPORT',
        'DATA_REPORT',
        p_report_id::text,
        jsonb_build_object(
            'status', p_status,
            'notes', p_notes,
            'restaurant_id', v_rep.restaurant_id
        ),
        clock_timestamp()
    );

    RETURN jsonb_build_object('success', TRUE, 'report_id', p_report_id, 'status', p_status);
END;
$$;

-- Source: 20260918000004_pack4d_reviews_trust.sql -> permission: moderation.act
CREATE OR REPLACE FUNCTION public.moderate_review_secure(
    p_review_id VARCHAR(80),
    p_outcome public.review_moderation_outcome_enum,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_rev RECORD;
    v_case RECORD;
    v_new_vis public.review_visibility_status_enum;
    v_new_mod public.review_moderation_status_enum;
    v_item RECORD;
BEGIN
    IF NOT public.has_admin_permission('moderation.act') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required to moderate reviews.';
    END IF;

    SELECT * INTO v_rev
    FROM public.reviews
    WHERE id = p_review_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Review % does not exist.', p_review_id;
    END IF;

    SELECT * INTO v_case
    FROM public.review_moderation_cases
    WHERE review_id = p_review_id;

    CASE p_outcome
        WHEN 'NO_VIOLATION', 'KEEP_PUBLISHED', 'RESTORE' THEN
            v_new_vis := 'PUBLISHED';
            v_new_mod := 'APPROVED';
        WHEN 'HIDE_PENDING_REVIEW' THEN
            v_new_vis := 'HIDDEN';
            v_new_mod := 'UNDER_REVIEW';
        WHEN 'REMOVE_POLICY' THEN
            v_new_vis := 'REMOVED_POLICY';
            v_new_mod := 'REJECTED';
        WHEN 'WARN_AUTHOR', 'RESTRICT_REVIEWING' THEN
            v_new_vis := v_rev.visibility_status;
            v_new_mod := 'UNDER_REVIEW';
    END CASE;

    UPDATE public.reviews
    SET visibility_status = v_new_vis,
        moderation_status = v_new_mod,
        updated_at = clock_timestamp()
    WHERE id = p_review_id;

    IF v_case.id IS NOT NULL THEN
        UPDATE public.review_moderation_cases
        SET status = 'RESOLVED',
            resolved_at = clock_timestamp(),
            resolution_code = p_outcome,
            resolution_notes = p_notes
        WHERE id = v_case.id;

        INSERT INTO public.review_moderation_events (
            case_id, review_id, actor_user_id, actor_type, action, reason_code, metadata
        ) VALUES (
            v_case.id, p_review_id, v_user_id, 'ADMIN', 'MODERATION_RESOLVED', p_outcome::text,
            jsonb_build_object('notes', p_notes, 'new_visibility', v_new_vis, 'new_moderation', v_new_mod)
        );
    END IF;

    -- Recalculate restaurant aggregates
    PERFORM public.refresh_restaurant_rating_aggregate(v_rev.restaurant_id);

    -- Recalculate all affected dish aggregates
    FOR v_item IN SELECT menu_item_id FROM public.review_item_ratings WHERE review_id = p_review_id LOOP
        PERFORM public.refresh_dish_rating_aggregate(v_item.menu_item_id);
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'review_id', p_review_id,
        'visibility_status', v_new_vis,
        'moderation_status', v_new_mod,
        'outcome', p_outcome
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- ----------------------------------------------------------------------------
-- 14. EXTEND DISCOVERY ENGINE (search_food_discovery)
-- ----------------------------------------------------------------------------
-- Preserves all 29 existing return columns exactly, seamlessly integrating
-- restaurant_rating_aggregates and dish_rating_aggregates for robust ranking.

-- Source: 20260918000004_pack4d_reviews_trust.sql -> permission: moderation.act
CREATE OR REPLACE FUNCTION public.edit_review_secure(
    p_review_id VARCHAR(80),
    p_overall_rating INTEGER,
    p_title TEXT DEFAULT NULL,
    p_comment TEXT DEFAULT NULL,
    p_aspect_ratings JSONB DEFAULT NULL,
    p_tags JSONB DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_rev RECORD;
    v_old_version_num INTEGER := 1;
    v_asp_snapshot JSONB := '[]'::jsonb;
    v_tag_snapshot JSONB := '[]'::jsonb;
    v_asp RECORD;
    v_tag_code TEXT;
    v_clean_title VARCHAR(150);
    v_clean_comment TEXT;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required.';
    END IF;

    SELECT * INTO v_rev
    FROM public.reviews
    WHERE id = p_review_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Review % does not exist.', p_review_id;
    END IF;

    IF v_rev.user_id != v_user_id AND NOT public.has_admin_permission('moderation.act') THEN
        RAISE EXCEPTION '403 Forbidden: Only the review author can edit this review.';
    END IF;

    IF v_rev.visibility_status = 'DELETED_BY_AUTHOR' THEN
        RAISE EXCEPTION '400 Bad Request: Cannot edit a deleted review.';
    END IF;

    IF p_overall_rating < 1 OR p_overall_rating > 5 THEN
        RAISE EXCEPTION '400 Bad Request: overall_rating must be between 1 and 5.';
    END IF;

    -- Text safety
    IF p_title IS NOT NULL THEN
        IF p_title ~* '<[a-z/][^>]*>' OR p_title ~* 'javascript:' THEN
            RAISE EXCEPTION '400 Bad Request: HTML tags and executable scripts are prohibited.';
        END IF;
        v_clean_title := substring(trim(p_title) from 1 for 150);
    END IF;

    IF p_comment IS NOT NULL THEN
        IF p_comment ~* '<[a-z/][^>]*>' OR p_comment ~* 'javascript:' THEN
            RAISE EXCEPTION '400 Bad Request: HTML tags and executable scripts are prohibited.';
        END IF;
        v_clean_comment := trim(p_comment);
    END IF;

    -- Snapshot existing aspects & tags
    SELECT COALESCE(jsonb_agg(jsonb_build_object('aspect_type', aspect_type, 'rating_value', rating_value)), '[]'::jsonb)
    INTO v_asp_snapshot
    FROM public.review_aspect_ratings WHERE review_id = p_review_id;

    SELECT COALESCE(jsonb_agg(tag_code), '[]'::jsonb)
    INTO v_tag_snapshot
    FROM public.review_tags WHERE review_id = p_review_id;

    SELECT COALESCE(MAX(version_number), 0) + 1 INTO v_old_version_num
    FROM public.review_versions WHERE review_id = p_review_id;

    -- Persist previous version
    INSERT INTO public.review_versions (
        review_id, version_number, overall_rating, title, body,
        aspect_snapshot, tag_snapshot, editor_user_id, edited_at
    ) VALUES (
        p_review_id, v_old_version_num, v_rev.rating, v_rev.title, v_rev.comment,
        v_asp_snapshot, v_tag_snapshot, v_user_id, clock_timestamp()
    );

    -- Update review
    UPDATE public.reviews
    SET rating = p_overall_rating,
        title = v_clean_title,
        comment = v_clean_comment,
        edited_at = clock_timestamp(),
        updated_at = clock_timestamp()
    WHERE id = p_review_id;

    -- Update aspects if passed
    IF p_aspect_ratings IS NOT NULL THEN
        DELETE FROM public.review_aspect_ratings WHERE review_id = p_review_id;
        FOR v_asp IN SELECT * FROM jsonb_to_recordset(p_aspect_ratings) AS x(aspect_type TEXT, rating_value INTEGER) LOOP
            IF v_asp.rating_value >= 1 AND v_asp.rating_value <= 5 THEN
                INSERT INTO public.review_aspect_ratings (
                    review_id, aspect_type, rating_value
                ) VALUES (
                    p_review_id, v_asp.aspect_type::public.review_aspect_type_enum, v_asp.rating_value
                );
            END IF;
        END LOOP;
    END IF;

    -- Update tags if passed
    IF p_tags IS NOT NULL THEN
        DELETE FROM public.review_tags WHERE review_id = p_review_id;
        FOR v_tag_code IN SELECT jsonb_array_elements_text(p_tags) LOOP
            INSERT INTO public.review_tags (
                review_id, tag_code
            ) VALUES (
                p_review_id, v_tag_code::public.review_tag_code_enum
            );
        END LOOP;
    END IF;

    -- Recalculate aggregates atomically
    IF v_rev.visibility_status = 'PUBLISHED' THEN
        PERFORM public.refresh_restaurant_rating_aggregate(v_rev.restaurant_id);
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'review_id', p_review_id,
        'version_number', v_old_version_num,
        'new_rating', p_overall_rating
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- D. Delete Review (Soft Delete by Author)

-- Source: 20260918000004_pack4d_reviews_trust.sql -> permission: moderation.act
CREATE OR REPLACE FUNCTION public.delete_review_secure(p_review_id VARCHAR(80))
RETURNS JSONB AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_rev RECORD;
    v_item RECORD;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required.';
    END IF;

    SELECT * INTO v_rev
    FROM public.reviews
    WHERE id = p_review_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Review % does not exist.', p_review_id;
    END IF;

    IF v_rev.user_id != v_user_id AND NOT public.has_admin_permission('moderation.act') THEN
        RAISE EXCEPTION '403 Forbidden: Only the review author or platform admin can delete this review.';
    END IF;

    -- Soft delete to preserve audit history and avoid ghost aggregates
    UPDATE public.reviews
    SET visibility_status = 'DELETED_BY_AUTHOR',
        deleted_at = clock_timestamp(),
        updated_at = clock_timestamp()
    WHERE id = p_review_id;

    -- Recalculate restaurant aggregates
    PERFORM public.refresh_restaurant_rating_aggregate(v_rev.restaurant_id);

    -- Recalculate all affected dish aggregates
    FOR v_item IN SELECT menu_item_id FROM public.review_item_ratings WHERE review_id = p_review_id LOOP
        PERFORM public.refresh_dish_rating_aggregate(v_item.menu_item_id);
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'review_id', p_review_id,
        'status', 'DELETED_BY_AUTHOR'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- E. Respond to Review Secure (Merchant Public Response)
