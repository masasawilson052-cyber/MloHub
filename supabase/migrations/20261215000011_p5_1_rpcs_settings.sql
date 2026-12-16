-- ============================================================================
-- P5-1: Platform Settings Admin RPCs (settings.edit)
-- ============================================================================

-- Source: 20261121000003_database_fee_engine.sql -> permission: settings.edit
CREATE OR REPLACE FUNCTION public.update_platform_fee_rules_secure(
    p_service_fee_bps INTEGER,
    p_service_fee_min_tzs INTEGER,
    p_service_fee_max_tzs INTEGER,
    p_delivery_min_order_tzs INTEGER,
    p_commission_bps_delivery INTEGER,
    p_commission_bps_takeaway INTEGER,
    p_commission_bps_dine_in INTEGER,
    p_new_restaurant_free_days INTEGER,
    p_change_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_old RECORD;
    v_new RECORD;
BEGIN
    PERFORM public.require_admin_permission_aal2('settings.edit');

    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required.';
    END IF;

    IF NOT public.has_admin_permission('settings.edit') THEN
        RAISE EXCEPTION '403 Forbidden: SUPER_ADMIN role required to modify platform financial fee rules.';
    END IF;

    IF length(trim(COALESCE(p_change_reason, ''))) < 4 THEN
        RAISE EXCEPTION '400 Bad Request: A descriptive change reason (minimum 4 characters) is required.';
    END IF;

    -- Validate ranges
    IF p_service_fee_bps < 0 OR p_service_fee_bps > 10000 OR
       p_service_fee_min_tzs < 0 OR
       p_service_fee_max_tzs < p_service_fee_min_tzs OR
       p_delivery_min_order_tzs < 0 OR
       p_commission_bps_delivery < 0 OR p_commission_bps_delivery > 10000 OR
       p_commission_bps_takeaway < 0 OR p_commission_bps_takeaway > 10000 OR
       p_commission_bps_dine_in < 0 OR p_commission_bps_dine_in > 10000 OR
       p_new_restaurant_free_days < 0
    THEN
        RAISE EXCEPTION '400 Bad Request: Fee parameters out of operational bounds.';
    END IF;

    -- Lock singleton row
    SELECT * INTO v_old
    FROM public.platform_financial_settings
    WHERE id = TRUE
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '500 Internal Error: Platform financial settings singleton row not found.';
    END IF;

    -- Update singleton settings
    UPDATE public.platform_financial_settings
    SET
        service_fee_bps = p_service_fee_bps,
        service_fee_min_tzs = p_service_fee_min_tzs,
        service_fee_max_tzs = p_service_fee_max_tzs,
        delivery_min_order_tzs = p_delivery_min_order_tzs,
        commission_bps_delivery = p_commission_bps_delivery,
        commission_bps_takeaway = p_commission_bps_takeaway,
        commission_bps_dine_in = p_commission_bps_dine_in,
        new_restaurant_free_days = p_new_restaurant_free_days,
        updated_by = v_actor,
        updated_at = clock_timestamp(),
        change_reason = p_change_reason
    WHERE id = TRUE
    RETURNING * INTO v_new;

    -- Atomic audit log entry
    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::text,
        COALESCE((SELECT full_name FROM public.profiles WHERE id = v_actor), 'Super Admin'),
        'UPDATE_PLATFORM_FEE_RULES',
        'PLATFORM_SETTINGS',
        'FINANCIAL_FEES',
        jsonb_build_object(
            'previous', jsonb_build_object(
                'service_fee_bps', v_old.service_fee_bps,
                'service_fee_min_tzs', v_old.service_fee_min_tzs,
                'service_fee_max_tzs', v_old.service_fee_max_tzs,
                'delivery_min_order_tzs', v_old.delivery_min_order_tzs,
                'commission_bps_delivery', v_old.commission_bps_delivery,
                'commission_bps_takeaway', v_old.commission_bps_takeaway,
                'commission_bps_dine_in', v_old.commission_bps_dine_in,
                'new_restaurant_free_days', v_old.new_restaurant_free_days
            ),
            'new', jsonb_build_object(
                'service_fee_bps', p_service_fee_bps,
                'service_fee_min_tzs', p_service_fee_min_tzs,
                'service_fee_max_tzs', p_service_fee_max_tzs,
                'delivery_min_order_tzs', p_delivery_min_order_tzs,
                'commission_bps_delivery', p_commission_bps_delivery,
                'commission_bps_takeaway', p_commission_bps_takeaway,
                'commission_bps_dine_in', p_commission_bps_dine_in,
                'new_restaurant_free_days', p_new_restaurant_free_days
            ),
            'change_reason', p_change_reason
        ),
        clock_timestamp()
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'service_fee_bps', v_new.service_fee_bps,
        'service_fee_min_tzs', v_new.service_fee_min_tzs,
        'service_fee_max_tzs', v_new.service_fee_max_tzs,
        'delivery_min_order_tzs', v_new.delivery_min_order_tzs,
        'commission_bps_delivery', v_new.commission_bps_delivery,
        'commission_bps_takeaway', v_new.commission_bps_takeaway,
        'commission_bps_dine_in', v_new.commission_bps_dine_in,
        'new_restaurant_free_days', v_new.new_restaurant_free_days,
        'updated_at', v_new.updated_at
    );
