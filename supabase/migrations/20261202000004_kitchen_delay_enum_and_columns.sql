-- Migration: 20261202000004_kitchen_delay_enum_and_columns.sql
-- Description:
--   1. Add 'ORDER_DELAYED' to public.notification_event_type_enum (in its own migration).
--   2. Add orders.delayed_at and orders.delay_minutes (5 / 10 / 15) for once-per-order delay tracking.
--   3. Add restaurant_branches.busy_until TIMESTAMPTZ for automatic busy-mode expiry.

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_enum e
        JOIN pg_type t ON t.oid = e.enumtypid
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public'
          AND t.typname = 'notification_event_type_enum'
          AND e.enumlabel = 'ORDER_DELAYED'
    ) THEN
        ALTER TYPE public.notification_event_type_enum ADD VALUE 'ORDER_DELAYED';
    END IF;
END $$;

ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS delayed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS delay_minutes INTEGER
        CHECK (delay_minutes IS NULL OR delay_minutes IN (5, 10, 15));

ALTER TABLE public.restaurant_branches
    ADD COLUMN IF NOT EXISTS busy_until TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_restaurant_branches_busy_until
    ON public.restaurant_branches (busy_until)
    WHERE operational_mode = 'BUSY' AND busy_until IS NOT NULL;
