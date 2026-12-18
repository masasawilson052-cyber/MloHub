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

    INSERT INTO public.restaurants (id, owner_id, name, slug, cuisine, neighborhood, address, region_city, is_open, is_published, is_active, is_verified, verification_status, cash_approved_by_admin, settlement_engine_version)
    VALUES (v_rest, v_owner, 'E2E Kitchen', 'e2e-kitchen', 'Tanzanian', 'Mikocheni', 'Plot 85', 'Dar es Salaam', TRUE, TRUE, TRUE, TRUE, 'VERIFIED', TRUE, 'V2')
    ON CONFLICT (id) DO UPDATE SET is_open = TRUE, is_published = TRUE, cash_approved_by_admin = TRUE, settlement_engine_version = 'V2';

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

    INSERT INTO public.menu_items (id, restaurant_id, name, name_en, name_sw, price_tzs, is_available)
    VALUES
        ('item_e2e_1', v_rest, 'Chicken Pilau', 'Chicken Pilau', 'Pilau ya Kuku', 10000, TRUE),
        ('item_e2e_2', v_rest, 'Mango Juice', 'Mango Juice', 'Juisi ya Embe', 5000, TRUE)
    ON CONFLICT (id) DO UPDATE SET price_tzs = EXCLUDED.price_tzs, is_available = TRUE;

    INSERT INTO public.menu_modifier_groups (id, menu_item_id, name, name_en, name_sw, min_select, max_select, is_required, sort_order)
    VALUES ('11111111-e2e1-e2e1-8500-000000000001', 'item_e2e_1', 'Spice Level', 'Spice Level', 'Pilipili', 0, 1, FALSE, 1)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.menu_modifier_options (id, group_id, name, name_en, name_sw, price_delta_tzs, is_available, sort_order)
    VALUES ('11111111-e2e2-e2e2-8500-000000000001', '11111111-e2e1-e2e1-8500-000000000001', 'Extra Kachumbari', 'Extra Kachumbari', 'Kachumbari ya Ziada', 1000, TRUE, 1)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.promotions (
        id, code, title_en, title_sw, kind, discount_type, discount_value,
        min_subtotal_tzs, max_discount_tzs, restaurant_id, restaurant_share_pct, platform_share_pct,
        is_active, starts_at, ends_at
    ) VALUES (
        '33333333-e2e0-e2e0-8500-000000000001', 'E2E2000', 'Save TZS 2,000', 'Okoa TZS 2,000',
        'SPEND_X_SAVE_Y', 'FIXED_TZS', 2000, 12000, 2000, v_rest, 100, 0,
        TRUE, now() - INTERVAL '1 day', now() + INTERVAL '30 days'
    ) ON CONFLICT (id) DO UPDATE SET is_active = TRUE;

    INSERT INTO public.merchant_payout_destinations (
        id, restaurant_id, destination_type, provider_code, account_number, account_name,
        verification_status, verified_at, hold_until, is_default, is_active
    ) VALUES (
        '44444444-e2e0-e2e0-8500-000000000001', v_rest, 'MOBILE_MONEY', 'MPESA', '+255712900003', 'E2E Kitchen',
        'VERIFIED', now() - INTERVAL '5 days', now() - INTERVAL '3 days', TRUE, TRUE
    ) ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.platform_financial_settings (
        id, settlement_engine, min_payout_amount_tzs,
        payout_mode, selcom_payout_contract_verified, payouts_paused_for_reconciliation
    ) VALUES (TRUE, 'V2', 5000, 'MANUAL', FALSE, FALSE)
    ON CONFLICT (id) DO UPDATE SET
        min_payout_amount_tzs = 5000,
        payout_mode = 'MANUAL',
        payouts_paused_for_reconciliation = FALSE;

    INSERT INTO public.merchant_settlements (
        id, restaurant_id, period_start, period_end,
        gross_sales_tzs, commission_tzs, commission_vat_tzs, refunds_deducted_tzs, adjustments_tzs,
        net_payable_tzs, status, reference, approved_by, approved_at
    ) VALUES (
        '44444444-e2e1-e2e1-8500-000000000001', v_rest, now() - INTERVAL '7 days', now() - INTERVAL '1 day',
        50000, 5000, 0, 0, 0,
        45000, 'APPROVED', 'SET-E2E-001', v_admin2, now() - INTERVAL '2 hours'
    ) ON CONFLICT (id) DO UPDATE SET status = 'APPROVED', net_payable_tzs = 45000;
END $$;