END;
$$;

-- Source: 20260927000400_admin_aal2_complete_hardening.sql -> permission: settings.edit
CREATE OR REPLACE FUNCTION public.update_platform_financial_settings_secure(
    p_service_fee_tzs INTEGER,
    p_minimum_order_tzs INTEGER,
    p_default_commission_bps INTEGER,
    p_change_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_old RECORD;
    v_new RECORD;
BEGIN
    PERFORM public.require_admin_permission_aal2('settings.edit');

    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required.';
    END IF;

    -- Strict authorization: SUPER_ADMIN platform role required for financial policy mutations
    IF NOT public.has_admin_permission('settings.edit') THEN
        RAISE EXCEPTION '403 Forbidden: SUPER_ADMIN role required to modify platform financial settings.';
    END IF;

    IF length(trim(COALESCE(p_change_reason, ''))) < 4 THEN
        RAISE EXCEPTION '400 Bad Request: A descriptive change reason (minimum 4 characters) is required.';
    END IF;

    IF p_service_fee_tzs < 0 OR p_minimum_order_tzs < 0 OR p_default_commission_bps < 0 OR p_default_commission_bps > 10000 THEN
        RAISE EXCEPTION '400 Bad Request: Financial parameters out of valid operational range.';
    END IF;

    -- Lock singleton row
    SELECT * INTO v_old
    FROM public.platform_financial_settings
    WHERE id = TRUE
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '500 Internal Error: Platform financial settings singleton row not found.';
    END IF;

    -- Record in history
    INSERT INTO public.platform_financial_settings_history (
        previous_service_fee_tzs, new_service_fee_tzs,
        previous_minimum_order_tzs, new_minimum_order_tzs,
        previous_commission_bps, new_commission_bps,
        changed_by, change_reason, changed_at
    ) VALUES (
        v_old.customer_service_fee_tzs, p_service_fee_tzs,
        v_old.minimum_order_value_tzs, p_minimum_order_tzs,
        v_old.default_commission_basis_points, p_default_commission_bps,
        v_actor, p_change_reason, clock_timestamp()
    );

    -- Update singleton settings
    UPDATE public.platform_financial_settings
    SET
        customer_service_fee_tzs = p_service_fee_tzs,
        minimum_order_value_tzs = p_minimum_order_tzs,
        default_commission_basis_points = p_default_commission_bps,
        updated_by = v_actor,
        updated_at = clock_timestamp(),
        change_reason = p_change_reason
    WHERE id = TRUE
    RETURNING * INTO v_new;

    -- Atomic audit log insertion (same transaction)
    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::text,
        COALESCE((SELECT full_name FROM public.profiles WHERE id = v_actor), 'Super Admin'),
        'UPDATE_PLATFORM_FINANCIAL_SETTINGS',
        'PLATFORM_SETTINGS',
        'FINANCIAL',
        jsonb_build_object(
            'previous_service_fee_tzs', v_old.customer_service_fee_tzs,
            'new_service_fee_tzs', p_service_fee_tzs,
            'previous_minimum_order_tzs', v_old.minimum_order_value_tzs,
            'new_minimum_order_tzs', p_minimum_order_tzs,
            'previous_commission_bps', v_old.default_commission_basis_points,
            'new_commission_bps', p_default_commission_bps,
            'change_reason', p_change_reason
        ),
        clock_timestamp()
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'currency', v_new.currency,
        'customer_service_fee_tzs', v_new.customer_service_fee_tzs,
        'minimum_order_value_tzs', v_new.minimum_order_value_tzs,
        'default_commission_basis_points', v_new.default_commission_basis_points,
        'updated_at', v_new.updated_at
    );
END;
$$;

