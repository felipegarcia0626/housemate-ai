BEGIN;

CREATE FUNCTION pg_temp.h014_id(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('76000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;

INSERT INTO auth.users(id,email,email_confirmed_at) VALUES (pg_temp.h014_id(1),'h014@example.test',now());
INSERT INTO public.tb_users(id,auth_user_id,display_name,external_identifier)
VALUES(pg_temp.h014_id(2),pg_temp.h014_id(1),'H014 actor','h014-fixture');
INSERT INTO public.tb_households(id,name) VALUES(pg_temp.h014_id(3),'H014 household');
INSERT INTO public.tb_household_members(id,household_id,user_id,display_name,role,status)
VALUES(pg_temp.h014_id(4),pg_temp.h014_id(3),pg_temp.h014_id(2),'H014 actor','OWNER','ACTIVE');
INSERT INTO public.tb_categories(id,name,movement_type,level,parent_id,is_active)
VALUES(pg_temp.h014_id(5),'H014 expense macro','EXPENSE','MACRO',NULL,true),
(pg_temp.h014_id(6),'H014 expense micro','EXPENSE','MICRO',pg_temp.h014_id(5),true),
(pg_temp.h014_id(7),'H014 income macro','INCOME','MACRO',NULL,true),
(pg_temp.h014_id(8),'H014 income micro','INCOME','MICRO',pg_temp.h014_id(7),true);

CREATE FUNCTION pg_temp.h014_payload(kind text, amount numeric, locked boolean)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE presented jsonb; persistence jsonb; field text;
BEGIN
 IF kind='CREATE_EXPENSE' THEN
  field:='expense';
  presented:=jsonb_build_object('paidByMemberId',pg_temp.h014_id(4),'totalAmount',amount,'expenseDate','2026-12-22','description','H014 expense','categoryId',pg_temp.h014_id(6),'receiptId',NULL,'merchant',NULL,'items','[]'::jsonb,'splits',jsonb_build_array(jsonb_build_object('householdMemberId',pg_temp.h014_id(4),'percentage',100.00)));
  persistence:=jsonb_build_object('householdId',pg_temp.h014_id(3),'createdBy',pg_temp.h014_id(4),'paidByMemberId',pg_temp.h014_id(4),'categoryId',pg_temp.h014_id(6),'receiptId',NULL,'merchant',NULL,'totalAmount',amount,'expenseDate','2026-12-22','description','H014 expense','source','WEB','items','[]'::jsonb,'distributions',jsonb_build_array(jsonb_build_object('householdMemberId',pg_temp.h014_id(4),'amount',amount,'percentage',100.00)));
 ELSE
  field:='income';
  presented:=jsonb_build_object('memberId',pg_temp.h014_id(4),'amount',amount,'incomeDate','2026-12-22','description','H014 income','categoryId',pg_temp.h014_id(8));
  persistence:=presented||jsonb_build_object('householdId',pg_temp.h014_id(3),'createdBy',pg_temp.h014_id(4));
 END IF;
 IF locked THEN
  presented:=presented||'{"pendingCorrection":{"changes":[{"field":"amount","value":"invalid"}],"field":"amount","prompt":"Indica el monto"}}'::jsonb;
 END IF;
 RETURN jsonb_build_object('actorMemberId',pg_temp.h014_id(4),'source','WEB',field,presented,'_web_confirmation',jsonb_build_object('presented',presented,'persistence',persistence));
END
$$;

SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='76000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;

DO $test$
DECLARE
 kind public.pending_operation_type;
 proposal jsonb; changed jsonb; outcome jsonb;
 household uuid:=pg_temp.h014_id(3);
 conversation text:='web:'||household::text||':'||pg_temp.h014_id(4)::text;
 pid uuid;
 old_version bigint; locked_version bigint;
BEGIN
 FOREACH kind IN ARRAY ARRAY['CREATE_EXPENSE','CREATE_INCOME']::public.pending_operation_type[] LOOP
  proposal:=public.fn_create_web_pending_proposal(household,conversation,kind,pg_temp.h014_payload(kind::text,50000,false));
  pid:=(proposal->>'id')::uuid;
  old_version:=(proposal->>'version')::bigint;
  changed:=public.fn_update_web_pending_proposal(pid,household,conversation,kind,old_version,pg_temp.h014_payload(kind::text,50000,true));
  locked_version:=(changed->>'version')::bigint;
  IF locked_version<>old_version+1 THEN RAISE EXCEPTION 'Lock did not advance version'; END IF;
  BEGIN
   IF kind='CREATE_EXPENSE' THEN PERFORM public.fn_confirm_web_pending_expense(pid,household,old_version);
   ELSE PERFORM public.fn_confirm_web_pending_income(pid,household,old_version); END IF;
   RAISE EXCEPTION 'Stale confirmation unexpectedly succeeded';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  BEGIN
   IF kind='CREATE_EXPENSE' THEN PERFORM public.fn_confirm_web_pending_expense(pid,household,locked_version);
   ELSE PERFORM public.fn_confirm_web_pending_income(pid,household,locked_version); END IF;
   RAISE EXCEPTION 'Incomplete correction unexpectedly confirmed';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
  IF public.fn_get_web_active_pending_proposal(household,conversation)->>'version'<>locked_version::text THEN RAISE EXCEPTION 'Blocked confirmation changed proposed version'; END IF;
  changed:=public.fn_update_web_pending_proposal(pid,household,conversation,kind,locked_version,pg_temp.h014_payload(kind::text,10000,false));
  IF kind='CREATE_EXPENSE' THEN outcome:=public.fn_confirm_web_pending_expense(pid,household,(changed->>'version')::bigint);
  ELSE outcome:=public.fn_confirm_web_pending_income(pid,household,(changed->>'version')::bigint); END IF;
  IF outcome->>'status'<>'CREATED' THEN RAISE EXCEPTION 'Corrected proposal not confirmed: %',outcome; END IF;
  IF kind='CREATE_EXPENSE' THEN outcome:=public.fn_confirm_web_pending_expense(pid,household,(changed->>'version')::bigint);
  ELSE outcome:=public.fn_confirm_web_pending_income(pid,household,(changed->>'version')::bigint); END IF;
  IF outcome->>'status'<>'ALREADY_COMPLETED' THEN RAISE EXCEPTION 'Repeated confirmation not idempotent'; END IF;
  RAISE NOTICE 'PASS 0076 % stale and locked verification, correction and idempotency', kind;
 END LOOP;
END;
$test$;

RESET ROLE;

DO $verify$
BEGIN
 IF (SELECT count(*) FROM public.tb_expenses WHERE household_id=pg_temp.h014_id(3))<>1 OR
    (SELECT sum(total_amount) FROM public.tb_expenses WHERE household_id=pg_temp.h014_id(3))<>10000 OR
    (SELECT sum(d.amount) FROM public.tb_expense_distributions d JOIN public.tb_expenses e ON e.id=d.expense_id WHERE e.household_id=pg_temp.h014_id(3))<>10000 OR
    (SELECT count(*) FROM public.tb_incomes WHERE household_id=pg_temp.h014_id(3))<>1 OR
    (SELECT sum(amount) FROM public.tb_incomes WHERE household_id=pg_temp.h014_id(3))<>10000 THEN
  RAISE EXCEPTION 'Unexpected amount or duplicate after correction';
 END IF;
 RAISE NOTICE 'PASS 0076 blocked confirmation rolled back and corrected amounts only persist once';
END;
$verify$;

INSERT INTO public.tb_whatsapp_links(id,user_id,sender,status,authorization_version,verified_at)
VALUES(pg_temp.h014_id(90),pg_temp.h014_id(2),'12025550776','ACTIVE',1,now());

SET LOCAL ROLE service_role;
DO $wa$
DECLARE
  event_id text:='h014-synthetic-event';
  token uuid:=pg_temp.h014_id(91);
  pid uuid:=pg_temp.h014_id(92);
  conversation text:='whatsapp:123456:12025550776';
  proposal public.tb_pending_proposals;
  payload jsonb; result jsonb; distributions jsonb;
BEGIN
  result:=public.fn_claim_whatsapp_event(event_id,'12025550776','123456',repeat('b',64),token);
  IF result->>'status'<>'CLAIMED' THEN RAISE EXCEPTION 'H014 WhatsApp claim rejected'; END IF;
  PERFORM public.fn_begin_whatsapp_event(event_id,token,1);
  PERFORM public.fn_transition_whatsapp_event_context(event_id,token,1,'123456','SET_SELECTION',pg_temp.h014_id(3),pg_temp.h014_id(4));
  PERFORM public.fn_bind_whatsapp_event_context(event_id,token,1);
  payload:=(pg_temp.h014_payload('CREATE_EXPENSE',50000,false)-'_web_confirmation')||'{"source":"WHATSAPP"}'::jsonb;
  proposal:=public.fn_create_whatsapp_proposal_event(event_id,token,1,pid,conversation,'CREATE_EXPENSE',payload);
  payload:=(pg_temp.h014_payload('CREATE_EXPENSE',50000,true)-'_web_confirmation')||'{"source":"WHATSAPP"}'::jsonb;
  proposal:=public.fn_update_whatsapp_proposal_event(event_id,token,1,pid,conversation,'CREATE_EXPENSE',payload,proposal.updated_at);
  distributions:=jsonb_build_array(jsonb_build_object('householdMemberId',pg_temp.h014_id(4),'amount',50000,'percentage',100));
  BEGIN
    PERFORM public.fn_confirm_whatsapp_expense_event(event_id,token,1,pid,conversation,proposal.updated_at,pg_temp.h014_id(4),pg_temp.h014_id(6),NULL,NULL,50000,'2026-12-22','H014 expense','[]'::jsonb,distributions);
    RAISE EXCEPTION 'WhatsApp incomplete correction unexpectedly confirmed';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
  -- A failed financial operation must not consume the event or the proposal.
  payload:=(pg_temp.h014_payload('CREATE_EXPENSE',10000,false)-'_web_confirmation')||'{"source":"WHATSAPP"}'::jsonb;
  proposal:=public.fn_update_whatsapp_proposal_event(event_id,token,1,pid,conversation,'CREATE_EXPENSE',payload,proposal.updated_at);
  distributions:=jsonb_build_array(jsonb_build_object('householdMemberId',pg_temp.h014_id(4),'amount',10000,'percentage',100));
  result:=public.fn_confirm_whatsapp_expense_event(event_id,token,1,pid,conversation,proposal.updated_at,pg_temp.h014_id(4),pg_temp.h014_id(6),NULL,NULL,10000,'2026-12-22','H014 expense','[]'::jsonb,distributions);
  IF result->>'status'<>'CREATED' THEN RAISE EXCEPTION 'WhatsApp corrected proposal not confirmed: %',result; END IF;
  IF public.fn_confirm_whatsapp_expense_event(event_id,token,1,pid,conversation,proposal.updated_at,pg_temp.h014_id(4),pg_temp.h014_id(6),NULL,NULL,10000,'2026-12-22','H014 expense','[]'::jsonb,distributions) IS DISTINCT FROM result THEN
    RAISE EXCEPTION 'WhatsApp receipt replay not idempotent';
  END IF;
  RAISE NOTICE 'PASS 0076 verified WhatsApp event wrapper rejects incomplete correction, recovers and deduplicates';
END;
$wa$;
RESET ROLE;

DO $verify_wa$
BEGIN
 IF (SELECT count(*) FROM public.tb_expenses WHERE household_id=pg_temp.h014_id(3) AND source='WHATSAPP')<>1 OR
    (SELECT sum(total_amount) FROM public.tb_expenses WHERE household_id=pg_temp.h014_id(3) AND source='WHATSAPP')<>10000 THEN
  RAISE EXCEPTION 'WhatsApp financial write was not atomic or idempotent';
 END IF;
END;
$verify_wa$;

ROLLBACK;
