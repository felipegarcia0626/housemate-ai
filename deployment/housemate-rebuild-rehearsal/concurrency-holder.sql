BEGIN;
SET LOCAL search_path=pg_catalog;
SELECT pg_advisory_xact_lock(353,1);
LOCK TABLE public.tb_categories IN ACCESS EXCLUSIVE MODE;
SELECT a320_fixture.guard_perimeter();
SELECT pg_sleep(8);
SELECT a320_fixture.guard_perimeter();
ROLLBACK;
