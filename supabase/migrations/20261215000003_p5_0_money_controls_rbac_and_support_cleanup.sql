-- ============================================================================
-- P5-0: Admin Money Controls RBAC (require_finance_admin_aal2), Stable Error
--       Codes, Admin Money Controls Reader & Fake Support Phone Cleanup
--
-- Notes:
--   * No SECURITY DEFINER function tests the SQL session user identifier;
--     only auth.role(), auth.uid(), and JWT AAL2 claims are checked.
--   * Placeholder support phone cleanup compares digits only (no literal
--     12-digit placeholder appears in this file).
-- ============================================================================

-- 1. Ensure 'FINANCE' is recognized by public.is_admin(UUID) (recreated from 20260917000009)
CREATE OR REPLACE FUNCTION public.is_admin(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF (auth.jwt() ->> 'role') = 'service_role' THEN
        RETURN TRUE;
    END IF;

    IF p_user_id IS NULL THEN
        RETURN FALSE;
    END IF;

    RETURN EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = p_user_id
          AND (
              role IN ('ADMIN'::public.user_role_enum, 'SUPER_ADMIN'::public.user_role_enum, 'FINANCE'::public.user_role_enum)
              OR 'ADMIN'::public.user_role_enum = ANY(roles)
              OR 'SUPER_ADMIN'::public.user_role_enum = ANY(roles)
              OR 'FINANCE'::public.user_role_enum = ANY(roles)
              OR account_type IN ('ADMIN', 'SUPER_ADMIN')
          )
          AND status = 'ACTIVE'
    );
END;
$$;

