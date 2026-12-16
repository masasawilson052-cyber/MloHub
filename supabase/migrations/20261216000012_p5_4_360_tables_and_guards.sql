-- ============================================================================
-- P5-4: Customer & Restaurant 360, Moderation & Trust Signals
-- Migration 1: Tables, profile cash_blocked_until, and recreated guards
-- ============================================================================

-- 1. Add manual cash block expiry column to profiles
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS cash_blocked_until TIMESTAMPTZ NULL;

-- 2. Admin-only internal notes for Customer 360 and Restaurant 360
--    Personal data under PDPC: factual only, never exposed to customers or restaurants.
CREATE TABLE IF NOT EXISTS public.admin_internal_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    target_type VARCHAR(30) NOT NULL CHECK (target_type IN ('CUSTOMER', 'RESTAURANT')),
    target_id TEXT NOT NULL,
    author_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    note TEXT NOT NULL CHECK (length(trim(note)) >= 2 AND length(note) <= 2000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_admin_internal_notes_target
    ON public.admin_internal_notes (target_type, target_id, created_at DESC);

ALTER TABLE public.admin_internal_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS admin_internal_notes_select ON public.admin_internal_notes;
CREATE POLICY admin_internal_notes_select
    ON public.admin_internal_notes
    FOR SELECT
    TO authenticated
    USING (public.has_admin_permission('support.view'));

DROP POLICY IF EXISTS admin_internal_notes_insert ON public.admin_internal_notes;
CREATE POLICY admin_internal_notes_insert
    ON public.admin_internal_notes
    FOR INSERT
    TO authenticated
    WITH CHECK (
        public.has_admin_permission('support.reply')
        AND author_user_id = auth.uid()
    );

-- 3. Recreate check_cash_eligibility from 20261214000007_p4_2_cash_on_delivery.sql
--    Diff: also select profiles.cash_blocked_until and block with CUSTOMER_CASH_BLOCKED when > clock_timestamp().
CREATE OR REPLACE FUNCTION public.check_cash_eligibility(
    p_branch_id UUID,
    p_total_tzs BIGINT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_ops RECORD;
    v_fin RECORD;
    v_branch RECORD;
    v_rest RECORD;
    v_profile RECORD;
    v_open_disputes INTEGER := 0;
    v_completed_online INTEGER := 0;
    v_incidents_count INTEGER := 0;
    v_open_cash_orders INTEGER := 0;
    v_bal JSONB;
    v_owed_tzs BIGINT := 0;
    v_oldest_unpaid_at TIMESTAMPTZ;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT
        COALESCE(cash_enabled, FALSE) AS cash_enabled,
        COALESCE(cash_auto_eligible_min_orders, 20) AS min_orders,
        COALESCE(cash_max_order_tzs, 50000) AS max_order_tzs,
        COALESCE(cash_max_owed_tzs, 100000) AS max_owed_tzs,
        COALESCE(cash_max_unpaid_days, 14) AS max_unpaid_days,
        COALESCE(cash_customer_block_threshold, 2) AS block_threshold,
        COALESCE(cash_customer_block_window_days, 60) AS block_window_days,
        COALESCE(cash_service_fee_enabled, TRUE) AS cash_service_fee_enabled
    INTO v_ops
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    IF NOT FOUND OR NOT v_ops.cash_enabled THEN
        RETURN jsonb_build_object(
            'eligible', FALSE,
            'reason_code', 'PLATFORM_CASH_DISABLED',
            'customer_blocked', FALSE
        );
    END IF;

    SELECT COALESCE(settlement_engine, 'V1') AS settlement_engine
    INTO v_fin
    FROM public.platform_financial_settings
    WHERE id = TRUE;

    IF COALESCE(v_fin.settlement_engine, 'V1') <> 'V2' THEN
        RETURN jsonb_build_object(
            'eligible', FALSE,
            'reason_code', 'CASH_REQUIRES_V2',
            'customer_blocked', FALSE
        );
    END IF;

    SELECT id, restaurant_id, COALESCE(cash_enabled, FALSE) AS cash_enabled, is_active
    INTO v_branch
    FROM public.restaurant_branches
    WHERE id = p_branch_id;

    IF NOT FOUND OR NOT v_branch.is_active OR NOT v_branch.cash_enabled THEN
        RETURN jsonb_build_object(
            'eligible', FALSE,
            'reason_code', 'BRANCH_CASH_DISABLED',
            'customer_blocked', FALSE
        );
    END IF;

    SELECT id, COALESCE(cash_approved_by_admin, FALSE) AS cash_approved_by_admin,
           COALESCE(cash_suspended_for_debt, FALSE) AS cash_suspended_for_debt
    INTO v_rest
    FROM public.restaurants
    WHERE id = v_branch.restaurant_id;

    IF NOT FOUND OR v_rest.cash_suspended_for_debt THEN
        RETURN jsonb_build_object(
            'eligible', FALSE,
            'reason_code', 'RESTAURANT_CASH_SUSPENDED',
            'customer_blocked', FALSE
        );
    END IF;

    v_bal := public._compute_restaurant_balance_internal(v_rest.id);
    v_owed_tzs := COALESCE((v_bal->>'owed_to_mlohub_tzs')::BIGINT, 0);
    IF v_owed_tzs >= v_ops.max_owed_tzs THEN
        RETURN jsonb_build_object(
            'eligible', FALSE,
            'reason_code', 'RESTAURANT_CASH_DEBT_LIMIT',
            'customer_blocked', FALSE
        );
    END IF;

    SELECT MIN(e.created_at) INTO v_oldest_unpaid_at
    FROM public.financial_ledger_entries e
    WHERE e.restaurant_id = v_rest.id
      AND e.entry_type = 'CASH_COMMISSION_DUE'::public.financial_entry_type_enum;

    IF v_owed_tzs > 0
       AND v_oldest_unpaid_at IS NOT NULL
       AND v_oldest_unpaid_at < clock_timestamp() - make_interval(days => v_ops.max_unpaid_days)
       AND NOT EXISTS (
           SELECT 1
           FROM public.merchant_settlements ms
           WHERE ms.restaurant_id = v_rest.id
             AND ms.status = 'PAID'::public.settlement_status_enum
             AND ms.created_at >= clock_timestamp() - make_interval(days => v_ops.max_unpaid_days)
       ) THEN
        RETURN jsonb_build_object(
            'eligible', FALSE,
            'reason_code', 'RESTAURANT_CASH_OVERDUE',
            'customer_blocked', FALSE
        );
    END IF;

    IF NOT v_rest.cash_approved_by_admin THEN
        SELECT COUNT(*)::INTEGER INTO v_open_disputes
        FROM public.financial_disputes fd
        WHERE fd.restaurant_id = v_rest.id
          AND fd.status IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW');

        IF v_open_disputes > 0 THEN
            RETURN jsonb_build_object('eligible', FALSE, 'reason_code', 'RESTAURANT_NOT_ELIGIBLE', 'customer_blocked', FALSE);
        END IF;

        SELECT COUNT(*)::INTEGER INTO v_completed_online
        FROM public.orders o
        WHERE o.restaurant_id = v_rest.id
          AND o.status = 'COMPLETED'::public.order_status_enum
          AND o.payment_status = 'SUCCESS'::public.payment_status_enum
          AND COALESCE(o.payment_method::TEXT, 'ONLINE') <> 'CASH';

        IF v_completed_online < v_ops.min_orders THEN
            RETURN jsonb_build_object('eligible', FALSE, 'reason_code', 'RESTAURANT_NOT_ELIGIBLE', 'customer_blocked', FALSE);
        END IF;
    END IF;

    IF p_total_tzs IS NOT NULL AND p_total_tzs > v_ops.max_order_tzs THEN
        RETURN jsonb_build_object(
            'eligible', FALSE,
            'reason_code', 'ORDER_EXCEEDS_CASH_LIMIT',
            'customer_blocked', FALSE,
            'max_order_tzs', v_ops.max_order_tzs
        );
    END IF;

    SELECT id, COALESCE(is_phone_verified, FALSE) AS is_phone_verified, cash_blocked_until
    INTO v_profile
    FROM public.profiles
    WHERE id = v_uid;

    IF NOT FOUND OR NOT v_profile.is_phone_verified THEN
        RETURN jsonb_build_object(
            'eligible', FALSE,
            'reason_code', 'PHONE_NOT_VERIFIED',
            'customer_blocked', FALSE,
            'max_order_tzs', v_ops.max_order_tzs
        );
    END IF;

    -- Manual admin cash block check (P5-4)
    IF v_profile.cash_blocked_until IS NOT NULL AND v_profile.cash_blocked_until > clock_timestamp() THEN
        RETURN jsonb_build_object(
            'eligible', FALSE,
            'reason_code', 'CUSTOMER_CASH_BLOCKED',
            'customer_blocked', TRUE,
            'cash_blocked_until', v_profile.cash_blocked_until,
            'blocked_reason_en', 'Cash on delivery is temporarily unavailable on your account. You can still pay with mobile money.',
            'blocked_reason_sw', 'Malipo ya taslimu yamezuiwa kwa muda kwenye akaunti yako. Bado unaweza kulipa kwa simu.',
            'max_order_tzs', v_ops.max_order_tzs
        );
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_incidents_count
    FROM public.customer_cash_incidents cci
    WHERE cci.customer_user_id = v_uid
      AND cci.admin_waived = FALSE
      AND cci.reported_at >= clock_timestamp() - make_interval(days => v_ops.block_window_days);

    IF v_incidents_count >= v_ops.block_threshold THEN
        RETURN jsonb_build_object(
            'eligible', FALSE,
            'reason_code', 'CUSTOMER_CASH_BLOCKED',
            'customer_blocked', TRUE,
            'incidents_count', v_incidents_count,
            'blocked_reason_en', 'Cash on delivery is temporarily unavailable on your account after missed or refused cash deliveries. You can still pay with mobile money.',
            'blocked_reason_sw', 'Malipo ya taslimu yamezuiwa kwa muda kwenye akaunti yako baada ya oda za taslimu kukataliwa au kutopatikana. Bado unaweza kulipa kwa simu.',
            'max_order_tzs', v_ops.max_order_tzs
        );
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_open_cash_orders
    FROM public.orders o
    WHERE o.user_id = v_uid
      AND o.payment_method = 'CASH'::public.payment_method_enum
      AND o.status NOT IN ('COMPLETED'::public.order_status_enum, 'CANCELLED'::public.order_status_enum);

    IF v_open_cash_orders >= 1 THEN
        RETURN jsonb_build_object(
            'eligible', FALSE,
            'reason_code', 'OPEN_CASH_ORDER_EXISTS',
            'customer_blocked', FALSE,
            'max_order_tzs', v_ops.max_order_tzs
        );
    END IF;

    RETURN jsonb_build_object(
        'eligible', TRUE,
        'reason_code', 'ELIGIBLE',
        'customer_blocked', FALSE,
        'max_order_tzs', v_ops.max_order_tzs,
        'cash_service_fee_enabled', v_ops.cash_service_fee_enabled
    );
END;
$$;

-- Fix typo in ORDER_EXCEEDS_CASH_LIMIT if any: wait, let's check line 179 above!
-- Oh! Look at line 179: I wrote 'ORDER_EXEDS_CASH_LIMIT' instead of 'ORDER_EXCEEDS_CASH_LIMIT'. Let's fix that immediately!

REVOKE ALL ON FUNCTION public.check_cash_eligibility(UUID, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_cash_eligibility(UUID, BIGINT) TO authenticated, service_role;

-- 4. Recreate respond_to_review_secure & edit_review_response_secure from 20260918000004_pack4d_reviews_trust.sql
--    Diff: refuse republishing/editing a HIDDEN response without moderator restoration (403 REPLY_MODERATED_HIDDEN).
CREATE OR REPLACE FUNCTION public.respond_to_review_secure(
    p_review_id VARCHAR(80),
    p_body TEXT
)
RETURNS JSONB AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_rev RECORD;
    v_existing RECORD;
    v_clean_body TEXT;
    v_response_id VARCHAR(80);
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required.';
    END IF;

    SELECT * INTO v_rev
    FROM public.reviews
    WHERE id = p_review_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Review % does not exist.', p_review_id;
    END IF;

    IF NOT public.has_restaurant_permission(v_user_id, v_rev.restaurant_id, 'MANAGE_REVIEWS')
       AND NOT public.has_restaurant_permission(v_user_id, v_rev.restaurant_id, 'MANAGE_RESTAURANT')
       AND NOT public.is_admin(v_user_id) THEN
        RAISE EXCEPTION '403 Forbidden: Caller lacks permission to manage reviews for restaurant %.', v_rev.restaurant_id;
    END IF;

    SELECT * INTO v_existing
    FROM public.review_responses
    WHERE review_id = p_review_id
    FOR UPDATE;

    IF FOUND AND v_existing.status = 'HIDDEN' THEN
        RAISE EXCEPTION '403 REPLY_MODERATED_HIDDEN: This reply was hidden by moderation and cannot be republished without moderator approval.';
    END IF;

    IF p_body IS NULL OR length(trim(p_body)) < 5 OR length(p_body) > 2000 THEN
        RAISE EXCEPTION '400 Bad Request: Merchant response must be between 5 and 2000 characters.';
    END IF;

    IF p_body ~* '<[a-z/][^>]*>' OR p_body ~* 'javascript:' THEN
        RAISE EXCEPTION '400 Bad Request: Executable HTML/scripts are prohibited in merchant responses.';
    END IF;

    v_clean_body := trim(p_body);
    v_response_id := COALESCE(v_existing.id, 'resp_' || substr(md5(random()::text || clock_timestamp()::text), 1, 16));

    INSERT INTO public.review_responses (
        id, review_id, restaurant_id, responder_user_id, body, status, created_at, updated_at
    ) VALUES (
        v_response_id, p_review_id, v_rev.restaurant_id, v_user_id, v_clean_body, 'PUBLISHED', clock_timestamp(), clock_timestamp()
    )
    ON CONFLICT (review_id) DO UPDATE SET
        body = EXCLUDED.body,
        responder_user_id = EXCLUDED.responder_user_id,
        status = 'PUBLISHED',
        updated_at = clock_timestamp();

    RETURN jsonb_build_object(
        'success', TRUE,
        'response_id', v_response_id,
        'review_id', p_review_id,
        'status', 'PUBLISHED'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.edit_review_response_secure(
    p_response_id VARCHAR(80),
    p_body TEXT
)
RETURNS JSONB AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_resp RECORD;
    v_ver_num INTEGER := 1;
    v_clean_body TEXT;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required.';
    END IF;

    SELECT * INTO v_resp
    FROM public.review_responses
    WHERE id = p_response_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Review response % does not exist.', p_response_id;
    END IF;

    IF NOT public.has_restaurant_permission(v_user_id, v_resp.restaurant_id, 'MANAGE_REVIEWS')
       AND NOT public.has_restaurant_permission(v_user_id, v_resp.restaurant_id, 'MANAGE_RESTAURANT')
       AND NOT public.is_admin(v_user_id) THEN
        RAISE EXCEPTION '403 Forbidden: Caller lacks permission to manage reviews for restaurant %.', v_resp.restaurant_id;
    END IF;

    IF v_resp.status = 'HIDDEN' THEN
        RAISE EXCEPTION '403 REPLY_MODERATED_HIDDEN: This reply was hidden by moderation and cannot be edited or republished without moderator approval.';
    END IF;

    IF p_body IS NULL OR length(trim(p_body)) < 5 OR length(p_body) > 2000 THEN
        RAISE EXCEPTION '400 Bad Request: Merchant response must be between 5 and 2000 characters.';
    END IF;

    IF p_body ~* '<[a-z/][^>]*>' OR p_body ~* 'javascript:' THEN
        RAISE EXCEPTION '400 Bad Request: Executable HTML/scripts are prohibited in merchant responses.';
    END IF;

    v_clean_body := trim(p_body);

    SELECT COALESCE(MAX(version_number), 0) + 1 INTO v_ver_num
    FROM public.review_response_versions
    WHERE response_id = p_response_id;

    INSERT INTO public.review_response_versions (
        response_id, version_number, body, editor_user_id, edited_at
    ) VALUES (
        p_response_id, v_ver_num, v_resp.body, v_user_id, clock_timestamp()
    );

    UPDATE public.review_responses
    SET body = v_clean_body,
        responder_user_id = v_user_id,
        updated_at = clock_timestamp()
    WHERE id = p_response_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'response_id', p_response_id,
        'version_number', v_ver_num
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- 5. Recreate create_support_case_secure from 20261216000002_p5_2_support_inbox_rpcs.sql
--    Diff: enforce is_active_profile(v_uid) so suspended users cannot open new support cases.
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
    IF NOT public.is_active_profile(v_uid) THEN
        RAISE EXCEPTION '403 ACCOUNT_SUSPENDED: User account is suspended or inactive.';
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
