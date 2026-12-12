BEGIN;
SET LOCAL lock_timeout = '5s';
SELECT a320_fixture.retire_housemate();
DO $$
BEGIN
  IF (SELECT count(*) FROM auth.users) <> 2
     OR (SELECT count(*) FROM storage.objects) <> 1
     OR (SELECT count(*) FROM public.a320_unrelated) <> 1
     OR (SELECT array_agg(tablename::text ORDER BY tablename) FROM pg_publication_tables
         WHERE pubname = 'supabase_realtime') IS DISTINCT FROM ARRAY['a320_unrelated']
     OR EXISTS (
       SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname LIKE 'tb\_%'
     ) THEN RAISE EXCEPTION 'Retirement did not preserve the required boundary'; END IF;
END;
$$;
COMMIT;
\echo A320_RESTRICT_RETIREMENT_PASS
