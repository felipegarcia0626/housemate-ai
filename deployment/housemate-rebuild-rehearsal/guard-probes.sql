SELECT a320_fixture.guard_perimeter();
DO $$
DECLARE probe text;
BEGIN
 FOREACH probe IN ARRAY ARRAY[
   'ALTER TABLE public.tb_categories RENAME TO categories_missing',
   'CREATE FUNCTION public.a353_unexpected(integer) RETURNS integer LANGUAGE sql AS ''SELECT 1''',
   'ALTER TABLE public.tb_categories ADD COLUMN a353_changed integer',
   'CREATE VIEW public.a353_dependent AS SELECT id FROM public.tb_categories',
   'CREATE VIEW storage.a353_protected_dependent AS SELECT id FROM public.tb_categories'
 ]
 LOOP
   BEGIN
     EXECUTE probe;
     PERFORM a320_fixture.guard_perimeter();
     RAISE EXCEPTION 'Negative guard probe unexpectedly passed: %',probe;
   EXCEPTION WHEN SQLSTATE 'P3501' THEN
     RAISE NOTICE 'Guard rejected %',probe;
   END;
   IF EXISTS (TABLE a320_fixture.protected_state EXCEPT TABLE a320_fixture.original_protected_state) THEN
     RAISE EXCEPTION 'Protected state changed during a negative probe';
   END IF;
 END LOOP;
END;
$$;

-- Same definition under a new OID, in a scratch schema with an incoming edge.
BEGIN;
CREATE VIEW storage.a353_oid_probe AS SELECT id FROM public.tb_categories;
CREATE TEMP TABLE a353_oid_projection AS TABLE a320_fixture.perimeter_projection;
DROP VIEW storage.a353_oid_probe RESTRICT;
CREATE VIEW storage.a353_oid_probe AS SELECT id FROM public.tb_categories;
DO $$
BEGIN
 IF EXISTS (TABLE a320_fixture.perimeter_projection EXCEPT ALL TABLE a353_oid_projection)
 OR EXISTS (TABLE a353_oid_projection EXCEPT ALL TABLE a320_fixture.perimeter_projection)
 THEN RAISE EXCEPTION 'OID-only replacement changed the projection'; END IF;
END;
$$;
ROLLBACK;
SELECT a320_fixture.guard_perimeter();
