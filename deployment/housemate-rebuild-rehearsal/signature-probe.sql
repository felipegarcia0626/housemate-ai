SET search_path=pg_catalog;
DO $$
DECLARE before_oid oid := 'public.fn_set_updated_at()'::regprocedure;
BEGIN
  BEGIN
    ALTER FUNCTION public.fn_set_updated_at() RENAME TO a353_original_signature;
    CREATE FUNCTION public.fn_set_updated_at(integer) RETURNS integer LANGUAGE sql AS 'SELECT $1';
    IF to_regprocedure('public.fn_set_updated_at()') IS NOT NULL
       OR to_regprocedure('public.fn_set_updated_at(integer)') IS NULL THEN
      RAISE EXCEPTION 'Fixture did not substitute the expected signature';
    END IF;
    PERFORM a320_fixture.guard_perimeter();
    RAISE EXCEPTION 'Guard accepted a substituted signature';
  EXCEPTION WHEN SQLSTATE 'P3501' THEN
    RAISE NOTICE 'Signature substitution rejected before retirement';
  END;
  IF to_regprocedure('public.fn_set_updated_at()')::oid IS DISTINCT FROM before_oid
     OR to_regprocedure('public.fn_set_updated_at(integer)') IS NOT NULL
     OR EXISTS (TABLE a320_fixture.protected_state EXCEPT TABLE a320_fixture.original_protected_state)
  THEN RAISE EXCEPTION 'Signature probe did not preserve the initial state'; END IF;
  PERFORM a320_fixture.guard_perimeter();
END;
$$;
