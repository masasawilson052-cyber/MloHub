-- Add P1-6 notification event enum values in their own migration (PostgreSQL enum commit rule)
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ORDER_REJECTED';
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ORDER_REMINDER';
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ORDER_REMINDER_REPLY';
