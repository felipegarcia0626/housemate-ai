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

SET CONSTRAINTS ALL IMMEDIATE;
SET LOCAL request.jwt.claim.sub = '69000000-0000-4000-8000-000000000001';
SET LOCAL request.jwt.claim.role = 'authenticated';
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  first_page jsonb;
  second_page jsonb;
  final_page jsonb;
  filtered jsonb;
  detail jsonb;
BEGIN
  first_page := public.fn_personal_finance_summary('2026-12-01','2026-12-31',p_limit => 1);
  second_page := public.fn_personal_finance_summary('2026-12-01','2026-12-31',p_limit => 1,p_cursor => first_page->'next_cursor');
  final_page := public.fn_personal_finance_summary('2026-12-01','2026-12-31',p_limit => 1,p_cursor => second_page->'next_cursor');
  IF (first_page->>'expense')::numeric IS DISTINCT FROM 600000
     OR (first_page->>'income')::numeric IS DISTINCT FROM 3500000
     OR (first_page->>'result')::numeric IS DISTINCT FROM 2900000
     OR (final_page->>'expense')::numeric IS DISTINCT FROM 600000
     OR first_page#>>'{items,0,id}' IS DISTINCT FROM pg_temp.fixture(43)::text
     OR second_page#>>'{items,0,id}' IS DISTINCT FROM pg_temp.fixture(42)::text
     OR final_page#>>'{items,0,id}' IS DISTINCT FROM pg_temp.fixture(41)::text
     OR final_page->'next_cursor' IS DISTINCT FROM 'null'::jsonb THEN
    RAISE EXCEPTION 'Incorrect totals or pagination';
  END IF;
  detail := public.fn_personal_finance_detail('expense',pg_temp.fixture(43));
  IF detail->>'amount' IS DISTINCT FROM first_page#>>'{items,0,amount}'
     OR (detail->>'original_amount')::numeric IS DISTINCT FROM 400000
     OR detail->>'payer' IS DISTINCT FROM 'C1 member 35'
     OR (detail->>'participation')::numeric IS DISTINCT FROM 25
     OR detail ?| ARRAY['user_id','auth_user_id','created_by','distributions']
     OR public.fn_personal_finance_detail('expense',pg_temp.fixture(44)) IS NOT NULL
     OR public.fn_personal_finance_detail('income',pg_temp.fixture(53)) IS NOT NULL THEN
    RAISE EXCEPTION 'Incorrect or unauthorized detail';
  END IF;
  filtered := public.fn_personal_finance_summary('2026-12-10','2026-12-10',p_category_id => pg_temp.fixture(71));
  IF (filtered->>'expense')::numeric IS DISTINCT FROM 400000
     OR jsonb_array_length(filtered->'by_household') IS DISTINCT FROM 2
     OR jsonb_array_length(filtered->'by_category') IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'Incorrect macro filter or breakdown';
  END IF;
  filtered := public.fn_personal_finance_summary('2026-12-10','2026-12-10',p_category_id => pg_temp.fixture(72));
  IF (filtered->>'expense')::numeric IS DISTINCT FROM 100000 THEN RAISE EXCEPTION 'Historical micro filter'; END IF;
  filtered := public.fn_personal_finance_summary('2026-12-10','2026-12-10',pg_temp.fixture(21),p_uncategorized => true,p_search => '%');
  IF (filtered->>'expense')::numeric IS DISTINCT FROM 200000 THEN RAISE EXCEPTION 'Combined literal filter'; END IF;
  filtered := public.fn_personal_finance_summary('2026-12-11','2026-12-11');
  IF (filtered->>'expense')::numeric IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'Period filter'; END IF;
  BEGIN
    PERFORM public.fn_personal_finance_summary('2026-12-01','2026-12-31',p_order => 'asc',p_cursor => first_page->'next_cursor');
    RAISE EXCEPTION 'Mismatched cursor accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
END;
$$;

DO $$
BEGIN
  IF has_function_privilege('anon','public.fn_personal_finance_detail(text,uuid)','EXECUTE')
     OR has_function_privilege('service_role','public.fn_personal_finance_detail(text,uuid)','EXECUTE')
     OR has_function_privilege('authenticated','public.fn_personal_finance_rows(text,uuid,date,date,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Unexpected executable contract';
  END IF;
END;
$$;

SET LOCAL request.jwt.claim.sub = '69000000-0000-4000-8000-000000000002';
DO $$
DECLARE result jsonb := public.fn_personal_finance_summary('2026-12-01','2026-12-31');
BEGIN
  IF (result->>'expense')::numeric IS DISTINCT FROM 300100
     OR (result->>'income')::numeric IS DISTINCT FROM 800000
     OR public.fn_personal_finance_detail('expense',pg_temp.fixture(41)) IS NOT NULL
     OR public.fn_personal_finance_detail('income',pg_temp.fixture(52)) IS NOT NULL THEN
    RAISE EXCEPTION 'Incorrect data for single-household actor';
  END IF;
END;
$$;

RESET ROLE;
UPDATE public.tb_household_members SET status = 'LEFT' WHERE id = pg_temp.fixture(32);
UPDATE public.tb_household_members SET status = 'REMOVED' WHERE id = pg_temp.fixture(33);
SET LOCAL request.jwt.claim.sub = '69000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
DO $$
DECLARE result jsonb := public.fn_personal_finance_summary('2026-12-01','2026-12-31');
BEGIN
  IF (result->>'expense')::numeric IS DISTINCT FROM 200000
     OR (result->>'income')::numeric IS DISTINCT FROM 3000000
     OR public.fn_personal_finance_detail('expense',pg_temp.fixture(43)) IS NOT NULL THEN
    RAISE EXCEPTION 'Revoked household visible';
  END IF;
END;
$$;

RESET ROLE;
UPDATE public.tb_household_members SET status = 'ACTIVE' WHERE id IN (pg_temp.fixture(32),pg_temp.fixture(33));
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  IF (public.fn_personal_finance_summary('2026-12-01','2026-12-31')->>'result')::numeric IS DISTINCT FROM 2900000 THEN
    RAISE EXCEPTION 'Reactivated membership omitted';
  END IF;
  PERFORM public.fn_update_web_expense(pg_temp.fixture(21),pg_temp.fixture(41), false,NULL,true,'Edited C1 expense',NULL,NULL,NULL,false,NULL,NULL,NULL);
  IF public.fn_personal_finance_detail('expense',pg_temp.fixture(41))->>'description' IS DISTINCT FROM 'Edited C1 expense' THEN
    RAISE EXCEPTION 'Updated expense is stale';
  END IF;
  PERFORM public.fn_delete_web_expense(pg_temp.fixture(21),pg_temp.fixture(41));
  IF public.fn_personal_finance_detail('expense',pg_temp.fixture(41)) IS NOT NULL THEN
    RAISE EXCEPTION 'Deleted expense remains visible';
  END IF;
END;
$$;

RESET ROLE;
-- Inspect the same joined, bounded attribution surface with a synthetic year of income.
INSERT INTO public.tb_incomes(household_id,created_by,member_id,amount,income_date,description)
SELECT pg_temp.fixture(21),pg_temp.fixture(31),pg_temp.fixture(31),1,
       date '2026-01-01' + (n % 365),'C1 plan fixture'
FROM generate_series(1,6000) n;
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT count(*), sum(amount)
FROM public.fn_personal_finance_rows(NULL,NULL,'2026-12-01','2026-12-31',NULL);
SET LOCAL ROLE authenticated;
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)
SELECT public.fn_personal_finance_summary('2026-12-01','2026-12-31',p_kind => 'income');

ROLLBACK;
