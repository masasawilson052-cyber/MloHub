-- ============================================================================
-- P3-2 Follow-up: Allow +30 minutes in orders_delay_minutes_check constraint
-- (Matches delay_restaurant_order_secure updated in 20261213000005).
-- ============================================================================

ALTER TABLE public.orders
    DROP CONSTRAINT IF EXISTS orders_delay_minutes_check;

ALTER TABLE public.orders
    ADD CONSTRAINT orders_delay_minutes_check
    CHECK (delay_minutes IS NULL OR delay_minutes IN (5, 10, 15, 30));
