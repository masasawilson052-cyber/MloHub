-- P10-4: Pin search_path on handle_customer_default_address (SECURITY DEFINER trigger)
CREATE OR REPLACE FUNCTION public.handle_customer_default_address()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.is_default = TRUE THEN
        UPDATE public.customer_saved_addresses
        SET is_default = FALSE
        WHERE customer_id = NEW.customer_id AND id != NEW.id;
    END IF;
    RETURN NEW;
END;
$$;
