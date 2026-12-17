-- ============================================================================
-- P7-0: Drop legacy create_order_secure overloads, unused overloads, and dead RPCs
-- ============================================================================
-- Audited callers before dropping:
-- 1. create_order_secure:
--    - (UUID, JSONB, VARCHAR, TEXT, TEXT) [5-arg, 20260916000003/20260918000006]: 0 callers -> DROP
--    - (UUID, JSONB, VARCHAR, TEXT, TEXT, UUID) [6-arg, 20260921000007..20260924000003]: 0 callers -> DROP
--    - (UUID, JSONB, VARCHAR, TEXT, TEXT, UUID, UUID, VARCHAR, payment_method_enum) [9-arg, 20261216000008]: KEEP (only order creation path)
-- 2. replace_menu_item_modifiers_secure:
--    - (UUID, JSONB) [20260928000200]: 0 callers (menu_items.id is VARCHAR) -> DROP
--    - (VARCHAR(80), JSONB): called by repositories/menus/menuModifiers.repository.ts -> KEEP
-- 3. is_admin:
--    - () [0-arg, 20260908000001/20260916000001/20260921000003]: all RLS policies replaced in P5-1 (20261215000012) & RPCs replaced -> 0 callers -> DROP
--    - (UUID) [1-arg, 20261215000006]: called by 20261215000002, 20261216000006, 20261216000012 -> KEEP
-- 4. is_restaurant_member:
--    - (VARCHAR(80)) [1-arg]: called by RLS policies & RPCs -> KEEP
--    - (UUID, VARCHAR(80)) [2-arg]: called by 20260918000001, 20260918000004, 20261201000002 -> KEEP
-- 5. is_branch_open_at:
--    - (UUID, TIMESTAMPTZ, TEXT) [3-arg]: called by discovery & restaurant page -> KEEP
--    - (UUID, TIMESTAMPTZ) [2-arg]: called by create_reservation_secure (20260918000002) -> KEEP
-- 6. Dead RPCs (0 app, SQL, or cron callers):
--    - get_ranked_restaurants_with_new_boost(DOUBLE PRECISION, DOUBLE PRECISION, INTEGER) -> DROP
--    - prepare_reorder_secure(VARCHAR) -> DROP
-- ============================================================================

DROP FUNCTION IF EXISTS public.create_order_secure(UUID, JSONB, VARCHAR, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.create_order_secure(UUID, JSONB, VARCHAR, TEXT, TEXT, UUID);

DROP FUNCTION IF EXISTS public.replace_menu_item_modifiers_secure(UUID, JSONB);

DROP FUNCTION IF EXISTS public.is_admin();

DROP FUNCTION IF EXISTS public.get_ranked_restaurants_with_new_boost(DOUBLE PRECISION, DOUBLE PRECISION, INTEGER);
DROP FUNCTION IF EXISTS public.prepare_reorder_secure(VARCHAR);
