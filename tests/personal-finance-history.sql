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
-- The owner cannot leave. Transfer the fixture household to B first.
UPDATE public.tb_household_members SET role='MEMBER' WHERE id=pg_temp.fixture(32);
UPDATE public.tb_household_members SET role='OWNER' WHERE id=pg_temp.fixture(34);

SAVEPOINT failed_exit;
SELECT public.fn_leave_household(pg_temp.fixture(1),pg_temp.fixture(22));
ROLLBACK TO SAVEPOINT failed_exit;
DO $$ BEGIN
  IF EXISTS (SELECT FROM public.tb_personal_finance_history) THEN RAISE EXCEPTION 'Capture survived rollback'; END IF;
END $$;

SELECT public.fn_leave_household(pg_temp.fixture(1),pg_temp.fixture(22));
SELECT public.fn_remove_household_member(pg_temp.fixture(3),pg_temp.fixture(23),pg_temp.fixture(33));
UPDATE public.tb_expenses SET description='Later edit' WHERE id=pg_temp.fixture(42);
DELETE FROM public.tb_expenses WHERE id=pg_temp.fixture(43);
INSERT INTO public.tb_incomes(household_id,created_by,member_id,amount,income_date,description)
VALUES (pg_temp.fixture(22),pg_temp.fixture(34),pg_temp.fixture(32),700000,'2026-12-10','After exit');

SET LOCAL request.jwt.claim.role = 'authenticated';
SET LOCAL request.jwt.claim.sub = '69000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  s jsonb := public.fn_personal_finance_summary('2026-12-01','2026-12-31',p_limit=>1);
  d jsonb := public.fn_personal_finance_detail('expense',pg_temp.fixture(42));
  options jsonb := public.fn_personal_finance_filter_options();
BEGIN
  IF (s->>'expense')::numeric IS DISTINCT FROM 600000 OR (s->>'income')::numeric IS DISTINCT FROM 3500000
     OR (s->>'result')::numeric IS DISTINCT FROM 2900000
     OR s#>>'{items,0,historical}' IS DISTINCT FROM 'true'
     OR d->>'description' IS DISTINCT FROM 'Familia'
     OR (d->>'original_amount')::numeric IS DISTINCT FROM 600000
     OR (d->>'participation')::numeric IS DISTINCT FROM 50
     OR d->>'payer' IS NOT NULL
     OR jsonb_array_length(options->'households') IS DISTINCT FROM 3
     OR (public.fn_personal_finance_summary('2026-12-01','2026-12-31',pg_temp.fixture(23))->>'expense')::numeric IS DISTINCT FROM 100000
     OR (public.fn_personal_finance_summary('2026-12-01','2026-12-31',p_cursor=>s->'next_cursor')->>'expense')::numeric IS DISTINCT FROM 600000
     OR has_table_privilege('authenticated','public.tb_personal_finance_history','SELECT')
     OR has_function_privilege('anon','public.fn_delete_personal_finance_history(text,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Incorrect frozen history, authorization, filters or pagination';
  END IF;
END
$$;
SET LOCAL request.jwt.claim.sub = '69000000-0000-4000-8000-000000000002';
DO $$ BEGIN
  IF public.fn_delete_personal_finance_history('income',pg_temp.fixture(52))
     OR public.fn_personal_finance_detail('income',pg_temp.fixture(52)) IS NOT NULL THEN
    RAISE EXCEPTION 'Other user history exposed';
  END IF;
END $$;
SET LOCAL request.jwt.claim.sub = '69000000-0000-4000-8000-000000000001';
DO $$ BEGIN
  IF NOT public.fn_delete_personal_finance_history('income',pg_temp.fixture(52)) THEN
    RAISE EXCEPTION 'Own history could not be removed';
  END IF;
  IF public.fn_personal_finance_detail('income',pg_temp.fixture(52)) IS NOT NULL THEN
    RAISE EXCEPTION 'Deleted history still visible';
  END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM public.tb_incomes WHERE id=pg_temp.fixture(52)) THEN
    RAISE EXCEPTION 'Historical deletion removed operational income';
  END IF;
END $$;

UPDATE public.tb_household_members SET status='ACTIVE' WHERE id IN (pg_temp.fixture(32),pg_temp.fixture(33));
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF (public.fn_personal_finance_summary('2026-12-01','2026-12-31')->>'expense')::numeric IS DISTINCT FROM 600000
     OR public.fn_personal_finance_detail('expense',pg_temp.fixture(42))->>'historical' IS DISTINCT FROM 'false'
     OR public.fn_personal_finance_detail('expense',pg_temp.fixture(43))->>'historical' IS DISTINCT FROM 'true'
     OR public.fn_personal_finance_detail('income',pg_temp.fixture(52))->>'historical' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'Re-entry duplication or live priority failure';
  END IF;
END $$;
RESET ROLE;
SELECT public.fn_leave_household(pg_temp.fixture(1),pg_temp.fixture(22));
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF public.fn_personal_finance_detail('income',pg_temp.fixture(52)) IS NOT NULL
     OR public.fn_personal_finance_detail('expense',pg_temp.fixture(42))->>'description' IS DISTINCT FROM 'Later edit' THEN
    RAISE EXCEPTION 'Suppressed history restored or second capture stale';
  END IF;
END $$;
RESET ROLE;

-- Owner-only retirement preparation and deletion of a synthetic shared household.
INSERT INTO public.tb_incomes(id,household_id,created_by,member_id,amount,income_date,description)
VALUES (pg_temp.fixture(55),pg_temp.fixture(23),pg_temp.fixture(33),pg_temp.fixture(33),123,'2026-12-10','Retirement fixture');
SELECT public.fn_capture_personal_history_before_household_retirement(pg_temp.fixture(23));
DELETE FROM public.tb_incomes WHERE household_id=pg_temp.fixture(23);
DELETE FROM public.tb_notifications WHERE household_id=pg_temp.fixture(23);
DELETE FROM public.tb_pending_proposals WHERE household_id=pg_temp.fixture(23);
DELETE FROM public.tb_household_members WHERE household_id=pg_temp.fixture(23);
DELETE FROM public.tb_households WHERE id=pg_temp.fixture(23);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF public.fn_personal_finance_detail('expense',pg_temp.fixture(43))->>'historical' IS DISTINCT FROM 'true' OR (public.fn_personal_finance_detail('income',pg_temp.fixture(55))->>'amount')::numeric IS DISTINCT FROM 123 THEN
    RAISE EXCEPTION 'Household retirement lost own history';
  END IF;
END $$;
ROLLBACK;
