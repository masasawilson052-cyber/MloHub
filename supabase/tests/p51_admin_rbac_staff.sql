\set ON_ERROR_STOP on
BEGIN;

-- ============================================================================
-- P5-1 SQL Test Pack: Role-Based Admin Permissions, RLS Direct-SELECT Isolation,
--                     Staff Management Guards & Audit/Notification Verification
--
-- Authoritative Enum & CHECK Constraint Reference (Rule I):
--   user_role_enum                     : CUSTOMER, RESTAURANT_OWNER, RESTAURANT_STAFF, ADMIN,
--                                        SUPER_ADMIN, FINANCE, OPERATIONS, SUPPORT, MODERATOR,
--                                        ONBOARDING, VIEWER
--   order_status_enum                  : PENDING, ACCEPTED, PREPARING, READY, OUT_FOR_DELIVERY, COMPLETED, CANCELLED
--   payment_status_enum                : PENDING, SUCCESS, FAILED, CANCELLED, REFUNDED, EXPIRED, PENDING_CASH
--   payment_method_enum                : M_PESA, AIRTEL_MONEY, MIXX_BY_YAS, HALOPESA, CARD, CASH, CRDB, NMB
--   restaurant_applications.status     : CHECK (status IN ('DRAFT','PENDING','SUBMITTED','UNDER_REVIEW','CHANGES_REQUESTED','APPROVED','REJECTED'))
--   restaurant_branches.operational_mode: branch_operational_mode_enum ('OPEN','BUSY','PAUSED','CLOSED')
--   profiles.status                    : 'ACTIVE', 'SUSPENDED', 'INACTIVE'
-- ============================================================================

CREATE TEMP TABLE _p51_results (
    grp    INTEGER NOT NULL,
    name   TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    detail TEXT NULL
) ON COMMIT DROP;

DO $$
DECLARE
    v_super_1    UUID := '11111111-5100-5100-8500-000000000001';
    v_ops        UUID := '11111111-5100-5100-8500-000000000002';
    v_support    UUID := '11111111-5100-5100-8500-000000000003';
    v_finance    UUID := '11111111-5100-5100-8500-000000000004';
    v_moderator  UUID := '11111111-5100-5100-8500-000000000005';
    v_onboarding UUID := '11111111-5100-5100-8500-000000000006';
    v_viewer     UUID := '11111111-5100-5100-8500-000000000007';
    v_cust       UUID := '11111111-5100-5100-8500-000000000008';
    v_owner      UUID := '11111111-5100-5100-8500-000000000009';
    v_staff_mgr  UUID := '11111111-5100-5100-8500-000000000010';
    v_super_2    UUID := '11111111-5100-5100-8500-000000000011';

    v_rest       VARCHAR(80) := 'rest_p51_alpha';
    v_branch     UUID := '22222222-5100-5100-8500-000000000001';
    v_app_id     VARCHAR(80) := 'app_p51_001';
    v_ord_id     VARCHAR(80) := 'ord_p51_001';
    v_pay_id     VARCHAR(80) := 'pay_p51_001';

    v_blocked    BOOLEAN;
    v_res        JSONB;
    v_cnt        INTEGER;
    v_rec        RECORD;
    v_failed     INTEGER := 0;
