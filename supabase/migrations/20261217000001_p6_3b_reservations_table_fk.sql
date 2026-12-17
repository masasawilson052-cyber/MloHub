-- ============================================================================
-- P6-3b: Add missing foreign key reservations.table_id -> restaurant_tables(id)
-- so PostgREST relationship embeds restaurant_tables(label) succeed.
-- ============================================================================

DO $$
DECLARE
    v_cleaned INTEGER := 0;
BEGIN
    UPDATE public.reservations r
    SET table_id = NULL
    WHERE r.table_id IS NOT NULL
      AND NOT EXISTS (
          SELECT 1 FROM public.restaurant_tables t WHERE t.id = r.table_id
      );
    GET DIAGNOSTICS v_cleaned = ROW_COUNT;
    RAISE NOTICE 'p6_3b_reservations_table_fk: cleared % orphan table_id row(s)', v_cleaned;
END $$;

ALTER TABLE public.reservations
    DROP CONSTRAINT IF EXISTS reservations_table_id_fkey;

ALTER TABLE public.reservations
    ADD CONSTRAINT reservations_table_id_fkey
    FOREIGN KEY (table_id)
    REFERENCES public.restaurant_tables(id)
    ON DELETE SET NULL
    NOT VALID;

ALTER TABLE public.reservations
    VALIDATE CONSTRAINT reservations_table_id_fkey;

CREATE INDEX IF NOT EXISTS idx_reservations_table_id
    ON public.reservations(table_id);

NOTIFY pgrst, 'reload schema';
