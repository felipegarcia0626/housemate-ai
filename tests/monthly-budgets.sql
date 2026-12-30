BEGIN;
-- P1 fixtures are synthetic. All monetary comparisons use numeric, including fractions.
CREATE FUNCTION pg_temp.bid(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
 SELECT ('77000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
CREATE FUNCTION pg_temp.month_key(n int) RETURNS date LANGUAGE sql STABLE AS $$
 SELECT (date_trunc('month',statement_timestamp() AT TIME ZONE 'America/Bogota')+make_interval(months=>n))::date
$$;
CREATE FUNCTION pg_temp.check_budget(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'P1: %',label; END IF; END $$;
CREATE FUNCTION pg_temp.line(n integer,v numeric,k text DEFAULT 'FIXED') RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_build_object('category_id',pg_temp.bid(n),'kind',k,'value',v)
$$;
CREATE FUNCTION pg_temp.config() RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_build_object('method','MANUAL','base',4000000,'status','TEMPLATE',
   'saving',jsonb_build_object('kind','PERCENT','value',15),
   'allocations',jsonb_build_array(pg_temp.line(71,20,'PERCENT'),pg_temp.line(72,150000),
      pg_temp.line(73,100000),pg_temp.line(80,400000),pg_temp.line(82,200000)))
$$;
CREATE FUNCTION pg_temp.detail(doc jsonb, n integer) RETURNS jsonb LANGUAGE sql AS $$
 SELECT x FROM jsonb_array_elements(doc->'categories') x WHERE x->>'id'=pg_temp.bid(n)::text
$$;
CREATE FUNCTION pg_temp.refuse(h integer,mon date,v bigint,cfg jsonb,expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    PERFORM public.fn_budget_save(pg_temp.bid(h),mon,v,cfg);
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE=expected THEN RETURN; END IF;
    RAISE;
  END;
  RAISE EXCEPTION 'Expected refusal %',expected;
END $$;

INSERT INTO auth.users(id,email,email_confirmed_at)
 SELECT pg_temp.bid(i),'p1-'||i||'@example.test',now() FROM generate_series(1,4) i;
INSERT INTO public.tb_users(id,auth_user_id,display_name,external_identifier)
 SELECT pg_temp.bid(i+10),pg_temp.bid(i),'P1 actor '||i,'p1-budget-user-'||i FROM generate_series(1,4) i;
INSERT INTO public.tb_households(id,name,individual_owner_user_id)
 VALUES(pg_temp.bid(21),'Mis finanzas',pg_temp.bid(11)),(pg_temp.bid(22),'P1 colectivo',NULL),
       (pg_temp.bid(23),'P1 aislado',NULL),(pg_temp.bid(24),'Mis finanzas',pg_temp.bid(12));
INSERT INTO public.tb_household_members(id,household_id,user_id,display_name,role,status)
 SELECT pg_temp.bid(m),pg_temp.bid(h),pg_temp.bid(u),'P1 member '||m,r,'ACTIVE'
 FROM (VALUES (31,21,11,'OWNER'),(32,22,11,'MEMBER'),(33,22,12,'OWNER'),(34,23,13,'OWNER'),
              (35,24,12,'OWNER'),(36,22,14,'MEMBER')) x(m,h,u,r);
INSERT INTO public.tb_categories(id,name,movement_type,level,parent_id,is_active)
 SELECT pg_temp.bid(n),label,kind,CASE WHEN parent IS NULL THEN 'MACRO' ELSE 'MICRO' END,pg_temp.bid(parent),n<>85
 FROM (VALUES (71,'P1 Alimentación','EXPENSE',NULL),(72,'P1 Domicilios','EXPENSE',71),
   (73,'P1 Cafeterías','EXPENSE',71),(74,'P1 Mercado','EXPENSE',71),(75,'P1 Restaurantes','EXPENSE',71),
   (76,'P1 Mecato','EXPENSE',71),(80,'P1 Transporte','EXPENSE',NULL),(81,'P1 Ocio','EXPENSE',NULL),
   (82,'P1 Alcohol','EXPENSE',81),(83,'P1 Otros','EXPENSE',81),(84,'P1 Salario','INCOME',NULL),
   (85,'P1 Inactiva','EXPENSE',71)) v(n,label,kind,parent);
INSERT INTO public.tb_expenses(id,household_id,created_by,paid_by,category_id,total_amount,expense_date,description,source)
 SELECT pg_temp.bid(i),pg_temp.bid(21),pg_temp.bid(31),pg_temp.bid(31),pg_temp.bid(c),amount,pg_temp.month_key(0),'P1 personal','WEB'
 FROM (VALUES (41,72,165000),(42,73,40000),(43,74,200000),(44,75,90000),(45,76,25000)) x(i,c,amount);
INSERT INTO public.tb_expense_distributions(expense_id,household_member_id,amount,percentage)
 SELECT id,pg_temp.bid(31),total_amount,100 FROM public.tb_expenses WHERE household_id=pg_temp.bid(21);
INSERT INTO public.tb_incomes(id,household_id,created_by,member_id,amount,income_date,description)
 SELECT pg_temp.bid(i),pg_temp.bid(h),pg_temp.bid(m),pg_temp.bid(m),amount,pg_temp.month_key(0),'P1 income'
 FROM (VALUES (51,21,31,3000000),(52,22,32,500000),(53,22,33,800000),(54,24,35,9000000)) x(i,h,m,amount);
SET CONSTRAINTS ALL IMMEDIATE;
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='77000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;

DO $$
DECLARE h uuid:=pg_temp.bid(21); d date:=pg_temp.month_key(0); cfg jsonb:=pg_temp.config();
  res jsonb; first_id uuid; doc jsonb; alt jsonb;
BEGIN
  PERFORM pg_temp.check_budget(NOT has_table_privilege('authenticated','public.tb_budget_plans','SELECT')
    AND NOT has_table_privilege('service_role','public.tb_budget_allocations','INSERT')
    AND NOT has_function_privilege('anon','public.fn_budget_read(uuid,date)','EXECUTE')
    AND NOT has_function_privilege('authenticated','public.fn_budget_scope(uuid,boolean)','EXECUTE'),'private grants');
  PERFORM pg_temp.check_budget(public.fn_budget_read(h,NULL) IS NULL,'template absent');
  PERFORM pg_temp.refuse(21,d,0,NULL,'P0002');
  PERFORM pg_temp.refuse(21,d+1,0,NULL,'22023');
  PERFORM pg_temp.refuse(21,pg_temp.month_key(-1),0,NULL,'22023');
  PERFORM pg_temp.refuse(22,d,0,NULL,'42501');
  PERFORM pg_temp.refuse(23,d,0,NULL,'42501');
  BEGIN PERFORM public.fn_budget_read(pg_temp.bid(24),d); RAISE EXCEPTION 'private plan exposed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM public.fn_budget_save(h,NULL,0,cfg);
  res:=public.fn_budget_save(h,d,0,NULL);
  first_id:=(res->>'id')::uuid;
  PERFORM pg_temp.check_budget((res->>'created')::boolean AND (public.fn_budget_save(h,d,0,NULL)->>'id')::uuid=first_id,'materialization');
  PERFORM public.fn_budget_save(h,d,1,cfg||'{"status":"ACTIVE"}');
  doc:=public.fn_budget_read(h,d);
  PERFORM pg_temp.check_budget(doc->>'scope'='PERSONAL' AND doc->>'status'='ACTIVE'
   AND (doc->>'expected_income')::numeric=4000000 AND (doc->>'actual_income')::numeric=3500000
   AND (doc->>'assigned')::numeric=1400000 AND (doc->>'unassigned')::numeric=2000000
   AND (doc->>'planned_saving')::numeric=600000 AND (doc->>'actual_expense')::numeric=520000
   AND (doc->>'covered')::numeric=520000 AND (doc->>'uncovered')::numeric=0
   AND (doc#>>'{global,available}')::numeric=880000,'global oracle');
  PERFORM pg_temp.check_budget((pg_temp.detail(doc,71)->>'spent')::numeric=520000
   AND (pg_temp.detail(doc,71)->>'available')::numeric=280000
   AND (pg_temp.detail(doc,72)->>'available')::numeric=-15000
   AND pg_temp.detail(doc,72)->>'state'='EXCEEDED'
   AND (pg_temp.detail(doc,73)->>'available')::numeric=60000
   AND pg_temp.detail(doc,74)->>'state'='UNBUDGETED'
   AND (pg_temp.detail(doc,81)->>'spent')::numeric=0,'hierarchy oracle');
  -- P5.1.2: one saved macro, its child, another macro and an independent child.
  FOR i IN 0..2 LOOP
    alt := cfg || jsonb_build_object('status','ACTIVE','allocations',jsonb_build_array(
      pg_temp.line(71,800000),pg_temp.line(72,CASE WHEN i=2 THEN 180000 ELSE 150000 END),
      pg_temp.line(80,CASE WHEN i=0 THEN 400000 ELSE 450000 END),pg_temp.line(82,200000)));
    PERFORM public.fn_budget_save(h,pg_temp.month_key(6),i,alt);
    res:=public.fn_budget_read(h,pg_temp.month_key(6));
    PERFORM pg_temp.check_budget((res->>'assigned')::numeric=CASE WHEN i=0 THEN 1400000 ELSE 1450000 END
      AND (pg_temp.detail(res,71)->>'value')::numeric=800000
      AND (pg_temp.detail(res,82)->>'value')::numeric=200000
      AND (pg_temp.detail(res,72)->>'value')::numeric=CASE WHEN i=2 THEN 180000 ELSE 150000 END,'P5.1.2 complete totals');
  END LOOP;
  PERFORM pg_temp.refuse(21,d,1,cfg||'{"status":"DRAFT"}','40001');
  FOREACH alt IN ARRAY ARRAY[
    jsonb_build_array(pg_temp.line(71,100),pg_temp.line(71,200)),
    jsonb_build_array(pg_temp.line(84,1)),jsonb_build_array(pg_temp.line(85,10)),
    jsonb_build_array(pg_temp.line(71,-1)),jsonb_build_array(pg_temp.line(71,0.001)),
    jsonb_build_array(pg_temp.line(71,101,'PERCENT')),jsonb_build_array(pg_temp.line(999,10))]
  LOOP
    PERFORM pg_temp.refuse(21,d,2,cfg||jsonb_build_object('status','DRAFT','allocations',alt),'22023');
  END LOOP;
  PERFORM pg_temp.check_budget(public.fn_budget_read(h,d)=doc,'full rollback after failed replacements');
  PERFORM public.fn_budget_save(h,NULL,1,cfg||'{"base":2000000}');
  PERFORM pg_temp.check_budget(public.fn_budget_read(h,d)=doc,'template edit changed materialized month');
  PERFORM public.fn_budget_save(h,pg_temp.month_key(1),0,NULL);
  PERFORM pg_temp.check_budget((public.fn_budget_read(h,pg_temp.month_key(1))->>'assigned')::numeric=1000000,'next month snapshot');
  alt:=cfg||'{"status":"DRAFT","base":100000}';
  PERFORM public.fn_budget_save(h,pg_temp.month_key(2),0,alt);
  PERFORM pg_temp.refuse(21,pg_temp.month_key(2),1,alt||'{"status":"ACTIVE"}','23514');
  PERFORM pg_temp.check_budget((public.fn_budget_read(h,pg_temp.month_key(2))->>'unassigned')::numeric<0,'overallocated draft');
  alt:='{"method":"FREE","status":"ACTIVE","allocations":[]}';
  PERFORM pg_temp.refuse(21,pg_temp.month_key(2),1,alt||'{"saving":{"kind":"PERCENT","value":15}}','22023');
  PERFORM pg_temp.refuse(21,pg_temp.month_key(2),1,alt||jsonb_build_object('allocations',jsonb_build_array(pg_temp.line(71,10,'PERCENT'))),'22023');
  PERFORM public.fn_budget_save(h,pg_temp.month_key(2),1,alt||jsonb_build_object('allocations',jsonb_build_array(pg_temp.line(71,0),pg_temp.line(72,20))));
  res:=public.fn_budget_read(h,pg_temp.month_key(2));
  PERFORM pg_temp.check_budget(res->>'unassigned' IS NULL AND (res->>'assigned')::numeric=0
   AND (pg_temp.detail(res,71)->>'inconsistent')::boolean AND pg_temp.detail(res,71)->>'state'='REACHED'
   AND pg_temp.detail(res,71)->>'used_percent' IS NULL,'zero and free');
  PERFORM public.fn_budget_save(h,pg_temp.month_key(2),2,alt);
  PERFORM pg_temp.check_budget(pg_temp.detail(public.fn_budget_read(h,pg_temp.month_key(2)),71)->>'state'='UNBUDGETED','remove rule');
  PERFORM public.fn_budget_save(h,pg_temp.month_key(3),0,'{"method":"MANUAL","base":"0.05","status":"ACTIVE","saving":{"kind":"PERCENT","value":"10"},"allocations":[]}');
  PERFORM pg_temp.check_budget((public.fn_budget_read(h,pg_temp.month_key(3))->>'planned_saving')::numeric=0.01,'exact half-cent rounding');
END $$;
RESET ROLE;
-- Additional limits and ACL checks are rolled back before the shared fixture.
SAVEPOINT p1_boundary;
SET LOCAL ROLE authenticated;
DO $$
DECLARE h uuid:=pg_temp.bid(21); d date:=pg_temp.month_key(0); doc jsonb;
BEGIN
  PERFORM pg_temp.check_budget(NOT has_table_privilege('authenticated','public.tb_budget_allocations','UPDATE')
    AND NOT has_table_privilege('anon','public.tb_budget_plans','SELECT')
    AND NOT has_function_privilege('service_role','public.fn_budget_save(uuid,date,bigint,jsonb)','EXECUTE'),
    'restricted surface');
  PERFORM pg_temp.refuse(21,d,2,'{"method":"MANUAL","base":100,"status":"ACTIVE","saving":{"kind":"FIXED","value":101},"allocations":[]}','23514');
  PERFORM pg_temp.refuse(21,d,2,'{"method":"FREE","status":"ACTIVE","actor_id":"unexpected","allocations":[]}','22023');
  PERFORM public.fn_budget_save(h,d,2,jsonb_build_object('method','FREE','status','ACTIVE',
    'saving',jsonb_build_object('kind','FIXED','value',100),
    'allocations',jsonb_build_array(pg_temp.line(72,0),pg_temp.line(73,40000))));
  doc:=public.fn_budget_read(h,d);
  PERFORM pg_temp.check_budget((doc->>'assigned')::numeric=40000 AND (doc->>'covered')::numeric=205000
    AND (doc->>'planned_saving')::numeric=100 AND (doc->>'uncovered')::numeric=315000
    AND (pg_temp.detail(doc,72)->>'available')::numeric=-165000
    AND pg_temp.detail(doc,72)->>'used_percent' IS NULL AND pg_temp.detail(doc,72)->>'state'='EXCEEDED'
    AND pg_temp.detail(doc,73)->>'state'='REACHED','fixed saving, zero spent against and exact limit');
  BEGIN PERFORM public.fn_budget_read(pg_temp.bid(23),d); RAISE EXCEPTION 'foreign resource';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
ROLLBACK TO SAVEPOINT p1_boundary;

-- The other member pays. The third active member has no share.
SET CONSTRAINTS ALL DEFERRED;
INSERT INTO public.tb_expenses(id,household_id,created_by,paid_by,category_id,total_amount,expense_date,description,source)
 VALUES (pg_temp.bid(46),pg_temp.bid(22),pg_temp.bid(33),pg_temp.bid(33),pg_temp.bid(82),200000,pg_temp.month_key(0),'P1 50/50','WEB');
INSERT INTO public.tb_expense_distributions(expense_id,household_member_id,amount,percentage)
 VALUES(pg_temp.bid(46),pg_temp.bid(32),100000,50),(pg_temp.bid(46),pg_temp.bid(33),100000,50),
       (pg_temp.bid(46),pg_temp.bid(36),0,0);
SET CONSTRAINTS ALL IMMEDIATE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE d date:=pg_temp.month_key(0); h uuid:=pg_temp.bid(21); shared uuid:=pg_temp.bid(22);
  p jsonb:=public.fn_budget_read(h,d); c jsonb:=public.fn_budget_read(shared,d);
BEGIN
  PERFORM pg_temp.check_budget((p->>'actual_expense')::numeric=620000 AND (pg_temp.detail(p,82)->>'spent')::numeric=100000
    AND (pg_temp.detail(p,81)->>'spent')::numeric=100000 AND (p->>'covered')::numeric=620000,'own quota independent of payer');
  PERFORM pg_temp.check_budget(c->>'scope'='COLLECTIVE' AND (c->>'actual_expense')::numeric=200000
    AND (c->>'actual_income')::numeric=1300000 AND (c->>'uncovered')::numeric=200000 AND c->>'status'='NONE','collective scope');
  PERFORM pg_temp.refuse(22,d,0,pg_temp.config()||'{"status":"ACTIVE"}','42501');
END $$;
SET LOCAL request.jwt.claim.sub='77000000-0000-4000-8000-000000000004';
SELECT set_config('p1.personal',public.fn_ensure_individual_household()::text,true);
SELECT pg_temp.check_budget(public.fn_personal_finance_detail('expense',pg_temp.bid(46)) IS NULL,'zero share excluded from detail');
SELECT pg_temp.check_budget((public.fn_budget_read(current_setting('p1.personal')::uuid,pg_temp.month_key(0))->>'actual_expense')::numeric=0,'no attribution');
SET LOCAL request.jwt.claim.sub='77000000-0000-4000-8000-000000000002';
DO $$
DECLARE d date:=pg_temp.month_key(0); h uuid:=pg_temp.bid(22); doc jsonb;
BEGIN
  PERFORM public.fn_budget_save(h,d,0,jsonb_build_object('method','FREE','status','ACTIVE',
    'allocations',jsonb_build_array(pg_temp.line(82,250000))));
  doc:=public.fn_budget_read(h,d);
  PERFORM pg_temp.check_budget((doc->>'assigned')::numeric=250000 AND (doc->>'covered')::numeric=200000
    AND pg_temp.detail(doc,82)->>'state'='NEAR_LIMIT' AND (doc#>>'{global,used_percent}')::numeric=80,'owner and 80 percent');
  PERFORM pg_temp.refuse(21,d,2,pg_temp.config()||'{"status":"ACTIVE"}','42501');
END $$;
RESET ROLE;

-- Retroactive operations use financial dates; ordinary expenses can exceed a limit.
SET CONSTRAINTS ALL DEFERRED;
INSERT INTO public.tb_expenses(id,household_id,created_by,paid_by,category_id,total_amount,expense_date,description,source)
 SELECT pg_temp.bid(i),pg_temp.bid(21),pg_temp.bid(31),pg_temp.bid(31),pg_temp.bid(c),amount,pg_temp.month_key(1)-1,'P1 uncovered','WEB'
 FROM (VALUES(47,71,300000),(48,NULL,10000),(49,83,30000)) v(i,c,amount);
INSERT INTO public.tb_expense_distributions(expense_id,household_member_id,amount,percentage)
 SELECT id,pg_temp.bid(31),total_amount,100 FROM public.tb_expenses WHERE id IN (pg_temp.bid(47),pg_temp.bid(48),pg_temp.bid(49));
SET CONSTRAINTS ALL IMMEDIATE;
SET LOCAL request.jwt.claim.sub='77000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
DO $$
DECLARE p jsonb:=public.fn_budget_read(pg_temp.bid(21),pg_temp.month_key(0));
BEGIN
  PERFORM pg_temp.check_budget((p->>'actual_expense')::numeric=960000 AND (p->>'covered')::numeric=920000
    AND (p->>'uncovered')::numeric=40000 AND (p->>'uncategorized')::numeric=10000
    AND (pg_temp.detail(p,71)->>'available')::numeric=-20000
    AND (pg_temp.detail(p,81)->>'spent')::numeric=130000 AND pg_temp.detail(p,81)->>'state'='UNBUDGETED','direct macro, micro-only and uncovered');
END $$;
RESET ROLE;
UPDATE public.tb_expenses SET expense_date=pg_temp.month_key(1),category_id=pg_temp.bid(80) WHERE id=pg_temp.bid(47);
UPDATE public.tb_incomes SET amount=3100000 WHERE id=pg_temp.bid(51);
SET CONSTRAINTS ALL DEFERRED;
UPDATE public.tb_expenses SET total_amount=240000 WHERE id=pg_temp.bid(46);
UPDATE public.tb_expense_distributions SET amount=CASE WHEN household_member_id=pg_temp.bid(32) THEN 60000 ELSE 180000 END,
  percentage=CASE WHEN household_member_id=pg_temp.bid(32) THEN 25 ELSE 75 END
  WHERE expense_id=pg_temp.bid(46) AND household_member_id IN (pg_temp.bid(32),pg_temp.bid(33));
SET CONSTRAINTS ALL IMMEDIATE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE p jsonb:=public.fn_budget_read(pg_temp.bid(21),pg_temp.month_key(0));
  next_month jsonb:=public.fn_budget_read(pg_temp.bid(21),pg_temp.month_key(1));
BEGIN
  PERFORM pg_temp.check_budget((p->>'actual_expense')::numeric=620000 AND (p->>'actual_income')::numeric=3600000
    AND (p->>'expected_income')::numeric=4000000 AND (p->>'version')::int=2
    AND (pg_temp.detail(next_month,80)->>'spent')::numeric=300000 AND (pg_temp.detail(next_month,71)->>'spent')::numeric=0,'edits and calendar boundary');
END $$;
RESET ROLE;
DELETE FROM public.tb_expenses WHERE id=pg_temp.bid(49);
DELETE FROM public.tb_incomes WHERE id=pg_temp.bid(51);
UPDATE public.tb_categories SET name='P1 renamed',is_active=false WHERE id=pg_temp.bid(72);
SELECT public.fn_leave_household(pg_temp.bid(1),pg_temp.bid(22));
UPDATE public.tb_expenses SET category_id=pg_temp.bid(80) WHERE id=pg_temp.bid(46);
SET LOCAL ROLE authenticated;
DO $$
DECLARE d date:=pg_temp.month_key(0); p jsonb:=public.fn_budget_read(pg_temp.bid(21),d);
BEGIN
  PERFORM pg_temp.check_budget((p->>'actual_expense')::numeric=590000 AND (p->>'actual_income')::numeric=500000
   AND (pg_temp.detail(p,82)->>'spent')::numeric=60000 AND pg_temp.detail(p,72)->>'name'='P1 Domicilios'
   AND pg_temp.detail(p,72)->>'active'='false','preserved history, deletion and labels');
  BEGIN PERFORM public.fn_budget_read(pg_temp.bid(22),d); RAISE EXCEPTION 'Access after leaving';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM pg_temp.check_budget(public.fn_delete_personal_finance_history('income',pg_temp.bid(52)),'suppress own historical income');
  PERFORM pg_temp.check_budget((public.fn_budget_read(pg_temp.bid(21),d)->>'actual_income')::numeric=0,'suppressed income');
END $$;
RESET ROLE;
UPDATE public.tb_household_members SET status='ACTIVE' WHERE id=pg_temp.bid(32);
SET LOCAL ROLE authenticated;
DO $$
DECLARE d date:=pg_temp.month_key(0); p jsonb:=public.fn_budget_read(pg_temp.bid(21),d);
BEGIN
  PERFORM pg_temp.check_budget((p->>'actual_expense')::numeric=590000 AND (p->>'actual_income')::numeric=500000
   AND (pg_temp.detail(p,82)->>'spent')::numeric=0 AND (pg_temp.detail(p,80)->>'spent')::numeric=60000,'rejoin live wins once');
END $$;
RESET ROLE;
SELECT public.fn_remove_household_member(pg_temp.bid(2),pg_temp.bid(22),pg_temp.bid(32));
SET LOCAL ROLE authenticated;
DO $$
DECLARE d date:=pg_temp.month_key(0); h uuid:=pg_temp.bid(21);
BEGIN
  PERFORM pg_temp.check_budget((public.fn_budget_read(h,d)->>'actual_income')::numeric=0,'no restoration of deleted history');
  PERFORM pg_temp.check_budget(public.fn_delete_personal_finance_history('expense',pg_temp.bid(46)),'suppress historical expense');
  PERFORM pg_temp.check_budget((public.fn_budget_read(h,d)->>'actual_expense')::numeric=530000,'history suppressed');
  BEGIN PERFORM public.fn_budget_read(pg_temp.bid(22),d); RAISE EXCEPTION 'Access after removal';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
UPDATE public.tb_household_members SET role='MEMBER' WHERE id=pg_temp.bid(33);
UPDATE public.tb_household_members SET role='OWNER' WHERE id=pg_temp.bid(36);
SET LOCAL request.jwt.claim.sub='77000000-0000-4000-8000-000000000002';
SET LOCAL ROLE authenticated;
SELECT pg_temp.refuse(22,pg_temp.month_key(0),1,'{"method":"FREE","status":"ACTIVE","allocations":[]}','42501');
SELECT pg_temp.check_budget((public.fn_budget_read(pg_temp.bid(22),pg_temp.month_key(0))->>'assigned')::numeric=250000,'former owner retains read only');
RESET ROLE;
UPDATE auth.users SET email_confirmed_at=NULL WHERE id=pg_temp.bid(2);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN PERFORM public.fn_budget_read(pg_temp.bid(22),pg_temp.month_key(0)); RAISE EXCEPTION 'Ineligible actor';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

-- Deterministic, bounded local sample. No external requests or transactions.
SET CONSTRAINTS ALL DEFERRED;
INSERT INTO public.tb_expenses(id,household_id,created_by,paid_by,category_id,total_amount,expense_date,description,source)
 SELECT pg_temp.bid(i),pg_temp.bid(21),pg_temp.bid(31),pg_temp.bid(31),pg_temp.bid(73),1.23,
   pg_temp.month_key(4)+(i%28),'P1 bounded sample','WEB' FROM generate_series(200,439) i;
INSERT INTO public.tb_expense_distributions(expense_id,household_member_id,amount,percentage)
 SELECT pg_temp.bid(i),pg_temp.bid(31),1.23,100 FROM generate_series(200,439) i;
SET CONSTRAINTS ALL IMMEDIATE;
SET LOCAL request.jwt.claim.sub='77000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
DO $$
DECLARE started timestamptz; doc jsonb; cfg jsonb;
BEGIN
  cfg:=jsonb_build_object('method','FREE','status','ACTIVE','allocations',jsonb_build_array(pg_temp.line(71,300),pg_temp.line(73,200)));
  PERFORM public.fn_budget_save(pg_temp.bid(21),pg_temp.month_key(4),0,cfg);
  started:=clock_timestamp();
  doc:=public.fn_budget_read(pg_temp.bid(21),pg_temp.month_key(4));
  PERFORM pg_temp.check_budget((doc->>'actual_expense')::numeric=295.20 AND (doc->>'covered')::numeric=295.20
     AND (doc#>>'{global,used_percent}')::numeric=98.40 AND (pg_temp.detail(doc,73)->>'spent')::numeric=295.20,'240 movements');
  PERFORM set_config('p1.duration_ms',(extract(epoch FROM clock_timestamp()-started)*1000)::text,true);
  PERFORM set_config('p1.bytes',octet_length(doc::text)::text,true);
END $$;
SELECT current_setting('p1.duration_ms') AS p1_ms,current_setting('p1.bytes') AS p1_bytes;
RESET ROLE;
ROLLBACK;