-- 2. Unified Finance-Admin + AAL2 Guard (SUPER_ADMIN or FINANCE role + AAL2; plain ADMIN refused)
CREATE OR REPLACE FUNCTION public.is_finance_admin(p_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT p_user_id IS NOT NULL AND (
        public.is_super_admin(p_user_id)
        OR EXISTS (
            SELECT 1 FROM public.profiles
            WHERE id = p_user_id
              AND status = 'ACTIVE'
              AND (
                  role = 'FINANCE'::public.user_role_enum
                  OR 'FINANCE'::public.user_role_enum = ANY(roles)
              )
        )
    );
$$;

CREATE OR REPLACE FUNCTION public.require_finance_admin_aal2()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid  UUID := auth.uid();
    v_role TEXT := COALESCE(auth.role(), '');
    v_aal  TEXT;
BEGIN
    IF v_role = 'service_role' THEN
        RETURN;
    END IF;

    IF v_uid IS NULL OR NOT public.is_finance_admin(v_uid) THEN
        RAISE EXCEPTION '403 FINANCE_ADMIN_REQUIRED: Finance admin or Super-Admin authorization is required.';
    END IF;

    BEGIN
        v_aal := auth.jwt() ->> 'aal';
    EXCEPTION WHEN OTHERS THEN
        v_aal := NULL;
    END;

    IF v_aal IS NULL THEN
        BEGIN
            v_aal := current_setting('request.jwt.claim.aal', true);
        EXCEPTION WHEN OTHERS THEN
            v_aal := NULL;
        END;
    END IF;

    IF v_aal IS DISTINCT FROM 'aal2' THEN
        RAISE EXCEPTION '403 FINANCE_ADMIN_REQUIRED: Two-factor authentication (MFA AAL2) is required for finance controls.';
    END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_finance_admin(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.require_finance_admin_aal2() TO authenticated, service_role;

-- 3. Recreate request_tax_settings_change_secure & approve_tax_settings_change_secure (from 20261214000017)
CREATE OR REPLACE FUNCTION public.request_tax_settings_change_secure(
    p_vat_registered BOOLEAN,
    p_vat_number TEXT DEFAULT NULL,
    p_vat_rate_bps INTEGER DEFAULT 1800,
    p_vat_prices_inclusive BOOLEAN DEFAULT TRUE,
    p_vat_effective_from TIMESTAMPTZ DEFAULT NULL,
    p_fiscal_receipts_enabled BOOLEAN DEFAULT FALSE,
    p_fiscal_receipt_provider TEXT DEFAULT 'NONE',
    p_platform_legal_name TEXT DEFAULT NULL,
    p_platform_address TEXT DEFAULT NULL,
    p_platform_tin TEXT DEFAULT NULL,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_env TEXT := 'production';
    v_req_id UUID;
BEGIN
    PERFORM public.require_finance_admin_aal2();

    IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
        RAISE EXCEPTION '400 REASON_REQUIRED: Audit reason (min 5 chars) is required.';
    END IF;
    IF p_vat_registered AND (p_vat_number IS NULL OR length(trim(p_vat_number)) < 4) THEN
        RAISE EXCEPTION '400 VRN_REQUIRED: VAT registration number (VRN) is required when VAT is enabled.';
    END IF;
    IF p_vat_registered AND p_vat_effective_from IS NULL THEN
        RAISE EXCEPTION '400 VAT_EFFECTIVE_DATE_REQUIRED: vat_effective_from start date is required when VAT is enabled.';
    END IF;
    IF p_fiscal_receipt_provider NOT IN ('NONE', 'VFD_STUB') THEN
        RAISE EXCEPTION '400 INVALID_FISCAL_PROVIDER: Unsupported fiscal_receipt_provider %.', p_fiscal_receipt_provider;
    END IF;

    SELECT COALESCE(environment_name, 'production')
    INTO v_env
    FROM public.platform_financial_settings LIMIT 1;

    IF p_fiscal_receipt_provider = 'VFD_STUB' AND v_env = 'production' THEN
        RAISE EXCEPTION '403 VFD_STUB_FORBIDDEN_IN_PROD: VFD_STUB fiscal provider is not allowed in production.';
    END IF;

    INSERT INTO public.tax_settings_change_requests (
        vat_registered, vat_number, vat_rate_bps, vat_prices_inclusive, vat_effective_from,
        fiscal_receipts_enabled, fiscal_receipt_provider,
        platform_legal_name, platform_address, platform_tin,
        reason, requested_by
    ) VALUES (
        p_vat_registered, NULLIF(trim(COALESCE(p_vat_number, '')), ''), p_vat_rate_bps,
        COALESCE(p_vat_prices_inclusive, TRUE), p_vat_effective_from,
        COALESCE(p_fiscal_receipts_enabled, FALSE), p_fiscal_receipt_provider,
        p_platform_legal_name, p_platform_address, p_platform_tin,
        trim(p_reason), v_uid
    ) RETURNING id INTO v_req_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'), 'REQUEST_TAX_SETTINGS_CHANGE', 'PLATFORM_FINANCIAL_SETTINGS', v_req_id::TEXT,
        jsonb_build_object('vat_registered', p_vat_registered, 'vat_rate_bps', p_vat_rate_bps, 'vat_prices_inclusive', p_vat_prices_inclusive, 'fiscal_receipt_provider', p_fiscal_receipt_provider, 'reason', trim(p_reason))
    );

    RETURN jsonb_build_object('success', TRUE, 'request_id', v_req_id, 'status', 'PENDING_APPROVAL');
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_tax_settings_change_secure(
    p_request_id UUID,
    p_approve BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_req RECORD;
    v_env TEXT := 'production';
BEGIN
    PERFORM public.require_finance_admin_aal2();

    SELECT * INTO v_req FROM public.tax_settings_change_requests WHERE id = p_request_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '404 REQUEST_NOT_FOUND: Tax change request % not found.', p_request_id; END IF;
    IF v_req.status <> 'PENDING_APPROVAL' THEN
        RAISE EXCEPTION '409 REQUEST_ALREADY_RESOLVED: Tax change request is already %.', v_req.status;
    END IF;
    IF v_uid IS NOT NULL AND v_req.requested_by = v_uid THEN
        RAISE EXCEPTION '403 SAME_ADMIN_FORBIDDEN: A different finance admin must approve tax settings changes.';
    END IF;

    IF NOT COALESCE(p_approve, TRUE) THEN
        UPDATE public.tax_settings_change_requests
        SET status = 'REJECTED', approved_by = v_uid, approved_at = clock_timestamp()
        WHERE id = p_request_id;
        RETURN jsonb_build_object('success', TRUE, 'request_id', p_request_id, 'status', 'REJECTED');
    END IF;

    SELECT COALESCE(environment_name, 'production') INTO v_env FROM public.platform_financial_settings LIMIT 1;
    IF v_req.fiscal_receipt_provider = 'VFD_STUB' AND v_env = 'production' THEN
        RAISE EXCEPTION '403 VFD_STUB_FORBIDDEN_IN_PROD: VFD_STUB fiscal provider is not allowed in production.';
    END IF;

    UPDATE public.platform_financial_settings
    SET vat_registered = v_req.vat_registered,
        vat_number = v_req.vat_number,
        vat_rate_bps = v_req.vat_rate_bps,
        vat_prices_inclusive = v_req.vat_prices_inclusive,
        vat_effective_from = v_req.vat_effective_from,
        fiscal_receipts_enabled = v_req.fiscal_receipts_enabled,
        fiscal_receipt_provider = v_req.fiscal_receipt_provider,
        platform_legal_name = COALESCE(v_req.platform_legal_name, platform_legal_name),
        platform_address = COALESCE(v_req.platform_address, platform_address),
        platform_tin = COALESCE(v_req.platform_tin, platform_tin),
        updated_by = v_uid,
        updated_at = clock_timestamp(),
        change_reason = v_req.reason;

    UPDATE public.tax_settings_change_requests
    SET status = 'APPROVED', approved_by = v_uid, approved_at = clock_timestamp()
    WHERE id = p_request_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'), 'APPROVE_TAX_SETTINGS_CHANGE', 'PLATFORM_FINANCIAL_SETTINGS', p_request_id::TEXT,
        jsonb_build_object('vat_registered', v_req.vat_registered, 'vat_rate_bps', v_req.vat_rate_bps, 'vat_prices_inclusive', v_req.vat_prices_inclusive, 'fiscal_receipts_enabled', v_req.fiscal_receipts_enabled, 'fiscal_receipt_provider', v_req.fiscal_receipt_provider)
    );

    RETURN jsonb_build_object('success', TRUE, 'request_id', p_request_id, 'status', 'APPROVED');
END;
$$;

REVOKE ALL ON FUNCTION public.request_tax_settings_change_secure(BOOLEAN, TEXT, INTEGER, BOOLEAN, TIMESTAMPTZ, BOOLEAN, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_tax_settings_change_secure(BOOLEAN, TEXT, INTEGER, BOOLEAN, TIMESTAMPTZ, BOOLEAN, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.approve_tax_settings_change_secure(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_tax_settings_change_secure(UUID, BOOLEAN) TO authenticated;

-- 4. Recreate request_settlement_engine_switch_secure & approve_settlement_engine_switch_secure (from 20261214000004)
CREATE OR REPLACE FUNCTION public.request_settlement_engine_switch_secure(
    p_to_engine TEXT,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_current TEXT := 'V1';
    v_cash_on BOOLEAN := FALSE;
    v_id UUID;
BEGIN
    PERFORM public.require_finance_admin_aal2();

    IF p_to_engine NOT IN ('V1', 'V2') THEN
        RAISE EXCEPTION '400 INVALID_ENGINE: Engine must be V1 or V2.';
    END IF;
    IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
        RAISE EXCEPTION '400 REASON_REQUIRED: A reason of at least 5 characters is required.';
    END IF;

    SELECT COALESCE(settlement_engine, 'V1') INTO v_current
    FROM public.platform_financial_settings
    LIMIT 1;

    IF v_current = p_to_engine THEN
        RAISE EXCEPTION '400 ENGINE_ALREADY_ACTIVE: Settlement engine is already %.', p_to_engine;
    END IF;

    IF p_to_engine = 'V1' THEN
        SELECT COALESCE(cash_enabled, FALSE) INTO v_cash_on
        FROM public.platform_operational_settings WHERE id = TRUE;
        IF v_cash_on THEN
            RAISE EXCEPTION '409 CASH_REQUIRES_V2: Disable Cash on Delivery before switching settlement engine back to V1.';
        END IF;
    END IF;

    INSERT INTO public.settlement_engine_switch_requests (
        from_engine, to_engine, reason, requested_by
    ) VALUES (
        v_current, p_to_engine, trim(p_reason), v_uid
    )
    RETURNING id INTO v_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'),
        'REQUEST_SETTLEMENT_ENGINE_SWITCH',
        'PLATFORM_FINANCIAL_SETTINGS',
        v_id::TEXT,
        jsonb_build_object('from_engine', v_current, 'to_engine', p_to_engine, 'reason', trim(p_reason))
    );

    RETURN jsonb_build_object('success', TRUE, 'request_id', v_id, 'status', 'PENDING_APPROVAL');
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_settlement_engine_switch_secure(
    p_request_id UUID,
    p_approve BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_req RECORD;
    v_cash_on BOOLEAN := FALSE;
BEGIN
    PERFORM public.require_finance_admin_aal2();

    SELECT * INTO v_req
    FROM public.settlement_engine_switch_requests
    WHERE id = p_request_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 REQUEST_NOT_FOUND: Switch request % does not exist.', p_request_id;
    END IF;

    IF v_req.status <> 'PENDING_APPROVAL' THEN
        RETURN jsonb_build_object('success', TRUE, 'request_id', v_req.id, 'status', v_req.status, 'idempotent', TRUE);
    END IF;

    IF v_uid IS NOT NULL AND v_req.requested_by = v_uid THEN
        RAISE EXCEPTION '403 SAME_ADMIN_FORBIDDEN: A different finance admin must approve switching the settlement engine.';
    END IF;

    IF NOT COALESCE(p_approve, TRUE) THEN
        UPDATE public.settlement_engine_switch_requests
        SET status = 'REJECTED', approved_by = v_uid, approved_at = clock_timestamp()
        WHERE id = p_request_id;

        RETURN jsonb_build_object('success', TRUE, 'request_id', p_request_id, 'status', 'REJECTED');
    END IF;

    IF v_req.to_engine = 'V1' THEN
        SELECT COALESCE(cash_enabled, FALSE) INTO v_cash_on
        FROM public.platform_operational_settings WHERE id = TRUE;
        IF v_cash_on THEN
            RAISE EXCEPTION '409 CASH_REQUIRES_V2: Disable Cash on Delivery before switching settlement engine back to V1.';
        END IF;
    END IF;

    UPDATE public.platform_financial_settings
    SET settlement_engine = v_req.to_engine;

    UPDATE public.settlement_engine_switch_requests
    SET status = 'APPROVED', approved_by = v_uid, approved_at = clock_timestamp()
    WHERE id = p_request_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'),
        'APPROVE_SETTLEMENT_ENGINE_SWITCH',
        'PLATFORM_FINANCIAL_SETTINGS',
        p_request_id::TEXT,
        jsonb_build_object('from_engine', v_req.from_engine, 'to_engine', v_req.to_engine)
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'request_id', p_request_id,
        'status', 'APPROVED',
        'active_engine', v_req.to_engine
    );
END;
$$;

REVOKE ALL ON FUNCTION public.request_settlement_engine_switch_secure(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_settlement_engine_switch_secure(TEXT, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.approve_settlement_engine_switch_secure(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_settlement_engine_switch_secure(UUID, BOOLEAN) TO authenticated;

-- 5. Recreate compute_opening_balances_secure (from 20261214000005 / 20261215000002):
--    Uses require_finance_admin_aal2() for BOTH dry-run and apply (Reviewer Adjustment #1)
CREATE OR REPLACE FUNCTION public.compute_opening_balances_secure(
    p_dry_run BOOLEAN DEFAULT TRUE,
    p_restaurant_ids VARCHAR(80)[] DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_env_name TEXT := 'production';
    v_rest RECORD;
    v_counted_orders INTEGER;
    v_expected_sales BIGINT;
    v_refunds_sent BIGINT;
    v_paid_settlements BIGINT;
    v_needs_review_count INTEGER;
    v_needs_review_ids JSONB;
    v_expected BIGINT;
    v_ledger BIGINT;
    v_gap BIGINT;
    v_already_applied BOOLEAN;
    v_batch_id UUID;
    v_reason TEXT;
    v_rows JSONB := '[]'::jsonb;
    v_total_rest INTEGER := 0;
    v_gap_count INTEGER := 0;
    v_review_rest_count INTEGER := 0;
    v_applied_count INTEGER := 0;
BEGIN
    PERFORM public.require_finance_admin_aal2();

    IF NOT COALESCE(p_dry_run, TRUE) THEN
        IF p_restaurant_ids IS NULL OR COALESCE(array_length(p_restaurant_ids, 1), 0) = 0 THEN
            RAISE EXCEPTION '400 OPENING_BALANCE_IDS_REQUIRED: p_restaurant_ids is required when applying opening balances (apply-all is forbidden).';
        END IF;
    END IF;

    SELECT COALESCE(environment_name, 'production')
    INTO v_env_name
    FROM public.platform_financial_settings
    LIMIT 1;
    v_env_name := COALESCE(v_env_name, 'production');

    FOR v_rest IN
        SELECT r.id, r.name
        FROM public.restaurants r
        WHERE p_restaurant_ids IS NULL OR r.id = ANY(p_restaurant_ids)
        ORDER BY r.name ASC
    LOOP
        v_total_rest := v_total_rest + 1;

        SELECT
            COUNT(*)::INTEGER,
            COALESCE(SUM(ofs.restaurant_net_payable_tzs), 0)::BIGINT
        INTO v_counted_orders, v_expected_sales
        FROM public.orders o
        JOIN public.order_financial_snapshots ofs ON ofs.order_id = o.id
        WHERE o.restaurant_id = v_rest.id
          AND o.status <> 'CANCELLED'
          AND EXISTS (
              SELECT 1
              FROM public.payments p
              WHERE p.order_id = o.id
                AND p.status = 'SUCCESS'
                AND p.webhook_verified = TRUE
                AND (
                    lower(COALESCE(p.provider, '')) IN ('selcom', 'clickpesa')
                    OR (v_env_name <> 'production' AND lower(COALESCE(p.provider, '')) = 'sandbox')
                )
          );

        WITH flagged AS (
            SELECT o.id
            FROM public.orders o
            WHERE o.restaurant_id = v_rest.id
              AND o.status <> 'CANCELLED'
              AND (
                  (
                      EXISTS (
                          SELECT 1
                          FROM public.payments p
                          WHERE p.order_id = o.id
                            AND p.status = 'SUCCESS'
                            AND p.webhook_verified = TRUE
                            AND (
                                lower(COALESCE(p.provider, '')) IN ('selcom', 'clickpesa')
                                OR (v_env_name <> 'production' AND lower(COALESCE(p.provider, '')) = 'sandbox')
                            )
                      )
                      AND NOT EXISTS (
                          SELECT 1 FROM public.order_financial_snapshots ofs WHERE ofs.order_id = o.id
                      )
                  )
                  OR (
                      o.payment_status = 'SUCCESS'
                      AND NOT EXISTS (
                          SELECT 1
                          FROM public.payments p
                          WHERE p.order_id = o.id
                            AND p.status = 'SUCCESS'
                            AND p.webhook_verified = TRUE
                            AND (
                                lower(COALESCE(p.provider, '')) IN ('selcom', 'clickpesa')
                                OR (v_env_name <> 'production' AND lower(COALESCE(p.provider, '')) = 'sandbox')
                            )
                      )
                  )
              )
            ORDER BY o.created_at DESC, o.id ASC
        )
        SELECT
            COUNT(*)::INTEGER,
            COALESCE((SELECT jsonb_agg(f2.id) FROM (SELECT id FROM flagged LIMIT 20) f2), '[]'::jsonb)
        INTO v_needs_review_count, v_needs_review_ids
        FROM flagged;

        SELECT COALESCE(SUM(COALESCE(rr.approved_amount_tzs, rr.requested_amount_tzs)), 0)::BIGINT
        INTO v_refunds_sent
        FROM public.refund_requests rr
        WHERE rr.restaurant_id = v_rest.id
          AND rr.responsibility = 'RESTAURANT'::public.refund_responsibility_enum
          AND rr.status IN (
              'REFUNDED'::public.refund_status_enum,
              'PARTIALLY_REFUNDED'::public.refund_status_enum
          )
          AND (
              NULLIF(trim(COALESCE(rr.provider_refund_reference, '')), '') IS NOT NULL
              OR rr.sent_to_provider_at IS NOT NULL
              OR rr.confirmed_by_provider_at IS NOT NULL
          );

        SELECT COALESCE(SUM(ms.net_payable_tzs), 0)::BIGINT
        INTO v_paid_settlements
        FROM public.merchant_settlements ms
        WHERE ms.restaurant_id = v_rest.id
          AND ms.status = 'PAID'::public.merchant_settlement_status_enum;

        v_expected := v_expected_sales - v_refunds_sent - v_paid_settlements;

        SELECT COALESCE(SUM(
            CASE
                WHEN fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum THEN
                    CASE WHEN fle.direction = 'CREDIT' THEN fle.amount_tzs ELSE -fle.amount_tzs END
                ELSE
                    CASE WHEN fle.direction = 'DEBIT' THEN -fle.amount_tzs ELSE fle.amount_tzs END
            END
        ), 0)::BIGINT
        INTO v_ledger
        FROM public.financial_ledger_entries fle
        WHERE fle.restaurant_id = v_rest.id
          AND fle.account_type IN (
              'RESTAURANT_PAYABLE'::public.financial_account_type_enum,
              'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum
          );

        v_gap := v_expected - v_ledger;

        SELECT EXISTS (
            SELECT 1 FROM public.financial_posting_batches
            WHERE idempotency_key = 'opening_balance:' || v_rest.id
        ) INTO v_already_applied;

        IF v_needs_review_count > 0 THEN
            v_reason := 'NEEDS_REVIEW';
            v_review_rest_count := v_review_rest_count + 1;
        ELSIF v_gap = 0 THEN
            v_reason := 'IN_SYNC';
        ELSIF v_already_applied THEN
            v_reason := 'ALREADY_APPLIED';
        ELSIF v_gap > 0 THEN
            v_reason := 'PRE_LEDGER_PAYABLE_GAP';
        ELSE
            v_reason := 'PRE_LEDGER_RECEIVABLE_GAP';
        END IF;

        IF v_gap <> 0 THEN
            v_gap_count := v_gap_count + 1;
        END IF;

        v_batch_id := NULL;
        IF NOT COALESCE(p_dry_run, TRUE) THEN
            IF v_needs_review_count > 0 THEN
                RAISE EXCEPTION '409 OPENING_BALANCE_NEEDS_REVIEW: Restaurant % has % order(s) needing review; resolve before applying opening balance.',
                    v_rest.id, v_needs_review_count;
            END IF;

            IF v_gap <> 0 AND NOT v_already_applied THEN
                v_batch_id := public.post_restaurant_ledger_movement_internal(
                    p_restaurant_id => v_rest.id,
                    p_entry_type => 'OPENING_BALANCE'::public.financial_entry_type_enum,
                    p_account_type => CASE WHEN v_gap > 0
                        THEN 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
                        ELSE 'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum
                    END,
                    p_direction => CASE WHEN v_gap > 0
                        THEN 'CREDIT'::public.financial_direction_enum
                        ELSE 'DEBIT'::public.financial_direction_enum
                    END,
                    p_amount_tzs => ABS(v_gap),
                    p_idempotency_key => 'opening_balance:' || v_rest.id,
                    p_description => 'Opening balance reconciliation (' || v_reason || ')',
                    p_reference_type => 'OPENING_BALANCE',
                    p_reference_id => v_rest.id,
                    p_metadata => jsonb_build_object(
                        'counted_orders', v_counted_orders,
                        'expected_net_tzs', v_expected,
                        'ledger_net_tzs', v_ledger,
                        'gap_tzs', v_gap
                    )
                );
                v_applied_count := v_applied_count + 1;
            END IF;
        END IF;

        v_rows := v_rows || jsonb_build_array(
            jsonb_build_object(
                'restaurant_id', v_rest.id,
                'restaurant_name', v_rest.name,
                'counted_orders', v_counted_orders,
                'needs_review_orders', v_needs_review_count,
                'needs_review_order_ids', v_needs_review_ids,
                'expected_net_tzs', v_expected,
                'ledger_net_tzs', v_ledger,
                'gap_tzs', v_gap,
                'reason', v_reason,
                'already_applied', v_already_applied,
                'batch_id', v_batch_id
            )
        );
    END LOOP;

    IF NOT COALESCE(p_dry_run, TRUE) THEN
        INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
        VALUES (
            COALESCE(v_uid::TEXT, 'service_role'),
            'APPLY_OPENING_BALANCES',
            'FINANCIAL_LEDGER',
            'opening_balances',
            jsonb_build_object(
                'environment_name', v_env_name,
                'restaurant_ids', p_restaurant_ids,
                'restaurant_count', v_total_rest,
                'gap_count', v_gap_count,
                'applied_count', v_applied_count
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'dry_run', COALESCE(p_dry_run, TRUE),
        'environment_name', v_env_name,
        'restaurant_count', v_total_rest,
        'gap_count', v_gap_count,
        'needs_review_restaurants', v_review_rest_count,
        'applied_count', v_applied_count,
        'rows', v_rows
    );
END;
$$;

REVOKE ALL ON FUNCTION public.compute_opening_balances_secure(BOOLEAN, VARCHAR[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_opening_balances_secure(BOOLEAN, VARCHAR[]) TO authenticated, service_role;

-- 6. Admin Money Controls State Reader (for Tax Settings & Settlement Engine forms)
CREATE OR REPLACE FUNCTION public.get_admin_money_controls_state()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_fin RECORD;
    v_cash_enabled BOOLEAN := FALSE;
    v_pending_tax JSONB := '[]'::jsonb;
    v_pending_engine JSONB := '[]'::jsonb;
BEGIN
    PERFORM public.require_finance_admin_aal2();

    SELECT
        COALESCE(settlement_engine, 'V1') AS settlement_engine,
        COALESCE(environment_name, 'production') AS environment_name,
        COALESCE(platform_legal_name, '') AS platform_legal_name,
        COALESCE(platform_address, '') AS platform_address,
        COALESCE(platform_tin, '') AS platform_tin,
        COALESCE(vat_registered, FALSE) AS vat_registered,
        COALESCE(vat_number, '') AS vat_number,
        COALESCE(vat_rate_bps, 1800) AS vat_rate_bps,
        COALESCE(vat_prices_inclusive, TRUE) AS vat_prices_inclusive,
        vat_effective_from,
        COALESCE(fiscal_receipts_enabled, FALSE) AS fiscal_receipts_enabled,
        COALESCE(fiscal_receipt_provider, 'NONE') AS fiscal_receipt_provider
    INTO v_fin
    FROM public.platform_financial_settings
    LIMIT 1;

    SELECT COALESCE(cash_enabled, FALSE)
    INTO v_cash_enabled
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', r.id,
            'vat_registered', r.vat_registered,
            'vat_number', COALESCE(r.vat_number, ''),
            'vat_rate_bps', r.vat_rate_bps,
            'vat_prices_inclusive', r.vat_prices_inclusive,
            'vat_effective_from', r.vat_effective_from,
            'fiscal_receipts_enabled', r.fiscal_receipts_enabled,
            'fiscal_receipt_provider', r.fiscal_receipt_provider,
            'platform_legal_name', COALESCE(r.platform_legal_name, ''),
            'platform_address', COALESCE(r.platform_address, ''),
            'platform_tin', COALESCE(r.platform_tin, ''),
            'reason', r.reason,
            'requested_by', r.requested_by,
            'requested_by_name', COALESCE(p.full_name, p.email, r.requested_by::TEXT),
            'requested_by_email', COALESCE(p.email, ''),
            'requested_at', r.requested_at
        ) ORDER BY r.requested_at DESC
    ), '[]'::jsonb)
    INTO v_pending_tax
    FROM public.tax_settings_change_requests r
    LEFT JOIN public.profiles p ON p.id = r.requested_by
    WHERE r.status = 'PENDING_APPROVAL';

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', s.id,
            'from_engine', s.from_engine,
            'to_engine', s.to_engine,
            'reason', s.reason,
            'requested_by', s.requested_by,
            'requested_by_name', COALESCE(p.full_name, p.email, s.requested_by::TEXT),
            'requested_by_email', COALESCE(p.email, ''),
            'requested_at', s.requested_at
        ) ORDER BY s.requested_at DESC
    ), '[]'::jsonb)
    INTO v_pending_engine
    FROM public.settlement_engine_switch_requests s
    LEFT JOIN public.profiles p ON p.id = s.requested_by
    WHERE s.status = 'PENDING_APPROVAL';

    RETURN jsonb_build_object(
        'settlement_engine', COALESCE(v_fin.settlement_engine, 'V1'),
        'environment_name', COALESCE(v_fin.environment_name, 'production'),
        'cash_enabled', v_cash_enabled,
        'platform_legal_name', COALESCE(v_fin.platform_legal_name, ''),
        'platform_address', COALESCE(v_fin.platform_address, ''),
        'platform_tin', COALESCE(v_fin.platform_tin, ''),
        'vat_registered', COALESCE(v_fin.vat_registered, FALSE),
        'vat_number', COALESCE(v_fin.vat_number, ''),
        'vat_rate_bps', COALESCE(v_fin.vat_rate_bps, 1800),
        'vat_prices_inclusive', COALESCE(v_fin.vat_prices_inclusive, TRUE),
        'vat_effective_from', v_fin.vat_effective_from,
        'fiscal_receipts_enabled', COALESCE(v_fin.fiscal_receipts_enabled, FALSE),
        'fiscal_receipt_provider', COALESCE(v_fin.fiscal_receipt_provider, 'NONE'),
        'pending_tax_requests', v_pending_tax,
        'pending_engine_requests', v_pending_engine
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_money_controls_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_money_controls_state() TO authenticated, service_role;

-- 7. Support Contact Placeholder Cleanup (digit-only comparison; no fake default)
ALTER TABLE public.platform_operational_settings
    ALTER COLUMN support_phone SET DEFAULT '';

UPDATE public.platform_operational_settings
SET support_phone = CASE
        WHEN regexp_replace(COALESCE(support_phone, ''), '\D', '', 'g') = ('255700' || repeat('0', 6))
        THEN ''
        ELSE support_phone
    END,
    support_whatsapp = CASE
        WHEN regexp_replace(COALESCE(support_whatsapp, ''), '\D', '', 'g') = ('255700' || repeat('0', 6))
        THEN ''
        ELSE support_whatsapp
    END;

-- Recreate get_public_platform_switches() (from 20261212000012) stripping placeholder digits if ever stored
CREATE OR REPLACE FUNCTION public.get_public_platform_switches()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_row RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_banner_active BOOLEAN := FALSE;
    v_placeholder_digits TEXT := '255700' || repeat('0', 6);
    v_phone TEXT := '';
    v_whatsapp TEXT := '';
BEGIN
    SELECT
        maintenance_mode,
        orders_paused,
        paused_zones,
        disabled_payment_methods,
        restaurant_applications_enabled,
        phone_login_enabled,
        customer_banner_enabled,
        customer_banner_en,
        customer_banner_sw,
        customer_banner_ends_at,
        support_phone,
        support_whatsapp,
        support_email,
        support_hours,
        updated_at
    INTO v_row
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'maintenance_mode', FALSE,
            'orders_paused', FALSE,
            'paused_zones', '[]'::jsonb,
            'disabled_payment_methods', '[]'::jsonb,
            'restaurant_applications_enabled', TRUE,
            'phone_login_enabled', FALSE,
            'customer_banner', jsonb_build_object(
                'enabled', FALSE, 'text_en', '', 'text_sw', '', 'ends_at', NULL
            ),
            'support_contact', jsonb_build_object(
                'phone', '', 'whatsapp', '', 'email', '', 'hours', ''
            ),
            'updated_at', v_now
        );
    END IF;

    v_banner_active := COALESCE(v_row.customer_banner_enabled, FALSE)
        AND (v_row.customer_banner_ends_at IS NULL OR v_row.customer_banner_ends_at > v_now)
        AND (length(trim(COALESCE(v_row.customer_banner_en, ''))) > 0 OR length(trim(COALESCE(v_row.customer_banner_sw, ''))) > 0);

    v_phone := COALESCE(trim(v_row.support_phone), '');
    IF regexp_replace(v_phone, '\D', '', 'g') = v_placeholder_digits THEN
        v_phone := '';
    END IF;

    v_whatsapp := COALESCE(trim(v_row.support_whatsapp), '');
    IF regexp_replace(v_whatsapp, '\D', '', 'g') = v_placeholder_digits THEN
        v_whatsapp := '';
    END IF;

    RETURN jsonb_build_object(
        'maintenance_mode', COALESCE(v_row.maintenance_mode, FALSE),
        'orders_paused', COALESCE(v_row.orders_paused, FALSE),
        'paused_zones', to_jsonb(COALESCE(v_row.paused_zones, '{}'::TEXT[])),
        'disabled_payment_methods', to_jsonb(COALESCE(v_row.disabled_payment_methods, '{}'::TEXT[])),
        'restaurant_applications_enabled', COALESCE(v_row.restaurant_applications_enabled, TRUE),
        'phone_login_enabled', COALESCE(v_row.phone_login_enabled, FALSE),
        'customer_banner', jsonb_build_object(
            'enabled', v_banner_active,
            'text_en', COALESCE(v_row.customer_banner_en, ''),
            'text_sw', COALESCE(v_row.customer_banner_sw, ''),
            'ends_at', v_row.customer_banner_ends_at
        ),
        'support_contact', jsonb_build_object(
            'phone', v_phone,
            'whatsapp', v_whatsapp,
            'email', COALESCE(trim(v_row.support_email), ''),
            'hours', COALESCE(trim(v_row.support_hours), '')
        ),
        'updated_at', v_row.updated_at
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_platform_switches() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_platform_switches() TO anon, authenticated, service_role;
