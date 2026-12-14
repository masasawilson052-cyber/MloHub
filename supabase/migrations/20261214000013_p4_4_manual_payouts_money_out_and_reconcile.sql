-- Migration: 20261214000013_p4_4_manual_payouts_money_out_and_reconcile.sql
-- Purpose: Prompt P4-4 — Safe Manual & API Payouts, Unified Money Out Queue,
--   48-Hour Destination Hold + Name Check, Private Proof Bucket, and Statement Reconciliation.
--   Reuses canonical finalize_merchant_payout_rpc & finalize_refund_provider_result
--   (zero duplicated ledger posting logic).

-- ============================================================================
-- 1. SCHEMA ADDITIONS & PRIVATE PAYOUT-PROOFS BUCKET
-- ============================================================================

ALTER TABLE public.platform_financial_settings
    ADD COLUMN IF NOT EXISTS payout_mode TEXT NOT NULL DEFAULT 'MANUAL'
        CHECK (payout_mode IN ('MANUAL', 'API')),
    ADD COLUMN IF NOT EXISTS selcom_payout_contract_verified BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS payouts_paused_for_reconciliation BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS payouts_paused_reason TEXT NULL,
    ADD COLUMN IF NOT EXISTS payouts_paused_at TIMESTAMPTZ NULL;

ALTER TABLE public.merchant_payout_destinations
    ADD COLUMN IF NOT EXISTS name_verification_method TEXT NULL
        CHECK (name_verification_method IS NULL OR name_verification_method IN (
            'PROVIDER_LOOKUP', 'MICRO_TRANSFER', 'ADMIN_CALL', 'LEGACY_REVIEW'
        )),
    ADD COLUMN IF NOT EXISTS name_verification_note TEXT NULL;

-- Existing verified destinations count as name-verified with LEGACY_REVIEW
UPDATE public.merchant_payout_destinations
SET name_verification_method = 'LEGACY_REVIEW'
WHERE verified_at IS NOT NULL
  AND name_verification_method IS NULL;

-- Private storage bucket for manual payout proofs (PDF/JPG/PNG, max 5 MB, admin-only)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'payout-proofs',
    'payout-proofs',
    FALSE,
    5242880,
    ARRAY['application/pdf', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO UPDATE SET
    public = FALSE,
    file_size_limit = 5242880,
    allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png'];

DROP POLICY IF EXISTS "Admins manage payout-proofs" ON storage.objects;
CREATE POLICY "Admins manage payout-proofs"
    ON storage.objects
    FOR ALL
    TO authenticated
    USING (bucket_id = 'payout-proofs' AND public.is_admin(auth.uid()))
    WITH CHECK (bucket_id = 'payout-proofs' AND public.is_admin(auth.uid()));

-- Two-admin payout mode switch requests (MANUAL <-> API)
CREATE TABLE IF NOT EXISTS public.payout_mode_switch_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    from_mode TEXT NOT NULL CHECK (from_mode IN ('MANUAL', 'API')),
    to_mode TEXT NOT NULL CHECK (to_mode IN ('MANUAL', 'API')),
    reason TEXT NOT NULL CHECK (length(trim(reason)) >= 5),
    status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL'
        CHECK (status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')),
    requested_by UUID NOT NULL REFERENCES auth.users(id),
    requested_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    approved_by UUID NULL REFERENCES auth.users(id),
    approved_at TIMESTAMPTZ NULL,
    CHECK (from_mode <> to_mode)
);

ALTER TABLE public.payout_mode_switch_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read payout_mode_switch_requests" ON public.payout_mode_switch_requests;
CREATE POLICY "Admins read payout_mode_switch_requests"
    ON public.payout_mode_switch_requests FOR SELECT TO authenticated
    USING (public.is_admin(auth.uid()));

-- Manual payout batches (Admin 1 prepares, Admin 2 approves, Admin 1 records ref+proof, Admin 2 confirms)
CREATE TABLE IF NOT EXISTS public.manual_payout_batches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    batch_reference VARCHAR(80) UNIQUE NOT NULL,
    status TEXT NOT NULL DEFAULT 'DRAFT'
        CHECK (status IN ('DRAFT', 'APPROVED', 'EXPORTED', 'PARTIALLY_CONFIRMED', 'COMPLETED', 'CANCELLED')),
    item_count INTEGER NOT NULL DEFAULT 0 CHECK (item_count >= 0),
    total_amount_tzs BIGINT NOT NULL DEFAULT 0 CHECK (total_amount_tzs >= 0),
    prepared_by UUID NOT NULL REFERENCES auth.users(id),
    prepared_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    approved_by UUID NULL REFERENCES auth.users(id),
    approved_at TIMESTAMPTZ NULL,
    exported_at TIMESTAMPTZ NULL,
    exported_by UUID NULL REFERENCES auth.users(id),
    notes TEXT NULL
);

