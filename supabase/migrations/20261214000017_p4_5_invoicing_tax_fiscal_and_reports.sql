-- ============================================================================
-- P4-5: Monthly Commission Invoicing, Credit Notes, Two-Admin VAT Settings,
--       Fiscal Receipt Queue (Provider-Agnostic) & Accountant Finance Reports
-- ============================================================================

-- 1. TAX, BILLING & FISCAL SETTINGS ON platform_financial_settings
ALTER TABLE public.platform_financial_settings
    ADD COLUMN IF NOT EXISTS platform_address TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS vat_registered BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS vat_number VARCHAR(50) NULL,
    ADD COLUMN IF NOT EXISTS vat_rate_bps INTEGER NOT NULL DEFAULT 1800
        CHECK (vat_rate_bps >= 0 AND vat_rate_bps <= 5000),
    ADD COLUMN IF NOT EXISTS vat_prices_inclusive BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS vat_effective_from TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS fiscal_receipts_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS fiscal_receipt_provider VARCHAR(40) NOT NULL DEFAULT 'NONE'
        CHECK (fiscal_receipt_provider IN ('NONE', 'VFD_STUB'));

-- 2. SHARED ROUND-HALF-UP VAT CALCULATOR (used by receipts, invoices, credit notes, ledger & reports)
CREATE OR REPLACE FUNCTION public._compute_vat_tzs(
    p_amount_tzs BIGINT,
    p_rate_bps INTEGER,
    p_inclusive BOOLEAN DEFAULT TRUE
)
RETURNS BIGINT
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
    IF p_amount_tzs IS NULL OR p_amount_tzs <= 0 OR p_rate_bps IS NULL OR p_rate_bps <= 0 THEN
        RETURN 0;
    END IF;
    IF COALESCE(p_inclusive, TRUE) THEN
        RETURN FLOOR(((p_amount_tzs::NUMERIC * p_rate_bps::NUMERIC) / (10000.0 + p_rate_bps::NUMERIC)) + 0.5)::BIGINT;
    ELSE
        RETURN FLOOR(((p_amount_tzs::NUMERIC * p_rate_bps::NUMERIC) / 10000.0) + 0.5)::BIGINT;
    END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public._compute_vat_tzs(BIGINT, INTEGER, BOOLEAN) TO authenticated, service_role;

-- 3. TWO-ADMIN TAX & FISCAL SETTINGS CHANGE REQUESTS
CREATE TABLE IF NOT EXISTS public.tax_settings_change_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vat_registered BOOLEAN NOT NULL,
    vat_number VARCHAR(50) NULL,
    vat_rate_bps INTEGER NOT NULL CHECK (vat_rate_bps >= 0 AND vat_rate_bps <= 5000),
    vat_prices_inclusive BOOLEAN NOT NULL DEFAULT TRUE,
    vat_effective_from TIMESTAMPTZ NULL,
    fiscal_receipts_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    fiscal_receipt_provider VARCHAR(40) NOT NULL DEFAULT 'NONE'
        CHECK (fiscal_receipt_provider IN ('NONE', 'VFD_STUB')),
    platform_legal_name TEXT NULL,
    platform_address TEXT NULL,
    platform_tin VARCHAR(50) NULL,
    reason TEXT NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING_APPROVAL'
        CHECK (status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')),
    requested_by UUID NOT NULL REFERENCES auth.users(id),
    requested_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    approved_by UUID NULL REFERENCES auth.users(id),
    approved_at TIMESTAMPTZ NULL
);

ALTER TABLE public.tax_settings_change_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_admin_select_tax_change_req ON public.tax_settings_change_requests;
CREATE POLICY p_admin_select_tax_change_req ON public.tax_settings_change_requests
    FOR SELECT USING (public.is_admin(auth.uid()));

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
    PERFORM public.require_admin_aal2();

    IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
        RAISE EXCEPTION '400 Bad Request: Audit reason (min 5 chars) is required.';
    END IF;
    IF p_vat_registered AND (p_vat_number IS NULL OR length(trim(p_vat_number)) < 4) THEN
        RAISE EXCEPTION '400 Bad Request: VAT registration number (VRN) is required when VAT is enabled.';
    END IF;
    IF p_vat_registered AND p_vat_effective_from IS NULL THEN
        RAISE EXCEPTION '400 Bad Request: vat_effective_from start date is required when VAT is enabled.';
    END IF;
    IF p_fiscal_receipt_provider NOT IN ('NONE', 'VFD_STUB') THEN
        RAISE EXCEPTION '400 Bad Request: Unsupported fiscal_receipt_provider %.', p_fiscal_receipt_provider;
    END IF;

    SELECT COALESCE(environment_name, 'production')
    INTO v_env
    FROM public.platform_financial_settings LIMIT 1;

    IF p_fiscal_receipt_provider = 'VFD_STUB' AND v_env = 'production' THEN
        RAISE EXCEPTION '403 Forbidden: VFD_STUB fiscal provider is not allowed in production.';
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
    PERFORM public.require_admin_aal2();

    SELECT * INTO v_req FROM public.tax_settings_change_requests WHERE id = p_request_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '404 Not Found: Tax change request % not found.', p_request_id; END IF;
    IF v_req.status <> 'PENDING_APPROVAL' THEN
        RAISE EXCEPTION '409 Conflict: Tax change request is already %.', v_req.status;
    END IF;
    IF v_uid IS NOT NULL AND v_req.requested_by = v_uid THEN
        RAISE EXCEPTION '403 Forbidden: A different admin must approve tax settings changes.';
    END IF;

    IF NOT COALESCE(p_approve, TRUE) THEN
        UPDATE public.tax_settings_change_requests
        SET status = 'REJECTED', approved_by = v_uid, approved_at = clock_timestamp()
        WHERE id = p_request_id;
        RETURN jsonb_build_object('success', TRUE, 'request_id', p_request_id, 'status', 'REJECTED');
    END IF;

    SELECT COALESCE(environment_name, 'production') INTO v_env FROM public.platform_financial_settings LIMIT 1;
    IF v_req.fiscal_receipt_provider = 'VFD_STUB' AND v_env = 'production' THEN
        RAISE EXCEPTION '403 Forbidden: VFD_STUB fiscal provider is not allowed in production.';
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

-- 4. FISCAL RECEIPTS QUEUE (NEVER BLOCKS ORDERING / INVOICING; IMMUTABLE NO-DELETE)
CREATE TABLE IF NOT EXISTS public.fiscal_receipts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_type VARCHAR(30) NOT NULL CHECK (source_type IN ('PAYMENT_RECEIPT', 'COMMISSION_INVOICE')),
    source_id TEXT NOT NULL,
    restaurant_id VARCHAR(80) NULL REFERENCES public.restaurants(id),
    provider VARCHAR(40) NOT NULL DEFAULT 'NONE',
    status VARCHAR(20) NOT NULL DEFAULT 'QUEUED'
        CHECK (status IN ('QUEUED', 'SENT', 'CONFIRMED', 'FAILED')),
    attempt_count INTEGER NOT NULL DEFAULT 0,
    next_retry_at TIMESTAMPTZ NULL,
    taxable_amount_tzs BIGINT NOT NULL DEFAULT 0 CHECK (taxable_amount_tzs >= 0),
    vat_amount_tzs BIGINT NOT NULL DEFAULT 0 CHECK (vat_amount_tzs >= 0),
    verification_code TEXT NULL,
    qr_payload TEXT NULL,
    provider_response JSONB NULL,
    last_error TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    confirmed_at TIMESTAMPTZ NULL,
    UNIQUE (source_type, source_id)
);

