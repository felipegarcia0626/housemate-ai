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



SELECT public.fn_adopt_individual_household(pg_temp.fixture(11),pg_temp.fixture(21));
INSERT INTO public.tb_expense_distributions(expense_id,household_member_id,amount,percentage)
VALUES(pg_temp.fixture(44),pg_temp.fixture(32),0,0);
INSERT INTO public.tb_whatsapp_links(id,user_id,sender,status,authorization_version,verified_at)
VALUES(pg_temp.fixture(901),pg_temp.fixture(11),'12025550751','ACTIVE',1,now());

SET CONSTRAINTS ALL IMMEDIATE;
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='69000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
DO $$
DECLARE a jsonb; b jsonb;
BEGIN
 a:=public.fn_agent_web_personal_report(pg_temp.fixture(21),'2026-12-01','2026-12-31',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
 b:=public.fn_personal_finance_summary('2026-12-01','2026-12-31');
 IF a->>'income'<>b->>'income' OR a->>'expense'<>b->>'expense' OR a->>'result'<>b->>'result'
 OR (a->>'expense')::numeric<>600000 OR (a->>'income')::numeric<>3500000
 OR (a->>'result')::numeric<>2900000 OR (a->>'expense_count')::int<>3 THEN RAISE EXCEPTION 'Web consolidated totals mismatch'; END IF;
 a:=public.fn_agent_web_personal_report(pg_temp.fixture(21),'2026-12-01','2026-12-31','expense','C1 Familia',pg_temp.fixture(71),NULL,'MACRO',NULL,NULL,NULL);
 IF (a->>'expense')::numeric<>300000 OR (a->>'expense_count')::int<>1 THEN RAISE EXCEPTION 'Origin/category filter mismatch'; END IF;
 BEGIN
  PERFORM public.fn_agent_web_personal_report(pg_temp.fixture(22),NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
  RAISE EXCEPTION 'Collective context accepted as personal';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
UPDATE public.tb_household_members SET role='MEMBER' WHERE id=pg_temp.fixture(32);
UPDATE public.tb_household_members SET role='OWNER' WHERE id=pg_temp.fixture(34);
SELECT public.fn_leave_household(pg_temp.fixture(1),pg_temp.fixture(22));
SET LOCAL ROLE service_role;
DO $$
DECLARE r jsonb; a jsonb; t uuid:=pg_temp.fixture(900);
BEGIN
 r:=public.fn_claim_whatsapp_event('c35-personal','12025550751','123456',repeat('a',64),t);
 IF r->>'status'<>'CLAIMED' THEN RAISE EXCEPTION 'Claim rejected: %',r; END IF;
 PERFORM public.fn_begin_whatsapp_event('c35-personal',t,1);
 PERFORM public.fn_transition_whatsapp_event_context('c35-personal',t,1,'123456','SET_SELECTION',pg_temp.fixture(21),pg_temp.fixture(31));
 PERFORM public.fn_bind_whatsapp_event_context('c35-personal',t,1);
 a:=public.fn_agent_whatsapp_personal_report('c35-personal',t,1,'2026-12-01','2026-12-31',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
 IF (a->>'expense')::numeric<>600000 OR (a->>'income')::numeric<>3500000
 OR (a->>'expense_count')::int<>3 OR (a->>'result')::numeric<>2900000
 OR NOT EXISTS(SELECT FROM jsonb_array_elements(a->'items') m WHERE (m->>'historical')::boolean)
 THEN RAISE EXCEPTION 'WhatsApp historical personal mismatch: %',a; END IF;
 BEGIN
   PERFORM public.fn_agent_whatsapp_personal_report('c35-personal',t,2,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
   RAISE EXCEPTION 'Stale epoch admitted';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
END $$;
DO $$ BEGIN
 PERFORM public.fn_revoke_whatsapp_link(pg_temp.fixture(1),pg_temp.fixture(901),1);
 BEGIN
   PERFORM public.fn_agent_whatsapp_personal_report('c35-personal',pg_temp.fixture(900),1,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
   RAISE EXCEPTION 'Revoked event admitted';
 EXCEPTION WHEN serialization_failure OR insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF has_function_privilege('authenticated','public.fn_agent_personal_report(uuid,date,date,text,text,uuid,text,text,text,numeric,numeric)','EXECUTE')
 OR has_function_privilege('service_role','public.fn_personal_history_rows_for_actor(uuid,text,uuid,date,date,uuid)','EXECUTE')
 OR has_function_privilege('anon','public.fn_agent_web_personal_report(uuid,date,date,text,text,uuid,text,text,text,numeric,numeric)','EXECUTE')
 THEN RAISE EXCEPTION 'Unexpected direct access'; END IF;
END $$;
-- Isolate the uncapped report from the December fixture and check empty periods.
INSERT INTO public.tb_incomes(household_id,created_by,member_id,amount,income_date,description)
SELECT pg_temp.fixture(21),pg_temp.fixture(31),pg_temp.fixture(31),1,'2027-01-01','C35 volume'
FROM generate_series(1,5001);
SET LOCAL ROLE authenticated;
DO $$ DECLARE a jsonb; BEGIN
 a:=public.fn_agent_web_personal_report(pg_temp.fixture(21),'2027-01-01','2027-01-01','income',NULL,NULL,NULL,NULL,'C35 volume',NULL,NULL);
 IF (a->>'income')::numeric<>5001 OR (a->>'income_count')::int<>5001 OR jsonb_array_length(a->'items')<>6 THEN RAISE EXCEPTION 'Report truncated aggregate or unbounded recent rows'; END IF;
 a:=public.fn_agent_web_personal_report(pg_temp.fixture(21),'2027-02-01','2027-02-02',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
 IF (a->>'income_count')::int<>0 OR (a->>'expense_count')::int<>0 OR (a->>'result')::numeric<>0 THEN RAISE EXCEPTION 'Nonempty empty period'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
