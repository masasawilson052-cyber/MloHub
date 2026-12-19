-- P8-6: Add ADMIN_SLO_BURN to notification_event_type_enum (enum-only migration)
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ADMIN_SLO_BURN';
