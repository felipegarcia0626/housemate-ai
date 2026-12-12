DO $$
BEGIN
  IF (SELECT count(*) FROM public.tb_households) <> 1
     OR EXISTS (SELECT FROM public.tb_household_members)
     OR EXISTS (
       SELECT FROM pg_attribute
       WHERE attrelid='public.tb_household_members'::regclass
         AND attname IN ('role','status') AND NOT attisdropped
     )
  THEN RAISE EXCEPTION 'Partial 0030 changed data or committed DDL'; END IF;
END;
$$;
\echo A321_PARTIAL_REJECTED_AND_ROLLED_BACK