CREATE TABLE IF NOT EXISTS public.manual_payout_batch_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    batch_id UUID NOT NULL REFERENCES public.manual_payout_batches(id) ON DELETE CASCADE,
    item_type TEXT NOT NULL CHECK (item_type IN ('MERCHANT_PAYOUT', 'CUSTOMER_REFUND')),
    settlement_id UUID NULL REFERENCES public.merchant_settlements(id),
    refund_request_id UUID NULL REFERENCES public.refund_requests(id),
    payout_id UUID NULL REFERENCES public.merchant_payouts(id),
    restaurant_id VARCHAR(80) NULL REFERENCES public.restaurants(id),
    customer_user_id UUID NULL REFERENCES public.profiles(id),
    destination_id UUID NULL REFERENCES public.merchant_payout_destinations(id),
    amount_tzs BIGINT NOT NULL CHECK (amount_tzs > 0),
    status TEXT NOT NULL DEFAULT 'QUEUED'
        CHECK (status IN ('QUEUED', 'REFERENCE_RECORDED', 'CONFIRMED', 'FAILED', 'CANCELLED')),
    provider_reference TEXT NULL,
    proof_storage_path TEXT NULL,
    recorded_by UUID NULL REFERENCES auth.users(id),
    recorded_at TIMESTAMPTZ NULL,
    confirmed_by UUID NULL REFERENCES auth.users(id),
    confirmed_at TIMESTAMPTZ NULL,
    failure_reason TEXT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_manual_batch_item_settlement_active
    ON public.manual_payout_batch_items (settlement_id)
    WHERE settlement_id IS NOT NULL AND status NOT IN ('FAILED', 'CANCELLED');

CREATE UNIQUE INDEX IF NOT EXISTS idx_manual_batch_item_refund_active
    ON public.manual_payout_batch_items (refund_request_id)
    WHERE refund_request_id IS NOT NULL AND status NOT IN ('FAILED', 'CANCELLED');

