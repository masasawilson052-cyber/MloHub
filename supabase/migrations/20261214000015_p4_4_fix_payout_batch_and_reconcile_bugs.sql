-- ============================================================================
-- P4-4 Bug Fixes:
-- 1. create_manual_payout_batch_secure:
--    - Fix merchant_payouts.status check: NOT IN ('FAILED', 'REVERSED') instead
--      of invalid enum literal 'CANCELLED'.
--    - Emit stable error codes: 423 PAYOUTS_PAUSED, 409 DEST_NOT_VERIFIED,
--      409 DEST_NAME_UNVERIFIED, 409 DEST_ON_HOLD, 403 SINGLE_LIMIT,
--      403 DAILY_LIMIT.
-- 2. import_payout_reconciliation_csv_secure:
--    - Match parser contract: read (reference, amount_tzs, status, narration)
--      from jsonb_to_recordset(p_rows) instead of provider_reference.
-- ============================================================================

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
    PERFORM public.require_admin_aal2();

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
    PERFORM public.require_admin_aal2();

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