ALTER TABLE public.fiscal_receipts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_admin_select_fiscal_receipts ON public.fiscal_receipts;
CREATE POLICY p_admin_select_fiscal_receipts ON public.fiscal_receipts
    FOR SELECT USING (public.is_admin(auth.uid()));

CREATE OR REPLACE FUNCTION public.prevent_fiscal_receipt_delete()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '403 Forbidden: Fiscal receipts are immutable accounting records and cannot be deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_fiscal_receipt_delete ON public.fiscal_receipts;
CREATE TRIGGER trg_prevent_fiscal_receipt_delete
    BEFORE DELETE ON public.fiscal_receipts
    FOR EACH ROW EXECUTE FUNCTION public.prevent_fiscal_receipt_delete();

CREATE OR REPLACE FUNCTION public._enqueue_fiscal_receipt_internal(
    p_source_type TEXT,
    p_source_id TEXT,
    p_restaurant_id VARCHAR(80),
    p_taxable_amount_tzs BIGINT,
    p_vat_amount_tzs BIGINT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_enabled BOOLEAN := FALSE;
    v_provider VARCHAR(40) := 'NONE';
    v_id UUID;
BEGIN
    SELECT COALESCE(fiscal_receipts_enabled, FALSE), COALESCE(fiscal_receipt_provider, 'NONE')
    INTO v_enabled, v_provider
    FROM public.platform_financial_settings LIMIT 1;

    IF NOT v_enabled THEN
        RETURN NULL;
    END IF;

    INSERT INTO public.fiscal_receipts (
        source_type, source_id, restaurant_id, provider, status,
        taxable_amount_tzs, vat_amount_tzs, next_retry_at
    ) VALUES (
        p_source_type, p_source_id, p_restaurant_id, v_provider, 'QUEUED',
        GREATEST(0, COALESCE(p_taxable_amount_tzs, 0)),
        GREATEST(0, COALESCE(p_vat_amount_tzs, 0)),
        clock_timestamp()
    )
    ON CONFLICT (source_type, source_id) DO NOTHING
    RETURNING id INTO v_id;

    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public._enqueue_fiscal_receipt_internal(TEXT, TEXT, VARCHAR, BIGINT, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._enqueue_fiscal_receipt_internal(TEXT, TEXT, VARCHAR, BIGINT, BIGINT) TO service_role;

-- 5. VAT COLUMNS ON payment_receipts & RECREATE _issue_payment_receipt_internal (FROM 20261214000011)
ALTER TABLE public.payment_receipts
    ADD COLUMN IF NOT EXISTS vat_registered BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS vat_number VARCHAR(50) NULL,
    ADD COLUMN IF NOT EXISTS vat_rate_bps INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS vat_prices_inclusive BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS service_fee_vat_tzs BIGINT NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public._issue_payment_receipt_internal(
    p_payment_id VARCHAR(80) DEFAULT NULL,
    p_order_id VARCHAR(80) DEFAULT NULL
)
RETURNS VARCHAR(30)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_year INTEGER := EXTRACT(YEAR FROM (v_now AT TIME ZONE 'Africa/Dar_es_Salaam'))::INTEGER;
    v_last BIGINT;
    v_next BIGINT;
    v_existing VARCHAR(30);
    v_receipt_no VARCHAR(30);
    v_payment RECORD;
    v_order RECORD;
    v_rest RECORD;
    v_cfg RECORD;
    v_items JSONB := '[]'::jsonb;
    v_target_order_id VARCHAR(80) := p_order_id;
    v_customer_id UUID;
    v_restaurant_id VARCHAR(80);
    v_subtotal BIGINT := 0;
    v_delivery BIGINT := 0;
    v_service BIGINT := 0;
    v_total BIGINT := 0;
    v_method VARCHAR(30) := 'UNKNOWN';
    v_phone TEXT := NULL;
    v_prov_ref TEXT := NULL;
    v_res_id VARCHAR(80) := NULL;
    v_cm_id VARCHAR(80) := NULL;
    v_doc_time TIMESTAMPTZ := v_now;
    v_vat_active BOOLEAN := FALSE;
    v_service_vat BIGINT := 0;
    v_vat_batch_id UUID;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
        RAISE EXCEPTION '403 Forbidden: Internal receipt issuer requires service_role.';
    END IF;

    IF p_payment_id IS NULL AND p_order_id IS NULL THEN
        RAISE EXCEPTION '400 Bad Request: Either p_payment_id or p_order_id is required.';
    END IF;

    IF p_payment_id IS NOT NULL THEN
        SELECT * INTO v_payment FROM public.payments WHERE id = p_payment_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION '404 Not Found: Payment % does not exist.', p_payment_id;
        END IF;
        IF v_payment.payment_type = 'COMMISSION_SETTLEMENT' THEN
            RETURN NULL;
        END IF;
        v_target_order_id := COALESCE(v_target_order_id, v_payment.order_id);
        v_res_id := v_payment.reservation_id;
        v_cm_id := v_payment.custom_meal_request_id;
        v_doc_time := COALESCE(v_payment.paid_at, v_payment.created_at, v_now);
    END IF;

    INSERT INTO public.receipt_number_counters (receipt_year, last_number)
    VALUES (v_year, 0)
    ON CONFLICT (receipt_year) DO NOTHING;

    SELECT last_number INTO v_last
    FROM public.receipt_number_counters
    WHERE receipt_year = v_year
    FOR UPDATE;

    SELECT receipt_number INTO v_existing
    FROM public.payment_receipts
    WHERE (p_payment_id IS NOT NULL AND payment_id = p_payment_id)
       OR (v_target_order_id IS NOT NULL AND order_id = v_target_order_id)
    LIMIT 1;

    IF v_existing IS NOT NULL THEN
        RETURN v_existing;
    END IF;

    IF v_target_order_id IS NOT NULL THEN
        SELECT * INTO v_order FROM public.orders WHERE id = v_target_order_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION '404 Not Found: Order % does not exist.', v_target_order_id;
        END IF;

        v_customer_id := v_order.user_id;
        v_restaurant_id := v_order.restaurant_id;
        v_subtotal := COALESCE(v_order.subtotal_tzs, 0);
        v_delivery := COALESCE(v_order.delivery_fee_tzs, 0);
        v_service := COALESCE(v_order.service_fee_tzs, 0);
        v_total := COALESCE(v_order.total_tzs, 0);
        v_doc_time := COALESCE(v_order.created_at, v_doc_time);

        IF p_payment_id IS NOT NULL THEN
            v_method := COALESCE(v_payment.method_code, v_payment.payment_method::TEXT, 'ONLINE');
            v_phone := v_payment.phone_number;
            v_prov_ref := COALESCE(v_payment.provider_transaction_id, v_payment.provider_reference, v_payment.merchant_reference);
        ELSE
            v_method := 'CASH';
            v_phone := NULL;
            v_prov_ref := v_order.order_number;
        END IF;

        SELECT COALESCE(jsonb_agg(
            jsonb_build_object(
                'name', COALESCE(oi.item_name_snapshot, oi.item_name),
                'quantity', oi.quantity,
                'unit_price_tzs', oi.unit_price_tzs,
                'total_price_tzs', oi.total_price_tzs
            ) ORDER BY oi.id ASC
        ), '[]'::jsonb)
        INTO v_items
        FROM public.order_items oi
        WHERE oi.order_id = v_target_order_id;
    ELSE
        v_customer_id := v_payment.user_id;
        v_restaurant_id := v_payment.restaurant_id;
        v_subtotal := COALESCE(v_payment.amount_tzs, 0);
        v_total := COALESCE(v_payment.amount_tzs, 0);
        v_method := COALESCE(v_payment.method_code, v_payment.payment_method::TEXT, 'ONLINE');
        v_phone := v_payment.phone_number;
        v_prov_ref := COALESCE(v_payment.provider_transaction_id, v_payment.provider_reference, v_payment.merchant_reference);
    END IF;

    SELECT name, NULLIF(trim(COALESCE(tin_number, '')), '') AS tin_number
    INTO v_rest
    FROM public.restaurants
    WHERE id = v_restaurant_id;

    SELECT
        COALESCE(NULLIF(trim(platform_legal_name), ''), 'MloHub') AS plat_name,
        NULLIF(trim(COALESCE(platform_tin, '')), '') AS plat_tin,
        COALESCE(vat_registered, FALSE) AS vat_registered,
        vat_number,
        COALESCE(vat_rate_bps, 1800) AS vat_rate_bps,
        COALESCE(vat_prices_inclusive, TRUE) AS vat_prices_inclusive,
        vat_effective_from
    INTO v_cfg
    FROM public.platform_financial_settings
    LIMIT 1;

    -- VAT applies ONLY to customer service_fee_tzs on documents on/after vat_effective_from (taxed ONCE here, never on restaurant invoice)
    v_vat_active := (
        COALESCE(v_cfg.vat_registered, FALSE) = TRUE
        AND v_cfg.vat_effective_from IS NOT NULL
        AND v_doc_time >= v_cfg.vat_effective_from
    );
    IF v_vat_active AND v_service > 0 THEN
        v_service_vat := public._compute_vat_tzs(v_service, v_cfg.vat_rate_bps, v_cfg.vat_prices_inclusive);
    END IF;

    UPDATE public.receipt_number_counters
    SET last_number = last_number + 1
    WHERE receipt_year = v_year
    RETURNING last_number INTO v_next;

    v_receipt_no := 'MLO-' || v_year::TEXT || '-' || LPAD(v_next::TEXT, 6, '0');

    INSERT INTO public.payment_receipts (
        receipt_number, receipt_year,
        payment_id, order_id, reservation_id, custom_meal_request_id,
        customer_user_id, restaurant_id,
        restaurant_name, restaurant_tin,
        platform_name, platform_tin,
        items_snapshot, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs,
        currency, payment_method, masked_payer_phone, provider_reference,
        is_tax_invoice, vat_registered, vat_number, vat_rate_bps, vat_prices_inclusive, service_fee_vat_tzs
    ) VALUES (
        v_receipt_no, v_year,
        p_payment_id, v_target_order_id, v_res_id, v_cm_id,
        v_customer_id, v_restaurant_id,
        COALESCE(v_rest.name, 'Restaurant'), v_rest.tin_number,
        COALESCE(v_cfg.plat_name, 'MloHub'), v_cfg.plat_tin,
        v_items, v_subtotal, v_delivery, v_service, v_total,
        'TZS', v_method, public._mask_phone_for_receipt(v_phone), v_prov_ref,
        v_vat_active, v_vat_active,
        CASE WHEN v_vat_active THEN v_cfg.vat_number ELSE NULL END,
        CASE WHEN v_vat_active THEN v_cfg.vat_rate_bps ELSE 0 END,
        COALESCE(v_cfg.vat_prices_inclusive, TRUE),
        v_service_vat
    );

    -- Post balanced VAT_COLLECTED ledger movement for service fee VAT (when > 0)
    IF v_service_vat > 0 THEN
        INSERT INTO public.financial_posting_batches (batch_type, total_amount_tzs, is_balanced, idempotency_key)
        VALUES ('SERVICE_FEE_VAT', v_service_vat, FALSE, 'vat:receipt:' || v_receipt_no)
        ON CONFLICT (idempotency_key) DO NOTHING
        RETURNING id INTO v_vat_batch_id;

        IF v_vat_batch_id IS NOT NULL THEN
            INSERT INTO public.financial_ledger_entries (
                batch_id, entry_type, entity_type, entity_id, restaurant_id,
                amount_tzs, direction, account_type, reference_type, reference_id, description, idempotency_key
            ) VALUES
            (
                v_vat_batch_id, 'VAT_COLLECTED', 'RECEIPT', v_receipt_no, v_restaurant_id,
                v_service_vat, 'DEBIT', 'PLATFORM_REVENUE', 'RECEIPT', v_receipt_no,
                'VAT extracted from customer service fee on ' || v_receipt_no, 'vat:receipt:' || v_receipt_no || ':dr'
            ),
            (
                v_vat_batch_id, 'VAT_COLLECTED', 'RECEIPT', v_receipt_no, v_restaurant_id,
                v_service_vat, 'CREDIT', 'VAT_PAYABLE', 'RECEIPT', v_receipt_no,
                'VAT payable on customer service fee ' || v_receipt_no, 'vat:receipt:' || v_receipt_no || ':cr'
            );
            PERFORM public.close_and_verify_posting_batch(v_vat_batch_id);
        END IF;
    END IF;

    -- Enqueue fiscal receipt asynchronously (never blocks receipt issuance!)
    BEGIN
        IF v_service > 0 THEN
            PERFORM public._enqueue_fiscal_receipt_internal(
                'PAYMENT_RECEIPT', v_receipt_no, v_restaurant_id, v_service, v_service_vat
            );
        END IF;
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;

    RETURN v_receipt_no;
END;
$$;

-- 6. MONTHLY COMMISSION INVOICES & CREDIT NOTES (GAP-FREE INV-YYYY-NNNNNN / CN-YYYY-NNNNNN)
CREATE TABLE IF NOT EXISTS public.invoice_number_counters (
    document_type VARCHAR(20) NOT NULL CHECK (document_type IN ('INVOICE', 'CREDIT_NOTE')),
    invoice_year INTEGER NOT NULL,
    last_number BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (document_type, invoice_year)
);

CREATE TABLE IF NOT EXISTS public.restaurant_commission_invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_type VARCHAR(20) NOT NULL DEFAULT 'INVOICE'
        CHECK (document_type IN ('INVOICE', 'CREDIT_NOTE')),
    invoice_number VARCHAR(30) NOT NULL UNIQUE,
    original_invoice_id UUID NULL REFERENCES public.restaurant_commission_invoices(id),
    restaurant_id VARCHAR(80) NOT NULL REFERENCES public.restaurants(id),
    period_start TIMESTAMPTZ NOT NULL,
    period_end TIMESTAMPTZ NOT NULL,
    -- Snapshot of issuer & recipient legal details
    platform_name TEXT NOT NULL DEFAULT '',
    platform_address TEXT NOT NULL DEFAULT '',
    platform_tin TEXT NULL,
    vat_registered BOOLEAN NOT NULL DEFAULT FALSE,
    vat_number VARCHAR(50) NULL,
    vat_rate_bps INTEGER NOT NULL DEFAULT 0,
    vat_prices_inclusive BOOLEAN NOT NULL DEFAULT TRUE,
    restaurant_name TEXT NOT NULL,
    restaurant_address TEXT NULL,
    restaurant_tin TEXT NULL,
    -- Detailed breakdown
    line_items JSONB NOT NULL DEFAULT '[]'::jsonb,
    online_order_count INTEGER NOT NULL DEFAULT 0,
    cash_order_count INTEGER NOT NULL DEFAULT 0,
    online_commission_tzs BIGINT NOT NULL DEFAULT 0,
    cash_commission_tzs BIGINT NOT NULL DEFAULT 0,
    cash_service_fee_tzs BIGINT NOT NULL DEFAULT 0,
    commission_vat_tzs BIGINT NOT NULL DEFAULT 0,
    amount_netted_tzs BIGINT NOT NULL DEFAULT 0,
    gross_receivable_due_tzs BIGINT NOT NULL DEFAULT 0,
    credit_notes_applied_tzs BIGINT NOT NULL DEFAULT 0,
    amount_paid_tzs BIGINT NOT NULL DEFAULT 0,
    balance_due_tzs BIGINT NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'DUE'
        CHECK (status IN ('SETTLED', 'PARTIALLY_PAID', 'DUE')),
    notes TEXT NULL,
    issued_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_restaurant_monthly_invoice_period
    ON public.restaurant_commission_invoices (restaurant_id, period_start, period_end)
    WHERE document_type = 'INVOICE';

CREATE INDEX IF NOT EXISTS idx_commission_invoices_restaurant
    ON public.restaurant_commission_invoices (restaurant_id, period_start DESC);

ALTER TABLE public.restaurant_commission_invoices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_select_commission_invoices ON public.restaurant_commission_invoices;
CREATE POLICY p_select_commission_invoices ON public.restaurant_commission_invoices
    FOR SELECT USING (
        public.is_admin(auth.uid())
        OR EXISTS (
            SELECT 1 FROM public.restaurant_members rm
            WHERE rm.restaurant_id = restaurant_commission_invoices.restaurant_id
              AND rm.user_id = auth.uid()
              AND rm.is_active = TRUE
              AND (
                  rm.role = 'OWNER'
                  OR (rm.role = 'MANAGER' AND rm.permissions && ARRAY['ALL', 'FINANCE', 'MANAGE_FINANCE', 'VIEW_FINANCE'])
              )
        )
    );

-- Strict immutability: invoices & credit notes can NEVER be deleted, and billing terms can NEVER be edited
CREATE OR REPLACE FUNCTION public.protect_commission_invoices()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION '403 Forbidden: Commission invoices and credit notes are permanent accounting records and cannot be deleted.';
    END IF;
    IF TG_OP = 'UPDATE' THEN
        IF NEW.invoice_number IS DISTINCT FROM OLD.invoice_number
           OR NEW.document_type IS DISTINCT FROM OLD.document_type
           OR NEW.restaurant_id IS DISTINCT FROM OLD.restaurant_id
           OR NEW.period_start IS DISTINCT FROM OLD.period_start
           OR NEW.period_end IS DISTINCT FROM OLD.period_end
           OR NEW.online_commission_tzs IS DISTINCT FROM OLD.online_commission_tzs
           OR NEW.cash_commission_tzs IS DISTINCT FROM OLD.cash_commission_tzs
           OR NEW.cash_service_fee_tzs IS DISTINCT FROM OLD.cash_service_fee_tzs
           OR NEW.commission_vat_tzs IS DISTINCT FROM OLD.commission_vat_tzs
           OR NEW.amount_netted_tzs IS DISTINCT FROM OLD.amount_netted_tzs
           OR NEW.gross_receivable_due_tzs IS DISTINCT FROM OLD.gross_receivable_due_tzs
           OR NEW.line_items IS DISTINCT FROM OLD.line_items THEN
            RAISE EXCEPTION '403 Forbidden: Issued invoices cannot be edited; issue a CREDIT_NOTE instead.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_commission_invoices ON public.restaurant_commission_invoices;
CREATE TRIGGER trg_protect_commission_invoices
    BEFORE UPDATE OR DELETE ON public.restaurant_commission_invoices
    FOR EACH ROW EXECUTE FUNCTION public.protect_commission_invoices();

-- 7. ALLOCATION: apply_receivable_payments_to_invoices (OLDEST-FIRST, DRIVEN BY LEDGER CREDITS)
CREATE OR REPLACE FUNCTION public.apply_receivable_payments_to_invoices(
    p_restaurant_id VARCHAR(80)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_total_credits BIGINT := 0;
    v_remaining BIGINT := 0;
    v_inv RECORD;
    v_net_due BIGINT;
    v_applied BIGINT;
    v_bal BIGINT;
    v_status VARCHAR(20);
    v_updated INTEGER := 0;
BEGIN
    -- Sum ALL credits on RESTAURANT_RECEIVABLE (COMMISSION_SETTLEMENT + Settlement V2 netting + Credit Notes)
    SELECT COALESCE(SUM(amount_tzs), 0)::BIGINT
    INTO v_total_credits
    FROM public.financial_ledger_entries
    WHERE restaurant_id = p_restaurant_id
      AND account_type = 'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum
      AND direction = 'CREDIT'::public.financial_direction_enum;

    v_remaining := v_total_credits;

    FOR v_inv IN
        SELECT id, gross_receivable_due_tzs, credit_notes_applied_tzs
        FROM public.restaurant_commission_invoices
        WHERE restaurant_id = p_restaurant_id
          AND document_type = 'INVOICE'
        ORDER BY period_start ASC, issued_at ASC
        FOR UPDATE
    LOOP
        -- Note: credit note ledger credits are already included in v_total_credits; allocate cleanly oldest-first
        v_net_due := GREATEST(0, v_inv.gross_receivable_due_tzs);
        v_applied := LEAST(v_net_due, GREATEST(0, v_remaining));
        v_remaining := v_remaining - v_applied;
        v_bal := GREATEST(0, v_net_due - v_applied);

        IF v_bal = 0 THEN
            v_status := 'SETTLED';
        ELSIF v_applied > 0 THEN
            v_status := 'PARTIALLY_PAID';
        ELSE
            v_status := 'DUE';
        END IF;

        UPDATE public.restaurant_commission_invoices
        SET amount_paid_tzs = v_applied,
            balance_due_tzs = v_bal,
            status = v_status
        WHERE id = v_inv.id;

        v_updated := v_updated + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'restaurant_id', p_restaurant_id,
        'total_credits_tzs', v_total_credits,
        'invoices_updated', v_updated
    );
END;
$$;

REVOKE ALL ON FUNCTION public.apply_receivable_payments_to_invoices(VARCHAR) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_receivable_payments_to_invoices(VARCHAR) TO service_role;

-- Auto-allocate whenever any CREDIT hits RESTAURANT_RECEIVABLE (COMMISSION_SETTLEMENT capture or V2 netting!)
CREATE OR REPLACE FUNCTION public.trg_auto_allocate_receivable_credits()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.account_type = 'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum
       AND NEW.direction = 'CREDIT'::public.financial_direction_enum
       AND NEW.restaurant_id IS NOT NULL THEN
        PERFORM public.apply_receivable_payments_to_invoices(NEW.restaurant_id);
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_allocate_receivable_credits ON public.financial_ledger_entries;
CREATE TRIGGER trg_auto_allocate_receivable_credits
    AFTER INSERT ON public.financial_ledger_entries
    FOR EACH ROW EXECUTE FUNCTION public.trg_auto_allocate_receivable_credits();

-- 8. MONTHLY COMMISSION INVOICE GENERATOR (1st of month for previous month, idempotent)
CREATE OR REPLACE FUNCTION public.generate_monthly_commission_invoices_job(
    p_month_start DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_target_month DATE := COALESCE(
        date_trunc('month', p_month_start)::DATE,
        (date_trunc('month', (clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')) - INTERVAL '1 month')::DATE
    );
    v_period_start TIMESTAMPTZ := (v_target_month::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_period_end   TIMESTAMPTZ := ((v_target_month + INTERVAL '1 month')::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_inv_year     INTEGER := EXTRACT(YEAR FROM v_target_month)::INTEGER;
    v_cfg          RECORD;
    v_rest         RECORD;
    v_next_seq     BIGINT;
    v_inv_no       VARCHAR(30);
    v_inv_id       UUID;
    v_lines        JSONB;
    v_online_cnt   INTEGER;
    v_cash_cnt     INTEGER;
    v_online_comm  BIGINT;
    v_cash_comm    BIGINT;
    v_cash_svc     BIGINT;
    v_vatable_online BIGINT;
    v_vatable_cash   BIGINT;
    v_vat_online   BIGINT;
    v_vat_cash     BIGINT;
    v_comm_vat     BIGINT;
    v_vat_active   BOOLEAN;
    v_amount_netted BIGINT;
    v_gross_due    BIGINT;
    v_vat_batch_id UUID;
    v_created      INTEGER := 0;
    v_skipped      INTEGER := 0;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
        RAISE EXCEPTION '403 Forbidden: Monthly invoice generator requires service_role.';
    END IF;

    SELECT
        COALESCE(platform_legal_name, '') AS plat_name,
        COALESCE(platform_address, '') AS plat_addr,
        NULLIF(trim(COALESCE(platform_tin, '')), '') AS plat_tin,
        COALESCE(vat_registered, FALSE) AS vat_registered,
        vat_number,
        COALESCE(vat_rate_bps, 1800) AS vat_rate_bps,
        COALESCE(vat_prices_inclusive, TRUE) AS vat_prices_inclusive,
        vat_effective_from
    INTO v_cfg
    FROM public.platform_financial_settings LIMIT 1;

    -- Lock invoice year counter up front for gap-free sequencing
    INSERT INTO public.invoice_number_counters (document_type, invoice_year, last_number)
    VALUES ('INVOICE', v_inv_year, 0)
    ON CONFLICT (document_type, invoice_year) DO NOTHING;

    PERFORM 1 FROM public.invoice_number_counters
    WHERE document_type = 'INVOICE' AND invoice_year = v_inv_year
    FOR UPDATE;

    FOR v_rest IN
        SELECT DISTINCT r.id, r.name, r.address, NULLIF(trim(COALESCE(r.tin_number, '')), '') AS tin_number
        FROM public.restaurants r
        JOIN public.orders o ON o.restaurant_id = r.id
        WHERE o.created_at >= v_period_start
          AND o.created_at < v_period_end
          AND o.status <> 'CANCELLED'::public.order_status_enum
          AND o.payment_status = 'SUCCESS'::public.payment_status_enum
        ORDER BY r.id ASC
    LOOP
        IF EXISTS (
            SELECT 1 FROM public.restaurant_commission_invoices
            WHERE restaurant_id = v_rest.id
              AND period_start = v_period_start
              AND period_end = v_period_end
              AND document_type = 'INVOICE'
        ) THEN
            v_skipped := v_skipped + 1;
            CONTINUE;
        END IF;

        -- Aggregate orders by dining_option & payment mode (online vs cash)
        WITH base_orders AS (
            SELECT
                o.id,
                COALESCE(o.dining_option, 'Takeaway') AS dining_option,
                (o.cash_confirmed_at IS NOT NULL OR o.payment_method = 'CASH') AS is_cash,
                o.created_at,
                COALESCE(s.platform_commission_tzs, 0)::BIGINT AS commission_tzs,
                COALESCE(s.customer_service_fee_tzs, o.service_fee_tzs, 0)::BIGINT AS service_fee_tzs,
                COALESCE(s.commission_basis_points_snapshot, 0)::INTEGER AS rate_bps
            FROM public.orders o
            LEFT JOIN public.order_financial_snapshots s ON s.order_id = o.id
            WHERE o.restaurant_id = v_rest.id
              AND o.created_at >= v_period_start
              AND o.created_at < v_period_end
              AND o.status <> 'CANCELLED'::public.order_status_enum
              AND o.payment_status = 'SUCCESS'::public.payment_status_enum
        )
        SELECT
            COALESCE(COUNT(*) FILTER (WHERE NOT is_cash), 0)::INTEGER,
            COALESCE(COUNT(*) FILTER (WHERE is_cash), 0)::INTEGER,
            COALESCE(SUM(commission_tzs) FILTER (WHERE NOT is_cash), 0)::BIGINT,
            COALESCE(SUM(commission_tzs) FILTER (WHERE is_cash), 0)::BIGINT,
            COALESCE(SUM(service_fee_tzs) FILTER (WHERE is_cash), 0)::BIGINT,
            COALESCE(SUM(commission_tzs) FILTER (WHERE NOT is_cash AND v_cfg.vat_registered AND v_cfg.vat_effective_from IS NOT NULL AND created_at >= v_cfg.vat_effective_from), 0)::BIGINT,
            COALESCE(SUM(commission_tzs) FILTER (WHERE is_cash AND v_cfg.vat_registered AND v_cfg.vat_effective_from IS NOT NULL AND created_at >= v_cfg.vat_effective_from), 0)::BIGINT
        INTO v_online_cnt, v_cash_cnt, v_online_comm, v_cash_comm, v_cash_svc, v_vatable_online, v_vatable_cash
        FROM base_orders;

        -- Build per-type line items (online lines marked deducted_from_payouts = TRUE)
        WITH grouped AS (
            SELECT
                COALESCE(o.dining_option, 'Takeaway') AS dining_option,
                (o.cash_confirmed_at IS NOT NULL OR o.payment_method = 'CASH') AS is_cash,
                COALESCE(s.commission_basis_points_snapshot, 0)::INTEGER AS rate_bps,
                COUNT(*)::INTEGER AS order_count,
                COALESCE(SUM(s.platform_commission_tzs), 0)::BIGINT AS commission_tzs,
                COALESCE(SUM(CASE WHEN (o.cash_confirmed_at IS NOT NULL OR o.payment_method = 'CASH') THEN COALESCE(s.customer_service_fee_tzs, o.service_fee_tzs, 0) ELSE 0 END), 0)::BIGINT AS cash_service_fee_tzs
            FROM public.orders o
            LEFT JOIN public.order_financial_snapshots s ON s.order_id = o.id
            WHERE o.restaurant_id = v_rest.id
              AND o.created_at >= v_period_start
              AND o.created_at < v_period_end
              AND o.status <> 'CANCELLED'::public.order_status_enum
              AND o.payment_status = 'SUCCESS'::public.payment_status_enum
            GROUP BY 1, 2, 3
        )
        SELECT COALESCE(jsonb_agg(
            jsonb_build_object(
                'dining_option', dining_option,
                'is_cash', is_cash,
                'rate_bps', rate_bps,
                'order_count', order_count,
                'commission_tzs', commission_tzs,
                'cash_service_fee_tzs', cash_service_fee_tzs,
                'deducted_from_payouts', (NOT is_cash)
            ) ORDER BY is_cash ASC, dining_option ASC, rate_bps ASC
        ), '[]'::jsonb)
        INTO v_lines
        FROM grouped;

        -- VAT ONLY on commission (online + cash); NEVER on cash_service_fee (already taxed on customer receipt!)
        v_vat_active := (
            v_cfg.vat_registered = TRUE
            AND v_cfg.vat_effective_from IS NOT NULL
            AND (v_vatable_online > 0 OR v_vatable_cash > 0)
        );
        v_vat_online := CASE WHEN v_vat_active THEN public._compute_vat_tzs(v_vatable_online, v_cfg.vat_rate_bps, v_cfg.vat_prices_inclusive) ELSE 0 END;
        v_vat_cash   := CASE WHEN v_vat_active THEN public._compute_vat_tzs(v_vatable_cash,   v_cfg.vat_rate_bps, v_cfg.vat_prices_inclusive) ELSE 0 END;
        v_comm_vat   := v_vat_online + v_vat_cash;

        -- Online commission is already deducted from payouts -> amount_netted; NEVER part of balance_due
        v_amount_netted := v_online_comm + CASE WHEN NOT v_cfg.vat_prices_inclusive THEN v_vat_online ELSE 0 END;
        v_gross_due     := v_cash_comm + v_cash_svc + CASE WHEN NOT v_cfg.vat_prices_inclusive THEN v_vat_cash ELSE 0 END;

        UPDATE public.invoice_number_counters
        SET last_number = last_number + 1
        WHERE document_type = 'INVOICE' AND invoice_year = v_inv_year
        RETURNING last_number INTO v_next_seq;

        v_inv_no := 'INV-' || v_inv_year::TEXT || '-' || LPAD(v_next_seq::TEXT, 6, '0');

        INSERT INTO public.restaurant_commission_invoices (
            document_type, invoice_number, restaurant_id, period_start, period_end,
            platform_name, platform_address, platform_tin,
            vat_registered, vat_number, vat_rate_bps, vat_prices_inclusive,
            restaurant_name, restaurant_address, restaurant_tin,
            line_items, online_order_count, cash_order_count,
            online_commission_tzs, cash_commission_tzs, cash_service_fee_tzs,
            commission_vat_tzs, amount_netted_tzs, gross_receivable_due_tzs,
            amount_paid_tzs, balance_due_tzs,
            status
        ) VALUES (
            'INVOICE', v_inv_no, v_rest.id, v_period_start, v_period_end,
            v_cfg.plat_name, v_cfg.plat_addr, v_cfg.plat_tin,
            v_vat_active, CASE WHEN v_vat_active THEN v_cfg.vat_number ELSE NULL END,
            CASE WHEN v_vat_active THEN v_cfg.vat_rate_bps ELSE 0 END,
            v_cfg.vat_prices_inclusive,
            v_rest.name, v_rest.address, v_rest.tin_number,
            v_lines, v_online_cnt, v_cash_cnt,
            v_online_comm, v_cash_comm, v_cash_svc,
            v_comm_vat, v_amount_netted, v_gross_due,
            0, v_gross_due,
            CASE WHEN v_gross_due = 0 THEN 'SETTLED' ELSE 'DUE' END
        ) RETURNING id INTO v_inv_id;

        -- Post balanced VAT_COLLECTED ledger entry for commission VAT
        IF v_comm_vat > 0 THEN
            INSERT INTO public.financial_posting_batches (batch_type, total_amount_tzs, is_balanced, idempotency_key)
            VALUES ('COMMISSION_INVOICE_VAT', v_comm_vat, FALSE, 'vat:invoice:' || v_inv_no)
            ON CONFLICT (idempotency_key) DO NOTHING
            RETURNING id INTO v_vat_batch_id;

            IF v_vat_batch_id IS NOT NULL THEN
                INSERT INTO public.financial_ledger_entries (
                    batch_id, entry_type, entity_type, entity_id, restaurant_id,
                    amount_tzs, direction, account_type, reference_type, reference_id, description, idempotency_key
                ) VALUES
                (
                    v_vat_batch_id, 'VAT_COLLECTED', 'INVOICE', v_inv_no, v_rest.id,
                    v_comm_vat, 'DEBIT',
                    CASE WHEN NOT v_cfg.vat_prices_inclusive AND v_vat_cash > 0 AND v_vat_online = 0 THEN 'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum ELSE 'PLATFORM_REVENUE'::public.financial_account_type_enum END,
                    'INVOICE', v_inv_no, 'Commission VAT on ' || v_inv_no, 'vat:invoice:' || v_inv_no || ':dr'
                ),
                (
                    v_vat_batch_id, 'VAT_COLLECTED', 'INVOICE', v_inv_no, v_rest.id,
                    v_comm_vat, 'CREDIT', 'VAT_PAYABLE',
                    'INVOICE', v_inv_no, 'VAT payable on commission invoice ' || v_inv_no, 'vat:invoice:' || v_inv_no || ':cr'
                );
                PERFORM public.close_and_verify_posting_batch(v_vat_batch_id);
            END IF;
        END IF;

        -- Allocate any existing receivable payments / V2 nettings immediately
        PERFORM public.apply_receivable_payments_to_invoices(v_rest.id);

        -- Enqueue fiscal receipt asynchronously (never blocks invoicing)
        BEGIN
            IF (v_online_comm + v_cash_comm) > 0 THEN
                PERFORM public._enqueue_fiscal_receipt_internal(
                    'COMMISSION_INVOICE', v_inv_no, v_rest.id, (v_online_comm + v_cash_comm), v_comm_vat
                );
            END IF;
        EXCEPTION WHEN OTHERS THEN
            NULL;
        END;

        v_created := v_created + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'period_start', v_period_start,
        'period_end', v_period_end,
        'created', v_created,
        'skipped', v_skipped
    );
END;
$$;

REVOKE ALL ON FUNCTION public.generate_monthly_commission_invoices_job(DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_monthly_commission_invoices_job(DATE) TO service_role;

-- 9. CREDIT NOTES (CN-YYYY-NNNNNN; NEVER EDIT AN ISSUED INVOICE)
CREATE OR REPLACE FUNCTION public.issue_commission_credit_note_secure(
    p_original_invoice_id UUID,
    p_credit_amount_tzs BIGINT,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_orig RECORD;
    v_year INTEGER := EXTRACT(YEAR FROM (clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam'))::INTEGER;
    v_next BIGINT;
    v_cn_no VARCHAR(30);
    v_cn_id UUID;
    v_vat_reversal BIGINT := 0;
    v_batch_id UUID;
BEGIN
    PERFORM public.require_admin_aal2();

    IF p_credit_amount_tzs IS NULL OR p_credit_amount_tzs <= 0 THEN
        RAISE EXCEPTION '400 Bad Request: Credit note amount must be positive.';
    END IF;
    IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
        RAISE EXCEPTION '400 Bad Request: Credit note reason (min 5 chars) is required.';
    END IF;

    SELECT * INTO v_orig FROM public.restaurant_commission_invoices WHERE id = p_original_invoice_id;
    IF NOT FOUND OR v_orig.document_type <> 'INVOICE' THEN
        RAISE EXCEPTION '404 Not Found: Original invoice % not found.', p_original_invoice_id;
    END IF;

    IF v_orig.vat_registered AND v_orig.vat_rate_bps > 0 THEN
        v_vat_reversal := public._compute_vat_tzs(p_credit_amount_tzs, v_orig.vat_rate_bps, v_orig.vat_prices_inclusive);
    END IF;

    INSERT INTO public.invoice_number_counters (document_type, invoice_year, last_number)
    VALUES ('CREDIT_NOTE', v_year, 0)
    ON CONFLICT (document_type, invoice_year) DO NOTHING;

    UPDATE public.invoice_number_counters
    SET last_number = last_number + 1
    WHERE document_type = 'CREDIT_NOTE' AND invoice_year = v_year
    RETURNING last_number INTO v_next;

    v_cn_no := 'CN-' || v_year::TEXT || '-' || LPAD(v_next::TEXT, 6, '0');

    INSERT INTO public.restaurant_commission_invoices (
        document_type, invoice_number, original_invoice_id, restaurant_id,
        period_start, period_end,
        platform_name, platform_address, platform_tin,
        vat_registered, vat_number, vat_rate_bps, vat_prices_inclusive,
        restaurant_name, restaurant_address, restaurant_tin,
        line_items, cash_commission_tzs, commission_vat_tzs,
        gross_receivable_due_tzs, balance_due_tzs, status, notes
    ) VALUES (
        'CREDIT_NOTE', v_cn_no, v_orig.id, v_orig.restaurant_id,
        v_orig.period_start, v_orig.period_end,
        v_orig.platform_name, v_orig.platform_address, v_orig.platform_tin,
        v_orig.vat_registered, v_orig.vat_number, v_orig.vat_rate_bps, v_orig.vat_prices_inclusive,
        v_orig.restaurant_name, v_orig.restaurant_address, v_orig.restaurant_tin,
        jsonb_build_array(jsonb_build_object('reason', trim(p_reason), 'credit_amount_tzs', p_credit_amount_tzs, 'original_invoice_number', v_orig.invoice_number)),
        -p_credit_amount_tzs, -v_vat_reversal,
        0, 0, 'SETTLED', trim(p_reason)
    ) RETURNING id INTO v_cn_id;

    -- Post balanced ledger credit to RESTAURANT_RECEIVABLE (automatically re-allocates original invoice via trigger!)
    INSERT INTO public.financial_posting_batches (batch_type, total_amount_tzs, is_balanced, idempotency_key)
    VALUES ('COMMISSION_CREDIT_NOTE', p_credit_amount_tzs, FALSE, 'credit_note:' || v_cn_no)
    RETURNING id INTO v_batch_id;

    IF v_vat_reversal > 0 AND v_vat_reversal < p_credit_amount_tzs THEN
        INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id,
            amount_tzs, direction, account_type, reference_type, reference_id, description, idempotency_key
        ) VALUES
        (v_batch_id, 'FINANCIAL_ADJUSTMENT', 'CREDIT_NOTE', v_cn_no, v_orig.restaurant_id,
         p_credit_amount_tzs - v_vat_reversal, 'DEBIT', 'PLATFORM_REVENUE', 'CREDIT_NOTE', v_cn_no,
         'Credit note ' || v_cn_no || ': ' || trim(p_reason), 'cn:' || v_cn_no || ':dr_rev'),
        (v_batch_id, 'VAT_COLLECTED', 'CREDIT_NOTE', v_cn_no, v_orig.restaurant_id,
         v_vat_reversal, 'DEBIT', 'VAT_PAYABLE', 'CREDIT_NOTE', v_cn_no,
         'VAT reversal on credit note ' || v_cn_no, 'cn:' || v_cn_no || ':dr_vat'),
        (v_batch_id, 'FINANCIAL_ADJUSTMENT', 'CREDIT_NOTE', v_cn_no, v_orig.restaurant_id,
         p_credit_amount_tzs, 'CREDIT', 'RESTAURANT_RECEIVABLE', 'CREDIT_NOTE', v_cn_no,
         'Credit note applied to ' || v_orig.invoice_number, 'cn:' || v_cn_no || ':cr_recv');
    ELSE
        INSERT INTO public.financial_ledger_entries (
            batch_id, entry_type, entity_type, entity_id, restaurant_id,
            amount_tzs, direction, account_type, reference_type, reference_id, description, idempotency_key
        ) VALUES
        (v_batch_id, 'FINANCIAL_ADJUSTMENT', 'CREDIT_NOTE', v_cn_no, v_orig.restaurant_id,
         p_credit_amount_tzs, 'DEBIT', 'PLATFORM_REVENUE', 'CREDIT_NOTE', v_cn_no,
         'Credit note ' || v_cn_no || ': ' || trim(p_reason), 'cn:' || v_cn_no || ':dr_rev'),
        (v_batch_id, 'FINANCIAL_ADJUSTMENT', 'CREDIT_NOTE', v_cn_no, v_orig.restaurant_id,
         p_credit_amount_tzs, 'CREDIT', 'RESTAURANT_RECEIVABLE', 'CREDIT_NOTE', v_cn_no,
         'Credit note applied to ' || v_orig.invoice_number, 'cn:' || v_cn_no || ':cr_recv');
    END IF;

    PERFORM public.close_and_verify_posting_batch(v_batch_id);

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'), 'ISSUE_COMMISSION_CREDIT_NOTE', 'COMMISSION_INVOICE', v_cn_id::TEXT,
        jsonb_build_object('credit_note_number', v_cn_no, 'original_invoice_number', v_orig.invoice_number, 'amount_tzs', p_credit_amount_tzs, 'reason', trim(p_reason))
    );

    RETURN jsonb_build_object(
        'success', TRUE, 'credit_note_id', v_cn_id, 'credit_note_number', v_cn_no,
        'original_invoice_id', v_orig.id, 'vat_reversal_tzs', v_vat_reversal
    );
END;
$$;

REVOKE ALL ON FUNCTION public.issue_commission_credit_note_secure(UUID, BIGINT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.issue_commission_credit_note_secure(UUID, BIGINT, TEXT) TO authenticated;

-- 10. RESTAURANT & ADMIN INVOICE READ RPCs (FINANCE RBAC)
CREATE OR REPLACE FUNCTION public.get_restaurant_commission_invoices(
    p_restaurant_id VARCHAR(80),
    p_limit INTEGER DEFAULT 24
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_allowed BOOLEAN := FALSE;
    v_rows JSONB;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION '401 Unauthorized: Authentication required.'; END IF;

    SELECT (
        public.is_admin(v_uid)
        OR EXISTS (
            SELECT 1 FROM public.restaurant_members rm
            WHERE rm.restaurant_id = p_restaurant_id
              AND rm.user_id = v_uid
              AND rm.is_active = TRUE
              AND (
                  rm.role = 'OWNER'
                  OR (rm.role = 'MANAGER' AND rm.permissions && ARRAY['ALL', 'FINANCE', 'MANAGE_FINANCE', 'VIEW_FINANCE'])
              )
        )
    ) INTO v_allowed;

    IF NOT v_allowed THEN
        RAISE EXCEPTION '403 Forbidden: Finance permission required to view commission invoices.';
    END IF;

    SELECT COALESCE(jsonb_agg(to_jsonb(inv) ORDER BY inv.period_start DESC, inv.issued_at DESC), '[]'::jsonb)
    INTO v_rows
    FROM (
        SELECT *
        FROM public.restaurant_commission_invoices
        WHERE restaurant_id = p_restaurant_id
        ORDER BY period_start DESC, issued_at DESC
        LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 24), 100))
    ) inv;

    RETURN jsonb_build_object('restaurant_id', p_restaurant_id, 'invoices', v_rows);
END;
$$;

REVOKE ALL ON FUNCTION public.get_restaurant_commission_invoices(VARCHAR, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_restaurant_commission_invoices(VARCHAR, INTEGER) TO authenticated;

-- 11. ACCOUNTANT FINANCE REPORTS (100% DERIVED FROM LEDGER)
CREATE OR REPLACE FUNCTION public.get_admin_finance_reports(
    p_from_date DATE DEFAULT NULL,
    p_to_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_from DATE := COALESCE(p_from_date, (clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE - 30);
    v_to   DATE := COALESCE(p_to_date,   (clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE);
    v_start TIMESTAMPTZ := (v_from::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_end   TIMESTAMPTZ := ((v_to + 1)::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_cfg RECORD;
    v_daily JSONB;
    v_receivables JSONB;
    v_payables JSONB;
    v_vat JSONB;
    v_unbalanced INTEGER;
    v_open_mismatches INTEGER;
    v_prev_month_invoices INTEGER;
BEGIN
    IF v_uid IS NULL OR NOT public.is_admin(v_uid) THEN
        RAISE EXCEPTION '403 Forbidden: Admin access required for finance reports.';
    END IF;

    SELECT
        COALESCE(vat_registered, FALSE) AS vat_registered,
        vat_number,
        COALESCE(vat_rate_bps, 1800) AS vat_rate_bps,
        COALESCE(vat_prices_inclusive, TRUE) AS vat_prices_inclusive,
        vat_effective_from,
        COALESCE(fiscal_receipts_enabled, FALSE) AS fiscal_receipts_enabled,
        COALESCE(fiscal_receipt_provider, 'NONE') AS fiscal_receipt_provider,
        COALESCE(payouts_paused_for_reconciliation, FALSE) AS payouts_paused
    INTO v_cfg
    FROM public.platform_financial_settings LIMIT 1;

    -- 1) Daily money summary from financial_ledger_entries
    SELECT COALESCE(jsonb_agg(row_to_json(d) ORDER BY d.day_eat DESC), '[]'::jsonb)
    INTO v_daily
    FROM (
        SELECT
            (fle.occurred_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE AS day_eat,
            COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.entry_type = 'PAYMENT_COLLECTION' AND fle.direction = 'DEBIT'), 0)::BIGINT AS online_collected_tzs,
            COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.entry_type = 'CASH_COMMISSION_DUE' AND fle.direction = 'DEBIT'), 0)::BIGINT AS cash_fees_billed_tzs,
            COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.entry_type IN ('PLATFORM_COMMISSION', 'CASH_COMMISSION_DUE') AND fle.account_type = 'PLATFORM_REVENUE' AND fle.direction = 'CREDIT'), 0)::BIGINT AS commission_and_fees_tzs,
            COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.entry_type = 'REFUND_REVERSAL' AND fle.direction = 'DEBIT'), 0)::BIGINT AS refunds_tzs,
            COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.entry_type = 'SETTLEMENT_PAYOUT' AND fle.direction = 'DEBIT'), 0)::BIGINT AS payouts_tzs,
            COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.entry_type = 'VAT_COLLECTED' AND fle.account_type = 'VAT_PAYABLE' AND fle.direction = 'CREDIT')
                     - SUM(fle.amount_tzs) FILTER (WHERE fle.entry_type = 'VAT_COLLECTED' AND fle.account_type = 'VAT_PAYABLE' AND fle.direction = 'DEBIT'), 0)::BIGINT AS vat_net_tzs
        FROM public.financial_ledger_entries fle
        WHERE fle.occurred_at >= v_start AND fle.occurred_at < v_end
        GROUP BY 1
    ) d;

    -- 2) Receivables ageing per restaurant (from RESTAURANT_RECEIVABLE ledger entries)
    SELECT COALESCE(jsonb_agg(row_to_json(rec) ORDER BY rec.owed_tzs DESC), '[]'::jsonb)
    INTO v_receivables
    FROM (
        SELECT
            fle.restaurant_id,
            r.name AS restaurant_name,
            GREATEST(0, COALESCE(SUM(CASE WHEN fle.direction = 'DEBIT' THEN fle.amount_tzs ELSE -fle.amount_tzs END), 0))::BIGINT AS owed_tzs,
            MIN(fle.occurred_at) FILTER (WHERE fle.direction = 'DEBIT') AS oldest_debit_at,
            GREATEST(0, EXTRACT(DAY FROM (clock_timestamp() - MIN(fle.occurred_at) FILTER (WHERE fle.direction = 'DEBIT')))::INTEGER) AS age_days
        FROM public.financial_ledger_entries fle
        JOIN public.restaurants r ON r.id = fle.restaurant_id
        WHERE fle.account_type = 'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum
        GROUP BY fle.restaurant_id, r.name
        HAVING COALESCE(SUM(CASE WHEN fle.direction = 'DEBIT' THEN fle.amount_tzs ELSE -fle.amount_tzs END), 0) > 0
    ) rec;

    -- 3) Payables summary per restaurant (from RESTAURANT_PAYABLE ledger entries)
    SELECT COALESCE(jsonb_agg(row_to_json(pay) ORDER BY pay.payable_tzs DESC), '[]'::jsonb)
    INTO v_payables
    FROM (
        SELECT
            fle.restaurant_id,
            r.name AS restaurant_name,
            GREATEST(0, COALESCE(SUM(CASE WHEN fle.direction = 'CREDIT' THEN fle.amount_tzs ELSE -fle.amount_tzs END), 0))::BIGINT AS payable_tzs
        FROM public.financial_ledger_entries fle
        JOIN public.restaurants r ON r.id = fle.restaurant_id
        WHERE fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
        GROUP BY fle.restaurant_id, r.name
        HAVING COALESCE(SUM(CASE WHEN fle.direction = 'CREDIT' THEN fle.amount_tzs ELSE -fle.amount_tzs END), 0) > 0
    ) pay;

    -- 4) VAT summary from VAT_PAYABLE account
    SELECT jsonb_build_object(
        'vat_registered', v_cfg.vat_registered,
        'vat_number', v_cfg.vat_number,
        'vat_rate_bps', v_cfg.vat_rate_bps,
        'vat_prices_inclusive', v_cfg.vat_prices_inclusive,
        'vat_effective_from', v_cfg.vat_effective_from,
        'vat_collected_tzs', COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'CREDIT'), 0)::BIGINT,
        'vat_reversed_tzs', COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'DEBIT'), 0)::BIGINT,
        'vat_net_payable_tzs', COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount_tzs ELSE -amount_tzs END), 0)::BIGINT
    )
    INTO v_vat
    FROM public.financial_ledger_entries
    WHERE account_type = 'VAT_PAYABLE'::public.financial_account_type_enum
      AND occurred_at >= v_start AND occurred_at < v_end;

    -- 5) Monthly close checklist
    SELECT COUNT(*)::INTEGER INTO v_unbalanced
    FROM (
        SELECT batch_id FROM public.financial_ledger_entries
        GROUP BY batch_id
        HAVING COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'DEBIT'), 0)
            <> COALESCE(SUM(amount_tzs) FILTER (WHERE direction = 'CREDIT'), 0)
    ) u;

    SELECT COUNT(*)::INTEGER INTO v_open_mismatches
    FROM public.reconciliation_runs WHERE status = 'MISMATCH';

    SELECT COUNT(*)::INTEGER INTO v_prev_month_invoices
    FROM public.restaurant_commission_invoices
    WHERE document_type = 'INVOICE'
      AND period_start = ((date_trunc('month', (clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')) - INTERVAL '1 month')::DATE::TIMESTAMP AT TIME ZONE 'Africa/Dar_es_Salaam');

    RETURN jsonb_build_object(
        'from_date', v_from,
        'to_date', v_to,
        'tax_settings', to_jsonb(v_cfg),
        'daily_money_summary', v_daily,
        'receivables_ageing', v_receivables,
        'payables_summary', v_payables,
        'vat_summary', v_vat,
        'monthly_close_checklist', jsonb_build_object(
            'ledger_balanced', (v_unbalanced = 0),
            'unbalanced_batches_count', v_unbalanced,
            'payouts_paused_for_reconciliation', v_cfg.payouts_paused,
            'open_reconciliation_mismatches', v_open_mismatches,
            'last_month_invoices_count', v_prev_month_invoices
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_finance_reports(DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_finance_reports(DATE, DATE) TO authenticated;

-- 12. RECREATE mlohub_cron_job_definitions (FROM 20261212000002) TO REGISTER MONTHLY INVOICING CRON (11 JOBS)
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
        ('process-notification-outbox', '* * * * *', $cmd$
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
      $cmd$, 'Notification Outbox Worker', 'Kutuma arifa na SMS', 'Every 1 min', 1, TRUE),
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

-- Unschedule-first & register monthly invoice cron if pg_cron is active
DO $$
DECLARE v_jid BIGINT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') AND to_regclass('cron.job') IS NOT NULL THEN
        FOR v_jid IN SELECT jobid FROM cron.job WHERE jobname = 'mlohub_monthly_commission_invoices' LOOP
            PERFORM cron.unschedule(v_jid);
        END LOOP;
        PERFORM cron.schedule('mlohub_monthly_commission_invoices', '0 0 1 * *', $cmd$SELECT public.generate_monthly_commission_invoices_job();$cmd$);
    END IF;
END $$;