-- Source: 20260927000400_admin_aal2_complete_hardening.sql -> permission: settings.edit
CREATE OR REPLACE FUNCTION public.update_platform_operational_settings_secure(
    p_fresh_days INTEGER,
    p_recent_days INTEGER,
    p_stale_days INTEGER,
    p_support_phone TEXT,
    p_support_email TEXT,
    p_support_hours TEXT,
    p_maintenance_mode BOOLEAN,
    p_restaurant_applications_enabled BOOLEAN,
    p_customer_registration_enabled BOOLEAN,
    p_change_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_old RECORD;
    v_new RECORD;
BEGIN
    PERFORM public.require_admin_permission_aal2('settings.edit');

    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Valid authentication required.';
    END IF;

    IF NOT public.has_admin_permission('settings.edit') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator credentials required.';
    END IF;

    IF length(trim(COALESCE(p_change_reason, ''))) < 4 THEN
        RAISE EXCEPTION '400 Bad Request: A descriptive change reason (minimum 4 characters) is required.';
    END IF;

    IF p_fresh_days <= 0 OR p_recent_days <= p_fresh_days OR p_stale_days <= p_recent_days THEN
        RAISE EXCEPTION '400 Bad Request: Freshness thresholds must satisfy: 0 < fresh < recent < stale.';
    END IF;

    SELECT * INTO v_old
    FROM public.platform_operational_settings
    WHERE id = TRUE
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '500 Internal Error: Platform operational settings singleton row not found.';
    END IF;

    UPDATE public.platform_operational_settings
    SET
        fresh_days = p_fresh_days,
        recent_days = p_recent_days,
        stale_days = p_stale_days,
        support_phone = trim(p_support_phone),
        support_email = trim(p_support_email),
        support_hours = trim(p_support_hours),
        maintenance_mode = p_maintenance_mode,
        restaurant_applications_enabled = p_restaurant_applications_enabled,
        customer_registration_enabled = p_customer_registration_enabled,
        updated_by = v_actor,
        updated_at = clock_timestamp(),
        change_reason = p_change_reason
    WHERE id = TRUE
    RETURNING * INTO v_new;

    -- Atomic audit log insertion
    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::text,
        COALESCE((SELECT full_name FROM public.profiles WHERE id = v_actor), 'Admin'),
        'UPDATE_PLATFORM_OPERATIONAL_SETTINGS',
        'PLATFORM_SETTINGS',
        'OPERATIONAL',
        jsonb_build_object(
            'fresh_days', p_fresh_days,
            'recent_days', p_recent_days,
            'stale_days', p_stale_days,
            'maintenance_mode', p_maintenance_mode,
            'restaurant_applications_enabled', p_restaurant_applications_enabled,
            'customer_registration_enabled', p_customer_registration_enabled,
            'change_reason', p_change_reason
        ),
        clock_timestamp()
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'fresh_days', v_new.fresh_days,
        'recent_days', v_new.recent_days,
        'stale_days', v_new.stale_days,
        'support_phone', v_new.support_phone,
        'support_email', v_new.support_email,
        'support_hours', v_new.support_hours,
        'maintenance_mode', v_new.maintenance_mode,
        'restaurant_applications_enabled', v_new.restaurant_applications_enabled,
        'customer_registration_enabled', v_new.customer_registration_enabled,
        'updated_at', v_new.updated_at
    );
END;
$$;

-- Source: 20261214000007_p4_2_cash_on_delivery.sql -> permission: settings.edit
CREATE OR REPLACE FUNCTION public.update_platform_cash_settings_secure(
    p_cash_enabled BOOLEAN DEFAULT NULL,
    p_cash_service_fee_enabled BOOLEAN DEFAULT NULL,
    p_auto_eligible_min_orders INTEGER DEFAULT NULL,
    p_max_order_tzs BIGINT DEFAULT NULL,
    p_max_owed_tzs BIGINT DEFAULT NULL,
    p_max_owed_days INTEGER DEFAULT NULL,
    p_reason TEXT DEFAULT 'Admin cash settings update'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_engine TEXT := 'V1';
BEGIN
    PERFORM public.require_admin_permission_aal2('settings.edit');

    IF p_cash_enabled IS TRUE THEN
        SELECT COALESCE(settlement_engine, 'V1') INTO v_engine
        FROM public.platform_financial_settings LIMIT 1;

        IF COALESCE(v_engine, 'V1') <> 'V2' THEN
            RAISE EXCEPTION '400 Bad Request: Cash on delivery requires Settlement v2 so owed commissions can be netted automatically. Switch settlement_engine to V2 first.';
        END IF;
    END IF;

    UPDATE public.platform_operational_settings
    SET cash_enabled = COALESCE(p_cash_enabled, cash_enabled),
        cash_service_fee_enabled = COALESCE(p_cash_service_fee_enabled, cash_service_fee_enabled),
        cash_auto_eligible_min_orders = COALESCE(p_auto_eligible_min_orders, cash_auto_eligible_min_orders),
        cash_max_order_tzs = COALESCE(p_max_order_tzs, cash_max_order_tzs),
        cash_max_owed_tzs = COALESCE(p_max_owed_tzs, cash_max_owed_tzs),
        cash_max_owed_days = COALESCE(p_max_owed_days, cash_max_owed_days),
        updated_by = v_uid,
        updated_at = clock_timestamp(),
        change_reason = COALESCE(NULLIF(trim(p_reason), ''), 'Admin cash settings update')
    WHERE id = TRUE;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        COALESCE(v_uid::TEXT, 'service_role'),
        'UPDATE_PLATFORM_CASH_SETTINGS',
        'PLATFORM_OPERATIONAL_SETTINGS',
        'cash_settings',
        jsonb_build_object(
            'cash_enabled', p_cash_enabled,
            'cash_service_fee_enabled', p_cash_service_fee_enabled,
            'auto_eligible_min_orders', p_auto_eligible_min_orders,
            'max_order_tzs', p_max_order_tzs,
            'max_owed_tzs', p_max_owed_tzs,
            'max_owed_days', p_max_owed_days,
            'reason', p_reason
        )
    );

    RETURN jsonb_build_object('success', TRUE);
