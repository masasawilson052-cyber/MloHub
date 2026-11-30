-- ============================================================================
-- MLOHUB NOTIFICATION SYSTEM: NEW EVENT TYPE ENUM VALUES
-- ============================================================================
-- Postgres requires new enum values to be committed before being referenced in
-- subsequent statements or functions. This migration is dedicated exclusively
-- to adding ORDER_OUT_FOR_DELIVERY and ORDER_REJECTED to notification_event_type_enum.
-- ============================================================================

ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ORDER_OUT_FOR_DELIVERY';
ALTER TYPE public.notification_event_type_enum ADD VALUE IF NOT EXISTS 'ORDER_REJECTED';

-- Compatibility enum values referenced in create_order_secure
ALTER TYPE public.item_stock_status_enum ADD VALUE IF NOT EXISTS 'OUT_OF_STOCK';
ALTER TYPE public.item_stock_status_enum ADD VALUE IF NOT EXISTS 'TEMPORARILY_UNAVAILABLE';
