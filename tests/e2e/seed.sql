-- P8-5b E2E Seed Fixture (idempotent, local Supabase only)
DO $$
DECLARE
    v_cust1  UUID := '11111111-e2e0-e2e0-8500-000000000001';
    v_cust2  UUID := '11111111-e2e0-e2e0-8500-000000000002';
    v_owner  UUID := '11111111-e2e0-e2e0-8500-000000000003';
    v_fin    UUID := '11111111-e2e0-e2e0-8500-000000000004';
    v_admin2 UUID := '11111111-e2e0-e2e0-8500-000000000005';
    v_rest   VARCHAR(80) := 'rest_e2e_main';
    v_branch UUID := '22222222-e2e0-e2e0-8500-000000000001';
    v_pw     TEXT := crypt('E2ePass!2026', gen_salt('bf'));
BEGIN
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    VALUES
        (v_cust1,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust1@e2e.test',  v_pw, now(), now(), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"E2E Cust 1","phone":"+255712900001"}'::jsonb),
        (v_cust2,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust2@e2e.test',  v_pw, now(), now(), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"E2E Cust 2","phone":"+255712900002"}'::jsonb),
        (v_owner,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@e2e.test',  v_pw, now(), now(), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"E2E Owner","phone":"+255712900003"}'::jsonb),
        (v_fin,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fin@e2e.test',    v_pw, now(), now(), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"E2E Finance","phone":"+255712900004"}'::jsonb),
        (v_admin2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin2@e2e.test', v_pw, now(), now(), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"E2E Admin 2","phone":"+255712900005"}'::jsonb)
    ON CONFLICT (id) DO UPDATE SET encrypted_password = EXCLUDED.encrypted_password, email_confirmed_at = now();

    -- GoTrue scans these token columns as strings: NULL gives "Database error querying schema" on sign-in.
    -- Set every one that exists in this auth schema version to ''.
    DECLARE v_col TEXT;
    BEGIN
        FOR v_col IN
            SELECT column_name FROM information_schema.columns
             WHERE table_schema = 'auth' AND table_name = 'users'
               AND column_name IN ('confirmation_token', 'recovery_token', 'email_change', 'email_change_token_new',
                                   'email_change_token_current', 'phone_change', 'phone_change_token', 'reauthentication_token')
        LOOP
            EXECUTE format('UPDATE auth.users SET %I = '''' WHERE email LIKE ''%%@e2e.test'' AND %I IS NULL', v_col, v_col);
        END LOOP;
    END;

    -- Email sign-in also needs an identity row per user.
    INSERT INTO auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    SELECT u.id::text, u.id, jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), 'email', now(), now(), now()
      FROM auth.users u
     WHERE u.email LIKE '%@e2e.test'
    ON CONFLICT DO NOTHING;

    INSERT INTO public.profiles (id, email, full_name, phone, is_phone_verified, role, roles, status)
    VALUES
        (v_cust1,  'cust1@e2e.test',  'E2E Cust 1',  '+255712900001', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
        (v_cust2,  'cust2@e2e.test',  'E2E Cust 2',  '+255712900002', TRUE, 'CUSTOMER',         ARRAY['CUSTOMER'::public.user_role_enum],         'ACTIVE'),
        (v_owner,  'owner@e2e.test',  'E2E Owner',   '+255712900003', TRUE, 'RESTAURANT_OWNER', ARRAY['RESTAURANT_OWNER'::public.user_role_enum], 'ACTIVE'),
        (v_fin,    'fin@e2e.test',    'E2E Finance', '+255712900004', TRUE, 'FINANCE',          ARRAY['FINANCE'::public.user_role_enum],          'ACTIVE'),
        (v_admin2, 'admin2@e2e.test', 'E2E Admin 2', '+255712900005', TRUE, 'SUPER_ADMIN',      ARRAY['SUPER_ADMIN'::public.user_role_enum],      'ACTIVE')
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name,
        email = EXCLUDED.email,
        phone = EXCLUDED.phone,
        is_phone_verified = EXCLUDED.is_phone_verified,
        role = EXCLUDED.role,
        roles = EXCLUDED.roles,
        status = 'ACTIVE';

    INSERT INTO public.restaurants (id, owner_id, name, slug, cuisine, neighborhood, address, region_city, is_open, is_published, is_active, is_verified, verification_status, cash_approved_by_admin, launched_at)
    VALUES (v_rest, v_owner, 'E2E Kitchen', 'e2e-kitchen', 'Tanzanian', 'Mikocheni', 'Plot 85', 'Dar es Salaam', TRUE, TRUE, TRUE, TRUE, 'VERIFIED', TRUE, now() - INTERVAL '60 days')
    ON CONFLICT (id) DO UPDATE SET is_open = TRUE, is_published = TRUE, cash_approved_by_admin = TRUE, launched_at = now() - INTERVAL '60 days';

    INSERT INTO public.restaurant_branches (
        id, restaurant_id, name, address, ward, district, phone, latitude, longitude,
        is_active, operational_mode, delivery_enabled, pickup_enabled, dine_in_enabled,
        cash_enabled, opening_hours, portal_heartbeat_at
    ) VALUES (
        v_branch, v_rest, 'E2E Main', 'Plot 85', 'Mikocheni', 'Kinondoni', '+255712900010', -6.7790, 39.2250,
        TRUE, 'OPEN', TRUE, TRUE, TRUE, TRUE, '{"mon_fri":"00:00-24:00","sat_sun":"00:00-24:00"}'::jsonb, now()
    ) ON CONFLICT (id) DO UPDATE SET is_active = TRUE, operational_mode = 'OPEN', cash_enabled = TRUE;

    INSERT INTO public.restaurant_members (restaurant_id, user_id, role, status, is_active)
    VALUES (v_rest, v_owner, 'OWNER', 'ACTIVE', TRUE)
    ON CONFLICT DO NOTHING;

    INSERT INTO public.menu_items (id, restaurant_id, name_en, name_sw, price_tzs, is_available, is_archived)
    VALUES
        ('item_e2e_1', v_rest, 'Chicken Pilau', 'Pilau ya Kuku', 10000, TRUE, FALSE),
        ('item_e2e_2', v_rest, 'Mango Juice', 'Juisi ya Embe', 5000, TRUE, FALSE)
    ON CONFLICT (id) DO UPDATE SET price_tzs = EXCLUDED.price_tzs, is_available = TRUE, is_archived = FALSE;

    INSERT INTO public.menu_modifier_groups (id, menu_item_id, name, min_selections, max_selections, is_required, sort_order)
    VALUES ('11111111-e2e1-e2e1-8500-000000000001', 'item_e2e_1', 'Spice Level', 0, 1, FALSE, 1)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.menu_modifier_options (id, group_id, name, price_delta_tzs, is_available, sort_order)
    VALUES ('11111111-e2e2-e2e2-8500-000000000001', '11111111-e2e1-e2e1-8500-000000000001', 'Extra Kachumbari', 1000, TRUE, 1)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.promotions (
        id, owner_type, restaurant_id, kind, audience,
        min_subtotal_tzs, discount_fixed_tzs, max_discount_tzs,
        restaurant_share_pct, platform_share_pct, status, code,
        title_en, title_sw, starts_at, ends_at, created_by
    ) VALUES (
        '33333333-e2e0-e2e0-8500-000000000001', 'RESTAURANT', v_rest, 'SPEND_X_SAVE_Y', 'ALL',
        12000, 2000, 2000, 100, 0, 'ACTIVE', 'E2E2000',
        'Save TZS 2,000', 'Okoa TZS 2,000', now() - INTERVAL '1 day', now() + INTERVAL '30 days', v_owner
    ) ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE';

    INSERT INTO public.merchant_payout_destinations (
        id, restaurant_id, destination_type, provider, masked_account_identifier, account_name,
        verification_status, verified_at, verified_by, created_by,
        payout_name_confirmed_by_owner, name_verification_method, is_default,
        changed_at, eligible_for_payout_at
    ) VALUES (
        '44444444-e2e0-e2e0-8500-000000000001', v_rest, 'MOBILE_MONEY', 'MPESA', '+255712***003', 'E2E Kitchen',
        'VERIFIED', now() - INTERVAL '5 days', v_admin2, v_owner,
        TRUE, 'ADMIN_CALL', TRUE,
        now() - INTERVAL '5 days', now() - INTERVAL '3 days'
    ) ON CONFLICT (id) DO NOTHING;

    UPDATE public.merchant_payout_destinations
    SET eligible_for_payout_at = now() - INTERVAL '3 days'
    WHERE id = '44444444-e2e0-e2e0-8500-000000000001';

    -- promotion_daily_cap_tzs: referral vouchers are 100% MloHub-funded; with the default cap of 0 they never apply.
    INSERT INTO public.platform_financial_settings (
        id, settlement_engine, min_payout_amount_tzs,
        payout_mode, selcom_payout_contract_verified, payouts_paused_for_reconciliation,
        promotion_daily_cap_tzs, platform_promotions_paused
    ) VALUES (TRUE, 'V2', 5000, 'MANUAL', FALSE, FALSE, 50000, FALSE)
    ON CONFLICT (id) DO UPDATE SET
        promotion_daily_cap_tzs = 50000,
        platform_promotions_paused = FALSE,
        settlement_engine = 'V2',
        min_payout_amount_tzs = 5000,
        payout_mode = 'MANUAL',
        payouts_paused_for_reconciliation = FALSE;

    UPDATE public.platform_operational_settings
    SET cash_enabled = TRUE, cash_service_fee_enabled = TRUE, cash_max_order_tzs = 50000, cash_max_owed_tzs = 100000
    WHERE id = TRUE;

    INSERT INTO public.merchant_settlements (
        id, restaurant_id, period_start, period_end,
        gross_sales_tzs, platform_fees_tzs, refund_adjustments_tzs, dispute_adjustments_tzs, other_adjustments_tzs,
        net_payable_tzs, status, reference, approved_by, approved_at
    ) VALUES (
        '44444444-e2e1-e2e1-8500-000000000001', v_rest, now() - INTERVAL '7 days', now() - INTERVAL '1 day',
        50000, 5000, 0, 0, 0,
        45000, 'APPROVED', 'SET-E2E-001', v_admin2, now() - INTERVAL '2 hours'
    ) ON CONFLICT (id) DO UPDATE SET status = 'APPROVED', net_payable_tzs = 45000;

    INSERT INTO public.delivery_quotes (
        id, user_id, branch_id,
        pickup_latitude, pickup_longitude,
        destination_latitude, destination_longitude,
        distance_meters, duration_seconds, delivery_fee_tzs, expires_at
    ) VALUES (
        '55555555-e2e0-e2e0-8500-000000000001', v_cust1, v_branch,
        -6.7790, 39.2250, -6.7790, 39.2250,
        1000, 600, 2000, now() + INTERVAL '30 days'
    ) ON CONFLICT (id) DO UPDATE SET expires_at = now() + INTERVAL '30 days';
END $$;
