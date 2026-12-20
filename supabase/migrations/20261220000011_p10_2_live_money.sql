-- ============================================================================
-- P10-2: Live Money — TRA VFD API Receipts, Daily Reconciliation, Payout Safety
-- ============================================================================

-- 1. Fiscal receipts: store receipt_number and linked support_case_id
ALTER TABLE public.fiscal_receipts
    ADD COLUMN IF NOT EXISTS receipt_number TEXT NULL,
    ADD COLUMN IF NOT EXISTS support_case_id UUID NULL;

-- 2. Platform financial settings: daily auto-payout cap (default TZS 2,000,000) + allow VFD_API fiscal provider
ALTER TABLE public.platform_financial_settings
    ADD COLUMN IF NOT EXISTS payout_auto_daily_cap_tzs BIGINT NOT NULL DEFAULT 2000000
    CHECK (payout_auto_daily_cap_tzs >= 0);

ALTER TABLE public.platform_financial_settings
    DROP CONSTRAINT IF EXISTS platform_financial_settings_fiscal_receipt_provider_check;
ALTER TABLE public.platform_financial_settings
    ADD CONSTRAINT platform_financial_settings_fiscal_receipt_provider_check
    CHECK (fiscal_receipt_provider IN ('NONE', 'VFD_STUB', 'VFD_API'));

ALTER TABLE public.tax_settings_change_requests
    DROP CONSTRAINT IF EXISTS tax_settings_change_requests_fiscal_receipt_provider_check;
ALTER TABLE public.tax_settings_change_requests
    ADD CONSTRAINT tax_settings_change_requests_fiscal_receipt_provider_check
    CHECK (fiscal_receipt_provider IN ('NONE', 'VFD_STUB', 'VFD_API'));

-- 3. Reconciliation runs: structured daily matching counters + strictly admin read-only RLS
ALTER TABLE public.reconciliation_runs
    ADD COLUMN IF NOT EXISTS run_date DATE NULL,
    ADD COLUMN IF NOT EXISTS matched INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS missing_ours INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS missing_theirs INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS amount_diff_tzs BIGINT NOT NULL DEFAULT 0;

DROP POLICY IF EXISTS "Admins can view reconciliation runs" ON public.reconciliation_runs;
CREATE POLICY "Admins can view reconciliation runs"
    ON public.reconciliation_runs FOR SELECT TO authenticated
    USING (public.has_admin_permission('finance.view'));

-- 4. Staff alert permissions & notification routing (copied from 20261220000004 / 20261220000006 + ADMIN_FISCAL_RECEIPT_FAILED)
CREATE OR REPLACE FUNCTION public._staff_alert_permissions(p_event_type TEXT)
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE p_event_type
        WHEN 'ADMIN_NEW_APPLICATION'         THEN ARRAY['restaurants.approve']
        WHEN 'ADMIN_SLA_BREACH'              THEN ARRAY['support.view']
        WHEN 'ADMIN_PAYOUTS_PAUSED'          THEN ARRAY['finance.view']
        WHEN 'ADMIN_KITCHEN_OFFLINE'         THEN ARRAY['ops.view']
        WHEN 'ADMIN_CASH_LIMIT_REACHED'      THEN ARRAY['finance.view', 'ops.act']
        WHEN 'ADMIN_RECONCILIATION_MISMATCH' THEN ARRAY['finance.view']
        WHEN 'ADMIN_DAILY_DIGEST'            THEN ARRAY['ops.view']
        WHEN 'ADMIN_NOTIFICATION_BACKLOG'    THEN ARRAY['ops.view']
        WHEN 'ADMIN_PROMO_BUDGET_80'         THEN ARRAY['promotions.manage', 'finance.view']
        WHEN 'ADMIN_FLAG_PAUSED'             THEN ARRAY['ops.view', 'settings.edit']
        WHEN 'ADMIN_SLO_BURN'                THEN ARRAY['ops.view']
        WHEN 'ADMIN_HANDOFF_LOCKED'          THEN ARRAY['ops.view', 'support.view']
        WHEN 'ADMIN_FISCAL_RECEIPT_FAILED'   THEN ARRAY['finance.view', 'support.view']
        ELSE '{}'::TEXT[]
    END;
