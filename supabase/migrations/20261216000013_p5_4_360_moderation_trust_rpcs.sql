-- ============================================================================
-- P5-4: Customer & Restaurant 360, Moderation & Trust Signals
-- Migration 2: RPCs for 360 views, moderation, suspension, cash block, trust signals
-- ============================================================================

-- Helper for masking phone/email in Customer 360 default view
CREATE OR REPLACE FUNCTION public._mask_phone(p_phone TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_clean TEXT := trim(COALESCE(p_phone, ''));
BEGIN
    IF length(v_clean) = 0 THEN
        RETURN NULL;
    END IF;
    IF length(v_clean) <= 6 THEN
        RETURN repeat('*', length(v_clean));
    END IF;
    RETURN substr(v_clean, 1, 4) || ' **** ' || right(v_clean, 3);
END;
$$;

CREATE OR REPLACE FUNCTION public._mask_email(p_email TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_clean TEXT := trim(COALESCE(p_email, ''));
    v_at INTEGER;
BEGIN
    IF length(v_clean) = 0 THEN
        RETURN NULL;
    END IF;
    v_at := position('@' IN v_clean);
    IF v_at <= 2 THEN
        RETURN '***' || CASE WHEN v_at > 0 THEN substr(v_clean, v_at) ELSE '' END;
    END IF;
    RETURN substr(v_clean, 1, 1) || '***' || substr(v_clean, v_at);
END;
$$;

-- 1. Recreate suspend_user_profile_secure (from 20261215000008_p5_1_rpcs_support_and_moderation.sql)
--    Diff: restrict to customer-only accounts (refuse admin roles or active restaurant members with 403 USE_STAFF_OR_RESTAURANT_SUSPEND)
--    and send an in-app notification to the user.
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
    v_target_roles public.user_role_enum[];
    v_new_status TEXT;
    v_is_staff BOOLEAN := FALSE;
    v_is_rest_member BOOLEAN := FALSE;
BEGIN
    PERFORM public.require_admin_permission_aal2('users.suspend');

    SELECT role::TEXT, roles INTO v_target_role, v_target_roles
    FROM public.profiles
    WHERE id = p_user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: User profile % not found.', p_user_id;
    END IF;

    v_is_staff := (
        COALESCE(v_target_role, '') IN ('ADMIN', 'SUPER_ADMIN', 'OPERATIONS', 'SUPPORT', 'FINANCE', 'MODERATOR', 'ONBOARDING', 'VIEWER')
        OR EXISTS (
            SELECT 1
            FROM unnest(COALESCE(v_target_roles, '{}'::public.user_role_enum[])) r
            WHERE r::TEXT IN ('ADMIN', 'SUPER_ADMIN', 'OPERATIONS', 'SUPPORT', 'FINANCE', 'MODERATOR', 'ONBOARDING', 'VIEWER')
        )
    );

    SELECT EXISTS (
        SELECT 1
        FROM public.restaurant_members rm
        WHERE rm.user_id = p_user_id
          AND rm.is_active = TRUE
          AND rm.status = 'ACTIVE'
    ) INTO v_is_rest_member;

    IF v_is_staff OR v_is_rest_member THEN
        RAISE EXCEPTION '403 USE_STAFF_OR_RESTAURANT_SUSPEND: Staff and active restaurant members must be suspended through staff or restaurant management.';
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

    INSERT INTO public.notifications (
        user_id, type, category, title_en, title_sw, message_en, message_sw, data
    ) VALUES (
        p_user_id,
        CASE WHEN p_should_suspend THEN 'ACCOUNT_SUSPENDED' ELSE 'ACCOUNT_REACTIVATED' END,
        'SYSTEM'::public.notification_category_enum,
        CASE WHEN p_should_suspend THEN 'Account suspended' ELSE 'Account reactivated' END,
        CASE WHEN p_should_suspend THEN 'Akaunti imesimamishwa' ELSE 'Akaunti imefunguliwa tena' END,
        CASE WHEN p_should_suspend THEN 'Your MloHub account has been suspended. Contact support for help.' ELSE 'Your MloHub account has been reactivated.' END,
        CASE WHEN p_should_suspend THEN 'Akaunti yako ya MloHub imesimamishwa. Wasiliana na msaada kwa maelezo.' ELSE 'Akaunti yako ya MloHub imefunguliwa tena.' END,
        jsonb_build_object('status', v_new_status)
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'user_id', p_user_id,
        'status', v_new_status
    );
END;
$$;

REVOKE ALL ON FUNCTION public.suspend_user_profile_secure(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.suspend_user_profile_secure(UUID, BOOLEAN, TEXT) TO authenticated, service_role;

-- 2. Reactivate restaurant (complement to suspend_restaurant_secure)
CREATE OR REPLACE FUNCTION public.reactivate_restaurant_secure(
    p_restaurant_id VARCHAR(80),
    p_reason TEXT DEFAULT 'Compliance restored'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT;
    v_rest RECORD;
BEGIN
    PERFORM public.require_admin_permission_aal2('restaurants.suspend');

    SELECT id, name INTO v_rest
    FROM public.restaurants
    WHERE id = p_restaurant_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % not found.', p_restaurant_id;
    END IF;

    UPDATE public.restaurants
    SET is_active = TRUE,
        is_published = TRUE,
        verification_status = 'VERIFIED',
        updated_at = clock_timestamp()
    WHERE id = p_restaurant_id;

    SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor;

    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::text,
        COALESCE(v_actor_name, 'Admin'),
        'REACTIVATE_RESTAURANT',
        'RESTAURANT',
        p_restaurant_id,
        jsonb_build_object('restaurant_name', v_rest.name, 'reason', p_reason),
        clock_timestamp()
    );

    RETURN jsonb_build_object('success', TRUE, 'restaurant_id', p_restaurant_id, 'is_active', TRUE);
END;
$$;

REVOKE ALL ON FUNCTION public.reactivate_restaurant_secure(VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reactivate_restaurant_secure(VARCHAR, TEXT) TO authenticated, service_role;

-- 3. Manual block/unblock customer cash on delivery
CREATE OR REPLACE FUNCTION public.block_customer_cash_secure(
    p_user_id UUID,
    p_block_days INTEGER DEFAULT 30,
    p_reason TEXT DEFAULT 'Manual cash review'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT;
    v_until TIMESTAMPTZ;
BEGIN
    PERFORM public.require_admin_permission_aal2('users.suspend');

    PERFORM 1 FROM public.profiles WHERE id = p_user_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: User profile % not found.', p_user_id;
    END IF;

    IF p_block_days IS NULL OR p_block_days <= 0 THEN
        v_until := NULL;
    ELSE
        v_until := clock_timestamp() + make_interval(days => p_block_days);
    END IF;

    UPDATE public.profiles
    SET cash_blocked_until = v_until,
        updated_at = clock_timestamp()
    WHERE id = p_user_id;

    SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor;

    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::text,
        COALESCE(v_actor_name, 'Admin'),
        CASE WHEN v_until IS NULL THEN 'UNBLOCK_CUSTOMER_CASH' ELSE 'BLOCK_CUSTOMER_CASH' END,
        'USER',
        p_user_id::text,
        jsonb_build_object('block_days', p_block_days, 'cash_blocked_until', v_until, 'reason', p_reason),
        clock_timestamp()
    );

    RETURN jsonb_build_object('success', TRUE, 'user_id', p_user_id, 'cash_blocked_until', v_until);
END;
$$;

REVOKE ALL ON FUNCTION public.block_customer_cash_secure(UUID, INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.block_customer_cash_secure(UUID, INTEGER, TEXT) TO authenticated, service_role;

-- 4. Add internal note (Customer 360 or Restaurant 360)
CREATE OR REPLACE FUNCTION public.add_360_internal_note_secure(
    p_target_type TEXT,
    p_target_id TEXT,
    p_note TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_note_id UUID;
BEGIN
    PERFORM public.require_admin_permission_aal2('support.reply');

    IF p_target_type NOT IN ('CUSTOMER', 'RESTAURANT') THEN
        RAISE EXCEPTION '400 INVALID_TARGET_TYPE: Target type must be CUSTOMER or RESTAURANT.';
    END IF;
    IF p_note IS NULL OR length(trim(p_note)) < 2 OR length(p_note) > 2000 THEN
        RAISE EXCEPTION '400 INVALID_NOTE: Note must be between 2 and 2000 characters.';
    END IF;

    INSERT INTO public.admin_internal_notes (
        target_type, target_id, author_user_id, note
    ) VALUES (
        p_target_type, p_target_id, v_actor, trim(p_note)
    )
    RETURNING id INTO v_note_id;

    RETURN jsonb_build_object('success', TRUE, 'note_id', v_note_id);
END;
$$;

REVOKE ALL ON FUNCTION public.add_360_internal_note_secure(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_360_internal_note_secure(TEXT, TEXT, TEXT) TO authenticated, service_role;

-- 5. Customer 360 (masked PII by default)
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
        'internal_notes', v_notes
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_customer_360(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_customer_360(UUID) TO authenticated, service_role;

-- 6. Reveal Customer 360 PII (audited, pii.reveal + reason required)
CREATE OR REPLACE FUNCTION public.reveal_customer_360_pii_secure(
    p_user_id UUID,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT;
    v_prof RECORD;
BEGIN
    PERFORM public.require_admin_permission_aal2('pii.reveal');

    IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
        RAISE EXCEPTION '400 REASON_REQUIRED: A reason of at least 5 characters is required to reveal PII.';
    END IF;

    SELECT id, full_name, phone, email
    INTO v_prof
    FROM public.profiles
    WHERE id = p_user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Customer % not found.', p_user_id;
    END IF;

    SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor;

    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::text,
        COALESCE(v_actor_name, 'Admin'),
        'REVEAL_CUSTOMER_360_PII',
        'USER',
        p_user_id::text,
        jsonb_build_object('reason', trim(p_reason)),
        clock_timestamp()
    );

    RETURN jsonb_build_object(
        'user_id', v_prof.id,
        'full_name', v_prof.full_name,
        'phone', v_prof.phone,
        'email', v_prof.email
    );
END;
$$;

REVOKE ALL ON FUNCTION public.reveal_customer_360_pii_secure(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reveal_customer_360_pii_secure(UUID, TEXT) TO authenticated, service_role;

-- 7. Restaurant 360 (balance & invoices gated on finance.view; documents status-only)
CREATE OR REPLACE FUNCTION public.get_admin_restaurant_360(
    p_restaurant_id VARCHAR(80)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rest RECORD;
    v_rating RECORD;
    v_order_stats RECORD;
    v_cases JSONB;
    v_docs JSONB;
    v_staff JSONB;
    v_devices JSONB;
    v_notes JSONB;
    v_can_finance BOOLEAN := FALSE;
    v_finance JSONB := NULL;
    v_invoices JSONB := '[]'::jsonb;
BEGIN
    PERFORM public.require_admin_permission_aal2('support.view');

    SELECT id, name, is_active, is_published, verification_status,
           COALESCE(cash_approved_by_admin, FALSE) AS cash_approved_by_admin,
           COALESCE(cash_suspended_for_debt, FALSE) AS cash_suspended_for_debt,
           created_at
    INTO v_rest
    FROM public.restaurants
    WHERE id = p_restaurant_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % not found.', p_restaurant_id;
    END IF;

    SELECT COALESCE(average_rating, 0.00) AS average_rating,
           COALESCE(verified_review_count, 0) AS verified_review_count
    INTO v_rating
    FROM public.restaurant_rating_aggregates
    WHERE restaurant_id = p_restaurant_id;

    SELECT
        COUNT(*)::INTEGER AS total_orders,
        COUNT(*) FILTER (WHERE o.status = 'CANCELLED'::public.order_status_enum)::INTEGER AS cancelled_orders
    INTO v_order_stats
    FROM public.orders o
    WHERE o.restaurant_id = p_restaurant_id
      AND o.created_at >= clock_timestamp() - INTERVAL '30 days';

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_cases
    FROM (
        SELECT sc.id, sc.case_number, sc.source, sc.subject, sc.status, sc.created_at
        FROM public.support_cases sc
        WHERE sc.restaurant_id = p_restaurant_id
        ORDER BY sc.created_at DESC
        LIMIT 20
    ) t;

    -- Documents: status-only here (NO storage_path returned; viewing requires log_restaurant_document_access_secure)
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_docs
    FROM (
        SELECT rvd.id::TEXT AS doc_id, 'VERIFICATION' AS doc_source,
               rvd.document_type AS doc_type, rvd.verification_status AS status,
               rvd.rejection_reason, rvd.created_at
        FROM public.restaurant_verification_documents rvd
        WHERE rvd.restaurant_id = p_restaurant_id
        UNION ALL
        SELECT rse.id::TEXT AS doc_id, 'STORE_EVIDENCE' AS doc_source,
               rse.kind AS doc_type, rse.status,
               rse.reject_reason AS rejection_reason, rse.created_at
        FROM public.restaurant_store_evidence rse
        WHERE rse.restaurant_id = p_restaurant_id
        ORDER BY created_at DESC
    ) t;

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_staff
    FROM (
        SELECT rm.user_id, COALESCE(p.full_name, 'Staff') AS full_name,
               rm.role::TEXT AS role, rm.status, rm.is_active
        FROM public.restaurant_members rm
        LEFT JOIN public.profiles p ON p.id = rm.user_id
        WHERE rm.restaurant_id = p_restaurant_id
        ORDER BY rm.created_at ASC
    ) t;

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_devices
    FROM (
        SELECT bds.id, bds.branch_id, COALESCE(rb.name, 'Branch') AS branch_name,
               bds.device_label, bds.app_version, bds.last_seen_at
        FROM public.branch_device_sessions bds
        LEFT JOIN public.restaurant_branches rb ON rb.id = bds.branch_id
        WHERE bds.restaurant_id = p_restaurant_id
        ORDER BY bds.last_seen_at DESC
        LIMIT 20
    ) t;

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_notes
    FROM (
        SELECT n.id, n.note, n.created_at, COALESCE(ap.full_name, 'Staff') AS author_name
        FROM public.admin_internal_notes n
        LEFT JOIN public.profiles ap ON ap.id = n.author_user_id
        WHERE n.target_type = 'RESTAURANT' AND n.target_id = p_restaurant_id
        ORDER BY n.created_at DESC
        LIMIT 30
    ) t;

    v_can_finance := public.has_admin_permission('finance.view');
    IF v_can_finance THEN
        SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_invoices
        FROM (
            SELECT inv.id, inv.invoice_number, inv.period_start, inv.period_end,
                   inv.balance_due_tzs, inv.status, inv.issued_at
            FROM public.restaurant_commission_invoices inv
            WHERE inv.restaurant_id = p_restaurant_id
            ORDER BY inv.issued_at DESC
            LIMIT 12
        ) t;

        v_finance := jsonb_build_object(
            'balance', public.get_restaurant_balance(p_restaurant_id),
            'invoices', v_invoices
        );
    END IF;

    RETURN jsonb_build_object(
        'restaurant', jsonb_build_object(
            'id', v_rest.id,
            'name', v_rest.name,
            'is_active', v_rest.is_active,
            'is_published', v_rest.is_published,
            'verification_status', v_rest.verification_status::TEXT,
            'cash_approved_by_admin', v_rest.cash_approved_by_admin,
            'cash_suspended_for_debt', v_rest.cash_suspended_for_debt,
            'created_at', v_rest.created_at
        ),
        'rating', jsonb_build_object(
            'average_rating', COALESCE(v_rating.average_rating, 0.00),
            'verified_review_count', COALESCE(v_rating.verified_review_count, 0)
        ),
        'order_stats', jsonb_build_object(
            'total_orders_30d', COALESCE(v_order_stats.total_orders, 0),
            'cancelled_orders_30d', COALESCE(v_order_stats.cancelled_orders, 0),
            'decline_rate_pct', CASE
                WHEN COALESCE(v_order_stats.total_orders, 0) = 0 THEN 0
                ELSE ROUND((v_order_stats.cancelled_orders::NUMERIC * 100.0) / v_order_stats.total_orders, 1)
            END
        ),
        'open_cases', v_cases,
        'documents', v_docs,
        'staff', v_staff,
        'online_devices', v_devices,
        'can_view_finance', v_can_finance,
        'finance', v_finance,
        'internal_notes', v_notes
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_restaurant_360(VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_restaurant_360(VARCHAR) TO authenticated, service_role;

-- 8. Audited document access for Restaurant 360 (requires restaurants.approve OR pii.reveal)
CREATE OR REPLACE FUNCTION public.log_restaurant_document_access_secure(
    p_doc_source TEXT,
    p_doc_id TEXT,
    p_reason TEXT DEFAULT 'Verification review'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT;
    v_storage_path TEXT;
    v_restaurant_id VARCHAR(80);
    v_doc_type TEXT;
    v_bucket TEXT := 'merchant-documents';
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;
    IF NOT (public.has_admin_permission('restaurants.approve') OR public.has_admin_permission('pii.reveal')) THEN
        RAISE EXCEPTION '403 ADMIN_PERMISSION_REQUIRED: Requires restaurants.approve or pii.reveal permission.';
    END IF;

    IF p_doc_source = 'VERIFICATION' THEN
        SELECT storage_path, restaurant_id, document_type
        INTO v_storage_path, v_restaurant_id, v_doc_type
        FROM public.restaurant_verification_documents
        WHERE id::TEXT = p_doc_id;
    ELSIF p_doc_source = 'STORE_EVIDENCE' THEN
        SELECT storage_path, restaurant_id, kind
        INTO v_storage_path, v_restaurant_id, v_doc_type
        FROM public.restaurant_store_evidence
        WHERE id = p_doc_id;
        v_bucket := 'store-evidence';
    ELSE
        RAISE EXCEPTION '400 INVALID_DOC_SOURCE: Must be VERIFICATION or STORE_EVIDENCE.';
    END IF;

    IF NOT FOUND OR v_storage_path IS NULL THEN
        RAISE EXCEPTION '404 Not Found: Document % not found.', p_doc_id;
    END IF;

    SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor;

    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::text,
        COALESCE(v_actor_name, 'Admin'),
        'VIEW_RESTAURANT_DOCUMENT',
        'RESTAURANT',
        COALESCE(v_restaurant_id, p_doc_id),
        jsonb_build_object('doc_source', p_doc_source, 'doc_id', p_doc_id, 'doc_type', v_doc_type, 'reason', p_reason),
        clock_timestamp()
    );

    RETURN jsonb_build_object(
        'bucket', v_bucket,
        'storage_path', v_storage_path,
        'expires_in_seconds', 300
    );
END;
$$;

REVOKE ALL ON FUNCTION public.log_restaurant_document_access_secure(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_restaurant_document_access_secure(TEXT, TEXT, TEXT) TO authenticated, service_role;

-- 9. Moderation queue (reviews, reports, integrity flags, restaurant replies)
CREATE OR REPLACE FUNCTION public.get_admin_moderation_queue(
    p_status TEXT DEFAULT 'OPEN',
    p_limit INTEGER DEFAULT 50
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_cases JSONB;
    v_replies JSONB;
BEGIN
    PERFORM public.require_admin_permission_aal2('moderation.act');

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_cases
    FROM (
        SELECT
            mc.id AS case_id,
            mc.review_id,
            mc.status AS case_status,
            mc.priority,
            mc.opened_reason,
            mc.opened_at,
            mc.resolution_code::TEXT AS resolution_code,
            rv.restaurant_id,
            COALESCE(rest.name, 'Restaurant') AS restaurant_name,
            rv.user_id AS customer_user_id,
            COALESCE(prof.full_name, 'Customer') AS customer_name,
            rv.rating,
            rv.comment,
            rv.visibility_status::TEXT AS visibility_status,
            rv.moderation_status::TEXT AS moderation_status,
            (SELECT COUNT(*)::INTEGER FROM public.review_reports rr WHERE rr.review_id = rv.id AND rr.status IN ('OPEN', 'INVESTIGATING')) AS open_reports_count,
            (SELECT COUNT(*)::INTEGER FROM public.review_integrity_flags rif WHERE rif.review_id = rv.id AND rif.resolved_at IS NULL) AS open_flags_count
        FROM public.review_moderation_cases mc
        JOIN public.reviews rv ON rv.id = mc.review_id
        LEFT JOIN public.restaurants rest ON rest.id = rv.restaurant_id
        LEFT JOIN public.profiles prof ON prof.id = rv.user_id
        WHERE (p_status = 'ALL' OR mc.status = p_status)
        ORDER BY mc.opened_at DESC
        LIMIT GREATEST(1, LEAST(p_limit, 100))
    ) t;

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_replies
    FROM (
        SELECT
            resp.id AS response_id,
            resp.review_id,
            resp.restaurant_id,
            COALESCE(rest.name, 'Restaurant') AS restaurant_name,
            resp.body,
            resp.status,
            resp.updated_at,
            rv.comment AS review_comment,
            rv.rating AS review_rating
        FROM public.review_responses resp
        JOIN public.reviews rv ON rv.id = resp.review_id
        LEFT JOIN public.restaurants rest ON rest.id = resp.restaurant_id
        ORDER BY resp.updated_at DESC
        LIMIT GREATEST(1, LEAST(p_limit, 100))
    ) t;

    RETURN jsonb_build_object(
        'review_cases', v_cases,
        'replies', v_replies
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_moderation_queue(TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_moderation_queue(TEXT, INTEGER) TO authenticated, service_role;

-- 10. Recreate moderate_review_secure (from 20261215000008) adding report/flag resolution and audit logging
CREATE OR REPLACE FUNCTION public.moderate_review_secure(
    p_review_id VARCHAR(80),
    p_outcome public.review_moderation_outcome_enum,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_actor_name TEXT;
    v_rev RECORD;
    v_case RECORD;
    v_new_vis public.review_visibility_status_enum;
    v_new_mod public.review_moderation_status_enum;
    v_item RECORD;
BEGIN
    PERFORM public.require_admin_permission_aal2('moderation.act');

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

    -- Resolve open reports and integrity flags for this review
    UPDATE public.review_reports
    SET status = 'RESOLVED',
        resolved_at = clock_timestamp(),
        resolved_by = v_user_id
    WHERE review_id = p_review_id
      AND status IN ('OPEN', 'INVESTIGATING');

    UPDATE public.review_integrity_flags
    SET resolved_at = clock_timestamp()
    WHERE review_id = p_review_id
      AND resolved_at IS NULL;

    SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_user_id;

    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_user_id::text,
        COALESCE(v_actor_name, 'Admin'),
        'MODERATE_REVIEW',
        'REVIEW',
        p_review_id,
        jsonb_build_object('outcome', p_outcome::text, 'notes', p_notes, 'visibility_status', v_new_vis),
        clock_timestamp()
    );

    PERFORM public.refresh_restaurant_rating_aggregate(v_rev.restaurant_id);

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

-- 11. Moderate restaurant reply (sets review_responses.status HIDDEN/PUBLISHED; never edits body)
CREATE OR REPLACE FUNCTION public.moderate_review_reply_secure(
    p_response_id VARCHAR(80),
    p_action TEXT,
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
    v_resp RECORD;
    v_new_status TEXT;
    v_case_id VARCHAR(80);
    v_owner RECORD;
BEGIN
    PERFORM public.require_admin_permission_aal2('moderation.act');

    IF p_action NOT IN ('HIDE', 'RESTORE') THEN
        RAISE EXCEPTION '400 INVALID_ACTION: Action must be HIDE or RESTORE.';
    END IF;

    SELECT * INTO v_resp
    FROM public.review_responses
    WHERE id = p_response_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Review response % does not exist.', p_response_id;
    END IF;

    v_new_status := CASE WHEN p_action = 'HIDE' THEN 'HIDDEN' ELSE 'PUBLISHED' END;

    UPDATE public.review_responses
    SET status = v_new_status,
        updated_at = clock_timestamp()
    WHERE id = p_response_id;

    INSERT INTO public.review_moderation_cases (
        review_id, status, priority, opened_reason
    ) VALUES (
        v_resp.review_id, 'RESOLVED', 'NORMAL', 'Merchant reply moderation'
    )
    ON CONFLICT (review_id) DO NOTHING;

    SELECT id INTO v_case_id
    FROM public.review_moderation_cases
    WHERE review_id = v_resp.review_id;

    INSERT INTO public.review_moderation_events (
        case_id, review_id, actor_user_id, actor_type, action, reason_code, metadata
    ) VALUES (
        v_case_id, v_resp.review_id, v_actor, 'ADMIN',
        CASE WHEN p_action = 'HIDE' THEN 'REPLY_HIDDEN' ELSE 'REPLY_RESTORED' END,
        p_action,
        jsonb_build_object('response_id', p_response_id, 'notes', p_notes)
    );

    SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor;

    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::text,
        COALESCE(v_actor_name, 'Admin'),
        'MODERATE_REVIEW_REPLY',
        'REVIEW_RESPONSE',
        p_response_id,
        jsonb_build_object('action', p_action, 'new_status', v_new_status, 'notes', p_notes, 'restaurant_id', v_resp.restaurant_id),
        clock_timestamp()
    );

    FOR v_owner IN
        SELECT user_id FROM public.restaurant_members
        WHERE restaurant_id = v_resp.restaurant_id AND is_active = TRUE AND status = 'ACTIVE' AND role IN ('OWNER', 'MANAGER')
    LOOP
        INSERT INTO public.notifications (
            user_id, type, category, title_en, title_sw, message_en, message_sw, restaurant_id, data
        ) VALUES (
            v_owner.user_id,
            CASE WHEN p_action = 'HIDE' THEN 'REVIEW_REPLY_HIDDEN' ELSE 'REVIEW_REPLY_RESTORED' END,
            'RESTAURANT'::public.notification_category_enum,
            CASE WHEN p_action = 'HIDE' THEN 'Review reply hidden' ELSE 'Review reply restored' END,
            CASE WHEN p_action = 'HIDE' THEN 'Jibu la maoni limefichwa' ELSE 'Jibu la maoni limerejeshwa' END,
            CASE WHEN p_action = 'HIDE' THEN 'A moderator hid your reply to a customer review.' ELSE 'A moderator restored your reply to a customer review.' END,
            CASE WHEN p_action = 'HIDE' THEN 'Msimamizi ameficha jibu lako la maoni ya mteja.' ELSE 'Msimamizi amerejesha jibu lako la maoni ya mteja.' END,
            v_resp.restaurant_id,
            jsonb_build_object('response_id', p_response_id, 'review_id', v_resp.review_id)
        );
    END LOOP;

    RETURN jsonb_build_object('success', TRUE, 'response_id', p_response_id, 'status', v_new_status);
END;
$$;

REVOKE ALL ON FUNCTION public.moderate_review_reply_secure(VARCHAR, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.moderate_review_reply_secure(VARCHAR, TEXT, TEXT) TO authenticated, service_role;

-- 12. Rule-based Trust Signals (support.view)
CREATE OR REPLACE FUNCTION public.get_admin_trust_signals()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_max_owed BIGINT := 100000;
    v_cust_refunds JSONB;
    v_cust_cash JSONB;
    v_shared_phones JSONB;
    v_shared_devices JSONB;
    v_rest_decline JSONB;
    v_rest_debt JSONB;
BEGIN
    PERFORM public.require_admin_permission_aal2('support.view');

    SELECT COALESCE(cash_max_owed_tzs, 100000) INTO v_max_owed
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_cust_refunds
    FROM (
        SELECT rr.customer_user_id AS user_id, COALESCE(p.full_name, 'Customer') AS full_name,
               COUNT(*)::INTEGER AS refund_count
        FROM public.refund_requests rr
        JOIN public.profiles p ON p.id = rr.customer_user_id
        GROUP BY rr.customer_user_id, p.full_name
        HAVING COUNT(*) >= 3
        ORDER BY refund_count DESC
        LIMIT 20
    ) t;

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_cust_cash
    FROM (
        SELECT cci.customer_user_id AS user_id, COALESCE(p.full_name, 'Customer') AS full_name,
               COUNT(*)::INTEGER AS incident_count
        FROM public.customer_cash_incidents cci
        JOIN public.profiles p ON p.id = cci.customer_user_id
        WHERE cci.admin_waived = FALSE
        GROUP BY cci.customer_user_id, p.full_name
        HAVING COUNT(*) >= 2
        ORDER BY incident_count DESC
        LIMIT 20
    ) t;

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_shared_phones
    FROM (
        SELECT public._mask_phone(p.phone) AS masked_phone,
               COUNT(*)::INTEGER AS account_count,
               array_agg(p.id) AS user_ids
        FROM public.profiles p
        WHERE p.phone IS NOT NULL AND length(trim(p.phone)) >= 6
        GROUP BY p.phone
        HAVING COUNT(*) >= 2
        ORDER BY account_count DESC
        LIMIT 20
    ) t;

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_shared_devices
    FROM (
        SELECT left(pd.device_fingerprint, 12) || '...' AS device_hint,
               COUNT(DISTINCT pd.user_id)::INTEGER AS account_count,
               array_agg(DISTINCT pd.user_id) AS user_ids
        FROM public.push_devices pd
        GROUP BY pd.device_fingerprint
        HAVING COUNT(DISTINCT pd.user_id) >= 2
        ORDER BY account_count DESC
        LIMIT 20
    ) t;

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rest_decline
    FROM (
        SELECT o.restaurant_id, COALESCE(r.name, 'Restaurant') AS restaurant_name,
               COUNT(*)::INTEGER AS total_orders,
               COUNT(*) FILTER (WHERE o.status = 'CANCELLED'::public.order_status_enum)::INTEGER AS cancelled_orders,
               ROUND((COUNT(*) FILTER (WHERE o.status = 'CANCELLED'::public.order_status_enum)::NUMERIC * 100.0) / COUNT(*), 1) AS decline_rate_pct
        FROM public.orders o
        JOIN public.restaurants r ON r.id = o.restaurant_id
        WHERE o.created_at >= clock_timestamp() - INTERVAL '30 days'
        GROUP BY o.restaurant_id, r.name
        HAVING COUNT(*) >= 5
           AND (COUNT(*) FILTER (WHERE o.status = 'CANCELLED'::public.order_status_enum)::NUMERIC / COUNT(*)) >= 0.15
        ORDER BY decline_rate_pct DESC
        LIMIT 20
    ) t;

    IF public.has_admin_permission('finance.view') THEN
        SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_rest_debt
        FROM (
            SELECT r.id AS restaurant_id, r.name AS restaurant_name,
                   COALESCE((public.get_restaurant_balance(r.id)->>'owed_to_mlohub_tzs')::BIGINT, 0) AS owed_tzs,
                   v_max_owed AS max_owed_tzs
            FROM public.restaurants r
            WHERE r.is_active = TRUE
              AND EXISTS (
                  SELECT 1 FROM public.restaurant_branches rb
                  WHERE rb.restaurant_id = r.id AND rb.is_active = TRUE AND rb.cash_enabled = TRUE
              )
        ) t
        WHERE t.owed_tzs >= ROUND(v_max_owed * 0.8);
    ELSE
        v_rest_debt := '[]'::jsonb;
    END IF;

    RETURN jsonb_build_object(
        'customer_high_refunds', v_cust_refunds,
        'customer_cash_incidents', v_cust_cash,
        'shared_phones', v_shared_phones,
        'shared_devices', v_shared_devices,
        'restaurant_high_decline', v_rest_decline,
        'restaurant_cash_debt', v_rest_debt
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_trust_signals() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_trust_signals() TO authenticated, service_role;
