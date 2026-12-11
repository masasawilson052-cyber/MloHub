-- Migration: 20261211000002_new_restaurant_growth_notification_enums.sql
-- Description:
--   Adds Prompt 30 notification event types to public.notification_event_type_enum
--   in their own migration (required by PostgreSQL before referencing them in SQL).

ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'FIRST_PAID_ORDER_RECEIVED';
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'NEW_RESTAURANT_MILESTONE';