BEGIN
    -- ========================================================================
    -- 0. Deterministic Fixtures (Rule H & N)
    -- ========================================================================
    BEGIN
        -- Demote any pre-existing SUPER_ADMIN rows inside this rolled-back test transaction
        -- so last-SUPER_ADMIN protection is tested deterministically.
        UPDATE public.profiles
        SET role = 'CUSTOMER'::public.user_role_enum,
            roles = ARRAY['CUSTOMER'::public.user_role_enum]
        WHERE role = 'SUPER_ADMIN'::public.user_role_enum
           OR 'SUPER_ADMIN'::public.user_role_enum = ANY(roles);

        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        VALUES
            (v_super_1,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sa1@p51.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P51 Super 1","phone":"+255712510001"}'::jsonb),
            (v_ops,        '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ops@p51.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P51 Ops","phone":"+255712510002"}'::jsonb),
            (v_support,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sup@p51.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P51 Support","phone":"+255712510003"}'::jsonb),
            (v_finance,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fin@p51.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P51 Finance","phone":"+255712510004"}'::jsonb),
            (v_moderator,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mod@p51.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P51 Mod","phone":"+255712510005"}'::jsonb),
            (v_onboarding, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'onb@p51.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P51 Onboard","phone":"+255712510006"}'::jsonb),
            (v_viewer,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'view@p51.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P51 Viewer","phone":"+255712510007"}'::jsonb),
            (v_cust,       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust@p51.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P51 Cust","phone":"+255712510008"}'::jsonb),
            (v_owner,      '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@p51.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P51 Owner","phone":"+255712510009"}'::jsonb),
            (v_staff_mgr,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr@p51.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P51 StaffMgr","phone":"+255712510010"}'::jsonb),
            (v_super_2,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sa2@p51.test',   'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"P51 Super 2","phone":"+255712510011"}'::jsonb)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
        VALUES
            (v_super_1,    'sa1@p51.test',   'P51 Super 1',   '+255712510001', TRUE, 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum],      'ACTIVE'),
            (v_ops,        'ops@p51.test',   'P51 Ops',       '+255712510002', TRUE, 'OPERATIONS',       ARRAY['OPERATIONS'::public.user_role_enum],       'ACTIVE'),
            (v_support,    'sup@p51.test',   'P51 Support',   '+255712510003', TRUE, 'SUPPORT',          ARRAY['SUPPORT'::public.user_role_enum],          'ACTIVE'),
            (v_finance,    'fin@p51.test',   'P51 Finance',   '+255712510004', TRUE, 'FINANCE',          ARRAY['FINANCE'::public.user_role_enum],          'ACTIVE'),
            (v_moderator,  'mod@p51.test',   'P51 Mod',       '+255712510005', TRUE, 'MODERATOR',        ARRAY['MODERATOR'::public.user_role_enum],        'ACTIVE'),
            (v_onboarding, 'onb@p51.test',   'P51 Onboard',   '+255712510006', TRUE, 'ONBOARDING',       ARRAY['ONBOARDING'::public.user_role_enum],       'ACTIVE'),
            (v_viewer,     'view@p51.test',  'P51 Viewer',    '+255712510007', TRUE, 'VIEWER',           ARRAY['VIEWER'::public.user_role_enum],           'ACTIVE'),
            (v_cust,       'cust@p51.test',  'P51 Cust',      '+255712510008', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
            (v_owner,      'owner@p51.test', 'P51 Owner',     '+255712510009', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE'),
            (v_staff_mgr,  'mgr@p51.test',   'P51 StaffMgr',  '+255712510010', TRUE, 'VIEWER',           ARRAY['VIEWER'::public.user_role_enum],           'ACTIVE'),
            (v_super_2,    'sa2@p51.test',   'P51 Super 2',   '+255712510011', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE')
        ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            email = EXCLUDED.email,
            phone = EXCLUDED.phone,
            is_phone_verified = EXCLUDED.is_phone_verified,
            role = EXCLUDED.role,
            roles = EXCLUDED.roles,
            status = 'ACTIVE';

        INSERT INTO public.restaurants (id, name, slug, cuisine, address, owner_id, is_open, is_published, is_verified, launched_at)
        VALUES (v_rest, 'P51 Bistro', 'p51-bistro', 'Swahili', 'Sinza', v_owner, TRUE, TRUE, TRUE, now() - INTERVAL '30 days')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_branches (id, restaurant_id, name, address, phone, is_active, operational_mode)
        VALUES (v_branch, v_rest, 'P51 Main', 'Sinza', '+255712510020', TRUE, 'OPEN')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.restaurant_members (restaurant_id, user_id, role, is_active, permissions)
        VALUES (v_rest, v_owner, 'OWNER', TRUE, ARRAY['ALL'])
        ON CONFLICT DO NOTHING;

        INSERT INTO public.restaurant_applications (id, applicant_user_id, business_name, owner_name, owner_phone, status)
        VALUES (v_app_id, v_owner, 'P51 Pending App', 'P51 Owner', '+255712510009', 'PENDING')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.orders (id, order_number, user_id, restaurant_id, branch_id, dining_option, status, payment_status, subtotal_tzs, delivery_fee_tzs, service_fee_tzs, total_tzs)
        VALUES (v_ord_id, 'MLO-P51-001', v_cust, v_rest, v_branch, 'Takeaway', 'COMPLETED', 'SUCCESS', 10000, 0, 500, 10500)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.payments (
            id, order_id, user_id, restaurant_id, amount_tzs, platform_commission_tzs, net_restaurant_payout_tzs,
            payment_method, method_code, payment_type, phone_number, status, provider, provider_reference, merchant_reference, idempotency_key
        ) VALUES (
            v_pay_id, v_ord_id, v_cust, v_rest, 10500, 1000, 9000,
            'M_PESA'::public.payment_method_enum, 'MPESA', 'ORDER_FULL', '+255712510008', 'SUCCESS', 'selcom', 'GW-P51-1', 'REF-P51-1', 'idem_p51_1'
        ) ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.audit_logs (admin_user_id, action, target_type, target_id, details)
        VALUES (v_super_1::TEXT, 'P51_SEED', 'SYSTEM', 'p51', '{}'::jsonb);
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FIXTURE SETUP FAILED: %', SQLERRM;
    END;

    -- ========================================================================
    -- GROUP 1: RPC Permission Matrix (anon, customer, 7 staff roles, AAL2)
    -- ========================================================================
    BEGIN
        -- 1a. SUPER_ADMIN without AAL2 (aal1) refused
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_1, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        IF public.has_admin_permission('ops.view') IS TRUE THEN
            RESET ROLE;
            RAISE EXCEPTION 'SUPER_ADMIN without AAL2 must return FALSE';
        END IF;
        RESET ROLE;

        -- 1b. anon & CUSTOMER refused
        SET LOCAL ROLE anon;
        PERFORM set_config('request.jwt.claims', '{}', true);
        v_blocked := FALSE;
        BEGIN PERFORM public.get_admin_live_ops(); EXCEPTION WHEN OTHERS THEN v_blocked := TRUE; END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'anon must be refused get_admin_live_ops'; END IF;

        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cust, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN PERFORM public.get_admin_live_ops(); EXCEPTION WHEN OTHERS THEN v_blocked := TRUE; END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'CUSTOMER must be refused get_admin_live_ops'; END IF;

        -- 1c. VIEWER: ops.view & finance.view allowed; ops.act / finance.approve / restaurants.approve / platform.delete refused
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_viewer, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.get_admin_live_ops();
        PERFORM public.get_admin_finance_summary();
        v_blocked := FALSE;
        BEGIN PERFORM public.admin_pause_branch_secure(p_branch_id => v_branch, p_reason => 'viewer', p_duration_minutes => 15); EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%' THEN v_blocked := TRUE; END IF; END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'VIEWER must be refused ops.act'; END IF;
        v_blocked := FALSE;
        BEGIN PERFORM public.compute_opening_balances_secure(p_dry_run => TRUE, p_restaurant_ids => ARRAY[v_rest]); EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%' OR SQLERRM LIKE '%FINANCE_ADMIN_REQUIRED%' THEN v_blocked := TRUE; END IF; END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'VIEWER must be refused finance.approve'; END IF;
        RESET ROLE;

        -- 1d. ONBOARDING: restaurants.approve allowed; finance.approve (payout dest & cash approval) refused
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_onboarding, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.check_application_duplicates(p_application_id => v_app_id);
        v_blocked := FALSE;
        BEGIN PERFORM public.set_restaurant_cash_approval_secure(p_restaurant_id => v_rest, p_approved => TRUE, p_reason => 'onb'); EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%' THEN v_blocked := TRUE; END IF; END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'ONBOARDING must be refused set_restaurant_cash_approval_secure'; END IF;
        RESET ROLE;

        -- 1e. MODERATOR: moderation.act allowed; restaurants.suspend & platform.delete refused
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_moderator, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        IF NOT public.has_admin_permission('moderation.act') OR public.has_admin_permission('restaurants.suspend') OR public.has_admin_permission('platform.delete') THEN
            RESET ROLE; RAISE EXCEPTION 'MODERATOR permissions mismatch';
        END IF;
        v_blocked := FALSE;
        BEGIN PERFORM public.suspend_restaurant_secure(p_restaurant_id => v_rest, p_reason => 'mod'); EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%' THEN v_blocked := TRUE; END IF; END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'MODERATOR must be refused restaurants.suspend'; END IF;
        RESET ROLE;

        -- 1f. SUPPORT: pii.reveal & support.reply (cash incident waive) ok; finance.approve refused
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_support, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        IF NOT public.has_admin_permission('pii.reveal') OR NOT public.has_admin_permission('support.reply') OR public.has_admin_permission('finance.approve') THEN
            RESET ROLE; RAISE EXCEPTION 'SUPPORT permissions mismatch';
        END IF;
        PERFORM public.admin_inspect_order_pii_secure(p_order_id => v_ord_id);
        RESET ROLE;

        -- 1g. FINANCE: finance.approve (dry-run & cash approval) ok; ops.act & staff.manage refused
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_finance, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.compute_opening_balances_secure(p_dry_run => TRUE, p_restaurant_ids => ARRAY[v_rest]);
        PERFORM public.set_restaurant_cash_approval_secure(p_restaurant_id => v_rest, p_approved => TRUE, p_reason => 'finance approved');
        v_blocked := FALSE;
        BEGIN PERFORM public.get_admin_staff_list(); EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%' THEN v_blocked := TRUE; END IF; END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'FINANCE must be refused staff.manage'; END IF;
        RESET ROLE;

        -- 1h. OPERATIONS: ops.act & restaurants.suspend ok; finance.approve & platform.delete refused
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        PERFORM public.admin_pause_branch_secure(p_branch_id => v_branch, p_reason => 'ops pause', p_duration_minutes => 10);
        v_blocked := FALSE;
        BEGIN PERFORM public.admin_delete_restaurant(p_restaurant_id => v_rest); EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%ADMIN_PERMISSION_REQUIRED%' THEN v_blocked := TRUE; END IF; END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'OPERATIONS must be refused platform.delete'; END IF;
        RESET ROLE;

        INSERT INTO _p51_results VALUES (1, 'RPC Permission Matrix (AAL2, anon, customer, 7 staff roles)', TRUE, 'All role boundaries enforced');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p51_results VALUES (1, 'RPC Permission Matrix (AAL2, anon, customer, 7 staff roles)', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 2: Direct SELECT RLS Isolation & Restaurant Heartbeat Kept
    -- ========================================================================
    BEGIN
        -- 2a. VIEWER cannot SELECT restaurant_applications directly (lacks restaurants.approve)
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_viewer, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        BEGIN
            SELECT COUNT(*) INTO v_cnt FROM public.restaurant_applications WHERE id = v_app_id;
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM ILIKE '%permission denied%' THEN v_cnt := 0; ELSE RESET ROLE; RAISE; END IF;
        END;
        RESET ROLE;
        IF v_cnt <> 0 THEN RAISE EXCEPTION 'VIEWER must not SELECT restaurant_applications (got %)', v_cnt; END IF;

        -- 2b. MODERATOR cannot SELECT payments or audit_logs directly
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_moderator, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        BEGIN
            SELECT COUNT(*) INTO v_cnt FROM public.payments WHERE id = v_pay_id;
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM ILIKE '%permission denied%' THEN v_cnt := 0; ELSE RESET ROLE; RAISE; END IF;
        END;
        IF v_cnt <> 0 THEN RESET ROLE; RAISE EXCEPTION 'MODERATOR must not SELECT payments'; END IF;
        BEGIN
            SELECT COUNT(*) INTO v_cnt FROM public.audit_logs;
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM ILIKE '%permission denied%' THEN v_cnt := 0; ELSE RESET ROLE; RAISE; END IF;
        END;
        IF v_cnt <> 0 THEN RESET ROLE; RAISE EXCEPTION 'MODERATOR must not SELECT audit_logs'; END IF;
        RESET ROLE;

        -- 2c. FINANCE CAN SELECT payments and audit_logs, CANNOT SELECT restaurant_applications
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_finance, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        SELECT COUNT(*) INTO v_cnt FROM public.payments WHERE id = v_pay_id;
        IF v_cnt <> 1 THEN RESET ROLE; RAISE EXCEPTION 'FINANCE must SELECT payments'; END IF;
        SELECT COUNT(*) INTO v_cnt FROM public.restaurant_applications WHERE id = v_app_id;
        IF v_cnt <> 0 THEN RESET ROLE; RAISE EXCEPTION 'FINANCE must not SELECT restaurant_applications'; END IF;
        RESET ROLE;

        -- 2d. VIEWER direct INSERT/UPDATE/DELETE on restaurant_branches, branch_delivery_zones,
        --     platform_operational_settings, payments, merchant_settlements are all refused
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_viewer, 'role', 'authenticated', 'aal', 'aal2')::text, true);

        v_blocked := FALSE;
        BEGIN
            INSERT INTO public.restaurant_branches (id, restaurant_id, name, address, phone, is_active, operational_mode)
            VALUES (gen_random_uuid(), v_rest, 'Viewer Hack', 'Sinza', '+255712519999', TRUE, 'OPEN');
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM ILIKE '%row-level security%' OR SQLERRM ILIKE '%permission denied%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'VIEWER must be refused INSERT on restaurant_branches'; END IF;

        v_blocked := FALSE;
        BEGIN
            INSERT INTO public.branch_delivery_zones (branch_id, zone_name, fee_tzs, minimum_order_tzs, is_active)
            VALUES (v_branch, 'Viewer Zone', 1000, 0, TRUE);
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM ILIKE '%row-level security%' OR SQLERRM ILIKE '%permission denied%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'VIEWER must be refused INSERT on branch_delivery_zones'; END IF;

        v_blocked := FALSE;
        BEGIN
            UPDATE public.platform_operational_settings SET support_email = 'hack@p51.test' WHERE id = TRUE;
            IF NOT FOUND THEN v_blocked := TRUE; END IF;
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM ILIKE '%permission denied%' OR SQLERRM ILIKE '%row-level security%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'VIEWER must not UPDATE platform_operational_settings'; END IF;

        v_blocked := FALSE;
        BEGIN
            UPDATE public.payments SET status = 'FAILED'::public.payment_status_enum WHERE id = v_pay_id;
            IF NOT FOUND THEN v_blocked := TRUE; END IF;
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM ILIKE '%permission denied%' OR SQLERRM ILIKE '%row-level security%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'VIEWER must not UPDATE payments'; END IF;

        v_blocked := FALSE;
        BEGIN
            DELETE FROM public.merchant_settlements;
            IF NOT FOUND THEN v_blocked := TRUE; END IF;
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM ILIKE '%permission denied%' OR SQLERRM ILIKE '%row-level security%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'VIEWER must not DELETE merchant_settlements'; END IF;
        RESET ROLE;

        -- 2e. Restaurant member cannot INSERT branch_device_sessions for another user_id
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_blocked := FALSE;
        BEGIN
            INSERT INTO public.branch_device_sessions (restaurant_id, branch_id, user_id, device_label)
            VALUES (v_rest, v_branch, v_cust, 'dev_spoof_p51');
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM ILIKE '%row-level security%' OR SQLERRM ILIKE '%permission denied%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Restaurant member must not insert branch_device_sessions for another user_id'; END IF;

        -- 2f. Restaurant OWNER (aal1) CAN still call record_branch_portal_heartbeat_secure
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal1')::text, true);
        v_res := public.record_branch_portal_heartbeat_secure(p_branch_id => v_branch);
        RESET ROLE;
        IF COALESCE((v_res->>'success')::BOOLEAN, FALSE) IS NOT TRUE THEN
            RAISE EXCEPTION 'Restaurant OWNER must be able to call record_branch_portal_heartbeat_secure';
        END IF;

        INSERT INTO _p51_results VALUES (2, 'RLS Direct SELECT/Write Isolation & Restaurant Heartbeat', TRUE, 'VIEWER/MODERATOR/FINANCE RLS & device-session isolation enforced; owner heartbeat ok');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p51_results VALUES (2, 'RLS Direct SELECT Isolation & Restaurant Heartbeat', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- GROUP 3: Staff Management Guards, Last-SUPER_ADMIN, Audit & Alerts
    -- ========================================================================
    BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_super_1, 'role', 'authenticated', 'aal', 'aal2')::text, true);

        -- 3a. Self-role change refused
        v_blocked := FALSE;
        BEGIN
            PERFORM public.update_admin_staff_roles_secure(p_user_id => v_super_1, p_roles => ARRAY['OPERATIONS'::public.user_role_enum], p_reason => 'self');
        EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%SELF_ROLE_CHANGE_FORBIDDEN%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'Self role change must raise SELF_ROLE_CHANGE_FORBIDDEN'; END IF;

        -- 3b. Self-deactivate refused
        v_blocked := FALSE;
        BEGIN
            PERFORM public.set_admin_staff_active_secure(p_user_id => v_super_1, p_active => FALSE, p_reason => 'self');
        EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%SELF_DEACTIVATE_FORBIDDEN%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'Self deactivate must raise SELF_DEACTIVATE_FORBIDDEN'; END IF;

        -- 3c. Last active SUPER_ADMIN cannot be deactivated (via another staff.manage holder)
        -- First give v_staff_mgr a custom staff.manage grant in admin_role_permissions? Instead promote v_super_2, then test removing v_super_1 vs sole SA:
        -- Grant FINANCE to v_staff_mgr -> must audit & notify v_staff_mgr + all SUPER_ADMINs
        v_res := public.update_admin_staff_roles_secure(
            p_user_id => v_staff_mgr,
            p_roles => ARRAY['FINANCE'::public.user_role_enum],
            p_reason => 'Assign finance specialist'
        );
        RESET ROLE;

        SELECT COUNT(*) INTO v_cnt FROM public.audit_logs WHERE action = 'UPDATE_ADMIN_STAFF_ROLES' AND target_id = v_staff_mgr::TEXT;
        IF v_cnt < 1 THEN RAISE EXCEPTION 'Expected audit_logs entry for role update'; END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.notifications WHERE user_id = v_staff_mgr AND type = 'ADMIN_ROLE_CHANGED';
        IF v_cnt < 1 THEN RAISE EXCEPTION 'Expected target user notification ADMIN_ROLE_CHANGED'; END IF;

        SELECT COUNT(*) INTO v_cnt FROM public.notifications WHERE user_id = v_super_1 AND type = 'SECURITY_PRIVILEGED_ROLE_GRANTED';
        IF v_cnt < 1 THEN RAISE EXCEPTION 'Expected SUPER_ADMIN announcement SECURITY_PRIVILEGED_ROLE_GRANTED'; END IF;

        -- 3d. Test last-SUPER_ADMIN protection via service_role calling update/deactivate on v_super_1 (sole active SA)
        SET LOCAL ROLE service_role;
        PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.update_admin_staff_roles_secure(p_user_id => v_super_1, p_roles => ARRAY['VIEWER'::public.user_role_enum], p_reason => 'remove last SA');
        EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%LAST_SUPER_ADMIN_FORBIDDEN%' THEN v_blocked := TRUE; END IF;
        END;
        IF NOT v_blocked THEN RESET ROLE; RAISE EXCEPTION 'Removing last SUPER_ADMIN must raise LAST_SUPER_ADMIN_FORBIDDEN'; END IF;

        v_blocked := FALSE;
        BEGIN
            PERFORM public.set_admin_staff_active_secure(p_user_id => v_super_1, p_active => FALSE, p_reason => 'deactivate last SA');
        EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%LAST_SUPER_ADMIN_FORBIDDEN%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Deactivating last SUPER_ADMIN must raise LAST_SUPER_ADMIN_FORBIDDEN'; END IF;

        -- 3e. Non-SUPER_ADMIN with staff.manage cannot grant SUPER_ADMIN (test via temporary permission row)
        INSERT INTO public.admin_role_permissions (role, permission) VALUES ('OPERATIONS', 'staff.manage') ON CONFLICT DO NOTHING;
        SET LOCAL ROLE authenticated;
        PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ops, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        v_blocked := FALSE;
        BEGIN
            PERFORM public.update_admin_staff_roles_secure(p_user_id => v_super_2, p_roles => ARRAY['SUPER_ADMIN'::public.user_role_enum], p_reason => 'non-SA escalate');
        EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%SUPER_ADMIN_REQUIRED%' THEN v_blocked := TRUE; END IF;
        END;
        RESET ROLE;
        IF NOT v_blocked THEN RAISE EXCEPTION 'Non-SUPER_ADMIN must not grant SUPER_ADMIN'; END IF;

        INSERT INTO _p51_results VALUES (3, 'Staff Management Guards, Last-SUPER_ADMIN & Audit/Alerts', TRUE, 'self/last-SA/non-SA-escalation blocked; audit & alerts recorded');
    EXCEPTION WHEN OTHERS THEN
        RESET ROLE;
        INSERT INTO _p51_results VALUES (3, 'Staff Management Guards, Last-SUPER_ADMIN & Audit/Alerts', FALSE, SQLERRM);
    END;

    -- ========================================================================
    -- SUMMARY
    -- ========================================================================
    RAISE NOTICE '================ P5-1 SQL TEST PACK SUMMARY ================';
    FOR v_rec IN SELECT * FROM _p51_results ORDER BY grp LOOP
        IF v_rec.passed THEN
            RAISE NOTICE 'PASS [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        ELSE
            v_failed := v_failed + 1;
            RAISE NOTICE 'FAIL [%]: % — %', v_rec.grp, v_rec.name, v_rec.detail;
        END IF;
    END LOOP;
    RAISE NOTICE '============================================================';

    IF v_failed > 0 THEN
        RAISE EXCEPTION 'FAIL: P5-1 SQL test suite had % failing group(s). See PASS/FAIL list above.', v_failed;
    END IF;
END $$;

ROLLBACK;
