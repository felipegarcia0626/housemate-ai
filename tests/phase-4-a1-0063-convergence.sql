\ir ../database/migrations/0063_reconcile_user_identifier_and_pending_proposal_version.sql

DO $assert_converged$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM pg_catalog.pg_attribute AS a
     WHERE a.attrelid = 'public.tb_users'::regclass
       AND a.attname = 'external_identifier'
       AND NOT a.attisdropped
       AND a.attnotnull
  ) THEN
    RAISE EXCEPTION '0063 convergence left external_identifier NOT NULL';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM pg_catalog.pg_attribute AS a
      JOIN pg_catalog.pg_attrdef AS d
        ON d.adrelid = a.attrelid
       AND d.adnum = a.attnum
     WHERE a.attrelid = 'public.tb_pending_proposals'::regclass
       AND a.attname = 'version'
       AND a.atttypid = 'pg_catalog.int8'::regtype
       AND a.attnotnull
       AND lower(regexp_replace(
         pg_catalog.pg_get_expr(d.adbin, d.adrelid),
         '[[:space:]()]', '', 'g'
       )) IN ('1', '1::bigint', '1::int8', '1::pg_catalog.int8')
       AND NOT a.attisdropped
  ) OR NOT EXISTS (
    SELECT 1
      FROM pg_catalog.pg_constraint AS c
     WHERE c.conrelid = 'public.tb_pending_proposals'::regclass
       AND c.conname = 'ck_tb_pending_proposals_version_positive'
       AND c.contype = 'c'
       AND c.convalidated
  ) OR NOT EXISTS (
    SELECT 1
      FROM pg_catalog.pg_trigger AS t
     WHERE t.tgrelid = 'public.tb_pending_proposals'::regclass
       AND t.tgname = 'trg_tb_pending_proposals_set_monotonic_version'
       AND t.tgenabled = 'O'
       AND NOT t.tgisinternal
  ) OR pg_catalog.to_regprocedure(
       'public.fn_set_pending_proposal_version()'
     ) IS NULL THEN
    RAISE EXCEPTION '0063 convergence did not preserve the complete 0056 version contract';
  END IF;
END;
$assert_converged$;

SELECT 'PASS migration 0063 is a no-op on the complete 0001-0062 local contract' AS result;
