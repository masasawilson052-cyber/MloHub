-- ============================================================================
-- P5-1: Finance Admin RPCs (finance.view, finance.approve)
-- ============================================================================

-- Source: 20261122000001_payment_safety_duplicate_prevention.sql -> permission: finance.view
CREATE OR REPLACE FUNCTION public.get_admin_finance_summary(
  p_from TIMESTAMPTZ DEFAULT NULL,
  p_to   TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result JSONB;
BEGIN
  PERFORM public.require_admin_permission_aal2('finance.view');

  IF NOT public.has_admin_permission('finance.view')) THEN
    RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
  END IF;

  SELECT jsonb_build_object(
    'attempted_volume_tzs',
    COALESCE((
      SELECT SUM(amount_tzs)
      FROM public.payments
      WHERE
        duplicate_of_payment_id IS NULL
        AND (p_from IS NULL OR created_at >= p_from)
        AND (p_to IS NULL OR created_at <= p_to)
    ), 0),

    'captured_volume_tzs',
    COALESCE((
      SELECT SUM(amount_tzs)
      FROM public.payments
      WHERE
        status::text IN ('SUCCESS', 'CAPTURED', 'PAID')
        AND duplicate_of_payment_id IS NULL
        AND (p_from IS NULL OR created_at >= p_from)
        AND (p_to IS NULL OR created_at <= p_to)
    ), 0),

    'refunded_volume_tzs',
    COALESCE((
      SELECT SUM(
        COALESCE(approved_amount_tzs, requested_amount_tzs)
      )
      FROM public.refund_requests
      WHERE
        status::text IN ('REFUNDED', 'COMPLETED')
        AND (p_from IS NULL OR requested_at >= p_from)
        AND (p_to IS NULL OR requested_at <= p_to)
    ), 0),

    'pending_payments',
    (
      SELECT COUNT(*)
      FROM public.payments
      WHERE status::text = 'PENDING'
        AND duplicate_of_payment_id IS NULL
    ),

    'failed_payments',
    (
      SELECT COUNT(*)
      FROM public.payments
      WHERE status::text IN ('FAILED', 'CANCELLED')
    ),

    'pending_refunds',
    (
      SELECT COUNT(*)
      FROM public.refund_requests
      WHERE status::text = 'REQUESTED'
    ),

    'open_disputes',
    (
      SELECT COUNT(*)
      FROM public.financial_disputes
      WHERE status::text IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW')
    ),

    'calculated_settlements',
    (
      SELECT COUNT(*)
      FROM public.merchant_settlements
      WHERE status::text IN ('CALCULATED', 'UNDER_REVIEW')
    ),

    'approved_settlements',
    (
      SELECT COUNT(*)
      FROM public.merchant_settlements
      WHERE status::text = 'APPROVED'
    ),

    'queued_payouts',
    (
      SELECT COUNT(*)
      FROM public.merchant_payouts
      WHERE status::text IN ('QUEUED', 'PROCESSING')
    ),

    'failed_payouts',
    (
      SELECT COUNT(*)
      FROM public.merchant_payouts
      WHERE status::text IN ('FAILED', 'MANUAL_REVIEW', 'REVERSED')
    ),

    'settlement_gross_tzs',
    COALESCE((
      SELECT SUM(gross_sales_tzs)
      FROM public.merchant_settlements
      WHERE
        (p_from IS NULL OR created_at >= p_from)
        AND (p_to IS NULL OR created_at <= p_to)
    ), 0),

    'platform_commission_tzs',
    COALESCE((
      SELECT SUM(platform_fees_tzs)
      FROM public.merchant_settlements
      WHERE
        (p_from IS NULL OR created_at >= p_from)
        AND (p_to IS NULL OR created_at <= p_to)
    ), 0),

    'merchant_net_payable_tzs',
    COALESCE((
      SELECT SUM(net_payable_tzs)
      FROM public.merchant_settlements
      WHERE
        (p_from IS NULL OR created_at >= p_from)
        AND (p_to IS NULL OR created_at <= p_to)
    ), 0),

    'paid_out_tzs',
    COALESCE((
      SELECT SUM(amount_tzs)
      FROM public.merchant_payouts
      WHERE status::text IN ('SUCCESS', 'COMPLETED', 'PAID')
    ), 0)
  )
  INTO v_result;

  RETURN v_result;
END;
$$;

-- Source: 20261214000017_p4_5_invoicing_tax_fiscal_and_reports.sql -> permission: finance.view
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
    IF v_uid IS NULL OR NOT public.has_admin_permission('finance.view') THEN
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

-- Source: 20261211000006_money_control_reconciliation_and_refund_tracking.sql -> permission: finance.view
CREATE OR REPLACE FUNCTION public.get_admin_payment_queue(
    p_pending_minutes INTEGER DEFAULT 10
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_mins INTEGER := GREATEST(1, COALESCE(p_pending_minutes, 10));
    v_pending JSONB;
    v_cases JSONB;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.has_admin_permission('finance.view')) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', p.id,
            'order_id', p.order_id,
            'order_number', o.order_number,
            'restaurant_id', p.restaurant_id,
            'restaurant_name', COALESCE(r.name, ''),
            'amount_tzs', p.amount_tzs::BIGINT,
            'status', p.status::TEXT,
            'provider', COALESCE(p.provider, 'SELCOM'),
            'payment_method', p.payment_method::TEXT,
            'merchant_reference', p.merchant_reference,
            'provider_reference', p.provider_reference,
            'failure_reason', p.failure_reason,
            'gateway_response', COALESCE(p.gateway_response, '{}'::jsonb),
            'created_at', p.created_at,
            'minutes_pending', GREATEST(1, FLOOR(EXTRACT(EPOCH FROM (v_now - p.created_at)) / 60.0))::INTEGER
        ) ORDER BY p.created_at ASC
    ), '[]'::jsonb)
    INTO v_pending
    FROM public.payments p
    LEFT JOIN public.orders o ON o.id = p.order_id
    LEFT JOIN public.restaurants r ON r.id = p.restaurant_id
    WHERE p.status = 'PENDING'::public.payment_status_enum
      AND p.duplicate_of_payment_id IS NULL
      AND p.created_at < (v_now - make_interval(mins => v_mins));

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', prc.id,
            'payment_id', prc.payment_id,
            'order_id', prc.order_id,
            'order_number', o.order_number,
            'restaurant_name', COALESCE(r.name, ''),
            'reason', prc.reason,
            'amount_tzs', ROUND(prc.amount_tzs)::BIGINT,
            'status', prc.status,
            'created_at', prc.created_at,
            'payment_status', p.status::TEXT,
            'provider', COALESCE(p.provider, 'SELCOM'),
            'merchant_reference', p.merchant_reference,
            'provider_reference', p.provider_reference,
            'duplicate_of_payment_id', p.duplicate_of_payment_id
        ) ORDER BY prc.created_at ASC
    ), '[]'::jsonb)
    INTO v_cases
    FROM public.payment_review_cases prc
    LEFT JOIN public.payments p ON p.id = prc.payment_id
    LEFT JOIN public.orders o ON o.id = COALESCE(prc.order_id, p.order_id)
    LEFT JOIN public.restaurants r ON r.id = COALESCE(p.restaurant_id, o.restaurant_id)
    WHERE prc.status = 'OPEN';

    RETURN jsonb_build_object(
        'generated_at', v_now,
        'pending_threshold_minutes', v_mins,
        'pending_payments', v_pending,
        'review_cases', v_cases
    );
END;
$$;

-- Source: 20261122000001_payment_safety_duplicate_prevention.sql -> permission: finance.view
CREATE OR REPLACE FUNCTION public.get_payment_review_cases_admin(
  p_status TEXT DEFAULT NULL,
  p_limit INT DEFAULT 50,
  p_offset INT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cases JSONB;
  v_total INT;
BEGIN
  PERFORM public.require_admin_permission_aal2('finance.view');

  IF NOT public.has_admin_permission('finance.view')) THEN
    RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
  END IF;

  SELECT COUNT(*) INTO v_total
  FROM public.payment_review_cases prc
  WHERE (p_status IS NULL OR prc.status = p_status);

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', prc.id,
      'payment_id', prc.payment_id,
      'order_id', prc.order_id,
      'reason', prc.reason,
      'amount_tzs', prc.amount_tzs,
      'status', prc.status,
      'created_at', prc.created_at,
      'payment', jsonb_build_object(
        'merchant_reference', p.merchant_reference,
        'provider', p.provider,
        'provider_reference', p.provider_reference,
        'status', p.status
      )
    ) ORDER BY prc.created_at DESC
  ), '[]'::jsonb)
  INTO v_cases
  FROM (
    SELECT * FROM public.payment_review_cases
    WHERE (p_status IS NULL OR status = p_status)
    ORDER BY created_at DESC
    LIMIT p_limit OFFSET p_offset
  ) prc
  LEFT JOIN public.payments p ON p.id = prc.payment_id;

  RETURN jsonb_build_object(
    'cases', v_cases,
    'total', v_total
  );
END;
$$;

-- Source: 20261211000006_money_control_reconciliation_and_refund_tracking.sql -> permission: finance.view
CREATE OR REPLACE FUNCTION public.get_admin_refund_queue(
    p_status TEXT DEFAULT 'ALL',
    p_stuck_only BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_status TEXT := upper(trim(COALESCE(p_status, 'ALL')));
    v_items JSONB;
    v_stuck_count INTEGER := 0;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.has_admin_permission('finance.view')) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_stuck_count
    FROM public.refund_requests rr
    WHERE rr.status NOT IN (
        'REFUNDED'::public.refund_status_enum,
        'PARTIALLY_REFUNDED'::public.refund_status_enum,
        'REJECTED'::public.refund_status_enum,
        'CANCELLED'::public.refund_status_enum
    )
      AND rr.completed_at IS NULL
      AND rr.requested_at < (v_now - INTERVAL '24 hours');

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', rr.id,
            'payment_id', rr.payment_id,
            'order_id', rr.order_id,
            'order_number', o.order_number,
            'restaurant_id', rr.restaurant_id,
            'restaurant_name', COALESCE(r.name, ''),
            'customer_user_id', rr.customer_user_id,
            'customer_name', COALESCE(cp.full_name, ''),
            'customer_verified_phone', CASE WHEN cp.is_phone_verified OR cp.phone_verified_at IS NOT NULL THEN cp.phone ELSE NULL END,
            'payment_phone', p.phone_number,
            'requested_amount_tzs', rr.requested_amount_tzs::BIGINT,
            'approved_amount_tzs', rr.approved_amount_tzs::BIGINT,
            'reason_code', rr.reason_code,
            'reason_detail', rr.reason_detail,
            'responsibility', rr.responsibility::TEXT,
            'status', rr.status::TEXT,
            'requested_at', rr.requested_at,
            'approved_at', rr.reviewed_at,
            'sent_to_provider_at', rr.sent_to_provider_at,
            'confirmed_by_provider_at', COALESCE(rr.confirmed_by_provider_at, rr.completed_at),
            'provider_refund_reference', rr.provider_refund_reference,
            'failure_reason', rr.failure_reason,
            'retry_count', rr.retry_count,
            'last_retry_at', rr.last_retry_at,
            'alt_payout_phone', rr.alt_payout_phone,
            'alt_payout_phone_matches_verified', rr.alt_payout_phone_matches_verified,
            'alt_payout_requested_by', rr.alt_payout_requested_by,
            'alt_payout_second_approver_id', rr.alt_payout_second_approver_id,
            'needs_second_admin_approval', (
                rr.alt_payout_phone IS NOT NULL
                AND rr.alt_payout_phone_matches_verified = FALSE
                AND rr.alt_payout_second_approver_id IS NULL
            ),
            'hours_waiting', CASE
                WHEN rr.status IN ('REFUNDED'::public.refund_status_enum, 'PARTIALLY_REFUNDED'::public.refund_status_enum, 'REJECTED'::public.refund_status_enum, 'CANCELLED'::public.refund_status_enum)
                THEN 0
                ELSE GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_now - rr.requested_at)) / 3600.0))::INTEGER
            END,
            'is_stuck_24h', (
                rr.status NOT IN ('REFUNDED'::public.refund_status_enum, 'PARTIALLY_REFUNDED'::public.refund_status_enum, 'REJECTED'::public.refund_status_enum, 'CANCELLED'::public.refund_status_enum)
                AND rr.completed_at IS NULL
                AND rr.requested_at < (v_now - INTERVAL '24 hours')
            )
        )
        ORDER BY
            (
                rr.status NOT IN ('REFUNDED'::public.refund_status_enum, 'PARTIALLY_REFUNDED'::public.refund_status_enum, 'REJECTED'::public.refund_status_enum, 'CANCELLED'::public.refund_status_enum)
                AND rr.completed_at IS NULL
                AND rr.requested_at < (v_now - INTERVAL '24 hours')
            ) DESC,
            rr.requested_at DESC
    ), '[]'::jsonb)
    INTO v_items
    FROM public.refund_requests rr
    LEFT JOIN public.orders o ON o.id = rr.order_id
    LEFT JOIN public.restaurants r ON r.id = rr.restaurant_id
    LEFT JOIN public.payments p ON p.id = rr.payment_id
    LEFT JOIN public.profiles cp ON cp.id = rr.customer_user_id
    WHERE (v_status = 'ALL' OR rr.status::TEXT = v_status)
      AND (
          NOT COALESCE(p_stuck_only, FALSE)
          OR (
              rr.status NOT IN ('REFUNDED'::public.refund_status_enum, 'PARTIALLY_REFUNDED'::public.refund_status_enum, 'REJECTED'::public.refund_status_enum, 'CANCELLED'::public.refund_status_enum)
              AND rr.completed_at IS NULL
              AND rr.requested_at < (v_now - INTERVAL '24 hours')
          )
      );

    RETURN jsonb_build_object(
        'generated_at', v_now,
        'stuck_over_24h_count', v_stuck_count,
        'refunds', v_items
    );
END;
$$;

