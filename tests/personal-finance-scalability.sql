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




-- Explicit zero allocations regardless of payer and a positive 0.01 share
-- whose percentage rounds to zero. Existing source rows remain untouched.
INSERT INTO public.tb_expenses(id,household_id,created_by,paid_by,total_amount,expense_date,source,description)
VALUES (pg_temp.fixture(45),pg_temp.fixture(22),pg_temp.fixture(32),pg_temp.fixture(32),100,'2026-12-10','WEB','Zero paid by me'),
       (pg_temp.fixture(46),pg_temp.fixture(22),pg_temp.fixture(32),pg_temp.fixture(34),100,'2026-12-10','WEB','Zero paid by other'),
       (pg_temp.fixture(47),pg_temp.fixture(22),pg_temp.fixture(32),pg_temp.fixture(34),100000,'2026-12-10','WEB','Tiny positive');
INSERT INTO public.tb_expense_distributions(expense_id,household_member_id,amount,percentage)
SELECT pg_temp.fixture(e),pg_temp.fixture(m),amount,pct FROM
(VALUES(45,32,0,0),(45,34,100,100),(46,32,0,0),(46,34,100,100),(47,32,.01,0),(47,34,99999.99,100)) v(e,m,amount,pct);
INSERT INTO public.tb_expense_items(expense_id,name,total_amount,category_id)
VALUES (pg_temp.fixture(42),'Category split',100,pg_temp.fixture(72));

SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;

SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='69000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
DO $$
DECLARE report jsonb; collective jsonb;
BEGIN
 report:=public.fn_personal_finance_summary('2026-12-01','2026-12-31');
 IF (report->>'expense')::numeric<>600000.01 OR (report->>'count')::int<>6
 OR public.fn_personal_finance_detail('expense',pg_temp.fixture(45)) IS NOT NULL
 OR public.fn_personal_finance_detail('expense',pg_temp.fixture(46)) IS NOT NULL
 OR (public.fn_personal_finance_detail('expense',pg_temp.fixture(47))->>'amount')::numeric<>.01
 OR (public.fn_personal_finance_detail('expense',pg_temp.fixture(47))->>'participation')::numeric<>0 THEN
   RAISE EXCEPTION 'Economic relevance mismatch: %',report;
 END IF;
 collective:=public.fn_household_dashboard_aggregate(pg_temp.fixture(22),'2026-12-01','2026-12-31');
 IF (collective->>'expense')::numeric<>700300 OR (collective->>'expense_count')::int<>5
 OR (collective->>'total_assigned')::numeric<>700300 THEN RAISE EXCEPTION 'Collective amounts changed: %',collective; END IF;
 IF (SELECT sum((d->>'amount')::numeric) FROM jsonb_array_elements(collective->'by_day') d WHERE d->>'kind'='expense')<>700300 THEN RAISE EXCEPTION 'Collective series mismatch'; END IF;
 IF (SELECT (c->>'amount')::numeric FROM jsonb_array_elements(collective->'by_category') c WHERE c->>'category_id'=pg_temp.fixture(72)::text)<>100
 OR (SELECT (c->>'amount')::numeric FROM jsonb_array_elements(collective->'by_category') c WHERE c->>'category_id'=pg_temp.fixture(71)::text)<>599900
 THEN RAISE EXCEPTION 'Collective category item/remainder mismatch'; END IF;
 IF (public.fn_personal_finance_summary('2026-12-01','2026-12-31',p_household_id=>pg_temp.fixture(23),p_category_id=>pg_temp.fixture(71),p_search=>'Amigos')->>'expense')::numeric<>100000 THEN RAISE EXCEPTION 'Combined filter mismatch'; END IF;
 IF jsonb_array_length(public.fn_personal_finance_summary('2026-08-01','2026-08-31')->'by_day')<>0 THEN RAISE EXCEPTION 'Empty range mismatch'; END IF;
 BEGIN
   PERFORM public.fn_household_dashboard_aggregate(pg_temp.fixture(999),'2026-12-01','2026-12-31');
   RAISE EXCEPTION 'Foreign household accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

UPDATE public.tb_expense_distributions SET amount=CASE WHEN household_member_id=pg_temp.fixture(32) THEN 25 ELSE 75 END,
 percentage=CASE WHEN household_member_id=pg_temp.fixture(32) THEN 25 ELSE 75 END WHERE expense_id=pg_temp.fixture(45);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF (public.fn_personal_finance_detail('expense',pg_temp.fixture(45))->>'amount')::numeric<>25 THEN RAISE EXCEPTION 'Positive transition missing'; END IF;
END $$;
RESET ROLE;
UPDATE public.tb_expense_distributions SET amount=CASE WHEN household_member_id=pg_temp.fixture(32) THEN 0 ELSE 100 END,
 percentage=CASE WHEN household_member_id=pg_temp.fixture(32) THEN 0 ELSE 100 END WHERE expense_id=pg_temp.fixture(45);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF public.fn_personal_finance_detail('expense',pg_temp.fixture(45)) IS NOT NULL THEN RAISE EXCEPTION 'Zero transition visible'; END IF;