$$;

CREATE OR REPLACE FUNCTION public._notification_route(p_event_type TEXT)
RETURNS TABLE (
    category TEXT,
    android_channel TEXT,
    url_template TEXT,
    user_can_mute BOOLEAN,
    always_deliver BOOLEAN,
    quiet_hours_apply BOOLEAN
)
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT v.category, v.android_channel, v.url_template, v.user_can_mute, v.always_deliver, v.quiet_hours_apply
    FROM (VALUES
        ('ORDER_CREATED',                  'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_ACCEPTED',                 'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_PREPARING',                'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_READY',                    'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_OUT_FOR_DELIVERY',         'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_DELIVERY_ARRIVED',         'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_COMPLETED',                'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_CANCELLED',                'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_REJECTED',                 'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_DELAYED',                  'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_ISSUE_RESPONDED',          'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_REMINDER',                 'RESTAURANT',  'kitchen',      '/restaurant-portal?order={{order_number}}', FALSE, TRUE,  FALSE),
        ('ORDER_REMINDER_REPLY',           'ORDER',       'orders',       '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('ORDER_ACCEPT_ESCALATION',        'RESTAURANT',  'kitchen',      '/restaurant-portal?order={{order_number}}', FALSE, TRUE,  FALSE),
        ('RESTAURANT_NEW_PAID_ORDER',      'RESTAURANT',  'kitchen',      '/restaurant-portal?order={{order_number}}', FALSE, TRUE,  FALSE),
        ('RESTAURANT_PAYMENT_CAPTURED',    'PAYMENT',     'payments',     '/restaurant-portal?tab=money',              FALSE, FALSE, FALSE),
        ('BRANCH_AUTO_PAUSED',             'RESTAURANT',  'kitchen',      '/restaurant-portal',                        FALSE, TRUE,  FALSE),
        ('KITCHEN_OFFLINE',                'RESTAURANT',  'kitchen',      '/restaurant-portal',                        FALSE, TRUE,  FALSE),
        ('FIRST_PAID_ORDER_RECEIVED',      'RESTAURANT',  'kitchen',      '/restaurant-portal',                        TRUE,  FALSE, TRUE),
        ('NEW_RESTAURANT_MILESTONE',       'RESTAURANT',  'kitchen',      '/restaurant-portal',                        TRUE,  FALSE, TRUE),
        ('APPLICATION_SUBMITTED',          'RESTAURANT',  'staff',        '/partner/application',                      FALSE, FALSE, FALSE),
        ('APPLICATION_APPROVED',           'RESTAURANT',  'staff',        '/restaurant-portal',                        FALSE, FALSE, FALSE),
        ('APPLICATION_CHANGES_REQUESTED',  'RESTAURANT',  'staff',        '/partner/application',                      FALSE, FALSE, FALSE),
        ('APPLICATION_REJECTED',           'RESTAURANT',  'staff',        '/partner/application',                      FALSE, FALSE, FALSE),
        ('RESERVATION_CREATED',            'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_APPROVAL_REQUIRED',  'RESTAURANT',  'reservations', '/restaurant-portal?tab=more',               FALSE, TRUE,  FALSE),
        ('RESERVATION_AWAITING_DEPOSIT',   'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_CONFIRMED',          'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_REMINDER',           'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_SEATED',             'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_COMPLETED',          'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_CANCELLED',          'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_REJECTED',           'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('RESERVATION_NO_SHOW',            'RESERVATION', 'reservations', '/bookings',                                 FALSE, FALSE, FALSE),
        ('CUSTOM_MEAL_CREATED',            'QUOTE',       'orders',       '/custom',                                   FALSE, FALSE, FALSE),
        ('CUSTOM_MEAL_INVITATION_SENT',    'QUOTE',       'orders',       '/restaurant-portal',                        FALSE, FALSE, FALSE),
        ('CUSTOM_MEAL_QUOTE_RECEIVED',     'QUOTE',       'orders',       '/custom',                                   FALSE, FALSE, FALSE),
        ('CUSTOM_MEAL_QUOTE_ACCEPTED',     'QUOTE',       'orders',       '/restaurant-portal',                        FALSE, FALSE, FALSE),
        ('CUSTOM_MEAL_READY',              'QUOTE',       'orders',       '/custom',                                   FALSE, FALSE, FALSE),
        ('PAYMENT_INITIATED',              'PAYMENT',     'payments',     '/payments',                                 FALSE, FALSE, FALSE),
        ('PAYMENT_CONFIRMED',              'PAYMENT',     'payments',     '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('PAYMENT_FAILED',                 'PAYMENT',     'payments',     '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('REFUND_REQUESTED',               'PAYMENT',     'payments',     '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('REFUND_PROCESSED',               'PAYMENT',     'payments',     '/o/{{order_number}}',                       FALSE, FALSE, FALSE),
        ('SETTLEMENT_GENERATED',           'PAYMENT',     'payments',     '/restaurant-portal?tab=money',              FALSE, FALSE, FALSE),
        ('DISPUTE_OPENED',                 'PAYMENT',     'payments',     '/restaurant-portal?tab=money',              FALSE, FALSE, FALSE),
        ('REVIEW_SUBMITTED',               'REVIEW',      'staff',        '/restaurant-portal?tab=more',               TRUE,  FALSE, TRUE),
        ('REVIEW_RESPONSE_PUBLISHED',      'REVIEW',      'orders',       '/orders',                                   TRUE,  FALSE, TRUE),
        ('REVIEW_MODERATED',               'REVIEW',      'staff',        '/notifications',                            FALSE, FALSE, FALSE),
        ('SECURITY_LOGIN_ALERT',           'SECURITY',    'staff',        '/profile',                                  FALSE, TRUE,  FALSE),
        ('SECURITY_PASSWORD_CHANGED',      'SECURITY',    'staff',        '/profile',                                  FALSE, TRUE,  FALSE),
        ('SECURITY_DEVICE_LINKED',         'SECURITY',    'staff',        '/profile',                                  FALSE, TRUE,  FALSE),
        ('PROMOTIONAL_CAMPAIGN',           'PROMOTION',   'promotions',   '/explore',                                  TRUE,  FALSE, TRUE),
        ('SYSTEM_ANNOUNCEMENT',            'SYSTEM',      'staff',        '/notifications',                            TRUE,  FALSE, TRUE),
        ('STAFF_INVITATION',               'STAFF',       'staff',        '/auth/staff-invite',                        FALSE, FALSE, FALSE),
        ('ADMIN_NEW_APPLICATION',          'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_SLA_BREACH',               'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_PAYOUTS_PAUSED',           'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_KITCHEN_OFFLINE',          'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_CASH_LIMIT_REACHED',       'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_RECONCILIATION_MISMATCH',  'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_DAILY_DIGEST',             'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_NOTIFICATION_BACKLOG',     'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_PROMO_BUDGET_80',          'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_FLAG_PAUSED',              'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_SLO_BURN',                 'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_HANDOFF_LOCKED',           'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE),
        ('ADMIN_FISCAL_RECEIPT_FAILED',    'STAFF',       'staff',        '/admin',                                    TRUE,  FALSE, FALSE)
    ) AS v(event_type, category, android_channel, url_template, user_can_mute, always_deliver, quiet_hours_apply)
    WHERE v.event_type = p_event_type;
$$;

-- 5. Allow VFD_API in request_tax_settings_change_secure (copied from 20261215000010, diff only)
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
    IF p_fiscal_receipt_provider NOT IN ('NONE', 'VFD_STUB', 'VFD_API') THEN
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

-- 6. _issue_payment_receipt_internal: enqueue fiscal receipt for MloHub's own fees (service fee + platform/delivery commission)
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
    v_discount BIGINT := 0;
    v_total BIGINT := 0;
    v_method VARCHAR(30) := 'UNKNOWN';
    v_phone TEXT := NULL;
    v_prov_ref TEXT := NULL;
    v_res_id VARCHAR(80) := NULL;
    v_cm_id VARCHAR(80) := NULL;
    v_doc_time TIMESTAMPTZ := v_now;
    v_vat_active BOOLEAN := FALSE;
    v_service_vat BIGINT := 0;
    v_commission_fee BIGINT := 0;
    v_mlohub_fees BIGINT := 0;
    v_mlohub_fees_vat BIGINT := 0;
    v_vat_batch_id UUID;
BEGIN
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
        v_commission_fee := COALESCE(v_payment.platform_commission_tzs, 0);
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
        v_discount := COALESCE(v_order.discount_tzs, 0);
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
        items_snapshot, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, discount_tzs, total_tzs,
        currency, payment_method, masked_payer_phone, provider_reference,
        is_tax_invoice, vat_registered, vat_number, vat_rate_bps, vat_prices_inclusive, service_fee_vat_tzs
    ) VALUES (
        v_receipt_no, v_year,
        p_payment_id, v_target_order_id, v_res_id, v_cm_id,
        v_customer_id, v_restaurant_id,
        COALESCE(v_rest.name, 'Restaurant'), v_rest.tin_number,
        COALESCE(v_cfg.plat_name, 'MloHub'), v_cfg.plat_tin,
        v_items, v_subtotal, v_delivery, v_service, v_discount, v_total,
        'TZS', v_method, public._mask_phone_for_receipt(v_phone), v_prov_ref,
        v_vat_active, v_vat_active,
        CASE WHEN v_vat_active THEN v_cfg.vat_number ELSE NULL END,
        CASE WHEN v_vat_active THEN v_cfg.vat_rate_bps ELSE 0 END,
        COALESCE(v_cfg.vat_prices_inclusive, TRUE),
        v_service_vat
    );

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

    -- Issue fiscal receipt for MloHub's own fees (service fee + platform/delivery commission) per order; never blocks order
    v_mlohub_fees := GREATEST(0, v_service + v_commission_fee);
    IF v_vat_active AND v_mlohub_fees > 0 THEN
        v_mlohub_fees_vat := public._compute_vat_tzs(v_mlohub_fees, v_cfg.vat_rate_bps, v_cfg.vat_prices_inclusive);
    END IF;

    BEGIN
        IF v_mlohub_fees > 0 THEN
            PERFORM public._enqueue_fiscal_receipt_internal(
                'PAYMENT_RECEIPT', v_receipt_no, v_restaurant_id, v_mlohub_fees, v_mlohub_fees_vat
            );
        END IF;
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;

    RETURN v_receipt_no;
END;
$$;

-- 7. get_customer_receipt: include linked TRA fiscal_receipt (receipt_number, verification_code, qr_payload, status)
CREATE OR REPLACE FUNCTION public.get_customer_receipt(
    p_order_id VARCHAR(80) DEFAULT NULL,
    p_payment_id VARCHAR(80) DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_rec RECORD;
    v_fiscal RECORD;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' AND v_uid IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;

    SELECT * INTO v_rec
    FROM public.payment_receipts pr
    WHERE (p_payment_id IS NOT NULL AND pr.payment_id = p_payment_id)
       OR (p_order_id IS NOT NULL AND pr.order_id = p_order_id)
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('found', FALSE, 'receipt', NULL);
    END IF;

    IF auth.role() IS DISTINCT FROM 'service_role'
       AND v_rec.customer_user_id <> v_uid
       AND NOT public.is_admin(v_uid)
       AND NOT public.has_restaurant_permission(v_uid, v_rec.restaurant_id, 'VIEW_ORDERS') THEN
        RAISE EXCEPTION '403 Forbidden: Access denied to this receipt.';
    END IF;

    SELECT fr.status, fr.receipt_number, fr.verification_code, fr.qr_payload, fr.confirmed_at
    INTO v_fiscal
    FROM public.fiscal_receipts fr
    WHERE fr.source_type = 'PAYMENT_RECEIPT'
      AND fr.source_id = v_rec.receipt_number
    LIMIT 1;

    RETURN jsonb_build_object(
        'found', TRUE,
        'receipt', to_jsonb(v_rec) || jsonb_build_object(
            'fiscal_receipt',
            CASE WHEN v_fiscal.status IS NOT NULL THEN jsonb_build_object(
                'status', v_fiscal.status,
                'receipt_number', v_fiscal.receipt_number,
                'verification_code', v_fiscal.verification_code,
                'qr_payload', v_fiscal.qr_payload,
                'confirmed_at', v_fiscal.confirmed_at
            ) ELSE NULL END
        )
    );
END;
$$;

-- 8. get_restaurant_fiscal_receipts: restaurant finance view of TRA receipts for their orders/invoices
CREATE OR REPLACE FUNCTION public.get_restaurant_fiscal_receipts(
    p_restaurant_id VARCHAR(80),
    p_from TIMESTAMPTZ DEFAULT NULL,
    p_to TIMESTAMPTZ DEFAULT NULL,
    p_limit INTEGER DEFAULT 50
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
    v_rows JSONB := '[]'::jsonb;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' THEN
        IF v_uid IS NULL OR NOT public._caller_can_view_restaurant_finance(p_restaurant_id, v_uid) THEN
            RAISE EXCEPTION '403 Forbidden: Finance access required for restaurant fiscal receipts.';
        END IF;
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', fr.id,
            'source_type', fr.source_type,
            'source_id', fr.source_id,
            'receipt_number', fr.receipt_number,
            'verification_code', fr.verification_code,
            'qr_payload', fr.qr_payload,
            'status', fr.status,
            'taxable_amount_tzs', fr.taxable_amount_tzs,
            'vat_amount_tzs', fr.vat_amount_tzs,
            'confirmed_at', fr.confirmed_at,
            'created_at', fr.created_at
        ) ORDER BY fr.created_at DESC
    ), '[]'::jsonb)
    INTO v_rows
    FROM (
        SELECT fr.*
        FROM public.fiscal_receipts fr
        WHERE fr.restaurant_id = p_restaurant_id
          AND (p_from IS NULL OR fr.created_at >= p_from)
          AND (p_to IS NULL OR fr.created_at <= p_to)
        ORDER BY fr.created_at DESC
        LIMIT v_limit
    ) fr;

    RETURN jsonb_build_object('receipts', v_rows);
END;
$$;

REVOKE ALL ON FUNCTION public.get_restaurant_fiscal_receipts(VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_restaurant_fiscal_receipts(VARCHAR, TIMESTAMPTZ, TIMESTAMPTZ, INTEGER) TO authenticated, service_role;

-- 9. execute_merchant_payout_rpc: block payout if destination owner name confirmation is missing
CREATE OR REPLACE FUNCTION public.execute_merchant_payout_rpc(
  p_settlement_id uuid,
  p_destination_id uuid,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_settlement RECORD;
  v_dest RECORD;
  v_payout_id UUID;
  v_existing RECORD;
  v_now TIMESTAMPTZ := clock_timestamp();
  v_eligible_at TIMESTAMPTZ;
  v_max_single BIGINT := 2000000;
  v_max_daily BIGINT := 10000000;
  v_day_start TIMESTAMPTZ;
  v_day_end TIMESTAMPTZ;
  v_today_total BIGINT := 0;
  v_above_limit BOOLEAN := FALSE;
BEGIN
  PERFORM public.require_admin_permission_aal2('finance.approve');

  IF NOT public.has_admin_permission('finance.approve') THEN
    RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
  END IF;

  -- 1. Check idempotency
  SELECT * INTO v_existing FROM public.merchant_payouts WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', true,
      'payout_id', v_existing.id,
      'status', v_existing.status,
      'message', 'Payout already initiated (idempotent)'
    );
  END IF;

  -- 2. Verify settlement state
  SELECT * INTO v_settlement FROM public.merchant_settlements WHERE id = p_settlement_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Settlement % not found', p_settlement_id;
  END IF;

  IF v_settlement.status <> 'APPROVED' THEN
    RAISE EXCEPTION 'Settlement % is not in APPROVED status (current: %)', p_settlement_id, v_settlement.status;
  END IF;

  IF v_settlement.net_payable_tzs <= 0 THEN
    RAISE EXCEPTION 'Settlement net payable % is not positive. Cannot disburse payout.', v_settlement.net_payable_tzs;
  END IF;

  -- 2a. Four-eyes Maker-Checker guard (NO bypass setting!)
  IF v_settlement.approved_by IS NULL OR v_actor = v_settlement.approved_by THEN
    RAISE EXCEPTION '403: a different admin must release this payout';
  END IF;

  -- 3. Verify destination
  SELECT * INTO v_dest FROM public.merchant_payout_destinations WHERE id = p_destination_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payout destination % not found', p_destination_id;
  END IF;

  IF v_dest.restaurant_id <> v_settlement.restaurant_id THEN
    RAISE EXCEPTION 'Payout destination does not belong to the settlement restaurant.';
  END IF;

  IF v_dest.verification_status <> 'VERIFIED' THEN
    RAISE EXCEPTION 'Payout destination % is not VERIFIED (current: %)', p_destination_id, v_dest.verification_status;
  END IF;

  IF COALESCE(v_dest.payout_name_confirmed_by_owner, FALSE) = FALSE THEN
    RAISE EXCEPTION '403: PAYOUT_NAME_CONFIRMATION_REQUIRED: Restaurant owner must confirm destination account name before payout.';
  END IF;

  -- 3a. Releasing admin must NOT have created or verified this destination
  IF v_actor = v_dest.created_by OR (v_dest.verified_by IS NOT NULL AND v_actor = v_dest.verified_by) THEN
    RAISE EXCEPTION '403: the admin who created or verified this payout destination cannot release payouts to it';
  END IF;

  -- 3b. 24-hour cooling period after destination add/change
  v_eligible_at := COALESCE(v_dest.eligible_for_payout_at, v_dest.created_at + INTERVAL '24 hours');
  IF v_now < v_eligible_at THEN
    RAISE EXCEPTION '403: payout destination is in 24-hour cooling period until %', v_eligible_at;
  END IF;

  -- 3c. Single and daily payout limits (Serialize daily check via advisory lock)
  PERFORM pg_advisory_xact_lock(hashtext('mlohub_daily_payout_limit_guard'));

  SELECT COALESCE(max_single_payout_tzs, 2000000), COALESCE(max_daily_payout_tzs, 10000000)
  INTO v_max_single, v_max_daily
  FROM public.platform_operational_settings
  WHERE id = TRUE;

  v_day_start := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
  v_day_end := v_day_start + INTERVAL '1 day';

  SELECT COALESCE(SUM(amount_tzs), 0)::BIGINT
  INTO v_today_total
  FROM public.merchant_payouts
  WHERE status NOT IN ('FAILED'::public.merchant_payout_status_enum, 'REVERSED'::public.merchant_payout_status_enum)
    AND requested_at >= v_day_start
    AND requested_at < v_day_end;

  IF v_settlement.net_payable_tzs > v_max_single
     OR (v_today_total + v_settlement.net_payable_tzs) > v_max_daily THEN
    v_above_limit := TRUE;
    IF NOT public.has_admin_permission('finance.approve') THEN
      RAISE EXCEPTION '403: payout of TZS % exceeds platform limit (single max TZS %, daily max TZS %, today used TZS %) and requires SUPER_ADMIN release',
        v_settlement.net_payable_tzs, v_max_single, v_max_daily, v_today_total;
    END IF;
  END IF;

  -- 4. Create Payout Record with destination display snapshot
  INSERT INTO public.merchant_payouts (
    settlement_id, restaurant_id, destination_id,
    destination_type_snapshot, provider_snapshot, masked_identifier_snapshot,
    account_name_snapshot, amount_tzs, currency, provider,
    status, idempotency_key, released_by, requires_super_admin
  ) VALUES (
    v_settlement.id, v_settlement.restaurant_id, v_dest.id,
    v_dest.destination_type, v_dest.provider, v_dest.masked_account_identifier,
    v_dest.account_name, v_settlement.net_payable_tzs, 'TZS', v_dest.provider,
    'QUEUED', p_idempotency_key, v_actor, v_above_limit
  ) RETURNING id INTO v_payout_id;

  -- Transition settlement to PAYOUT_PENDING
  UPDATE public.merchant_settlements
  SET status = 'PAYOUT_PENDING', payout_id = v_payout_id
  WHERE id = v_settlement.id;

  INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
  VALUES (
    v_actor,
    'EXECUTE_MERCHANT_PAYOUT',
    'SETTLEMENT',
    p_settlement_id::text,
    jsonb_build_object(
      'payout_id', v_payout_id,
      'amount_tzs', v_settlement.net_payable_tzs,
      'approved_by', v_settlement.approved_by,
      'released_by', v_actor,
      'destination_id', v_dest.id,
      'above_limit_super_admin_release', v_above_limit
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'payout_id', v_payout_id,
    'status', 'QUEUED',
    'amount_tzs', v_settlement.net_payable_tzs,
    'released_by', v_actor,
    'requires_super_admin', v_above_limit
  );
END;
$$;

-- 10. Server-only escalation helpers for Fiscal Receipt 6-failure & Daily Reconciliation mismatch
CREATE OR REPLACE FUNCTION public.record_fiscal_failure_escalation_secure(
    p_fiscal_receipt_id UUID,
    p_error TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_fr RECORD;
    v_requester UUID;
    v_case_id UUID;
    v_case_no TEXT;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' THEN
        RAISE EXCEPTION '403 Forbidden: service_role required.';
    END IF;

    SELECT * INTO v_fr FROM public.fiscal_receipts WHERE id = p_fiscal_receipt_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'NOT_FOUND');
    END IF;

    IF v_fr.support_case_id IS NOT NULL THEN
        RETURN jsonb_build_object('success', TRUE, 'support_case_id', v_fr.support_case_id, 'already_escalated', TRUE);
    END IF;

    IF v_fr.restaurant_id IS NOT NULL THEN
        SELECT user_id INTO v_requester
        FROM public.restaurant_members
        WHERE restaurant_id = v_fr.restaurant_id AND role = 'OWNER' AND is_active = TRUE
        LIMIT 1;
    END IF;
    IF v_requester IS NULL THEN
        SELECT id INTO v_requester
        FROM public.profiles
        WHERE role IN ('SUPER_ADMIN', 'ADMIN')
        LIMIT 1;
    END IF;

    IF v_requester IS NOT NULL THEN
        v_case_no := 'SC-VFD-' || UPPER(LEFT(REPLACE(p_fiscal_receipt_id::TEXT, '-', ''), 8));
        INSERT INTO public.support_cases (
            case_number, source, source_id, requester_type, requester_user_id,
            restaurant_id, category, subject, priority, status,
            first_response_due_at, resolution_due_at
        ) VALUES (
            v_case_no, 'RESTAURANT_HELP', p_fiscal_receipt_id::TEXT, 'RESTAURANT', v_requester,
            v_fr.restaurant_id, 'FISCAL_RECEIPT',
            'TRA VFD receipt failed after 6 attempts: ' || v_fr.source_id,
            'P2', 'NEW',
            clock_timestamp() + INTERVAL '2 hours',
            clock_timestamp() + INTERVAL '24 hours'
        )
        ON CONFLICT (case_number) DO NOTHING
        RETURNING id INTO v_case_id;

        IF v_case_id IS NOT NULL THEN
            UPDATE public.fiscal_receipts
            SET support_case_id = v_case_id
            WHERE id = p_fiscal_receipt_id;
        END IF;
    END IF;

    PERFORM public._emit_staff_alert_internal(
        'ADMIN_FISCAL_RECEIPT_FAILED',
        'fiscal_failed:' || p_fiscal_receipt_id::TEXT,
        'TRA VFD receipt failed 6 times',
        'Risiti ya TRA VFD imeshindwa mara 6',
        'Fiscal receipt ' || v_fr.source_id || ' failed after 6 attempts: ' || COALESCE(LEFT(p_error, 160), 'Unknown error'),
        'Risiti ya kodi ' || v_fr.source_id || ' imeshindwa baada ya majaribio 6: ' || COALESCE(LEFT(p_error, 160), 'Hitilafu'),
        jsonb_build_object('fiscal_receipt_id', p_fiscal_receipt_id, 'source_id', v_fr.source_id, 'support_case_id', v_case_id),
        NULL,
        v_fr.restaurant_id
    );

    RETURN jsonb_build_object('success', TRUE, 'support_case_id', v_case_id);
END;
$$;

REVOKE ALL ON FUNCTION public.record_fiscal_failure_escalation_secure(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_fiscal_failure_escalation_secure(UUID, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.emit_reconciliation_mismatch_alert_secure(
    p_run_id UUID,
    p_provider TEXT,
    p_run_date DATE,
    p_missing_ours INTEGER,
    p_missing_theirs INTEGER,
    p_amount_diff_tzs BIGINT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' THEN
        RAISE EXCEPTION '403 Forbidden: service_role required.';
    END IF;

    PERFORM public._emit_staff_alert_internal(
        'ADMIN_RECONCILIATION_MISMATCH',
        'recon_mismatch:' || COALESCE(p_provider, 'unknown') || ':' || COALESCE(p_run_date::TEXT, 'today'),
        'Daily payment reconciliation mismatch',
        'Tofauti ya ulinganisho wa malipo ya kila siku',
        format('%s (%s): missing_ours=%s, missing_theirs=%s, amount_diff_tzs=%s',
            COALESCE(p_provider, 'provider'), COALESCE(p_run_date::TEXT, 'today'),
            COALESCE(p_missing_ours, 0), COALESCE(p_missing_theirs, 0), COALESCE(p_amount_diff_tzs, 0)),
        format('%s (%s): zinazokosekana kwetu=%s, kwa mtoa huduma=%s, tofauti_tzs=%s',
            COALESCE(p_provider, 'provider'), COALESCE(p_run_date::TEXT, 'today'),
            COALESCE(p_missing_ours, 0), COALESCE(p_missing_theirs, 0), COALESCE(p_amount_diff_tzs, 0)),
        jsonb_build_object(
            'run_id', p_run_id,
            'provider', p_provider,
            'run_date', p_run_date,
            'missing_ours', p_missing_ours,
            'missing_theirs', p_missing_theirs,
            'amount_diff_tzs', p_amount_diff_tzs
        ),
        NULL,
        NULL
    );
END;
$$;

REVOKE ALL ON FUNCTION public.emit_reconciliation_mismatch_alert_secure(UUID, TEXT, DATE, INTEGER, INTEGER, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.emit_reconciliation_mismatch_alert_secure(UUID, TEXT, DATE, INTEGER, INTEGER, BIGINT) TO service_role;