END;
$$;

-- Source: 20261211000011_pwa_web_push_and_support_tickets.sql -> permission: settings.edit
CREATE OR REPLACE FUNCTION public.update_support_contact_secure(
    p_support_phone    TEXT,
    p_support_whatsapp TEXT,
    p_reason           TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_actor_name TEXT := 'Admin';
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION '401 Unauthorized: Authentication required.';
    END IF;
    PERFORM public.require_admin_permission_aal2('settings.edit');
    IF NOT public.has_admin_permission('settings.edit') THEN
        RAISE EXCEPTION '403 Forbidden: Administrator authorization required.';
    END IF;
    IF length(trim(COALESCE(p_reason, ''))) < 4 THEN
        RAISE EXCEPTION '400 Bad Request: Reason required (minimum 4 characters).';
    END IF;

    SELECT COALESCE(NULLIF(trim(full_name), ''), NULLIF(trim(email), ''), 'Admin')
    INTO v_actor_name
    FROM public.profiles
    WHERE id = v_actor;

    UPDATE public.platform_operational_settings
    SET support_phone = trim(COALESCE(p_support_phone, '')),
        support_whatsapp = trim(COALESCE(p_support_whatsapp, '')),
        updated_by = v_actor,
        updated_at = v_now,
        change_reason = trim(p_reason)
    WHERE id = TRUE;

    INSERT INTO public.audit_logs (
        admin_user_id, admin_name, action, target_type, target_id, details, created_at
    ) VALUES (
        v_actor::TEXT,
        v_actor_name,
        'SUPPORT_CONTACT_UPDATED',
        'PLATFORM_SETTINGS',
        'support_contact',
        jsonb_build_object(
            'support_phone', trim(COALESCE(p_support_phone, '')),
            'support_whatsapp', trim(COALESCE(p_support_whatsapp, '')),
            'reason', trim(p_reason)
        ),
        v_now
    );

    RETURN jsonb_build_object('success', TRUE, 'switches', public.get_public_platform_switches());
END;
$$;

-- Source: 20261213000016_p3_6_printing_and_fast_signup.sql -> permission: settings.edit
CREATE OR REPLACE FUNCTION public.update_document_requirement_config_secure(
    p_document_type  VARCHAR(60),
    p_required_stage VARCHAR(30)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_admin UUID := auth.uid();
    v_old_stage VARCHAR(30);
BEGIN
    IF v_admin IS NULL OR NOT public.has_admin_permission('settings.edit') THEN
        RAISE EXCEPTION '403 Forbidden: Admin privileges required.';
    END IF;
    PERFORM public.require_admin_permission_aal2('settings.edit');

    IF p_required_stage NOT IN ('SUBMIT', 'GO_LIVE', 'FIRST_PAYOUT', 'OPTIONAL') THEN
        RAISE EXCEPTION '400 Bad Request: Invalid required_stage %.', p_required_stage;
    END IF;

    SELECT required_stage INTO v_old_stage
    FROM public.document_requirement_configs
    WHERE document_type = p_document_type;

    IF NOT FOUND THEN
        RAISE EXCEPTION '404 Not Found: Document type % not configured.', p_document_type;
    END IF;

    UPDATE public.document_requirement_configs
    SET required_stage = p_required_stage,
        updated_by = v_admin,
        updated_at = clock_timestamp()
    WHERE document_type = p_document_type;

    INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
    VALUES (
        v_admin, 'DOCUMENT_REQUIREMENT_CONFIG_UPDATED', 'DOCUMENT_CONFIG', p_document_type,
        jsonb_build_object('old_stage', v_old_stage, 'new_stage', p_required_stage)
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'document_type', p_document_type,
        'old_stage', v_old_stage,
        'new_stage', p_required_stage
    );
END;
$$;