-- Source: 20261211000006_money_control_reconciliation_and_refund_tracking.sql -> permission: finance.view
CREATE OR REPLACE FUNCTION public.get_admin_daily_reconciliation(
    p_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_date DATE := COALESCE(p_date, (clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE);
    v_report JSONB;
    v_stored RECORD;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.has_admin_permission('finance.view')) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    v_report := public._compute_daily_money_reconciliation(v_date);

    SELECT status, run_count, first_run_at, last_run_at, notified_admins_at
    INTO v_stored
    FROM public.daily_money_reconciliations
    WHERE reconciliation_date = v_date;

    RETURN v_report || jsonb_build_object(
        'stored_run', CASE
            WHEN FOUND THEN jsonb_build_object(
                'status', v_stored.status,
                'run_count', v_stored.run_count,
                'first_run_at', v_stored.first_run_at,
                'last_run_at', v_stored.last_run_at,
                'notified_admins_at', v_stored.notified_admins_at
            )
            ELSE NULL
        END
    );
END;
$$;

-- Source: 20261215000002_p5_0_hotfix_definer_guard_bypass.sql -> permission: finance.view
CREATE OR REPLACE FUNCTION public.get_admin_restaurant_balances(
    p_sort TEXT DEFAULT 'OWED_TO_MLOHUB',
    p_limit INTEGER DEFAULT 100,
    p_offset INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 250);
    v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
    v_active_engine TEXT := 'V1';
    v_min_payout BIGINT := 5000;
    v_rows JSONB := '[]'::jsonb;
    v_pending_adjustments JSONB := '[]'::jsonb;
    v_pending_switches JSONB := '[]'::jsonb;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.has_admin_permission('finance.view') THEN
        RAISE EXCEPTION '403 Forbidden: Admin access required.';
    END IF;

    SELECT COALESCE(settlement_engine, 'V1'), COALESCE(min_payout_amount_tzs, 5000)
    INTO v_active_engine, v_min_payout
    FROM public.platform_financial_settings
    LIMIT 1;

    WITH computed AS (
        SELECT
            r.id AS restaurant_id,
            r.name AS restaurant_name,
            public.get_restaurant_balance(r.id) AS bal
        FROM public.restaurants r
    ),
    shaped AS (
        SELECT
            c.restaurant_id,
            c.restaurant_name,
            COALESCE((c.bal->>'available_tzs')::BIGINT, 0) AS available_tzs,
            COALESCE((c.bal->>'pending_tzs')::BIGINT, 0) AS pending_tzs,
            COALESCE((c.bal->>'on_hold_tzs')::BIGINT, 0) AS on_hold_tzs,
            COALESCE((c.bal->>'owed_to_mlohub_tzs')::BIGINT, 0) AS owed_to_mlohub_tzs,
            COALESCE((c.bal->>'net_balance_tzs')::BIGINT, 0) AS net_balance_tzs,
            COALESCE(c.bal->>'payout_schedule', 'DAILY') AS payout_schedule,
            COALESCE((c.bal->>'payout_weekday')::SMALLINT, 2) AS payout_weekday,
            c.bal->>'next_payout_date' AS next_payout_date
        FROM computed c
    ),
    ordered AS (
        SELECT *
        FROM shaped
        ORDER BY
            CASE WHEN p_sort = 'OWED_TO_MLOHUB' THEN owed_to_mlohub_tzs END DESC NULLS LAST,
            CASE WHEN p_sort = 'OWED_TO_RESTAURANT' THEN (available_tzs + pending_tzs) END DESC NULLS LAST,
            CASE WHEN p_sort = 'ON_HOLD' THEN on_hold_tzs END DESC NULLS LAST,
            restaurant_name ASC
        LIMIT v_limit OFFSET v_offset
    )
    SELECT COALESCE(jsonb_agg(to_jsonb(ordered)), '[]'::jsonb)
    INTO v_rows
    FROM ordered;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', a.id,
            'restaurant_id', a.restaurant_id,
            'restaurant_name', r.name,
            'direction', a.direction,
            'amount_tzs', a.amount_tzs,
            'reason', a.reason,
            'status', a.status,
            'requested_by', a.requested_by,
            'requested_at', a.requested_at
        ) ORDER BY a.requested_at DESC
    ), '[]'::jsonb)
    INTO v_pending_adjustments
    FROM public.restaurant_ledger_adjustments a
    JOIN public.restaurants r ON r.id = a.restaurant_id
    WHERE a.status = 'PENDING_APPROVAL';

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', s.id,
            'from_engine', s.from_engine,
            'to_engine', s.to_engine,
            'reason', s.reason,
            'status', s.status,
            'requested_by', s.requested_by,
            'requested_at', s.requested_at
        ) ORDER BY s.requested_at DESC
    ), '[]'::jsonb)
    INTO v_pending_switches
    FROM public.settlement_engine_switch_requests s
    WHERE s.status = 'PENDING_APPROVAL';

    RETURN jsonb_build_object(
        'active_engine', v_active_engine,
        'min_payout_amount_tzs', v_min_payout,
        'sort', p_sort,
        'rows', v_rows,
        'pending_adjustments', v_pending_adjustments,
        'pending_engine_switches', v_pending_switches
    );
END;
$$;

-- Source: 20261214000007_p4_2_cash_on_delivery.sql:1807

-- Source: 20261215000002_p5_0_hotfix_definer_guard_bypass.sql -> permission: finance.view
CREATE OR REPLACE FUNCTION public.get_admin_cash_report(
    p_days INTEGER DEFAULT 30
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_days INTEGER := LEAST(GREATEST(COALESCE(p_days, 30), 1), 365);
    v_settings JSONB;
    v_daily JSONB;
    v_by_restaurant JSONB;
    v_ageing JSONB;
    v_incidents JSONB;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.has_admin_permission('finance.view') THEN
        RAISE EXCEPTION '403 Forbidden: Admin access required.';
    END IF;

    SELECT jsonb_build_object(
        'cash_enabled', COALESCE(pos.cash_enabled, FALSE),
        'cash_service_fee_enabled', COALESCE(pos.cash_service_fee_enabled, TRUE),
        'cash_auto_eligible_min_orders', COALESCE(pos.cash_auto_eligible_min_orders, 20),
        'cash_max_order_tzs', COALESCE(pos.cash_max_order_tzs, 50000),
        'cash_max_owed_tzs', COALESCE(pos.cash_max_owed_tzs, 100000),
        'cash_max_owed_days', COALESCE(pos.cash_max_owed_days, 14),
        'settlement_engine', COALESCE((SELECT settlement_engine FROM public.platform_financial_settings LIMIT 1), 'V1')
    )
    INTO v_settings
    FROM public.platform_operational_settings pos
    WHERE pos.id = TRUE;

    SELECT COALESCE(jsonb_agg(row_to_json(d) ORDER BY d.day DESC), '[]'::jsonb)
    INTO v_daily
    FROM (
        SELECT
            (o.created_at AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE AS day,
            COUNT(*)::INTEGER AS total_orders,
            COUNT(*) FILTER (WHERE o.status = 'COMPLETED')::INTEGER AS completed_orders,
            COUNT(*) FILTER (WHERE o.cancellation_reason_code IN ('CUSTOMER_REFUSED', 'CUSTOMER_NOT_REACHABLE'))::INTEGER AS refused_or_noshow,
            COALESCE(SUM(o.total_tzs) FILTER (WHERE o.status = 'COMPLETED'), 0)::BIGINT AS completed_cash_tzs
        FROM public.orders o
        WHERE o.payment_method = 'CASH'::public.payment_method_enum
          AND o.created_at >= clock_timestamp() - make_interval(days => v_days)
        GROUP BY 1
    ) d;

    SELECT COALESCE(jsonb_agg(row_to_json(rr) ORDER BY rr.completed_cash_tzs DESC), '[]'::jsonb)
    INTO v_by_restaurant
    FROM (
        SELECT
            r.id AS restaurant_id,
            r.name AS restaurant_name,
            COALESCE(r.cash_approved_by_admin, FALSE) AS cash_approved_by_admin,
            COALESCE(r.cash_suspended_for_debt, FALSE) AS cash_suspended_for_debt,
            COUNT(o.id)::INTEGER AS total_orders,
            COUNT(o.id) FILTER (WHERE o.status = 'COMPLETED')::INTEGER AS completed_orders,
            COALESCE(SUM(o.total_tzs) FILTER (WHERE o.status = 'COMPLETED'), 0)::BIGINT AS completed_cash_tzs
        FROM public.restaurants r
        LEFT JOIN public.orders o
            ON o.restaurant_id = r.id
           AND o.payment_method = 'CASH'::public.payment_method_enum
           AND o.created_at >= clock_timestamp() - make_interval(days => v_days)
        GROUP BY r.id, r.name, r.cash_approved_by_admin, r.cash_suspended_for_debt
    ) rr;

    -- Receivables ageing buckets: 0-7, 8-14, 15-30, 30+ days
    SELECT jsonb_build_object(
        'bucket_0_7_tzs', COALESCE(SUM(net_amt) FILTER (WHERE age_days <= 7), 0)::BIGINT,
        'bucket_8_14_tzs', COALESCE(SUM(net_amt) FILTER (WHERE age_days BETWEEN 8 AND 14), 0)::BIGINT,
        'bucket_15_30_tzs', COALESCE(SUM(net_amt) FILTER (WHERE age_days BETWEEN 15 AND 30), 0)::BIGINT,
        'bucket_30_plus_tzs', COALESCE(SUM(net_amt) FILTER (WHERE age_days > 30), 0)::BIGINT
    )
    INTO v_ageing
    FROM (
        SELECT
            CASE WHEN fle.direction = 'DEBIT' THEN fle.amount_tzs ELSE -fle.amount_tzs END AS net_amt,
            GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - fle.occurred_at)) / 86400.0)::INTEGER) AS age_days
        FROM public.financial_ledger_entries fle
        WHERE fle.account_type = 'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum
          AND NOT EXISTS (
              SELECT 1 FROM public.merchant_settlement_items msi
              JOIN public.merchant_settlements ms ON ms.id = msi.settlement_id
              WHERE msi.ledger_entry_id = fle.id AND ms.status <> 'CANCELLED'::public.merchant_settlement_status_enum
          )
    ) aged;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', cci.id,
            'order_id', cci.order_id,
            'customer_user_id', cci.customer_user_id,
            'restaurant_id', cci.restaurant_id,
            'restaurant_name', r.name,
            'reason_code', cci.reason_code,
            'note', cci.note,
            'reported_at', cci.reported_at,
            'admin_waived', cci.admin_waived,
            'admin_note', cci.admin_note
        ) ORDER BY cci.reported_at DESC
    ), '[]'::jsonb)
    INTO v_incidents
    FROM public.customer_cash_incidents cci
    JOIN public.restaurants r ON r.id = cci.restaurant_id
    WHERE cci.reported_at >= clock_timestamp() - make_interval(days => v_days);

    RETURN jsonb_build_object(
        'settings', v_settings,
        'daily', v_daily,
        'by_restaurant', v_by_restaurant,
        'receivables_ageing', v_ageing,
        'incidents', v_incidents
    );
END;
$$;

-- Source: 20261214000013_p4_4_manual_payouts_money_out_and_reconcile.sql:756

-- Source: 20261215000002_p5_0_hotfix_definer_guard_bypass.sql -> permission: finance.view
CREATE OR REPLACE FUNCTION public.get_admin_money_out_queue(
    p_status TEXT DEFAULT 'ALL',
    p_limit INTEGER DEFAULT 100
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 250);
    v_settings JSONB;
    v_items JSONB;
    v_batches JSONB;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.has_admin_permission('finance.view') THEN
        RAISE EXCEPTION '403 Forbidden: Admin access required.';
    END IF;

    SELECT jsonb_build_object(
        'payout_mode', COALESCE(payout_mode, 'MANUAL'),
        'selcom_payout_contract_verified', COALESCE(selcom_payout_contract_verified, FALSE),
        'payouts_paused_for_reconciliation', COALESCE(payouts_paused_for_reconciliation, FALSE),
        'payouts_paused_reason', payouts_paused_reason
    )
    INTO v_settings
    FROM public.platform_financial_settings LIMIT 1;

    WITH unified AS (
        SELECT
            'MERCHANT_PAYOUT'::TEXT AS kind,
            ms.id::TEXT AS source_id,
            ms.reference AS reference,
            ms.status::TEXT AS status,
            ms.net_payable_tzs AS amount_tzs,
            r.name AS recipient_name,
            COALESCE(d.provider || ' ' || d.masked_account_identifier, 'No verified destination') AS destination_label,
            ROUND(EXTRACT(EPOCH FROM (clock_timestamp() - ms.created_at)) / 3600.0, 1) AS age_hours,
            ms.approved_by::TEXT AS approved_by,
            ms.created_at
        FROM public.merchant_settlements ms
        JOIN public.restaurants r ON r.id = ms.restaurant_id
        LEFT JOIN public.merchant_payout_destinations d
            ON d.restaurant_id = ms.restaurant_id AND d.is_default = TRUE
        WHERE ms.status IN ('PENDING_APPROVAL', 'APPROVED', 'PAYOUT_PENDING', 'ON_HOLD')
          AND ms.net_payable_tzs > 0
        UNION ALL
        SELECT
            'CUSTOMER_REFUND'::TEXT AS kind,
            rr.id::TEXT AS source_id,
            COALESCE(rr.provider_refund_reference, 'REF-' || LEFT(rr.id::TEXT, 8)) AS reference,
            rr.status::TEXT AS status,
            COALESCE(rr.approved_amount_tzs, rr.requested_amount_tzs) AS amount_tzs,
            COALESCE(pr.full_name, 'Customer') AS recipient_name,
            COALESCE(public._mask_phone_for_receipt(COALESCE(rr.alt_payout_phone, pay.phone_number)), 'Mobile money') AS destination_label,
            ROUND(EXTRACT(EPOCH FROM (clock_timestamp() - rr.requested_at)) / 3600.0, 1) AS age_hours,
            rr.reviewed_by::TEXT AS approved_by,
            rr.requested_at AS created_at
        FROM public.refund_requests rr
        LEFT JOIN public.profiles pr ON pr.id = rr.customer_user_id
        LEFT JOIN public.payments pay ON pay.id = rr.payment_id
        WHERE rr.status IN ('APPROVED', 'PROVIDER_PROCESSING', 'FAILED', 'MANUAL_ACTION_REQUIRED')
    )
    SELECT COALESCE(jsonb_agg(to_jsonb(u) ORDER BY u.created_at ASC), '[]'::jsonb)
    INTO v_items
    FROM (
        SELECT * FROM unified
        WHERE p_status = 'ALL' OR status = p_status
        ORDER BY created_at ASC
        LIMIT v_limit
    ) u;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', b.id, 'batch_reference', b.batch_reference, 'status', b.status,
            'item_count', b.item_count, 'total_amount_tzs', b.total_amount_tzs,
            'prepared_by', b.prepared_by, 'prepared_at', b.prepared_at,
            'approved_by', b.approved_by, 'approved_at', b.approved_at,
            'exported_at', b.exported_at
        ) ORDER BY b.prepared_at DESC
    ), '[]'::jsonb)
    INTO v_batches
    FROM (SELECT * FROM public.manual_payout_batches ORDER BY prepared_at DESC LIMIT 20) b;

    RETURN jsonb_build_object('settings', v_settings, 'queue', v_items, 'batches', v_batches);
