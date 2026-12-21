BEGIN;

-- Run on an isolated HouseMate schema with 0069 installed.
CREATE FUNCTION pg_temp.fixture(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('69000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;

INSERT INTO auth.users(id,email,email_confirmed_at) SELECT pg_temp.fixture(n), 'c1-' || n || '@example.test', now() FROM generate_series(1,4) n;
INSERT INTO public.tb_users(id, auth_user_id, display_name, external_identifier)
SELECT pg_temp.fixture(n+10), pg_temp.fixture(n), 'C1 user ' || n, 'c1-fixture-' || n
FROM generate_series(1,4) n;

INSERT INTO public.tb_households(id,name)
VALUES (pg_temp.fixture(21),'C1 Personal'),(pg_temp.fixture(22),'C1 Familia'),(pg_temp.fixture(23),'C1 Amigos');

INSERT INTO public.tb_household_members(id, household_id, user_id, display_name, role, status)
SELECT pg_temp.fixture(member), pg_temp.fixture(household), pg_temp.fixture(person),
       'C1 member ' || member, member_role, 'ACTIVE'
FROM (VALUES (31,21,11,'OWNER'),(32,22,11,'OWNER'),(33,23,11,'MEMBER'),
             (34,22,12,'MEMBER'),(35,23,13,'OWNER'),(36,23,14,'MEMBER'))
     AS fixtures(member,household,person,member_role);

INSERT INTO public.tb_categories(id,name,movement_type,level,parent_id,is_active)
VALUES (pg_temp.fixture(71),'C1 macro','EXPENSE','MACRO',NULL,true),
       (pg_temp.fixture(72),'C1 historical micro','EXPENSE','MICRO',pg_temp.fixture(71),false);

INSERT INTO public.tb_expenses(id,household_id,created_by,paid_by,category_id,total_amount,expense_date,description,source)
VALUES (pg_temp.fixture(41),pg_temp.fixture(21),pg_temp.fixture(31),pg_temp.fixture(31),NULL,200000,'2026-12-10','Personal % literal','WEB'),
       (pg_temp.fixture(42),pg_temp.fixture(22),pg_temp.fixture(32),pg_temp.fixture(32),pg_temp.fixture(71),600000,'2026-12-10','Familia','WEB'),
       (pg_temp.fixture(43),pg_temp.fixture(23),pg_temp.fixture(35),pg_temp.fixture(35),pg_temp.fixture(72),400000,'2026-12-10','Amigos','WEB'),
       (pg_temp.fixture(44),pg_temp.fixture(22),pg_temp.fixture(32),pg_temp.fixture(32),NULL,100,'2026-12-10','No own share','WEB');

INSERT INTO public.tb_expense_distributions(expense_id,household_member_id,amount,percentage)
SELECT pg_temp.fixture(expense),pg_temp.fixture(member),amount,percentage
FROM (VALUES (41,31,200000,100),(42,32,300000,50),(42,34,300000,50),
             (43,33,100000,25),(43,35,300000,75),(44,34,100,100)) AS fixtures(expense,member,amount,percentage);

INSERT INTO public.tb_incomes(id,household_id,created_by,member_id,amount,income_date,description)
SELECT pg_temp.fixture(id),pg_temp.fixture(household),pg_temp.fixture(member),pg_temp.fixture(member),amount,'2026-12-10','C1 income'
FROM (VALUES (51,21,31,3000000),(52,22,32,500000),(53,22,34,800000)) AS fixtures(id,household,member,amount);

INSERT INTO public.tb_pending_proposals(id,household_id,conversation_key,operation_type,payload,status)
VALUES (pg_temp.fixture(61),pg_temp.fixture(21),'c1-awaiting','CREATE_EXPENSE','{"amount":999999}','AWAITING_CONFIRMATION');



-- October is the immediately preceding equal-length window for November.
INSERT INTO public.tb_incomes(household_id,created_by,member_id,amount,income_date,description)
VALUES (pg_temp.fixture(21),pg_temp.fixture(31),pg_temp.fixture(31),100,'2026-10-15','Previous fixture');
SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='69000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;

DO $$
DECLARE e uuid;
BEGIN
 e:=public.fn_create_web_expense(pg_temp.fixture(21),NULL,NULL,NULL,'Automatic',105.37,'2026-11-15','Fixture', '[]',NULL);
 IF (public.fn_personal_finance_detail('expense',e)->>'amount')::numeric IS DISTINCT FROM 105.37
    OR (public.fn_personal_finance_detail('expense',e)->>'participation')::numeric IS DISTINCT FROM 100 THEN
   RAISE EXCEPTION 'Single member did not receive the full exact expense';
 END IF;
 BEGIN
   PERFORM public.fn_create_web_expense(pg_temp.fixture(22),NULL,NULL,NULL,'Forbidden default',100,current_date,NULL,'[]',NULL);
   RAISE EXCEPTION 'Automatic assignment accepted multiple active members';
 EXCEPTION WHEN invalid_parameter_value THEN NULL;
 END;
END $$;
RESET ROLE;
UPDATE public.tb_household_members SET status='LEFT' WHERE id=pg_temp.fixture(34);
SET LOCAL ROLE authenticated;
DO $$
DECLARE e uuid;
BEGIN
 e:=public.fn_create_web_expense(pg_temp.fixture(22),NULL,NULL,NULL,'Now single',80,'2026-11-15',NULL,'[]',NULL);
 IF (public.fn_personal_finance_detail('expense',e)->>'participation')::numeric IS DISTINCT FROM 100 THEN
   RAISE EXCEPTION 'Inactive member was counted';
 END IF;
END $$;
RESET ROLE;
INSERT INTO public.tb_incomes(household_id,created_by,member_id,amount,income_date,description)
SELECT pg_temp.fixture(21),pg_temp.fixture(31),pg_temp.fixture(31),1.01,'2026-11-15','Volume fixture ' || n
FROM generate_series(1,1000) n;
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  page jsonb;
  row_data jsonb;
  token jsonb;
  seen uuid[] := ARRAY[]::uuid[];
BEGIN
 LOOP
  page := public.fn_personal_finance_summary('2026-11-01','2026-11-30',p_kind=>'income',p_cursor=>token);
  IF (page->>'income')::numeric IS DISTINCT FROM 1010
     OR (page->>'expense')::numeric IS DISTINCT FROM 185.37
     OR (page->'previous'->>'income')::numeric IS DISTINCT FROM 100
     OR jsonb_array_length(page->'items') > 25
     OR (SELECT sum((x->>'amount')::numeric) FROM jsonb_array_elements(page->'by_week') x WHERE x->>'kind'='income') IS DISTINCT FROM 1010 THEN
    RAISE EXCEPTION 'Page totals or dashboard aggregates changed';
  END IF;
  FOR row_data IN SELECT * FROM jsonb_array_elements(page->'items') LOOP
    IF (row_data->>'id')::uuid=ANY(seen) THEN RAISE EXCEPTION 'Duplicated tied date movement'; END IF;
    seen := array_append(seen,(row_data->>'id')::uuid);
  END LOOP;
  EXIT WHEN jsonb_typeof(page->'next_cursor')='null';
  token := page->'next_cursor';
 END LOOP;
 IF cardinality(seen)<>1000 THEN RAISE EXCEPTION 'Pagination lost tied date movements'; END IF;
 IF (public.fn_personal_finance_summary('2026-11-01','2026-11-30',p_search=>'Volume fixture 1')->>'count')::int IS DISTINCT FROM 112 THEN
   RAISE EXCEPTION 'Search by description lost income rows';
 END IF;
END $$;

RESET ROLE;
INSERT INTO public.tb_incomes(household_id,created_by,member_id,amount,income_date,description)
SELECT pg_temp.fixture(21),pg_temp.fixture(31),pg_temp.fixture(31),1.01,d,'Volume fixture'
FROM (VALUES ('2027-01-10'::date,100),('2027-02-10'::date,500)) AS volume(d,n)
CROSS JOIN LATERAL generate_series(1,volume.n);
SET LOCAL ROLE authenticated;
DO $$
DECLARE t record; page jsonb;
BEGIN
 FOR t IN SELECT * FROM (VALUES ('2027-01-10'::date,100),('2027-02-10'::date,500)) v(d,n) LOOP
   page := public.fn_personal_finance_summary(t.d,t.d,p_kind=>'income',p_household_id=>pg_temp.fixture(21));
   IF (page->>'count')::int IS DISTINCT FROM t.n OR (page->>'income')::numeric IS DISTINCT FROM t.n*1.01
      OR jsonb_array_length(page->'items') IS DISTINCT FROM 25 OR page->'next_cursor' = 'null'::jsonb THEN
     RAISE EXCEPTION 'Incorrect bounded page and full totals for % fixture rows',t.n;
   END IF;
 END LOOP;
END $$;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;