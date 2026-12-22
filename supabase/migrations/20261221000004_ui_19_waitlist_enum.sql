-- UI-19: Add ZONE_OPENED and RESTAURANT_OPENED to notification_event_type_enum in its own transaction
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ZONE_OPENED';
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'RESTAURANT_OPENED';
