BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='5s';
SELECT pg_advisory_xact_lock(353, 1);
-- This delta only describes a fresh fixture followed by a sealed prefix.
INSERT INTO a320_fixture.retirement_scope
SELECT * FROM a320_fixture.public_roots
EXCEPT SELECT * FROM a320_fixture.protected_roots;
DO $$
DECLARE names text;
BEGIN
  IF EXISTS (SELECT FROM pg_stat_activity WHERE datname=current_database()
    AND pid<>pg_backend_pid() AND backend_type='client backend')
  THEN RAISE EXCEPTION 'Exclusive maintenance session required'; END IF;
  SELECT string_agg(identity, ', ' ORDER BY identity) INTO STRICT names
  FROM a320_fixture.retirement_scope WHERE kind='table';
  EXECUTE 'LOCK TABLE ' || names || ' IN ACCESS EXCLUSIVE MODE';
  PERFORM a320_fixture.guard_perimeter();
END;
$$;
SELECT 'A353_SCOPE ' || jsonb_build_object('kind',kind,'identity',identity,'oid',oid)::text
FROM a320_fixture.retirement_scope ORDER BY kind,identity;

CREATE TABLE a320_fixture.personal(id uuid PRIMARY KEY, name text, created_at timestamptz);
CREATE TABLE a320_fixture.profile(id uuid PRIMARY KEY, display_name text, external_identifier text, created_at timestamptz, auth_user_id uuid);
CREATE TABLE a320_fixture.member(id uuid PRIMARY KEY, household_id uuid, user_id uuid, display_name text, created_at timestamptz, role text, status text);
INSERT INTO public.tb_households(id,name) VALUES ('10000000-0000-4000-8000-000000000001','Personal');
INSERT INTO public.tb_users(id,display_name,external_identifier,auth_user_id)
VALUES ('20000000-0000-4000-8000-000000000001','Synthetic','a353-fixture','00000000-0000-4000-8000-000000000101');
INSERT INTO public.tb_household_members(id,household_id,user_id,display_name,role,status)
VALUES ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Synthetic','OWNER','ACTIVE');
INSERT INTO a320_fixture.personal SELECT id,name,created_at FROM public.tb_households;
INSERT INTO a320_fixture.profile SELECT id,display_name,external_identifier,created_at,auth_user_id FROM public.tb_users;
INSERT INTO a320_fixture.member SELECT id,household_id,user_id,display_name,created_at,role,status FROM public.tb_household_members;
INSERT INTO public.tb_incomes(household_id,created_by,member_id,amount,income_date,description)
SELECT household_id,id,id,100,current_date,'discard-me' FROM a320_fixture.member;
INSERT INTO public.tb_receipts(household_id,conversation_key,storage_path,original_filename,mime_type)
SELECT id,'discard-me','fixture/receipt','synthetic.pdf','application/pdf' FROM a320_fixture.personal;
CREATE VIEW a320_fixture.external_dependency AS SELECT id FROM public.tb_categories;
DO $$
BEGIN
  BEGIN
    PERFORM a320_fixture.retire_housemate();
    RAISE EXCEPTION 'RESTRICT accepted an unrelated dependent';
  EXCEPTION WHEN dependent_objects_still_exist THEN
    IF to_regclass('a320_fixture.external_dependency') IS NULL
       OR to_regclass('public.tb_categories') IS NULL THEN
      RAISE EXCEPTION 'Failed retirement did not preserve its dependencies';
    END IF;
  END;
END;
$$;
DROP VIEW a320_fixture.external_dependency RESTRICT;
SELECT a320_fixture.guard_perimeter();
SELECT a320_fixture.retire_housemate();
DO $$
BEGIN
  IF EXISTS (TABLE a320_fixture.public_roots EXCEPT TABLE a320_fixture.protected_roots)
    OR EXISTS (TABLE a320_fixture.protected_roots EXCEPT TABLE a320_fixture.public_roots)
    OR EXISTS (TABLE a320_fixture.protected_state EXCEPT TABLE a320_fixture.original_protected_state)
  THEN RAISE EXCEPTION 'Unexpected retirement impact'; END IF;
END;
$$;
COMMIT;