END;
$$;

-- Source: 20261214000005_p4_1_safe_opening_balances.sql:22

-- Source: 20261215000003_p5_0_money_controls_rbac_and_support_cleanup.sql -> permission: finance.view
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
    PERFORM public.require_admin_permission_aal2('finance.view');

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

-- Source: 20261211000008_safe_payouts_maker_checker_limits_and_daily_settlement.sql -> permission: finance.view
CREATE OR REPLACE FUNCTION public.get_payout_limits_admin()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_day_start TIMESTAMPTZ;
    v_day_end TIMESTAMPTZ;
    v_max_single BIGINT := 2000000;
    v_max_daily BIGINT := 10000000;
    v_today_used BIGINT := 0;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND NOT public.has_admin_permission('finance.view')) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    SELECT COALESCE(max_single_payout_tzs, 2000000), COALESCE(max_daily_payout_tzs, 10000000)
    INTO v_max_single, v_max_daily
    FROM public.platform_operational_settings
    WHERE id = TRUE;

    v_day_start := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_day_end := v_day_start + INTERVAL '1 day';

    SELECT COALESCE(SUM(amount_tzs), 0)::BIGINT
    INTO v_today_used
    FROM public.merchant_payouts
    WHERE status NOT IN ('FAILED'::public.merchant_payout_status_enum, 'REVERSED'::public.merchant_payout_status_enum)
      AND requested_at >= v_day_start
      AND requested_at < v_day_end;

    RETURN jsonb_build_object(
        'max_single_payout_tzs', v_max_single,
        'max_daily_payout_tzs', v_max_daily,
        'today_released_tzs', v_today_used,
        'remaining_daily_tzs', GREATEST(0, v_max_daily - v_today_used)
    );
END;
$$;

