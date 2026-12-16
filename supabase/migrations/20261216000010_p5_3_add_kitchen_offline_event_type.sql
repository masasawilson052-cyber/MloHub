-- P5-3: Add KITCHEN_OFFLINE to notification_event_type_enum (must run outside multi-DDL usage in same migration)
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'KITCHEN_OFFLINE';
