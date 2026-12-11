-- Migration: 20261211000008_safe_payouts_maker_checker_limits_and_daily_settlement.sql
-- Description:
--   Prompt 33 (Part 2 — Maker-Checker, Payout Limits, 24h Cooling, Owner Alerts, 07:00 EAT Daily Settlement):
--   1. Recreate approve_merchant_settlement (from latest): accepts PENDING_APPROVAL/CALCULATED/UNDER_REVIEW,
--      enforces AAL2 + is_admin, records approved_by (maker) and audit_logs.
--   2. Recreate execute_merchant_payout_rpc (from latest): preserves every existing check (AAL2, is_admin,
--      idempotency, APPROVED status, positive amount, verified destination) AND enforces:
--        - Four-eyes maker-checker: auth.uid() <> approved_by ('403: a different admin must release this payout')
--        - Conflict guard: auth.uid() <> destination.created_by AND auth.uid() <> destination.verified_by
--        - 24-hour cooling period after payout destination add/change
--        - Single & daily limits from platform_operational_settings (above limit requires SUPER_ADMIN).
--      Zero bypass settings exist.
--   3. Recreate create_payout_destination_secure (from latest): sets eligible_for_payout_at = now + 24h
--      and enqueues SMS + Push + in-app alert to restaurant OWNERs.
--   4. Add get_payout_limits_admin() & update_payout_limits_secure(...) (AAL2 + audited).
--   5. Add bulk_approve_merchant_settlements_secure & bulk_release_merchant_payouts_secure
--      (every settlement/payout individually passes every check).
--   6. Add run_daily_merchant_settlements_job(p_date) (07:00 EAT / '0 4 * * *' UTC cron):
--      creates exactly one PENDING_APPROVAL settlement per restaurant per day from unsettled ledger payable.

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. RECREATE: public.approve_merchant_settlement (from latest)
-- ----------------------------------------------------------------------------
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
  PERFORM public.require_admin_aal2();

  IF NOT public.is_admin(v_actor) THEN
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