-- Source: 20260927000200_security_aal2_ratelimits.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.approve_refund_secure(
  p_refund_request_id UUID,
  p_approved_amount_tzs BIGINT,
  p_responsibility public.refund_responsibility_enum
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_req RECORD;
  v_actor_name TEXT;
BEGIN
  PERFORM public.require_admin_permission_aal2('finance.approve');

  IF NOT public.has_admin_permission('finance.approve') THEN
    RAISE EXCEPTION '403 Forbidden: SUPER_ADMIN authorization required for refund approval.';
  END IF;

  IF p_approved_amount_tzs <= 0 THEN
    RAISE EXCEPTION '400 Bad Request: Approved amount must be greater than zero.';
  END IF;

  SELECT * INTO v_req
  FROM public.refund_requests
  WHERE id = p_refund_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '404 Not Found: Refund request % not found.', p_refund_request_id;
  END IF;

  IF v_req.status <> 'REQUESTED' AND v_req.status <> 'UNDER_REVIEW' THEN
    RAISE EXCEPTION '409 Conflict: Refund request % cannot be approved from status %.', p_refund_request_id, v_req.status;
  END IF;

  IF p_approved_amount_tzs > v_req.requested_amount_tzs THEN
    RAISE EXCEPTION '400 Bad Request: Approved amount (%) cannot exceed requested amount (%).',
      p_approved_amount_tzs, v_req.requested_amount_tzs;
  END IF;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor;

  UPDATE public.refund_requests
  SET status = 'APPROVED',
      approved_amount_tzs = p_approved_amount_tzs,
      responsibility = p_responsibility,
      reviewed_by = v_actor,
      reviewed_at = clock_timestamp()
  WHERE id = p_refund_request_id;

  INSERT INTO public.audit_logs (
    admin_user_id,
    admin_name,
    action,
    target_type,
    target_id,
    details,
    created_at
  ) VALUES (
    v_actor::text,
    COALESCE(v_actor_name, 'Super Admin'),
    'APPROVE_REFUND',
    'REFUND',
    p_refund_request_id::text,
    jsonb_build_object(
      'refund_request_id', p_refund_request_id,
      'payment_id', v_req.payment_id,
      'order_id', v_req.order_id,
      'requested_amount_tzs', v_req.requested_amount_tzs,
      'approved_amount_tzs', p_approved_amount_tzs,
      'responsibility', p_responsibility,
      'reason_code', v_req.reason_code,
      'actor', v_actor
    ),
    clock_timestamp()
  );

  RETURN jsonb_build_object(
    'success', true,
    'refund_request_id', p_refund_request_id,
    'status', 'APPROVED',
    'approved_amount_tzs', p_approved_amount_tzs
  );
END;
$$;

-- Source: 20261211000006_money_control_reconciliation_and_refund_tracking.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.admin_decide_payment_queue_secure(
    p_payment_id VARCHAR(80),
    p_decision TEXT,
    p_reason TEXT,
    p_target_order_id VARCHAR(80) DEFAULT NULL,
    p_review_case_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_decision TEXT := upper(trim(COALESCE(p_decision, '')));
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_payment RECORD;
    v_order RECORD;
    v_refund_res JSONB;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');
    IF NOT public.has_admin_permission('finance.approve') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;
    IF length(v_reason) < 3 THEN
        RAISE EXCEPTION '400 Bad Request: A decision reason (at least 3 characters) is required.';
    END IF;
    IF v_decision NOT IN ('MARK_FAILED', 'ATTACH_TO_ORDER', 'REFUND_DUPLICATE', 'DISMISS_CASE') THEN
        RAISE EXCEPTION '400 Bad Request: Unsupported payment decision %.', v_decision;
    END IF;

    SELECT * INTO v_payment FROM public.payments WHERE id = p_payment_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Payment % not found.', p_payment_id;
    END IF;

    IF v_decision = 'MARK_FAILED' THEN
        IF v_payment.status <> 'PENDING'::public.payment_status_enum THEN
            RAISE EXCEPTION '400 Bad Request: Only PENDING payments can be marked FAILED (current: %).', v_payment.status;
        END IF;

        UPDATE public.payments
        SET status = 'FAILED'::public.payment_status_enum,
            failed_at = v_now,
            failure_reason = v_reason,
            updated_at = v_now
        WHERE id = p_payment_id;

        IF p_review_case_id IS NOT NULL THEN
            UPDATE public.payment_review_cases SET status = 'RESOLVED' WHERE id = p_review_case_id;
        END IF;

        INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
        VALUES (v_actor, 'ADMIN_PAYMENT_MARK_FAILED', 'PAYMENT', p_payment_id,
            jsonb_build_object('reason', v_reason, 'review_case_id', p_review_case_id, 'amount_tzs', v_payment.amount_tzs));

        RETURN jsonb_build_object('success', TRUE, 'decision', v_decision, 'payment_id', p_payment_id, 'status', 'FAILED');

    ELSIF v_decision = 'ATTACH_TO_ORDER' THEN
        IF NULLIF(trim(COALESCE(p_target_order_id, '')), '') IS NULL THEN
            RAISE EXCEPTION '400 Bad Request: Target order_id is required to attach a payment.';
        END IF;
        SELECT id, order_number, restaurant_id, total_tzs INTO v_order FROM public.orders WHERE id = p_target_order_id FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION '404 Not Found: Target order % not found.', p_target_order_id;
        END IF;

        UPDATE public.payments
        SET order_id = v_order.id,
            restaurant_id = COALESCE(restaurant_id, v_order.restaurant_id),
            updated_at = v_now
        WHERE id = p_payment_id;

        IF p_review_case_id IS NOT NULL THEN
            UPDATE public.payment_review_cases SET status = 'RESOLVED', order_id = v_order.id WHERE id = p_review_case_id;
        END IF;

        INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
        VALUES (v_actor, 'ADMIN_PAYMENT_ATTACH_ORDER', 'PAYMENT', p_payment_id,
            jsonb_build_object('reason', v_reason, 'target_order_id', v_order.id, 'order_number', v_order.order_number, 'review_case_id', p_review_case_id));

        RETURN jsonb_build_object('success', TRUE, 'decision', v_decision, 'payment_id', p_payment_id, 'order_id', v_order.id);

    ELSIF v_decision = 'REFUND_DUPLICATE' THEN
        IF v_payment.status <> 'SUCCESS'::public.payment_status_enum THEN
            RAISE EXCEPTION '400 Bad Request: Only captured SUCCESS payments can be refunded as duplicates.';
        END IF;

        v_refund_res := public.request_refund_admin_secure(
            p_payment_id := p_payment_id,
            p_requested_amount_tzs := v_payment.amount_tzs::BIGINT,
            p_reason_code := 'DUPLICATE_PAYMENT',
            p_reason_detail := v_reason,
            p_idempotency_key := 'dup_refund:' || p_payment_id,
            p_admin_user_id := v_actor,
            p_affected_items := '[]'::jsonb
        );

        IF p_review_case_id IS NOT NULL THEN
            UPDATE public.payment_review_cases SET status = 'REFUNDED' WHERE id = p_review_case_id;
        END IF;

        INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
        VALUES (v_actor, 'ADMIN_PAYMENT_REFUND_DUPLICATE', 'PAYMENT', p_payment_id,
            jsonb_build_object('reason', v_reason, 'review_case_id', p_review_case_id, 'refund_result', v_refund_res));

        RETURN jsonb_build_object('success', TRUE, 'decision', v_decision, 'payment_id', p_payment_id, 'refund_request_id', v_refund_res->>'refund_request_id');

    ELSE
        -- DISMISS_CASE
        IF p_review_case_id IS NULL THEN
            RAISE EXCEPTION '400 Bad Request: review_case_id is required to dismiss a review case.';
        END IF;
        UPDATE public.payment_review_cases SET status = 'DISMISSED' WHERE id = p_review_case_id;

        INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
        VALUES (v_actor, 'ADMIN_PAYMENT_DISMISS_CASE', 'PAYMENT_REVIEW_CASE', p_review_case_id::TEXT,
            jsonb_build_object('reason', v_reason, 'payment_id', p_payment_id));

        RETURN jsonb_build_object('success', TRUE, 'decision', v_decision, 'review_case_id', p_review_case_id);
    END IF;
END;
$$;

-- Source: 20261211000006_money_control_reconciliation_and_refund_tracking.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.admin_mark_refund_sent_to_provider_secure(
    p_refund_request_id UUID,
    p_provider_reference TEXT,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_ref TEXT := trim(COALESCE(p_provider_reference, ''));
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_req RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');
    IF NOT public.has_admin_permission('finance.approve') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;
    IF length(v_ref) < 3 OR length(v_reason) < 3 THEN
        RAISE EXCEPTION '400 Bad Request: Provider dispatch reference and reason are required.';
    END IF;

    SELECT * INTO v_req FROM public.refund_requests WHERE id = p_refund_request_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Refund request % not found.', p_refund_request_id;
    END IF;
    IF v_req.status <> 'APPROVED'::public.refund_status_enum THEN
        RAISE EXCEPTION '400 Bad Request: Only APPROVED refunds can be sent to provider (current: %).', v_req.status;
    END IF;

    UPDATE public.refund_requests
    SET status = 'PROVIDER_PROCESSING'::public.refund_status_enum,
        sent_to_provider_at = v_now,
        provider_refund_reference = v_ref
    WHERE id = p_refund_request_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (v_actor, 'ADMIN_REFUND_SENT_TO_PROVIDER', 'REFUND', p_refund_request_id::TEXT,
        jsonb_build_object('provider_reference', v_ref, 'reason', v_reason));

    RETURN jsonb_build_object('success', TRUE, 'refund_request_id', p_refund_request_id, 'status', 'PROVIDER_PROCESSING', 'sent_to_provider_at', v_now);
END;
$$;

-- Source: 20261211000006_money_control_reconciliation_and_refund_tracking.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.admin_retry_failed_refund_secure(
    p_refund_request_id UUID,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_req RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');
    IF NOT public.has_admin_permission('finance.approve') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;
    IF length(v_reason) < 3 THEN
        RAISE EXCEPTION '400 Bad Request: A retry reason is required.';
    END IF;

    SELECT * INTO v_req FROM public.refund_requests WHERE id = p_refund_request_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Refund request % not found.', p_refund_request_id;
    END IF;
    IF v_req.status NOT IN ('FAILED'::public.refund_status_enum, 'MANUAL_ACTION_REQUIRED'::public.refund_status_enum) THEN
        RAISE EXCEPTION '400 Bad Request: Only FAILED refunds can be retried (current: %).', v_req.status;
    END IF;
    IF v_req.alt_payout_phone IS NOT NULL
       AND v_req.alt_payout_phone_matches_verified = FALSE
       AND v_req.alt_payout_second_approver_id IS NULL THEN
        RAISE EXCEPTION '403 Forbidden: Alternate phone refund requires second administrator approval before retry.';
    END IF;

    UPDATE public.refund_requests
    SET status = 'APPROVED'::public.refund_status_enum,
        retry_count = retry_count + 1,
        last_retry_at = v_now,
        failure_reason = NULL
    WHERE id = p_refund_request_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (v_actor, 'ADMIN_RETRY_FAILED_REFUND', 'REFUND', p_refund_request_id::TEXT,
        jsonb_build_object('reason', v_reason, 'retry_count', v_req.retry_count + 1));

    RETURN jsonb_build_object('success', TRUE, 'refund_request_id', p_refund_request_id, 'status', 'APPROVED', 'retry_count', v_req.retry_count + 1);
END;
$$;

-- Source: 20261211000006_money_control_reconciliation_and_refund_tracking.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.admin_route_failed_refund_alt_phone_secure(
    p_refund_request_id UUID,
    p_alt_phone TEXT,
    p_customer_confirmed BOOLEAN,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_norm_alt TEXT := public.normalize_tz_phone(p_alt_phone);
    v_req RECORD;
    v_profile RECORD;
    v_verified_norm TEXT := NULL;
    v_matches BOOLEAN := FALSE;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');
    IF NOT public.has_admin_permission('finance.approve') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;
    IF NOT COALESCE(p_customer_confirmed, FALSE) THEN
        RAISE EXCEPTION '400 Bad Request: Customer confirmation of the alternate phone number is required.';
    END IF;
    IF v_norm_alt IS NULL OR length(v_norm_alt) < 9 THEN
        RAISE EXCEPTION '400 Bad Request: A valid Tanzanian mobile number is required.';
    END IF;
    IF length(v_reason) < 3 THEN
        RAISE EXCEPTION '400 Bad Request: A reason is required.';
    END IF;

    SELECT * INTO v_req FROM public.refund_requests WHERE id = p_refund_request_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Refund request % not found.', p_refund_request_id;
    END IF;
    IF v_req.status NOT IN ('FAILED'::public.refund_status_enum, 'MANUAL_ACTION_REQUIRED'::public.refund_status_enum) THEN
        RAISE EXCEPTION '400 Bad Request: Only FAILED refunds can be routed to an alternate phone (current: %).', v_req.status;
    END IF;

    SELECT phone, is_phone_verified, phone_verified_at INTO v_profile
    FROM public.profiles
    WHERE id = v_req.customer_user_id;

    IF FOUND AND (v_profile.is_phone_verified = TRUE OR v_profile.phone_verified_at IS NOT NULL) AND v_profile.phone IS NOT NULL THEN
        v_verified_norm := public.normalize_tz_phone(v_profile.phone);
    END IF;

    v_matches := (v_verified_norm IS NOT NULL AND v_verified_norm = v_norm_alt);

    IF v_matches THEN
        UPDATE public.refund_requests
        SET alt_payout_phone = v_norm_alt,
            alt_payout_customer_confirmed = TRUE,
            alt_payout_phone_matches_verified = TRUE,
            alt_payout_requested_by = v_actor,
            alt_payout_requested_at = v_now,
            alt_payout_second_approver_id = NULL,
            alt_payout_second_approved_at = NULL,
            alt_payout_reason = v_reason,
            status = 'APPROVED'::public.refund_status_enum,
            retry_count = retry_count + 1,
            last_retry_at = v_now,
            failure_reason = NULL
        WHERE id = p_refund_request_id;

        INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
        VALUES (v_actor, 'ADMIN_ROUTE_REFUND_ALT_PHONE_MATCHED', 'REFUND', p_refund_request_id::TEXT,
            jsonb_build_object('alt_phone', v_norm_alt, 'matches_verified', TRUE, 'reason', v_reason));

        RETURN jsonb_build_object(
            'success', TRUE,
            'refund_request_id', p_refund_request_id,
            'status', 'APPROVED',
            'matches_verified_phone', TRUE,
            'needs_second_admin_approval', FALSE
        );
    ELSE
        UPDATE public.refund_requests
        SET alt_payout_phone = v_norm_alt,
            alt_payout_customer_confirmed = TRUE,
            alt_payout_phone_matches_verified = FALSE,
            alt_payout_requested_by = v_actor,
            alt_payout_requested_at = v_now,
            alt_payout_second_approver_id = NULL,
            alt_payout_second_approved_at = NULL,
            alt_payout_reason = v_reason,
            status = 'MANUAL_ACTION_REQUIRED'::public.refund_status_enum
        WHERE id = p_refund_request_id;

        INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
        VALUES (v_actor, 'ADMIN_ROUTE_REFUND_ALT_PHONE_PENDING_DUAL_APPROVAL', 'REFUND', p_refund_request_id::TEXT,
            jsonb_build_object('alt_phone', v_norm_alt, 'matches_verified', FALSE, 'reason', v_reason));

        RETURN jsonb_build_object(
            'success', TRUE,
            'refund_request_id', p_refund_request_id,
            'status', 'MANUAL_ACTION_REQUIRED',
            'matches_verified_phone', FALSE,
            'needs_second_admin_approval', TRUE
        );
    END IF;
END;
$$;

-- Source: 20261211000006_money_control_reconciliation_and_refund_tracking.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.admin_second_approve_alt_phone_refund_secure(
    p_refund_request_id UUID,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_req RECORD;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');
    IF NOT public.has_admin_permission('finance.approve') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;
    IF length(v_reason) < 3 THEN
        RAISE EXCEPTION '400 Bad Request: An approval reason is required.';
    END IF;

    SELECT * INTO v_req FROM public.refund_requests WHERE id = p_refund_request_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Refund request % not found.', p_refund_request_id;
    END IF;
    IF v_req.alt_payout_phone IS NULL OR v_req.alt_payout_phone_matches_verified = TRUE THEN
        RAISE EXCEPTION '400 Bad Request: This refund does not require second-admin alternate phone approval.';
    END IF;
    IF v_req.alt_payout_requested_by = v_actor THEN
        RAISE EXCEPTION '403 Forbidden: A different administrator must approve a refund to an unverified phone number.';
    END IF;

    UPDATE public.refund_requests
    SET alt_payout_second_approver_id = v_actor,
        alt_payout_second_approved_at = v_now,
        status = 'APPROVED'::public.refund_status_enum,
        retry_count = retry_count + 1,
        last_retry_at = v_now,
        failure_reason = NULL
    WHERE id = p_refund_request_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (v_actor, 'ADMIN_SECOND_APPROVE_ALT_PHONE_REFUND', 'REFUND', p_refund_request_id::TEXT,
        jsonb_build_object(
            'alt_phone', v_req.alt_payout_phone,
            'requested_by', v_req.alt_payout_requested_by,
            'second_approver', v_actor,
            'reason', v_reason
        ));

    RETURN jsonb_build_object(
        'success', TRUE,
        'refund_request_id', p_refund_request_id,
        'status', 'APPROVED',
        'second_approver_id', v_actor
    );
END;
$$;

-- Source: 20261214000011_p4_3_receipts_preferences_and_refund_notifs.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.admin_resolve_cash_mismatch_secure(
    p_order_id VARCHAR(80),
    p_collected_amount_tzs BIGINT,
    p_note TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_order RECORD;
    v_snap RECORD;
    v_receivable_due BIGINT := 0;
    v_batch_id UUID := NULL;
    v_dispute_status public.financial_dispute_status_enum;
    v_receipt_no VARCHAR(30) := NULL;
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');

    IF p_collected_amount_tzs IS NULL OR p_collected_amount_tzs < 0 THEN
        RAISE EXCEPTION '400 Bad Request: Collected amount must be non-negative.';
    END IF;
    IF p_note IS NULL OR length(trim(p_note)) < 5 THEN
        RAISE EXCEPTION '400 Bad Request: Resolution note (min 5 chars) is required.';
    END IF;

    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '404 Not Found: Order % does not exist.', p_order_id; END IF;
    IF v_order.payment_method IS DISTINCT FROM 'CASH'::public.payment_method_enum THEN
        RAISE EXCEPTION '400 Bad Request: Order % is not a cash order.', p_order_id;
    END IF;

    SELECT * INTO v_snap FROM public.order_financial_snapshots WHERE order_id = v_order.id;
    IF NOT FOUND THEN RAISE EXCEPTION '500 Internal Error: Missing snapshot for cash order %.', v_order.id; END IF;

    v_receivable_due := COALESCE(v_snap.platform_commission_tzs, 0) + COALESCE(v_snap.customer_service_fee_tzs, 0);
    IF v_receivable_due > 0 THEN
        v_batch_id := public.post_restaurant_ledger_movement_internal(
            v_order.restaurant_id, 'CASH_COMMISSION_DUE'::public.financial_entry_type_enum,
            'RESTAURANT_RECEIVABLE'::public.financial_account_type_enum,
            'DEBIT'::public.financial_direction_enum, v_receivable_due,
            'cash_commission:' || v_order.id,
            'Cash order commission & service fee (admin resolved) for ' || v_order.order_number,
            'ORDER', v_order.id,
            jsonb_build_object('order_number', v_order.order_number, 'admin_resolved_by', v_uid, 'cash_collected_tzs', p_collected_amount_tzs)
        );
    END IF;

    UPDATE public.orders
    SET status = 'COMPLETED'::public.order_status_enum,
        payment_status = 'SUCCESS'::public.payment_status_enum,
        cash_collected_tzs = p_collected_amount_tzs,
        cash_confirmed_at = COALESCE(cash_confirmed_at, clock_timestamp()),
        cash_confirmed_by = COALESCE(cash_confirmed_by, v_uid),
        completed_at = COALESCE(completed_at, clock_timestamp()),
        updated_at = clock_timestamp()
    WHERE id = v_order.id;

    v_dispute_status := CASE
        WHEN p_collected_amount_tzs = v_order.total_tzs
            THEN 'RESOLVED_RESTAURANT'::public.financial_dispute_status_enum
        ELSE 'RESOLVED_PLATFORM'::public.financial_dispute_status_enum
    END;

    UPDATE public.financial_disputes
    SET status = v_dispute_status,
        resolution = trim(p_note),
        assigned_admin = COALESCE(assigned_admin, v_uid),
        resolved_at = clock_timestamp()
    WHERE entity_type = 'ORDER'
      AND entity_id = v_order.id
      AND reason_code = 'CASH_AMOUNT_MISMATCH'
      AND status IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW');

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'), 'RESOLVE_CASH_MISMATCH', 'ORDER', v_order.id,
        jsonb_build_object('collected_amount_tzs', p_collected_amount_tzs, 'dispute_status', v_dispute_status, 'note', trim(p_note))
    );

    PERFORM public._evaluate_restaurant_cash_debt_limit(v_order.restaurant_id);

    BEGIN
        v_receipt_no := public._issue_payment_receipt_internal(NULL, v_order.id);
    EXCEPTION WHEN OTHERS THEN
        INSERT INTO public.receipt_issue_failures (payment_id, order_id, error_message)
        VALUES (NULL, v_order.id, SQLERRM);
        v_receipt_no := NULL;
    END;

    RETURN jsonb_build_object(
        'success', TRUE, 'order_id', v_order.id, 'dispute_status', v_dispute_status,
        'cash_collected_tzs', p_collected_amount_tzs, 'receivable_posted_tzs', v_receivable_due,
        'batch_id', v_batch_id, 'receipt_number', v_receipt_no
    );
END;
$$;

-- Source: 20260927000400_admin_aal2_complete_hardening.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.resolve_financial_dispute_secure(
  p_dispute_id UUID,
  p_status public.financial_dispute_status_enum,
  p_resolution TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_dispute RECORD;
  v_batch_id UUID;
  v_idem TEXT;
BEGIN
  PERFORM public.require_admin_permission_aal2('finance.approve');

  IF NOT public.has_admin_permission('finance.approve')) THEN
    RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
  END IF;

  SELECT * INTO v_dispute FROM public.financial_disputes WHERE id = p_dispute_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dispute % not found', p_dispute_id;
  END IF;

  v_idem := 'dispute:resolve:' || v_dispute.id || ':' || p_status;

  IF p_status = 'RESOLVED_RESTAURANT' THEN
    INSERT INTO public.financial_posting_batches (
      batch_type, total_amount_tzs, is_balanced, idempotency_key
    ) VALUES (
      'DISPUTE_RELEASE', v_dispute.disputed_amount_tzs, FALSE, v_idem
    ) RETURNING id INTO v_batch_id;

    INSERT INTO public.financial_ledger_entries (
      batch_id, entry_type, entity_type, entity_id, restaurant_id, dispute_id,
      amount_tzs, direction, account_type, reference_type, reference_id,
      description, idempotency_key
    ) VALUES (
      v_batch_id, 'DISPUTE_RELEASE', 'DISPUTE', v_dispute.id::text, v_dispute.restaurant_id, v_dispute.id,
      v_dispute.disputed_amount_tzs, 'DEBIT', 'DISPUTE_RESERVE', 'DISPUTE_RESOLVE', v_dispute.id::text,
      'Release dispute reserve back to restaurant', v_idem || '_debit_reserve'
    ), (
      v_batch_id, 'DISPUTE_RELEASE', 'DISPUTE', v_dispute.id::text, v_dispute.restaurant_id, v_dispute.id,
      v_dispute.disputed_amount_tzs, 'CREDIT', 'RESTAURANT_PAYABLE', 'DISPUTE_RESOLVE', v_dispute.id::text,
      'Merchant payable restoration from resolved dispute', v_idem || '_credit_rest'
    );

    PERFORM public.close_and_verify_posting_batch(v_batch_id);

  ELSIF p_status = 'RESOLVED_CUSTOMER' THEN
    INSERT INTO public.financial_posting_batches (
      batch_type, total_amount_tzs, is_balanced, idempotency_key
    ) VALUES (
      'DISPUTE_REFUND', v_dispute.disputed_amount_tzs, FALSE, v_idem
    ) RETURNING id INTO v_batch_id;

    INSERT INTO public.financial_ledger_entries (
      batch_id, entry_type, entity_type, entity_id, restaurant_id, dispute_id,
      amount_tzs, direction, account_type, reference_type, reference_id,
      description, idempotency_key
    ) VALUES (
      v_batch_id, 'DISPUTE_RELEASE', 'DISPUTE', v_dispute.id::text, v_dispute.restaurant_id, v_dispute.id,
      v_dispute.disputed_amount_tzs, 'DEBIT', 'DISPUTE_RESERVE', 'DISPUTE_RESOLVE', v_dispute.id::text,
      'Dispute reserve consumed for customer refund', v_idem || '_debit_reserve'
    ), (
      v_batch_id, 'DISPUTE_RELEASE', 'DISPUTE', v_dispute.id::text, v_dispute.restaurant_id, v_dispute.id,
      v_dispute.disputed_amount_tzs, 'CREDIT', 'PROVIDER_RECEIVABLE', 'DISPUTE_RESOLVE', v_dispute.id::text,
      'Dispute refund disbursement', v_idem || '_credit_prov'
    );

    PERFORM public.close_and_verify_posting_batch(v_batch_id);
  END IF;

  UPDATE public.financial_disputes
  SET status = p_status,
      resolution = p_resolution,
      resolved_at = clock_timestamp(),
      assigned_admin = auth.uid()
  WHERE id = v_dispute.id;

  INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
  VALUES (
    auth.uid(),
    'RESOLVE_FINANCIAL_DISPUTE',
    'DISPUTE',
    p_dispute_id::text,
    jsonb_build_object('status', p_status, 'resolution', p_resolution)
  );

  RETURN jsonb_build_object('success', true, 'dispute_id', p_dispute_id, 'status', p_status);
END;
$$;

-- Source: 20260927000200_security_aal2_ratelimits.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.calculate_merchant_settlement(
  p_restaurant_id VARCHAR(80),
  p_period_start TIMESTAMPTZ,
  p_period_end TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_actor_name TEXT;
  v_lock_key BIGINT;
  v_settlement_id UUID;
  v_reference VARCHAR(100);
  v_entry RECORD;
  v_gross_sales BIGINT := 0;
  v_refund_adjustments BIGINT := 0;
  v_net_payable BIGINT := 0;
  v_included_count INTEGER := 0;
BEGIN
  PERFORM public.require_admin_permission_aal2('finance.approve');

  IF p_period_start >= p_period_end THEN
    RAISE EXCEPTION '400 Bad Request: Period start (%) must precede period end (%).', p_period_start, p_period_end;
  END IF;

  v_lock_key := hashtext('settlement_' || p_restaurant_id);
  PERFORM pg_advisory_xact_lock(v_lock_key);

  v_reference := 'SETTL-' || UPPER(SUBSTRING(p_restaurant_id FROM 1 FOR 8)) || '-' || TO_CHAR(clock_timestamp(), 'YYYYMMDD-HH24MISS-MS') || '-' || SUBSTRING(gen_random_uuid()::text FROM 1 FOR 6);

  INSERT INTO public.merchant_settlements (
    restaurant_id, period_start, period_end, reference, status
  ) VALUES (
    p_restaurant_id, p_period_start, p_period_end, v_reference, 'CALCULATED'
  ) RETURNING id INTO v_settlement_id;

  FOR v_entry IN
    SELECT fle.*
    FROM public.financial_ledger_entries fle
    WHERE fle.restaurant_id = p_restaurant_id
      AND fle.account_type = 'RESTAURANT_PAYABLE'
      AND fle.occurred_at >= p_period_start
      AND fle.occurred_at < p_period_end
      AND NOT EXISTS (
        SELECT 1 FROM public.merchant_settlement_items msi
        WHERE msi.ledger_entry_id = fle.id
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.financial_disputes fd
        WHERE fd.restaurant_id = p_restaurant_id
          AND (fd.payment_id = fle.payment_id OR (fd.entity_id = fle.entity_id AND fd.entity_type = fle.entity_type))
          AND fd.status IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW')
      )
      AND (
        fle.entity_type <> 'ORDER' OR EXISTS (
          SELECT 1 FROM public.orders o
          WHERE o.id = fle.entity_id AND o.status = 'COMPLETED'
        )
      )
    ORDER BY fle.occurred_at ASC
  LOOP
    IF v_entry.direction = 'CREDIT' THEN
      v_gross_sales := v_gross_sales + v_entry.amount_tzs;
      v_net_payable := v_net_payable + v_entry.amount_tzs;
    ELSE
      v_refund_adjustments := v_refund_adjustments + v_entry.amount_tzs;
      v_net_payable := v_net_payable - v_entry.amount_tzs;
    END IF;

    INSERT INTO public.merchant_settlement_items (
      settlement_id, ledger_entry_id, order_id, payment_id,
      entry_type, gross_tzs, fee_tzs, adjustment_tzs, net_tzs
    ) VALUES (
      v_settlement_id, v_entry.id,
      CASE WHEN v_entry.entity_type = 'ORDER' THEN v_entry.entity_id ELSE NULL END,
      v_entry.payment_id, v_entry.entry_type,
      CASE WHEN v_entry.direction = 'CREDIT' THEN v_entry.amount_tzs ELSE 0 END,
      0,
      CASE WHEN v_entry.direction = 'DEBIT' THEN v_entry.amount_tzs ELSE 0 END,
      CASE WHEN v_entry.direction = 'CREDIT' THEN v_entry.amount_tzs ELSE -v_entry.amount_tzs END
    );

    v_included_count := v_included_count + 1;
  END LOOP;

  UPDATE public.merchant_settlements
  SET gross_sales_tzs = v_gross_sales,
      refund_adjustments_tzs = v_refund_adjustments,
      net_payable_tzs = v_net_payable
  WHERE id = v_settlement_id;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor;

  INSERT INTO public.audit_logs (
    admin_user_id, admin_name, action, target_type, target_id, details, created_at
  ) VALUES (
    v_actor::text,
    COALESCE(v_actor_name, 'Admin'),
    'CALCULATE_SETTLEMENT',
    'SETTLEMENT',
    v_settlement_id::text,
    jsonb_build_object(
      'restaurant_id', p_restaurant_id,
      'reference', v_reference,
      'period_start', p_period_start,
      'period_end', p_period_end,
      'net_payable_tzs', v_net_payable,
      'included_items_count', v_included_count
    ),
    clock_timestamp()
  );

  RETURN jsonb_build_object(
    'success', true,
    'settlement_id', v_settlement_id,
    'reference', v_reference,
    'included_items_count', v_included_count,
    'net_payable_tzs', v_net_payable
  );
END;
$$;

-- Source: 20261211000008_safe_payouts_maker_checker_limits_and_daily_settlement.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.approve_merchant_settlement(p_settlement_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_actor_name TEXT;
  v_settlement RECORD;
BEGIN
  PERFORM public.require_admin_permission_aal2('finance.approve');

  IF NOT public.has_admin_permission('finance.approve') THEN
    RAISE EXCEPTION '403 Forbidden: Administrator authorization required to approve settlements.';
  END IF;

  SELECT * INTO v_settlement
  FROM public.merchant_settlements
  WHERE id = p_settlement_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '404 Not Found: Settlement % not found.', p_settlement_id;
  END IF;

  IF v_settlement.status NOT IN (
    'CALCULATED'::public.merchant_settlement_status_enum,
    'UNDER_REVIEW'::public.merchant_settlement_status_enum,
    'PENDING_APPROVAL'::public.merchant_settlement_status_enum
  ) THEN
    RAISE EXCEPTION '409 Conflict: Settlement % cannot be approved from status %.', p_settlement_id, v_settlement.status;
  END IF;

  IF v_settlement.net_payable_tzs <= 0 THEN
    RAISE EXCEPTION '400 Bad Request: Settlement % has non-positive net payable (%).', p_settlement_id, v_settlement.net_payable_tzs;
  END IF;

  UPDATE public.merchant_settlements
  SET status = 'APPROVED',
      approved_at = clock_timestamp(),
      approved_by = v_actor
  WHERE id = p_settlement_id;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor;

  INSERT INTO public.audit_logs (
    admin_user_id, admin_name, action, target_type, target_id, details, created_at
  ) VALUES (
    v_actor,
    COALESCE(v_actor_name, 'Admin'),
    'APPROVE_SETTLEMENT',
    'SETTLEMENT',
    p_settlement_id::text,
    jsonb_build_object(
      'settlement_id', p_settlement_id,
      'restaurant_id', v_settlement.restaurant_id,
      'net_payable_tzs', v_settlement.net_payable_tzs,
      'approved_by', v_actor
    ),
    clock_timestamp()
  );

  RETURN jsonb_build_object(
    'success', true,
    'settlement_id', p_settlement_id,
    'status', 'APPROVED',
    'approved_by', v_actor
  );
END;
$$;

-- Source: 20261211000008_safe_payouts_maker_checker_limits_and_daily_settlement.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.bulk_approve_merchant_settlements_secure(
    p_settlement_ids UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_id UUID;
    v_results JSONB := '[]'::jsonb;
    v_res JSONB;
    v_succeeded INTEGER := 0;
    v_failed INTEGER := 0;
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');
    IF NOT public.has_admin_permission('finance.approve')) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    FOREACH v_id IN ARRAY COALESCE(p_settlement_ids, ARRAY[]::UUID[]) LOOP
        BEGIN
            v_res := public.approve_merchant_settlement(v_id);
            v_succeeded := v_succeeded + 1;
            v_results := v_results || jsonb_build_object('settlement_id', v_id, 'success', TRUE, 'status', v_res->>'status');
        EXCEPTION WHEN OTHERS THEN
            v_failed := v_failed + 1;
            v_results := v_results || jsonb_build_object('settlement_id', v_id, 'success', FALSE, 'error', SQLERRM);
        END;
    END LOOP;

    RETURN jsonb_build_object('succeeded', v_succeeded, 'failed', v_failed, 'results', v_results);
END;
$$;

-- Source: 20261211000008_safe_payouts_maker_checker_limits_and_daily_settlement.sql -> permission: finance.approve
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

-- Source: 20261211000008_safe_payouts_maker_checker_limits_and_daily_settlement.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.bulk_release_merchant_payouts_secure(
    p_settlement_ids UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_id UUID;
    v_rest_id VARCHAR(80);
    v_dest_id UUID;
    v_results JSONB := '[]'::jsonb;
    v_res JSONB;
    v_succeeded INTEGER := 0;
    v_failed INTEGER := 0;
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');
    IF NOT public.has_admin_permission('finance.approve')) THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    FOREACH v_id IN ARRAY COALESCE(p_settlement_ids, ARRAY[]::UUID[]) LOOP
        BEGIN
            SELECT restaurant_id INTO v_rest_id FROM public.merchant_settlements WHERE id = v_id;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Settlement % not found', v_id;
            END IF;

            SELECT id INTO v_dest_id
            FROM public.merchant_payout_destinations
            WHERE restaurant_id = v_rest_id
              AND verification_status = 'VERIFIED'
            ORDER BY is_default DESC, created_at ASC
            LIMIT 1;

            IF v_dest_id IS NULL THEN
                RAISE EXCEPTION 'No VERIFIED payout destination found for restaurant %', v_rest_id;
            END IF;

            -- Calls execute_merchant_payout_rpc so EVERY single check runs per payout!
            v_res := public.execute_merchant_payout_rpc(v_id, v_dest_id, 'bulk_release:' || v_id::TEXT);
            v_succeeded := v_succeeded + 1;
            v_results := v_results || jsonb_build_object(
                'settlement_id', v_id,
                'success', TRUE,
                'payout_id', v_res->>'payout_id',
                'amount_tzs', (v_res->>'amount_tzs')::BIGINT
            );
        EXCEPTION WHEN OTHERS THEN
            v_failed := v_failed + 1;
            v_results := v_results || jsonb_build_object('settlement_id', v_id, 'success', FALSE, 'error', SQLERRM);
        END;
    END LOOP;

    RETURN jsonb_build_object('succeeded', v_succeeded, 'failed', v_failed, 'results', v_results);
END;
$$;

-- Source: 20260929000100_admin_financial_governance_closure.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.retry_merchant_payout_secure(
  p_payout_id UUID,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payout RECORD;
BEGIN
  PERFORM public.require_admin_permission_aal2('finance.approve');

  IF NOT public.has_admin_permission('finance.approve')) THEN
    RAISE EXCEPTION '403 Forbidden: SUPER_ADMIN required.';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'Retry reason is required.';
  END IF;

  SELECT *
  INTO v_payout
  FROM public.merchant_payouts
  WHERE id = p_payout_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payout not found.';
  END IF;

  IF v_payout.status::text NOT IN ('FAILED', 'MANUAL_REVIEW') THEN
    RAISE EXCEPTION 'Payout cannot be retried from status %', v_payout.status;
  END IF;

  IF v_payout.provider_reference IS NOT NULL
     AND v_payout.provider_reference NOT IN ('UNCONFIGURED', 'FAILED')
  THEN
    RAISE EXCEPTION 'Payout has a provider reference and must be reconciled before retry.';
  END IF;

  UPDATE public.merchant_payouts
  SET
    status = 'QUEUED',
    processing_at = NULL,
    completed_at = NULL,
    failed_at = NULL,
    failure_code = NULL,
    failure_reason = NULL,
    raw_provider_status = NULL,
    provider_reference =
      CASE
        WHEN provider_reference IN ('UNCONFIGURED', 'FAILED') THEN NULL
        ELSE provider_reference
      END
  WHERE id = p_payout_id;

  INSERT INTO public.audit_logs (
    admin_user_id,
    action,
    target_type,
    target_id,
    details,
    created_at
  )
  VALUES (
    auth.uid()::text,
    'RETRY_MERCHANT_PAYOUT',
    'PAYOUT',
    p_payout_id::text,
    jsonb_build_object(
      'reason', trim(p_reason)
    ),
    clock_timestamp()
  );

  RETURN jsonb_build_object(
    'success', TRUE,
    'payout_id', p_payout_id,
    'status', 'QUEUED'
  );
END;
$$;

-- Source: 20260929000100_admin_financial_governance_closure.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.set_merchant_settlement_hold_secure(
  p_settlement_id UUID,
  p_hold BOOLEAN,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_settlement RECORD;
  v_next_status public.merchant_settlement_status_enum;
BEGIN
  PERFORM public.require_admin_permission_aal2('finance.approve');

  IF NOT public.has_admin_permission('finance.approve')) THEN
    RAISE EXCEPTION '403 Forbidden: SUPER_ADMIN required.';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'A clear reason is required.';
  END IF;

  SELECT *
  INTO v_settlement
  FROM public.merchant_settlements
  WHERE id = p_settlement_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Settlement not found.';
  END IF;

  IF p_hold THEN
    IF v_settlement.status NOT IN ('CALCULATED', 'UNDER_REVIEW', 'APPROVED') THEN
      RAISE EXCEPTION 'Settlement cannot be placed on hold from status %', v_settlement.status;
    END IF;
    v_next_status := 'ON_HOLD';
  ELSE
    IF v_settlement.status <> 'ON_HOLD' THEN
      RAISE EXCEPTION 'Only ON_HOLD settlements can be released.';
    END IF;
    -- Force new review/approval after release.
    v_next_status := 'UNDER_REVIEW';
  END IF;

  UPDATE public.merchant_settlements
  SET
    status = v_next_status,
    approved_at =
      CASE
        WHEN p_hold THEN approved_at
        ELSE NULL
      END,
    approved_by =
      CASE
        WHEN p_hold THEN approved_by
        ELSE NULL
      END
  WHERE id = p_settlement_id;

  INSERT INTO public.audit_logs (
    admin_user_id,
    action,
    target_type,
    target_id,
    details,
    created_at
  )
  VALUES (
    auth.uid()::text,
    CASE
      WHEN p_hold THEN 'HOLD_SETTLEMENT'
      ELSE 'RELEASE_SETTLEMENT_HOLD'
    END,
    'SETTLEMENT',
    p_settlement_id::text,
    jsonb_build_object(
      'reason', trim(p_reason),
      'previous_status', v_settlement.status,
      'new_status', v_next_status
    ),
    clock_timestamp()
  );

  RETURN jsonb_build_object(
    'success', TRUE,
    'settlement_id', p_settlement_id,
    'status', v_next_status
  );
END;
$$;

-- Source: 20261214000015_p4_4_fix_payout_batch_and_reconcile_bugs.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.create_manual_payout_batch_secure(
    p_settlement_ids UUID[] DEFAULT NULL,
    p_refund_ids UUID[] DEFAULT NULL,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_paused BOOLEAN := FALSE;
    v_max_single BIGINT := 2000000;
    v_max_daily BIGINT := 10000000;
    v_day_start TIMESTAMPTZ := date_trunc('day', clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_today_used BIGINT := 0;
    v_batch_id UUID;
    v_batch_ref VARCHAR(80);
    v_total BIGINT := 0;
    v_count INTEGER := 0;
    v_sid UUID;
    v_rid UUID;
    v_set RECORD;
    v_dest RECORD;
    v_ref RECORD;
    v_ref_amt BIGINT;
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');

    SELECT COALESCE(payouts_paused_for_reconciliation, FALSE)
    INTO v_paused
    FROM public.platform_financial_settings LIMIT 1;

    IF v_paused THEN
        RAISE EXCEPTION '423 PAYOUTS_PAUSED: Payouts are paused due to a reconciliation mismatch. Resolve and unpause first.';
    END IF;

    SELECT COALESCE(max_single_payout_tzs, 2000000), COALESCE(max_daily_payout_tzs, 10000000)
    INTO v_max_single, v_max_daily
    FROM public.platform_operational_settings WHERE id = TRUE;

    -- Daily limit counts BOTH API merchant_payouts AND queued/confirmed manual batch items today
    SELECT
        COALESCE((
            SELECT SUM(amount_tzs) FROM public.merchant_payouts
            WHERE requested_at >= v_day_start AND status NOT IN ('FAILED', 'REVERSED')
        ), 0)::BIGINT
        + COALESCE((
            SELECT SUM(bi.amount_tzs) FROM public.manual_payout_batch_items bi
            JOIN public.manual_payout_batches b ON b.id = bi.batch_id
            WHERE b.prepared_at >= v_day_start
              AND bi.status IN ('QUEUED', 'REFERENCE_RECORDED')
              AND b.status <> 'CANCELLED'
        ), 0)::BIGINT
    INTO v_today_used;

    IF COALESCE(array_length(p_settlement_ids, 1), 0) = 0 AND COALESCE(array_length(p_refund_ids, 1), 0) = 0 THEN
        RAISE EXCEPTION '400 Bad Request: Provide at least one settlement or refund to batch.';
    END IF;

    v_batch_ref := 'MANBAT-' || TO_CHAR(clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam', 'YYYYMMDD-HH24MI') || '-' || UPPER(SUBSTRING(gen_random_uuid()::TEXT FROM 1 FOR 4));

    INSERT INTO public.manual_payout_batches (batch_reference, prepared_by, notes)
    VALUES (v_batch_ref, v_uid, NULLIF(trim(COALESCE(p_notes, '')), ''))
    RETURNING id INTO v_batch_id;

    -- 1) Add settlements
    IF p_settlement_ids IS NOT NULL THEN
        FOREACH v_sid IN ARRAY p_settlement_ids LOOP
            SELECT * INTO v_set FROM public.merchant_settlements WHERE id = v_sid FOR UPDATE;
            IF NOT FOUND THEN RAISE EXCEPTION '404 Not Found: Settlement % not found.', v_sid; END IF;
            IF v_set.status NOT IN ('APPROVED'::public.merchant_settlement_status_enum, 'PENDING_APPROVAL'::public.merchant_settlement_status_enum) THEN
                RAISE EXCEPTION '409 Conflict: Settlement % status % cannot be batched.', v_sid, v_set.status;
            END IF;
            IF v_set.net_payable_tzs <= 0 THEN
                RAISE EXCEPTION '400 Bad Request: Settlement % has non-positive net_payable_tzs.', v_sid;
            END IF;
            IF v_set.net_payable_tzs > v_max_single THEN
                RAISE EXCEPTION '403 SINGLE_LIMIT: Settlement % (TZS %) exceeds single payout limit TZS %.', v_sid, v_set.net_payable_tzs, v_max_single;
            END IF;

            SELECT * INTO v_dest
            FROM public.merchant_payout_destinations
            WHERE restaurant_id = v_set.restaurant_id
              AND is_default = TRUE
              AND verification_status = 'VERIFIED'::public.destination_verification_status_enum
            LIMIT 1;

            IF NOT FOUND THEN
                RAISE EXCEPTION '409 DEST_NOT_VERIFIED: Restaurant % has no verified default payout destination.', v_set.restaurant_id;
            END IF;
            IF v_dest.name_verification_method IS NULL THEN
                RAISE EXCEPTION '409 DEST_NAME_UNVERIFIED: Destination % requires name verification before first payout.', v_dest.id;
            END IF;
            IF v_dest.eligible_for_payout_at > clock_timestamp() THEN
                RAISE EXCEPTION '409 DEST_ON_HOLD: Destination % is within its 48-hour security hold until %.', v_dest.id, v_dest.eligible_for_payout_at;
            END IF;

            INSERT INTO public.manual_payout_batch_items (
                batch_id, item_type, settlement_id, restaurant_id, destination_id, amount_tzs
            ) VALUES (
                v_batch_id, 'MERCHANT_PAYOUT', v_set.id, v_set.restaurant_id, v_dest.id, v_set.net_payable_tzs
            );

            v_total := v_total + v_set.net_payable_tzs;
            v_count := v_count + 1;
        END LOOP;
    END IF;

    -- 2) Add approved customer refunds
    IF p_refund_ids IS NOT NULL THEN
        FOREACH v_rid IN ARRAY p_refund_ids LOOP
            SELECT * INTO v_ref FROM public.refund_requests WHERE id = v_rid FOR UPDATE;
            IF NOT FOUND THEN RAISE EXCEPTION '404 Not Found: Refund % not found.', v_rid; END IF;
            IF v_ref.status NOT IN ('APPROVED'::public.refund_status_enum, 'PROVIDER_PROCESSING'::public.refund_status_enum) THEN
                RAISE EXCEPTION '409 Conflict: Refund % status % cannot be batched.', v_rid, v_ref.status;
            END IF;
            v_ref_amt := COALESCE(v_ref.approved_amount_tzs, v_ref.requested_amount_tzs);
            IF v_ref_amt > v_max_single THEN
                RAISE EXCEPTION '403 SINGLE_LIMIT: Refund % (TZS %) exceeds single payout limit TZS %.', v_rid, v_ref_amt, v_max_single;
            END IF;

            INSERT INTO public.manual_payout_batch_items (
                batch_id, item_type, refund_request_id, restaurant_id, customer_user_id, amount_tzs
            ) VALUES (
                v_batch_id, 'CUSTOMER_REFUND', v_ref.id, v_ref.restaurant_id, v_ref.customer_user_id, v_ref_amt
            );

            v_total := v_total + v_ref_amt;
            v_count := v_count + 1;
        END LOOP;
    END IF;

    IF (v_today_used + v_total) > v_max_daily THEN
        RAISE EXCEPTION '403 DAILY_LIMIT: Daily payout limit exceeded (used %, batch %, limit %).',
            v_today_used, v_total, v_max_daily;
    END IF;

    UPDATE public.manual_payout_batches
    SET item_count = v_count, total_amount_tzs = v_total
    WHERE id = v_batch_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'), 'CREATE_MANUAL_PAYOUT_BATCH', 'MANUAL_PAYOUT_BATCH', v_batch_id::TEXT,
        jsonb_build_object('batch_reference', v_batch_ref, 'item_count', v_count, 'total_amount_tzs', v_total)
    );

    RETURN jsonb_build_object(
        'success', TRUE, 'batch_id', v_batch_id, 'batch_reference', v_batch_ref,
        'item_count', v_count, 'total_amount_tzs', v_total
    );
END;
$$;

-- Source: 20261214000013_p4_4_manual_payouts_money_out_and_reconcile.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.approve_manual_payout_batch_secure(
    p_batch_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_batch RECORD;
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');

    SELECT * INTO v_batch FROM public.manual_payout_batches WHERE id = p_batch_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '404 Not Found: Batch % not found.', p_batch_id; END IF;

    IF v_batch.status = 'APPROVED' THEN
        RETURN jsonb_build_object('success', TRUE, 'idempotent', TRUE, 'batch_id', v_batch.id);
    END IF;
    IF v_batch.status <> 'DRAFT' THEN
        RAISE EXCEPTION '409 Conflict: Batch % in status % cannot be approved.', p_batch_id, v_batch.status;
    END IF;
    IF v_uid IS NOT NULL AND v_batch.prepared_by = v_uid THEN
        RAISE EXCEPTION '403 Forbidden: A different admin must approve this payout batch.';
    END IF;

    UPDATE public.manual_payout_batches
    SET status = 'APPROVED', approved_by = v_uid, approved_at = clock_timestamp()
    WHERE id = p_batch_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'), 'APPROVE_MANUAL_PAYOUT_BATCH', 'MANUAL_PAYOUT_BATCH', p_batch_id::TEXT,
        jsonb_build_object('batch_reference', v_batch.batch_reference, 'prepared_by', v_batch.prepared_by)
    );

    RETURN jsonb_build_object('success', TRUE, 'batch_id', p_batch_id, 'status', 'APPROVED');
END;
$$;

-- Source: 20261214000013_p4_4_manual_payouts_money_out_and_reconcile.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.record_manual_payout_reference_secure(
    p_batch_item_id UUID,
    p_provider_reference TEXT,
    p_proof_storage_path TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_item RECORD;
    v_batch RECORD;
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');

    IF p_provider_reference IS NULL OR length(trim(p_provider_reference)) < 4 THEN
        RAISE EXCEPTION '400 Bad Request: Provider reference (min 4 chars) is required.';
    END IF;
    IF p_proof_storage_path IS NULL OR length(trim(p_proof_storage_path)) < 4 THEN
        RAISE EXCEPTION '400 Bad Request: Proof storage path in payout-proofs is required.';
    END IF;

    SELECT * INTO v_item FROM public.manual_payout_batch_items WHERE id = p_batch_item_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '404 Not Found: Batch item % not found.', p_batch_item_id; END IF;

    SELECT * INTO v_batch FROM public.manual_payout_batches WHERE id = v_item.batch_id FOR UPDATE;
    IF v_batch.status NOT IN ('APPROVED', 'EXPORTED', 'PARTIALLY_CONFIRMED') THEN
        RAISE EXCEPTION '409 Conflict: Batch must be APPROVED before recording payment references.';
    END IF;
    IF v_item.status IN ('CONFIRMED', 'CANCELLED', 'FAILED') THEN
        RAISE EXCEPTION '409 Conflict: Batch item % in status % cannot be updated.', p_batch_item_id, v_item.status;
    END IF;

    UPDATE public.manual_payout_batch_items
    SET provider_reference = trim(p_provider_reference),
        proof_storage_path = trim(p_proof_storage_path),
        recorded_by = v_uid,
        recorded_at = clock_timestamp(),
        status = 'REFERENCE_RECORDED'
    WHERE id = p_batch_item_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'), 'RECORD_MANUAL_PAYOUT_REFERENCE', 'MANUAL_PAYOUT_ITEM', p_batch_item_id::TEXT,
        jsonb_build_object('provider_reference', trim(p_provider_reference), 'proof_storage_path', trim(p_proof_storage_path))
    );

    RETURN jsonb_build_object('success', TRUE, 'batch_item_id', p_batch_item_id, 'status', 'REFERENCE_RECORDED');
END;
$$;

-- Confirm manual payout item (Admin 2 confirms Admin 1's recorded ref+proof; reuses canonical finalisers!)

-- Source: 20261214000013_p4_4_manual_payouts_money_out_and_reconcile.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.confirm_manual_payout_item_secure(
    p_batch_item_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_item RECORD;
    v_dest RECORD;
    v_payout_id UUID;
    v_final_res JSONB;
    v_owner_id UUID;
    v_rest_name TEXT;
    v_remaining INTEGER;
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');

    SELECT * INTO v_item FROM public.manual_payout_batch_items WHERE id = p_batch_item_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '404 Not Found: Batch item % not found.', p_batch_item_id; END IF;

    -- Double-confirm protection
    IF v_item.status = 'CONFIRMED' THEN
        RETURN jsonb_build_object('success', TRUE, 'idempotent', TRUE, 'batch_item_id', v_item.id, 'payout_id', v_item.payout_id);
    END IF;

    IF v_item.status <> 'REFERENCE_RECORDED' THEN
        RAISE EXCEPTION '409 Conflict: Record provider reference and proof before confirming item %.', p_batch_item_id;
    END IF;

    IF v_uid IS NOT NULL AND v_item.recorded_by = v_uid THEN
        RAISE EXCEPTION '403 Forbidden: A different admin must confirm this manual payout.';
    END IF;

    IF v_item.item_type = 'MERCHANT_PAYOUT' THEN
        SELECT * INTO v_dest FROM public.merchant_payout_destinations WHERE id = v_item.destination_id;

        INSERT INTO public.merchant_payouts (
            settlement_id, restaurant_id, destination_id,
            destination_type_snapshot, provider_snapshot, masked_identifier_snapshot, account_name_snapshot,
            amount_tzs, currency, provider, provider_reference,
            status, idempotency_key, processing_at, released_by
        ) VALUES (
            v_item.settlement_id, v_item.restaurant_id, v_item.destination_id,
            v_dest.destination_type, v_dest.provider, v_dest.masked_account_identifier, v_dest.account_name,
            v_item.amount_tzs, 'TZS', COALESCE(v_dest.provider, 'MANUAL'), v_item.provider_reference,
            'PROCESSING'::public.merchant_payout_status_enum,
            'manual_payout:' || v_item.id::TEXT,
            clock_timestamp(), v_uid
        )
        ON CONFLICT (idempotency_key) DO UPDATE SET provider_reference = EXCLUDED.provider_reference
        RETURNING id INTO v_payout_id;

        -- Reuse the EXACT canonical API finalisation RPC (posts SETTLEMENT_PAYOUT + marks settlement PAID)
        v_final_res := public.finalize_merchant_payout_rpc(
            v_payout_id,
            v_item.provider_reference,
            'SUCCESS'::public.merchant_payout_status_enum,
            'MANUAL_CONFIRMED',
            NULL
        );

        UPDATE public.manual_payout_batch_items
        SET status = 'CONFIRMED', payout_id = v_payout_id, confirmed_by = v_uid, confirmed_at = clock_timestamp()
        WHERE id = p_batch_item_id;

        SELECT owner_id, name INTO v_owner_id, v_rest_name FROM public.restaurants WHERE id = v_item.restaurant_id;
        IF v_owner_id IS NOT NULL THEN
            INSERT INTO public.notifications (
                user_id, type, category,
                title_en, title_sw, message_en, message_sw,
                restaurant_id, action_type, data
            ) VALUES (
                v_owner_id, 'PAYOUT_PAID', 'SYSTEM',
                'Payout sent', 'Malipo yametumwa',
                'TZS ' || v_item.amount_tzs::TEXT || ' has been paid for ' || COALESCE(v_rest_name, 'your restaurant') || ' (Ref: ' || v_item.provider_reference || ').',
                'TZS ' || v_item.amount_tzs::TEXT || ' zimelipwa kwa ' || COALESCE(v_rest_name, 'mgahawa wako') || ' (Kumb: ' || v_item.provider_reference || ').',
                v_item.restaurant_id, 'OPEN_EARNINGS',
                jsonb_build_object('payout_id', v_payout_id, 'provider_reference', v_item.provider_reference, 'amount_tzs', v_item.amount_tzs)
            );
        END IF;
    ELSE
        -- CUSTOMER_REFUND: reuse canonical finalize_refund_provider_result (posts REFUND_REVERSAL + notifies customer!)
        v_final_res := public.finalize_refund_provider_result(
            v_item.refund_request_id,
            v_item.provider_reference,
            'REFUNDED'::public.refund_status_enum,
            NULL
        );

        UPDATE public.manual_payout_batch_items
        SET status = 'CONFIRMED', confirmed_by = v_uid, confirmed_at = clock_timestamp()
        WHERE id = p_batch_item_id;
    END IF;

    -- Advance parent batch status
    SELECT COUNT(*)::INTEGER INTO v_remaining
    FROM public.manual_payout_batch_items
    WHERE batch_id = v_item.batch_id AND status IN ('QUEUED', 'REFERENCE_RECORDED');

    UPDATE public.manual_payout_batches
    SET status = CASE WHEN v_remaining = 0 THEN 'COMPLETED' ELSE 'PARTIALLY_CONFIRMED' END
    WHERE id = v_item.batch_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'), 'CONFIRM_MANUAL_PAYOUT_ITEM', 'MANUAL_PAYOUT_ITEM', p_batch_item_id::TEXT,
        jsonb_build_object('item_type', v_item.item_type, 'amount_tzs', v_item.amount_tzs, 'provider_reference', v_item.provider_reference)
    );

    RETURN jsonb_build_object(
        'success', TRUE, 'batch_item_id', p_batch_item_id,
        'payout_id', v_payout_id, 'finaliser_result', v_final_res
    );
END;
$$;

-- Source: 20261214000013_p4_4_manual_payouts_money_out_and_reconcile.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.mark_manual_payout_item_failed_secure(
    p_batch_item_id UUID,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_item RECORD;
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');

    IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
        RAISE EXCEPTION '400 Bad Request: Failure reason (min 5 chars) is required.';
    END IF;

    SELECT * INTO v_item FROM public.manual_payout_batch_items WHERE id = p_batch_item_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '404 Not Found: Batch item % not found.', p_batch_item_id; END IF;

    IF v_item.status = 'CONFIRMED' THEN
        RAISE EXCEPTION '409 Conflict: Confirmed payout items cannot be failed or edited; create a two-admin ledger adjustment instead.';
    END IF;

    UPDATE public.manual_payout_batch_items
    SET status = 'FAILED', failure_reason = trim(p_reason)
    WHERE id = p_batch_item_id;

    -- Return settlement to APPROVED queue (posts nothing to ledger)
    IF v_item.settlement_id IS NOT NULL THEN
        UPDATE public.merchant_settlements
        SET status = 'APPROVED'::public.merchant_settlement_status_enum
        WHERE id = v_item.settlement_id AND status <> 'PAID'::public.merchant_settlement_status_enum;
    END IF;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'), 'MARK_MANUAL_PAYOUT_ITEM_FAILED', 'MANUAL_PAYOUT_ITEM', p_batch_item_id::TEXT,
        jsonb_build_object('reason', trim(p_reason), 'settlement_id', v_item.settlement_id, 'refund_request_id', v_item.refund_request_id)
    );

    RETURN jsonb_build_object('success', TRUE, 'batch_item_id', p_batch_item_id, 'status', 'FAILED');
END;
$$;

-- Source: 20261214000015_p4_4_fix_payout_batch_and_reconcile_bugs.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.import_payout_reconciliation_csv_secure(
    p_provider TEXT,
    p_rows JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_run_id UUID;
    v_row RECORD;
    v_ref_clean TEXT;
    v_payout RECORD;
    v_ref_req RECORD;
    v_matched INTEGER := 0;
    v_mismatched INTEGER := 0;
    v_ignored INTEGER := 0;
    v_is_our_ref BOOLEAN;
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');

    INSERT INTO public.reconciliation_runs (provider, period_start, period_end, status, created_by)
    VALUES (COALESCE(NULLIF(trim(p_provider), ''), 'MANUAL_CSV'), clock_timestamp() - INTERVAL '1 day', clock_timestamp(), 'RUNNING', v_uid)
    RETURNING id INTO v_run_id;

    FOR v_row IN
        SELECT * FROM jsonb_to_recordset(COALESCE(p_rows, '[]'::jsonb))
            AS r(reference TEXT, amount_tzs BIGINT, status TEXT, narration TEXT)
    LOOP
        v_ref_clean := trim(COALESCE(v_row.reference, ''));

        -- 1) Try matching confirmed merchant_payouts by provider_reference
        SELECT id, amount_tzs, status::TEXT AS status INTO v_payout
        FROM public.merchant_payouts
        WHERE provider_reference = v_ref_clean
        LIMIT 1;

        IF FOUND THEN
            IF v_payout.amount_tzs = v_row.amount_tzs THEN
                INSERT INTO public.reconciliation_items (run_id, payout_id, provider_reference, internal_amount_tzs, provider_amount_tzs, internal_status, result, notes)
                VALUES (v_run_id, v_payout.id, v_ref_clean, v_payout.amount_tzs, v_row.amount_tzs, v_payout.status, 'MATCHED'::public.reconciliation_result_enum, 'Matched merchant payout');
                v_matched := v_matched + 1;
            ELSE
                INSERT INTO public.reconciliation_items (run_id, payout_id, provider_reference, internal_amount_tzs, provider_amount_tzs, internal_status, result, notes)
                VALUES (v_run_id, v_payout.id, v_ref_clean, v_payout.amount_tzs, v_row.amount_tzs, v_payout.status, 'AMOUNT_MISMATCH'::public.reconciliation_result_enum, 'Merchant payout amount mismatch');
                v_mismatched := v_mismatched + 1;
            END IF;
            CONTINUE;
        END IF;

        -- 2) Try matching refund_requests by provider_refund_reference
        SELECT id, COALESCE(approved_amount_tzs, requested_amount_tzs) AS amt, status::TEXT AS status INTO v_ref_req
        FROM public.refund_requests
        WHERE provider_refund_reference = v_ref_clean
        LIMIT 1;

        IF FOUND THEN
            IF v_ref_req.amt = v_row.amount_tzs THEN
                INSERT INTO public.reconciliation_items (run_id, provider_reference, internal_amount_tzs, provider_amount_tzs, internal_status, result, notes)
                VALUES (v_run_id, v_ref_clean, v_ref_req.amt, v_row.amount_tzs, v_ref_req.status, 'MATCHED'::public.reconciliation_result_enum, 'Matched customer refund');
                v_matched := v_matched + 1;
            ELSE
                INSERT INTO public.reconciliation_items (run_id, provider_reference, internal_amount_tzs, provider_amount_tzs, internal_status, result, notes)
                VALUES (v_run_id, v_ref_clean, v_ref_req.amt, v_row.amount_tzs, v_ref_req.status, 'AMOUNT_MISMATCH'::public.reconciliation_result_enum, 'Customer refund amount mismatch');
                v_mismatched := v_mismatched + 1;
            END IF;
            CONTINUE;
        END IF;

        -- 3) Unmatched: only our own reference pattern triggers mismatch/pause; bank fees / unrelated lines are IGNORED_UNRELATED
        v_is_our_ref := (
            v_ref_clean ~* '^(MLO-|MANBAT-|DAILY-|SETV2-|PAYOUT-|REF-)'
            OR COALESCE(v_row.narration, '') ~* '(MLOHUB|MANBAT-|SETV2-|DAILY-)'
        );

        IF v_is_our_ref THEN
            INSERT INTO public.reconciliation_items (run_id, provider_reference, internal_amount_tzs, provider_amount_tzs, result, notes)
            VALUES (v_run_id, v_ref_clean, 0, v_row.amount_tzs, 'MISSING_INTERNAL'::public.reconciliation_result_enum, 'Unmatched MloHub payout/refund reference');
            v_mismatched := v_mismatched + 1;
        ELSE
            INSERT INTO public.reconciliation_items (run_id, provider_reference, internal_amount_tzs, provider_amount_tzs, result, notes)
            VALUES (v_run_id, v_ref_clean, 0, v_row.amount_tzs, 'IGNORED_UNRELATED'::public.reconciliation_result_enum, COALESCE(NULLIF(trim(COALESCE(v_row.narration, '')), ''), 'Unrelated statement line'));
            v_ignored := v_ignored + 1;
        END IF;
    END LOOP;

    UPDATE public.reconciliation_runs
    SET status = CASE WHEN v_mismatched > 0 THEN 'MISMATCH' ELSE 'COMPLETED' END,
        completed_at = clock_timestamp(),
        summary = jsonb_build_object('matched', v_matched, 'mismatched', v_mismatched, 'ignored_unrelated', v_ignored)
    WHERE id = v_run_id;

    -- Auto-pause payouts ONLY when a MloHub reference mismatched
    IF v_mismatched > 0 THEN
        UPDATE public.platform_financial_settings
        SET payouts_paused_for_reconciliation = TRUE,
            payouts_paused_reason = 'Reconciliation run ' || v_run_id::TEXT || ' found ' || v_mismatched::TEXT || ' mismatch(es)',
            payouts_paused_at = clock_timestamp();
    END IF;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'), 'IMPORT_PAYOUT_RECONCILIATION_CSV', 'RECONCILIATION_RUN', v_run_id::TEXT,
        jsonb_build_object('matched', v_matched, 'mismatched', v_mismatched, 'ignored_unrelated', v_ignored)
    );

    RETURN jsonb_build_object(
        'success', TRUE, 'run_id', v_run_id,
        'matched', v_matched, 'mismatched', v_mismatched,
        'ignored_unrelated', v_ignored, 'payouts_paused', (v_mismatched > 0)
    );
END;
$$;

-- Source: 20261214000013_p4_4_manual_payouts_money_out_and_reconcile.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.admin_unpause_payouts_after_reconciliation_secure(
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');
    IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
        RAISE EXCEPTION '400 Bad Request: Unpause reason (min 5 chars) is required.';
    END IF;

    UPDATE public.platform_financial_settings
    SET payouts_paused_for_reconciliation = FALSE,
        payouts_paused_reason = NULL,
        payouts_paused_at = NULL;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'), 'UNPAUSE_PAYOUTS_AFTER_RECONCILIATION', 'PLATFORM_FINANCIAL_SETTINGS', 'payouts_pause',
        jsonb_build_object('reason', trim(p_reason))
    );

    RETURN jsonb_build_object('success', TRUE, 'payouts_paused', FALSE);
END;
$$;

-- Explicit grants

-- Source: 20261214000004_p4_1_restaurant_balance_and_settlement_v2.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.request_restaurant_adjustment_secure(
    p_restaurant_id VARCHAR(80),
    p_direction TEXT,
    p_amount_tzs BIGINT,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_id UUID;
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');

    IF p_direction NOT IN ('CREDIT_RESTAURANT', 'DEBIT_RESTAURANT') THEN
        RAISE EXCEPTION '400 Bad Request: Direction must be CREDIT_RESTAURANT or DEBIT_RESTAURANT.';
    END IF;
    IF p_amount_tzs IS NULL OR p_amount_tzs <= 0 THEN
        RAISE EXCEPTION '400 Bad Request: Adjustment amount must be positive.';
    END IF;
    IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
        RAISE EXCEPTION '400 Bad Request: A reason of at least 5 characters is required.';
    END IF;

    INSERT INTO public.restaurant_ledger_adjustments (
        restaurant_id, direction, amount_tzs, reason, requested_by
    ) VALUES (
        p_restaurant_id, p_direction, p_amount_tzs, trim(p_reason), v_uid
    )
    RETURNING id INTO v_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'),
        'REQUEST_RESTAURANT_ADJUSTMENT',
        'RESTAURANT_ADJUSTMENT',
        v_id::TEXT,
        jsonb_build_object(
            'restaurant_id', p_restaurant_id,
            'direction', p_direction,
            'amount_tzs', p_amount_tzs,
            'reason', trim(p_reason)
        )
    );

    RETURN jsonb_build_object('success', TRUE, 'adjustment_id', v_id, 'status', 'PENDING_APPROVAL');
END;
$$;

-- Source: 20261214000004_p4_1_restaurant_balance_and_settlement_v2.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.approve_restaurant_adjustment_secure(
    p_adjustment_id UUID,
    p_approve BOOLEAN DEFAULT TRUE,
    p_rejection_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_adj RECORD;
    v_batch_id UUID;
    v_dir public.financial_direction_enum;
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');

    SELECT * INTO v_adj
    FROM public.restaurant_ledger_adjustments
    WHERE id = p_adjustment_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Adjustment % does not exist.', p_adjustment_id;
    END IF;

    IF v_adj.status <> 'PENDING_APPROVAL' THEN
        RETURN jsonb_build_object(
            'success', TRUE,
            'adjustment_id', v_adj.id,
            'status', v_adj.status,
            'batch_id', v_adj.batch_id,
            'idempotent', TRUE
        );
    END IF;

    IF v_uid IS NOT NULL AND v_adj.requested_by = v_uid THEN
        RAISE EXCEPTION '403 Forbidden: A different admin must approve this ledger adjustment.';
    END IF;

    IF NOT COALESCE(p_approve, TRUE) THEN
        UPDATE public.restaurant_ledger_adjustments
        SET status = 'REJECTED',
            approved_by = v_uid,
            approved_at = clock_timestamp(),
            rejection_reason = COALESCE(NULLIF(trim(p_rejection_reason), ''), 'Rejected by second admin')
        WHERE id = p_adjustment_id;

        INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
        VALUES (
            COALESCE(v_uid::TEXT, 'service_role'),
            'REJECT_RESTAURANT_ADJUSTMENT',
            'RESTAURANT_ADJUSTMENT',
            p_adjustment_id::TEXT,
            jsonb_build_object('restaurant_id', v_adj.restaurant_id, 'rejection_reason', p_rejection_reason)
        );

        RETURN jsonb_build_object('success', TRUE, 'adjustment_id', p_adjustment_id, 'status', 'REJECTED');
    END IF;

    v_dir := CASE
        WHEN v_adj.direction = 'CREDIT_RESTAURANT' THEN 'CREDIT'::public.financial_direction_enum
        ELSE 'DEBIT'::public.financial_direction_enum
    END;

    v_batch_id := public.post_restaurant_ledger_movement_internal(
        v_adj.restaurant_id,
        'FINANCIAL_ADJUSTMENT'::public.financial_entry_type_enum,
        'RESTAURANT_PAYABLE'::public.financial_account_type_enum,
        v_dir,
        v_adj.amount_tzs,
        'adjustment:' || v_adj.id::TEXT,
        'Admin adjustment: ' || v_adj.reason,
        'ADJUSTMENT',
        v_adj.id::TEXT,
        jsonb_build_object(
            'requested_by', v_adj.requested_by,
            'approved_by', v_uid,
            'reason', v_adj.reason
        )
    );

    UPDATE public.restaurant_ledger_adjustments
    SET status = 'APPROVED',
        approved_by = v_uid,
        approved_at = clock_timestamp(),
        batch_id = v_batch_id
    WHERE id = p_adjustment_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'),
        'APPROVE_RESTAURANT_ADJUSTMENT',
        'RESTAURANT_ADJUSTMENT',
        p_adjustment_id::TEXT,
        jsonb_build_object(
            'restaurant_id', v_adj.restaurant_id,
            'direction', v_adj.direction,
            'amount_tzs', v_adj.amount_tzs,
            'batch_id', v_batch_id
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'adjustment_id', p_adjustment_id,
        'status', 'APPROVED',
        'batch_id', v_batch_id
    );
END;
$$;

-- Source: 20261215000004_p5_0_fix_opening_balance_entity_params.sql -> permission: finance.approve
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
    PERFORM public.require_admin_permission_aal2('finance.approve');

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
                    p_entity_type => 'OPENING_BALANCE',
                    p_entity_id => v_rest.id,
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

-- Source: 20261214000017_p4_5_invoicing_tax_fiscal_and_reports.sql -> permission: finance.approve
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
    PERFORM public.require_admin_permission_aal2('finance.approve');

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

-- Source: 20261215000003_p5_0_money_controls_rbac_and_support_cleanup.sql -> permission: finance.approve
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
    PERFORM public.require_admin_permission_aal2('finance.approve');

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

-- Source: 20261215000003_p5_0_money_controls_rbac_and_support_cleanup.sql -> permission: finance.approve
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
    PERFORM public.require_admin_permission_aal2('finance.approve');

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

-- Source: 20261215000003_p5_0_money_controls_rbac_and_support_cleanup.sql -> permission: finance.approve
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
    PERFORM public.require_admin_permission_aal2('finance.approve');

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

-- Source: 20261215000003_p5_0_money_controls_rbac_and_support_cleanup.sql -> permission: finance.approve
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
    PERFORM public.require_admin_permission_aal2('finance.approve');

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

-- Source: 20261214000013_p4_4_manual_payouts_money_out_and_reconcile.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.request_payout_mode_switch_secure(
    p_to_mode TEXT,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_curr TEXT;
    v_contract_ok BOOLEAN;
    v_id UUID;
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');

    IF p_to_mode NOT IN ('MANUAL', 'API') THEN
        RAISE EXCEPTION '400 Bad Request: Mode must be MANUAL or API.';
    END IF;
    IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
        RAISE EXCEPTION '400 Bad Request: Reason (min 5 chars) is required.';
    END IF;

    SELECT COALESCE(payout_mode, 'MANUAL'), COALESCE(selcom_payout_contract_verified, FALSE)
    INTO v_curr, v_contract_ok
    FROM public.platform_financial_settings LIMIT 1;

    IF v_curr = p_to_mode THEN
        RAISE EXCEPTION '400 Bad Request: Payout mode is already %.', p_to_mode;
    END IF;
    IF p_to_mode = 'API' AND NOT v_contract_ok THEN
        RAISE EXCEPTION '403 Forbidden: Cannot switch to API payout mode until Selcom payout contract is verified.';
    END IF;

    INSERT INTO public.payout_mode_switch_requests (from_mode, to_mode, reason, requested_by)
    VALUES (v_curr, p_to_mode, trim(p_reason), v_uid)
    RETURNING id INTO v_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'), 'REQUEST_PAYOUT_MODE_SWITCH', 'PLATFORM_FINANCIAL_SETTINGS', v_id::TEXT,
        jsonb_build_object('from_mode', v_curr, 'to_mode', p_to_mode, 'reason', trim(p_reason))
    );

    RETURN jsonb_build_object('success', TRUE, 'request_id', v_id, 'status', 'PENDING_APPROVAL');
END;
$$;

-- Source: 20261214000013_p4_4_manual_payouts_money_out_and_reconcile.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.approve_payout_mode_switch_secure(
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
    v_contract_ok BOOLEAN;
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');

    SELECT * INTO v_req FROM public.payout_mode_switch_requests WHERE id = p_request_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '404 Not Found: Switch request % not found.', p_request_id; END IF;
    IF v_req.status <> 'PENDING_APPROVAL' THEN
        RETURN jsonb_build_object('success', TRUE, 'idempotent', TRUE, 'status', v_req.status);
    END IF;
    IF v_uid IS NOT NULL AND v_req.requested_by = v_uid THEN
        RAISE EXCEPTION '403 Forbidden: A different admin must approve switching payout mode.';
    END IF;

    IF NOT COALESCE(p_approve, TRUE) THEN
        UPDATE public.payout_mode_switch_requests
        SET status = 'REJECTED', approved_by = v_uid, approved_at = clock_timestamp()
        WHERE id = p_request_id;
        RETURN jsonb_build_object('success', TRUE, 'status', 'REJECTED');
    END IF;

    IF v_req.to_mode = 'API' THEN
        SELECT COALESCE(selcom_payout_contract_verified, FALSE) INTO v_contract_ok
        FROM public.platform_financial_settings LIMIT 1;
        IF NOT v_contract_ok THEN
            RAISE EXCEPTION '403 Forbidden: Selcom payout contract is not verified.';
        END IF;
    END IF;

    UPDATE public.platform_financial_settings SET payout_mode = v_req.to_mode;
    UPDATE public.payout_mode_switch_requests
    SET status = 'APPROVED', approved_by = v_uid, approved_at = clock_timestamp()
    WHERE id = p_request_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'), 'APPROVE_PAYOUT_MODE_SWITCH', 'PLATFORM_FINANCIAL_SETTINGS', p_request_id::TEXT,
        jsonb_build_object('from_mode', v_req.from_mode, 'to_mode', v_req.to_mode)
    );

    RETURN jsonb_build_object('success', TRUE, 'status', 'APPROVED', 'payout_mode', v_req.to_mode);
END;
$$;

-- Source: 20261211000008_safe_payouts_maker_checker_limits_and_daily_settlement.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.update_payout_limits_secure(
    p_max_single_payout_tzs BIGINT,
    p_max_daily_payout_tzs BIGINT,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_reason TEXT := trim(COALESCE(p_reason, ''));
    v_old RECORD;
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');
    IF NOT public.has_admin_permission('finance.approve') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;
    IF length(v_reason) < 3 THEN
        RAISE EXCEPTION '400 Bad Request: A reason is required to change payout limits.';
    END IF;
    IF p_max_single_payout_tzs IS NULL OR p_max_single_payout_tzs <= 0 THEN
        RAISE EXCEPTION '400 Bad Request: Max single payout must be positive.';
    END IF;
    IF p_max_daily_payout_tzs IS NULL OR p_max_daily_payout_tzs < p_max_single_payout_tzs THEN
        RAISE EXCEPTION '400 Bad Request: Max daily payout must be >= max single payout.';
    END IF;

    SELECT max_single_payout_tzs, max_daily_payout_tzs INTO v_old
    FROM public.platform_operational_settings WHERE id = TRUE FOR UPDATE;

    UPDATE public.platform_operational_settings
    SET max_single_payout_tzs = p_max_single_payout_tzs,
        max_daily_payout_tzs = p_max_daily_payout_tzs,
        updated_by = v_actor,
        updated_at = clock_timestamp(),
        change_reason = v_reason
    WHERE id = TRUE;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_actor,
        'UPDATE_PAYOUT_LIMITS',
        'PLATFORM_SETTINGS',
        'payout_limits',
        jsonb_build_object(
            'old_max_single_payout_tzs', v_old.max_single_payout_tzs,
            'new_max_single_payout_tzs', p_max_single_payout_tzs,
            'old_max_daily_payout_tzs', v_old.max_daily_payout_tzs,
            'new_max_daily_payout_tzs', p_max_daily_payout_tzs,
            'reason', v_reason
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'max_single_payout_tzs', p_max_single_payout_tzs,
        'max_daily_payout_tzs', p_max_daily_payout_tzs
    );
END;
$$;

-- Source: 20260928000600_restaurant_authority_verification_closure.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.review_payout_destination_secure(
    p_destination_id UUID,
    p_decision TEXT,
    p_verification_reference TEXT DEFAULT NULL,
    p_verified_account_name TEXT DEFAULT NULL,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_dest RECORD;
    v_secret_ok BOOLEAN := FALSE;
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');

    IF p_decision NOT IN (
        'VERIFIED',
        'REJECTED'
    ) THEN
        RAISE EXCEPTION 'Invalid payout verification decision';
    END IF;

    SELECT *
    INTO v_dest
    FROM public.merchant_payout_destinations
    WHERE id = p_destination_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Payout destination not found';
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.merchant_payout_destination_secrets
        WHERE destination_id = p_destination_id
          AND encrypted_account_reference LIKE 'pgp:v1:%'
    )
    INTO v_secret_ok;

    IF NOT v_secret_ok THEN
        RAISE EXCEPTION 'Encrypted payout secret is missing';
    END IF;

    IF p_decision = 'VERIFIED' THEN
        IF p_verification_reference IS NULL
           OR length(trim(p_verification_reference)) < 3
        THEN
            RAISE EXCEPTION 'Verification reference required';
        END IF;

        IF p_verified_account_name IS NULL
           OR length(trim(p_verified_account_name)) < 2
        THEN
            RAISE EXCEPTION 'Verified account name required';
        END IF;
    ELSE
        IF p_reason IS NULL
           OR length(trim(p_reason)) < 3
        THEN
            RAISE EXCEPTION 'Rejection reason required';
        END IF;
    END IF;

    UPDATE public.merchant_payout_destinations
    SET
      verification_status = p_decision::public.destination_verification_status_enum,
      account_name =
        CASE
          WHEN p_decision = 'VERIFIED'
          THEN trim(p_verified_account_name)
          ELSE account_name
        END,
      verified_at =
        CASE
          WHEN p_decision = 'VERIFIED'
          THEN clock_timestamp()
          ELSE NULL
        END,
      verified_by =
        CASE
          WHEN p_decision = 'VERIFIED'
          THEN auth.uid()
          ELSE NULL
        END,
      is_default =
        CASE
          WHEN p_decision = 'REJECTED'
          THEN FALSE
          ELSE is_default
        END
    WHERE id = p_destination_id;

    INSERT INTO public.audit_logs (
      admin_user_id,
      action,
      target_type,
      target_id,
      details
    )
    VALUES (
      auth.uid(),
      'REVIEW_PAYOUT_DESTINATION',
      'PAYOUT_DESTINATION',
      p_destination_id::TEXT,
      jsonb_build_object(
        'decision', p_decision,
        'restaurant_id', v_dest.restaurant_id,
        'provider', v_dest.provider,
        'verification_reference', p_verification_reference,
        'reason', p_reason
      )
    );

    RETURN jsonb_build_object(
      'success', TRUE,
      'destination_id', p_destination_id,
      'verification_status', p_decision
    );
END;
$$;

-- Source: 20261214000013_p4_4_manual_payouts_money_out_and_reconcile.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.admin_verify_payout_destination_name_secure(
    p_destination_id UUID,
    p_method TEXT,
    p_note TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_dest RECORD;
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');

    IF p_method NOT IN ('PROVIDER_LOOKUP', 'MICRO_TRANSFER', 'ADMIN_CALL') THEN
        RAISE EXCEPTION '400 Bad Request: Method must be PROVIDER_LOOKUP, MICRO_TRANSFER, or ADMIN_CALL.';
    END IF;
    IF p_note IS NULL OR length(trim(p_note)) < 5 THEN
        RAISE EXCEPTION '400 Bad Request: Verification note (min 5 chars) is required.';
    END IF;

    SELECT * INTO v_dest FROM public.merchant_payout_destinations WHERE id = p_destination_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Payout destination % does not exist.', p_destination_id;
    END IF;

    UPDATE public.merchant_payout_destinations
    SET verification_status = 'VERIFIED'::public.destination_verification_status_enum,
        verified_at = COALESCE(verified_at, clock_timestamp()),
        verified_by = COALESCE(verified_by, v_uid),
        name_verification_method = p_method,
        name_verification_note = trim(p_note),
        payout_name_lookup_source = p_method
    WHERE id = p_destination_id;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'),
        'VERIFY_PAYOUT_DESTINATION_NAME',
        'PAYOUT_DESTINATION',
        p_destination_id::TEXT,
        jsonb_build_object('restaurant_id', v_dest.restaurant_id, 'method', p_method, 'note', trim(p_note))
    );

    RETURN jsonb_build_object('success', TRUE, 'destination_id', p_destination_id, 'method', p_method);
END;
$$;

-- Source: 20261214000007_p4_2_cash_on_delivery.sql -> permission: finance.approve
CREATE OR REPLACE FUNCTION public.set_restaurant_cash_approval_secure(
    p_restaurant_id VARCHAR(80),
    p_approved BOOLEAN,
    p_reason TEXT DEFAULT 'Admin cash approval update'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    PERFORM public.require_admin_permission_aal2('finance.approve');

    UPDATE public.restaurants
    SET cash_approved_by_admin = COALESCE(p_approved, FALSE),
        updated_at = clock_timestamp()
    WHERE id = p_restaurant_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Restaurant % does not exist.', p_restaurant_id;
    END IF;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'),
        'SET_RESTAURANT_CASH_APPROVAL',
        'RESTAURANT',
        p_restaurant_id,
        jsonb_build_object('approved', COALESCE(p_approved, FALSE), 'reason', p_reason)
    );

    RETURN jsonb_build_object('success', TRUE, 'restaurant_id', p_restaurant_id, 'cash_approved_by_admin', COALESCE(p_approved, FALSE));
END;
$$;
