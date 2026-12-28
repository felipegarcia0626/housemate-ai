-- Real authenticated scope with preserved historical share. No remote calls.
DO $$
DECLARE doc jsonb; plan jsonb;
BEGIN
 PERFORM public.fn_budget_save(pg_temp.fixture(21),'2026-12-01',0,
 jsonb_build_object('method','FREE','status','ACTIVE','allocations',
 jsonb_build_array(jsonb_build_object('category_id',pg_temp.fixture(71),'kind','FIXED','value','500000'))));
 doc:=public.fn_budget_read(pg_temp.fixture(21),'2026-12-01');
 IF doc->>'status' IS DISTINCT FROM 'ACTIVE' OR (doc->>'covered')::numeric IS DISTINCT FROM 400000
 OR (doc#>>'{global,used_percent}')::numeric IS DISTINCT FROM 80
 OR has_function_privilege('authenticated','public.fn_agent_whatsapp_budget(text,uuid,bigint,date)','EXECUTE')
 OR has_function_privilege('service_role','public.fn_budget_read(uuid,date)','EXECUTE')
 THEN RAISE EXCEPTION 'Invalid personal budget or ACL'; END IF;
END $$;
-- bound event
 r:=jsonb_build_array(auth.uid(),auth.role());
 a:=public.fn_agent_whatsapp_budget('c35-personal',t,1,'2026-12-01');
 IF (a#>>'{global,used_percent}')::numeric IS DISTINCT FROM 80 OR a->>'scope' IS DISTINCT FROM 'PERSONAL' OR (a->>'actual_expense')::numeric IS DISTINCT FROM 600000
 OR (a->>'actual_income')::numeric IS DISTINCT FROM 3500000 OR jsonb_build_array(auth.uid(),auth.role()) IS DISTINCT FROM r
 THEN RAISE EXCEPTION 'wrong scope or leaked claims'; END IF;
 BEGIN
 PERFORM public.fn_agent_whatsapp_budget('c35-personal',t,2,'2026-12-01');
 RAISE EXCEPTION 'stale event';
 EXCEPTION WHEN serialization_failure OR insufficient_privilege THEN NULL; END;
END $$;
DO $$ BEGIN
 PERFORM public.fn_revoke_whatsapp_link(pg_temp.fixture(1),pg_temp.fixture(901),1);
 BEGIN
 PERFORM public.fn_agent_whatsapp_budget('c35-personal',pg_temp.fixture(900),1,'2026-12-01');
 RAISE EXCEPTION 'revoked event';
 EXCEPTION WHEN serialization_failure OR insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
