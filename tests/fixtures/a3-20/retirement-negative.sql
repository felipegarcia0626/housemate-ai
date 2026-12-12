SET search_path = pg_catalog;
INSERT INTO a320_fixture.retirement_scope
SELECT 'table', c.oid, format('%I.%I', n.nspname, c.relname)
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> 'a320_unrelated'
UNION ALL
SELECT 'function', p.oid, format('%I.%I(%s)', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid))
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prokind = 'f'
UNION ALL
SELECT 'type', t.oid, format('%I.%I', n.nspname, t.typname)
FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname = 'public' AND t.typtype = 'e';
RESET search_path;

BEGIN;
CREATE VIEW a320_fixture.external_dependency AS SELECT id FROM public.tb_categories;
DO $$
BEGIN
  BEGIN
    PERFORM a320_fixture.retire_housemate();
    RAISE EXCEPTION 'RESTRICT accepted an unrelated dependent';
  EXCEPTION WHEN dependent_objects_still_exist THEN
    IF to_regclass('a320_fixture.external_dependency') IS NULL OR
       to_regclass('public.tb_categories') IS NULL THEN
      RAISE EXCEPTION 'The failed retirement did not preserve its dependencies';
    END IF;
  END;
END;
$$;
ROLLBACK;
\echo A320_RESTRICT_NEGATIVE_PASS
