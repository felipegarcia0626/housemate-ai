-- Derive the actor only from the current verified event. No dynamic SQL.
CREATE FUNCTION public.fn_agent_whatsapp_budget(p_event_id text,p_token uuid,p_epoch bigint,p_month date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
 r public.tb_whatsapp_event_receipts;
 actor uuid;
 old_sub text:=current_setting('request.jwt.claim.sub',true);
 old_role text:=current_setting('request.jwt.claim.role',true);
 result jsonb;
BEGIN
 r:=public.fn_require_whatsapp_event(p_event_id,p_token,p_epoch,true);
 SELECT u.auth_user_id INTO actor FROM public.tb_users u
 JOIN public.tb_household_members m ON m.user_id=u.id
 WHERE u.id=r.user_id AND m.id=r.actor_member_id AND m.status='ACTIVE'
 AND m.household_id=r.household_id AND r.identity_snapshot->>'origin'='VERIFIED';
 IF actor IS NULL OR p_month IS NULL THEN
   RAISE EXCEPTION 'Invalid budget context' USING ERRCODE='42501';
 END IF;
 -- Transaction-local claims for the authenticated-only canonical reader.
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 result:=public.fn_budget_read(r.household_id,p_month);
 PERFORM set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
 PERFORM set_config('request.jwt.claim.role',coalesce(old_role,''),true);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.fn_agent_whatsapp_budget(text,uuid,bigint,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fn_agent_whatsapp_budget(text,uuid,bigint,date) TO service_role;
