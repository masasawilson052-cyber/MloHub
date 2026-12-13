-- ============================================================================
-- P3-2 Follow-up: Allow PENDING -> PREPARING in trg_check_order_status_transition
-- Recreated from 20260923000005_customer_marketplace_truth_closure.sql
-- Diff: PENDING branch now accepts 'PREPARING' (setting accepted_at & preparing_at
-- together for one-tap accept and safe server auto-accept).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.check_order_status_transition()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
    -- Valid state transitions conforming to order_status_enum
    IF OLD.status = 'PENDING' AND NEW.status IN ('ACCEPTED', 'PREPARING', 'CANCELLED') THEN
        IF NEW.status = 'ACCEPTED' THEN
            NEW.accepted_at := COALESCE(NEW.accepted_at, NOW());
        ELSIF NEW.status = 'PREPARING' THEN
            NEW.accepted_at := COALESCE(NEW.accepted_at, NOW());
            NEW.preparing_at := COALESCE(NEW.preparing_at, NOW());
        ELSIF NEW.status = 'CANCELLED' THEN
            NEW.cancelled_at := COALESCE(NEW.cancelled_at, NOW());
        END IF;
        RETURN NEW;
    ELSIF OLD.status = 'ACCEPTED' AND NEW.status IN ('PREPARING', 'CANCELLED') THEN
        IF NEW.status = 'PREPARING' THEN
            NEW.preparing_at := COALESCE(NEW.preparing_at, NOW());
        ELSIF NEW.status = 'CANCELLED' THEN
            NEW.cancelled_at := COALESCE(NEW.cancelled_at, NOW());
        END IF;
        RETURN NEW;
    ELSIF OLD.status = 'PREPARING' AND NEW.status IN ('READY', 'CANCELLED') THEN
        IF NEW.status = 'READY' THEN NEW.ready_at := COALESCE(NEW.ready_at, NOW()); END IF;
        IF NEW.status = 'CANCELLED' THEN NEW.cancelled_at := COALESCE(NEW.cancelled_at, NOW()); END IF;
        RETURN NEW;
    ELSIF OLD.status = 'READY' AND NEW.status IN ('OUT_FOR_DELIVERY', 'COMPLETED') THEN
        IF NEW.status = 'COMPLETED' THEN NEW.completed_at := COALESCE(NEW.completed_at, NOW()); END IF;
        RETURN NEW;
    ELSIF OLD.status = 'OUT_FOR_DELIVERY' AND NEW.status = 'COMPLETED' THEN
        NEW.completed_at := COALESCE(NEW.completed_at, NOW());
        RETURN NEW;
    ELSIF OLD.status = NEW.status THEN
        RETURN NEW;
    ELSE
        RAISE EXCEPTION '400 Bad Request: Invalid order transition from % to %', OLD.status, NEW.status;
    END IF;
END;
$function$;
