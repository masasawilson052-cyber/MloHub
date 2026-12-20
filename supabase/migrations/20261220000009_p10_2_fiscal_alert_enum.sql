-- P10-2: Add ADMIN_FISCAL_RECEIPT_FAILED to notification_event_type_enum in its own transaction
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ADMIN_FISCAL_RECEIPT_FAILED';
