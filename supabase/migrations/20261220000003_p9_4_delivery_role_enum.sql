-- P9-4 Step 1: Enum-only migration for DELIVERY role and handoff notification events
-- (PostgreSQL requires new enum values to be committed before use in functions/tables.)

ALTER TYPE public.restaurant_member_role_enum ADD VALUE IF NOT EXISTS 'DELIVERY';

ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ORDER_DELIVERY_ARRIVED';
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ADMIN_HANDOFF_LOCKED';