REVOKE ALL ON FUNCTION public.approve_merchant_settlement(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_merchant_settlement(UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. RECREATE: public.execute_merchant_payout_rpc (from latest)
--    Adds four-eyes maker-checker, destination creator/verifier conflict guard,
--    24-hour cooling period, and single/daily payout limits (SUPER_ADMIN above limit).
-- ----------------------------------------------------------------------------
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
  PERFORM public.require_admin_aal2();

  IF NOT public.is_admin(v_actor) THEN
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
    IF NOT public.is_super_admin(v_actor) THEN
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

REVOKE ALL ON FUNCTION public.execute_merchant_payout_rpc(UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.execute_merchant_payout_rpc(UUID, UUID, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. RECREATE: public.create_payout_destination_secure (from latest)
--    Adds 24-hour cooling window + SMS & Push alert to restaurant OWNERs.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_payout_destination_secure(
  p_restaurant_id character varying,
  p_destination_type character varying,
  p_provider character varying,
  p_masked_identifier character varying,
  p_account_name character varying,
  p_raw_identifier text,
  p_is_default boolean DEFAULT false,
  p_created_by uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_is_authorized BOOLEAN := FALSE;
    v_dest_id UUID;
    v_dest_type public.payout_destination_type_enum;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_eligible_at TIMESTAMPTZ := v_now + INTERVAL '24 hours';
    v_owner RECORD;
    v_notif_id VARCHAR(80);
    v_token RECORD;
    v_dedupe TEXT;
    v_title_sw TEXT := 'Namba ya Malipo Imebadilishwa';
    v_title_en TEXT := 'Payout Number Changed';
    v_body_sw TEXT := 'Namba ya kupokea malipo imebadilishwa. Kama si wewe, piga MloHub sasa.';
    v_body_en TEXT := 'Your payout receiving number was changed. If this was not you, call MloHub now.';
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Server-only payout creation'; END IF;
    v_caller_id := p_created_by;
    IF v_caller_id IS NULL THEN RAISE EXCEPTION 'Authenticated creator required'; END IF;
    PERFORM 1 FROM public.restaurants WHERE id = p_restaurant_id FOR UPDATE;

    -- 1. Authorization: service_role, platform admin, or restaurant OWNER / permitted MANAGER
    IF auth.role() = 'service_role' THEN
        v_is_authorized := TRUE;
    ELSIF public.is_admin(v_caller_id) THEN
        v_is_authorized := TRUE;
    ELSE
        SELECT EXISTS (
            SELECT 1 FROM public.restaurant_members
            WHERE restaurant_id = p_restaurant_id
              AND user_id = v_caller_id
              AND is_active = TRUE
              AND (
                  role = 'OWNER'
                  OR (role = 'MANAGER' AND (
                      'ALL' = ANY(permissions)
                      OR 'FINANCE' = ANY(permissions)
                      OR 'MANAGE_FINANCE' = ANY(permissions)
                  ))
              )
        ) INTO v_is_authorized;
    END IF;

    IF NOT v_is_authorized THEN
        RAISE EXCEPTION '403 Forbidden: Caller lacks permissions to manage payout destinations for restaurant "%"', p_restaurant_id;
    END IF;

    -- 2. Input validation
    IF p_raw_identifier IS NULL OR length(trim(p_raw_identifier)) = 0 THEN
        RAISE EXCEPTION '400 Bad Request: Account identifier cannot be empty';
    END IF;
    IF p_account_name IS NULL OR length(trim(p_account_name)) = 0 THEN
        RAISE EXCEPTION '400 Bad Request: Account name cannot be empty';
    END IF;
    IF p_masked_identifier IS NULL OR length(trim(p_masked_identifier)) = 0 THEN
        RAISE EXCEPTION '400 Bad Request: Masked account identifier cannot be empty';
    END IF;

    v_dest_type := (CASE WHEN p_destination_type='BANK_ACCOUNT' THEN 'BANK' ELSE p_destination_type END)::public.payout_destination_type_enum;

    -- 3. If setting as default, unset existing default destinations for this restaurant
    IF p_is_default THEN
        UPDATE public.merchant_payout_destinations
        SET is_default = FALSE
        WHERE restaurant_id = p_restaurant_id;
    END IF;

    -- 4. Insert public metadata row with mandatory 24-hour cooling window
    INSERT INTO public.merchant_payout_destinations (
        restaurant_id,
        destination_type,
        provider,
        masked_account_identifier,
        account_name,
        verification_status,
        is_default,
        created_by,
        changed_at,
        eligible_for_payout_at
    ) VALUES (
        p_restaurant_id,
        v_dest_type,
        p_provider,
        p_masked_identifier,
        p_account_name,
        'PENDING_VERIFICATION'::public.destination_verification_status_enum,
        p_is_default,
        v_caller_id,
        v_now,
        v_eligible_at
    )
    RETURNING id INTO v_dest_id;

    -- 5. Insert private secret row inside the SAME transaction
    INSERT INTO public.merchant_payout_destination_secrets (
        destination_id,
        encrypted_account_reference
    ) VALUES (
        v_dest_id,
        public.encrypt_merchant_payout_reference(trim(p_raw_identifier))
    );

    -- 6. Alert restaurant OWNER(s) via SMS + Push + in-app notification
    v_dedupe := 'payout_dest_changed:' || v_dest_id::TEXT;

    PERFORM public.emit_notification_event(
        p_event_type := 'SECURITY_DEVICE_LINKED'::public.notification_event_type_enum,
        p_aggregate_type := 'PAYOUT_DESTINATION',
        p_aggregate_id := v_dest_id::TEXT,
        p_payload := jsonb_build_object(
            'restaurant_id', p_restaurant_id,
            'destination_id', v_dest_id,
            'provider', p_provider,
            'masked_identifier', p_masked_identifier,
            'eligible_for_payout_at', v_eligible_at,
            'dedupe_key', v_dedupe
        ),
        p_idempotency_key := v_dedupe,
        p_priority := 'HIGH'::public.notification_priority_enum,
        p_communication_class := 'TRANSACTIONAL'::public.communication_class_enum
    );

    FOR v_owner IN
        SELECT DISTINCT
            rm.user_id,
            CASE WHEN lower(COALESCE(p.language, 'sw')) = 'en' THEN 'en' ELSE 'sw' END AS lang,
            COALESCE(public.normalize_tz_phone(p.phone), p.phone) AS phone
        FROM public.restaurant_members rm
        JOIN public.profiles p ON p.id = rm.user_id
        WHERE rm.restaurant_id = p_restaurant_id
          AND rm.is_active = TRUE
          AND rm.role = 'OWNER'::public.restaurant_member_role_enum
    LOOP
        INSERT INTO public.notifications (
            user_id, type, category, title_en, title_sw, message_en, message_sw,
            action_type, data, communication_class, priority, locale, dedupe_key
        ) VALUES (
            v_owner.user_id, 'SECURITY_DEVICE_LINKED', 'PAYMENT'::public.notification_category_enum,
            v_title_en, v_title_sw, v_body_en, v_body_sw,
            'OPEN_RESTAURANT_EARNINGS', jsonb_build_object('restaurant_id', p_restaurant_id, 'destination_id', v_dest_id, 'eligible_for_payout_at', v_eligible_at),
            'TRANSACTIONAL'::public.communication_class_enum, 'HIGH'::public.notification_priority_enum,
            v_owner.lang, v_dedupe
        )
        ON CONFLICT (user_id, dedupe_key) DO NOTHING
        RETURNING id INTO v_notif_id;

        IF v_notif_id IS NOT NULL THEN
            IF v_owner.phone IS NOT NULL AND trim(v_owner.phone) <> '' THEN
                INSERT INTO public.notification_deliveries (
                    notification_id, user_id, channel, recipient_address, provider, status,
                    idempotency_key, locale, rendered_title, rendered_body
                ) VALUES (
                    v_notif_id, v_owner.user_id, 'SMS'::public.notification_channel_enum,
                    v_owner.phone, 'BEEM_NEXTSMS', 'PENDING'::public.notification_delivery_status_enum,
                    v_dedupe || ':sms:' || v_owner.user_id, v_owner.lang,
                    CASE WHEN v_owner.lang = 'en' THEN v_title_en ELSE v_title_sw END,
                    CASE WHEN v_owner.lang = 'en' THEN v_body_en ELSE v_body_sw END
                )
                ON CONFLICT (idempotency_key) DO NOTHING;
            END IF;

            FOR v_token IN
                SELECT id, expo_token FROM public.push_tokens
                WHERE user_id = v_owner.user_id AND revoked_at IS NULL AND expo_token IS NOT NULL AND trim(expo_token) <> ''
            LOOP
                INSERT INTO public.notification_deliveries (
                    notification_id, user_id, channel, recipient_address, provider, status,
                    idempotency_key, locale, rendered_title, rendered_body
                ) VALUES (
                    v_notif_id, v_owner.user_id, 'PUSH'::public.notification_channel_enum,
                    v_token.expo_token, 'EXPO_PUSH', 'PENDING'::public.notification_delivery_status_enum,
                    v_dedupe || ':push:' || v_token.id, v_owner.lang,
                    CASE WHEN v_owner.lang = 'en' THEN v_title_en ELSE v_title_sw END,
                    CASE WHEN v_owner.lang = 'en' THEN v_body_en ELSE v_body_sw END
                )
                ON CONFLICT (idempotency_key) DO NOTHING;
            END LOOP;
        END IF;
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'destination_id', v_dest_id,
        'masked_identifier', p_masked_identifier,
        'eligible_for_payout_at', v_eligible_at
    );
END;
$$;

REVOKE ALL ON FUNCTION public.create_payout_destination_secure(VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, TEXT, BOOLEAN, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_payout_destination_secure(VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, TEXT, BOOLEAN, UUID) TO service_role;

-- ----------------------------------------------------------------------------
-- 4. PAYOUT LIMITS IN PLATFORM SETTINGS (READ & AAL2-AUDITED UPDATE)
-- ----------------------------------------------------------------------------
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
       AND NOT public.is_admin(auth.uid()) THEN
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

REVOKE ALL ON FUNCTION public.get_payout_limits_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_payout_limits_admin() TO authenticated, service_role;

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
    PERFORM public.require_admin_aal2();
    IF NOT public.is_admin(v_actor) THEN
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

REVOKE ALL ON FUNCTION public.update_payout_limits_secure(BIGINT, BIGINT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_payout_limits_secure(BIGINT, BIGINT, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. BULK APPROVE & BULK RELEASE (EVERY ITEM PASSES EVERY INDIVIDUAL CHECK)
-- ----------------------------------------------------------------------------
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
    PERFORM public.require_admin_aal2();
    IF NOT public.is_admin(auth.uid()) THEN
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

REVOKE ALL ON FUNCTION public.bulk_approve_merchant_settlements_secure(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_approve_merchant_settlements_secure(UUID[]) TO authenticated, service_role;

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
    PERFORM public.require_admin_aal2();
    IF NOT public.is_admin(auth.uid()) THEN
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

REVOKE ALL ON FUNCTION public.bulk_release_merchant_payouts_secure(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_release_merchant_payouts_secure(UUID[]) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 6. DAILY SETTLEMENT JOB (07:00 EAT / '0 4 * * *' UTC)
--    Creates exactly 1 PENDING_APPROVAL settlement per restaurant per day
--    for yesterday's unsettled ledger payable (after refunds).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.run_daily_merchant_settlements_job(
    p_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_date DATE := COALESCE(p_date, ((clock_timestamp() AT TIME ZONE 'Africa/Dar_es_Salaam')::DATE - 1));
    v_period_start TIMESTAMPTZ := (v_date::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_period_end TIMESTAMPTZ := ((v_date + 1)::timestamp AT TIME ZONE 'Africa/Dar_es_Salaam');
    v_rest RECORD;
    v_entry RECORD;
    v_settlement_id UUID;
    v_ref VARCHAR(100);
    v_gross BIGINT;
    v_refunds BIGINT;
    v_net BIGINT;
    v_item_count INTEGER;
    v_created INTEGER := 0;
    v_skipped INTEGER := 0;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role'
       AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
        RAISE EXCEPTION '403 Forbidden: Service role required for daily settlement cron.';
    END IF;

    FOR v_rest IN
        SELECT DISTINCT fle.restaurant_id
        FROM public.financial_ledger_entries fle
        WHERE fle.restaurant_id IS NOT NULL
          AND fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
          AND fle.occurred_at >= v_period_start
          AND fle.occurred_at < v_period_end
          AND NOT EXISTS (
              SELECT 1 FROM public.merchant_settlement_items msi
              WHERE msi.ledger_entry_id = fle.id
          )
    LOOP
        PERFORM pg_advisory_xact_lock(hashtext('daily_settlement:' || v_rest.restaurant_id || ':' || v_date::TEXT));

        -- Strict idempotency: at most 1 daily settlement per restaurant per day
        IF EXISTS (
            SELECT 1 FROM public.merchant_settlements
            WHERE restaurant_id = v_rest.restaurant_id
              AND settlement_date = v_date
        ) THEN
            v_skipped := v_skipped + 1;
            CONTINUE;
        END IF;

        v_gross := 0;
        v_refunds := 0;
        v_net := 0;
        v_item_count := 0;

        -- Compute net payable from unsettled ledger rows for v_date (excluding open disputes & uncompleted ORDER rows)
        SELECT
            COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.direction = 'CREDIT'), 0)::BIGINT,
            COALESCE(SUM(fle.amount_tzs) FILTER (WHERE fle.direction = 'DEBIT'), 0)::BIGINT,
            COUNT(*)::INTEGER
        INTO v_gross, v_refunds, v_item_count
        FROM public.financial_ledger_entries fle
        WHERE fle.restaurant_id = v_rest.restaurant_id
          AND fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
          AND fle.entry_type <> 'SETTLEMENT_PAYOUT'::public.financial_entry_type_enum
          AND fle.occurred_at >= v_period_start
          AND fle.occurred_at < v_period_end
          AND NOT EXISTS (
              SELECT 1 FROM public.merchant_settlement_items msi WHERE msi.ledger_entry_id = fle.id
          )
          AND NOT EXISTS (
              SELECT 1 FROM public.financial_disputes fd
              WHERE fd.restaurant_id = v_rest.restaurant_id
                AND (fd.payment_id = fle.payment_id OR (fd.entity_id = fle.entity_id AND fd.entity_type = fle.entity_type))
                AND fd.status IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW')
          )
          AND (
              fle.entity_type <> 'ORDER' OR EXISTS (
                  SELECT 1 FROM public.orders o WHERE o.id = fle.entity_id AND o.status = 'COMPLETED'
              )
          );

        v_net := v_gross - v_refunds;
        IF v_item_count = 0 OR v_net <= 0 THEN
            v_skipped := v_skipped + 1;
            CONTINUE;
        END IF;

        v_ref := 'DAILY-' || TO_CHAR(v_date, 'YYYYMMDD') || '-' || UPPER(SUBSTRING(v_rest.restaurant_id FROM 1 FOR 12)) || '-' || SUBSTRING(gen_random_uuid()::text FROM 1 FOR 4);

        INSERT INTO public.merchant_settlements (
            restaurant_id, period_start, period_end, settlement_date, expected_payout_date,
            currency, gross_sales_tzs, platform_fees_tzs, refund_adjustments_tzs,
            dispute_adjustments_tzs, other_adjustments_tzs, net_payable_tzs,
            status, reference
        ) VALUES (
            v_rest.restaurant_id, v_period_start, v_period_end, v_date, (v_date + 1),
            'TZS', v_gross, 0, v_refunds,
            0, 0, v_net,
            'PENDING_APPROVAL'::public.merchant_settlement_status_enum, v_ref
        )
        RETURNING id INTO v_settlement_id;

        FOR v_entry IN
            SELECT fle.*
            FROM public.financial_ledger_entries fle
            WHERE fle.restaurant_id = v_rest.restaurant_id
              AND fle.account_type = 'RESTAURANT_PAYABLE'::public.financial_account_type_enum
              AND fle.entry_type <> 'SETTLEMENT_PAYOUT'::public.financial_entry_type_enum
              AND fle.occurred_at >= v_period_start
              AND fle.occurred_at < v_period_end
              AND NOT EXISTS (
                  SELECT 1 FROM public.merchant_settlement_items msi WHERE msi.ledger_entry_id = fle.id
              )
              AND NOT EXISTS (
                  SELECT 1 FROM public.financial_disputes fd
                  WHERE fd.restaurant_id = v_rest.restaurant_id
                    AND (fd.payment_id = fle.payment_id OR (fd.entity_id = fle.entity_id AND fd.entity_type = fle.entity_type))
                    AND fd.status IN ('OPEN', 'EVIDENCE_REQUIRED', 'UNDER_REVIEW')
              )
              AND (
                  fle.entity_type <> 'ORDER' OR EXISTS (
                      SELECT 1 FROM public.orders o WHERE o.id = fle.entity_id AND o.status = 'COMPLETED'
                  )
              )
            ORDER BY fle.occurred_at ASC
        LOOP
            INSERT INTO public.merchant_settlement_items (
                settlement_id, ledger_entry_id, order_id, payment_id,
                entry_type, gross_tzs, fee_tzs, adjustment_tzs, net_tzs
            ) VALUES (
                v_settlement_id, v_entry.id,
                CASE WHEN v_entry.entity_type = 'ORDER' THEN v_entry.entity_id ELSE NULL END,
                v_entry.payment_id,
                v_entry.entry_type,
                CASE WHEN v_entry.direction = 'CREDIT' THEN v_entry.amount_tzs ELSE 0 END,
                0,
                CASE WHEN v_entry.direction = 'DEBIT' THEN -v_entry.amount_tzs ELSE 0 END,
                CASE WHEN v_entry.direction = 'CREDIT' THEN v_entry.amount_tzs ELSE -v_entry.amount_tzs END
            );
        END LOOP;

        v_created := v_created + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'settlement_date', v_date,
        'created_count', v_created,
        'skipped_count', v_skipped
    );
END;
$$;

REVOKE ALL ON FUNCTION public.run_daily_merchant_settlements_job(DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_daily_merchant_settlements_job(DATE) TO service_role;

-- Schedule at 07:00 EAT ('0 4 * * *' UTC) safely
DO $$
DECLARE
    v_job_id BIGINT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        SELECT jobid INTO v_job_id FROM cron.job WHERE jobname = 'mlohub_daily_merchant_settlements_0700_eat';
        IF v_job_id IS NOT NULL THEN
            PERFORM cron.unschedule(v_job_id);
        END IF;
        PERFORM cron.schedule(
            'mlohub_daily_merchant_settlements_0700_eat',
            '0 4 * * *',
            $cron$SELECT public.run_daily_merchant_settlements_job();$cron$
        );
    END IF;
END;
$$;

COMMIT;
