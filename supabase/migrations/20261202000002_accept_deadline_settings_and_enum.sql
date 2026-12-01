-- Migration: 20261202000002_accept_deadline_settings_and_enum.sql
-- Description:
--   1. Add accept_timeout_minutes (3..30, default 10) and auto_pause_after_missed (default 2)
--      to public.platform_operational_settings.
--   2. Add orders.accept_by_at TIMESTAMPTZ with partial index for fast auto-cancel cron scans.
--   3. Add restaurant_branches.consecutive_missed_orders INTEGER DEFAULT 0.
--   4. Add 'BRANCH_AUTO_PAUSED' to public.notification_event_type_enum (own migration).

ALTER TABLE public.platform_operational_settings
    ADD COLUMN IF NOT EXISTS accept_timeout_minutes INTEGER NOT NULL DEFAULT 10
        CHECK (accept_timeout_minutes >= 3 AND accept_timeout_minutes <= 30),
    ADD COLUMN IF NOT EXISTS auto_pause_after_missed INTEGER NOT NULL DEFAULT 2
        CHECK (auto_pause_after_missed >= 1);

ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS accept_by_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_orders_pending_paid_accept_by
    ON public.orders (accept_by_at)
    WHERE status = 'PENDING' AND payment_status = 'SUCCESS' AND accept_by_at IS NOT NULL;

ALTER TABLE public.restaurant_branches
    ADD COLUMN IF NOT EXISTS consecutive_missed_orders INTEGER NOT NULL DEFAULT 0
        CHECK (consecutive_missed_orders >= 0);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_enum e
        JOIN pg_type t ON t.oid = e.enumtypid
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public'
          AND t.typname = 'notification_event_type_enum'
          AND e.enumlabel = 'BRANCH_AUTO_PAUSED'
    ) THEN
        ALTER TYPE public.notification_event_type_enum ADD VALUE 'BRANCH_AUTO_PAUSED';
    END IF;
END $$;