ALTER TABLE public.manual_payout_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manual_payout_batch_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read manual_payout_batches" ON public.manual_payout_batches;
CREATE POLICY "Admins read manual_payout_batches"
    ON public.manual_payout_batches FOR SELECT TO authenticated
    USING (public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Admins read manual_payout_batch_items" ON public.manual_payout_batch_items;
CREATE POLICY "Admins read manual_payout_batch_items"
    ON public.manual_payout_batch_items FOR SELECT TO authenticated
    USING (public.is_admin(auth.uid()));

-- ============================================================================
-- 2. DESTINATION SAFETY: 48-HOUR HOLD & NAME VERIFICATION
-- ============================================================================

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
    PERFORM public.require_admin_aal2();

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

REVOKE ALL ON FUNCTION public.admin_verify_payout_destination_name_secure(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_verify_payout_destination_name_secure(UUID, TEXT, TEXT) TO authenticated, service_role;

-- Enforce 48-hour hold on new/changed payout destinations via BEFORE INSERT OR UPDATE trigger
CREATE OR REPLACE FUNCTION public.enforce_payout_destination_48h_hold()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.changed_at := COALESCE(NEW.changed_at, clock_timestamp());
        NEW.eligible_for_payout_at := GREATEST(
            COALESCE(NEW.eligible_for_payout_at, clock_timestamp() + INTERVAL '48 hours'),
            NEW.changed_at + INTERVAL '48 hours'
        );
    ELSIF TG_OP = 'UPDATE' AND (
        NEW.masked_account_identifier IS DISTINCT FROM OLD.masked_account_identifier
        OR NEW.provider IS DISTINCT FROM OLD.provider
        OR NEW.account_name IS DISTINCT FROM OLD.account_name
    ) THEN
        NEW.changed_at := clock_timestamp();
        NEW.eligible_for_payout_at := clock_timestamp() + INTERVAL '48 hours';
        NEW.name_verification_method := NULL;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_payout_destination_48h_hold ON public.merchant_payout_destinations;
CREATE TRIGGER trg_enforce_payout_destination_48h_hold
    BEFORE INSERT OR UPDATE ON public.merchant_payout_destinations
    FOR EACH ROW EXECUTE FUNCTION public.enforce_payout_destination_48h_hold();

-- ============================================================================
-- 3. MANUAL PAYOUT BATCH WORKFLOW (2 ADMINS ONLY: A1 PREPARE -> A2 APPROVE
--    -> A1 RECORD REF+PROOF -> A2 CONFIRM VIA CANONICAL FINALISERS)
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
        RAISE EXCEPTION '409 Conflict: Payouts are paused due to a reconciliation mismatch. Resolve and unpause first.';
    END IF;

    SELECT COALESCE(max_single_payout_tzs, 2000000), COALESCE(max_daily_payout_tzs, 10000000)
    INTO v_max_single, v_max_daily
    FROM public.platform_operational_settings WHERE id = TRUE;

    -- Daily limit counts BOTH API merchant_payouts AND queued/confirmed manual batch items today
    SELECT
        COALESCE((
            SELECT SUM(amount_tzs) FROM public.merchant_payouts
            WHERE requested_at >= v_day_start AND status NOT IN ('FAILED', 'CANCELLED')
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
                RAISE EXCEPTION '403 Forbidden: Settlement % (TZS %) exceeds single payout limit TZS %.', v_sid, v_set.net_payable_tzs, v_max_single;
            END IF;

            SELECT * INTO v_dest
            FROM public.merchant_payout_destinations
            WHERE restaurant_id = v_set.restaurant_id
              AND is_default = TRUE
              AND verification_status = 'VERIFIED'::public.destination_verification_status_enum
            LIMIT 1;

            IF NOT FOUND THEN
                RAISE EXCEPTION '409 Conflict: Restaurant % has no verified default payout destination.', v_set.restaurant_id;
            END IF;
            IF v_dest.name_verification_method IS NULL THEN
                RAISE EXCEPTION '409 Conflict: Destination % requires name verification before first payout.', v_dest.id;
            END IF;
            IF v_dest.eligible_for_payout_at > clock_timestamp() THEN
                RAISE EXCEPTION '409 Conflict: Destination % is within its 48-hour security hold until %.', v_dest.id, v_dest.eligible_for_payout_at;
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
                RAISE EXCEPTION '403 Forbidden: Refund % (TZS %) exceeds single payout limit.', v_rid, v_ref_amt;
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
        RAISE EXCEPTION '403 Forbidden: Daily payout limit exceeded (used %, batch %, limit %).',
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
    PERFORM public.require_admin_aal2();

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
    PERFORM public.require_admin_aal2();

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
    PERFORM public.require_admin_aal2();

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
    PERFORM public.require_admin_aal2();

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

-- ============================================================================
-- 4. TWO-ADMIN PAYOUT MODE SWITCH (REQUIRES CONTRACT VERIFIED FOR API)
-- ============================================================================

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
    PERFORM public.require_admin_aal2();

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
    PERFORM public.require_admin_aal2();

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

-- ============================================================================
-- 5. UNIFIED MONEY OUT QUEUE & STATEMENT CSV RECONCILIATION (ONLY OWN REFS PAUSE)
-- ============================================================================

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
       AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role')
       AND NOT public.is_admin(v_uid) THEN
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
            AS r(provider_reference TEXT, amount_tzs BIGINT, narration TEXT)
    LOOP
        -- 1) Try matching confirmed merchant_payouts by provider_reference
        SELECT id, amount_tzs, status::TEXT AS status INTO v_payout
        FROM public.merchant_payouts
        WHERE provider_reference = trim(COALESCE(v_row.provider_reference, ''))
        LIMIT 1;

        IF FOUND THEN
            IF v_payout.amount_tzs = v_row.amount_tzs THEN
                INSERT INTO public.reconciliation_items (run_id, payout_id, provider_reference, internal_amount_tzs, provider_amount_tzs, internal_status, result, notes)
                VALUES (v_run_id, v_payout.id, trim(v_row.provider_reference), v_payout.amount_tzs, v_row.amount_tzs, v_payout.status, 'MATCHED'::public.reconciliation_result_enum, 'Matched merchant payout');
                v_matched := v_matched + 1;
            ELSE
                INSERT INTO public.reconciliation_items (run_id, payout_id, provider_reference, internal_amount_tzs, provider_amount_tzs, internal_status, result, notes)
                VALUES (v_run_id, v_payout.id, trim(v_row.provider_reference), v_payout.amount_tzs, v_row.amount_tzs, v_payout.status, 'AMOUNT_MISMATCH'::public.reconciliation_result_enum, 'Merchant payout amount mismatch');
                v_mismatched := v_mismatched + 1;
            END IF;
            CONTINUE;
        END IF;

        -- 2) Try matching refund_requests by provider_refund_reference
        SELECT id, COALESCE(approved_amount_tzs, requested_amount_tzs) AS amt, status::TEXT AS status INTO v_ref_req
        FROM public.refund_requests
        WHERE provider_refund_reference = trim(COALESCE(v_row.provider_reference, ''))
        LIMIT 1;

        IF FOUND THEN
            IF v_ref_req.amt = v_row.amount_tzs THEN
                INSERT INTO public.reconciliation_items (run_id, provider_reference, internal_amount_tzs, provider_amount_tzs, internal_status, result, notes)
                VALUES (v_run_id, trim(v_row.provider_reference), v_ref_req.amt, v_row.amount_tzs, v_ref_req.status, 'MATCHED'::public.reconciliation_result_enum, 'Matched customer refund');
                v_matched := v_matched + 1;
            ELSE
                INSERT INTO public.reconciliation_items (run_id, provider_reference, internal_amount_tzs, provider_amount_tzs, internal_status, result, notes)
                VALUES (v_run_id, trim(v_row.provider_reference), v_ref_req.amt, v_row.amount_tzs, v_ref_req.status, 'AMOUNT_MISMATCH'::public.reconciliation_result_enum, 'Customer refund amount mismatch');
                v_mismatched := v_mismatched + 1;
            END IF;
            CONTINUE;
        END IF;

        -- 3) Unmatched: only our own reference pattern triggers mismatch/pause; bank fees / unrelated lines are IGNORED_UNRELATED
        v_is_our_ref := (
            COALESCE(v_row.provider_reference, '') ~* '^(MLO-|MANBAT-|DAILY-|SETV2-|PAYOUT-|REF-)'
            OR COALESCE(v_row.narration, '') ~* '(MLOHUB|MANBAT-|SETV2-|DAILY-)'
        );

        IF v_is_our_ref THEN
            INSERT INTO public.reconciliation_items (run_id, provider_reference, internal_amount_tzs, provider_amount_tzs, result, notes)
            VALUES (v_run_id, trim(COALESCE(v_row.provider_reference, '')), 0, v_row.amount_tzs, 'MISSING_INTERNAL'::public.reconciliation_result_enum, 'Unmatched MloHub payout/refund reference');
            v_mismatched := v_mismatched + 1;
        ELSE
            INSERT INTO public.reconciliation_items (run_id, provider_reference, internal_amount_tzs, provider_amount_tzs, result, notes)
            VALUES (v_run_id, trim(COALESCE(v_row.provider_reference, '')), 0, v_row.amount_tzs, 'IGNORED_UNRELATED'::public.reconciliation_result_enum, COALESCE(v_row.narration, 'Unrelated statement line'));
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
    PERFORM public.require_admin_aal2();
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
REVOKE ALL ON FUNCTION public.create_manual_payout_batch_secure(UUID[], UUID[], TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_manual_payout_batch_secure(UUID[], UUID[], TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.approve_manual_payout_batch_secure(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_manual_payout_batch_secure(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.record_manual_payout_reference_secure(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_manual_payout_reference_secure(UUID, TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.confirm_manual_payout_item_secure(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_manual_payout_item_secure(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.mark_manual_payout_item_failed_secure(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_manual_payout_item_failed_secure(UUID, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.request_payout_mode_switch_secure(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_payout_mode_switch_secure(TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.approve_payout_mode_switch_secure(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_payout_mode_switch_secure(UUID, BOOLEAN) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_admin_money_out_queue(TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_money_out_queue(TEXT, INTEGER) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.import_payout_reconciliation_csv_secure(TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.import_payout_reconciliation_csv_secure(TEXT, JSONB) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_unpause_payouts_after_reconciliation_secure(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_unpause_payouts_after_reconciliation_secure(TEXT) TO authenticated, service_role;
