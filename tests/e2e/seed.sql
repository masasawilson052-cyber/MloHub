-- P8-5 E2E Seed Fixture (idempotent, local Supabase only)
DO $$
DECLARE
    v_cust1  UUID := '11111111-e2e0-e2e0-8500-000000000001';
    v_cust2  UUID := '11111111-e2e0-e2e0-8500-000000000002';
    v_owner  UUID := '11111111-e2e0-e2e0-8500-000000000003';
    v_fin    UUID := '11111111-e2e0-e2e0-8500-000000000004';
    v_admin2 UUID := '11111111-e2e0-e2e0-8500-000000000005';
    v_rest   VARCHAR(80) := 'rest_e2e_main';
    v_branch UUID := '22222222-e2e0-e2e0-8500-000000000001';
BEGIN
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    VALUES
        (v_cust1,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust1@e2e.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"E2E Cust 1","phone":"+255712900001"}'::jsonb),
        (v_cust2,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cust2@e2e.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"E2E Cust 2","phone":"+255712900002"}'::jsonb),
        (v_owner,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@e2e.test',  'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"E2E Owner","phone":"+255712900003"}'::jsonb),
        (v_fin,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fin@e2e.test',    'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"E2E Finance","phone":"+255712900004"}'::jsonb),
        (v_admin2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin2@e2e.test', 'x', now(), now(), now(), '{}'::jsonb, '{"full_name":"E2E Admin 2","phone":"+255712900005"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;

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
END $$;
