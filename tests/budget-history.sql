-- Runner prepends transactional P1 seed through SET LOCAL ROLE.
RESET ROLE;
SET CONSTRAINTS ALL DEFERRED;
INSERT INTO public.tb_incomes(id,household_id,created_by,member_id,amount,income_date,description)
 SELECT pg_temp.bid(200+n),pg_temp.bid(21),pg_temp.bid(31),pg_temp.bid(31),v,pg_temp.month_key(-n),'P3'
 FROM (VALUES(12,100),(6,100),(4,200),(3,300),(2,400),(1,5000)) x(n,v);
INSERT INTO public.tb_expenses(id,household_id,created_by,paid_by,category_id,total_amount,expense_date,description,source)
 SELECT pg_temp.bid(300+n),pg_temp.bid(22),pg_temp.bid(32),pg_temp.bid(33),pg_temp.bid(72),200000,pg_temp.month_key(-n),'P3','WEB'
 FROM (VALUES(1),(2),(7)) x(n);
INSERT INTO public.tb_expense_distributions(expense_id,household_member_id,amount,percentage)
 SELECT pg_temp.bid(300+n),pg_temp.bid(m),100000,50 FROM (VALUES(1),(2),(7)) x(n) CROSS JOIN (VALUES(32),(33)) y(m);
SET CONSTRAINTS ALL IMMEDIATE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE h uuid:=pg_temp.bid(21); d date:=pg_temp.month_key(0); r jsonb; c jsonb;
BEGIN
 r:=public.fn_budget_history(h,d,6);
 PERFORM pg_temp.check_budget(r->>'count'='6' AND (r->>'mean')::numeric=1000 AND (r->>'median')::numeric=250 AND (r->>'p25')::numeric=100 AND (r#>>'{months,1,income}')::numeric=0,'stats');
 SELECT j INTO c FROM jsonb_array_elements(r->'limits') j WHERE j->>'id'=pg_temp.bid(72)::text;
 PERFORM pg_temp.check_budget((c->>'average')::numeric=33333.33 AND (c->>'weight')::numeric=100 AND (c->>'variation')::numeric=100 AND c->>'freq'='2','shares');
 PERFORM pg_temp.check_budget((public.fn_budget_history(h,d,6,ARRAY[pg_temp.bid(201)])->>'mean')::numeric=166.67,'exclusion');
 PERFORM pg_temp.check_budget((public.fn_budget_history(h,pg_temp.month_key(2),12)->>'count')='12','future cap');
 PERFORM pg_temp.check_budget((public.fn_budget_history(h,pg_temp.month_key(-1),3)->>'mean')::numeric=300,'historical');
 PERFORM pg_temp.check_budget(public.fn_budget_history(h,pg_temp.month_key(-10),6)->>'median' IS NULL,'short history');
 PERFORM pg_temp.check_budget(public.fn_budget_history(h,d,3)->>'p25' IS NULL AND public.fn_budget_read(h,d)->>'status'='NONE','read only');
 BEGIN
   PERFORM public.fn_budget_history(pg_temp.bid(22),d,3);
   RAISE EXCEPTION 'member';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL request.jwt.claim.sub='77000000-0000-4000-8000-000000000002';
SELECT pg_temp.check_budget((public.fn_budget_history(pg_temp.bid(22),pg_temp.month_key(0),6)#>>'{months,5,expense}')::numeric=200000,'collective');
RESET ROLE;
SELECT public.fn_leave_household(pg_temp.bid(1),pg_temp.bid(22));
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub='77000000-0000-4000-8000-000000000001';
DO $$
DECLARE h uuid:=pg_temp.bid(21);d date:=pg_temp.month_key(0);
BEGIN
 PERFORM pg_temp.check_budget((public.fn_budget_history(h,d,6)#>>'{months,5,expense}')::numeric=100000,'history retained');
 PERFORM pg_temp.check_budget(public.fn_delete_personal_finance_history('expense',pg_temp.bid(301)),'delete attribution');
 PERFORM pg_temp.check_budget((public.fn_budget_history(h,d,6)#>>'{months,5,expense}')::numeric=0,'suppressed');
 BEGIN
 PERFORM public.fn_budget_history(pg_temp.bid(22),d,6);
 RAISE EXCEPTION 'revoked';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
