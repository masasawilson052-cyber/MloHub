-- P9-5 Step 1: Enum-only migration for ORDER_ACCEPT_ESCALATION
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ORDER_ACCEPT_ESCALATION';