END $$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
UPDATE public.tb_household_members SET role='MEMBER' WHERE id=pg_temp.fixture(32);
UPDATE public.tb_household_members SET role='OWNER' WHERE id=pg_temp.fixture(34);
SELECT public.fn_leave_household(pg_temp.fixture(1),pg_temp.fixture(22));
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF public.fn_personal_finance_detail('expense',pg_temp.fixture(45)) IS NOT NULL
 OR NOT (public.fn_personal_finance_detail('expense',pg_temp.fixture(42))->>'historical')::boolean
 OR (public.fn_personal_finance_summary('2026-12-01','2026-12-31')->>'expense')::numeric<>600000.01 THEN RAISE EXCEPTION 'Historical relevance mismatch'; END IF;
END $$;
RESET ROLE;
SET CONSTRAINTS ALL DEFERRED;

DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM public.tb_personal_finance_history WHERE id=pg_temp.fixture(45) AND (snapshot->>'amount')::numeric=0)
 OR NOT EXISTS(SELECT FROM public.tb_expenses WHERE id=pg_temp.fixture(45))
 OR NOT EXISTS(SELECT FROM public.tb_expense_distributions WHERE expense_id=pg_temp.fixture(45) AND household_member_id=pg_temp.fixture(32) AND amount=0)
 THEN RAISE EXCEPTION 'Historical or operational source disappeared'; END IF;
END $$;

-- Incremental volumes in a single transaction, distributed across two active households,
-- two categories and two calendar months. Each iteration verifies independently
-- calculated totals and day counts and reports bytes and elapsed milliseconds.
DO $$
DECLARE n int; last_n int:=0; started timestamptz; elapsed numeric; report jsonb; collective jsonb;
BEGIN
 FOR n IN SELECT unnest(ARRAY[1000,5000,5001,10000,50000]) LOOP
   INSERT INTO public.tb_expenses(id,household_id,created_by,paid_by,category_id,total_amount,expense_date,source,description)
   SELECT pg_temp.fixture(1000000+i),pg_temp.fixture(CASE WHEN i%2=0 THEN 21 ELSE 23 END),
     pg_temp.fixture(CASE WHEN i%2=0 THEN 31 ELSE 33 END),pg_temp.fixture(CASE WHEN i%2=0 THEN 31 ELSE 33 END),
     CASE WHEN i%2=0 THEN NULL ELSE pg_temp.fixture(72) END,1.01,
     date '2026-11-01'+(i%60),'WEB','Scale'
   FROM generate_series(last_n+1,n) i;
   INSERT INTO public.tb_expense_distributions(expense_id,household_member_id,amount,percentage)
   SELECT pg_temp.fixture(1000000+i),pg_temp.fixture(CASE WHEN i%2=0 THEN 31 ELSE 33 END),1.01,100
   FROM generate_series(last_n+1,n) i;
   INSERT INTO public.tb_incomes(id,household_id,created_by,member_id,amount,income_date,description)
   SELECT pg_temp.fixture(2000000+i),pg_temp.fixture(CASE WHEN i%2=0 THEN 21 ELSE 23 END),
     pg_temp.fixture(CASE WHEN i%2=0 THEN 31 ELSE 33 END),pg_temp.fixture(CASE WHEN i%2=0 THEN 31 ELSE 33 END),
     2.03,date '2026-11-01'+(i%60),'Scale'
   FROM generate_series(last_n+1,n) i;
   SET LOCAL ROLE authenticated;
   started:=clock_timestamp();
   report:=public.fn_personal_finance_summary('2026-11-01','2026-12-31',p_search=>'Scale',p_limit=>6);
   elapsed:=extract(epoch FROM clock_timestamp()-started)*1000;
   IF (report->>'expense')::numeric<>n*1.01 OR (report->>'income')::numeric<>n*2.03
   OR (SELECT sum((d->>'amount')::numeric) FROM jsonb_array_elements(report->'by_day') d WHERE d->>'kind'='expense')<>n*1.01
   OR (SELECT sum((d->>'count')::int) FROM jsonb_array_elements(report->'by_day') d WHERE d->>'kind'='income')<>n
   OR jsonb_array_length(report->'items')<>6 THEN RAISE EXCEPTION 'Scale mismatch at %',n; END IF;
   RAISE NOTICE 'PERSONAL n=% (each type), day_points=%, bytes=%, ms=%', n,jsonb_array_length(report->'by_day'),octet_length(report::text),round(elapsed,2);
   started:=clock_timestamp();
   collective:=public.fn_household_dashboard_aggregate(pg_temp.fixture(21),'2026-11-01','2026-12-31');
   elapsed:=extract(epoch FROM clock_timestamp()-started)*1000;
   IF (collective->>'expense')::numeric<>200000+(n/2)*1.01 OR (collective->>'income')::numeric<>3000000+(n/2)*2.03
     OR (SELECT sum((d->>'amount')::numeric) FROM jsonb_array_elements(collective->'by_day') d WHERE d->>'kind'='expense')<>(collective->>'expense')::numeric
     THEN RAISE EXCEPTION 'Collective scale mismatch at %',n; END IF;
   RAISE NOTICE 'COLLECTIVE n=% (each type), day_points=%, bytes=%, ms=%', n/2,jsonb_array_length(collective->'by_day'),octet_length(collective::text),round(elapsed,2);
   RESET ROLE;
   last_n:=n;
 END LOOP;
END $$;
ROLLBACK;
