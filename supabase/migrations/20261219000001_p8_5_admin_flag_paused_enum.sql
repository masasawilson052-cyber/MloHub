-- P8-5: Add ADMIN_FLAG_PAUSED to notification_event_type_enum (enum-only migration)
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ADMIN_FLAG_PAUSED';
